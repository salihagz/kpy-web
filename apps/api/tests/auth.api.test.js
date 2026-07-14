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
const { createRequireAuth } = require('../src/middleware/requireAuth');
const requirePasswordChanged = require('../src/middleware/requirePasswordChanged');
const { createSessionMiddleware } = require('../src/auth/session');
const { runMigrations } = require('../src/database/migration-runner');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';

const VALID_ADMIN = {
  username: 'testadmin',
  fullName: 'Test Admin',
  password: 'TestParola123',
  passwordConfirmation: 'TestParola123',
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

function createTestApp(pool, store, extraRoutes) {
  const sessionMiddleware = createSessionMiddleware({
    store,
    secret: TEST_SECRET,
    cookieName: 'kpy.sid',
    ttlMinutes: 60,
    isProduction: false,
  });
  const authRouter = createAuthRouter(pool);
  return createApp(pool, { session: sessionMiddleware, authRouter, extraRoutes });
}

// ── Bootstrap Tests ───────────────────────────────────────────────────────────

test('32. GET /bootstrap boş sistemde requiresFirstAdmin: true döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).get('/api/v1/auth/bootstrap');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.requiresFirstAdmin, true);
  });
});

test('33. POST /bootstrap ilk admin oluşturur (201)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    assert.equal(res.status, 201);
    assert.equal(res.body.ok, true);
  });
});

test('34. POST /bootstrap sonrası GET /bootstrap requiresFirstAdmin: false', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    const res = await supertest(app).get('/api/v1/auth/bootstrap');
    assert.equal(res.body.requiresFirstAdmin, false);
  });
});

test('35. POST /bootstrap ikinci çağrı 409 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    const res = await supertest(app).post('/api/v1/auth/bootstrap').send({
      ...VALID_ADMIN,
      username: 'otheradmin',
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.ok, false);
  });
});

test('36. POST /bootstrap eksik alan 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/bootstrap').send({ username: 'admin' });
    assert.equal(res.status, 400);
  });
});

test('37. POST /bootstrap parola mismatch 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/bootstrap').send({
      username: 'testadmin',
      fullName: 'Test Admin',
      password: 'TestParola123',
      passwordConfirmation: 'FarkliParola456',
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.includes('eşleşmiyor'));
  });
});

test('38. POST /bootstrap zayıf parola 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/bootstrap').send({
      username: 'testadmin',
      fullName: 'Test Admin',
      password: 'kisa',
      passwordConfirmation: 'kisa',
    });
    assert.equal(res.status, 400);
  });
});

test('39. POST /bootstrap eş zamanlı iki istek sadece birini oluşturur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const [r1, r2] = await Promise.all([
      supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN),
      supertest(app).post('/api/v1/auth/bootstrap').send({ ...VALID_ADMIN, username: 'other.admin' }),
    ]);
    const statuses = [r1.status, r2.status];
    assert.equal(statuses.filter((s) => s === 201).length, 1, 'Tam olarak bir kayıt başarılı olmalı');
    assert.equal(statuses.filter((s) => s === 409).length, 1, 'Tam olarak bir kayıt 409 almalı');
  });
});

// ── Login Tests ───────────────────────────────────────────────────────────────

test('40. POST /login yanlış parola 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    const res = await supertest(app).post('/api/v1/auth/login').send({
      username: 'testadmin',
      password: 'YanlisParola99',
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.ok, false);
  });
});

test('41. POST /login olmayan kullanıcı için yanlış parola ile aynı mesaj', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    const wrongPasswordRes = await supertest(app).post('/api/v1/auth/login').send({ username: 'testadmin', password: 'yanlis' });
    const noUserRes = await supertest(app).post('/api/v1/auth/login').send({ username: 'olmayan', password: 'yanlis' });

    assert.equal(wrongPasswordRes.body.error, noUserRes.body.error, 'Her iki durumda aynı hata mesajı dönmeli');
  });
});

test('42. POST /login başarılı giriş 200 + user döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    const res = await supertest(app).post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.user.username, VALID_ADMIN.username);
    assert.equal(res.body.user.role, 'admin');
    assert.ok(!('password_hash' in res.body.user));
    assert.ok(!('password_salt' in res.body.user));
  });
});

test('43. POST /login başarılı girişte Set-Cookie header set edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    const res = await supertest(app).post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });
    const setCookie = res.headers['set-cookie'];
    assert.ok(Array.isArray(setCookie) && setCookie.length > 0, 'Set-Cookie header mevcut olmalı');
  });
});

