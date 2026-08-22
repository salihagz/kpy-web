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

const AI_CONST = require('../src/models/ai-report.constants');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');
const MIGRATION_007 = '007_ai_assessment_reports.sql';
const CONSTANTS_PATH = path.join(__dirname, '../src/models/ai-report.constants.js');
const MIGRATION_007_PATH = path.join(MIGRATIONS_DIR, MIGRATION_007);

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
  const schemaName = `test_ai_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kpy-ai-mig-'));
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

async function seedCompany(pool) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector)
     VALUES ($1, $2, 'Test Firma A.Ş.', 'Teknoloji')`,
    [id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  return id;
}

async function seedTemplate(pool) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version)
     VALUES ($1, $2, 'KPY Değerlendirme', 1)`,
    [id, 'TPL' + crypto.randomBytes(2).toString('hex').toUpperCase()]
  );
  return id;
}

async function seedAssessment(pool, companyId, templateId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessments (id, company_id, template_id, assessment_status)
     VALUES ($1, $2, $3, 'draft')`,
    [id, companyId, templateId]
  );
  return id;
}

// Bir assessment (+ company/template) hazırlar ve id'sini döndürür.
async function seedAssessmentChain(pool) {
  const companyId = await seedCompany(pool);
  const templateId = await seedTemplate(pool);
  const assessmentId = await seedAssessment(pool, companyId, templateId);
  return { companyId, templateId, assessmentId };
}

// AI rapor insert eder. overrides ile alanları özelleştirilebilir; explicit null
// korunur ("key in overrides" kontrolüyle).
async function seedReport(pool, assessmentId, overrides = {}) {
  const pick = (key, dflt) => (key in overrides ? overrides[key] : dflt);
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO ai_assessment_reports
       (id, assessment_id, version, status, provider, model_name, prompt_version,
        input_snapshot, comparison_snapshot, output_json, edited_output_json,
        confidence_level, generated_by, approved_by, generated_at, approved_at, error_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb,
             $12, $13, $14, $15, $16, $17)`,
    [
      id,
      assessmentId,
      pick('version', 1),
      pick('status', 'draft'),
      pick('provider', AI_CONST.AI_REPORT_DEFAULT_PROVIDER),
      pick('model_name', null),
      pick('prompt_version', AI_CONST.AI_REPORT_PROMPT_VERSION),
      pick('input_snapshot', JSON.stringify({ kind: 'input', items: [] })),
      pick('comparison_snapshot', null),
      pick('output_json', null),
      pick('edited_output_json', null),
      pick('confidence_level', null),
      pick('generated_by', null),
      pick('approved_by', null),
      pick('generated_at', null),
      pick('approved_at', null),
      pick('error_message', null),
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

async function columnInfo(pool, table, column) {
  const res = await pool.query(
    `SELECT data_type, is_nullable FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    [table, column]
  );
  return res.rows[0] || null;
}

// ══════════════════════════════════════════════════════════════════════════════
// MIGRATION / DOSYA
// ══════════════════════════════════════════════════════════════════════════════

test('1. 007_ai_assessment_reports.sql migration dosyası vardır', async () => {
  const stat = await fs.stat(MIGRATION_007_PATH);
  assert.ok(stat.isFile(), 'Migration dosyası bulunamadı');
});

test('2. Migration runner 007\'yi en son ve doğru numarayla algılar', async () => {
  const files = await loadMigrationFiles(MIGRATIONS_DIR);
  assert.ok(files.length >= 7, 'En az 7 migration olmalı');
  // 007 doğru numara/adla algılanmalı (sonradan 008+ eklense de).
  const m007 = files.find((f) => f.version === 7);
  assert.ok(m007, '007 migration bulunmalı');
  assert.equal(m007.name, MIGRATION_007);
});

test('3. ai_assessment_reports tablosu migration ile oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.ok(await tableExists(pool, 'ai_assessment_reports'));
  });
});

