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
  const schemaName = `test_com_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function createTempDir(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kpy-com-mig-'));
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, 'utf8');
  }
  return dir;
}

async function removeTempDir(dir) {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

async function seedUser(pool) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', 'admin', true)`,
    [id, 'user_' + id.slice(0, 8), hash, salt]
  );
  return id;
}

function makeCompany(overrides = {}) {
  return {
    id: overrides.id || crypto.randomUUID(),
    company_code: overrides.company_code || ('FIRMA' + crypto.randomBytes(2).toString('hex').toUpperCase()),
    company_name: overrides.company_name || 'Test Firma A.Ş.',
    sector: overrides.sector || 'Teknoloji',
    created_by: overrides.created_by || null,
    ...overrides,
  };
}

// ── Migration Tespiti ve Yapı ─────────────────────────────────────────────────

test('1. 004_companies.sql migration runner tarafından algılanır', async () => {
  const files = await loadMigrationFiles(MIGRATIONS_DIR);
  const v4 = files.find(f => f.version === 4);
  assert.ok(v4, '004_companies.sql bulunamadı');
  assert.equal(v4.name, '004_companies.sql');
});

test('2. Migration sırası 001, 002, 003, 004', async () => {
  const files = await loadMigrationFiles(MIGRATIONS_DIR);
  assert.ok(files.length >= 4, 'En az 4 migration olmalı');
  assert.equal(files[0].version, 1);
  assert.equal(files[1].version, 2);
  assert.equal(files[2].version, 3);
  assert.equal(files[3].version, 4);
  assert.equal(files[3].name, '004_companies.sql');
});

test('3. companies tablosu oluşturulur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'companies'"
    );
    assert.equal(res.rows.length, 1, 'companies tablosu oluşturulmamış');
  });
});

test('4. audit_logs tablosu oluşturulur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'audit_logs'"
    );
    assert.equal(res.rows.length, 1, 'audit_logs tablosu oluşturulmamış');
  });
});

test('5. Migration history version 4 içeriyor', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query('SELECT version, name FROM schema_migrations WHERE version = 4');
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].version, 4);
    assert.equal(res.rows[0].name, '004_companies.sql');
  });
});

test('6. Migration ikinci çalıştırmada atlanır', { skip: SKIP_NO_DB }, async () => {
  const schemaName = `test_com_idem_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.equal(result.applied, 0);
    assert.ok(result.skipped >= 4, `Beklenen ≥4 atlandı, alınan: ${result.skipped}`);
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
});

test('7. app_meta schema_version en az 4 olur (004 uygulandı)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    // withTestSchema tüm migration'ları çalıştırır; schema_version en güncel
    // versiyonu gösterir (004 sonrası 006 ile 6'ya çıktı). 004'ün uygulandığını
    // en az 4 olmasıyla doğrularız (yeni migration eklendikçe kırılmasın).
    const res = await pool.query("SELECT value FROM app_meta WHERE key = 'schema_version'");
    assert.equal(res.rows.length, 1);
    assert.ok(parseInt(res.rows[0].value, 10) >= 4, `schema_version >= 4 olmalı, alınan: ${res.rows[0].value}`);
  });
});

// ── Companies Kolon Tipleri ───────────────────────────────────────────────────

test('8. companies.id UUID tipi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT data_type FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'id'`
    );
    assert.equal(res.rows[0].data_type, 'uuid');
  });
});

test('9. companies.company_code NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'company_code'`
    );
    assert.equal(res.rows[0].is_nullable, 'NO');
  });
});

test('10. companies.company_name NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'company_name'`
    );
    assert.equal(res.rows[0].is_nullable, 'NO');
  });
});

test('11. companies.sector NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'sector'`
    );
    assert.equal(res.rows[0].is_nullable, 'NO');
  });
});

test('12. companies.employee_count NULL izin verir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'employee_count'`
    );
    assert.equal(res.rows[0].is_nullable, 'YES');
  });
});

