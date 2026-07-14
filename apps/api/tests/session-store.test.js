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
const {
  createSessionMiddleware,
  createSessionStore,
  buildSessionOptions,
  SESSION_TABLE,
} = require('../src/auth/session');
const env = require('../src/config/env');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');
const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';

const VALID_ADMIN = {
  username: 'sessadmin',
  fullName: 'Session Admin',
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
  async healthCheck() { return true; }
}

async function withTestSchema(fn) {
  const schemaName = `test_sess_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

function secureApp(pool, store) {
  const sess = createSessionMiddleware({
    store,
    secret: TEST_SECRET,
    cookieName: 'kpy.sid',
    ttlMinutes: 60,
    isProduction: false,
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    csrf: true,
    csrfTokenBytes: 32,
  });
}

function cookieValue(setCookieHeader, name) {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader].filter(Boolean);
  for (const c of arr) {
    if (c && c.indexOf(name + '=') === 0) return c.split(';')[0].split('=')[1];
  }
  return null;
}

// ── Config Tests (no DB) ───────────────────────────────────────────────────────

test('626. Production config MemoryStore kullanamaz (hata verir)', () => {
  assert.throws(
    () => createSessionMiddleware({ store: new session.MemoryStore(), secret: TEST_SECRET, isProduction: true }),
    /MemoryStore/,
  );
});

test('627. Production config store\'suz da hata verir', () => {
  assert.throws(
    () => createSessionMiddleware({ secret: TEST_SECRET, isProduction: true }),
    /MemoryStore|store/i,
  );
});

test('628. Development/test config MemoryStore döndürür', () => {
  const store = createSessionStore({ storeType: 'memory' });
  assert.ok(store instanceof session.MemoryStore, 'memory storeType MemoryStore olmalı');
});

test('629. Postgres store pool olmadan hata verir (memory\'den ayrık yol)', () => {
  assert.throws(() => createSessionStore({ storeType: 'postgres' }), /pool/i);
});

test('630. Session secret kısa ise production\'da hata verir', () => {
  assert.throws(
    () => createSessionMiddleware({ store: {}, secret: 'short', isProduction: true }),
    /32/,
  );
  // env.validateEnv da kısa secret\'i reddeder
  const saved = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'too-short';
  try {
    assert.throws(() => env.validateEnv(), /SESSION_SECRET/);
  } finally { process.env.SESSION_SECRET = saved; }
});

test('631. Production\'da örnek/placeholder secret reddedilir', () => {
  const savedSecret = process.env.SESSION_SECRET;
  const savedEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env.SESSION_SECRET = 'change-me-at-least-32-characters-long-xxx';
  try {
    assert.throws(() => env.validateEnv(), /production/i);
  } finally {
    process.env.SESSION_SECRET = savedSecret;
    process.env.NODE_ENV = savedEnv;
  }
});

test('632. Cookie httpOnly true', () => {
  const opts = buildSessionOptions({ store: {}, secret: TEST_SECRET, isProduction: false });
  assert.equal(opts.cookie.httpOnly, true);
});

test('633. Production cookie secure true, development\'ta false', () => {
  const prod = buildSessionOptions({ store: {}, secret: TEST_SECRET, isProduction: true });
  const dev = buildSessionOptions({ store: {}, secret: TEST_SECRET, isProduction: false });
  assert.equal(prod.cookie.secure, true);
  assert.equal(dev.cookie.secure, false);
});

test('634. SameSite strict', () => {
  const opts = buildSessionOptions({ store: {}, secret: TEST_SECRET, isProduction: false });
  assert.equal(opts.cookie.sameSite, 'strict');
});

test('635. resave false, saveUninitialized false, cookie adı ayarlı', () => {
  const opts = buildSessionOptions({ store: {}, secret: TEST_SECRET, cookieName: 'kpy.sid' });
  assert.equal(opts.resave, false);
  assert.equal(opts.saveUninitialized, false);
  assert.equal(opts.name, 'kpy.sid');
});

// ── DB Tests ────────────────────────────────────────────────────────────────

test('636. PostgreSQL session tablosu migration ile oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT EXISTS(
         SELECT 1 FROM information_schema.tables
         WHERE table_name = $1 AND table_schema = current_schema()
       ) AS "exists"`,
      [SESSION_TABLE],
    );
    assert.equal(res.rows[0].exists, true, 'user_sessions tablosu olmalı');
  });
});

