'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { createAssessment, upsertScore } = require('../src/services/assessment.service');
const {
  normalizeScore,
  mapScoreToMaturityLevel,
  calculateAssessmentSummary,
  getAssessmentSummary,
} = require('../src/services/assessment-calculation.service');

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
  const schemaName = `test_calc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
     VALUES ($1, $2, 'Firma', 'Teknoloji', false, $3, $3)`,
    [id, 'CC' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]
  );
  return id;
}

/**
 * Özel şablon iskeleti kurar (ağırlık/aktiflik testleri için).
 * dims: [{ code, weight, active=true, criteria:[{ code, weight=1, min=1, max=5, active=true }] }]
 */
async function seedCustomTemplate(pool, dims) {
  const templateId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'Özel', 1, true)`,
    [templateId, 'CT' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  const critIdByCode = {};
  const dimIdByCode = {};
  let dOrder = 0;
  for (const d of dims) {
    const dimId = crypto.randomUUID();
    dimIdByCode[d.code] = dimId;
    await pool.query(
      `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight, display_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [dimId, templateId, d.code, 'Boyut ' + d.code, d.weight, dOrder++, d.active !== false]
    );
    let cOrder = 0;
    for (const c of d.criteria || []) {
      const critId = crypto.randomUUID();
      critIdByCode[c.code] = critId;
      await pool.query(
        `INSERT INTO assessment_criteria
           (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order, is_active)
         VALUES ($1, $2, $3, $4, 'scale', $5, $6, $7, $8, $9)`,
        [critId, dimId, c.code, 'Kriter ' + c.code, c.min ?? 1, c.max ?? 5, c.weight ?? 1, cOrder++, c.active !== false]
      );
    }
  }
  return { templateId, dimIdByCode, critIdByCode };
}

async function scoreCriterion(pool, assessmentId, critId, value, actor) {
  return upsertScore(assessmentId, { criterionId: critId, numericScore: value }, actor, pool);
}

// ═══ Pure: normalizeScore ═════════════════════════════════════════════════════

test('1. normalizeScore 1→0', () => assert.equal(normalizeScore(1, 1, 5), 0));
test('2. normalizeScore 2→25', () => assert.equal(normalizeScore(2, 1, 5), 25));
test('3. normalizeScore 3→50', () => assert.equal(normalizeScore(3, 1, 5), 50));
test('4. normalizeScore 4→75', () => assert.equal(normalizeScore(4, 1, 5), 75));
test('5. normalizeScore 5→100', () => assert.equal(normalizeScore(5, 1, 5), 100));
test('6. normalizeScore genel formül (0-10 ölçek → 7=70)', () => {
  assert.equal(normalizeScore(7, 0, 10), 70);
  assert.equal(normalizeScore(0, 0, 10), 0);
  assert.equal(normalizeScore(10, 0, 10), 100);
});
test('7. normalizeScore min=max güvenli null döner', () => {
  assert.equal(normalizeScore(3, 5, 5), null);
  assert.equal(normalizeScore(3, 6, 5), null); // min>max
});
test('7b. normalizeScore null/aralık dışı ele alır', () => {
  assert.equal(normalizeScore(null, 1, 5), null);
  assert.equal(normalizeScore(9, 1, 5), 100); // clamp
  assert.equal(normalizeScore(-3, 1, 5), 0);  // clamp
});

// ═══ Pure: maturity boundaries ════════════════════════════════════════════════

test('8. maturity null → null', () => assert.equal(mapScoreToMaturityLevel(null), null));
test('9. maturity 0 → initial', () => assert.equal(mapScoreToMaturityLevel(0), 'initial'));
test('10. maturity 19.99 → initial', () => assert.equal(mapScoreToMaturityLevel(19.99), 'initial'));
test('11. maturity 20 → developing', () => assert.equal(mapScoreToMaturityLevel(20), 'developing'));
test('12. maturity 39.99 → developing', () => assert.equal(mapScoreToMaturityLevel(39.99), 'developing'));
test('13. maturity 40 → managed', () => assert.equal(mapScoreToMaturityLevel(40), 'managed'));
test('14. maturity 59.99 → managed', () => assert.equal(mapScoreToMaturityLevel(59.99), 'managed'));
test('15. maturity 60 → optimized', () => assert.equal(mapScoreToMaturityLevel(60), 'optimized'));
test('16. maturity 79.99 → optimized', () => assert.equal(mapScoreToMaturityLevel(79.99), 'optimized'));
test('17. maturity 80 → leading', () => assert.equal(mapScoreToMaturityLevel(80), 'leading'));
test('18. maturity 100 → leading', () => assert.equal(mapScoreToMaturityLevel(100), 'leading'));

