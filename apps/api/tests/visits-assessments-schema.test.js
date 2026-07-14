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

const VISIT_CONST = require('../src/models/visit.constants');
const ASSESS_CONST = require('../src/models/assessment.constants');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// ── SchemaPool (izole test şeması) ────────────────────────────────────────────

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
  const schemaName = `test_va_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kpy-va-mig-'));
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, 'utf8');
  }
  return dir;
}

async function removeTempDir(dir) {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

// ── Seed yardımcıları ─────────────────────────────────────────────────────────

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

async function seedCompany(pool, createdBy = null) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, created_by)
     VALUES ($1, $2, 'Test Firma A.Ş.', 'Teknoloji', $3)`,
    [id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase(), createdBy]
  );
  return id;
}

async function seedTemplate(pool, overrides = {}) {
  const id = crypto.randomUUID();
  const code = overrides.template_code || ('TPL' + crypto.randomBytes(2).toString('hex').toUpperCase());
  const version = overrides.version || 1;
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version)
     VALUES ($1, $2, 'KPY Değerlendirme', $3)`,
    [id, code, version]
  );
  return id;
}

async function seedDimension(pool, templateId, overrides = {}) {
  const id = crypto.randomUUID();
  const code = overrides.dimension_code || ('D' + crypto.randomBytes(2).toString('hex').toUpperCase());
  await pool.query(
    `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight, display_order)
     VALUES ($1, $2, $3, 'Strateji', $4, $5)`,
    [id, templateId, code, overrides.weight ?? 0.125, overrides.display_order ?? 0]
  );
  return id;
}

async function seedCriterion(pool, dimensionId, overrides = {}) {
  const id = crypto.randomUUID();
  const code = overrides.criterion_code || ('C' + crypto.randomBytes(2).toString('hex').toUpperCase());
  await pool.query(
    `INSERT INTO assessment_criteria
       (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order)
     VALUES ($1, $2, $3, 'Stratejik plan', $4, $5, $6, $7, $8)`,
    [
      id, dimensionId, code,
      overrides.score_type || 'scale',
      overrides.min_score ?? 1,
      overrides.max_score ?? 5,
      overrides.weight ?? 0,
      overrides.display_order ?? 0,
    ]
  );
  return id;
}

async function seedVisit(pool, companyId, overrides = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO visits (id, company_id, visit_date, visit_type, visit_status, lead_user_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id, companyId,
      overrides.visit_date || '2026-07-08',
      overrides.visit_type || 'onsite',
      overrides.visit_status || 'planned',
      overrides.lead_user_id || null,
      overrides.created_by || null,
    ]
  );
  return id;
}

async function seedAssessment(pool, companyId, templateId, overrides = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessments (id, company_id, template_id, visit_id, assessment_status, assessed_by, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id, companyId, templateId,
      overrides.visit_id || null,
      overrides.assessment_status || 'draft',
      overrides.assessed_by || null,
      overrides.created_by || null,
    ]
  );
  return id;
}

async function tableExists(pool, name) {
  const res = await pool.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename = $1",
    [name]
  );
  return res.rows.length === 1;
}

async function indexExists(pool, indexName) {
  const res = await pool.query(
    `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = $1`,
    [indexName]
  );
  return res.rows.length === 1;
}

// ══════════════════════════════════════════════════════════════════════════════
// MIGRATION
// ══════════════════════════════════════════════════════════════════════════════

test('1. 006_visits_assessments.sql migration runner tarafından algılanır', async () => {
  const files = await loadMigrationFiles(MIGRATIONS_DIR);
  const v6 = files.find((f) => f.version === 6);
  assert.ok(v6, '006_visits_assessments.sql bulunamadı');
  assert.equal(v6.name, '006_visits_assessments.sql');
});

test('2. Migration sırası 006 en son ve versiyonlar artan', async () => {
  const files = await loadMigrationFiles(MIGRATIONS_DIR);
  assert.ok(files.length >= 6, 'En az 6 migration olmalı');
  assert.equal(files[5].version, 6);
  assert.equal(files[5].name, '006_visits_assessments.sql');
});

test('3. Tüm beklenen tablolar oluşturulur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const t of [
      'visits',
      'assessment_templates',
      'assessment_dimensions',
      'assessment_criteria',
      'assessments',
      'assessment_scores',
      'assessment_summary',
    ]) {
      assert.ok(await tableExists(pool, t), `${t} tablosu oluşturulmamış`);
    }
  });
});

test('4. app_meta schema_version değeri en az 6 olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query("SELECT value FROM app_meta WHERE key = 'schema_version'");
    // Sonraki migration'lar (ör. 007 AI raporları) schema_version'ı artırır; bu test
    // 006'nın uygulandığını doğrular, ileri sürümleri kırmaz (companies-migration
    // test 7'nin `>=4` yaklaşımıyla tutarlı).
    assert.ok(parseInt(res.rows[0].value, 10) >= 6, `schema_version >= 6 olmalı, alınan: ${res.rows[0].value}`);
  });
});

test('5. Eski tablolar korunur (users, companies, audit_logs, user_sessions)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const t of ['users', 'companies', 'audit_logs', 'user_sessions']) {
      assert.ok(await tableExists(pool, t), `${t} tablosu kaybolmuş`);
    }
  });
});

test('6. Migration history version 6 içeriyor', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query('SELECT version, name FROM schema_migrations WHERE version = 6');
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].name, '006_visits_assessments.sql');
  });
});

test('7. Eski migration checksum\'ları değişmez (001-005 tekrar uygulanmaz)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.equal(result.applied, 0, 'İkinci çalıştırmada uygulanan olmamalı');
    assert.ok(result.skipped >= 6, `Beklenen ≥6 atlandı, alınan: ${result.skipped}`);
  });
});

test('8. Hatalı 006 migration rollback olur (tablolar oluşmaz)', { skip: SKIP_NO_DB }, async () => {
  const badSql = `
    CREATE TABLE IF NOT EXISTS visits (id UUID PRIMARY KEY);
    THIS WILL FAIL SYNTAX;
  `;
  const files = {};
  for (const name of [
    '001_initial.sql', '002_users.sql', '003_password_security.sql',
    '004_companies.sql', '005_sessions.sql',
  ]) {
    files[name] = await fs.readFile(path.join(MIGRATIONS_DIR, name), 'utf8');
  }
  files['006_bad.sql'] = badSql;
  const dir = await createTempDir(files);
  try {
    const schemaName = `test_va_bad_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
    const base = new Pool({ connectionString: process.env.DATABASE_URL });
    const pool = new SchemaPool(base, schemaName);
    try {
      await assert.rejects(() => runMigrations({ pool, migrationsDir: dir }));
      const res = await pool.query("SELECT COUNT(*) AS c FROM schema_migrations WHERE version = 6");
      assert.equal(parseInt(res.rows[0].c, 10), 0, '006 başarısız migration kayıt bırakmamalı');
    } finally {
      await base.end().catch(() => {});
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
      await adminPool.end().catch(() => {});
    }
  } finally {
    await removeTempDir(dir);
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// VISITS
// ══════════════════════════════════════════════════════════════════════════════

test('9. Geçerli visit insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const companyId = await seedCompany(pool, userId);
    await assert.doesNotReject(() => seedVisit(pool, companyId, { created_by: userId }));
  });
});

