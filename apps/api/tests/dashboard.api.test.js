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
const createDashboardRouter = require('../src/routes/dashboard.routes');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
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
    } finally { client.release(); }
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_dashapi_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
    dashboardRouter: createDashboardRouter(pool),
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

async function seedCompany(pool, actorId, name) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, ownership_type, country, city, created_by, updated_by)
     VALUES ($1, $2, $3, 'Teknoloji', 'private', 'Türkiye', 'İstanbul', $4, $4)`,
    [id, 'DA' + crypto.randomBytes(3).toString('hex').toUpperCase(), name || 'Firma', actorId]
  );
  return id;
}

async function loginAs(app, user) {
  const agent = supertest.agent(app);
  const tok = await agent.get('/api/v1/security/csrf-token');
  const t1 = tok.body && tok.body.data ? tok.body.data.csrfToken : null;
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', t1).send({ username: user.username, password: user.password });
  return agent;
}

test('1. Kimliksiz istek 401', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/dashboard/portfolio');
    assert.equal(res.status, 401);
  });
});

test('2. Admin portföyü çeker (200, ok, totals/portfolio)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    await seedCompany(pool, admin.id, 'Alfa A.Ş.');
    const app = createTestApp(pool);
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/dashboard/portfolio');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.ok(res.body.totals && typeof res.body.totals === 'object');
    assert.equal(res.body.totals.companies, 1);
    assert.ok(Array.isArray(res.body.portfolio));
    assert.equal(res.body.portfolio[0].companyName, 'Alfa A.Ş.');
    assert.ok(Array.isArray(res.body.pendingApprovals));
    assert.ok(Array.isArray(res.body.alerts));
    assert.ok(res.body.maturityDistribution && typeof res.body.maturityDistribution === 'object');
  });
});

test('3. Viewer da okuyabilir (assessments.view)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const viewer = await seedUser(pool, 'viewer');
    const app = createTestApp(pool);
    const agent = await loginAs(app, viewer);
    const res = await agent.get('/api/v1/dashboard/portfolio');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});
