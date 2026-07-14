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
const createVisitsRouter = require('../src/routes/visits.routes');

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
  const schemaName = `test_vap_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
    visitsRouter: createVisitsRouter(pool),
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
    [id, 'VP' + suffix, actorId]
  );
  return id;
}

// ── Erişim / güvenlik ────────────────────────────────────────────────────────

test('1. GET /visits oturumsuz 401', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/visits');
    assert.equal(res.status, 401);
  });
});

test('2. GET /visits viewer erişebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const viewer = await seedUser(pool, 'viewer');
    const agent = await loginAs(app, viewer);
    const res = await agent.get('/api/v1/visits');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.items));
  });
});

test('3. POST /visits viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, viewer);
    const res = await agent.post('/api/v1/visits').send({ companyId, visitDate: '2026-05-01' });
    assert.equal(res.status, 403);
  });
});

// ── CRUD ─────────────────────────────────────────────────────────────────────

test('4. POST /visits admin 201', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/visits').send({ companyId, visitDate: '2026-05-01', visitType: 'remote' });
    assert.equal(res.status, 201);
    assert.ok(res.body.id);
  });
});

test('5. POST /visits geçersiz tarih 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/visits').send({ companyId, visitDate: '2026-13-40' });
    assert.equal(res.status, 400);
  });
});

test('6. POST /visits var olmayan firma 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/visits').send({ companyId: crypto.randomUUID(), visitDate: '2026-05-01' });
    assert.equal(res.status, 400);
  });
});

test('7. GET /visits/:id geçersiz uuid 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/visits/not-a-uuid');
    assert.equal(res.status, 400);
  });
});

test('8. GET /visits/:id 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/visits/' + crypto.randomUUID());
    assert.equal(res.status, 404);
  });
});

test('9. Tam CRUD akışı: create→get→put→archive→restore', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);

    const created = await agent.post('/api/v1/visits').send({ companyId, visitDate: '2026-05-01' });
    const id = created.body.id;

    const got = await agent.get('/api/v1/visits/' + id);
    assert.equal(got.status, 200);
    assert.equal(got.body.visit.visitDate, '2026-05-01');

    const put = await agent.put('/api/v1/visits/' + id).send({ visitStatus: 'completed' });
    assert.equal(put.status, 200);

    const arch = await agent.post('/api/v1/visits/' + id + '/archive');
    assert.equal(arch.status, 200);

    const rest = await agent.post('/api/v1/visits/' + id + '/restore');
    assert.equal(rest.status, 200);
  });
});

test('10. GET /visits companyId + status filtresi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    await agent.post('/api/v1/visits').send({ companyId, visitDate: '2026-05-01', visitStatus: 'planned' });
    await agent.post('/api/v1/visits').send({ companyId, visitDate: '2026-06-01', visitStatus: 'completed' });

    const res = await agent.get('/api/v1/visits').query({ companyId, visitStatus: 'planned' });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 1);
  });
});

test('11. GET /visits geçersiz filtre 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/visits').query({ visitStatus: 'bogus' });
    assert.equal(res.status, 400);
  });
});
