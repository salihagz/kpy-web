'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
const session = require('express-session');
const supertest = require('supertest');

const { runMigrations } = require('../src/database/migration-runner');
const createApp = require('../src/app');
const createAuthRouter = require('../src/routes/auth.routes');
const createAssessmentsRouter = require('../src/routes/assessments.routes');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

class SchemaPool {
  constructor(basePool, schemaName) {
    this._pool = basePool;
    this._schema = schemaName;
  }
  async connect() {
    const client = await this._pool.connect();
    await client.query(`SET search_path TO "${this._schema}"`);
    return client;
  }
  async query(text, params) {
    const client = await this._pool.connect();
    try {
      await client.query(`SET search_path TO "${this._schema}"`);
      return await client.query(text, params);
    } finally {
      client.release();
    }
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_sumapi_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    return await fn({ pool, schemaName });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

// CSRF açık test app'i (calculate POST'unun CSRF korumasını doğrulamak için).
function createTestApp(pool) {
  const sess = session({
    secret: 'test-secret-key-32-characters-min',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false },
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    assessmentsRouter: createAssessmentsRouter(pool),
    csrf: true,
    csrfTokenBytes: 32,
  });
}

async function seedUser(pool, role = 'admin') {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm,
       role, is_active, must_change_password)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', $5, true, false)`,
    [id, 'u_' + id.slice(0, 8), hash, salt, role]
  );
  return { id, role, username: 'u_' + id.slice(0, 8), password: 'TestParola123!' };
}

async function getCsrf(agent) {
  const tok = await agent.get('/api/v1/security/csrf-token');
  return tok.body && tok.body.data ? tok.body.data.csrfToken : null;
}

// Login + CSRF token alan agent döner. Login'in kendisi de CSRF-korumalı olduğundan
// önce token alınır, login o token ile yapılır, ardından session regenerate ile
// ROTATE edilen taze token okunur (auth.routes rotateToken).
async function loginAs(app, user) {
  const agent = supertest.agent(app);
  const t1 = await getCsrf(agent);
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', t1).send({ username: user.username, password: user.password });
  const csrf = await getCsrf(agent);
  return { agent, csrf };
}

async function seedCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, 'Firma', 'Teknoloji', false, $3, $3)`,
    [id, 'SA' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]
  );
  return id;
}

async function seedTemplate(pool) {
  const templateId = crypto.randomUUID();
  const dimId = crypto.randomUUID();
  const critId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'Şablon', 1, true)`,
    [templateId, 'TP' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  await pool.query(
    `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight, display_order)
     VALUES ($1, $2, 'A', 'Boyut A', 1, 0)`,
    [dimId, templateId]
  );
  await pool.query(
    `INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order)
     VALUES ($1, $2, 'A1', 'Kriter', 'scale', 1, 5, 1, 0)`,
    [critId, dimId]
  );
  return { templateId, critId };
}

// assessment + tek kriter skoru (5→100) kuran kısayol.
async function seedScoredAssessment(pool, actor) {
  const companyId = await seedCompany(pool, actor.id);
  const { templateId, critId } = await seedTemplate(pool);
  const { createAssessment, upsertScore } = require('../src/services/assessment.service');
  const a = await createAssessment({ companyId, templateId }, actor, pool);
  await upsertScore(a.id, { criterionId: critId, numericScore: 5 }, actor, pool);
  return a.id;
}

// ── Erişim / auth / CSRF ──────────────────────────────────────────────────────

test('1. GET summary oturumsuz 401', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/assessments/' + crypto.randomUUID() + '/summary');
    assert.equal(res.status, 401);
  });
});

