'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { createAssessment, upsertScore } = require('../src/services/assessment.service');
const { calculateAssessmentSummary } = require('../src/services/assessment-calculation.service');
const { buildReportInput } = require('../src/services/assessment-report-input.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// ── izole test şeması ──────────────────────────────────────────────────────────
class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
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
    } finally { client.release(); }
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_ari_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

// ── seed yardımcıları ────────────────────────────────────────────────────────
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

async function seedCompany(pool, actorId, extra = {}) {
  const id = crypto.randomUUID();
  const pick = (k, d) => (k in extra ? extra[k] : d);
  await pool.query(
    `INSERT INTO companies
       (id, company_code, company_name, sector, sub_sector, employee_count,
        ownership_type, country, city, website, created_by, updated_by)
     VALUES ($1, $2, 'Firma A.Ş.', 'Teknoloji', $3, $4, 'private', 'Türkiye', $5, $6, $7, $7)`,
    [
      id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      pick('subSector', 'Yazılım'),
      pick('employeeCount', 100),
      pick('city', 'İstanbul'),
      pick('website', 'https://ornek.com'),
      actorId,
    ]
  );
  return id;
}

async function seedVisit(pool, companyId, actorId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO visits (id, company_id, visit_date, visit_type, visit_status, notes, created_by)
     VALUES ($1, $2, '2026-07-01', 'onsite', 'completed', 'Ziyaret notu', $3)`,
    [id, companyId, actorId]
  );
  return id;
}

// dims: [{ code, weight, active=true, criteria:[{ code, weight=1, min=1, max=5, active=true }] }]
async function seedTemplate(pool, dims) {
  const templateId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, description, is_active)
     VALUES ($1, $2, 'KPY Özel', 1, 'Şablon açıklaması', true)`,
    [templateId, 'CT' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  const critIdByCode = {};
  const dimIdByCode = {};
  let dOrder = 0;
  for (const d of dims) {
    const dimId = crypto.randomUUID();
    dimIdByCode[d.code] = dimId;
    await pool.query(
      `INSERT INTO assessment_dimensions
         (id, template_id, dimension_code, dimension_name, description, weight, display_order, is_active)
       VALUES ($1, $2, $3, $4, 'Boyut açıklaması', $5, $6, $7)`,
      [dimId, templateId, d.code, 'Boyut ' + d.code, d.weight, dOrder++, d.active !== false]
    );
    let cOrder = 0;
    for (const c of d.criteria || []) {
      const critId = crypto.randomUUID();
      critIdByCode[c.code] = critId;
      await pool.query(
        `INSERT INTO assessment_criteria
           (id, dimension_id, criterion_code, criterion_name, description, score_type,
            min_score, max_score, weight, display_order, is_active)
         VALUES ($1, $2, $3, $4, 'Kriter açıklaması', 'scale', $5, $6, $7, $8, $9)`,
        [critId, dimId, c.code, 'Kriter ' + c.code, c.min ?? 1, c.max ?? 5, c.weight ?? 1, cOrder++, c.active !== false]
      );
    }
  }
  return { templateId, dimIdByCode, critIdByCode };
}

const TWO_DIMS = [
  { code: 'A', weight: 0.5, criteria: [{ code: 'A1' }, { code: 'A2' }] },
  { code: 'B', weight: 0.5, criteria: [{ code: 'B1' }, { code: 'B2' }] },
];

/**
 * Firma + template + assessment + skorlar + (varsayılan) summary kurar.
 * opts: { dims, scores:{critCode:val}, status, visitId, company, calculate, companyId, template }
 */
async function setupAssessment(pool, actor, opts = {}) {
  const companyId = opts.companyId || await seedCompany(pool, actor.id, opts.company || {});
  const tpl = opts.template || await seedTemplate(pool, opts.dims || TWO_DIMS);
  const created = await createAssessment(
    { companyId, templateId: tpl.templateId, visitId: opts.visitId, assessmentStatus: opts.status || 'in_progress' },
    actor, pool
  );
  assert.ok(created.ok, 'assessment oluşturulmalı: ' + JSON.stringify(created));
  const assessmentId = created.id;
  const scores = opts.scores || { A1: 5, A2: 3, B1: 4, B2: 2 };
  for (const [code, val] of Object.entries(scores)) {
    const critId = tpl.critIdByCode[code];
    const r = await upsertScore(assessmentId, { criterionId: critId, numericScore: val }, actor, pool);
    assert.ok(r.ok, 'skor girilmeli: ' + JSON.stringify(r));
  }
  if (opts.calculate !== false) {
    const c = await calculateAssessmentSummary(assessmentId, actor, pool);
    assert.ok(c.ok, 'summary hesaplanmalı: ' + JSON.stringify(c));
  }
  return { assessmentId, companyId, tpl };
}

// ── recursive yürüyücü ─────────────────────────────────────────────────────────
function walk(node, cb, keyPath = '$') {
  if (Array.isArray(node)) {
    node.forEach((n, i) => walk(n, cb, `${keyPath}[${i}]`));
  } else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) {
      cb(k, node[k], keyPath);
      walk(node[k], cb, `${keyPath}.${k}`);
    }
  }
}

