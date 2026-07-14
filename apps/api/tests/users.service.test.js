'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const {
  validateRole,
  validateActiveStatus,
  validateUserId,
} = require('../src/validation/users.validation');
const {
  listUsers,
  getUserById,
  createUser,
  updateUserRole,
  setUserActive,
  adminResetPassword,
} = require('../src/services/users.service');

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
  const schemaName = `test_usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function seedAdmin(pool) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('AdminParola123');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password)
     VALUES ($1, 'admin1', 'Admin Bir', $2, $3, 'scrypt', 'admin', true, false)`,
    [id, hash, salt]
  );
  return id;
}

async function seedUser(pool, overrides = {}) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('UserParola123');
  const id = crypto.randomUUID();
  const username = overrides.username || ('user_' + crypto.randomBytes(3).toString('hex'));
  const role = overrides.role || 'field_expert';
  const isActive = overrides.isActive !== undefined ? overrides.isActive : true;
  const mustChange = overrides.mustChangePassword !== undefined ? overrides.mustChangePassword : false;
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active, must_change_password)
     VALUES ($1, $2, 'Kullanici', $3, $4, 'scrypt', $5, $6, $7)`,
    [id, username, hash, salt, role, isActive, mustChange]
  );
  return id;
}

// ── Validation Tests (no DB) ──────────────────────────────────────────────────

test('86. validateRole geçerli rolleri kabul eder', () => {
  assert.equal(validateRole('admin'), null);
  assert.equal(validateRole('field_expert'), null);
  assert.equal(validateRole('viewer'), null);
});

test('87. validateRole geçersiz rol hata döner', () => {
  assert.ok(typeof validateRole('superadmin') === 'string');
  assert.ok(typeof validateRole('') === 'string');
  assert.ok(typeof validateRole(null) === 'string');
});

test('88. validateActiveStatus boolean kabul eder', () => {
  assert.equal(validateActiveStatus(true), null);
  assert.equal(validateActiveStatus(false), null);
});

test('89. validateActiveStatus string reddeder', () => {
  assert.ok(typeof validateActiveStatus('true') === 'string');
  assert.ok(typeof validateActiveStatus(1) === 'string');
  assert.ok(typeof validateActiveStatus(null) === 'string');
});

test('90. validateUserId geçerli UUID kabul eder', () => {
  assert.equal(validateUserId(crypto.randomUUID()), null);
});

test('91. validateUserId geçersiz format hata döner', () => {
  assert.ok(typeof validateUserId('not-a-uuid') === 'string');
  assert.ok(typeof validateUserId('') === 'string');
  assert.ok(typeof validateUserId(123) === 'string');
});

// ── listUsers Tests ───────────────────────────────────────────────────────────

test('92. listUsers boş sistemde boş dizi döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const users = await listUsers(pool);
    assert.ok(Array.isArray(users));
    assert.equal(users.length, 0);
  });
});

test('93. listUsers kullanıcıları döner, hash/salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedAdmin(pool);
    const users = await listUsers(pool);
    assert.equal(users.length, 1);
    const u = users[0];
    assert.ok(!('password_hash' in u));
    assert.ok(!('password_salt' in u));
    assert.ok(!('passwordHash' in u));
    assert.ok(!('passwordSalt' in u));
  });
});

test('94. listUsers doğru alanları döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedAdmin(pool);
    const users = await listUsers(pool);
    const u = users[0];
    assert.ok('id' in u);
    assert.ok('username' in u);
    assert.ok('fullName' in u);
    assert.ok('role' in u);
    assert.ok('isActive' in u);
    assert.ok('failedLoginCount' in u);
    assert.ok('createdAt' in u);
    assert.ok('updatedAt' in u);
  });
});

// ── getUserById Tests ─────────────────────────────────────────────────────────

test('95. getUserById var olan kullanıcıyı döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const id = await seedAdmin(pool);
    const user = await getUserById(id, pool);
    assert.ok(user !== null);
    assert.equal(user.id, id);
    assert.equal(user.username, 'admin1');
  });
});

test('96. getUserById bilinmeyen UUID için null döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const user = await getUserById(crypto.randomUUID(), pool);
    assert.equal(user, null);
  });
});

test('97. getUserById UUID olmayan string için null döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const user = await getUserById('not-a-uuid', pool);
    assert.equal(user, null);
  });
});

// ── createUser Tests ──────────────────────────────────────────────────────────

test('98. createUser geçerli input ile ok: true döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await createUser(
      { username: 'newuser', fullName: 'Yeni Kullanici', password: 'Parola12345', passwordConfirmation: 'Parola12345', role: 'viewer' },
      adminId,
      pool
    );
    assert.equal(result.ok, true);
  });
});

test('99. createUser sonrası must_change_password true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    await createUser(
      { username: 'newuser2', fullName: 'Yeni Kullanici', password: 'Parola12345', passwordConfirmation: 'Parola12345', role: 'viewer' },
      adminId,
      pool
    );
    const res = await pool.query('SELECT must_change_password FROM users WHERE username = $1', ['newuser2']);
    assert.equal(res.rows[0].must_change_password, true);
  });
});

test('100. createUser mükerrer kullanıcı adı 409 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    await createUser(
      { username: 'dupuser', fullName: 'Dup', password: 'Parola12345', passwordConfirmation: 'Parola12345', role: 'viewer' },
      adminId,
      pool
    );
    const result = await createUser(
      { username: 'dupuser', fullName: 'Dup2', password: 'Parola12345', passwordConfirmation: 'Parola12345', role: 'viewer' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 409);
  });
});

test('101. createUser geçersiz kullanıcı adı 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await createUser(
      { username: 'a', fullName: 'Test', password: 'Parola12345', passwordConfirmation: 'Parola12345', role: 'viewer' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

test('102. createUser geçersiz rol 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await createUser(
      { username: 'validuser', fullName: 'Test', password: 'Parola12345', passwordConfirmation: 'Parola12345', role: 'god' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

test('103. createUser parola mismatch 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await createUser(
      { username: 'validuser', fullName: 'Test', password: 'Parola12345', passwordConfirmation: 'FarkliParola123', role: 'viewer' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

// ── updateUserRole Tests ──────────────────────────────────────────────────────

test('104. updateUserRole geçerli rol değişikliği ok: true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool, { role: 'viewer' });
    const result = await updateUserRole(userId, 'field_expert', adminId, pool);
    assert.equal(result.ok, true);
    const res = await pool.query('SELECT role FROM users WHERE id = $1', [userId]);
    assert.equal(res.rows[0].role, 'field_expert');
  });
});

test('105. updateUserRole aynı rol no-op ok: true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool, { role: 'viewer' });
    const result = await updateUserRole(userId, 'viewer', adminId, pool);
    assert.equal(result.ok, true);
  });
});

test('106. updateUserRole geçersiz rol 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool);
    const result = await updateUserRole(userId, 'master', adminId, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

test('107. updateUserRole bilinmeyen kullanıcı 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await updateUserRole(crypto.randomUUID(), 'viewer', adminId, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 404);
  });
});

test('108. updateUserRole son aktif admin rolü düşürülemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await updateUserRole(adminId, 'viewer', adminId, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
    assert.ok(result.error.includes('Son aktif'));
  });
});

// ── setUserActive Tests ───────────────────────────────────────────────────────

test('109. setUserActive kullanıcıyı pasifleştirir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool);
    const result = await setUserActive(userId, false, adminId, pool);
    assert.equal(result.ok, true);
    const res = await pool.query('SELECT is_active FROM users WHERE id = $1', [userId]);
    assert.equal(res.rows[0].is_active, false);
  });
});

test('110. setUserActive kullanıcıyı yeniden aktifleştirir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool, { isActive: false });
    const result = await setUserActive(userId, true, adminId, pool);
    assert.equal(result.ok, true);
    const res = await pool.query('SELECT is_active FROM users WHERE id = $1', [userId]);
    assert.equal(res.rows[0].is_active, true);
  });
});

test('111. setUserActive son aktif admin pasifleştirilemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await setUserActive(adminId, false, adminId, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
  });
});

test('112. setUserActive kendi hesabını pasifleştiremez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const admin2Id = await seedUser(pool, { role: 'admin' });
    const result = await setUserActive(admin2Id, false, admin2Id, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
    assert.ok(result.error.includes('Kendi hesabınızı'));
  });
});

test('113. setUserActive bilinmeyen kullanıcı 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await setUserActive(crypto.randomUUID(), false, adminId, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 404);
  });
});

// ── adminResetPassword Tests ──────────────────────────────────────────────────

test('114. adminResetPassword geçerli input ok: true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool);
    const result = await adminResetPassword(
      userId,
      { temporaryPassword: 'YeniGecici123', temporaryPasswordConfirmation: 'YeniGecici123' },
      adminId,
      pool
    );
    assert.equal(result.ok, true);
  });
});

test('115. adminResetPassword sonrası must_change_password true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool, { mustChangePassword: false });
    await adminResetPassword(
      userId,
      { temporaryPassword: 'YeniGecici123', temporaryPasswordConfirmation: 'YeniGecici123' },
      adminId,
      pool
    );
    const res = await pool.query('SELECT must_change_password FROM users WHERE id = $1', [userId]);
    assert.equal(res.rows[0].must_change_password, true);
  });
});

test('116. adminResetPassword kendi parolasını sıfırlayamaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await adminResetPassword(
      adminId,
      { temporaryPassword: 'YeniGecici123', temporaryPasswordConfirmation: 'YeniGecici123' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
  });
});

test('117. adminResetPassword bilinmeyen kullanıcı 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await adminResetPassword(
      crypto.randomUUID(),
      { temporaryPassword: 'YeniGecici123', temporaryPasswordConfirmation: 'YeniGecici123' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 404);
  });
});

test('118. adminResetPassword parola mismatch 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool);
    const result = await adminResetPassword(
      userId,
      { temporaryPassword: 'YeniGecici123', temporaryPasswordConfirmation: 'FarkliParola123' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

test('119. adminResetPassword zayıf parola 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const userId = await seedUser(pool);
    const result = await adminResetPassword(
      userId,
      { temporaryPassword: 'kisa', temporaryPasswordConfirmation: 'kisa' },
      adminId,
      pool
    );
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});

test('120. updateUserRole UUID olmayan id 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const adminId = await seedAdmin(pool);
    const result = await updateUserRole('not-a-uuid', 'viewer', adminId, pool);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  });
});