test('4. app_meta schema_version >= 7 olur (007 sonrası)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query("SELECT value FROM app_meta WHERE key = 'schema_version'");
    assert.ok(parseInt(res.rows[0].value, 10) >= 7, `schema_version >= 7 olmalı, alınan: ${res.rows[0].value}`);
  });
});

test('5. Migration transaction-safe: hatalı 007 rollback olur, kayıt bırakmaz', { skip: SKIP_NO_DB }, async () => {
  const badSql = `
    CREATE TABLE IF NOT EXISTS ai_assessment_reports (id UUID PRIMARY KEY);
    THIS WILL FAIL SYNTAX;
  `;
  const files = {};
  for (const name of [
    '001_initial.sql', '002_users.sql', '003_password_security.sql',
    '004_companies.sql', '005_sessions.sql', '006_visits_assessments.sql',
  ]) {
    files[name] = await fs.readFile(path.join(MIGRATIONS_DIR, name), 'utf8');
  }
  files['007_bad.sql'] = badSql;
  const dir = await createTempDir(files);
  try {
    const schemaName = `test_ai_bad_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
    const base = new Pool({ connectionString: process.env.DATABASE_URL });
    const pool = new SchemaPool(base, schemaName);
    try {
      await assert.rejects(() => runMigrations({ pool, migrationsDir: dir }));
      const res = await pool.query("SELECT COUNT(*) AS c FROM schema_migrations WHERE version = 7");
      assert.equal(parseInt(res.rows[0].c, 10), 0, '007 başarısız migration kayıt bırakmamalı');
    } finally {
      await base.end().catch(() => {});
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
      await adminPool.end().catch(() => {});
    }
  } finally {
    await removeTempDir(dir);
  }
});

test('6. Migration tekrar çalıştırıldığında runner güvenli (idempotent, uygulanan=0)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const result = await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    assert.equal(result.applied, 0, 'İkinci çalıştırmada uygulanan olmamalı');
    assert.ok(result.skipped >= 7, `Beklenen ≥7 atlandı, alınan: ${result.skipped}`);
  });
});

test('7. Eski tablolar korunur (users, companies, assessments, audit_logs)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const t of ['users', 'companies', 'assessments', 'audit_logs']) {
      assert.ok(await tableExists(pool, t), `${t} tablosu kaybolmuş`);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// KOLON / NOT NULL / TİP
// ══════════════════════════════════════════════════════════════════════════════

test('8. id UUID primary key\'dir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const info = await columnInfo(pool, 'ai_assessment_reports', 'id');
    assert.equal(info.data_type, 'uuid');
    const pk = await pool.query(
      `SELECT a.attname FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = (current_schema() || '.ai_assessment_reports')::regclass
         AND i.indisprimary`
    );
    assert.equal(pk.rows.length, 1);
    assert.equal(pk.rows[0].attname, 'id');
  });
});

test('9. assessment_id zorunludur (NOT NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'assessment_id')).is_nullable, 'NO');
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, null), /null|not-null|violates/i);
    // kontrol: geçerli assessment ile insert olur
    await assert.doesNotReject(() => seedReport(pool, assessmentId));
  });
});

test('10. version zorunludur (NOT NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'version')).is_nullable, 'NO');
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { version: null }));
  });
});

test('11. status zorunludur (NOT NULL, default draft)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'status')).is_nullable, 'NO');
    const { assessmentId } = await seedAssessmentChain(pool);
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO ai_assessment_reports (id, assessment_id, version, prompt_version, input_snapshot)
       VALUES ($1, $2, 1, $3, '{}'::jsonb)`,
      [id, assessmentId, AI_CONST.AI_REPORT_PROMPT_VERSION]
    );
    const res = await pool.query('SELECT status FROM ai_assessment_reports WHERE id = $1', [id]);
    assert.equal(res.rows[0].status, AI_CONST.DEFAULT_AI_REPORT_STATUS);
  });
});

test('12. prompt_version zorunludur (NOT NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'prompt_version')).is_nullable, 'NO');
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { prompt_version: null }));
  });
});

test('13. input_snapshot zorunludur (NOT NULL)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'input_snapshot')).is_nullable, 'NO');
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { input_snapshot: null }));
  });
});