const FORBIDDEN = ['password', 'passwordhash', 'salt', 'session', 'csrf', 'token', 'apikey', 'api_key', 'database_url', 'session_secret'];

// ══════════════════════════════════════════════════════════════════════════════

test('1. Servis dosyası vardır ve buildReportInput fonksiyondur', () => {
  assert.equal(typeof buildReportInput, 'function');
});

test('2. Geçerli assessment snapshot üretir (tüm üst düzey anahtarlar)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    for (const k of ['company', 'visit', 'assessment', 'template', 'summary', 'dimensions', 'scores', 'coverage', 'comparison', 'dataQualityWarnings']) {
      assert.ok(k in snap, `${k} eksik`);
    }
    assert.ok(Array.isArray(snap.dimensions));
    assert.ok(Array.isArray(snap.scores));
    assert.ok(Array.isArray(snap.dataQualityWarnings));
  });
});

test('3. Company güvenli alanları gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    for (const k of ['id', 'companyCode', 'name', 'sector', 'subSector', 'employeeCount', 'ownershipType', 'country', 'city', 'website']) {
      assert.ok(k in snap.company, `company.${k} eksik`);
    }
    assert.equal(snap.company.name, 'Firma A.Ş.');
    assert.equal(typeof snap.company.employeeCount, 'number');
  });
});

test('4. Hassas company/user alanları snapshot\'a girmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    for (const k of ['created_by', 'createdBy', 'updated_by', 'updatedBy', 'archived_by', 'is_archived', 'password_hash', 'password_salt']) {
      assert.ok(!(k in snap.company), `company.${k} olmamalı`);
    }
  });
});

test('5. Visit bağlıysa güvenli visit alanları gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const visitId = await seedVisit(pool, companyId, actor.id);
    const { assessmentId } = await setupAssessment(pool, actor, { companyId, visitId });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.ok(snap.visit);
    assert.deepEqual(Object.keys(snap.visit).sort(), ['id', 'notes', 'status', 'visitDate', 'visitType'].sort());
    assert.equal(snap.visit.status, 'completed');
    assert.equal(snap.visit.visitType, 'onsite');
    assert.equal(snap.visit.visitDate, '2026-07-01');
  });
});

test('6. Visit yoksa null gelir + NO_VISIT_LINKED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    assert.equal(snap.visit, null);
    assert.ok(snap.dataQualityWarnings.some((w) => w.code === 'NO_VISIT_LINKED'));
  });
});