test('10. visits.company_id zorunludur (NOT NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'visits' AND column_name = 'company_id'`
    );
    assert.equal(res.rows[0].is_nullable, 'NO');
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO visits (id, company_id, visit_date) VALUES ($1, NULL, '2026-07-08')`,
        [crypto.randomUUID()]
      )
    );
  });
});

test('11. visits.company_id FK çalışır (var olmayan firma reddedilir)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO visits (id, company_id, visit_date) VALUES ($1, $2, '2026-07-08')`,
        [crypto.randomUUID(), crypto.randomUUID()]
      )
    );
  });
});

test('12. visits.lead_user_id nullable olabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    await assert.doesNotReject(() => seedVisit(pool, companyId, { lead_user_id: null }));
  });
});

test('13. visits.visit_status CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    await assert.rejects(() => seedVisit(pool, companyId, { visit_status: 'gecersiz' }));
  });
});

test('14. Tüm geçerli visit_status değerleri kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    for (const s of VISIT_CONST.VISIT_STATUSES) {
      await assert.doesNotReject(() => seedVisit(pool, companyId, { visit_status: s }), `${s} kabul edilmeli`);
    }
  });
});

test('15. visits.visit_type CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    await assert.rejects(() => seedVisit(pool, companyId, { visit_type: 'teleport' }));
  });
});

