'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
const session = require('express-session');

const createApp = require('../src/app');
const createAuthRouter = require('../src/routes/auth.routes');
const { createSessionMiddleware } = require('../src/auth/session');
const { runMigrations } = require('../src/database/migration-runner');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';
const VALID_ADMIN = {
  username: 'secadmin',
  fullName: 'Security Admin',
  password: 'SecParola123',
  passwordConfirmation: 'SecParola123',
};

// ── SchemaPool ───────────────────────────────────────────────────────────────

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
  const schemaName = `test_ath_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);

  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);

  try {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    return await fn({ pool, schemaName, adminPool });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

function createTestApp(pool, store) {
  const sessionMiddleware = createSessionMiddleware({
    store,
    secret: TEST_SECRET,
    cookieName: 'kpy.sid',
    ttlMinutes: 60,
    isProduction: false,
  });
  const authRouter = createAuthRouter(pool);
  return createApp(pool, { session: sessionMiddleware, authRouter });
}

// ── Session Config Security Tests ─────────────────────────────────────────────

test('68. Kısa SESSION_SECRET (< 32 karakter) createSessionMiddleware\'ı durdurur', () => {
  assert.throws(
    () => createSessionMiddleware({ secret: 'cok-kisa', isProduction: false }),
    { message: /en az 32 karakter/ }
  );
});

test('69. Tam 32 karakterlik SESSION_SECRET kabul edilir', () => {
  const secret = 'a'.repeat(32);
  assert.doesNotThrow(() =>
    createSessionMiddleware({ secret, isProduction: false })
  );
});

test('70. 32 karakterden uzun SESSION_SECRET kabul edilir', () => {
  const secret = crypto.randomBytes(48).toString('hex');
  assert.doesNotThrow(() =>
    createSessionMiddleware({ secret, isProduction: false })
  );
});

test('71. Production\'da MemoryStore kullanımı hata fırlatır', () => {
  const store = new session.MemoryStore();
  assert.throws(
    () => createSessionMiddleware({ secret: TEST_SECRET, store, isProduction: true }),
    { message: /MemoryStore/ }
  );
});

test('72. Production\'da store yokken hata fırlatır', () => {
  assert.throws(
    () => createSessionMiddleware({ secret: TEST_SECRET, store: null, isProduction: true }),
    { message: /MemoryStore/ }
  );
});

test('73. Development\'da MemoryStore ile session oluşturulur (hata yok)', () => {
  const store = new session.MemoryStore();
  assert.doesNotThrow(() =>
    createSessionMiddleware({ secret: TEST_SECRET, store, isProduction: false })
  );
});

// ── Cookie Security Tests ─────────────────────────────────────────────────────

test('74. Cookie HttpOnly flag taşır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    const res = await agent.post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });

    const setCookie = res.headers['set-cookie'];
    assert.ok(Array.isArray(setCookie) && setCookie.length > 0, 'Set-Cookie header mevcut olmalı');
    const cookieStr = setCookie[0];
    assert.ok(cookieStr.includes('HttpOnly'), `Cookie HttpOnly içermeli: ${cookieStr}`);
  });
});

test('75. Cookie SameSite=Strict flag taşır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    const res = await agent.post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });

    const cookieStr = res.headers['set-cookie'][0];
    assert.ok(
      cookieStr.toLowerCase().includes('samesite=strict'),
      `Cookie SameSite=Strict içermeli: ${cookieStr}`
    );
  });
});

// ── Response Credential Leakage Tests ────────────────────────────────────────

test('76. Login başarılı response hash veya salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    const res = await agent.post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });

    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'), 'password_hash response\'da olmamalı');
    assert.ok(!body.includes('password_salt'), 'password_salt response\'da olmamalı');
  });
});

test('77. Login hata response submitted password içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    const submittedPassword = 'GizliParolam123';
    const res = await supertest(app).post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: submittedPassword,
    });

    const body = JSON.stringify(res.body);
    assert.ok(!body.includes(submittedPassword), 'Gönderilen parola hata mesajında olmamalı');
  });
});

test('78. Bootstrap response hash veya salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'), 'hash response\'da olmamalı');
    assert.ok(!body.includes('password_salt'), 'salt response\'da olmamalı');
    assert.ok(!body.includes(VALID_ADMIN.password), 'Düz parola response\'da olmamalı');
  });
});

// ── Audit Log Tests ───────────────────────────────────────────────────────────

test('79. Bootstrap sonrası first_admin_created audit kaydı var', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    const res = await pool.query(
      `SELECT * FROM auth_audit_logs WHERE event_type = 'first_admin_created'`
    );
    assert.equal(res.rows.length, 1, 'first_admin_created audit kaydı olmalı');
    assert.equal(res.rows[0].success, true);
  });
});

test('80. Başarılı login sonrası login_success audit kaydı var', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await pool.query(
      `SELECT * FROM auth_audit_logs WHERE event_type = 'login_success'`
    );
    assert.ok(res.rows.length >= 1, 'login_success audit kaydı olmalı');
    assert.equal(res.rows[0].success, true);
  });
});

test('81. Başarısız login sonrası login_failed audit kaydı var', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await supertest(app).post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: 'yanlis' });

    const res = await pool.query(
      `SELECT * FROM auth_audit_logs WHERE event_type = 'login_failed'`
    );
    assert.ok(res.rows.length >= 1, 'login_failed audit kaydı olmalı');
    assert.equal(res.rows[0].success, false);
  });
});

test('82. Logout sonrası logout audit kaydı var', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });
    await agent.post('/api/v1/auth/logout');

    const res = await pool.query(
      `SELECT * FROM auth_audit_logs WHERE event_type = 'logout'`
    );
    assert.ok(res.rows.length >= 1, 'logout audit kaydı olmalı');
    assert.equal(res.rows[0].success, true);
  });
});

test('83. Parola değişikliği sonrası PASSWORD_CHANGED audit kaydı var', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });
    await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'YeniSecParola789',
      newPasswordConfirmation: 'YeniSecParola789',
    });

    const res = await pool.query(
      `SELECT * FROM auth_audit_logs WHERE event_type = 'PASSWORD_CHANGED'`
    );
    assert.ok(res.rows.length >= 1, 'PASSWORD_CHANGED audit kaydı olmalı');
    assert.equal(res.rows[0].success, true);
  });
});

test('84. Audit log details alanında hash veya salt yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await pool.query(`SELECT details FROM auth_audit_logs WHERE details IS NOT NULL`);
    for (const row of res.rows) {
      assert.ok(
        !String(row.details).includes('hash'),
        `audit details hash içermemeli: ${row.details}`
      );
      assert.ok(
        !String(row.details).includes('salt'),
        `audit details salt içermemeli: ${row.details}`
      );
    }
  });
});

test('85. requireAuth sonraki isteklerde veritabanından kullanıcıyı doğrular', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    // İlk istek başarılı
    const r1 = await agent.get('/api/v1/auth/me');
    assert.equal(r1.status, 200);

    // Kullanıcıyı pasif yap (dışarıdan)
    await pool.query(`UPDATE users SET is_active = false WHERE username = $1`, [VALID_ADMIN.username]);

    // Sonraki istek 401 almalı (DB'den kontrol edildi)
    const r2 = await agent.get('/api/v1/auth/me');
    assert.equal(r2.status, 401, 'Pasif kullanıcı 401 almalı');
  });
});