test('6b. Başka firmaya ait visit → VISIT_COMPANY_MISMATCH', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyA = await seedCompany(pool, actor.id);
    const companyB = await seedCompany(pool, actor.id);
    const visitB = await seedVisit(pool, companyB, actor.id);
    const { assessmentId } = await setupAssessment(pool, actor, { companyId: companyA });
    // Doğrudan SQL ile farklı firmaya ait visit'i bağla (servis doğrulamasını atla).
    await pool.query('UPDATE assessments SET visit_id = $1 WHERE id = $2', [visitB, assessmentId]);
    await assert.rejects(() => buildReportInput(assessmentId, { pool }), (e) => e.code === 'VISIT_COMPANY_MISMATCH');
  });
});

test('7. Assessment alanları gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId, companyId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    for (const k of ['id', 'companyId', 'visitId', 'templateId', 'status', 'notes', 'startedAt', 'completedAt', 'createdAt', 'updatedAt']) {
      assert.ok(k in snap.assessment, `assessment.${k} eksik`);
    }
    assert.equal(snap.assessment.id, assessmentId);
    assert.equal(snap.assessment.companyId, companyId);
  });
});

test('8. Template alanları gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    assert.deepEqual(Object.keys(snap.template).sort(), ['code', 'description', 'id', 'name', 'version'].sort());
    assert.equal(snap.template.version, 1);
    assert.equal(snap.template.name, 'KPY Özel');
  });
});

test('9. Summary alanları gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    for (const k of ['overallScore', 'maturityLevel', 'calculatedAt', 'scoredDimensionsCount', 'totalDimensionsCount', 'completionRatio']) {
      assert.ok(k in snap.summary, `summary.${k} eksik`);
    }
    assert.equal(typeof snap.summary.overallScore, 'number');
    assert.equal(snap.summary.totalDimensionsCount, 2);
  });
});

test('10. Summary yoksa ASSESSMENT_SUMMARY_REQUIRED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { calculate: false });
    await assert.rejects(() => buildReportInput(assessmentId, { pool }), (e) => e.code === 'ASSESSMENT_SUMMARY_REQUIRED');
  });
});

test('11. Score yoksa ASSESSMENT_SCORES_REQUIRED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, TWO_DIMS);
    const created = await createAssessment({ companyId, templateId: tpl.templateId, assessmentStatus: 'in_progress' }, actor, pool);
    await assert.rejects(() => buildReportInput(created.id, { pool }), (e) => e.code === 'ASSESSMENT_SCORES_REQUIRED');
  });
});

test('12. Dimensions template sırasında gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const dims = [
      { code: 'Z', weight: 0.5, criteria: [{ code: 'Z1' }] },
      { code: 'A', weight: 0.5, criteria: [{ code: 'A1' }] },
    ];
    const { assessmentId } = await setupAssessment(pool, actor, { dims, scores: { Z1: 4, A1: 4 } });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.deepEqual(snap.dimensions.map((d) => d.code), ['Z', 'A']); // display_order korunur
  });
});

test('13. Criteria template sırasında gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const dims = [{ code: 'A', weight: 1, criteria: [{ code: 'A3' }, { code: 'A1' }, { code: 'A2' }] }];
    const { assessmentId } = await setupAssessment(pool, actor, { dims, scores: { A3: 4, A1: 3, A2: 5 } });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.deepEqual(snap.dimensions[0].criteria.map((c) => c.code), ['A3', 'A1', 'A2']);
  });
});

test('14. Pasif dimension snapshot\'a alınmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const dims = [
      { code: 'A', weight: 1, criteria: [{ code: 'A1' }] },
      { code: 'X', weight: 1, active: false, criteria: [{ code: 'X1' }] },
    ];
    const { assessmentId } = await setupAssessment(pool, actor, { dims, scores: { A1: 4 } });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.deepEqual(snap.dimensions.map((d) => d.code), ['A']);
  });
});

test('15. Pasif criterion snapshot\'a alınmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const dims = [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }, { code: 'A2', active: false }] }];
    const { assessmentId } = await setupAssessment(pool, actor, { dims, scores: { A1: 4 } });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.deepEqual(snap.dimensions[0].criteria.map((c) => c.code), ['A1']);
    assert.equal(snap.dimensions[0].totalCriteriaCount, 1);
  });
});