// ═══ DB: status / not-found ═══════════════════════════════════════════════════

test('19. Assessment yoksa 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const res = await calculateAssessmentSummary(crypto.randomUUID(), admin, pool);
    assert.equal(res.status, 404);
  });
});

test('20. Archived assessment calculate 409', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedCustomTemplate(pool, [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }] }]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await pool.query('UPDATE assessments SET archived_at = CURRENT_TIMESTAMP WHERE id = $1', [a.id]);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    assert.equal(res.status, 409);
  });
});

async function statusCase(pool, status) {
  const admin = await seedUser(pool, 'admin');
  const companyId = await seedCompany(pool, admin.id);
  const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
    { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
  ]);
  const a = await createAssessment({ companyId, templateId }, admin, pool);
  await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
  if (status !== 'draft') {
    // completed/approved için completed_at tutarlılığı gerekli
    const completedAt = ['completed', 'approved'].includes(status) ? 'CURRENT_TIMESTAMP' : 'NULL';
    await pool.query(
      `UPDATE assessments SET assessment_status = $1, completed_at = ${completedAt} WHERE id = $2`,
      [status, a.id]
    );
  }
  return { admin, assessmentId: a.id };
}

test('21. Draft assessment hesaplanabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { admin, assessmentId } = await statusCase(pool, 'draft');
    assert.equal((await calculateAssessmentSummary(assessmentId, admin, pool)).ok, true);
  });
});
test('22. In progress assessment hesaplanabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { admin, assessmentId } = await statusCase(pool, 'in_progress');
    assert.equal((await calculateAssessmentSummary(assessmentId, admin, pool)).ok, true);
  });
});
test('23. Completed assessment hesaplanabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { admin, assessmentId } = await statusCase(pool, 'completed');
    assert.equal((await calculateAssessmentSummary(assessmentId, admin, pool)).ok, true);
  });
});
test('24. Approved assessment hesaplanabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const { admin, assessmentId } = await statusCase(pool, 'approved');
    assert.equal((await calculateAssessmentSummary(assessmentId, admin, pool)).ok, true);
  });
});

// ═══ DB: hesaplama doğruluğu ══════════════════════════════════════════════════

test('25. Tek boyut skoru hesaplanır (5 puanlar → 100)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }, { code: 'A2' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await scoreCriterion(pool, a.id, critIdByCode.A2, 3, admin); // 100 ve 50 → ort 75
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    const dimA = res.data.dimensions.find((d) => d.dimensionCode === 'A');
    assert.equal(dimA.dimensionScore, 75);
    assert.equal(res.data.overall.overallScore, 75);
    assert.equal(res.data.overall.maturityLevel, 'optimized');
  });
});

test('26. Çok boyutlu skor + genel skor', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 0.5, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 0.5, criteria: [{ code: 'B1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin); // 100
    await scoreCriterion(pool, a.id, critIdByCode.B1, 1, admin); // 0
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    assert.equal(res.data.overall.overallScore, 50); // 0.5*100 + 0.5*0
    assert.equal(res.data.overall.maturityLevel, 'managed');
  });
});

test('27. Dimension weight uygulanır (ağırlıklı genel skor)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 3, criteria: [{ code: 'A1' }] }, // ağırlık 3 → 100
      { code: 'B', weight: 1, criteria: [{ code: 'B1' }] }, // ağırlık 1 → 0
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await scoreCriterion(pool, a.id, critIdByCode.B1, 1, admin);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    // (3*100 + 1*0) / 4 = 75
    assert.equal(res.data.overall.overallScore, 75);
  });
});