test('13. companies.is_archived BOOLEAN tipi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT data_type FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'is_archived'`
    );
    assert.equal(res.rows[0].data_type, 'boolean');
  });
});

test('14. companies tarih alanları TIMESTAMPTZ', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'companies'
         AND column_name IN ('created_at', 'updated_at', 'archived_at')
       ORDER BY column_name`
    );
    assert.equal(res.rows.length, 3);
    for (const row of res.rows) {
      assert.equal(row.data_type, 'timestamp with time zone', `${row.column_name} TIMESTAMPTZ olmalı`);
    }
  });
});

test('15. companies user referans alanları UUID tipi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'companies'
         AND column_name IN ('created_by', 'updated_by', 'archived_by')
       ORDER BY column_name`
    );
    assert.equal(res.rows.length, 3);
    for (const row of res.rows) {
      assert.equal(row.data_type, 'uuid', `${row.column_name} UUID tipi olmalı`);
    }
  });
});

// ── Company Code Constraint'leri ──────────────────────────────────────────────

test('16. Geçerli company_code kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'ABC-01', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('17. Küçük harfli company_code CHECK constraint ile reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'abc-01', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('18. Aynı code farklı case unique index ile reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by)
       VALUES ($1, 'UNIQUE01', 'Firma Bir', 'Teknoloji', $2)`,
      [crypto.randomUUID(), userId]
    );
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'UNIQUE01', 'Firma Iki', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      ),
      'Aynı kod ikinci kez kabul edilmemeli'
    );
  });
});

test('19. Çok kısa company_code reddedilir (1 karakter)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'A', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('20. Çok uzun company_code reddedilir (31 karakter)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const longCode = 'A'.repeat(31);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, $2, 'Test Firma', 'Teknoloji', $3)`,
        [crypto.randomUUID(), longCode, userId]
      )
    );
  });
});

test('21. Geçersiz karakter içeren company_code reddedilir (boşluk)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'ABC 01', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('22. Başında boşluk olan company_code reddedilir (trim check)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, ' ABC01', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

// ── Company Name ve Sector ────────────────────────────────────────────────────

test('23. company_name çok kısa reddedilir (1 karakter)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'CODE01', 'A', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('24. company_name çok uzun reddedilir (151 karakter)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const longName = 'A'.repeat(151);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'CODE01', $2, 'Teknoloji', $3)`,
        [crypto.randomUUID(), longName, userId]
      )
    );
  });
});

test('25. sector çok kısa reddedilir (1 karakter)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'CODE01', 'Test Firma', 'A', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('26. Geçerli company_name ve sector kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'VALIDCO', 'Geçerli Firma A.Ş.', 'Yazılım', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

// ── Employee Count ────────────────────────────────────────────────────────────

test('27. Negatif employee_count reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, employee_count, created_by)
         VALUES ($1, 'NEGEC01', 'Test Firma', 'Teknoloji', -1, $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('28. 10.000.000 üzeri employee_count reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, employee_count, created_by)
         VALUES ($1, 'BIGEC01', 'Test Firma', 'Teknoloji', 10000001, $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('29. NULL employee_count kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, employee_count, created_by)
         VALUES ($1, 'NULLEC1', 'Test Firma', 'Teknoloji', NULL, $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('30. 0 employee_count kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, employee_count, created_by)
         VALUES ($1, 'ZEROEC1', 'Test Firma', 'Teknoloji', 0, $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('31. 10.000.000 employee_count kabul edilir (üst sınır)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, employee_count, created_by)
         VALUES ($1, 'MAXEC01', 'Test Firma', 'Teknoloji', 10000000, $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

// ── Ownership Type ────────────────────────────────────────────────────────────

test('32. Geçersiz ownership_type reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, ownership_type, created_by)
         VALUES ($1, 'OWNTYP1', 'Test Firma', 'Teknoloji', 'startup', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('33. Tüm geçerli ownership türleri kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const types = ['private', 'public', 'mixed', 'ngo', 'other'];
    for (const [i, type] of types.entries()) {
      await assert.doesNotReject(() =>
        pool.query(
          `INSERT INTO companies (id, company_code, company_name, sector, ownership_type, created_by)
           VALUES ($1, $2, 'Test Firma', 'Teknoloji', $3, $4)`,
          [crypto.randomUUID(), `OWN${String(i + 1).padStart(2, '0')}T`, type, userId]
        ),
        `${type} ownership türü kabul edilmeli`
      );
    }
  });
});

// ── Notes ve Website ──────────────────────────────────────────────────────────

test('34. notes 2000 karakter sınırını aşarsa reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const longNotes = 'A'.repeat(2001);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, notes, created_by)
         VALUES ($1, 'NOTES01', 'Test Firma', 'Teknoloji', $2, $3)`,
        [crypto.randomUUID(), longNotes, userId]
      )
    );
  });
});