test('16. Existing score doğru criterion\'a bağlanır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const dims = [{ code: 'A', weight: 1, criteria: [{ code: 'A1' }, { code: 'A2' }] }];
    const { assessmentId } = await setupAssessment(pool, actor, { dims, scores: { A1: 5, A2: 2 } });
    const snap = await buildReportInput(assessmentId, { pool });
    const crits = snap.dimensions[0].criteria;
    assert.equal(crits.find((c) => c.code === 'A1').numericScore, 5);
    assert.equal(crits.find((c) => c.code === 'A2').numericScore, 2);
  });
});

test('17. numericScore number olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    for (const s of snap.scores) assert.equal(typeof s.numericScore, 'number');
  });
});

test('18. normalizedScore doğru hesaplanır (4/[1..5] → 75)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const dims = [{ code: 'A', weight: 1, criteria: [{ code: 'A1', min: 1, max: 5 }] }];
    const { assessmentId } = await setupAssessment(pool, actor, { dims, scores: { A1: 4 } });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.equal(snap.dimensions[0].criteria[0].normalizedScore, 75);
  });
});

test('19. Coverage scored criteria doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5, B1: 4 } }); // 2 skor
    const snap = await buildReportInput(assessmentId, { pool });
    assert.equal(snap.coverage.scoredCriteriaCount, 2);
  });
});

test('20. Coverage total criteria doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    assert.equal(snap.coverage.totalCriteriaCount, 4);
  });
});

test('21. Coverage scored dimensions doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5 } }); // yalnız A boyutu
    const snap = await buildReportInput(assessmentId, { pool });
    assert.equal(snap.coverage.scoredDimensionsCount, 1);
    assert.equal(snap.coverage.totalDimensionsCount, 2);
  });
});

test('22. Ratio değerleri 0–1 aralığında', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5, A2: 3 } });
    const snap = await buildReportInput(assessmentId, { pool });
    for (const r of [snap.coverage.criteriaCompletionRatio, snap.coverage.dimensionCompletionRatio]) {
      assert.ok(r >= 0 && r <= 1, `ratio 0-1 olmalı: ${r}`);
    }
    for (const d of snap.dimensions) assert.ok(d.completionRatio >= 0 && d.completionRatio <= 1);
  });
});

test('23. Full coverage isComplete true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5, A2: 3, B1: 4, B2: 2 } });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.equal(snap.coverage.isComplete, true);
    assert.ok(!snap.dataQualityWarnings.some((w) => w.code === 'PARTIAL_CRITERIA_COVERAGE'));
  });
});

test('24. Partial criteria → PARTIAL_CRITERIA_COVERAGE', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5, A2: 3, B1: 4 } }); // B2 eksik
    const snap = await buildReportInput(assessmentId, { pool });
    assert.ok(snap.dataQualityWarnings.some((w) => w.code === 'PARTIAL_CRITERIA_COVERAGE'));
  });
});

test('25. Partial dimension → PARTIAL_DIMENSION_COVERAGE', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5, A2: 3 } }); // B boyutu hiç yok
    const snap = await buildReportInput(assessmentId, { pool });
    assert.ok(snap.dataQualityWarnings.some((w) => w.code === 'PARTIAL_DIMENSION_COVERAGE'));
  });
});

test('26. No visit → NO_VISIT_LINKED (info)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    const w = snap.dataQualityWarnings.find((x) => x.code === 'NO_VISIT_LINKED');
    assert.ok(w);
    assert.equal(w.severity, 'info');
  });
});

test('27. Eksik firma profil alanı → MISSING_COMPANY_PROFILE_FIELD', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id, { website: null, city: null });
    const { assessmentId } = await setupAssessment(pool, actor, { companyId });
    const snap = await buildReportInput(assessmentId, { pool });
    assert.ok(snap.dataQualityWarnings.some((w) => w.code === 'MISSING_COMPANY_PROFILE_FIELD'));
  });
});

