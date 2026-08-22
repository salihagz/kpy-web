'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { seedKpyDefaultTemplate } = require('../../../database/seeds/seed_kpy_default_template');
const DATA = require('../../../database/seeds/kpy-default-template.data');
const { createAssessment, upsertScore } = require('../src/services/assessment.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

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
  const schemaName = `test_seed_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

// Belirli bir SQL deseninde bir kez hata enjekte eden pool sarmalayıcı (rollback testi).
function poisonPool(basePool, failWhenTextIncludes) {
  let fired = false;
  return {
    async connect() {
      const client = await basePool.connect();
      const orig = client.query.bind(client);
      client.query = async (text, params) => {
        if (!fired && typeof text === 'string' && text.includes(failWhenTextIncludes)) {
          fired = true;
          throw new Error('injected failure');
        }
        return orig(text, params);
      };
      return client;
    },
  };
}

async function seedUser(pool, role = 'admin') {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', $5, true)`,
    [id, 'u_' + id.slice(0, 8), hash, salt, role]
  );
  return { id, role };
}

async function seedCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, 'Test Firma', 'Teknoloji', false, $3, $3)`,
    [id, 'SD' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]
  );
  return id;
}

// ── Data modülü birim kontrolleri (DB'siz) ────────────────────────────────────

test('1. Seed veri modülü 6 boyut + 30 skorlu kriter içerir', () => {
  assert.equal(DATA.dimensions.length, 6);
  assert.equal(DATA.criteria.length, 30);
  assert.equal(DATA.template.template_code, 'KPY_DEFAULT');
  assert.equal(DATA.template.version, 2);
});

test('2. Kriter dağılımı benchmarking modeline uygundur ([0,3,6,6,7,8])', () => {
  const counts = {};
  DATA.dimensions.forEach((d) => { counts[d.dimension_code] = 0; });
  DATA.criteria.forEach((c) => { counts[c.dimension_code] = (counts[c.dimension_code] || 0) + 1; });
  assert.deepEqual(Object.values(counts).sort((a, b) => a - b), [0, 3, 6, 6, 7, 8]);
  // 2 boolean kriter (360° + dijital sistem), kalanı ölçek.
  assert.equal(DATA.criteria.filter((c) => c.score_type === 'boolean').length, 2);
  assert.equal(DATA.criteria.filter((c) => c.score_type === 'scale').length, 28);
});

// ── Seed davranışı (DB) ───────────────────────────────────────────────────────

test('3. Seed çalışır ve template + boyut + kriter oluşturur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await seedKpyDefaultTemplate(pool);
    assert.equal(res.inserted.template, 1);
    assert.equal(res.inserted.dimensions, 6);
    assert.equal(res.inserted.criteria, 30);

    const t = await pool.query('SELECT COUNT(*) c FROM assessment_templates');
    const d = await pool.query('SELECT COUNT(*) c FROM assessment_dimensions');
    const c = await pool.query('SELECT COUNT(*) c FROM assessment_criteria');
    assert.equal(t.rows[0].c, '1');
    assert.equal(d.rows[0].c, '6');
    assert.equal(c.rows[0].c, '30');
  });
});

test('4. İkinci seed duplicate üretmez (idempotent)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    const res2 = await seedKpyDefaultTemplate(pool);
    assert.equal(res2.inserted.template, 0);
    assert.equal(res2.inserted.dimensions, 0);
    assert.equal(res2.inserted.criteria, 0);
    assert.equal(res2.alreadyPresent, true);

    const t = await pool.query('SELECT COUNT(*) c FROM assessment_templates');
    const c = await pool.query('SELECT COUNT(*) c FROM assessment_criteria');
    assert.equal(t.rows[0].c, '1');
    assert.equal(c.rows[0].c, '30');
  });
});

test('5. İki seed aynı template ID döndürür', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const r1 = await seedKpyDefaultTemplate(pool);
    const r2 = await seedKpyDefaultTemplate(pool);
    assert.equal(r1.templateId, r2.templateId);
  });
});

test('6. Eksik boyut/kriter varsa tamamlar, mevcut is_active toggle ezilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    // Bir boyutu ve bir kriteri sil, bir boyutu pasifleştir.
    await pool.query(`DELETE FROM assessment_criteria WHERE criterion_code = '5.3'`);
    await pool.query(`UPDATE assessment_dimensions SET is_active = false WHERE dimension_code = '1'`);

    const res = await seedKpyDefaultTemplate(pool);
    // Silinen kriter geri eklenir; boyut sayısı değişmez.
    assert.equal(res.inserted.criteria, 1);
    assert.equal(res.inserted.dimensions, 0);

    // Admin'in pasifleştirdiği boyut EZİLMEDEN kalır.
    const a = await pool.query(`SELECT is_active FROM assessment_dimensions WHERE dimension_code = '1'`);
    assert.equal(a.rows[0].is_active, false);

    const c = await pool.query('SELECT COUNT(*) c FROM assessment_criteria');
    assert.equal(c.rows[0].c, '30');
  });
});

test('7. Transaction rollback çalışır — hata halinde hiçbir şey kalmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const poisoned = poisonPool(pool, 'assessment_criteria');
    await assert.rejects(() => seedKpyDefaultTemplate(poisoned), /injected failure/);

    // Kriter insert'inde patladı → template ve boyutlar da rollback olmalı.
    const t = await pool.query('SELECT COUNT(*) c FROM assessment_templates');
    const d = await pool.query('SELECT COUNT(*) c FROM assessment_dimensions');
    const c = await pool.query('SELECT COUNT(*) c FROM assessment_criteria');
    assert.equal(t.rows[0].c, '0');
    assert.equal(d.rows[0].c, '0');
    assert.equal(c.rows[0].c, '0');
  });
});

test('8. template_code + version unique korunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    await seedKpyDefaultTemplate(pool);
    const r = await pool.query(
      `SELECT COUNT(*) c FROM assessment_templates WHERE template_code = 'KPY_DEFAULT' AND version = 2`
    );
    assert.equal(r.rows[0].c, '1');
  });
});

test('9. Display order korunur (boyut 0-7, kriter 0-4)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    const dims = await pool.query('SELECT dimension_code, display_order FROM assessment_dimensions ORDER BY display_order');
    assert.deepEqual(dims.rows.map((r) => r.display_order), [0, 1, 2, 3, 4, 5]);
    assert.equal(dims.rows[0].dimension_code, '1');
    assert.equal(dims.rows[5].dimension_code, '6');

    const aCrit = await pool.query(
      `SELECT c.display_order FROM assessment_criteria c
       JOIN assessment_dimensions d ON d.id = c.dimension_id
       WHERE d.dimension_code = '1' ORDER BY c.display_order`
    );
    assert.deepEqual(aCrit.rows.map((r) => r.display_order), [0, 1, 2, 3, 4, 5, 6]);
  });
});

test('10. score_type/min/max doğru taşınır (hepsi scale 1-5)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    const r = await pool.query(
      `SELECT COUNT(*) c FROM assessment_criteria WHERE score_type = 'scale' AND min_score = 1 AND max_score = 5`
    );
    assert.equal(r.rows[0].c, '28');
  });
});

test('11. Audit KPY_TEMPLATE_SEEDED yazılır (sistem action, actor null)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    const r = await pool.query(`SELECT actor_user_id, entity_type FROM audit_logs WHERE action = 'KPY_TEMPLATE_SEEDED'`);
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].actor_user_id, null);
    assert.equal(r.rows[0].entity_type, 'assessment_template');
  });
});

test('12. İkinci seed yeni audit eklemez (idempotent gürültüsüz)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    await seedKpyDefaultTemplate(pool);
    const r = await pool.query(`SELECT COUNT(*) c FROM audit_logs WHERE action = 'KPY_TEMPLATE_SEEDED'`);
    assert.equal(r.rows[0].c, '1');
  });
});

test('13. criterion_name (subTopic) ve question_text dolu taşınır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    const r = await pool.query(
      `SELECT criterion_name, question_text, description FROM assessment_criteria WHERE criterion_code = '1.1'`
    );
    assert.equal(r.rows[0].criterion_name, 'Kurumsal hedef belirleme');
    assert.match(r.rows[0].question_text, /performans hedefleri/i);
    assert.match(r.rows[0].description, /1:/); // rubrik "1:" ile başlıyor
  });
});

test('14. Ağırlıklar taşınır (boyut 1, kriter 1)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await seedKpyDefaultTemplate(pool);
    const d = await pool.query('SELECT DISTINCT weight FROM assessment_dimensions');
    assert.equal(d.rows.length, 1);
    assert.equal(Number(d.rows[0].weight), 1);
    const c = await pool.query('SELECT DISTINCT weight FROM assessment_criteria');
    assert.equal(c.rows.length, 1);
    assert.equal(Number(c.rows[0].weight), 1);
  });
});

test('15. Seed sonrası WEB-08B akışı çalışır (assessment + score)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { templateId } = await seedKpyDefaultTemplate(pool);
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);

    const a = await createAssessment({ companyId, templateId }, admin, pool);
    assert.equal(a.ok, true);

    const critRow = await pool.query(`SELECT id FROM assessment_criteria WHERE criterion_code = '1.1'`);
    const score = await upsertScore(a.id, { criterionId: critRow.rows[0].id, numericScore: 4 }, admin, pool);
    assert.equal(score.ok, true);
  });
});

test('16. Seed public.assessment_templates satır sayısını değiştirmez (izolasyon)', { skip: SKIP_NO_DB }, async () => {
  const check = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const before = parseInt((await check.query('SELECT COUNT(*) c FROM public.assessment_templates')).rows[0].c, 10);
    await withTestSchema(async ({ pool }) => { await seedKpyDefaultTemplate(pool); });
    const after = parseInt((await check.query('SELECT COUNT(*) c FROM public.assessment_templates')).rows[0].c, 10);
    assert.equal(after, before);
  } finally {
    await check.end().catch(() => {});
  }
});