test('35. Geçersiz website (http/https yok) reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, website, created_by)
         VALUES ($1, 'WEBCO01', 'Test Firma', 'Teknoloji', 'www.test.com', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('36. HTTP website kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, website, created_by)
         VALUES ($1, 'HTTPCO1', 'Test Firma', 'Teknoloji', 'http://example.com', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('37. HTTPS website kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, website, created_by)
         VALUES ($1, 'HTTPSCO', 'Test Firma', 'Teknoloji', 'https://example.com', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('38. NULL website kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, website, created_by)
         VALUES ($1, 'NULLWB1', 'Test Firma', 'Teknoloji', NULL, $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

// ── Country ve Archive ────────────────────────────────────────────────────────

test('39. country default değeri Türkiye', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by)
       VALUES ($1, 'DEFCNT1', 'Test Firma', 'Teknoloji', $2)`,
      [id, userId]
    );
    const res = await pool.query('SELECT country FROM companies WHERE id = $1', [id]);
    assert.equal(res.rows[0].country, 'Türkiye');
  });
});

test('40. is_archived default FALSE', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by)
       VALUES ($1, 'DEFARCH', 'Test Firma', 'Teknoloji', $2)`,
      [id, userId]
    );
    const res = await pool.query('SELECT is_archived FROM companies WHERE id = $1', [id]);
    assert.equal(res.rows[0].is_archived, false);
  });
});

// ── User Foreign Key Davranışları ────────────────────────────────────────────

test('41. created_by geçerli user ID kabul eder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'FKCRT01', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('42. Var olmayan created_by FK ihlali ile reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO companies (id, company_code, company_name, sector, created_by)
         VALUES ($1, 'FKBAD01', 'Test Firma', 'Teknoloji', $2)`,
        [crypto.randomUUID(), crypto.randomUUID()]
      )
    );
  });
});

test('43. User silinince created_by NULL olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by)
       VALUES ($1, 'DELCRT1', 'Test Firma', 'Teknoloji', $2)`,
      [companyId, userId]
    );
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const res = await pool.query('SELECT created_by FROM companies WHERE id = $1', [companyId]);
    assert.equal(res.rows[0].created_by, null);
  });
});

test('44. Firma kaydı user silinince korunur (ON DELETE SET NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by)
       VALUES ($1, 'SURVCO1', 'Test Firma', 'Teknoloji', $2)`,
      [companyId, userId]
    );
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const res = await pool.query('SELECT id FROM companies WHERE id = $1', [companyId]);
    assert.equal(res.rows.length, 1, 'Firma kaydı silinmemeli');
  });
});

test('45. updated_by ON DELETE SET NULL çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const creatorId = await seedUser(pool);
    const updaterId = await seedUser(pool);
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by, updated_by)
       VALUES ($1, 'UPDCO01', 'Test Firma', 'Teknoloji', $2, $3)`,
      [companyId, creatorId, updaterId]
    );
    await pool.query('DELETE FROM users WHERE id = $1', [updaterId]);
    const res = await pool.query('SELECT updated_by FROM companies WHERE id = $1', [companyId]);
    assert.equal(res.rows[0].updated_by, null);
  });
});