test('28. Criterion weight uygulanır (ağırlıklı boyut skoru)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [
        { code: 'A1', weight: 3 }, // 100 ağırlık 3
        { code: 'A2', weight: 1 }, // 0 ağırlık 1
      ] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await scoreCriterion(pool, a.id, critIdByCode.A2, 1, admin);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    // (3*100 + 1*0)/4 = 75
    assert.equal(res.data.dimensions[0].dimensionScore, 75);
  });
});

test('29. Eksik kriterler dahil edilmez (yalnız skorlanan)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }, { code: 'A2' }, { code: 'A3' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin); // yalnız 1 skorlandı → 100
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    const dimA = res.data.dimensions[0];
    assert.equal(dimA.dimensionScore, 100); // eksikler 0 sayılmadı
    assert.equal(dimA.scoredCriteriaCount, 1);
    assert.equal(dimA.totalCriteriaCount, 3);
    assert.equal(dimA.completionRatio, _round(1 / 3, 4));
  });
});

test('30. Eksik boyutlar genel skorda yeniden normalize edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 0.25, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 0.25, criteria: [{ code: 'B1' }] },
      { code: 'C', weight: 0.25, criteria: [{ code: 'C1' }] },
      { code: 'D', weight: 0.25, criteria: [{ code: 'D1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    // Yalnız A ve B skorlandı (100 ve 50). C, D boş.
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await scoreCriterion(pool, a.id, critIdByCode.B1, 3, admin);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    // (0.25*100 + 0.25*50) / (0.25+0.25) = 75  (C,D dahil edilmedi)
    assert.equal(res.data.overall.overallScore, 75);
    assert.equal(res.data.overall.scoredDimensionsCount, 2);
    assert.equal(res.data.overall.totalDimensionsCount, 4);
    assert.equal(res.data.overall.completionRatio, 0.5);
  });
});

test('31. Hiç skor yoksa overallScore + maturity null', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    assert.equal(res.data.overall.overallScore, null);
    assert.equal(res.data.overall.maturityLevel, null);
    assert.equal(res.data.dimensions[0].dimensionScore, null);
  });
});

test('32. Pasif criteria dahil edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [
        { code: 'A1' },
        { code: 'A2', active: false },
      ] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    const dimA = res.data.dimensions[0];
    assert.equal(dimA.totalCriteriaCount, 1); // pasif A2 sayılmadı
    assert.equal(dimA.dimensionScore, 100);
  });
});

test('33. Pasif dimension dahil edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 1, active: false, criteria: [{ code: 'B1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    const res = await calculateAssessmentSummary(a.id, admin, pool);
    assert.equal(res.data.dimensions.length, 1); // pasif B yok
    assert.equal(res.data.overall.totalDimensionsCount, 1);
  });
});

test('34. Summary satırları üretilir (1 overall + boyut)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 1, criteria: [{ code: 'B1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await calculateAssessmentSummary(a.id, admin, pool);
    const overall = await pool.query('SELECT COUNT(*) c FROM assessment_summary WHERE assessment_id = $1 AND dimension_id IS NULL', [a.id]);
    const dimRows = await pool.query('SELECT COUNT(*) c FROM assessment_summary WHERE assessment_id = $1 AND dimension_id IS NOT NULL', [a.id]);
    assert.equal(overall.rows[0].c, '1');
    assert.equal(dimRows.rows[0].c, '2');
  });
});

test('35. İkinci hesaplama duplicate summary üretmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await calculateAssessmentSummary(a.id, admin, pool);
    await calculateAssessmentSummary(a.id, admin, pool);
    const rows = await pool.query('SELECT COUNT(*) c FROM assessment_summary WHERE assessment_id = $1', [a.id]);
    assert.equal(rows.rows[0].c, '2'); // 1 overall + 1 boyut (duplike yok)
  });
});

test('36. calculated_by actor olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await calculateAssessmentSummary(a.id, admin, pool);
    const r = await pool.query('SELECT DISTINCT calculated_by FROM assessment_summary WHERE assessment_id = $1', [a.id]);
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].calculated_by, admin.id);
  });
});