test('14. created_at ve updated_at zorunludur (NOT NULL, default vardır)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'created_at')).is_nullable, 'NO');
    assert.equal((await columnInfo(pool, 'ai_assessment_reports', 'updated_at')).is_nullable, 'NO');
    const { assessmentId } = await seedAssessmentChain(pool);
    const id = await seedReport(pool, assessmentId);
    const res = await pool.query('SELECT created_at, updated_at FROM ai_assessment_reports WHERE id = $1', [id]);
    assert.ok(res.rows[0].created_at instanceof Date);
    assert.ok(res.rows[0].updated_at instanceof Date);
  });
});

test('15. Zaman alanları TIMESTAMPTZ tipindedir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const c of ['generated_at', 'approved_at', 'created_at', 'updated_at']) {
      assert.equal((await columnInfo(pool, 'ai_assessment_reports', c)).data_type, 'timestamp with time zone', `${c} tipi`);
    }
  });
});

test('16. JSONB kolonları jsonb tipindedir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const c of ['input_snapshot', 'comparison_snapshot', 'output_json', 'edited_output_json']) {
      assert.equal((await columnInfo(pool, 'ai_assessment_reports', c)).data_type, 'jsonb', `${c} tipi`);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// FOREIGN KEY'LER
// ══════════════════════════════════════════════════════════════════════════════

test('17. assessment FK çalışır (var olmayan assessment reddedilir)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => seedReport(pool, crypto.randomUUID()));
  });
});

test('18. generated_by FK çalışır (var olmayan kullanıcı reddedilir)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { generated_by: crypto.randomUUID() }));
    const userId = await seedUser(pool);
    await assert.doesNotReject(() => seedReport(pool, assessmentId, { generated_by: userId }));
  });
});

test('19. approved_by FK çalışır (var olmayan kullanıcı reddedilir)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    // approved_by var olmayan + geçerli yaşam döngüsü (approved) ile denenir → FK reddi
    await assert.rejects(() =>
      seedReport(pool, assessmentId, {
        status: 'approved',
        approved_by: crypto.randomUUID(),
        approved_at: new Date(),
        generated_at: new Date(),
      })
    );
  });
});

test('20. Assessment silinince raporları da silinir (ON DELETE CASCADE)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const reportId = await seedReport(pool, assessmentId);
    await pool.query('DELETE FROM assessments WHERE id = $1', [assessmentId]);
    const res = await pool.query('SELECT id FROM ai_assessment_reports WHERE id = $1', [reportId]);
    assert.equal(res.rows.length, 0);
  });
});

test('21. Kullanıcı silinince: generated_by SET NULL (rapor korunur), approver RESTRICT', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const gen = await seedUser(pool);
    const app = await seedUser(pool);
    const reportId = await seedReport(pool, assessmentId, {
      status: 'approved',
      generated_by: gen,
      approved_by: app,
      generated_at: new Date(),
      approved_at: new Date(),
    });
    // Onaylayan kritik denetim çıpasıdır → silinemez (RESTRICT).
    await assert.rejects(() => pool.query('DELETE FROM users WHERE id = $1', [app]));
    // Üretici silinince rapor korunur, generated_by NULL olur; approved_by korunur.
    await pool.query('DELETE FROM users WHERE id = $1', [gen]);
    const res = await pool.query('SELECT generated_by, approved_by FROM ai_assessment_reports WHERE id = $1', [reportId]);
    assert.equal(res.rows.length, 1, 'Rapor korunmalı');
    assert.equal(res.rows[0].generated_by, null);
    assert.equal(res.rows[0].approved_by, app, 'approved_by korunmalı');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// VERSİYON / UNIQUE
// ══════════════════════════════════════════════════════════════════════════════

test('22. assessment_id + version unique\'tir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await seedReport(pool, assessmentId, { version: 1 });
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 1 }));
  });
});