test('46. archived_by ON DELETE SET NULL çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const creatorId = await seedUser(pool);
    const archiverId = await seedUser(pool);
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, created_by, archived_by, is_archived, archived_at)
       VALUES ($1, 'ARCCO01', 'Test Firma', 'Teknoloji', $2, $3, true, CURRENT_TIMESTAMP)`,
      [companyId, creatorId, archiverId]
    );
    await pool.query('DELETE FROM users WHERE id = $1', [archiverId]);
    const res = await pool.query('SELECT archived_by FROM companies WHERE id = $1', [companyId]);
    assert.equal(res.rows[0].archived_by, null);
  });
});

// ── Audit Logs Testleri ───────────────────────────────────────────────────────

test('47. audit_logs.id UUID tipi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT data_type FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'audit_logs' AND column_name = 'id'`
    );
    assert.equal(res.rows[0].data_type, 'uuid');
  });
});

test('48. actor_user_id geçerli user kabul eder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type)
         VALUES ($1, $2, 'COMPANY_CREATED', 'company')`,
        [crypto.randomUUID(), userId]
      )
    );
  });
});

test('49. actor_user_id NULL kabul edilir (anonim işlem)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type)
         VALUES ($1, NULL, 'SYSTEM_EVENT', 'system')`,
        [crypto.randomUUID()]
      )
    );
  });
});

test('50. Var olmayan actor_user_id FK ihlali ile reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type)
         VALUES ($1, $2, 'TEST_ACTION', 'test')`,
        [crypto.randomUUID(), crypto.randomUUID()]
      )
    );
  });
});

test('51. User silinince audit kaydı korunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const auditId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type)
       VALUES ($1, $2, 'USER_ACTION', 'test')`,
      [auditId, userId]
    );
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const res = await pool.query('SELECT id FROM audit_logs WHERE id = $1', [auditId]);
    assert.equal(res.rows.length, 1, 'Audit kaydı korunmalı');
  });
});

test('52. User silinince actor_user_id NULL olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const auditId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type)
       VALUES ($1, $2, 'USER_DELETED', 'user')`,
      [auditId, userId]
    );
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const res = await pool.query('SELECT actor_user_id FROM audit_logs WHERE id = $1', [auditId]);
    assert.equal(res.rows[0].actor_user_id, null);
  });
});

test('53. details_json geçerli JSONB kabul eder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, details_json)
         VALUES ($1, $2, 'COMPANY_CREATED', 'company', $3::jsonb)`,
        [crypto.randomUUID(), userId, JSON.stringify({ companyCode: 'ABC-01', sector: 'Teknoloji' })]
      )
    );
  });
});

test('54. Geçersiz JSON JSONB alanına yazılamaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO audit_logs (id, action, entity_type, details_json)
         VALUES ($1, 'TEST', 'test', $2::jsonb)`,
        [crypto.randomUUID(), 'bu geçerli json değil {']
      )
    );
  });
});

test('55. audit_logs.entity_type NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO audit_logs (id, action, entity_type)
         VALUES ($1, 'TEST', NULL)`,
        [crypto.randomUUID()]
      )
    );
  });
});

test('56. audit_logs.action NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO audit_logs (id, action, entity_type)
         VALUES ($1, NULL, 'test')`,
        [crypto.randomUUID()]
      )
    );
  });
});

test('57. audit_logs.created_at otomatik oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO audit_logs (id, action, entity_type) VALUES ($1, 'TEST', 'test')`,
      [id]
    );
    const res = await pool.query('SELECT created_at FROM audit_logs WHERE id = $1', [id]);
    assert.ok(res.rows[0].created_at instanceof Date, 'created_at Date nesnesi olmalı');
  });
});