test('16. Tüm geçerli visit_type değerleri kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    for (const t of VISIT_CONST.VISIT_TYPES) {
      await assert.doesNotReject(() => seedVisit(pool, companyId, { visit_type: t }), `${t} kabul edilmeli`);
    }
  });
});

test('17. visits.archived_at nullable olabilir (default NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const id = await seedVisit(pool, companyId);
    const res = await pool.query('SELECT archived_at FROM visits WHERE id = $1', [id]);
    assert.equal(res.rows[0].archived_at, null);
  });
});

test('18. visits varsayılanları: type=onsite, status=planned', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO visits (id, company_id, visit_date) VALUES ($1, $2, '2026-07-08')`,
      [id, companyId]
    );
    const res = await pool.query('SELECT visit_type, visit_status FROM visits WHERE id = $1', [id]);
    assert.equal(res.rows[0].visit_type, VISIT_CONST.DEFAULT_VISIT_TYPE);
    assert.equal(res.rows[0].visit_status, VISIT_CONST.DEFAULT_VISIT_STATUS);
  });
});

test('19. Kullanıcı silinince visit korunur, lead/created_by NULL olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const companyId = await seedCompany(pool);
    const visitId = await seedVisit(pool, companyId, { lead_user_id: userId, created_by: userId });
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const res = await pool.query('SELECT lead_user_id, created_by FROM visits WHERE id = $1', [visitId]);
    assert.equal(res.rows.length, 1, 'Ziyaret korunmalı');
    assert.equal(res.rows[0].lead_user_id, null);
    assert.equal(res.rows[0].created_by, null);
  });
});

test('20. Ziyareti olan firma silinemez (ON DELETE RESTRICT)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    await seedVisit(pool, companyId);
    await assert.rejects(() => pool.query('DELETE FROM companies WHERE id = $1', [companyId]));
  });
});

test('21. Aynı firma için aynı gün birden fazla ziyaret mümkün', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    await seedVisit(pool, companyId, { visit_date: '2026-07-08' });
    await assert.doesNotReject(() => seedVisit(pool, companyId, { visit_date: '2026-07-08' }));
  });
});

test('22. visits.company_id index vardır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.ok(await indexExists(pool, 'idx_visits_company'));
  });
});

test('23. visits.visit_date index vardır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.ok(await indexExists(pool, 'idx_visits_date'));
  });
});

test('24. visits tarih alanları doğru tipte (visit_date DATE, created_at TIMESTAMPTZ)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'visits'
         AND column_name IN ('visit_date', 'created_at', 'archived_at')`
    );
    const map = Object.fromEntries(res.rows.map((r) => [r.column_name, r.data_type]));
    assert.equal(map.visit_date, 'date');
    assert.equal(map.created_at, 'timestamp with time zone');
    assert.equal(map.archived_at, 'timestamp with time zone');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// ASSESSMENT_TEMPLATES
// ══════════════════════════════════════════════════════════════════════════════

test('25. Template insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.doesNotReject(() => seedTemplate(pool));
  });
});

test('26. template_code + version unique çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedTemplate(pool, { template_code: 'KPY', version: 1 });
    await assert.rejects(() => seedTemplate(pool, { template_code: 'KPY', version: 1 }));
  });
});

test('27. Aynı template_code farklı version kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedTemplate(pool, { template_code: 'KPY', version: 1 });
    await assert.doesNotReject(() => seedTemplate(pool, { template_code: 'KPY', version: 2 }));
  });
});

test('28. is_active default TRUE', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const id = await seedTemplate(pool);
    const res = await pool.query('SELECT is_active FROM assessment_templates WHERE id = $1', [id]);
    assert.equal(res.rows[0].is_active, true);
  });
});

test('29. version default 1 ve NOT NULL', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO assessment_templates (id, template_code, template_name) VALUES ($1, 'DEFVER', 'Varsayılan')`,
      [id]
    );
    const res = await pool.query('SELECT version FROM assessment_templates WHERE id = $1', [id]);
    assert.equal(res.rows[0].version, 1);
    const nn = await pool.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'assessment_templates' AND column_name = 'version'`
    );
    assert.equal(nn.rows[0].is_nullable, 'NO');
  });
});

