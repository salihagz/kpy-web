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
const createUsersRouter = require('../src/routes/users.routes');
const createCompaniesRouter = require('../src/routes/companies.routes');
const { createSessionMiddleware } = require('../src/auth/session');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');
const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';

const VALID_ADMIN = {
  username: 'csrfadmin',
  fullName: 'CSRF Admin',
  password: 'TestParola123',
  passwordConfirmation: 'TestParola123',
};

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
  async healthCheck() {
    const r = await this.query('SELECT 1 AS ok');
    return r.rows.length > 0;
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_csrf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

function createSecureApp(pool) {
  const sess = createSessionMiddleware({
    store: new session.MemoryStore(),
    secret: TEST_SECRET,
    cookieName: 'kpy.sid',
    ttlMinutes: 60,
    isProduction: false,
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    usersRouter: createUsersRouter(pool),
    companiesRouter: createCompaniesRouter(pool),
    csrf: true,
    csrfTokenBytes: 32,
  });
}

async function getToken(agent) {
  const res = await agent.get('/api/v1/security/csrf-token');
  return { status: res.status, body: res.body, token: res.body && res.body.data && res.body.data.csrfToken };
}

// ── CSRF Tests ────────────────────────────────────────────────────────────────

test('591. GET /security/csrf-token token döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    const { status, body, token } = await getToken(agent);
    assert.equal(status, 200);
    assert.equal(body.success, true);
    assert.ok(typeof token === 'string' && token.length >= 32, 'token cryptographically secure ve yeterince uzun olmalı');
  });
});

test('592. Token session\'a bağlıdır (aynı agent aynı, farklı agent farklı)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createSecureApp(pool);
    const a1 = supertest.agent(app);
    const a2 = supertest.agent(app);
    const t1a = (await getToken(a1)).token;
    const t1b = (await getToken(a1)).token;
    const t2 = (await getToken(a2)).token;
    assert.equal(t1a, t1b, 'aynı session aynı token döndürmeli');
    assert.notEqual(t1a, t2, 'farklı session farklı token almalı');
  });
});

test('593. Unsafe POST token olmadan 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    await getToken(agent); // session oluştur ama header gönderme
    const res = await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    assert.equal(res.status, 403);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
  });
});

test('594. Unsafe POST yanlış token ile 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    await getToken(agent);
    const res = await agent.post('/api/v1/auth/bootstrap')
      .set('X-CSRF-Token', 'deadbeef_wrong_token').send(VALID_ADMIN);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
  });
});

test('595. Unsafe POST doğru token ile çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    const { token } = await getToken(agent);
    const res = await agent.post('/api/v1/auth/bootstrap')
      .set('X-CSRF-Token', token).send(VALID_ADMIN);
    assert.equal(res.status, 201);
    assert.equal(res.body.ok, true);
  });
});

test('596. GET endpoint\'leri token istemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(createSecureApp(pool)).get('/api/v1/auth/bootstrap');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('597. Health endpoint token istemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(createSecureApp(pool)).get('/api/v1/health');
    assert.equal(res.status, 200);
  });
});

test('598. Bootstrap POST token ister', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(createSecureApp(pool)).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
  });
});

test('599. Login POST token ister', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(createSecureApp(pool)).post('/api/v1/auth/login')
      .send({ username: 'x', password: 'y' });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
  });
});

test('600. Logout POST token ister', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    const { token } = await getToken(agent);
    // önce giriş yap
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', token).send(VALID_ADMIN);
    // logout token'sız → 403
    const res = await agent.post('/api/v1/auth/logout').send({});
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
  });
});

test('601. CSRF hata response\'u stack trace / teknik detay içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(createSecureApp(pool)).post('/api/v1/auth/login').send({});
    const raw = JSON.stringify(res.body);
    assert.ok(!/stack|at Object|node_modules|\.js:\d+/i.test(raw), 'stack trace sızmamalı');
    assert.equal(res.body.error.message, 'Güvenlik doğrulaması başarısız. Sayfayı yenileyip tekrar deneyin.');
    assert.ok(!('stack' in res.body), 'body stack alanı içermemeli');
  });
});

test('602. Login/bootstrap sonrası token yenilenir (regenerate)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    const t1 = (await getToken(agent)).token;
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', t1).send(VALID_ADMIN);
    const t2 = (await getToken(agent)).token;
    assert.ok(t2 && t2 !== t1, 'session regenerate sonrası token değişmeli');
  });
});

test('603. Logout sonrası eski token geçersizleşir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    const t1 = (await getToken(agent)).token;
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', t1).send(VALID_ADMIN);
    const t2 = (await getToken(agent)).token; // giriş sonrası taze token
    await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', t2).send({});
    // logout sonrası eski token (t2) ile unsafe istek 403 olmalı (session destroy edildi)
    const res = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', t2)
      .send({ username: 'x', password: 'y' });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
  });
});

test('604. Doğru token ile korumalı mutasyon (login) tamamlanır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const agent = supertest.agent(createSecureApp(pool));
    const t1 = (await getToken(agent)).token;
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', t1).send(VALID_ADMIN);
    await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', (await getToken(agent)).token).send({});
    const t3 = (await getToken(agent)).token;
    const res = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', t3)
      .send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('605. csrf-token endpoint .env / secret sızdırmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(createSecureApp(pool)).get('/api/v1/security/csrf-token');
    const raw = JSON.stringify(res.body);
    assert.ok(!raw.includes(process.env.DATABASE_URL || 'no-db'), 'DATABASE_URL sızmamalı');
    assert.ok(!raw.includes(TEST_SECRET), 'SESSION_SECRET sızmamalı');
  });
});
