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
  const schemaName = `test_aap_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function seedCompany(pool, actorId) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, 'Test Firma', 'Teknoloji', false, $3, $3)`,
    [id, 'AP' + suffix, actorId]
  );
  return id;
}

async function seedTemplate(pool) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const templateId = crypto.randomUUID();
  const dimId = crypto.randomUUID();
  const scaleCritId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'Test Şablon', 1, true)`,
    [templateId, 'TPL' + suffix]
  );
  await pool.query(
    `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight)
     VALUES ($1, $2, 'D1', 'Boyut 1', 1.0)`,
    [dimId, templateId]
  );
  await pool.query(
    `INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score)
     VALUES ($1, $2, 'C1', 'Kriter Scale', 'scale', 1, 5)`,
    [scaleCritId, dimId]
  );
  return { templateId, scaleCritId };
}

// ── Erişim / güvenlik ────────────────────────────────────────────────────────

test('1. GET /assessments oturumsuz 401', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/assessments');
    assert.equal(res.status, 401);
  });
});

test('2. GET /assessments viewer 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const viewer = await seedUser(pool, 'viewer');
    const agent = await loginAs(app, viewer);
    const res = await agent.get('/api/v1/assessments');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.items));
  });
});

test('3. POST /assessments viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const agent = await loginAs(app, viewer);
    const res = await agent.post('/api/v1/assessments').send({ companyId, templateId });
    assert.equal(res.status, 403);
  });
});

// ── Oturum CRUD ────────────────────────────────────────────────────────────────

test('4. POST /assessments admin 201', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/assessments').send({ companyId, templateId });
    assert.equal(res.status, 201);
    assert.ok(res.body.id);
  });
});

test('5. POST /assessments eksik şablon 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/assessments').send({ companyId });
    assert.equal(res.status, 400);
  });
});

test('6. Tam oturum akışı create→get→put(status)→archive→restore', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const agent = await loginAs(app, admin);

    const created = await agent.post('/api/v1/assessments').send({ companyId, templateId });
    const id = created.body.id;

    const got = await agent.get('/api/v1/assessments/' + id);
    assert.equal(got.status, 200);
    assert.equal(got.body.assessment.assessmentStatus, 'draft');

    const put = await agent.put('/api/v1/assessments/' + id).send({ assessmentStatus: 'in_progress', notes: 'başladı' });
    assert.equal(put.status, 200);

    const arch = await agent.post('/api/v1/assessments/' + id + '/archive');
    assert.equal(arch.status, 200);
    const rest = await agent.post('/api/v1/assessments/' + id + '/restore');
    assert.equal(rest.status, 200);
  });
});

// ── Skorlar ──────────────────────────────────────────────────────────────────

test('7. PUT /assessments/:id/scores upsert 201 sonra 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const agent = await loginAs(app, admin);
    const created = await agent.post('/api/v1/assessments').send({ companyId, templateId });
    const id = created.body.id;

    const first = await agent.put(`/api/v1/assessments/${id}/scores`).send({ criterionId: scaleCritId, numericScore: 4 });
    assert.equal(first.status, 201);
    assert.equal(first.body.created, true);

    const second = await agent.put(`/api/v1/assessments/${id}/scores`).send({ criterionId: scaleCritId, numericScore: 3 });
    assert.equal(second.status, 200);
    assert.equal(second.body.created, false);

    const list = await agent.get(`/api/v1/assessments/${id}/scores`);
    assert.equal(list.status, 200);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].numericScore, 3);
  });
});

test('8. PUT scores aralık dışı 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const agent = await loginAs(app, admin);
    const created = await agent.post('/api/v1/assessments').send({ companyId, templateId });
    const res = await agent.put(`/api/v1/assessments/${created.body.id}/scores`).send({ criterionId: scaleCritId, numericScore: 99 });
    assert.equal(res.status, 400);
  });
});

test('9. PUT scores viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const adminAgent = await loginAs(app, admin);
    const created = await adminAgent.post('/api/v1/assessments').send({ companyId, templateId });

    const viewerAgent = await loginAs(app, viewer);
    const res = await viewerAgent.put(`/api/v1/assessments/${created.body.id}/scores`).send({ criterionId: scaleCritId, numericScore: 3 });
    assert.equal(res.status, 403);
  });
});

test('10. DELETE /assessments/:id/scores/:criterionId siler', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const agent = await loginAs(app, admin);
    const created = await agent.post('/api/v1/assessments').send({ companyId, templateId });
    const id = created.body.id;
    await agent.put(`/api/v1/assessments/${id}/scores`).send({ criterionId: scaleCritId, numericScore: 4 });

    const del = await agent.delete(`/api/v1/assessments/${id}/scores/${scaleCritId}`);
    assert.equal(del.status, 200);
    const list = await agent.get(`/api/v1/assessments/${id}/scores`);
    assert.equal(list.body.items.length, 0);
  });
});