test('37. calculated_at güncellenir (yeniden hesapta ilerler)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    const first = await calculateAssessmentSummary(a.id, admin, pool);
    await new Promise((r) => setTimeout(r, 10));
    const second = await calculateAssessmentSummary(a.id, admin, pool);
    assert.ok(new Date(second.data.calculatedAt).getTime() >= new Date(first.data.calculatedAt).getTime());
  });
});

test('38. Audit ASSESSMENT_SUMMARY_CALCULATED yazılır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await calculateAssessmentSummary(a.id, admin, pool);
    const r = await pool.query(`SELECT * FROM audit_logs WHERE action = 'ASSESSMENT_SUMMARY_CALCULATED' AND entity_id = $1`, [a.id]);
    assert.equal(r.rows.length, 1);
  });
});

test('39. Hata halinde rollback (önceki summary korunur)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await calculateAssessmentSummary(a.id, admin, pool);
    const before = await pool.query('SELECT COUNT(*) c FROM assessment_summary WHERE assessment_id = $1', [a.id]);

    // INSERT aşamasında patlat → DELETE dahil rollback olmalı.
    const poisoned = poisonPool(pool, 'maturity_level, calculated_by');
    await assert.rejects(() => calculateAssessmentSummary(a.id, admin, poisoned), /injected failure/);

    const after = await pool.query('SELECT COUNT(*) c FROM assessment_summary WHERE assessment_id = $1', [a.id]);
    assert.equal(after.rows[0].c, before.rows[0].c); // eski özet korundu
  });
});

test('40. getAssessmentSummary hesap sonrası çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
    ]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
    await calculateAssessmentSummary(a.id, admin, pool);
    const get = await getAssessmentSummary(a.id, admin, pool);
    assert.equal(get.ok, true);
    assert.equal(get.data.calculated, true);
    assert.equal(get.data.overall.overallScore, 100);
    assert.equal(get.data.overall.maturityLevel, 'leading');
  });
});

test('41. getAssessmentSummary hesap yokken calculated:false', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedCustomTemplate(pool, [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }] }]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    const get = await getAssessmentSummary(a.id, admin, pool);
    assert.equal(get.data.calculated, false);
    assert.equal(get.data.overall.overallScore, null);
  });
});

test('42. calculate viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId } = await seedCustomTemplate(pool, [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }] }]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    const res = await calculateAssessmentSummary(a.id, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('43. calculate field_expert çalışır (assessments.edit)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const field = await seedUser(pool, 'field_expert');
    const companyId = await seedCompany(pool, admin.id);
    const { templateId, critIdByCode } = await seedCustomTemplate(pool, [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }] }]);
    const a = await createAssessment({ companyId, templateId }, admin, pool);
    await scoreCriterion(pool, a.id, critIdByCode.A1, 4, field);
    const res = await calculateAssessmentSummary(a.id, field, pool);
    assert.equal(res.ok, true);
    assert.equal(res.data.overall.overallScore, 75);
  });
});

test('44. public.assessment_summary izolasyon (değişmez)', { skip: SKIP_NO_DB }, async () => {
  const check = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const before = parseInt((await check.query('SELECT COUNT(*) c FROM public.assessment_summary')).rows[0].c, 10);
    await withTestSchema(async ({ pool }) => {
      const admin = await seedUser(pool, 'admin');
      const companyId = await seedCompany(pool, admin.id);
      const { templateId, critIdByCode } = await seedCustomTemplate(pool, [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }] }]);
      const a = await createAssessment({ companyId, templateId }, admin, pool);
      await scoreCriterion(pool, a.id, critIdByCode.A1, 5, admin);
      await calculateAssessmentSummary(a.id, admin, pool);
    });
    const after = parseInt((await check.query('SELECT COUNT(*) c FROM public.assessment_summary')).rows[0].c, 10);
    assert.equal(after, before);
  } finally {
    await check.end().catch(() => {});
  }
});

function _round(v, d) { const f = Math.pow(10, d); return Math.round(v * f) / f; }
