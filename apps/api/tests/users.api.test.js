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
const createUsersRouter = require('../src/routes/users.routes');
const { createSessionMiddleware } = require('../src/auth/session');
const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';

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
  const schemaName = `test_uapi_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

function createTestApp(pool) {
  const sessionMiddleware = createSessionMiddleware({
    store: new session.MemoryStore(),
    secret: TEST_SECRET,
    cookieName: 'kpy.sid',
    ttlMinutes: 60,
    isProduction: false,
  });
  const authRouter = createAuthRouter(pool);
  const usersRouter = createUsersRouter(pool);
  return createApp(pool, { session: sessionMiddleware, authRouter, usersRouter });
}

async function seedAdmin(pool, overrides = {}) {
  const { hash, salt } = await hashPassword('AdminParola123');
  const id = crypto.randomUUID();
  const mustChange = overrides.mustChangePassword !== undefined ? overrides.mustChangePassword : false;
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password)
     VALUES ($1, $2, 'Admin', $3, $4, 'scrypt', 'admin', true, $5)`,
    [id, overrides.username || 'admin1', hash, salt, mustChange]
  );
  return id;
}

async function seedUser(pool, overrides = {}) {
  const { hash, salt } = await hashPassword('UserParola123');
  const id = crypto.randomUUID();
  const username = overrides.username || ('usr_' + crypto.randomBytes(3).toString('hex'));
  const role = overrides.role || 'field_expert';
  const isActive = overrides.isActive !== undefined ? overrides.isActive : true;
  const mustChange = overrides.mustChangePassword !== undefined ? overrides.mustChangePassword : false;
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password)
     VALUES ($1, $2, 'Kullanici', $3, $4, 'scrypt', $5, $6, $7)`,
    [id, username, hash, salt, role, isActive, mustChange]
  );
  return { id, username, password: 'UserParola123' };
}

async function loginAs(app, username, password) {
  const agent = supertest.agent(app);
  await agent.post('/api/v1/auth/login').send({ username, password });
  return agent;
}

// ── GET /users Tests ──────────────────────────────────────────────────────────

test('121. GET /users oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/users');
    assert.equal(res.status, 401);
    assert.equal(res.body.ok, false);
  });
});

test('122. GET /users field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const { username } = await seedUser(pool, { role: 'field_expert' });
    const agent = await loginAs(app, username, 'UserParola123');
    const res = await agent.get('/api/v1/users');
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

test('123. GET /users viewer 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const { username } = await seedUser(pool, { role: 'viewer' });
    const agent = await loginAs(app, username, 'UserParola123');
    const res = await agent.get('/api/v1/users');
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

test('124. GET /users mustChangePassword=true admin 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1', mustChangePassword: true });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.get('/api/v1/users');
    assert.equal(res.status, 403);
  });
});

test('125. GET /users admin kullanıcı listesini döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    await seedUser(pool, { role: 'viewer' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.get('/api/v1/users');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.ok(Array.isArray(res.body.users));
    assert.equal(res.body.users.length, 2);
  });
});

test('126. GET /users response hash/salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.get('/api/v1/users');
    assert.equal(res.status, 200);
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'));
    assert.ok(!body.includes('password_salt'));
    assert.ok(!body.includes('passwordHash'));
    assert.ok(!body.includes('passwordSalt'));
  });
});

// ── POST /users Tests ─────────────────────────────────────────────────────────

test('127. POST /users oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).post('/api/v1/users').send({
      username: 'newuser',
      fullName: 'Yeni',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    assert.equal(res.status, 401);
  });
});

test('128. POST /users field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const { username } = await seedUser(pool, { role: 'field_expert' });
    const agent = await loginAs(app, username, 'UserParola123');
    const res = await agent.post('/api/v1/users').send({
      username: 'newuser',
      fullName: 'Yeni',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    assert.equal(res.status, 403);
  });
});

test('129. POST /users admin yeni kullanıcı oluşturur (201)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post('/api/v1/users').send({
      username: 'newuser',
      fullName: 'Yeni Kullanici',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.ok, true);
  });
});

test('130. POST /users oluşturulan kullanıcı must_change_password=true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post('/api/v1/users').send({
      username: 'mustchangeuser',
      fullName: 'Must Change',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    const dbRes = await pool.query('SELECT must_change_password FROM users WHERE username = $1', ['mustchangeuser']);
    assert.equal(dbRes.rows[0].must_change_password, true);
  });
});

test('131. POST /users mükerrer kullanıcı adı 409 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post('/api/v1/users').send({
      username: 'dupuser',
      fullName: 'Dup',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    const res = await agent.post('/api/v1/users').send({
      username: 'dupuser',
      fullName: 'Dup2',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.ok, false);
  });
});

test('132. POST /users geçersiz kullanıcı adı 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post('/api/v1/users').send({
      username: 'A B',
      fullName: 'Test',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
  });
});

test('133. POST /users geçersiz rol 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post('/api/v1/users').send({
      username: 'validuser',
      fullName: 'Test',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'superadmin',
    });
    assert.equal(res.status, 400);
  });
});

test('134. POST /users parola mismatch 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post('/api/v1/users').send({
      username: 'validuser',
      fullName: 'Test',
      password: 'Parola12345',
      passwordConfirmation: 'FarkliParola456',
      role: 'viewer',
    });
    assert.equal(res.status, 400);
  });
});

test('135. POST /users zayıf parola 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post('/api/v1/users').send({
      username: 'validuser',
      fullName: 'Test',
      password: 'kisa',
      passwordConfirmation: 'kisa',
      role: 'viewer',
    });
    assert.equal(res.status, 400);
  });
});

// ── PATCH /:id/role Tests ─────────────────────────────────────────────────────

test('136. PATCH /users/:id/role oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).patch(`/api/v1/users/${crypto.randomUUID()}/role`).send({ role: 'viewer' });
    assert.equal(res.status, 401);
  });
});

test('137. PATCH /users/:id/role field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const { username } = await seedUser(pool, { role: 'field_expert' });
    const target = await seedUser(pool, { role: 'viewer' });
    const agent = await loginAs(app, username, 'UserParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/role`).send({ role: 'field_expert' });
    assert.equal(res.status, 403);
  });
});