test('44. Pasif kullanıcı girişi 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    // Kullanıcıyı pasif yap
    await pool.query(`UPDATE users SET is_active = false WHERE username = $1`, ['testadmin']);

    const res = await supertest(app).post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

// ── Brute Force / Lockout Tests ───────────────────────────────────────────────

test('45. 5 başarısız girişten sonra 423 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    // 4 başarısız giriş
    for (let i = 0; i < 4; i++) {
      await supertest(app).post('/api/v1/auth/login').send({ username: 'testadmin', password: 'yanlis' });
    }

    // 5. başarısız giriş → hesap kilitlenmeli
    const res = await supertest(app).post('/api/v1/auth/login').send({ username: 'testadmin', password: 'yanlis' });
    assert.equal(res.status, 423, '5. başarısız girişte 423 dönmeli');
  });
});

test('46. Kilitli hesaba doğru parola ile bile 423 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    await supertest(app).post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    // Hesabı manuel kilitle
    await pool.query(
      `UPDATE users SET failed_login_count = 5, locked_until = CURRENT_TIMESTAMP + INTERVAL '5 minutes' WHERE username = $1`,
      ['testadmin']
    );

    const res = await supertest(app).post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });
    assert.equal(res.status, 423);
  });
});

// ── /me Endpoint Tests ────────────────────────────────────────────────────────

test('47. GET /me oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).get('/api/v1/auth/me');
    assert.equal(res.status, 401);
    assert.equal(res.body.ok, false);
  });
});

test('48. GET /me oturum ile 200 döner ve kullanıcı bilgisi içerir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.get('/api/v1/auth/me');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.user.username, VALID_ADMIN.username);
    assert.equal(res.body.user.role, 'admin');
    assert.ok(Array.isArray(res.body.user.permissions), 'permissions array olmalı');
    assert.ok(res.body.user.permissions.includes('users.manage'), 'Admin users.manage iznine sahip olmalı');
  });
});

test('49. GET /me response hash veya salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.get('/api/v1/auth/me');
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'), 'hash response\'da olmamalı');
    assert.ok(!body.includes('password_salt'), 'salt response\'da olmamalı');
  });
});

// ── Logout Tests ──────────────────────────────────────────────────────────────

test('50. POST /logout oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/logout');
    assert.equal(res.status, 401);
  });
});

test('51. POST /logout oturum ile 200 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/logout');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('52. POST /logout sonrası GET /me 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });
    await agent.post('/api/v1/auth/logout');

    const res = await agent.get('/api/v1/auth/me');
    assert.equal(res.status, 401);
  });
});

// ── Change Password Tests ─────────────────────────────────────────────────────

test('53. POST /change-password oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).post('/api/v1/auth/change-password').send({
      currentPassword: 'TestParola123',
      newPassword: 'YeniParola456',
      newPasswordConfirmation: 'YeniParola456',
    });
    assert.equal(res.status, 401);
  });
});

test('54. POST /change-password yanlış mevcut parola 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: 'YanlisParola99',
      newPassword: 'YeniParola456',
      newPasswordConfirmation: 'YeniParola456',
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.includes('Mevcut parola'));
  });
});

test('55. POST /change-password yeni parola aynı olursa 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: VALID_ADMIN.password,
      newPasswordConfirmation: VALID_ADMIN.password,
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.includes('aynı'));
  });
});

test('56. POST /change-password parola eşleşmiyorsa 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'YeniParola456',
      newPasswordConfirmation: 'FarkliParola789',
    });
    assert.equal(res.status, 400);
  });
});

test('57. POST /change-password zayıf yeni parola 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'kisa',
      newPasswordConfirmation: 'kisa',
    });
    assert.equal(res.status, 400);
  });
});

test('58. POST /change-password başarılı 200 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'YeniParola456',
      newPasswordConfirmation: 'YeniParola456',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('59. Parola değişikliği sonrası eski parola ile giriş reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });
    await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'YeniParola456',
      newPasswordConfirmation: 'YeniParola456',
    });

    const loginRes = await supertest(app).post('/api/v1/auth/login').send({
      username: VALID_ADMIN.username,
      password: VALID_ADMIN.password,
    });
    assert.equal(loginRes.status, 401, 'Eski parola artık çalışmamalı');
  });
});

// ── requirePasswordChanged Tests ──────────────────────────────────────────────