test('2. POST calculate CSRF olmadan 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent } = await loginAs(app, admin);
    // X-CSRF-Token header YOK → 403
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`);
    assert.equal(res.status, 403);
  });
});

test('3. POST calculate doğru CSRF ile çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data);
  });
});

test('4. POST calculate viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, viewer);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.status, 403);
  });
});

test('5. POST calculate field_expert çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const field = await seedUser(pool, 'field_expert');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, field);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.status, 200);
  });
});

test('6. POST calculate admin çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.overall.overallScore, 100);
    assert.equal(res.body.data.overall.maturityLevel, 'leading');
  });
});

// ── GET summary ───────────────────────────────────────────────────────────────

test('7. GET summary viewer çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent: adminAgent, csrf } = await loginAs(app, admin);
    await adminAgent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);

    const viewer = await seedUser(pool, 'viewer');
    const { agent } = await loginAs(app, viewer);
    const res = await agent.get(`/api/v1/assessments/${id}/summary`);
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.overall.overallScore, 100);
  });
});

test('8. GET summary hesap yokken calculated:false', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent } = await loginAs(app, admin);
    const res = await agent.get(`/api/v1/assessments/${id}/summary`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.calculated, false);
    assert.equal(res.body.data.overall.overallScore, null);
  });
});

test('9. Response formatı success/data içerir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data);
    assert.equal(res.body.data.assessmentId, id);
  });
});

test('10. Dimension metadata döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    const dim = res.body.data.dimensions[0];
    assert.equal(dim.dimensionCode, 'A');
    assert.equal(dim.scoredCriteriaCount, 1);
    assert.equal(dim.totalCriteriaCount, 1);
    assert.equal(dim.completionRatio, 1);
    assert.equal(dim.dimensionScore, 100);
  });
});

test('11. Overall metadata döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    const o = res.body.data.overall;
    assert.equal(o.scoredDimensionsCount, 1);
    assert.equal(o.totalDimensionsCount, 1);
    assert.equal(o.completionRatio, 1);
    assert.ok('maturityLevel' in o);
  });
});

// ── Hata durumları ──────────────────────────────────────────────────────────

test('12. Geçersiz UUID 400 (calculate + summary)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { agent, csrf } = await loginAs(app, admin);
    assert.equal((await agent.post('/api/v1/assessments/not-a-uuid/calculate-summary').set('X-CSRF-Token', csrf)).status, 400);
    assert.equal((await agent.get('/api/v1/assessments/not-a-uuid/summary')).status, 400);
  });
});

test('13. Yok assessment 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { agent, csrf } = await loginAs(app, admin);
    const id = crypto.randomUUID();
    assert.equal((await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf)).status, 404);
    assert.equal((await agent.get(`/api/v1/assessments/${id}/summary`)).status, 404);
  });
});

test('14. Archived assessment calculate 409', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    await pool.query('UPDATE assessments SET archived_at = CURRENT_TIMESTAMP WHERE id = $1', [id]);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.status, 409);
  });
});

test('15. Archived assessment summary OKUNABİLİR', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    await pool.query('UPDATE assessments SET archived_at = CURRENT_TIMESTAMP WHERE id = $1', [id]);
    const res = await agent.get(`/api/v1/assessments/${id}/summary`);
    assert.equal(res.status, 200); // arşivli read serbest
  });
});

// ── Güvenlik: sızıntı yok ───────────────────────────────────────────────────

test('16. Hata yanıtı stack trace sızdırmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { agent } = await loginAs(app, admin);
    const res = await agent.get('/api/v1/assessments/not-a-uuid/summary');
    const body = JSON.stringify(res.body);
    assert.doesNotMatch(body, /at Object|node_modules|\.js:\d+/);
  });
});

test('17. Yanıt DATABASE_URL sızdırmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    const body = JSON.stringify(res.body);
    assert.doesNotMatch(body, new RegExp((process.env.DATABASE_URL || 'no-db-url-xyz').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  });
});

test('18. Yanıt SESSION_SECRET / password_hash sızdırmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    const res = await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    const body = JSON.stringify(res.body);
    assert.doesNotMatch(body, /password_hash|password_salt|SESSION_SECRET|test-secret-key/i);
  });
});

// ── Regression ────────────────────────────────────────────────────────────────

test('19. Regression: score upsert + calculate uçtan uca (WEB-08B+08D)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critId } = await seedTemplate(pool);
    const { createAssessment } = require('../src/services/assessment.service');
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    const { agent, csrf } = await loginAs(app, admin);
    // skoru API dışı upsert ettik değil; burada skor 3 → 50 girip hesaplayalım
    await agent.put(`/api/v1/assessments/${a.id}/scores`).set('X-CSRF-Token', csrf).send({ criterionId: critId, numericScore: 3 });
    const res = await agent.post(`/api/v1/assessments/${a.id}/calculate-summary`).set('X-CSRF-Token', csrf);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.overall.overallScore, 50);
    assert.equal(res.body.data.overall.maturityLevel, 'managed');
  });
});

test('20. Regression: recalculate summary satır sayısı sabit kalır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const id = await seedScoredAssessment(pool, admin);
    const { agent, csrf } = await loginAs(app, admin);
    await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    await agent.post(`/api/v1/assessments/${id}/calculate-summary`).set('X-CSRF-Token', csrf);
    const rows = await pool.query('SELECT COUNT(*) c FROM assessment_summary WHERE assessment_id = $1', [id]);
    assert.equal(rows.rows[0].c, '2'); // 1 overall + 1 dim, duplike yok
  });
});