test('138. PATCH /users/:id/role admin rol değiştirir (200)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool, { role: 'viewer' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/role`).send({ role: 'field_expert' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('139. PATCH /users/:id/role geçersiz rol 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/role`).send({ role: 'god' });
    assert.equal(res.status, 400);
  });
});

test('140. PATCH /users/:id/role son admin rolü düşürülemez (403)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${adminId}/role`).send({ role: 'viewer' });
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

test('141. PATCH /users/:id/role kullanıcı bulunamadı 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${crypto.randomUUID()}/role`).send({ role: 'viewer' });
    assert.equal(res.status, 404);
  });
});

test('142. PATCH /users/:id/role UUID olmayan id 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch('/api/v1/users/not-a-uuid/role').send({ role: 'viewer' });
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
  });
});

// ── PATCH /:id/active Tests ───────────────────────────────────────────────────

test('143. PATCH /users/:id/active oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).patch(`/api/v1/users/${crypto.randomUUID()}/active`).send({ isActive: false });
    assert.equal(res.status, 401);
  });
});

test('144. PATCH /users/:id/active field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const { username } = await seedUser(pool, { role: 'field_expert' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, username, 'UserParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/active`).send({ isActive: false });
    assert.equal(res.status, 403);
  });
});

test('145. PATCH /users/:id/active admin kullanıcıyı pasifleştirir (200)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/active`).send({ isActive: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('146. PATCH /users/:id/active admin kullanıcıyı yeniden aktifleştirir (200)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool, { isActive: false });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/active`).send({ isActive: true });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('147. PATCH /users/:id/active son admin pasifleştirilemez (403)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${adminId}/active`).send({ isActive: false });
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

test('148. PATCH /users/:id/active kendi hesabı pasifleştirilemez (403)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const admin2Id = await seedUser(pool, { role: 'admin', username: 'admin2' });
    const agent = await loginAs(app, 'admin2', 'UserParola123');
    const res = await agent.patch(`/api/v1/users/${admin2Id.id}/active`).send({ isActive: false });
    assert.equal(res.status, 403);
    assert.ok(res.body.error.includes('Kendi hesabınızı'));
    void adminId;
  });
});

test('149. PATCH /users/:id/active kullanıcı bulunamadı 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${crypto.randomUUID()}/active`).send({ isActive: false });
    assert.equal(res.status, 404);
  });
});

test('150. PATCH /users/:id/active UUID olmayan id 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch('/api/v1/users/invalid-id/active').send({ isActive: false });
    assert.equal(res.status, 400);
  });
});

test('151. PATCH /users/:id/active boolean olmayan isActive 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.patch(`/api/v1/users/${target.id}/active`).send({ isActive: 'false' });
    assert.equal(res.status, 400);
  });
});

// ── POST /:id/reset-password Tests ───────────────────────────────────────────

test('152. POST /users/:id/reset-password oturum olmadan 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).post(`/api/v1/users/${crypto.randomUUID()}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    assert.equal(res.status, 401);
  });
});

test('153. POST /users/:id/reset-password field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const { username } = await seedUser(pool, { role: 'field_expert' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, username, 'UserParola123');
    const res = await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    assert.equal(res.status, 403);
  });
});

test('154. POST /users/:id/reset-password admin parolayı sıfırlar (200)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('155. POST /users/:id/reset-password kendi parolası sıfırlanamaz (403)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post(`/api/v1/users/${adminId}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

test('156. POST /users/:id/reset-password kullanıcı bulunamadı 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post(`/api/v1/users/${crypto.randomUUID()}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    assert.equal(res.status, 404);
  });
});

test('157. POST /users/:id/reset-password parola mismatch 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'FarkliParola456',
    });
    assert.equal(res.status, 400);
  });
});

test('158. POST /users/:id/reset-password zayıf parola 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'zayif',
      temporaryPasswordConfirmation: 'zayif',
    });
    assert.equal(res.status, 400);
  });
});

test('159. POST /users/:id/reset-password UUID olmayan id 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post('/api/v1/users/bad-id/reset-password').send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    assert.equal(res.status, 400);
  });
});

test('160. POST /users/:id/reset-password sonrası hedef must_change_password=true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool, { mustChangePassword: false });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    const dbRes = await pool.query('SELECT must_change_password FROM users WHERE id = $1', [target.id]);
    assert.equal(dbRes.rows[0].must_change_password, true);
  });
});