test('30. template_code boş/geçersiz reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO assessment_templates (id, template_code, template_name) VALUES ($1, '', 'Geçerli Ad')`,
        [crypto.randomUUID()]
      )
    );
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO assessment_templates (id, template_code, template_name) VALUES ($1, ' spaced ', 'Geçerli Ad')`,
        [crypto.randomUUID()]
      )
    );
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// ASSESSMENT_DIMENSIONS
// ══════════════════════════════════════════════════════════════════════════════

test('31. Dimension insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    await assert.doesNotReject(() => seedDimension(pool, templateId));
  });
});

test('32. dimension.template FK çalışır (var olmayan template reddedilir)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => seedDimension(pool, crypto.randomUUID()));
  });
});

test('33. Aynı template içinde dimension_code unique', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    await seedDimension(pool, templateId, { dimension_code: 'A' });
    await assert.rejects(() => seedDimension(pool, templateId, { dimension_code: 'A' }));
  });
});

test('34. Farklı template\'lerde aynı dimension_code kullanılabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const t1 = await seedTemplate(pool);
    const t2 = await seedTemplate(pool);
    await seedDimension(pool, t1, { dimension_code: 'A' });
    await assert.doesNotReject(() => seedDimension(pool, t2, { dimension_code: 'A' }));
  });
});

test('35. dimension.weight >= 0 CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    await assert.rejects(() => seedDimension(pool, templateId, { weight: -0.5 }));
    await assert.doesNotReject(() => seedDimension(pool, templateId, { weight: 0 }));
  });
});

test('36. dimension.display_order >= 0 CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    await assert.rejects(() => seedDimension(pool, templateId, { display_order: -1 }));
  });
});

test('37. Template silinince boyutları da silinir (CASCADE)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await pool.query('DELETE FROM assessment_templates WHERE id = $1', [templateId]);
    const res = await pool.query('SELECT id FROM assessment_dimensions WHERE id = $1', [dimId]);
    assert.equal(res.rows.length, 0);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// ASSESSMENT_CRITERIA
// ══════════════════════════════════════════════════════════════════════════════

test('38. Criterion insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await assert.doesNotReject(() => seedCriterion(pool, dimId));
  });
});

test('39. criterion.dimension FK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => seedCriterion(pool, crypto.randomUUID()));
  });
});

test('40. Aynı dimension içinde criterion_code unique', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await seedCriterion(pool, dimId, { criterion_code: 'A1' });
    await assert.rejects(() => seedCriterion(pool, dimId, { criterion_code: 'A1' }));
  });
});

test('41. Farklı dimension\'da aynı criterion_code kullanılabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const d1 = await seedDimension(pool, templateId, { dimension_code: 'A' });
    const d2 = await seedDimension(pool, templateId, { dimension_code: 'B' });
    await seedCriterion(pool, d1, { criterion_code: 'X1' });
    await assert.doesNotReject(() => seedCriterion(pool, d2, { criterion_code: 'X1' }));
  });
});

test('42. score_type CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await assert.rejects(() => seedCriterion(pool, dimId, { score_type: 'likert' }));
    for (const st of ASSESS_CONST.SCORE_TYPES) {
      await assert.doesNotReject(() => seedCriterion(pool, dimId, { score_type: st }), `${st} kabul edilmeli`);
    }
  });
});

test('43. min_score <= max_score CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await assert.rejects(() => seedCriterion(pool, dimId, { min_score: 5, max_score: 1 }));
    await assert.doesNotReject(() => seedCriterion(pool, dimId, { min_score: 1, max_score: 5 }));
  });
});

test('44. criterion.weight >= 0 CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await assert.rejects(() => seedCriterion(pool, dimId, { weight: -1 }));
  });
});

test('45. criterion.display_order >= 0 CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    await assert.rejects(() => seedCriterion(pool, dimId, { display_order: -1 }));
  });
});

test('46. is_required default TRUE', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const id = await seedCriterion(pool, dimId);
    const res = await pool.query('SELECT is_required FROM assessment_criteria WHERE id = $1', [id]);
    assert.equal(res.rows[0].is_required, true);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// ASSESSMENTS
// ══════════════════════════════════════════════════════════════════════════════

test('47. Assessment insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    await assert.doesNotReject(() => seedAssessment(pool, companyId, templateId));
  });
});

test('48. assessment.company FK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    await assert.rejects(() => seedAssessment(pool, crypto.randomUUID(), templateId));
  });
});

test('49. assessment.visit_id nullable olabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    await assert.doesNotReject(() => seedAssessment(pool, companyId, templateId, { visit_id: null }));
  });
});

test('50. assessment.template FK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    await assert.rejects(() => seedAssessment(pool, companyId, crypto.randomUUID()));
  });
});

test('51. assessment_status CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    await assert.rejects(() => seedAssessment(pool, companyId, templateId, { assessment_status: 'done' }));
    for (const s of ASSESS_CONST.ASSESSMENT_STATUSES) {
      await assert.doesNotReject(
        () => seedAssessment(pool, companyId, templateId, { assessment_status: s }),
        `${s} kabul edilmeli`
      );
    }
  });
});

test('52. completed_at yalnız completed/approved/archived ile dolabilir (CHECK)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    // draft + completed_at dolu → reddedilmeli
    await assert.rejects(() =>
      pool.query(
        `INSERT INTO assessments (id, company_id, template_id, assessment_status, completed_at)
         VALUES ($1, $2, $3, 'draft', CURRENT_TIMESTAMP)`,
        [crypto.randomUUID(), companyId, templateId]
      )
    );
    // completed + completed_at dolu → kabul
    await assert.doesNotReject(() =>
      pool.query(
        `INSERT INTO assessments (id, company_id, template_id, assessment_status, completed_at)
         VALUES ($1, $2, $3, 'completed', CURRENT_TIMESTAMP)`,
        [crypto.randomUUID(), companyId, templateId]
      )
    );
  });
});

test('53. assessment.archived_at nullable, assessed_by nullable', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const id = await seedAssessment(pool, companyId, templateId, { assessed_by: null });
    const res = await pool.query('SELECT archived_at, assessed_by FROM assessments WHERE id = $1', [id]);
    assert.equal(res.rows[0].archived_at, null);
    assert.equal(res.rows[0].assessed_by, null);
  });
});

test('54. Ziyaret silinince assessment korunur, visit_id NULL olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const visitId = await seedVisit(pool, companyId);
    const assessId = await seedAssessment(pool, companyId, templateId, { visit_id: visitId });
    await pool.query('DELETE FROM visits WHERE id = $1', [visitId]);
    const res = await pool.query('SELECT visit_id FROM assessments WHERE id = $1', [assessId]);
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].visit_id, null);
  });
});

test('55. Değerlendirmesi olan firma silinemez (RESTRICT)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    await seedAssessment(pool, companyId, templateId);
    await assert.rejects(() => pool.query('DELETE FROM companies WHERE id = $1', [companyId]));
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// ASSESSMENT_SCORES
// ══════════════════════════════════════════════════════════════════════════════

async function seedScore(pool, assessmentId, criterionId, overrides = {}) {
  const id = crypto.randomUUID();
  // NOT: explicit null override'ların korunması için `in` kontrolü kullanılır
  // (`?? default` explicit null'ı ezerdi).
  const pick = (key, dflt) => (key in overrides ? overrides[key] : dflt);
  await pool.query(
    `INSERT INTO assessment_scores
       (id, assessment_id, criterion_id, numeric_score, text_value, boolean_value, scored_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id, assessmentId, criterionId,
      pick('numeric_score', 4),
      pick('text_value', null),
      pick('boolean_value', null),
      pick('scored_by', null),
    ]
  );
  return id;
}