test('23. Aynı assessment için farklı version kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await seedReport(pool, assessmentId, { version: 1 });
    await assert.doesNotReject(() => seedReport(pool, assessmentId, { version: 2 }));
  });
});

test('24. version 0 kabul edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 0 }));
  });
});

test('25. version negatif kabul edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { version: -1 }));
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// STATUS / CONFIDENCE CHECK
// ══════════════════════════════════════════════════════════════════════════════

test('26. Tüm geçerli status değerleri kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const userId = await seedUser(pool);
    let v = 0;
    for (const s of AI_CONST.AI_REPORT_STATUSES) {
      v += 1;
      const overrides = { version: v, status: s };
      // approved → approved_by/at + generated_at gerekli; failed → error_message gerekli
      if (s === 'approved') {
        overrides.generated_at = new Date();
        overrides.approved_at = new Date();
        overrides.approved_by = userId;
      } else if (s === 'failed') {
        overrides.error_message = 'AI üretimi başarısız';
      }
      await assert.doesNotReject(() => seedReport(pool, assessmentId, overrides), `${s} kabul edilmeli`);
    }
  });
});

test('27. Geçersiz status reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { status: 'done' }));
  });
});

test('28. Tüm geçerli confidence değerleri kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    let v = 0;
    for (const c of AI_CONST.AI_REPORT_CONFIDENCE_LEVELS) {
      v += 1;
      await assert.doesNotReject(() => seedReport(pool, assessmentId, { version: v, confidence_level: c }), `${c} kabul edilmeli`);
    }
  });
});

test('29. Geçersiz confidence reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { confidence_level: 'çok yüksek' }));
  });
});

test('30. confidence_level null olabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.doesNotReject(() => seedReport(pool, assessmentId, { confidence_level: null }));
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// APPROVED / FAILED BÜTÜNLÜĞÜ
// ══════════════════════════════════════════════════════════════════════════════

test('31. approved status için approved_by gerekir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    // approved ama approved_by NULL (approved_at dolu) → reddedilmeli
    await assert.rejects(() =>
      seedReport(pool, assessmentId, {
        status: 'approved',
        approved_by: null,
        approved_at: new Date(),
        generated_at: new Date(),
      })
    );
  });
});

test('32. approved status için approved_at gerekir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const userId = await seedUser(pool);
    // approved ama approved_at NULL (approved_by dolu) → reddedilmeli
    await assert.rejects(() =>
      seedReport(pool, assessmentId, {
        status: 'approved',
        approved_by: userId,
        approved_at: null,
        generated_at: new Date(),
      })
    );
  });
});

test('33. approved status approved_by + approved_at dolu ise kabul edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const userId = await seedUser(pool);
    await assert.doesNotReject(() =>
      seedReport(pool, assessmentId, {
        status: 'approved',
        approved_by: userId,
        approved_at: new Date(),
        generated_at: new Date(),
      })
    );
  });
});

test('34. approved_by/approved_at çiftlidir (biri dolu diğeri boş reddedilir)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const userId = await seedUser(pool);
    // non-approved statüde yalnız approved_by dolu → pairing reddi
    await assert.rejects(() =>
      seedReport(pool, assessmentId, { status: 'review', approved_by: userId, approved_at: null })
    );
  });
});

test('35. approved_at varsa generated_at zorunlu ve onay >= üretim', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const userId = await seedUser(pool);
    // approved_at var, generated_at yok → reddedilmeli
    await assert.rejects(() =>
      seedReport(pool, assessmentId, {
        status: 'approved', approved_by: userId, approved_at: new Date(), generated_at: null,
      })
    );
    // approved_at < generated_at → reddedilmeli
    await assert.rejects(() =>
      seedReport(pool, assessmentId, {
        version: 2, status: 'approved', approved_by: userId,
        generated_at: new Date('2026-07-11T10:00:00Z'),
        approved_at: new Date('2026-07-11T09:00:00Z'),
      })
    );
  });
});

