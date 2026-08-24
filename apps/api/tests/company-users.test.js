'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { createUser, updateUserRole, getUserById, listUsers } = require('../src/services/users.service');
const { getPermissionsForRole, hasPermission } = require('../src/auth/permissions');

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
  const schemaName = `test_cu_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function seedAdmin(pool) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Admin', $3, $4, 'scrypt', 'admin', true)`,
    [id, 'admin_' + id.slice(0, 8), hash, salt]
  );
  return id;
}

async function seedCompany(pool, actorId, opts = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, ownership_type, country, city, is_archived, created_by, updated_by)
     VALUES ($1, $2, 'Firma A.Ş.', 'Teknoloji', 'private', 'Türkiye', 'İstanbul', $3, $4, $4)`,
    [id, 'CU' + crypto.randomBytes(3).toString('hex').toUpperCase(), opts.archived || false, actorId]
  );
  return id;
}

function newUserInput(over = {}) {
  return Object.assign({
    username: 'firma_' + crypto.randomBytes(3).toString('hex'),
    fullName: 'Firma Kullanıcısı',
    password: 'FirmaParola123!',
    passwordConfirmation: 'FirmaParola123!',
    role: 'company_user',
  }, over);
}

// ── Permissions (DB'siz) ────────────────────────────────────────────────────
test('1. company_user yalnız portal.view yetkisine sahip', () => {
  const perms = getPermissionsForRole('company_user');
  assert.deepEqual(perms, ['portal.view']);
  assert.equal(hasPermission('company_user', 'portal.view'), true);
});

test('2. company_user admin/saha yetkilerine sahip DEĞİL', () => {
  ['companies.view', 'assessments.view', 'reports.view', 'users.manage', 'visits.view'].forEach((p) => {
    assert.equal(hasPermission('company_user', p), false, p + ' verilmemeli');
  });
});

// ── Migration kısıtları ──────────────────────────────────────────────────────
test('3. users.company_id sütunu eklendi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const r = await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name='users' AND column_name='company_id'"
    );
    assert.equal(r.rows.length, 1);
  });
});

test('4. company_user firma bağı OLMADAN DB düzeyinde reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => pool.query(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, company_id, is_active)
       VALUES ($1, 'x_nocompany', 'X', 'h', 's', 'scrypt', 'company_user', NULL, true)`,
      [crypto.randomUUID()]
    ));
  });
});

test('5. admin rolü firma bağı İLE DB düzeyinde reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const companyId = await seedCompany(pool, adminId);
    await assert.rejects(() => pool.query(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, company_id, is_active)
       VALUES ($1, 'x_admincompany', 'X', 'h', 's', 'scrypt', 'admin', $2, true)`,
      [crypto.randomUUID(), companyId]
    ));
  });
});

// ── createUser servisi ───────────────────────────────────────────────────────
test('6. company_user geçerli firma ile oluşturulur ve company_id atanır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const companyId = await seedCompany(pool, adminId);
    const res = await createUser(newUserInput({ companyId }), adminId, pool);
    assert.equal(res.ok, true, JSON.stringify(res));
    const users = await listUsers(pool);
    const created = users.find((u) => u.role === 'company_user');
    assert.ok(created);
    assert.equal(created.companyId, companyId);
  });
});

test('7. company_user firma OLMADAN 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const res = await createUser(newUserInput({}), adminId, pool);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  });
});

test('8. company_user arşivli firmaya bağlanamaz (400)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const companyId = await seedCompany(pool, adminId, { archived: true });
    const res = await createUser(newUserInput({ companyId }), adminId, pool);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  });
});

test('9. company olmayan rol companyId ile 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const companyId = await seedCompany(pool, adminId);
    const res = await createUser(newUserInput({ role: 'viewer', companyId }), adminId, pool);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  });
});

test('10. updateUserRole company_user\'a/dan geçişi engeller', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const companyId = await seedCompany(pool, adminId);
    // company_user oluştur, sonra viewer'a çevirmeye çalış.
    await createUser(newUserInput({ companyId, username: 'firma_move' }), adminId, pool);
    const cu = (await listUsers(pool)).find((u) => u.role === 'company_user');
    const toViewer = await updateUserRole(cu.id, 'viewer', adminId, pool);
    assert.equal(toViewer.ok, false);
    assert.equal(toViewer.status, 400);
    // viewer'ı company_user'a çevirmeye çalış.
    await createUser({ username: 'sade_viewer', fullName: 'Sade Viewer', password: 'ViewerParola123!', passwordConfirmation: 'ViewerParola123!', role: 'viewer' }, adminId, pool);
    const v = (await listUsers(pool)).find((u) => u.username === 'sade_viewer');
    const toCompany = await updateUserRole(v.id, 'company_user', adminId, pool);
    assert.equal(toCompany.ok, false);
    assert.equal(toCompany.status, 400);
  });
});