test('28. Warning code duplicate olmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor, { scores: { A1: 5 } });
    const snap = await buildReportInput(assessmentId, { pool });
    const codes = snap.dataQualityWarnings.map((w) => w.code);
    assert.equal(codes.length, new Set(codes).size, 'duplicate warning code var');
  });
});

test('29. Date alanları ISO string olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    assert.match(snap.assessment.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    assert.match(snap.summary.calculatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});

test('30. Snapshot içinde undefined yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    walk(snap, (k, v, p) => assert.notEqual(v, undefined, `undefined @ ${p}.${k}`));
  });
});

test('31. Snapshot içinde NaN yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    walk(snap, (k, v, p) => { if (typeof v === 'number') assert.ok(!Number.isNaN(v), `NaN @ ${p}.${k}`); });
  });
});

test('32. Snapshot içinde Infinity yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    walk(snap, (k, v, p) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), `Infinity @ ${p}.${k}`); });
  });
});

test('33. Secret anahtar isimleri hiçbir seviyede yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const visitId = await seedVisit(pool, companyId, actor.id);
    const { assessmentId } = await setupAssessment(pool, actor, { companyId, visitId });
    const snap = await buildReportInput(assessmentId, { pool });
    walk(snap, (k, v, p) => {
      const kl = k.toLowerCase();
      assert.ok(!FORBIDDEN.some((f) => kl.includes(f)), `yasak anahtar '${k}' @ ${p}`);
    });
  });
});

test('34. Password/hash/salt anahtarı yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    const s = JSON.stringify(snap).toLowerCase();
    for (const bad of ['password', 'password_hash', 'passwordhash', '"salt"']) {
      assert.ok(!s.includes(bad), `"${bad}" bulundu`);
    }
  });
});

test('35. Token/session/csrf anahtarı yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    walk(snap, (k) => {
      const kl = k.toLowerCase();
      for (const bad of ['token', 'session', 'csrf']) assert.ok(!kl.includes(bad), `'${k}' yasak`);
    });
  });
});

test('36. Ham DB error sızmaz (nonexistent → temiz domain error)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(
      () => buildReportInput(crypto.randomUUID(), { pool }),
      (e) => {
        assert.equal(e.code, 'ASSESSMENT_NOT_FOUND');
        const m = String(e.message).toLowerCase();
        assert.ok(!m.includes('select') && !m.includes('syntax') && !m.includes('relation'));
        return true;
      }
    );
  });
});

test('37. Snapshot JSON serialize edilebilir (round-trip eşit)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupAssessment(pool, actor);
    const snap = await buildReportInput(assessmentId, { pool });
    const round = JSON.parse(JSON.stringify(snap));
    assert.deepEqual(round, snap);
  });
});

test('38. Kaynak veri değişse önceki snapshot object etkilenmez (değişmezlik)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId, tpl } = await setupAssessment(pool, actor, { scores: { A1: 5, A2: 5, B1: 5, B2: 5 } });
    const snap1 = await buildReportInput(assessmentId, { pool });
    const before = JSON.stringify(snap1);
    // Kaynak veriyi değiştir (skor düşür + summary yeniden hesapla).
    await upsertScore(assessmentId, { criterionId: tpl.critIdByCode.A1, numericScore: 1 }, actor, pool);
    await calculateAssessmentSummary(assessmentId, actor, pool);
    assert.equal(JSON.stringify(snap1), before, 'snap1 kaynak değişiminden etkilenmemeli');
  });
});

test('39. Geçersiz assessmentId → INVALID_ASSESSMENT_ID', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => buildReportInput('not-a-uuid', { pool }), (e) => e.code === 'INVALID_ASSESSMENT_ID');
  });
});

test('40. pool verilmezse programmer error', async () => {
  await assert.rejects(() => buildReportInput(crypto.randomUUID(), {}), /pool/i);
});
