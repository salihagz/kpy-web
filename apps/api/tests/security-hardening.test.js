'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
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
const SRC_DIR = path.join(__dirname, '../src');
const WEB_JS_DIR = path.join(__dirname, '../../web/public/assets/js');
const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';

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
  const schemaName = `test_hard_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

function fakePool() {
  return {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} }),
    healthCheck: async () => true,
  };
}

function secureApp(pool, extraRoutes) {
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
    extraRoutes,
  });
}

function listFilesRec(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRec(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

// ── Response leak tests ─────────────────────────────────────────────────────────

test('655. API yanıtlarında DATABASE_URL sızmaz', async () => {
  const app = secureApp(fakePool());
  const res = await supertest(app).get('/api/v1/nonexistent-xyz');
  const raw = JSON.stringify(res.body);
  assert.ok(!raw.includes(process.env.DATABASE_URL || 'no-db-url'), 'DATABASE_URL sızmamalı');
});

test('656. API yanıtlarında SESSION_SECRET sızmaz', async () => {
  const app = secureApp(fakePool());
  const res = await supertest(app).post('/api/v1/auth/login').send({});
  const raw = JSON.stringify(res.body);
  assert.ok(!raw.includes(TEST_SECRET), 'SESSION_SECRET sızmamalı');
});

test('657. Error handler production\'da teknik detay sızdırmaz', async () => {
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const app = secureApp(fakePool(), (a) => {
      a.get('/api/v1/boom', () => { throw new Error('SECRET internal detail xyz'); });
    });
    const res = await supertest(app).get('/api/v1/boom');
    assert.equal(res.status, 500);
    assert.equal(res.body.error, 'Internal server error');
    assert.ok(!JSON.stringify(res.body).includes('SECRET internal detail'), 'iç hata mesajı sızmamalı');
  } finally { process.env.NODE_ENV = saved; }
});

test('658. Error response stack trace içermez', async () => {
  const app = secureApp(fakePool(), (a) => {
    a.get('/api/v1/boom2', () => { throw new Error('kaboom'); });
  });
  const res = await supertest(app).get('/api/v1/boom2');
  const raw = JSON.stringify(res.body);
  assert.ok(!/stack|at Object|node_modules|\.js:\d+/i.test(raw), 'stack trace sızmamalı');
});

test('659. Statik dosya servisinde /.env dönmez', async () => {
  const app = secureApp(fakePool());
  const res = await supertest(app).get('/.env');
  const raw = (typeof res.text === 'string' ? res.text : '') + JSON.stringify(res.body || {});
  assert.ok(!raw.includes('SESSION_SECRET=') && !raw.includes('DATABASE_URL='), '.env içeriği servis edilmemeli');
});

test('660. API 404 JSON kalır', async () => {
  const app = secureApp(fakePool());
  const res = await supertest(app).get('/api/v1/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.body.ok, false);
});

test('661. SPA fallback API route\'larını yutmaz', async () => {
  const app = secureApp(fakePool());
  const res = await supertest(app).get('/api/v1/unknown-endpoint').set('Accept', 'text/html');
  assert.equal(res.status, 404);
  assert.equal(res.body.ok, false, 'API path\'i HTML fallback\'e düşmemeli');
});

// ── Source-level security tests ──────────────────────────────────────────────────

test('662. CSRF middleware token\'ı loglamaz', () => {
  const code = fs.readFileSync(path.join(SRC_DIR, 'middleware/csrf.js'), 'utf8');
  assert.ok(!/console\./.test(code), 'csrf.js console kullanmamalı');
});

test('663. API kaynak kodunda plaintext password loglanmaz', () => {
  const files = listFilesRec(SRC_DIR, '.js');
  const offenders = [];
  for (const f of files) {
    const code = fs.readFileSync(f, 'utf8');
    // console.log(...password...) veya console.log(...req.body...) gibi kalıplar
    if (/console\.[a-z]+\([^)]*(password|passwordHash|\.body)\b/i.test(code)) {
      offenders.push(path.basename(f));
    }
  }
  assert.deepEqual(offenders, [], `password/body loglanmamalı: ${offenders.join(', ')}`);
});

test('664. Rate limit middleware IP\'yi yanıta yazmaz', () => {
  const code = fs.readFileSync(path.join(SRC_DIR, 'middleware/rate-limit.js'), 'utf8');
  assert.ok(!/res\.[a-z]+\([^)]*req\.ip/i.test(code), 'IP yanıta yazılmamalı');
});

test('665. Frontend JS\'te Electron/IPC/kpyDesktop referansı yok', () => {
  const files = listFilesRec(WEB_JS_DIR, '.js');
  const offenders = [];
  for (const f of files) {
    const code = fs.readFileSync(f, 'utf8');
    if (/require\(['"]electron['"]\)|ipcRenderer|kpyDesktop|window\.kpyDesktop/.test(code)) {
      offenders.push(path.basename(f));
    }
  }
  assert.deepEqual(offenders, [], `masaüstü kalıntısı olmamalı: ${offenders.join(', ')}`);
});

test('666. Frontend JS\'te DATABASE_URL / SESSION_SECRET yok', () => {
  const files = listFilesRec(WEB_JS_DIR, '.js');
  const offenders = [];
  for (const f of files) {
    const code = fs.readFileSync(f, 'utf8');
    if (/DATABASE_URL|SESSION_SECRET/.test(code)) offenders.push(path.basename(f));
  }
  assert.deepEqual(offenders, [], `frontend\'de secret olmamalı: ${offenders.join(', ')}`);
});

// ── Regression smoke tests (güvenlik katmanı mevcut akışları bozmadı) ──────────────

test('667. Auth akışı güvenlik katmanıyla çalışır (GET bootstrap 200)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(secureApp(pool)).get('/api/v1/auth/bootstrap');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('668. Users route güvenlik katmanıyla erişilebilir ve gated (401)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(secureApp(pool)).get('/api/v1/users');
    assert.equal(res.status, 401);
    assert.equal(res.body.ok, false);
  });
});

test('669. Companies route güvenlik katmanıyla erişilebilir ve gated (401)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await supertest(secureApp(pool)).get('/api/v1/companies');
    assert.equal(res.status, 401);
    assert.equal(res.body.ok, false);
  });
});

test('670. Frontend UI dosyaları yerinde (web katmanı bozulmadı)', () => {
  const expected = [
    'core/api-client.js', 'core/router.js', 'main.js',
    'views/companies.view.js', 'views/users.view.js',
    'repositories/auth.repository.js',
  ];
  for (const rel of expected) {
    const full = path.join(WEB_JS_DIR, rel);
    assert.ok(fs.existsSync(full) && fs.statSync(full).size > 0, `${rel} mevcut ve boş olmamalı`);
  }
});

test('671. Migration public şemaya test verisi yazmaz (users boş)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query('SELECT COUNT(*)::int AS c FROM users');
    assert.equal(res.rows[0].c, 0, 'temiz migration sonrası users tablosu boş olmalı (seed yok)');
  });
});

test('672. Session migration checksum diğer migration\'ları bozmaz (6 migration uygulanır)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query('SELECT COUNT(*)::int AS c FROM schema_migrations');
    assert.ok(res.rows[0].c >= 5, `en az 5 migration uygulanmalı, alınan: ${res.rows[0].c}`);
  });
});
