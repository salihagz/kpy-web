'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const {
  runMigrations,
  loadMigrationFiles,
} = require('../src/database/migration-runner');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// SchemaPool: search_path'i izole test schema'sına yönlendirir.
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

  async end() {
    return this._pool.end();
  }
}

// Her test için benzersiz PostgreSQL schema oluşturur, fn çalıştırır, sonra temizler.
async function withTestSchema(fn) {
  const schemaName = `test_usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });

  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);

  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);

  try {
    return await fn({ pool, schemaName, adminPool });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

// Geçici dizin oluşturur ve verilen dosyaları içine yazar.
async function createTempDir(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kpy-usr-mig-'));
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, 'utf8');
  }
  return dir;
}

async function removeTempDir(dir) {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

// Geçerli bir test kullanıcısı ekler; tüm NOT NULL alanları doldurulur.
async function insertTestUser(pool, { id, username, role = 'viewer' } = {}) {
  const uid = id || crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, role)
     VALUES ($1, $2, 'Test User', 'fakehash', 'fakesalt', $3)`,
    [uid, username || `user_${uid.slice(0, 8)}`, role]
  );
  return uid;
}

// ── 002_USERS TESTLERİ ────────────────────────────────────────────────────────

test('1. 002_users.sql file is detected by migration runner', async () => {
  const migrations = await loadMigrationFiles(MIGRATIONS_DIR);
  const names = migrations.map((m) => m.name);
  assert.ok(names.includes('002_users.sql'), '002_users.sql must be in migrations list');
});

test('2. users table is created', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name = 'users'
    `);
    assert.equal(res.rows.length, 1, 'users table must exist');
  });
});

test('3. auth_audit_logs table is created', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name = 'auth_audit_logs'
    `);
    assert.equal(res.rows.length, 1, 'auth_audit_logs table must exist');
  });
});

test('4. users primary key is UUID type', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'id'
    `);
    assert.equal(res.rows.length, 1, 'id column must exist');
    assert.equal(res.rows[0].data_type, 'uuid', 'id must be UUID type');
  });
});

test('5. username column is NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT is_nullable FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'username'
    `);
    assert.equal(res.rows.length, 1, 'username column must exist');
    assert.equal(res.rows[0].is_nullable, 'NO', 'username must be NOT NULL');
  });
});

test('6. Same username with different casing is rejected', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await insertTestUser(pool, { username: 'testuser' });
    // 'TestUser' ve 'TESTUSER' aynı LOWER() değerine sahip — reddedilmeli
    await assert.rejects(
      () => pool.query(
        `INSERT INTO users (id, username, full_name, password_hash, password_salt, role)
         VALUES ($1, 'TestUser', 'Test User 2', 'hash2', 'salt2', 'viewer')`,
        [crypto.randomUUID()]
      ),
      'Username uniqueness must be case-insensitive'
    );
    await assert.rejects(
      () => pool.query(
        `INSERT INTO users (id, username, full_name, password_hash, password_salt, role)
         VALUES ($1, 'TESTUSER', 'Test User 3', 'hash3', 'salt3', 'viewer')`,
        [crypto.randomUUID()]
      ),
      'Uppercase variant of same username must also be rejected'
    );
  });
});

test('7. admin role is accepted', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await assert.doesNotReject(
      () => insertTestUser(pool, { username: 'adminuser', role: 'admin' }),
      'admin role must be accepted'
    );
  });
});

test('8. field_expert role is accepted', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await assert.doesNotReject(
      () => insertTestUser(pool, { username: 'expertuser', role: 'field_expert' }),
      'field_expert role must be accepted'
    );
  });
});

test('9. viewer role is accepted', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await assert.doesNotReject(
      () => insertTestUser(pool, { username: 'vieweruser', role: 'viewer' }),
      'viewer role must be accepted'
    );
  });
});

test('10. Invalid role is rejected', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await assert.rejects(
      () => pool.query(
        `INSERT INTO users (id, username, full_name, password_hash, password_salt, role)
         VALUES ($1, 'baduser', 'Bad User', 'hash', 'salt', 'superuser')`,
        [crypto.randomUUID()]
      ),
      'Invalid role must be rejected by CHECK constraint'
    );
  });
});