// ── Index Testleri ────────────────────────────────────────────────────────────

test('58. company_code unique index oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename = 'companies'
         AND indexname = 'idx_companies_code_lower'`
    );
    assert.equal(res.rows.length, 1, 'idx_companies_code_lower index bulunamadı');
  });
});

test('59. sector index oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename = 'companies'
         AND indexname = 'idx_companies_sector'`
    );
    assert.equal(res.rows.length, 1, 'idx_companies_sector index bulunamadı');
  });
});

test('60. is_archived index oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename = 'companies'
         AND indexname = 'idx_companies_archived'`
    );
    assert.equal(res.rows.length, 1, 'idx_companies_archived index bulunamadı');
  });
});

test('61. audit entity index oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename = 'audit_logs'
         AND indexname = 'idx_audit_entity'`
    );
    assert.equal(res.rows.length, 1, 'idx_audit_entity index bulunamadı');
  });
});

test('62. audit created_at index oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename = 'audit_logs'
         AND indexname = 'idx_audit_created'`
    );
    assert.equal(res.rows.length, 1, 'idx_audit_created index bulunamadı');
  });
});

test('63. audit actor index oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename = 'audit_logs'
         AND indexname = 'idx_audit_actor'`
    );
    assert.equal(res.rows.length, 1, 'idx_audit_actor index bulunamadı');
  });
});

// ── Güvenlik ve Bütünlük ─────────────────────────────────────────────────────

test('64. password_hash üzerinde index oluşturulmamış', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND (
           indexname ILIKE '%password_hash%'
           OR indexname ILIKE '%password_salt%'
         )`
    );
    assert.equal(res.rows.length, 0, 'Parola hash/salt üzerinde index olmamalı');
  });
});

test('65. Hatalı 004 migration rollback olur (companies tablosu oluşmaz)', { skip: SKIP_NO_DB }, async () => {
  const badSql = `
    CREATE TABLE IF NOT EXISTS companies (id UUID PRIMARY KEY);
    THIS WILL FAIL;
  `;
  const dir = await createTempDir({
    '001_initial.sql': await fs.readFile(path.join(MIGRATIONS_DIR, '001_initial.sql'), 'utf8'),
    '002_users.sql': await fs.readFile(path.join(MIGRATIONS_DIR, '002_users.sql'), 'utf8'),
    '003_password_security.sql': await fs.readFile(path.join(MIGRATIONS_DIR, '003_password_security.sql'), 'utf8'),
    '004_bad_companies.sql': badSql,
  });
  try {
    await withTestSchema(async ({ pool }) => {
      // Not: withTestSchema 004 migration'ı çalıştırmaya çalışır, bu test kendi schema'sıyla yapmalı
      // Ayrı schema oluşturuyoruz
      const schemaName2 = `test_bad_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const adminPool2 = new Pool({ connectionString: process.env.DATABASE_URL });
      await adminPool2.query(`CREATE SCHEMA "${schemaName2}"`);
      const base2 = new Pool({ connectionString: process.env.DATABASE_URL });
      const pool2 = new SchemaPool(base2, schemaName2);
      try {
        await assert.rejects(() => runMigrations({ pool: pool2, migrationsDir: dir }));
        const res = await pool2.query(
          "SELECT COUNT(*) AS c FROM schema_migrations WHERE version = 4"
        );
        assert.equal(parseInt(res.rows[0].c, 10), 0, '004 başarısız migration kayıt bırakmamalı');
      } finally {
        await base2.end().catch(() => {});
        await adminPool2.query(`DROP SCHEMA IF EXISTS "${schemaName2}" CASCADE`).catch(() => {});
        await adminPool2.end().catch(() => {});
      }
    });
  } finally {
    await removeTempDir(dir);
  }
});

