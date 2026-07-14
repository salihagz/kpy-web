'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const {
  validateCreateAssessment,
  validateUpdateAssessment,
  validateUpsertScore,
} = require('../src/validation/assessments.validation');
const {
  listAssessments,
  getAssessment,
  createAssessment,
  updateAssessment,
  archiveAssessment,
  restoreAssessment,
  listScores,
  upsertScore,
  deleteScore,
} = require('../src/services/assessment.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// ── SchemaPool (izole test şeması — public kirlenmez) ─────────────────────────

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
  const schemaName = `test_as_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, 'Test Firma', 'Teknoloji', false, $3, $3)`,
    [id, 'AS' + suffix, actorId]
  );
  return id;
}

/**
 * Değerlendirme için minimal şablon iskeleti kurar (WEB-08C seed'i beklemeden):
 * 1 şablon → 1 boyut → 2 kriter (scale + text). Skor testleri bunu kullanır.
 */
async function seedTemplate(pool) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const templateId = crypto.randomUUID();
  const dimId = crypto.randomUUID();
  const scaleCritId = crypto.randomUUID();
  const textCritId = crypto.randomUUID();
  const boolCritId = crypto.randomUUID();

  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'Test Şablon', 1, true)`,
    [templateId, 'TPL' + suffix]
  );
  await pool.query(
    `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight)
     VALUES ($1, $2, 'D1', 'Boyut 1', 1.0)`,
    [dimId, templateId]
  );
  await pool.query(
    `INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score)
     VALUES ($1, $2, 'C1', 'Kriter Scale', 'scale', 1, 5)`,
    [scaleCritId, dimId]
  );
  await pool.query(
    `INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type)
     VALUES ($1, $2, 'C2', 'Kriter Text', 'text')`,
    [textCritId, dimId]
  );
  await pool.query(
    `INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type)
     VALUES ($1, $2, 'C3', 'Kriter Bool', 'boolean')`,
    [boolCritId, dimId]
  );
  return { templateId, dimId, scaleCritId, textCritId, boolCritId };
}

// ═══ Validation birim testleri (DB'siz) ══════════════════════════════════════

test('1. validateCreateAssessment firma+şablon zorunlu', () => {
  const errors = validateCreateAssessment({});
  assert.ok(errors.some((e) => e.field === 'companyId'));
  assert.ok(errors.some((e) => e.field === 'templateId'));
});

test('2. validateCreateAssessment geçerli girdi', () => {
  const errors = validateCreateAssessment({ companyId: crypto.randomUUID(), templateId: crypto.randomUUID() });
  assert.equal(errors.length, 0);
});

test('3. validateCreateAssessment geçersiz durum reddedilir', () => {
  const errors = validateCreateAssessment({ companyId: crypto.randomUUID(), templateId: crypto.randomUUID(), assessmentStatus: 'weird' });
  assert.ok(errors.some((e) => e.field === 'assessmentStatus'));
});

test('4. validateUpdateAssessment geçersiz visitId reddeder', () => {
  const errors = validateUpdateAssessment({ visitId: 'nope' });
  assert.ok(errors.some((e) => e.field === 'visitId'));
});

test('5. validateUpsertScore criterionId zorunlu', () => {
  const errors = validateUpsertScore({ numericScore: 3 });
  assert.ok(errors.some((e) => e.field === 'criterionId'));
});

test('6. validateUpsertScore en az bir cevap zorunlu', () => {
  const errors = validateUpsertScore({ criterionId: crypto.randomUUID() });
  assert.ok(errors.some((e) => e.field === 'value'));
});

test('7. validateUpsertScore booleanValue tip kontrolü', () => {
  const errors = validateUpsertScore({ criterionId: crypto.randomUUID(), booleanValue: 'true' });
  assert.ok(errors.some((e) => e.field === 'booleanValue'));
});

// ═══ Oturum servis testleri (DB) ═════════════════════════════════════════════

test('8. createAssessment admin başarılı + audit', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const res = await createAssessment({ companyId, templateId }, admin, pool);
    assert.equal(res.ok, true);
    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'ASSESSMENT_CREATED' AND entity_id = $1`, [res.id]);
    assert.equal(audit.rows.length, 1);
  });
});

test('9. createAssessment viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const res = await createAssessment({ companyId, templateId }, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('10. createAssessment var olmayan şablon 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const res = await createAssessment({ companyId, templateId: crypto.randomUUID() }, admin, pool);
    assert.equal(res.status, 400);
    assert.match(res.error, /şablon/i);
  });
});

test('11. createAssessment approved durumu validate izni ister', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    // admin'in assessments.validate izni var → başarılı olmalı.
    const ok = await createAssessment({ companyId, templateId, assessmentStatus: 'approved' }, admin, pool);
    assert.equal(ok.ok, true);
    const got = await getAssessment(ok.id, admin, pool);
    assert.equal(got.assessment.assessmentStatus, 'approved');
    assert.ok(got.assessment.completedAt, 'approved oluşturmada completed_at dolmalı');
  });
});

test('12. updateAssessment in_progress started_at doldurur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await updateAssessment(id, { assessmentStatus: 'in_progress' }, admin, pool);
    assert.equal(res.ok, true);
    const got = await getAssessment(id, admin, pool);
    assert.ok(got.assessment.startedAt, 'started_at dolmalı');
    assert.equal(got.assessment.completedAt, null);
  });
});

test('13. updateAssessment completed→draft completed_at temizler (CHECK uyumu)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    await updateAssessment(id, { assessmentStatus: 'completed' }, admin, pool);
    let got = await getAssessment(id, admin, pool);
    assert.ok(got.assessment.completedAt, 'completed sonrası completed_at dolmalı');

    const back = await updateAssessment(id, { assessmentStatus: 'draft' }, admin, pool);
    assert.equal(back.ok, true);
    got = await getAssessment(id, admin, pool);
    assert.equal(got.assessment.completedAt, null, 'draft sonrası completed_at temizlenmeli');
  });
});