test('60. must_change_password=false kullanıcı korumalı route\'a erişebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const requireAuth = createRequireAuth(pool);

    const app = createTestApp(pool, store, (a) => {
      a.get('/api/v1/test/guarded', requireAuth, requirePasswordChanged, (req, res) => {
        res.json({ ok: true });
      });
    });

    const agent = supertest.agent(app);
    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.get('/api/v1/test/guarded');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('61. must_change_password=true kullanıcı korumalı route\'dan 403 alır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const requireAuth = createRequireAuth(pool);

    const app = createTestApp(pool, store, (a) => {
      a.get('/api/v1/test/guarded', requireAuth, requirePasswordChanged, (req, res) => {
        res.json({ ok: true });
      });
    });

    const agent = supertest.agent(app);
    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);

    // must_change_password'ı true yap
    await pool.query(`UPDATE users SET must_change_password = true WHERE username = $1`, ['testadmin']);

    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.get('/api/v1/test/guarded');
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PASSWORD_CHANGE_REQUIRED');
  });
});

test('62. must_change_password=true kullanıcı /me\'e hâlâ erişebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await pool.query(`UPDATE users SET must_change_password = true WHERE username = $1`, ['testadmin']);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.get('/api/v1/auth/me');
    assert.equal(res.status, 200);
    assert.equal(res.body.user.mustChangePassword, true);
  });
});

test('63. must_change_password=true kullanıcı /change-password\'a erişebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await pool.query(`UPDATE users SET must_change_password = true WHERE username = $1`, ['testadmin']);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'YeniZorunluParola456',
      newPasswordConfirmation: 'YeniZorunluParola456',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('64. Parola değiştirildikten sonra korumalı route\'a erişilebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const requireAuth = createRequireAuth(pool);

    const app = createTestApp(pool, store, (a) => {
      a.get('/api/v1/test/guarded', requireAuth, requirePasswordChanged, (req, res) => {
        res.json({ ok: true });
      });
    });

    const agent = supertest.agent(app);
    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await pool.query(`UPDATE users SET must_change_password = true WHERE username = $1`, ['testadmin']);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    // Parola değiştir
    await agent.post('/api/v1/auth/change-password').send({
      currentPassword: VALID_ADMIN.password,
      newPassword: 'YeniZorunluParola456',
      newPasswordConfirmation: 'YeniZorunluParola456',
    });

    // Artık erişilebilir olmalı
    const res = await agent.get('/api/v1/test/guarded');
    assert.equal(res.status, 200);
  });
});

// ── Permission Endpoint Tests ─────────────────────────────────────────────────

test('65. GET /permission/users.manage admin için allowed: true döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    await agent.post('/api/v1/auth/login').send({ username: VALID_ADMIN.username, password: VALID_ADMIN.password });

    const res = await agent.get('/api/v1/auth/permission/users.manage');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.allowed, true);
  });
});

test('66. GET /permission/backups.manage viewer için allowed: false döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const store = new session.MemoryStore();
    const app = createTestApp(pool, store);
    const agent = supertest.agent(app);

    await agent.post('/api/v1/auth/bootstrap').send(VALID_ADMIN);
    // Viewer kullanıcısı oluştur
    await pool.query(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password, password_changed_at)
       VALUES ($1, 'viewer1', 'Viewer User', 'fakehash000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000', 'fakesalt00000000000000000000000000000000000000000000000000000000', 'scrypt', 'viewer', true, false, CURRENT_TIMESTAMP)`,
      [crypto.randomUUID()]
    );

    // Doğru hash ile viewer ekle
    const { hashPassword: hp } = require('../src/auth/password');
    const { hash, salt } = await hp('ViewerParola123');
    const viewerId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password, password_changed_at)
       VALUES ($1, 'viewer2', 'Viewer User 2', $2, $3, 'scrypt', 'viewer', true, false, CURRENT_TIMESTAMP)`,
      [viewerId, hash, salt]
    );

    const viewerAgent = supertest.agent(app);
    await viewerAgent.post('/api/v1/auth/login').send({ username: 'viewer2', password: 'ViewerParola123' });

    const res = await viewerAgent.get('/api/v1/auth/permission/backups.manage');
    assert.equal(res.status, 200);
    assert.equal(res.body.allowed, false);
  });
});

test('67. GET /permission/:perm oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, new session.MemoryStore());
    const res = await supertest(app).get('/api/v1/auth/permission/users.manage');
    assert.equal(res.status, 401);
  });
});