test('56. Score insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() => seedScore(pool, assessId, critId));
  });
});

test('57. score.assessment FK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    await assert.rejects(() => seedScore(pool, crypto.randomUUID(), critId));
  });
});

test('58. score.criterion FK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.rejects(() => seedScore(pool, assessId, crypto.randomUUID()));
  });
});

test('59. assessment_id + criterion_id unique çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await seedScore(pool, assessId, critId, { numeric_score: 3 });
    await assert.rejects(() => seedScore(pool, assessId, critId, { numeric_score: 4 }));
  });
});

test('60. Yalnız text_value ile skor kabul edilir (numeric/boolean NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId, { score_type: 'text' });
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() =>
      seedScore(pool, assessId, critId, { numeric_score: null, text_value: 'Açık uçlu cevap', boolean_value: null })
    );
  });
});

test('61. Yalnız boolean_value ile skor kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId, { score_type: 'boolean' });
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() =>
      seedScore(pool, assessId, critId, { numeric_score: null, boolean_value: true })
    );
  });
});

test('62. Tüm cevap alanları NULL ise reddedilir (en az bir değer CHECK)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.rejects(() =>
      seedScore(pool, assessId, critId, { numeric_score: null, text_value: null, boolean_value: null })
    );
  });
});

test('63. score.scored_by nullable olabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() => seedScore(pool, assessId, critId, { scored_by: null }));
  });
});