test('637. Session tablosunda sid/sess/expire kolonları ve expire index\'i var', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const cols = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = $1 AND table_schema = current_schema()`,
      [SESSION_TABLE],
    );
    const names = cols.rows.map((r) => r.column_name).sort();
    assert.deepEqual(names, ['expire', 'sess', 'sid']);

    const idx = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = $1 AND schemaname = current_schema()`,
      [SESSION_TABLE],
    );
    const idxNames = idx.rows.map((r) => r.indexname);
    assert.ok(idxNames.includes('IDX_user_sessions_expire'), `expire index olmalı: ${idxNames}`);
  });
});

test('638. Login session regenerate davranışı korunur (fixation koruması)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = secureApp(pool, store);
    const agent = supertest.agent(app);

    const tokenRes = await agent.get('/api/v1/security/csrf-token');
    const sidBefore = cookieValue(tokenRes.headers['set-cookie'], 'kpy.sid');
    const token = tokenRes.body.data.csrfToken;

    const bootRes = await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', token).send(VALID_ADMIN);
    const sidAfter = cookieValue(bootRes.headers['set-cookie'], 'kpy.sid');

    assert.ok(sidBefore, 'giriş öncesi sid olmalı');
    assert.ok(sidAfter, 'giriş sonrası sid olmalı');
    assert.notEqual(sidBefore, sidAfter, 'session regenerate → sid değişmeli');
  });
});

test('639. Logout session destroy davranışı korunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const agent = supertest.agent(secureApp(pool, store));

    const t1 = (await agent.get('/api/v1/security/csrf-token')).body.data.csrfToken;
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', t1).send(VALID_ADMIN);
    const t2 = (await agent.get('/api/v1/security/csrf-token')).body.data.csrfToken;
    await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', t2).send({});

    const me = await agent.get('/api/v1/auth/me');
    assert.equal(me.status, 401, 'logout sonrası /me 401 olmalı');
  });
});

test('640. Session içinde password/hash/salt tutulmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const agent = supertest.agent(secureApp(pool, store));

    const t1 = (await agent.get('/api/v1/security/csrf-token')).body.data.csrfToken;
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', t1).send(VALID_ADMIN);

    const raw = JSON.stringify(store.sessions || {}).toLowerCase();
    assert.ok(!raw.includes('password'), 'session password içermemeli');
    assert.ok(!raw.includes('hash'), 'session hash içermemeli');
    assert.ok(!raw.includes('salt'), 'session salt içermemeli');
  });
});

test('641. Session yalnız userId + csrfToken + cookie tutar', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const agent = supertest.agent(secureApp(pool, store));

    const t1 = (await agent.get('/api/v1/security/csrf-token')).body.data.csrfToken;
    await agent.post('/api/v1/auth/bootstrap').set('X-CSRF-Token', t1).send(VALID_ADMIN);

    const sessions = Object.values(store.sessions || {}).map((s) => JSON.parse(s));
    const active = sessions.find((s) => s.userId);
    assert.ok(active, 'aktif (userId içeren) bir session olmalı');
    const keys = Object.keys(active).sort();
    // izin verilen alanlar: cookie, userId, csrfToken
    keys.forEach((k) => {
      assert.ok(['cookie', 'userId', 'csrfToken'].includes(k), `beklenmeyen session alanı: ${k}`);
    });
  });
});

test('642. connect-pg-simple postgres store örneği MemoryStore değildir', { skip: SKIP_NO_DB }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const store = createSessionStore({ storeType: 'postgres', pgPool: pool, ttlMinutes: 60 });
    assert.ok(!(store instanceof session.MemoryStore), 'postgres store MemoryStore olmamalı');
    assert.ok(typeof store.get === 'function' && typeof store.set === 'function', 'express-session store arayüzü olmalı');
    if (typeof store.close === 'function') store.close();
  } finally {
    await pool.end().catch(() => {});
  }
});