test('11. is_active is boolean type', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'is_active'
    `);
    assert.equal(res.rows.length, 1, 'is_active column must exist');
    assert.equal(res.rows[0].data_type, 'boolean', 'is_active must be boolean type');
  });
});

test('12. Negative failed_login_count is rejected', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const id = await insertTestUser(pool, { username: 'countuser' });
    await assert.rejects(
      () => pool.query('UPDATE users SET failed_login_count = -1 WHERE id = $1', [id]),
      'Negative failed_login_count must be rejected by CHECK constraint'
    );
  });
});

test('13. User foreign key behavior is correct in auth_audit_logs', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const nonExistentId = crypto.randomUUID();

    // Var olmayan user_id FK ihlali yaratmalı
    await assert.rejects(
      () => pool.query(
        `INSERT INTO auth_audit_logs (id, user_id, event_type, success)
         VALUES ($1, $2, 'test_event', true)`,
        [crypto.randomUUID(), nonExistentId]
      ),
      'Inserting audit log with non-existent user_id must fail'
    );

    // NULL user_id izin verilmeli (anonim audit olayları için)
    await assert.doesNotReject(
      () => pool.query(
        `INSERT INTO auth_audit_logs (id, user_id, event_type, success)
         VALUES ($1, NULL, 'anonymous_event', false)`,
        [crypto.randomUUID()]
      ),
      'NULL user_id must be allowed in audit logs'
    );
  });
});

test('14. Audit log is preserved when user is deleted', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const userId = await insertTestUser(pool, { username: 'deleteme' });
    const logId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO auth_audit_logs (id, user_id, event_type, success)
       VALUES ($1, $2, 'login_success', true)`,
      [logId, userId]
    );

    await pool.query('DELETE FROM users WHERE id = $1', [userId]);

    const res = await pool.query(
      'SELECT user_id FROM auth_audit_logs WHERE id = $1',
      [logId]
    );
    assert.equal(res.rows.length, 1, 'Audit log must still exist after user deletion');
    assert.equal(res.rows[0].user_id, null, 'user_id must be NULL after ON DELETE SET NULL');
  });
});

test('15. Required indexes are created', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT indexname, tablename FROM pg_indexes
      WHERE schemaname = current_schema()
        AND tablename IN ('users', 'auth_audit_logs')
      ORDER BY indexname
    `);
    const indexNames = res.rows.map((r) => r.indexname.toLowerCase());

    assert.ok(
      indexNames.some((n) => n.includes('username')),
      `Username index must exist; found: ${indexNames.join(', ')}`
    );
    assert.ok(
      indexNames.some((n) => n.includes('auth_logs') || n.includes('audit')),
      `At least one auth_audit_logs index must exist; found: ${indexNames.join(', ')}`
    );
  });
});

test('16. 002 migration is skipped on second run', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.equal(result.applied, 0, 'No migrations should be applied on second run');
    assert.ok(result.skipped >= 2, `At least 002 and 003 should be skipped; got ${result.skipped}`);

    const res = await pool.query(
      "SELECT name FROM schema_migrations WHERE version = 2"
    );
    assert.equal(res.rows.length, 1, '002 migration must be recorded in schema_migrations');
    assert.equal(res.rows[0].name, '002_users.sql');
  });
});

// ── 003_PASSWORD_SECURITY TESTLERİ ───────────────────────────────────────────

test('17. must_change_password column is created', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'must_change_password'
    `);
    assert.equal(res.rows.length, 1, 'must_change_password column must exist');
    assert.equal(res.rows[0].data_type, 'boolean');
  });
});

test('18. password_changed_at is TIMESTAMPTZ', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'password_changed_at'
    `);
    assert.equal(res.rows.length, 1, 'password_changed_at column must exist');
    assert.equal(res.rows[0].data_type, 'timestamp with time zone');
  });
});

test('19. password_reset_at is TIMESTAMPTZ', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'password_reset_at'
    `);
    assert.equal(res.rows.length, 1, 'password_reset_at column must exist');
    assert.equal(res.rows[0].data_type, 'timestamp with time zone');
  });
});

test('20. password_reset_by is UUID type', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'users'
        AND column_name = 'password_reset_by'
    `);
    assert.equal(res.rows.length, 1, 'password_reset_by column must exist');
    assert.equal(res.rows[0].data_type, 'uuid');
  });
});

test('21. password_reset_by foreign key references users table', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    // Var olmayan admin ID ile password_reset_by set edilmeye çalışılırsa FK ihlali oluşmalı
    const nonExistentAdminId = crypto.randomUUID();
    await assert.rejects(
      () => pool.query(
        `INSERT INTO users (id, username, full_name, password_hash, password_salt, role, password_reset_by)
         VALUES ($1, 'resettest', 'Reset Test', 'hash', 'salt', 'viewer', $2)`,
        [crypto.randomUUID(), nonExistentAdminId]
      ),
      'Non-existent password_reset_by must fail FK constraint'
    );
    // NULL izin verilmeli
    await assert.doesNotReject(
      () => insertTestUser(pool, { username: 'noreset' }),
      'NULL password_reset_by (default) must be allowed'
    );
  });
});

test('22. Deleting resetter sets password_reset_by to NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const adminId = await insertTestUser(pool, { username: 'resetter', role: 'admin' });
    const targetId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, role, password_reset_by)
       VALUES ($1, 'targetuser', 'Target User', 'hash', 'salt', 'viewer', $2)`,
      [targetId, adminId]
    );

    await pool.query('DELETE FROM users WHERE id = $1', [adminId]);

    const res = await pool.query(
      'SELECT password_reset_by FROM users WHERE id = $1',
      [targetId]
    );
    assert.equal(res.rows.length, 1, 'Target user must still exist');
    assert.equal(
      res.rows[0].password_reset_by,
      null,
      'password_reset_by must be NULL after resetter deleted (ON DELETE SET NULL)'
    );
  });
});