test('64. Değerlendirme silinince skorları da gider (CASCADE)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    const scoreId = await seedScore(pool, assessId, critId);
    await pool.query('DELETE FROM assessments WHERE id = $1', [assessId]);
    const res = await pool.query('SELECT id FROM assessment_scores WHERE id = $1', [scoreId]);
    assert.equal(res.rows.length, 0);
  });
});

test('65. Skoru olan kriter silinemez (RESTRICT — kriter inactive edilmeli)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await seedScore(pool, assessId, critId);
    await assert.rejects(() => pool.query('DELETE FROM assessment_criteria WHERE id = $1', [critId]));
  });
});

test('66. Kullanıcı silinince skor korunur, scored_by NULL olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const userId = await seedUser(pool);
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    const scoreId = await seedScore(pool, assessId, critId, { scored_by: userId });
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const res = await pool.query('SELECT scored_by FROM assessment_scores WHERE id = $1', [scoreId]);
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].scored_by, null);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// ASSESSMENT_SUMMARY
// ══════════════════════════════════════════════════════════════════════════════

async function seedSummary(pool, assessmentId, overrides = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_summary
       (id, assessment_id, dimension_id, overall_score, dimension_score, maturity_level, calculated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id, assessmentId,
      overrides.dimension_id ?? null,
      overrides.overall_score ?? null,
      overrides.dimension_score ?? null,
      overrides.maturity_level ?? null,
      overrides.calculated_by ?? null,
    ]
  );
  return id;
}

test('67. Overall summary insert edilir (dimension_id NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() =>
      seedSummary(pool, assessId, { overall_score: 72.5, maturity_level: 'managed' })
    );
  });
});

test('68. Dimension summary insert edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() =>
      seedSummary(pool, assessId, { dimension_id: dimId, dimension_score: 60 })
    );
  });
});

test('69. Aynı assessment + dimension için tek summary (unique)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await seedSummary(pool, assessId, { dimension_id: dimId, dimension_score: 60 });
    await assert.rejects(() => seedSummary(pool, assessId, { dimension_id: dimId, dimension_score: 70 }));
  });
});

test('70. Bir assessment için tek overall summary (partial unique dimension_id NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await seedSummary(pool, assessId, { overall_score: 50 });
    await assert.rejects(() => seedSummary(pool, assessId, { overall_score: 60 }));
  });
});

test('71. Overall ve dimension summary aynı assessment\'ta birlikte olabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await seedSummary(pool, assessId, { overall_score: 50 });
    await assert.doesNotReject(() => seedSummary(pool, assessId, { dimension_id: dimId, dimension_score: 60 }));
  });
});

test('72. maturity_level CHECK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.rejects(() => seedSummary(pool, assessId, { maturity_level: 'lider' }));
    for (const m of ASSESS_CONST.MATURITY_LEVELS) {
      // her seviye için ayrı assessment (overall unique çakışmasın)
      const aId = await seedAssessment(pool, companyId, templateId);
      await assert.doesNotReject(() => seedSummary(pool, aId, { maturity_level: m }), `${m} kabul edilmeli`);
    }
  });
});

test('73. summary.calculated_by nullable olabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const assessId = await seedAssessment(pool, companyId, templateId);
    await assert.doesNotReject(() => seedSummary(pool, assessId, { calculated_by: null }));
  });
});

test('74. summary.assessment FK çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => seedSummary(pool, crypto.randomUUID(), { overall_score: 50 }));
  });
});

test('75. Değerlendirme silinince summary da gider (CASCADE)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    const assessId = await seedAssessment(pool, companyId, templateId);
    const sumId = await seedSummary(pool, assessId, { overall_score: 50 });
    await pool.query('DELETE FROM assessments WHERE id = $1', [assessId]);
    const res = await pool.query('SELECT id FROM assessment_summary WHERE id = $1', [sumId]);
    assert.equal(res.rows.length, 0);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// INDEX'LER
// ══════════════════════════════════════════════════════════════════════════════

test('76. Tüm beklenen index\'ler oluşturulmuş', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const expected = [
      'idx_visits_company', 'idx_visits_date', 'idx_visits_status', 'idx_visits_lead_user',
      'idx_visits_active_date',
      'idx_templates_active',
      'idx_dimensions_template', 'idx_dimensions_active',
      'idx_criteria_dimension', 'idx_criteria_active',
      'idx_assessments_company', 'idx_assessments_visit', 'idx_assessments_template',
      'idx_assessments_status', 'idx_assessments_active',
      'idx_scores_assessment', 'idx_scores_criterion',
      'idx_summary_assessment',
      'uq_summary_assessment_dimension', 'uq_summary_assessment_overall',
    ];
    for (const idx of expected) {
      assert.ok(await indexExists(pool, idx), `${idx} index bulunamadı`);
    }
  });
});