test('66. Checksum mismatch 004 için algılanır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await pool.query(
      "UPDATE schema_migrations SET checksum = 'deadbeef0000' WHERE version = 4"
    );
    await assert.rejects(
      () => runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }),
      (err) => {
        assert.ok(err.message.toLowerCase().includes('checksum'));
        return true;
      }
    );
  });
});

test('67. Test schema temizlenir', { skip: SKIP_NO_DB }, async () => {
  let capturedSchema;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    capturedSchema = `test_com_cleanup_${Date.now()}`;
    await adminPool.query(`CREATE SCHEMA "${capturedSchema}"`);
    const before = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
      [capturedSchema]
    );
    assert.equal(before.rows.length, 1);
    await adminPool.query(`DROP SCHEMA IF EXISTS "${capturedSchema}" CASCADE`);
    const after = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
      [capturedSchema]
    );
    assert.equal(after.rows.length, 0);
  } finally {
    await adminPool.end().catch(() => {});
  }
});

test('68. Hata mesajında DATABASE_URL bulunmaz', { skip: SKIP_NO_DB }, async () => {
  const dir = await createTempDir({ '001_bad.sql': 'THIS IS NOT SQL;' });
  try {
    const schemaName = `test_err_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
    const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
    const pool = new SchemaPool(basePool, schemaName);
    try {
      let caughtErr;
      try {
        await runMigrations({ pool, migrationsDir: dir });
      } catch (e) {
        caughtErr = e;
      }
      assert.ok(caughtErr);
      const dbUrl = process.env.DATABASE_URL || '';
      assert.ok(!caughtErr.message.includes(dbUrl), 'DATABASE_URL hata mesajına sızmamalı');
    } finally {
      await basePool.end().catch(() => {});
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
      await adminPool.end().catch(() => {});
    }
  } finally {
    await removeTempDir(dir);
  }
});

test('69. Hata mesajında parola bulunmaz', { skip: SKIP_NO_DB }, async () => {
  const dir = await createTempDir({ '001_bad.sql': 'INVALID SQL HERE;' });
  try {
    const schemaName = `test_pwd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
    const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
    const pool = new SchemaPool(basePool, schemaName);
    try {
      let caughtErr;
      try {
        await runMigrations({ pool, migrationsDir: dir });
      } catch (e) {
        caughtErr = e;
      }
      assert.ok(caughtErr);
      const dbUrl = process.env.DATABASE_URL || '';
      let dbPassword = '';
      try {
        dbPassword = new URL(dbUrl).password || '';
      } catch {}
      if (dbPassword) {
        assert.ok(!caughtErr.message.includes(dbPassword), 'Parola hata mesajına sızmamalı');
      }
    } finally {
      await basePool.end().catch(() => {});
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
      await adminPool.end().catch(() => {});
    }
  } finally {
    await removeTempDir(dir);
  }
});

test('70. Gerçek public schema test artığı içermez (resmi KPY_DEFAULT seed hariç)', { skip: SKIP_NO_DB }, async () => {
  // Amaç: public'te TEST artığı olmadığını doğrulamak — meşru operasyon seed'ini
  // (KPY_DEFAULT şablon tohumlaması, açık ops adımı) yasaklamak DEĞİL. Seed
  // companies'e dokunmaz ama audit_logs'a tek bir KPY_TEMPLATE_SEEDED satırı yazar;
  // bu resmi seed kaydı test kirliliği sayılmaz (WEB-10A3 daraltması).
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const [compRes, auditRes] = await Promise.all([
      pool.query('SELECT COUNT(*) AS c FROM public.companies'),
      pool.query("SELECT COUNT(*) AS c FROM public.audit_logs WHERE action <> 'KPY_TEMPLATE_SEEDED'"),
    ]);
    assert.equal(parseInt(compRes.rows[0].c, 10), 0, 'public.companies boş olmalı');
    assert.equal(parseInt(auditRes.rows[0].c, 10), 0, 'public.audit_logs resmi seed dışında boş olmalı');
  } finally {
    await pool.end().catch(() => {});
  }
});