test('36. failed status için error_message gerekir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { status: 'failed', error_message: null }));
    await assert.doesNotReject(() =>
      seedReport(pool, assessmentId, { version: 2, status: 'failed', error_message: 'zaman aşımı' })
    );
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// JSONB OBJECT CHECK
// ══════════════════════════════════════════════════════════════════════════════

test('37. input_snapshot object kabul eder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.doesNotReject(() =>
      seedReport(pool, assessmentId, { input_snapshot: JSON.stringify({ a: 1, nested: { b: 2 } }) })
    );
  });
});

test('38. input_snapshot array/scalar kabul etmez (object olmalı)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.rejects(() => seedReport(pool, assessmentId, { input_snapshot: JSON.stringify([1, 2, 3]) }));
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 2, input_snapshot: JSON.stringify('metin') }));
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 3, input_snapshot: JSON.stringify(42) }));
  });
});

test('39. comparison_snapshot object veya null olabilir; array reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.doesNotReject(() => seedReport(pool, assessmentId, { version: 1, comparison_snapshot: null }));
    await assert.doesNotReject(() => seedReport(pool, assessmentId, { version: 2, comparison_snapshot: JSON.stringify({ benchmark: 70 }) }));
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 3, comparison_snapshot: JSON.stringify([1]) }));
  });
});

test('40. output_json ve edited_output_json object veya null olabilir; array reddedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    await assert.doesNotReject(() =>
      seedReport(pool, assessmentId, { version: 1, output_json: JSON.stringify({ summary: 'x' }), edited_output_json: null })
    );
    await assert.doesNotReject(() =>
      seedReport(pool, assessmentId, { version: 2, output_json: null, edited_output_json: JSON.stringify({ summary: 'y' }) })
    );
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 3, output_json: JSON.stringify(['a']) }));
    await assert.rejects(() => seedReport(pool, assessmentId, { version: 4, edited_output_json: JSON.stringify(['b']) }));
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// INDEX / CONSTRAINT İSİMLERİ
// ══════════════════════════════════════════════════════════════════════════════

test('41. Gerekli index\'ler ve unique constraint vardır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    for (const idx of [
      'uq_ai_reports_assessment_version',
      'idx_ai_reports_status',
      'idx_ai_reports_generated_at',
      'idx_ai_reports_approved_at',
    ]) {
      assert.ok(await indexExists(pool, idx), `${idx} index bulunamadı`);
    }
  });
});

test('42. Constraint isimleri okunabilir önekler taşır (fk_/chk_/uq_)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query(
      `SELECT conname FROM pg_constraint c
       JOIN pg_class t ON c.conrelid = t.oid
       JOIN pg_namespace n ON t.relnamespace = n.oid
       WHERE n.nspname = current_schema()
         AND t.relname = 'ai_assessment_reports'
         AND c.contype IN ('f','c','u')`
    );
    assert.ok(res.rows.length > 0, 'Constraint bulunmalı');
    for (const row of res.rows) {
      assert.ok(/^(fk_|chk_|uq_)/.test(row.conname), `Okunabilir önek taşımalı: ${row.conname}`);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ══════════════════════════════════════════════════════════════════════════════

test('43. constants dosyası vardır', async () => {
  const stat = await fs.stat(CONSTANTS_PATH);
  assert.ok(stat.isFile(), 'ai-report.constants.js bulunamadı');
});

test('44. status constants tamdır ve DB CHECK ile senkron', { skip: SKIP_NO_DB }, async () => {
  assert.deepEqual(
    [...AI_CONST.AI_REPORT_STATUSES].sort(),
    ['approved', 'draft', 'failed', 'generating', 'review', 'superseded']
  );
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    const userId = await seedUser(pool);
    let v = 0;
    for (const s of AI_CONST.AI_REPORT_STATUSES) {
      v += 1;
      const o = { version: v, status: s };
      if (s === 'approved') { o.generated_at = new Date(); o.approved_at = new Date(); o.approved_by = userId; }
      if (s === 'failed') { o.error_message = 'hata'; }
      await assert.doesNotReject(() => seedReport(pool, assessmentId, o), `${s} DB'ce kabul edilmeli`);
    }
  });
});

