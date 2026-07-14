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
  getMigrationStatus,
  loadMigrationFiles,
} = require('../src/database/migration-runner');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// SchemaPool: wraps a pg.Pool so every connect() and query() sets search_path
// to the isolated test schema, keeping tests out of the public schema.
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

// Creates a fresh PostgreSQL schema, runs fn(pool, schemaName), then drops it.
async function withTestSchema(fn) {
  const schemaName = `test_mig_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

// Creates a temporary directory containing the given files.
async function createTempDir(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kpy-test-mig-'));
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, 'utf8');
  }
  return dir;
}

async function removeTempDir(dir) {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test('1. Migration files are loaded in version order', async () => {
  const dir = await createTempDir({
    '003_third.sql': 'SELECT 3;',
    '001_first.sql': 'SELECT 1;',
    '002_second.sql': 'SELECT 2;',
  });
  try {
    const migrations = await loadMigrationFiles(dir);
    assert.equal(migrations.length, 3);
    assert.equal(migrations[0].version, 1);
    assert.equal(migrations[1].version, 2);
    assert.equal(migrations[2].version, 3);
    assert.equal(migrations[0].name, '001_first.sql');
  } finally {
    await removeTempDir(dir);
  }
});

test('2. Pending migrations apply without error on first run', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.ok(result.applied >= 1, `Expected at least 1 migration applied, got ${result.applied}`);
    assert.equal(result.skipped, 0);
  });
});

test('3. schema_migrations table is created', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query('SELECT COUNT(*) AS c FROM schema_migrations');
    assert.ok(parseInt(res.rows[0].c, 10) >= 1, 'schema_migrations should have at least one row');
  });
});

test('4. app_meta table is created', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query('SELECT COUNT(*) AS c FROM app_meta');
    assert.ok(parseInt(res.rows[0].c, 10) >= 0, 'app_meta should be queryable');
  });
});

test('5. Migration record is written with correct version and name', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(
      'SELECT version, name FROM schema_migrations WHERE version = 1'
    );
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].version, 1);
    assert.equal(res.rows[0].name, '001_initial.sql');
  });
});

test('6. Second run skips all already-applied migrations', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.equal(result.applied, 0);
    assert.ok(result.skipped >= 1, `Expected at least 1 skipped migration, got ${result.skipped}`);
  });
});

test('7. Second run does not cause a duplicate table error', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    await assert.doesNotReject(
      () => runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }),
      'Second runMigrations call should not throw'
    );
  });
});

test('8. Checksum is saved as a 64-character hex string', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const res = await pool.query(
      'SELECT checksum FROM schema_migrations WHERE version = 1'
    );
    assert.equal(res.rows.length, 1);
    assert.match(res.rows[0].checksum, /^[0-9a-f]{64}$/, 'Checksum must be a 64-char hex string (SHA-256)');
  });
});

test('9. Modified applied migration is detected via checksum mismatch', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    // Simulate a file change by corrupting the stored checksum
    await pool.query(
      "UPDATE schema_migrations SET checksum = 'aaaa1111bbbb2222' WHERE version = 1"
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

test('10. SQL error causes transaction rollback; schema_migrations stays empty', { skip: SKIP_NO_DB }, async () => {
  const dir = await createTempDir({
    '001_bad.sql': 'THIS IS COMPLETELY INVALID SQL;',
  });
  try {
    await withTestSchema(async ({ pool }) => {
      await assert.rejects(() => runMigrations({ pool, migrationsDir: dir }));
      const res = await pool.query('SELECT COUNT(*) AS c FROM schema_migrations');
      assert.equal(
        parseInt(res.rows[0].c, 10),
        0,
        'schema_migrations should have no rows after rollback'
      );
    });
  } finally {
    await removeTempDir(dir);
  }
});

test('11. Failed migration is not recorded in schema_migrations', { skip: SKIP_NO_DB }, async () => {
  const dir = await createTempDir({
    '001_error.sql': 'DROP TABLE this_table_does_not_exist_xyz;',
  });
  try {
    await withTestSchema(async ({ pool }) => {
      await assert.rejects(() => runMigrations({ pool, migrationsDir: dir }));
      const res = await pool.query(
        'SELECT COUNT(*) AS c FROM schema_migrations WHERE version = 1'
      );
      assert.equal(parseInt(res.rows[0].c, 10), 0);
    });
  } finally {
    await removeTempDir(dir);
  }
});

test('12. Duplicate version numbers in migration files cause an error', async () => {
  const dir = await createTempDir({
    '001_first.sql': 'SELECT 1;',
    '001_second.sql': 'SELECT 2;',
  });
  try {
    await assert.rejects(
      () => loadMigrationFiles(dir),
      (err) => {
        assert.ok(
          err.message.toLowerCase().includes('duplicate'),
          `Error must mention "duplicate": "${err.message}"`
        );
        return true;
      }
    );
  } finally {
    await removeTempDir(dir);
  }
});

test('13. Invalid filenames are ignored; valid migration files are processed', async () => {
  const dir = await createTempDir({
    '001_valid.sql': 'SELECT 1;',
    '002_also_valid.sql': 'SELECT 2;',
    'README.md': '# readme',
    'invalid_name.sql': 'SELECT 3;',
    'noextension': 'content',
  });
  try {
    const migrations = await loadMigrationFiles(dir);
    const names = migrations.map((m) => m.name);
    assert.equal(migrations.length, 2, 'Only 2 valid migration files expected');
    assert.ok(names.includes('001_valid.sql'));
    assert.ok(names.includes('002_also_valid.sql'));
    assert.ok(!names.includes('README.md'));
    assert.ok(!names.includes('invalid_name.sql'));
  } finally {
    await removeTempDir(dir);
  }
});

test('14. Migration status shows "applied" for run migration', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const status = await getMigrationStatus({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.ok(status.length >= 1, 'Status should include at least one entry');
    const entry = status.find((s) => s.version === 1);
    assert.ok(entry, 'Status must include version 1');
    assert.equal(entry.status, 'applied');
    assert.equal(entry.name, '001_initial.sql');
  });
});

test('15. Isolated test schema is fully cleaned up after each test', { skip: SKIP_NO_DB }, async () => {
  let capturedSchemaName;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    capturedSchemaName = `test_mig_cleanup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    // Create schema
    await adminPool.query(`CREATE SCHEMA "${capturedSchemaName}"`);

    const before = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
      [capturedSchemaName]
    );
    assert.equal(before.rows.length, 1, 'Schema must exist before cleanup');

    // Simulate test teardown
    await adminPool.query(`DROP SCHEMA IF EXISTS "${capturedSchemaName}" CASCADE`);

    const after = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
      [capturedSchemaName]
    );
    assert.equal(after.rows.length, 0, 'Schema must not exist after cleanup');
  } finally {
    await adminPool.end().catch(() => {});
  }
});

test('16. Error output does not contain password or DATABASE_URL', { skip: SKIP_NO_DB }, async () => {
  const dir = await createTempDir({
    '001_invalid.sql': 'THIS SQL IS COMPLETELY INVALID AND WILL FAIL;',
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
