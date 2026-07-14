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
const { seedKpyDefaultTemplate } = require('../../../database/seeds/seed_kpy_default_template');
const createApp = require('../src/app');
const createAuthRouter = require('../src/routes/auth.routes');
const {
  createAssessmentTemplatesRouter,
  createAssessmentDimensionsRouter,
  createAssessmentCriteriaRouter,
} = require('../src/routes/assessment-templates.routes');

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

async function withSeededSchema(fn) {
  const schemaName = `test_atap_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const { templateId } = await seedKpyDefaultTemplate(pool);
    return await fn({ pool, templateId });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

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
    assessmentTemplatesRouter: createAssessmentTemplatesRouter(pool),
    assessmentDimensionsRouter: createAssessmentDimensionsRouter(pool),
    assessmentCriteriaRouter: createAssessmentCriteriaRouter(pool),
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

async function loginAs(app, user) {
  const agent = supertest.agent(app);
  await agent.post('/api/v1/auth/login').send({ username: user.username, password: user.password });
  return agent;
}

async function dimId(pool, code = 'A') {
  return (await pool.query(`SELECT id FROM assessment_dimensions WHERE dimension_code = $1`, [code])).rows[0].id;
}
async function critId(pool, code = 'A1') {
  return (await pool.query(`SELECT id FROM assessment_criteria WHERE criterion_code = $1`, [code])).rows[0].id;
}

// ── Erişim / güvenlik ────────────────────────────────────────────────────────

test('1. GET /assessment-templates oturumsuz 401', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/assessment-templates');
    assert.equal(res.status, 401);
  });
});

test('2. GET /assessment-templates viewer çalışır', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    const res = await agent.get('/api/v1/assessment-templates');
    assert.equal(res.status, 200);
    assert.ok(res.body.items.find((t) => t.templateCode === 'KPY_DEFAULT'));
  });
});

test('3. GET /assessment-templates/:id detay + dimensions', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    const res = await agent.get('/api/v1/assessment-templates/' + templateId);
    assert.equal(res.status, 200);
    assert.equal(res.body.template.dimensions.length, 8);
  });
});

test('4. GET template dimensions viewer çalışır', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    const res = await agent.get(`/api/v1/assessment-templates/${templateId}/dimensions`);
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 8);
    assert.deepEqual(res.body.items.map((d) => d.dimensionCode), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
  });
});

test('5. GET dimension criteria viewer çalışır', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    const res = await agent.get(`/api/v1/assessment-dimensions/${await dimId(pool, 'A')}/criteria`);
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 5);
    assert.equal(res.body.items[0].scoreType, 'scale');
  });
});

test('6. GET dimension detay + criterion detay', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'field_expert'));
    const d = await agent.get('/api/v1/assessment-dimensions/' + await dimId(pool, 'B'));
    assert.equal(d.status, 200);
    assert.equal(d.body.dimension.dimensionCode, 'B');
    const c = await agent.get('/api/v1/assessment-criteria/' + await critId(pool, 'B1'));
    assert.equal(c.status, 200);
    assert.equal(c.body.criterion.criterionCode, 'B1');
  });
});

// ── PATCH active yetki ──────────────────────────────────────────────────────

test('7. PATCH template/active viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    const res = await agent.patch(`/api/v1/assessment-templates/${templateId}/active`).send({ isActive: false });
    assert.equal(res.status, 403);
  });
});

test('8. PATCH template/active field_expert 403 (manage yok)', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'field_expert'));
    const res = await agent.patch(`/api/v1/assessment-templates/${templateId}/active`).send({ isActive: false });
    assert.equal(res.status, 403);
  });
});

test('9. PATCH template/active admin çalışır', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'admin'));
    const off = await agent.patch(`/api/v1/assessment-templates/${templateId}/active`).send({ isActive: false });
    assert.equal(off.status, 200);
    assert.equal(off.body.changed, true);
    const on = await agent.patch(`/api/v1/assessment-templates/${templateId}/active`).send({ isActive: true });
    assert.equal(on.status, 200);
  });
});

test('10. PATCH dimension/active admin çalışır, viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const id = await dimId(pool, 'C');
    const adminAgent = await loginAs(app, await seedUser(pool, 'admin'));
    assert.equal((await adminAgent.patch(`/api/v1/assessment-dimensions/${id}/active`).send({ isActive: false })).status, 200);
    const viewerAgent = await loginAs(app, await seedUser(pool, 'viewer'));
    assert.equal((await viewerAgent.patch(`/api/v1/assessment-dimensions/${id}/active`).send({ isActive: true })).status, 403);
  });
});

test('11. PATCH criterion/active admin çalışır', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const id = await critId(pool, 'A3');
    const agent = await loginAs(app, await seedUser(pool, 'admin'));
    const res = await agent.patch(`/api/v1/assessment-criteria/${id}/active`).send({ isActive: false });
    assert.equal(res.status, 200);
  });
});

test('12. PATCH active geçersiz gövde 400 (isActive boolean değil)', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'admin'));
    const res = await agent.patch(`/api/v1/assessment-templates/${templateId}/active`).send({ isActive: 'yes' });
    assert.equal(res.status, 400);
  });
});

test('13. GET geçersiz UUID 400', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    assert.equal((await agent.get('/api/v1/assessment-templates/not-a-uuid')).status, 400);
    assert.equal((await agent.get('/api/v1/assessment-dimensions/nope')).status, 400);
    assert.equal((await agent.get('/api/v1/assessment-criteria/nope')).status, 400);
  });
});

test('14. GET yok kaynak 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    assert.equal((await agent.get('/api/v1/assessment-templates/' + crypto.randomUUID())).status, 404);
    assert.equal((await agent.get('/api/v1/assessment-dimensions/' + crypto.randomUUID())).status, 404);
    assert.equal((await agent.get('/api/v1/assessment-criteria/' + crypto.randomUUID())).status, 404);
  });
});

test('15. includeInactive admin görür, viewer görmez', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const app = createTestApp(pool);
    const adminAgent = await loginAs(app, await seedUser(pool, 'admin'));
    await adminAgent.patch(`/api/v1/assessment-templates/${templateId}/active`).send({ isActive: false });

    const viewerAgent = await loginAs(app, await seedUser(pool, 'viewer'));
    const viewerRes = await viewerAgent.get('/api/v1/assessment-templates').query({ includeInactive: 'true' });
    assert.equal(viewerRes.body.items.find((t) => t.id === templateId), undefined);

    const adminRes = await adminAgent.get('/api/v1/assessment-templates').query({ includeInactive: 'true' });
    assert.ok(adminRes.body.items.find((t) => t.id === templateId));
  });
});

test('16. API yanıtı stack trace / secret sızdırmaz', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const agent = await loginAs(app, await seedUser(pool, 'viewer'));
    const res = await agent.get('/api/v1/assessment-templates/not-a-uuid');
    const body = JSON.stringify(res.body);
    assert.doesNotMatch(body, /at Object|node_modules|\.js:\d+/); // stack trace yok
    assert.doesNotMatch(body, new RegExp(process.env.DATABASE_URL || 'no-db-url-xyz', 'i'));
    assert.doesNotMatch(body, /SESSION_SECRET|password_hash/i);
  });
});

test('17. Regression: seed sonrası pasif kritere skor girilemez (WEB-08B)', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const { createAssessment, upsertScore } = require('../src/services/assessment.service');
    const admin = await seedUser(pool, 'admin');
    // firma
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
       VALUES ($1, 'RGC1', 'Firma', 'Teknoloji', false, $2, $2)`,
      [companyId, admin.id]
    );
    const cId = await critId(pool, 'A1');
    // kriteri pasifleştir
    const svc = require('../src/services/assessment-template.service');
    await svc.setCriterionActive(cId, false, admin, pool);

    const a = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await upsertScore(a.id, { criterionId: cId, numericScore: 3 }, admin, pool);
    assert.equal(res.ok, false);
    assert.match(res.error, /pasif/i);
  });
});