test('77. Column tipleri: UUID PK\'ler ve NUMERIC skor alanları', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND ((table_name = 'visits' AND column_name = 'id')
           OR (table_name = 'assessment_scores' AND column_name = 'numeric_score')
           OR (table_name = 'assessment_dimensions' AND column_name = 'weight')
           OR (table_name = 'assessment_summary' AND column_name = 'overall_score'))`
    );
    const map = Object.fromEntries(res.rows.map((r) => [`${r.table_name}.${r.column_name}`, r.data_type]));
    assert.equal(map['visits.id'], 'uuid');
    assert.equal(map['assessment_scores.numeric_score'], 'numeric');
    assert.equal(map['assessment_dimensions.weight'], 'numeric');
    assert.equal(map['assessment_summary.overall_score'], 'numeric');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// GÜVENLİK / BÜTÜNLÜK
// ══════════════════════════════════════════════════════════════════════════════

test('78. Public schema test artığı içermez (resmi KPY_DEFAULT seed hariç)', { skip: SKIP_NO_DB }, async () => {
  // Amaç: public'te TEST artığı olmadığını doğrulamak. Meşru KPY_DEFAULT şablon seed'i
  // (açık ops adımı) assessment_templates/dimensions/criteria tablolarını doldurur; bu
  // resmi kayıtlar test kirliliği DEĞİLDİR ve daraltılmış assertion'larla dışlanır
  // (WEB-10A3). Seed'in dokunmadığı tablolar (visits/assessments/scores/summary) yine
  // tamamen boş olmalıdır.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async function tableExistsPublic(name) {
    const r = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = $1) AS e`,
      [name]
    );
    return r.rows[0].e;
  }

  async function assertCountZero(sql, msg) {
    const res = await pool.query(sql);
    assert.equal(parseInt(res.rows[0].c, 10), 0, msg);
  }

  try {
    // Seed'in dokunmadığı tablolar: tamamen boş olmalı.
    for (const t of ['visits', 'assessments', 'assessment_scores', 'assessment_summary']) {
      if (!(await tableExistsPublic(t))) continue;
      await assertCountZero(`SELECT COUNT(*) AS c FROM public.${t}`, `public.${t} boş olmalı`);
    }

    // Şablon: resmi KPY_DEFAULT dışında hiç kayıt olmamalı.
    if (await tableExistsPublic('assessment_templates')) {
      await assertCountZero(
        "SELECT COUNT(*) AS c FROM public.assessment_templates WHERE template_code <> 'KPY_DEFAULT'",
        'public.assessment_templates resmi seed dışında boş olmalı'
      );
    }
    // Boyut: yalnız KPY_DEFAULT şablonuna ait olanlar meşru; başka boyut olmamalı.
    if (await tableExistsPublic('assessment_dimensions')) {
      await assertCountZero(
        `SELECT COUNT(*) AS c FROM public.assessment_dimensions
          WHERE template_id NOT IN (
            SELECT id FROM public.assessment_templates WHERE template_code = 'KPY_DEFAULT'
          )`,
        'public.assessment_dimensions resmi seed dışında boş olmalı'
      );
    }
    // Kriter: yalnız KPY_DEFAULT şablonunun boyutlarına ait olanlar meşru.
    if (await tableExistsPublic('assessment_criteria')) {
      await assertCountZero(
        `SELECT COUNT(*) AS c FROM public.assessment_criteria
          WHERE dimension_id NOT IN (
            SELECT d.id FROM public.assessment_dimensions d
            JOIN public.assessment_templates t ON t.id = d.template_id
            WHERE t.template_code = 'KPY_DEFAULT'
          )`,
        'public.assessment_criteria resmi seed dışında boş olmalı'
      );
    }
  } finally {
    await pool.end().catch(() => {});
  }
});