test('45. confidence constants tamdır ve DB CHECK ile senkron', { skip: SKIP_NO_DB }, async () => {
  assert.deepEqual([...AI_CONST.AI_REPORT_CONFIDENCE_LEVELS], ['low', 'medium', 'high']);
  await withTestSchema(async ({ pool }) => {
    const { assessmentId } = await seedAssessmentChain(pool);
    let v = 0;
    for (const c of AI_CONST.AI_REPORT_CONFIDENCE_LEVELS) {
      v += 1;
      await assert.doesNotReject(() => seedReport(pool, assessmentId, { version: v, confidence_level: c }));
    }
  });
});

test('46. default provider mock\'tur', () => {
  assert.equal(AI_CONST.AI_REPORT_DEFAULT_PROVIDER, 'mock');
});

test('47. prompt version kpy-report-v1\'dir', () => {
  assert.equal(AI_CONST.AI_REPORT_PROMPT_VERSION, 'kpy-report-v1');
});

test('48. default status draft\'tır', () => {
  assert.equal(AI_CONST.DEFAULT_AI_REPORT_STATUS, 'draft');
});

test('49. constants değiştirilemez yapıdadır (Object.freeze)', () => {
  assert.ok(Object.isFrozen(AI_CONST));
  assert.ok(Object.isFrozen(AI_CONST.AI_REPORT_STATUSES));
  assert.ok(Object.isFrozen(AI_CONST.AI_REPORT_CONFIDENCE_LEVELS));
  assert.throws(() => { AI_CONST.AI_REPORT_DEFAULT_PROVIDER = 'x'; }, TypeError);
  assert.throws(() => { AI_CONST.AI_REPORT_STATUSES.push('hack'); }, TypeError);
});

// ══════════════════════════════════════════════════════════════════════════════
// GÜVENLİK / İZOLASYON
// ══════════════════════════════════════════════════════════════════════════════

test('50. Secret / API key kaynak kodda yoktur (migration + constants)', async () => {
  const mig = await fs.readFile(MIGRATION_007_PATH, 'utf8');
  const con = await fs.readFile(CONSTANTS_PATH, 'utf8');
  const forbidden = [
    /DATABASE_URL/i,
    /SESSION_SECRET/i,
    /api[_-]?key/i,
    /sk-[a-z0-9]/i,
    /password\s*[:=]\s*['"][^'"]+['"]/i,
    /bearer\s+[a-z0-9]/i,
    /postgres(ql)?:\/\//i,
  ];
  for (const src of [mig, con]) {
    for (const re of forbidden) {
      assert.ok(!re.test(src), `Yasak desen bulundu: ${re}`);
    }
  }
});

test('51. Public schema kirlenmez — ai_assessment_reports public\'te (varsa) boştur', { skip: SKIP_NO_DB }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const exists = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'ai_assessment_reports') AS e`
    );
    if (exists.rows[0].e) {
      // Resmi sentetik demo (DEMO-KPY-001) verisi "kirlilik" sayılmaz (KPY_DEFAULT seed precedent'i,
      // WEB-10A3). Yalnız demo dışı raporlar public'te 0 olmalıdır.
      const res = await pool.query(
        `SELECT COUNT(*) AS c FROM public.ai_assessment_reports ar
          WHERE NOT EXISTS (
            SELECT 1 FROM public.assessments a
              JOIN public.companies c ON a.company_id = c.id
             WHERE a.id = ar.assessment_id AND c.company_code = 'DEMO-KPY-001')`
      );
      assert.equal(parseInt(res.rows[0].c, 10), 0, 'public.ai_assessment_reports (resmi DEMO-KPY-001 demosu hariç) boş olmalı');
    }
  } finally {
    await pool.end().catch(() => {});
  }
});

test('52. Migration iş verisi seed etmez (tablo migration sonrası boş)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await pool.query('SELECT COUNT(*) AS c FROM ai_assessment_reports');
    assert.equal(parseInt(res.rows[0].c, 10), 0, 'ai_assessment_reports migration sonrası boş olmalı');
  });
});
