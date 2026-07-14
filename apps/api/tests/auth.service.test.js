'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { hashPassword, verifyPassword } = require('../src/auth/password');
const { normalizeUsername, validateFullName, validatePassword } = require('../src/validation/auth.validation');
const { getPermissionsForRole, hasPermission } = require('../src/auth/permissions');
const { runMigrations } = require('../src/database/migration-runner');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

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
    return await fn({ pool, schemaName });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

// ── Password Tests ────────────────────────────────────────────────────────────

test('1. hashPassword döndürdüğü nesne hash ve salt string içerir', async () => {
  const result = await hashPassword('TestParola123');
  assert.equal(typeof result.hash, 'string', 'hash string olmalı');
  assert.equal(typeof result.salt, 'string', 'salt string olmalı');
  assert.ok(result.hash.length > 0, 'hash boş olmamalı');
  assert.ok(result.salt.length > 0, 'salt boş olmamalı');
});

test('2. hash ve salt geçerli hex string', async () => {
  const { hash, salt } = await hashPassword('TestParola123');
  assert.ok(/^[0-9a-f]+$/.test(hash), 'hash hex olmalı');
  assert.ok(/^[0-9a-f]+$/.test(salt), 'salt hex olmalı');
  assert.equal(hash.length, 128, 'hash 64 byte = 128 hex karakter olmalı');
  assert.equal(salt.length, 32, 'salt 16 byte = 32 hex karakter olmalı');
});

test('3. İki ayrı hashPassword çağrısı farklı salt üretir', async () => {
  const r1 = await hashPassword('AyniParola123');
  const r2 = await hashPassword('AyniParola123');
  assert.notEqual(r1.salt, r2.salt, 'Her çağrı farklı salt üretmeli');
  assert.notEqual(r1.hash, r2.hash, 'Farklı salt → farklı hash');
});

test('4. verifyPassword doğru parola için true döner', async () => {
  const password = 'DogruParola123';
  const { hash, salt } = await hashPassword(password);
  const ok = await verifyPassword(password, hash, salt);
  assert.equal(ok, true);
});

test('5. verifyPassword yanlış parola için false döner', async () => {
  const { hash, salt } = await hashPassword('DogruParola123');
  const ok = await verifyPassword('YanlisParola123', hash, salt);
  assert.equal(ok, false);
});

test('6. verifyPassword boş string için false döner', async () => {
  const { hash, salt } = await hashPassword('DogruParola123');
  const ok = await verifyPassword('', hash, salt);
  assert.equal(ok, false);
});

test('7. verifyPassword desteklenmeyen algoritma için hata fırlatır', async () => {
  const { hash, salt } = await hashPassword('TestParola123');
  await assert.rejects(
    () => verifyPassword('TestParola123', hash, salt, 'bcrypt'),
    { message: /Desteklenmeyen parola algoritması/ }
  );
});

// ── normalizeUsername Tests ───────────────────────────────────────────────────

test('8. normalizeUsername geçerli kullanıcı adını küçük harf ve trim ile döndürür', () => {
  assert.equal(normalizeUsername('  Admin  '), 'admin');
  assert.equal(normalizeUsername('User.Name'), 'user.name');
  assert.equal(normalizeUsername('test-user_01'), 'test-user_01');
});

test('9. normalizeUsername çok kısa kullanıcı adı için null döner', () => {
  assert.equal(normalizeUsername('ab'), null);
  assert.equal(normalizeUsername(''), null);
  assert.equal(normalizeUsername('  a  '), null);
});

test('10. normalizeUsername 50 karakterden uzun için null döner', () => {
  const long = 'a'.repeat(51);
  assert.equal(normalizeUsername(long), null);
});

test('11. normalizeUsername geçersiz karakter için null döner', () => {
  assert.equal(normalizeUsername('user name'), null);
  assert.equal(normalizeUsername('user@name'), null);
  assert.equal(normalizeUsername('user!'), null);
  assert.equal(normalizeUsername('ÜserName'), null);
});

test('12. normalizeUsername string olmayan girdi için null döner', () => {
  assert.equal(normalizeUsername(null), null);
  assert.equal(normalizeUsername(123), null);
  assert.equal(normalizeUsername(undefined), null);
});

// ── validatePassword Tests ────────────────────────────────────────────────────

test('13. validatePassword geçerli parola için null döner', () => {
  assert.equal(validatePassword('Parola12345', 'admin'), null);
  assert.equal(validatePassword('AbcDef1234', 'user'), null);
});

test('14. validatePassword 10 karakterden kısa parola reddeder', () => {
  const err = validatePassword('Abc12345', 'user');
  assert.ok(err !== null, 'Kısa parola reddedilmeli');
  assert.ok(err.includes('10'), 'Hata mesajı karakter limitini belirtmeli');
});

test('15. validatePassword harf içermeyen parola reddeder', () => {
  const err = validatePassword('1234567890', 'user');
  assert.ok(err !== null);
  assert.ok(err.includes('harf'));
});

test('16. validatePassword rakam içermeyen parola reddeder', () => {
  const err = validatePassword('AaBbCcDdEe', 'user');
  assert.ok(err !== null);
  assert.ok(err.includes('rakam'));
});

