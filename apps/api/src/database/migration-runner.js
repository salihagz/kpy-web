'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const MIGRATION_LOCK_KEY = 7374958;
const MIGRATION_PATTERN = /^(\d+)_[a-z0-9_-]+\.sql$/;
const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, '../../../../database/migrations');

const BOOTSTRAP_SQL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER      PRIMARY KEY,
    name       TEXT         NOT NULL,
    checksum   TEXT         NOT NULL,
    applied_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`;

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Loads, validates, and sorts migration files from the given directory.
 * Files not matching NNN_name.sql are silently skipped.
 * Duplicate version numbers cause an error.
 */
async function loadMigrationFiles(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    throw new Error(`Cannot read migrations directory: ${err.message}`);
  }

  const migrations = [];

  for (const entry of entries) {
    const match = entry.match(MIGRATION_PATTERN);
    if (!match) {
      if (!entry.startsWith('.')) {
        console.log(`[migrate] Ignoring non-migration file: ${entry}`);
      }
      continue;
    }
    migrations.push({ version: parseInt(match[1], 10), name: entry });
  }

  migrations.sort((a, b) => a.version - b.version);

  for (let i = 1; i < migrations.length; i++) {
    if (migrations[i].version === migrations[i - 1].version) {
      throw new Error(
        `Duplicate migration version ${migrations[i].version}: ` +
        `"${migrations[i - 1].name}" and "${migrations[i].name}"`
      );
    }
  }

  for (const m of migrations) {
    const content = await fs.readFile(path.join(dir, m.name), 'utf8');
    m.sql = content;
    m.checksum = sha256(content);
  }

  return migrations;
}

async function bootstrap(pool) {
  await pool.query(BOOTSTRAP_SQL);
}

async function getAppliedMap(pool) {
  const res = await pool.query(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version'
  );
  return new Map(res.rows.map((r) => [r.version, r]));
}

async function applySingleMigration(pool, migration) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(migration.sql);
    await client.query(
      'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
      [migration.version, migration.name, migration.checksum]
    );
    await client.query('COMMIT');
    console.log(`[migrate] Applied: ${migration.name} (v${migration.version})`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Runs all pending migrations in version order.
 *
 * Options:
 *   pool          — pg-compatible pool (created from DATABASE_URL if omitted)
 *   migrationsDir — directory containing migration files (default: database/migrations)
 *
 * Returns { applied, skipped }.
 * The pool is closed when done if it was created internally.
 */
async function runMigrations({ pool, migrationsDir } = {}) {
  const ownPool = !pool;
  const _pool = pool || new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    const dir = migrationsDir || DEFAULT_MIGRATIONS_DIR;

    await bootstrap(_pool);

    const migrations = await loadMigrationFiles(dir);

    if (migrations.length === 0) {
      console.log('[migrate] No migration files found.');
      return { applied: 0, skipped: 0 };
    }

    const lockClient = await _pool.connect();
    let lockAcquired = false;

    try {
      // Wait (with bounded backoff) for the global migration lock instead of
      // failing immediately: a concurrent migration should be allowed to finish
      // first rather than causing a hard error. This also removes a false
      // failure when multiple isolated-schema migrations run at once (tests).
      const LOCK_MAX_ATTEMPTS = 120;   // ~60s total
      const LOCK_RETRY_MS = 500;
      for (let attempt = 0; attempt < LOCK_MAX_ATTEMPTS; attempt++) {
        const lockRes = await lockClient.query(
          'SELECT pg_try_advisory_lock($1)',
          [MIGRATION_LOCK_KEY]
        );
        lockAcquired = lockRes.rows[0].pg_try_advisory_lock;
        if (lockAcquired) break;
        await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
      }

      if (!lockAcquired) {
        throw new Error('[migrate] Another migration process is already running (advisory lock held).');
      }

      const appliedMap = await getAppliedMap(_pool);
      let applied = 0;
      let skipped = 0;

      for (const migration of migrations) {
        const existing = appliedMap.get(migration.version);

        if (existing) {
          if (existing.checksum !== migration.checksum) {
            throw new Error(
              `[migrate] Checksum mismatch for "${migration.name}" (v${migration.version}). ` +
              `Migration file was modified after being applied.`
            );
          }
          console.log(`[migrate] Skipped: ${migration.name} (already applied)`);
          skipped++;
          continue;
        }

        await applySingleMigration(_pool, migration);
        applied++;
      }

      console.log(`[migrate] Complete. Applied: ${applied}, Skipped: ${skipped}`);
      return { applied, skipped };

    } finally {
      if (lockAcquired) {
        try {
          await lockClient.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
        } catch {
          // ignore unlock error
        }
      }
      lockClient.release();
    }

  } finally {
    if (ownPool) {
      await _pool.end().catch(() => {});
    }
  }
}

/**
 * Returns migration status without modifying the database.
 * Each entry has: { version, name, status: 'applied' | 'pending' | 'checksum-mismatch' }
 */
async function getMigrationStatus({ pool, migrationsDir } = {}) {
  const ownPool = !pool;
  const _pool = pool || new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    const dir = migrationsDir || DEFAULT_MIGRATIONS_DIR;
    const migrations = await loadMigrationFiles(dir);

    const tableCheck = await _pool.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = current_schema()
        AND table_name = 'schema_migrations'
      ) AS "exists"
    `);

    if (!tableCheck.rows[0].exists) {
      return migrations.map((m) => ({ version: m.version, name: m.name, status: 'pending' }));
    }

    const appliedMap = await getAppliedMap(_pool);

    return migrations.map((m) => {
      const existing = appliedMap.get(m.version);
      if (!existing) return { version: m.version, name: m.name, status: 'pending' };
      if (existing.checksum !== m.checksum) return { version: m.version, name: m.name, status: 'checksum-mismatch' };
      return { version: m.version, name: m.name, status: 'applied' };
    });

  } finally {
    if (ownPool) {
      await _pool.end().catch(() => {});
    }
  }
}

module.exports = { runMigrations, getMigrationStatus, loadMigrationFiles };