test('79. Kritik veri hard-delete cascade ile yanlışlıkla silinmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    // Kullanıcı silinmesi: iş kayıtları (visit/assessment/score) korunur, referans NULL olur.
    const userId = await seedUser(pool);
    const companyId = await seedCompany(pool, userId);
    const templateId = await seedTemplate(pool);
    const dimId = await seedDimension(pool, templateId);
    const critId = await seedCriterion(pool, dimId);
    const visitId = await seedVisit(pool, companyId, { lead_user_id: userId, created_by: userId });
    const assessId = await seedAssessment(pool, companyId, templateId, { visit_id: visitId, assessed_by: userId });
    const scoreId = await seedScore(pool, assessId, critId, { scored_by: userId });

    await pool.query('DELETE FROM users WHERE id = $1', [userId]);

    const v = await pool.query('SELECT id FROM visits WHERE id = $1', [visitId]);
    const a = await pool.query('SELECT id FROM assessments WHERE id = $1', [assessId]);
    const s = await pool.query('SELECT id FROM assessment_scores WHERE id = $1', [scoreId]);
    assert.equal(v.rows.length, 1, 'visit korunmalı');
    assert.equal(a.rows.length, 1, 'assessment korunmalı');
    assert.equal(s.rows.length, 1, 'score korunmalı');

    // Firma ve şablon iş verisi varken silinemez (RESTRICT).
    await assert.rejects(() => pool.query('DELETE FROM companies WHERE id = $1', [companyId]));
    await assert.rejects(() => pool.query('DELETE FROM assessment_templates WHERE id = $1', [templateId]));
  });
});

test('80. Constraint isimleri okunabilir önekler taşır (fk_/chk_/uq_)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT conname FROM pg_constraint c
       JOIN pg_class t ON c.conrelid = t.oid
       JOIN pg_namespace n ON t.relnamespace = n.oid
       WHERE n.nspname = current_schema()
         AND t.relname IN ('visits','assessment_templates','assessment_dimensions',
                           'assessment_criteria','assessments','assessment_scores','assessment_summary')
         AND c.contype IN ('f','c','u')`
    );
    assert.ok(res.rows.length > 0, 'Constraint bulunmalı');
    for (const row of res.rows) {
      assert.ok(
        /^(fk_|chk_|uq_)/.test(row.conname),
        `Constraint adı okunabilir önek taşımalı: ${row.conname}`
      );
    }
  });
});

test('81. Test şeması sonda temizlenir (izolasyon doğrulama)', { skip: SKIP_NO_DB }, async () => {
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const name = `test_va_cleanup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await adminPool.query(`CREATE SCHEMA "${name}"`);
    const before = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`, [name]
    );
    assert.equal(before.rows.length, 1);
    await adminPool.query(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
    const after = await adminPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`, [name]
    );
    assert.equal(after.rows.length, 0);
  } finally {
    await adminPool.end().catch(() => {});
  }
});

// ── Sabit dosyaları DB CHECK ile senkron mu? ──────────────────────────────────

test('82. visit.constants değerleri DB CHECK ile senkron', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    // Sabitlerdeki her değer DB tarafından kabul edilmeli (senkron doğrulama).
    for (const s of VISIT_CONST.VISIT_STATUSES) {
      await assert.doesNotReject(() => seedVisit(pool, companyId, { visit_status: s }));
    }
    for (const t of VISIT_CONST.VISIT_TYPES) {
      await assert.doesNotReject(() => seedVisit(pool, companyId, { visit_type: t }));
    }
  });
});

test('83. assessment.constants değerleri DB CHECK ile senkron', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const companyId = await seedCompany(pool);
    const templateId = await seedTemplate(pool);
    for (const s of ASSESS_CONST.ASSESSMENT_STATUSES) {
      await assert.doesNotReject(() => seedAssessment(pool, companyId, templateId, { assessment_status: s }));
    }
    const dimId = await seedDimension(pool, templateId);
    for (const st of ASSESS_CONST.SCORE_TYPES) {
      await assert.doesNotReject(() => seedCriterion(pool, dimId, { score_type: st }));
    }
  });
});

test('84. Migration seed iş verisi eklemez (tablolar migration sonrası boş)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const t of [
      'visits', 'assessment_templates', 'assessment_dimensions',
      'assessment_criteria', 'assessments', 'assessment_scores', 'assessment_summary',
    ]) {
      const res = await pool.query(`SELECT COUNT(*) AS c FROM ${t}`);
      assert.equal(parseInt(res.rows[0].c, 10), 0, `${t} migration sonrası boş olmalı (seed yok)`);
    }
  });
});
