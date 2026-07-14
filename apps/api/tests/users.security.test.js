'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
const session = require('express-session');
const express = require('express');

const createApp = require('../src/app');
const createAuthRouter = require('../src/routes/auth.routes');
const createUsersRouter = require('../src/routes/users.routes');
const { createSessionMiddleware } = require('../src/auth/session');
const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');
const requirePermission = require('../src/middleware/requirePermission');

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
  const schemaName = `test_usec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password)
     VALUES ($1, $2, 'Admin', $3, $4, 'scrypt', 'admin', true, false)`,
    [id, overrides.username || 'admin1', hash, salt]
  );
  return id;
}

async function seedUser(pool, overrides = {}) {
  const { hash, salt } = await hashPassword('UserParola123');
  const id = crypto.randomUUID();
  const username = overrides.username || ('usr_' + crypto.randomBytes(3).toString('hex'));
  const role = overrides.role || 'field_expert';
  const isActive = overrides.isActive !== undefined ? overrides.isActive : true;
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password)
     VALUES ($1, $2, 'Kullanici', $3, $4, 'scrypt', $5, $6, false)`,
    [id, username, hash, salt, role, isActive]
  );
  return { id, username, password: 'UserParola123' };
}

async function loginAs(app, username, password) {
  const agent = supertest.agent(app);
  await agent.post('/api/v1/auth/login').send({ username, password });
  return agent;
}

// ── requirePermission Middleware Tests ────────────────────────────────────────

test('161. requirePermission req.user yoksa 401 döner', () => {
  const middleware = requirePermission('users.manage');
  const req = {};
  const res = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.ok, false);
});

test('162. requirePermission viewer users.manage için 403 döner', () => {
  const middleware = requirePermission('users.manage');
  const req = { user: { role: 'viewer' } };
  const res = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.ok, false);
});

test('163. requirePermission field_expert users.manage için 403 döner', () => {
  const middleware = requirePermission('users.manage');
  const req = { user: { role: 'field_expert' } };
  const res = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test('164. requirePermission admin users.manage için next() çağırır', () => {
  const middleware = requirePermission('users.manage');
  const req = { user: { role: 'admin' } };
  const res = {
    status() { return this; },
    json() { return this; },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('165. requirePermission field_expert companies.view için next() çağırır', () => {
  const middleware = requirePermission('companies.view');
  const req = { user: { role: 'field_expert' } };
  const res = {
    status() { return this; },
    json() { return this; },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

// ── Response Security Tests ───────────────────────────────────────────────────

test('166. GET /users response hash/salt/parola içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.get('/api/v1/users');
    assert.equal(res.status, 200);
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'));
    assert.ok(!body.includes('password_salt'));
    assert.ok(!body.includes('AdminParola123'));
    assert.ok(!body.includes('UserParola123'));
  });
});

test('167. GET /users DATABASE_URL response\'a sızmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.get('/api/v1/users');
    const body = JSON.stringify(res.body);
    const dbUrl = process.env.DATABASE_URL || '';
    if (dbUrl) {
      assert.ok(!body.includes(dbUrl));
    }
    assert.ok(!body.toLowerCase().includes('password='));
  });
});

test('168. POST /users audit log hash/salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post('/api/v1/users').send({
      username: 'audituser',
      fullName: 'Audit Test',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    const auditRes = await pool.query(
      "SELECT details FROM auth_audit_logs WHERE event_type = 'USER_CREATED' ORDER BY created_at DESC LIMIT 1"
    );
    assert.equal(auditRes.rows.length, 1);
    const details = auditRes.rows[0].details || '';
    assert.ok(!details.includes('Parola'));
    assert.ok(!details.toLowerCase().includes('hash'));
    assert.ok(!details.toLowerCase().includes('salt'));
  });
});

test('169. POST /users/:id/reset-password audit log plaintext parola içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'YeniGecici123',
      temporaryPasswordConfirmation: 'YeniGecici123',
    });
    const auditRes = await pool.query(
      "SELECT details FROM auth_audit_logs WHERE event_type = 'PASSWORD_RESET_BY_ADMIN' ORDER BY created_at DESC LIMIT 1"
    );
    assert.equal(auditRes.rows.length, 1);
    const details = auditRes.rows[0].details || '';
    assert.ok(!details.includes('YeniGecici123'));
    assert.ok(!details.toLowerCase().includes('hash'));
  });
});

test('170. POST /users/:id/reset-password response hash/salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const target = await seedUser(pool);
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    const res = await agent.post(`/api/v1/users/${target.id}/reset-password`).send({
      temporaryPassword: 'YeniGecici123',
      temporaryPasswordConfirmation: 'YeniGecici123',
    });
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('hash'));
    assert.ok(!body.includes('salt'));
    assert.ok(!body.includes('YeniGecici123'));
  });
});

// ── Race Condition & Edge Case Tests ─────────────────────────────────────────

test('171. Eş zamanlı son admin rolü düşürme sadece birini başarılı kılar', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');

    const [r1, r2] = await Promise.all([
      agent.patch(`/api/v1/users/${adminId}/role`).send({ role: 'viewer' }),
      agent.patch(`/api/v1/users/${adminId}/role`).send({ role: 'field_expert' }),
    ]);

    const statuses = [r1.status, r2.status];
    assert.ok(statuses.includes(403), 'En az biri 403 olmalı');

    const dbRes = await pool.query('SELECT role FROM users WHERE id = $1', [adminId]);
    assert.equal(dbRes.rows[0].role, 'admin', 'Admin rolü korunmalı');
  });
});

test('172. Pasif kullanıcı /users endpoint\'ine erişemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');

    // Login yap, sonra kullanıcıyı pasifleştir, sonra koruyucu route'a git
    const admin2Id = await seedUser(pool, { role: 'admin', username: 'admin2' });
    const agent2 = await loginAs(app, 'admin2', 'UserParola123');

    // admin1 admin2'yi pasifleştirir
    await agent.patch(`/api/v1/users/${admin2Id.id}/active`).send({ isActive: false });

    // admin2 oturumu artık geçersiz olmalı
    const res = await agent2.get('/api/v1/users');
    assert.equal(res.status, 401, 'Pasif kullanıcı oturumu reddedilmeli');
    void adminId;
  });
});

test('173. USER_CREATED audit logu var ve role bilgisi içeriyor', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post('/api/v1/users').send({
      username: 'logtest',
      fullName: 'Log Test',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    const auditRes = await pool.query(
      "SELECT event_type, success, details FROM auth_audit_logs WHERE event_type = 'USER_CREATED'"
    );
    assert.ok(auditRes.rows.length > 0);
    assert.equal(auditRes.rows[0].success, true);
    assert.ok(auditRes.rows[0].details.includes('viewer'));
  });
});

test('174. PASSWORD_RESET_DENIED audit logu self-reset denemesini kaydeder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const adminId = await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');
    await agent.post(`/api/v1/users/${adminId}/reset-password`).send({
      temporaryPassword: 'YeniParola123',
      temporaryPasswordConfirmation: 'YeniParola123',
    });
    const auditRes = await pool.query(
      "SELECT event_type, success FROM auth_audit_logs WHERE event_type = 'PASSWORD_RESET_DENIED'"
    );
    assert.ok(auditRes.rows.length > 0);
    assert.equal(auditRes.rows[0].success, false);
  });
});

test('175. PostgreSQL hata mesajı response\'a sızmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    await seedAdmin(pool, { username: 'admin1' });
    const agent = await loginAs(app, 'admin1', 'AdminParola123');

    // Duplicate username — PostgreSQL unique constraint hatası tetiklenir
    await agent.post('/api/v1/users').send({
      username: 'admin1',
      fullName: 'Dup',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    const res = await agent.post('/api/v1/users').send({
      username: 'admin1',
      fullName: 'Dup2',
      password: 'Parola12345',
      passwordConfirmation: 'Parola12345',
      role: 'viewer',
    });
    const body = JSON.stringify(res.body);
    assert.ok(!body.toLowerCase().includes('postgresql'));
    assert.ok(!body.toLowerCase().includes('unique constraint'));
    assert.ok(!body.toLowerCase().includes('duplicate key'));
    assert.equal(res.status, 409);
  });
});