test('14. updateAssessment approved field_expert değil validate izni ister', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    // 'viewer' assessments.edit'e de sahip değil; edit'i olan ama validate'i olmayan
    // özel bir rol yok, bu yüzden onay iznini viewer üstünden test edemeyiz.
    // Bunun yerine viewer'ın edit izninin olmadığını doğrularız (403).
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await updateAssessment(id, { assessmentStatus: 'approved' }, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('15. archiveAssessment + restore ve viewer görünürlüğü', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);

    await archiveAssessment(id, admin, pool);
    const viewerGet = await getAssessment(id, viewer, pool);
    assert.equal(viewerGet.status, 404);
    const adminGet = await getAssessment(id, admin, pool);
    assert.equal(adminGet.assessment.isArchived, true);

    await restoreAssessment(id, admin, pool);
    const after = await getAssessment(id, viewer, pool);
    assert.equal(after.ok, true);
  });
});

test('16. listAssessments firma/durum filtresi + arşiv gizleme', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedTemplate(pool);
    const a1 = await createAssessment({ companyId, templateId }, admin, pool);
    const a2 = await createAssessment({ companyId, templateId }, admin, pool);
    await archiveAssessment(a2.id, admin, pool);

    const viewerList = await listAssessments({ companyId }, viewer, pool);
    assert.equal(viewerList.total, 1);
    assert.equal(viewerList.items[0].id, a1.id);

    const adminList = await listAssessments({ companyId, includeArchived: true }, admin, pool);
    assert.equal(adminList.total, 2);
  });
});

// ═══ Skor servis testleri (DB) ═══════════════════════════════════════════════

test('17. upsertScore scale kriter için başarılı (create) + audit', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await upsertScore(id, { criterionId: scaleCritId, numericScore: 4 }, admin, pool);
    assert.equal(res.ok, true);
    assert.equal(res.created, true);
    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'SCORE_CREATED'`);
    assert.equal(audit.rows.length, 1);
  });
});

test('18. upsertScore ikinci kez update yapar (aynı kriter tek satır)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    await upsertScore(id, { criterionId: scaleCritId, numericScore: 4 }, admin, pool);
    const upd = await upsertScore(id, { criterionId: scaleCritId, numericScore: 2, comment: 'düzeltme' }, admin, pool);
    assert.equal(upd.ok, true);
    assert.equal(upd.created, false);
    const scores = await listScores(id, admin, pool);
    assert.equal(scores.items.length, 1);
    assert.equal(scores.items[0].numericScore, 2);
    assert.equal(scores.items[0].comment, 'düzeltme');
  });
});

test('19. upsertScore aralık dışı skor reddeder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await upsertScore(id, { criterionId: scaleCritId, numericScore: 9 }, admin, pool);
    assert.equal(res.status, 400);
    assert.match(res.error, /aralı/i);
  });
});

test('20. upsertScore score_type uyumsuz alan reddeder (text kritere sayısal)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, textCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await upsertScore(id, { criterionId: textCritId, numericScore: 3 }, admin, pool);
    assert.equal(res.status, 400);
    assert.match(res.error, /metin/i);
  });
});

test('21. upsertScore boolean kriter için başarılı', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, boolCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await upsertScore(id, { criterionId: boolCritId, booleanValue: true }, admin, pool);
    assert.equal(res.ok, true);
    const scores = await listScores(id, admin, pool);
    assert.equal(scores.items[0].booleanValue, true);
  });
});

test('22. upsertScore başka şablonun kriterini reddeder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const t1 = await seedTemplate(pool);
    const t2 = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId: t1.templateId }, admin, pool);
    const res = await upsertScore(id, { criterionId: t2.scaleCritId, numericScore: 3 }, admin, pool);
    assert.equal(res.status, 400);
    assert.match(res.error, /şablon/i);
  });
});

test('23. upsertScore viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await upsertScore(id, { criterionId: scaleCritId, numericScore: 3 }, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('24. upsertScore arşivli değerlendirmeye 409', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    await archiveAssessment(id, admin, pool);
    const res = await upsertScore(id, { criterionId: scaleCritId, numericScore: 3 }, admin, pool);
    assert.equal(res.status, 409);
  });
});

test('25. deleteScore siler + audit; ikinci silme 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, scaleCritId } = await seedTemplate(pool);
    const { id } = await createAssessment({ companyId, templateId }, admin, pool);
    await upsertScore(id, { criterionId: scaleCritId, numericScore: 3 }, admin, pool);
    const del = await deleteScore(id, scaleCritId, admin, pool);
    assert.equal(del.ok, true);
    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'SCORE_DELETED'`);
    assert.equal(audit.rows.length, 1);
    const again = await deleteScore(id, scaleCritId, admin, pool);
    assert.equal(again.status, 404);
  });
});

test('26. createAssessment public.assessments satır sayısını değiştirmez (izolasyon)', { skip: SKIP_NO_DB }, async () => {
  const check = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const before = parseInt((await check.query('SELECT COUNT(*) AS c FROM public.assessments')).rows[0].c, 10);
    await withTestSchema(async ({ pool }) => {
      const admin = await seedUser(pool, 'admin');
      const companyId = await seedCompany(pool, admin.id);
      const { templateId } = await seedTemplate(pool);
      await createAssessment({ companyId, templateId }, admin, pool);
    });
    const after = parseInt((await check.query('SELECT COUNT(*) AS c FROM public.assessments')).rows[0].c, 10);
    assert.equal(after, before);
  } finally {
    await check.end().catch(() => {});
  }
});
