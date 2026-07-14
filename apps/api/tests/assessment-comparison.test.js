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
const {
  buildComparison,
  COMPARISON_ELIGIBLE_STATUSES,
  COMPARISON_MIN_RELIABLE_SAMPLE,
} = require('../src/services/assessment-comparison.service');
const { ASSESSMENT_STATUSES } = require('../src/models/assessment.constants');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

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
  const schemaName = `test_acmp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
    `INSERT INTO companies (id, company_code, company_name, sector, created_by, updated_by)
     VALUES ($1, $2, 'Firma', 'Teknoloji', $3, $3)`,
    [id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]
  );
  return id;
}

// dims: [{ code, weight, criteria:[{ code }] }]
async function seedTemplate(pool, dims) {
  const templateId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'KPY Özel', 1, true)`,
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
       VALUES ($1, $2, $3, $4, $5, $6, true)`,
      [dimId, templateId, d.code, 'Boyut ' + d.code, d.weight, dOrder++]
    );
    let cOrder = 0;
    for (const c of d.criteria || []) {
      const critId = crypto.randomUUID();
      critIdByCode[c.code] = critId;
      await pool.query(
        `INSERT INTO assessment_criteria
           (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order, is_active)
         VALUES ($1, $2, $3, $4, 'scale', 1, 5, 1, $5, true)`,
        [critId, dimId, c.code, 'Kriter ' + c.code, cOrder++]
      );
    }
  }
  return { templateId, dimIdByCode, critIdByCode };
}

// İki boyut, tek kriter (öngörülebilir skor): norm(v)=(v-1)/4*100; overall = boyut ort.
function twoDims() {
  return [
    { code: 'A', weight: 0.5, criteria: [{ code: 'A1' }] },
    { code: 'B', weight: 0.5, criteria: [{ code: 'B1' }] },
  ];
}

/**
 * Assessment oluşturur, skorlar, summary hesaplar. status varsayılan completed
 * (peer uygunluğu). completedAt verilirse tarih override edilir (zamansal testler).
 * calculate:false → summary hesaplanmaz. scores:{} → overall null.
 */
async function makeAssessment(pool, actor, { companyId, tpl, scores = {}, status = 'completed', completedAt, calculate = true }) {
  const created = await createAssessment({ companyId, templateId: tpl.templateId, assessmentStatus: status }, actor, pool);
  assert.ok(created.ok, 'assessment oluşturulmalı: ' + JSON.stringify(created));
  for (const [code, val] of Object.entries(scores)) {
    const r = await upsertScore(created.id, { criterionId: tpl.critIdByCode[code], numericScore: val }, actor, pool);
    assert.ok(r.ok, 'skor: ' + JSON.stringify(r));
  }
  if (calculate) {
    const c = await calculateAssessmentSummary(created.id, actor, pool);
    assert.ok(c.ok, 'summary: ' + JSON.stringify(c));
  }
  if (completedAt) {
    await pool.query('UPDATE assessments SET completed_at = $1 WHERE id = $2', [completedAt, created.id]);
  }
  return created.id;
}

function walk(node, cb, keyPath = '$') {
  if (Array.isArray(node)) node.forEach((n, i) => walk(n, cb, `${keyPath}[${i}]`));
  else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) { cb(k, node[k], keyPath); walk(node[k], cb, `${keyPath}.${k}`); }
  }
}

const FORBIDDEN = ['password', 'passwordhash', 'salt', 'session', 'csrf', 'token', 'apikey', 'api_key', 'database_url', 'session_secret'];

// ══════════════════════════════════════════════════════════════════════════════

test('1. Servis dosyası vardır ve buildComparison fonksiyondur', () => {
  assert.equal(typeof buildComparison, 'function');
});

test('2. Current assessment overall skoru gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.overall.currentScore, 100);
  });
});

test('3. Current assessment peer set\'e dahil edilmez (tek kayıt → sample 0)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 0);
    assert.equal(cmp.overall.peerAverage, null);
  });
});

test('4. Arşivli assessment peer\'e dahil edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const peer = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } });
    await pool.query('UPDATE assessments SET archived_at = CURRENT_TIMESTAMP WHERE id = $1', [peer]);
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 0);
  });
});

test('5. Summary olmayan assessment peer\'e dahil edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 }, calculate: false });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 0);
  });
});

test('6. Null overall skorlu assessment peer\'e dahil edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    // skorsuz + summary hesaplı → overall null
    await makeAssessment(pool, actor, { companyId, tpl, scores: {} });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 0);
  });
});

test('7. Farklı template peer\'e dahil edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tplA = await seedTemplate(pool, twoDims());
    const tplB = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl: tplA, scores: { A1: 5, B1: 5 } });
    await makeAssessment(pool, actor, { companyId, tpl: tplB, scores: { A1: 3, B1: 3 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 0);
  });
});

test('8. Aynı template peer dahil edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 1);
  });
});

test('9. Peer average doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } }); // 100
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } }); // peer 100
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } }); // peer 50
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 2);
    assert.equal(cmp.overall.peerAverage, 75);
  });
});

test('10. Overall difference doğru (current - peerAverage)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } }); // 100
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } }); // 50
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.overall.peerAverage, 50);
    assert.equal(cmp.overall.difference, 50);
  });
});

test('11. Sample count doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    for (let i = 0; i < 3; i++) await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 4, B1: 4 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.sampleCount, 3);
  });
});

test('12. Sample 0 ise peerAverage null', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.overall.peerAverage, null);
    assert.equal(cmp.overall.difference, null);
  });
});

test('13. Az örnekte LIMITED_COMPARISON_DATA', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } });
    const cmp = await buildComparison(cur, { pool });
    assert.ok(cmp.sampleCount < COMPARISON_MIN_RELIABLE_SAMPLE);
    assert.ok(cmp.warnings.some((w) => w.code === 'LIMITED_COMPARISON_DATA'));
  });
});

test('14. Percentile alanı yoktur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.ok(!JSON.stringify(cmp).toLowerCase().includes('percentile'));
  });
});

test('15. Sahte sektör ortalaması yoktur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.ok(!JSON.stringify(cmp).toLowerCase().includes('sector'));
  });
});

test('16. Dimension averages doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } }); // A=100,B=100
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 1 } }); // A=50,B=0
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 3 } }); // A=100,B=50
    const cmp = await buildComparison(cur, { pool });
    const A = cmp.dimensions.find((d) => d.code === 'A');
    const B = cmp.dimensions.find((d) => d.code === 'B');
    assert.equal(A.peerAverage, 75); // (50+100)/2
    assert.equal(B.peerAverage, 25); // (0+50)/2
    assert.equal(A.currentScore, 100);
    assert.equal(A.difference, 25);
    assert.equal(B.difference, 75);
  });
});

test('17. Dimension null score peer ortalamasına girmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    // peer yalnız A skorlu → B boyutu null
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3 } });
    const cmp = await buildComparison(cur, { pool });
    const A = cmp.dimensions.find((d) => d.code === 'A');
    const B = cmp.dimensions.find((d) => d.code === 'B');
    assert.equal(A.peerSampleCount, 1);
    assert.equal(B.peerSampleCount, 0);
    assert.equal(B.peerAverage, null);
  });
});

test('18. Dimension peer sample count doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 4, B1: 4 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.dimensions.find((d) => d.code === 'A').peerSampleCount, 2);
  });
});

test('19. En güçlü 3 boyut doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, [
      { code: 'A', weight: 0.25, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 0.25, criteria: [{ code: 'B1' }] },
      { code: 'C', weight: 0.25, criteria: [{ code: 'C1' }] },
      { code: 'D', weight: 0.25, criteria: [{ code: 'D1' }] },
    ]);
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 4, C1: 3, D1: 2 } });
    const cmp = await buildComparison(cur, { pool });
    assert.deepEqual(cmp.strongestDimensions.map((d) => d.code), ['A', 'B', 'C']);
  });
});

test('20. En zayıf 3 boyut doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, [
      { code: 'A', weight: 0.25, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 0.25, criteria: [{ code: 'B1' }] },
      { code: 'C', weight: 0.25, criteria: [{ code: 'C1' }] },
      { code: 'D', weight: 0.25, criteria: [{ code: 'D1' }] },
    ]);
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 4, C1: 3, D1: 2 } });
    const cmp = await buildComparison(cur, { pool });
    assert.deepEqual(cmp.weakestDimensions.map((d) => d.code), ['D', 'C', 'B']);
  });
});

test('21. Null score boyut sıralamaya alınmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, [
      { code: 'A', weight: 0.25, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 0.25, criteria: [{ code: 'B1' }] },
      { code: 'C', weight: 0.25, criteria: [{ code: 'C1' }] },
      { code: 'D', weight: 0.25, criteria: [{ code: 'D1' }] },
    ]);
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 4 } }); // C,D null
    const cmp = await buildComparison(cur, { pool });
    assert.deepEqual(cmp.strongestDimensions.map((d) => d.code), ['A', 'B']);
    assert.ok(!cmp.weakestDimensions.some((d) => d.code === 'C' || d.code === 'D'));
  });
});

test('22. Eşitlikte template sırası korunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, [
      { code: 'A', weight: 0.34, criteria: [{ code: 'A1' }] },
      { code: 'B', weight: 0.33, criteria: [{ code: 'B1' }] },
      { code: 'C', weight: 0.33, criteria: [{ code: 'C1' }] },
    ]);
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 4, B1: 4, C1: 3 } }); // A,B tie 75
    const cmp = await buildComparison(cur, { pool });
    assert.deepEqual(cmp.strongestDimensions.map((d) => d.code), ['A', 'B', 'C']);
    assert.deepEqual(cmp.weakestDimensions.map((d) => d.code), ['C', 'A', 'B']);
  });
});

test('23. Aynı firma önceki assessment bulunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const prev = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 }, completedAt: '2026-01-01T00:00:00Z' });
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' });
    const cmp = await buildComparison(cur, { pool });
    assert.ok(cmp.previousAssessment);
    assert.equal(cmp.previousAssessment.assessmentId, prev);
  });
});

test('24. Farklı firma previous olarak alınmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyA = await seedCompany(pool, actor.id);
    const companyB = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    await makeAssessment(pool, actor, { companyId: companyB, tpl, scores: { A1: 3, B1: 3 }, completedAt: '2026-01-01T00:00:00Z' });
    const cur = await makeAssessment(pool, actor, { companyId: companyA, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.previousAssessment, null);
  });
});

test('25. Farklı template previous olarak alınmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tplA = await seedTemplate(pool, twoDims());
    const tplB = await seedTemplate(pool, twoDims());
    await makeAssessment(pool, actor, { companyId, tpl: tplB, scores: { A1: 3, B1: 3 }, completedAt: '2026-01-01T00:00:00Z' });
    const cur = await makeAssessment(pool, actor, { companyId, tpl: tplA, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.previousAssessment, null);
  });
});

test('26. En yakın önceki assessment seçilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 2, B1: 2 }, completedAt: '2026-01-01T00:00:00Z' });
    const near = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 }, completedAt: '2026-03-01T00:00:00Z' });
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.previousAssessment.assessmentId, near);
  });
});

test('27. Gelecekteki assessment previous olarak alınmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 }, completedAt: '2026-09-01T00:00:00Z' });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.previousAssessment, null);
  });
});

test('28. Previous overall difference doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 }, completedAt: '2026-01-01T00:00:00Z' }); // 50
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' }); // 100
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.previousAssessment.overallScore, 50);
    assert.equal(cmp.previousAssessment.difference, 50); // 100 - 50
  });
});

test('29. Previous maturity gelir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-01-01T00:00:00Z' });
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 }, completedAt: '2026-06-01T00:00:00Z' });
    const cmp = await buildComparison(cur, { pool });
    assert.ok('maturityLevel' in cmp.previousAssessment);
    assert.equal(cmp.previousAssessment.maturityLevel, 'leading'); // 100 → leading
  });
});

test('30. Previous yoksa null', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.previousAssessment, null);
  });
});

test('31. Previous yoksa NO_PREVIOUS_ASSESSMENT warning', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.ok(cmp.warnings.some((w) => w.code === 'NO_PREVIOUS_ASSESSMENT'));
  });
});

test('32. Output JSON serialize edilebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.deepEqual(JSON.parse(JSON.stringify(cmp)), cmp);
  });
});

test('33. Decimal string number\'a çevrilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 3, B1: 3 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(typeof cmp.overall.currentScore, 'number');
    assert.equal(typeof cmp.overall.peerAverage, 'number');
    assert.equal(typeof cmp.templateVersion, 'number');
  });
});

test('34. NaN/Infinity yoktur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    walk(cmp, (k, v, p) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), `${p}.${k}`); });
  });
});

test('35. Secret alan yoktur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    walk(cmp, (k, v, p) => {
      const kl = k.toLowerCase();
      assert.ok(!FORBIDDEN.some((f) => kl.includes(f)), `yasak '${k}' @ ${p}`);
    });
  });
});

test('36. buildComparison yazma yapmaz (read-only, izole şema kayıt sayısı değişmez)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const before = await pool.query('SELECT COUNT(*)::int c FROM assessments');
    const beforeSum = await pool.query('SELECT COUNT(*)::int c FROM assessment_summary');
    await buildComparison(cur, { pool });
    const after = await pool.query('SELECT COUNT(*)::int c FROM assessments');
    const afterSum = await pool.query('SELECT COUNT(*)::int c FROM assessment_summary');
    assert.equal(after.rows[0].c, before.rows[0].c);
    assert.equal(afterSum.rows[0].c, beforeSum.rows[0].c);
  });
});

test('37. Geçersiz assessmentId → INVALID_ASSESSMENT_ID', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => buildComparison('nope', { pool }), (e) => e.code === 'INVALID_ASSESSMENT_ID');
  });
});

test('38. Var olmayan assessment → ASSESSMENT_NOT_FOUND', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    await assert.rejects(() => buildComparison(crypto.randomUUID(), { pool }), (e) => e.code === 'ASSESSMENT_NOT_FOUND');
  });
});

test('39. Eligible statuses constants\'tan türer, min sample sabiti tanımlı', () => {
  for (const s of COMPARISON_ELIGIBLE_STATUSES) assert.ok(ASSESSMENT_STATUSES.includes(s), `${s} geçerli status olmalı`);
  assert.ok(COMPARISON_ELIGIBLE_STATUSES.includes('completed'));
  assert.ok(COMPARISON_ELIGIBLE_STATUSES.includes('approved'));
  assert.equal(typeof COMPARISON_MIN_RELIABLE_SAMPLE, 'number');
  assert.ok(COMPARISON_MIN_RELIABLE_SAMPLE >= 1);
});

test('40. method same-template ve templateVersion doğru', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool, twoDims());
    const cur = await makeAssessment(pool, actor, { companyId, tpl, scores: { A1: 5, B1: 5 } });
    const cmp = await buildComparison(cur, { pool });
    assert.equal(cmp.method, 'same-template');
    assert.equal(cmp.templateId, tpl.templateId);
    assert.equal(cmp.templateVersion, 1);
  });
});