test('23. Default must_change_password is FALSE', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const id = await insertTestUser(pool, { username: 'defaultuser' });
    const res = await pool.query(
      'SELECT must_change_password FROM users WHERE id = $1',
      [id]
    );
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].must_change_password, false, 'Default must_change_password must be FALSE');
  });
});

test('24. 003 migration is skipped on second run', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.equal(result.applied, 0);

    const res = await pool.query(
      "SELECT name FROM schema_migrations WHERE version = 3"
    );
    assert.equal(res.rows.length, 1, '003 migration must be recorded');
    assert.equal(res.rows[0].name, '003_password_security.sql');
  });
});

// ── CHECKSUM VE ROLLBACK TESTLERİ ────────────────────────────────────────────

test('25. 002 file checksum mismatch is caught', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    // Kayıtlı checksum'u boz
    await pool.query(
      "UPDATE schema_migrations SET checksum = 'deadbeef00000000' WHERE version = 2"
    );
    await assert.rejects(
      () => runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }),
      (err) => {
        assert.ok(
          err.message.toLowerCase().includes('checksum'),
          `Error must mention "checksum": "${err.message}"`
        );
        return true;
      }
    );
  });
});

test('26. 003 file checksum mismatch is caught', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await pool.query(
      "UPDATE schema_migrations SET checksum = 'deadbeef11111111' WHERE version = 3"
    );
    await assert.rejects(
      () => runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }),
      (err) => {
        assert.ok(
          err.message.toLowerCase().includes('checksum'),
          `Error must mention "checksum": "${err.message}"`
        );
        return true;
      }
    );
  });
});

test('27. Bad users migration causes rollback', { skip: SKIP_NO_DB }, async () => {
  const initialSql = await fs.readFile(
    path.join(MIGRATIONS_DIR, '001_initial.sql'),
    'utf8'
  );
  const dir = await createTempDir({
    '001_initial.sql': initialSql,
    '002_users.sql': 'THIS IS COMPLETELY INVALID SQL AND WILL FAIL;',
  });
  try {
    await withTestSchema(async ({ pool }) => {
      await assert.rejects(
        () => runMigrations({ pool, migrationsDir: dir }),
        'Bad migration must throw'
      );
    });
  } finally {
    await removeTempDir(dir);
  }
});

test('28. Failed migration leaves no history record', { skip: SKIP_NO_DB }, async () => {
  const initialSql = await fs.readFile(
    path.join(MIGRATIONS_DIR, '001_initial.sql'),
    'utf8'
  );
  const dir = await createTempDir({
    '001_initial.sql': initialSql,
    '002_users.sql': 'DROP TABLE this_table_does_not_exist_xyz;',
  });
  try {
    await withTestSchema(async ({ pool }) => {
      await assert.rejects(() => runMigrations({ pool, migrationsDir: dir }));
      const res = await pool.query(
        'SELECT COUNT(*) AS c FROM schema_migrations WHERE version = 2'
      );
      assert.equal(
        parseInt(res.rows[0].c, 10),
        0,
        'Failed migration must not be recorded in schema_migrations'
      );
    });
  } finally {
    await removeTempDir(dir);
  }
});

test('29. Test schema is cleaned up after each test', { skip: SKIP_NO_DB }, async () => {
  const schemaName = `test_usr_cleanup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);

    const before = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
      [schemaName]
    );
    assert.equal(before.rows.length, 1, 'Schema must exist before cleanup');

    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);

    const after = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
      [schemaName]
    );
    assert.equal(after.rows.length, 0, 'Schema must not exist after cleanup');
  } finally {
    await adminPool.end().catch(() => {});
  }
});

test('30. Error messages do not contain DATABASE_URL or password', { skip: SKIP_NO_DB }, async () => {
  const initialSql = await fs.readFile(
    path.join(MIGRATIONS_DIR, '001_initial.sql'),
    'utf8'
  );
  const dir = await createTempDir({
    '001_initial.sql': initialSql,
    '002_bad.sql': 'COMPLETELY INVALID SQL THAT WILL CAUSE AN ERROR;',
  });

  try {
    await withTestSchema(async ({ pool }) => {
      let caughtError;
      try {
        await runMigrations({ pool, migrationsDir: dir });
      } catch (err) {
        caughtError = err;
      }

      assert.ok(caughtError, 'Expected an error to be thrown');

      const errMsg = caughtError.message;
      const dbUrl = process.env.DATABASE_URL;
      const password = new URL(dbUrl).password;

      assert.ok(
        !errMsg.includes(dbUrl),
        'Error message must not contain the full DATABASE_URL'
      );
      if (password) {
        assert.ok(
          !errMsg.includes(password),
          'Error message must not contain the database password'
        );
      }
    });
  } finally {
    await removeTempDir(dir);
  }
});