test('17. validatePassword username ile aynı parola reddeder', () => {
  const err = validatePassword('adminadmin1', 'adminadmin1');
  assert.ok(err !== null);
  assert.ok(err.includes('kullanıcı adı'));
});

// ── validateFullName Tests ────────────────────────────────────────────────────

test('18. validateFullName geçerli ad soyadı trim ederek döndürür', () => {
  assert.equal(validateFullName('  Ali Veli  '), 'Ali Veli');
  assert.equal(validateFullName('Ahmet'), 'Ahmet');
});

test('19. validateFullName çok kısa için null döner', () => {
  assert.equal(validateFullName('Ab'), null);
  assert.equal(validateFullName(''), null);
});

test('20. validateFullName 100 karakterden uzun için null döner', () => {
  assert.equal(validateFullName('A'.repeat(101)), null);
});

// ── Permissions Tests ─────────────────────────────────────────────────────────

test('21. getPermissionsForRole admin için tam liste döner', () => {
  const perms = getPermissionsForRole('admin');
  assert.ok(perms.includes('users.manage'), 'Admin users.manage iznine sahip olmalı');
  assert.ok(perms.includes('backups.manage'), 'Admin backups.manage iznine sahip olmalı');
  assert.ok(perms.includes('companies.view'));
});

test('22. getPermissionsForRole viewer için kısıtlı liste döner', () => {
  const perms = getPermissionsForRole('viewer');
  assert.ok(perms.includes('companies.view'));
  assert.ok(!perms.includes('users.manage'), 'Viewer users.manage iznine sahip olmamalı');
  assert.ok(!perms.includes('backups.manage'));
});

test('23. getPermissionsForRole bilinmeyen rol için boş dizi döner', () => {
  const perms = getPermissionsForRole('unknown_role');
  assert.deepEqual(perms, []);
});

test('24. hasPermission doğru rol/izin için true döner', () => {
  assert.equal(hasPermission('admin', 'users.manage'), true);
  assert.equal(hasPermission('field_expert', 'companies.view'), true);
  assert.equal(hasPermission('viewer', 'reports.view'), true);
});

test('25. hasPermission yetersiz rol için false döner', () => {
  assert.equal(hasPermission('viewer', 'users.manage'), false);
  assert.equal(hasPermission('field_expert', 'backups.manage'), false);
  assert.equal(hasPermission('viewer', 'companies.manage'), false);
});

// ── Auth Service DB Tests ─────────────────────────────────────────────────────

test('26. getBootstrapStatus boş sistemde requiresFirstAdmin: true döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const authService = require('../src/services/auth.service');
    const status = await authService.getBootstrapStatus(pool);
    assert.equal(status.requiresFirstAdmin, true);
  });
});

test('27. createFirstAdmin geçersiz kullanıcı adı için 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const authService = require('../src/services/auth.service');
    const result = await authService.createFirstAdmin(
      { username: 'a!', fullName: 'Test User', password: 'TestParola123', passwordConfirmation: 'TestParola123' },
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

test('28. createFirstAdmin parola eşleşmiyorsa 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const authService = require('../src/services/auth.service');
    const result = await authService.createFirstAdmin(
      { username: 'testadmin', fullName: 'Test Admin', password: 'TestParola123', passwordConfirmation: 'FarkliParola123' },
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.ok(result.error.includes('eşleşmiyor'));
  });
});

test('29. createFirstAdmin başarılı oluşturma sonrası requiresFirstAdmin: false', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const authService = require('../src/services/auth.service');

    const result = await authService.createFirstAdmin(
      { username: 'testadmin', fullName: 'Test Admin', password: 'TestParola123', passwordConfirmation: 'TestParola123' },
      pool
    );
    assert.equal(result.ok, true);
    assert.equal(result.user.role, 'admin');

    const status = await authService.getBootstrapStatus(pool);
    assert.equal(status.requiresFirstAdmin, false);
  });
});

test('30. login yanlış parola için GENERIC_ERROR ile 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const authService = require('../src/services/auth.service');
    await authService.createFirstAdmin(
      { username: 'logintest', fullName: 'Login Test', password: 'TestParola123', passwordConfirmation: 'TestParola123' },
      pool
    );

    const result = await authService.login({ username: 'logintest', password: 'YanlisParola' }, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 401);
    // Generic hata — parola ipucu verilmez
    assert.ok(!result.error.toLowerCase().includes('yanliş'));
  });
});

test('31. login başarılı giriş user nesnesini döner (hash/salt yok)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const authService = require('../src/services/auth.service');
    await authService.createFirstAdmin(
      { username: 'logintest2', fullName: 'Login Test2', password: 'TestParola123', passwordConfirmation: 'TestParola123' },
      pool
    );

    const result = await authService.login({ username: 'logintest2', password: 'TestParola123' }, pool);
    assert.equal(result.ok, true);
    assert.ok(result.user.id, 'id mevcut olmalı');
    assert.equal(result.user.username, 'logintest2');
    assert.equal(result.user.role, 'admin');
    assert.ok(!('password_hash' in result.user), 'password_hash response\'da olmamalı');
    assert.ok(!('password_salt' in result.user), 'password_salt response\'da olmamalı');
  });
});
