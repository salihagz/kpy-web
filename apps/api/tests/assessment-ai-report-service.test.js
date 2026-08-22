'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { createAssessment, upsertScore, archiveAssessment } = require('../src/services/assessment.service');
const { calculateAssessmentSummary } = require('../src/services/assessment-calculation.service');
const svc = require('../src/services/assessment-ai-report.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// Ortamda (.env) canlı AI kimlik bilgisi bulunsa bile, gerçek factory'yi kullanan
// birim/entegrasyon testleri AĞ ÇAĞRISI YAPMAMALIDIR. Bu yardımcı AI env değişkenlerini
// geçici temizler → createAiProvider('anthropic') deterministik biçimde
// CONFIGURATION_REQUIRED fırlatır (hiç istemci/istek oluşmaz). --test-concurrency=1 ile güvenli.
async function withoutAiCredentials(fn) {
  const saved = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODEL: process.env.AI_MODEL,
  };
  delete process.env.AI_PROVIDER;
  delete process.env.AI_API_KEY;
  delete process.env.AI_MODEL;
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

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
  const schemaName = `test_air_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function seedCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies
       (id, company_code, company_name, sector, sub_sector, employee_count,
        ownership_type, country, city, website, created_by, updated_by)
     VALUES ($1, $2, 'Firma A.Ş.', 'Teknoloji', 'Yazılım', 100, 'private', 'Türkiye', 'İstanbul', 'https://ornek.com', $3, $3)`,
    [id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]
  );
  return id;
}

const TWO_DIMS = [
  { code: 'A', weight: 0.5, criteria: [{ code: 'A1' }, { code: 'A2' }] },
  { code: 'B', weight: 0.5, criteria: [{ code: 'B1' }, { code: 'B2' }] },
];

async function seedTemplate(pool, dims = TWO_DIMS) {
  const templateId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, description, is_active)
     VALUES ($1, $2, 'KPY Özel', 1, 'Şablon açıklaması', true)`,
    [templateId, 'CT' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  const critIdByCode = {};
  let dOrder = 0;
  for (const d of dims) {
    const dimId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO assessment_dimensions
         (id, template_id, dimension_code, dimension_name, description, weight, display_order, is_active)
       VALUES ($1, $2, $3, $4, 'Boyut açıklaması', $5, $6, true)`,
      [dimId, templateId, d.code, 'Boyut ' + d.code, d.weight, dOrder++]
    );
    let cOrder = 0;
    for (const c of d.criteria || []) {
      const critId = crypto.randomUUID();
      critIdByCode[c.code] = critId;
      await pool.query(
        `INSERT INTO assessment_criteria
           (id, dimension_id, criterion_code, criterion_name, description, score_type,
            min_score, max_score, weight, display_order, is_active)
         VALUES ($1, $2, $3, $4, 'Kriter açıklaması', 'scale', 1, 5, $5, $6, true)`,
        [critId, dimId, c.code, 'Kriter ' + c.code, c.weight ?? 1, cOrder++]
      );
    }
  }
  return { templateId, critIdByCode };
}

// Skorlanmış + summary'li assessment kurar (mock için grounded çıktı üretecek şekilde).
async function setupScored(pool, actor, opts = {}) {
  const companyId = opts.companyId || await seedCompany(pool, actor.id);
  const tpl = opts.tpl || await seedTemplate(pool, opts.dims || TWO_DIMS);
  const created = await createAssessment(
    { companyId, templateId: tpl.templateId, assessmentStatus: opts.status || 'in_progress' },
    actor, pool
  );
  assert.ok(created.ok, 'assessment: ' + JSON.stringify(created));
  const assessmentId = created.id;
  const scores = opts.scores || { A1: 5, A2: 5, B1: 2, B2: 2 };
  for (const [code, val] of Object.entries(scores)) {
    const r = await upsertScore(assessmentId, { criterionId: tpl.critIdByCode[code], numericScore: val }, actor, pool);
    assert.ok(r.ok, 'skor: ' + JSON.stringify(r));
  }
  if (opts.calculate !== false) {
    const c = await calculateAssessmentSummary(assessmentId, actor, pool);
    assert.ok(c.ok, 'summary: ' + JSON.stringify(c));
  }
  return { assessmentId, companyId, tpl };
}

// Provider factory yardımcıları (DI).
function throwingProviderFactory() {
  return () => ({
    name: 'mock', modelName: 'kpy-mock-report-1',
    async generateStructuredReport() { throw new Error('provider patladı (raw secret sk-123)'); },
  });
}
function invalidOutputProviderFactory() {
  return () => ({
    name: 'mock', modelName: 'kpy-mock-report-1',
    async generateStructuredReport() { return { schemaVersion: '1.0', executiveSummary: '' }; }, // eksik alanlar
  });
}

function walk(node, cb, keyPath = '$') {
  if (Array.isArray(node)) node.forEach((n, i) => walk(n, cb, `${keyPath}[${i}]`));
  else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) { cb(k, node[k], keyPath); walk(node[k], cb, `${keyPath}.${k}`); }
  }
}

async function fetchRow(pool, reportId) {
  const r = await pool.query('SELECT * FROM ai_assessment_reports WHERE id = $1', [reportId]);
  return r.rows[0];
}

async function generateOk(pool, actor, assessmentId, options = {}) {
  const res = await svc.generateReport(assessmentId, actor, { pool, ...options });
  assert.ok(res.ok, 'generate ok bekleniyor: ' + JSON.stringify(res));
  return res.report;
}

// ══════════════════════════════════════════════════════════════════════════════
// Yapı / public API
// ══════════════════════════════════════════════════════════════════════════════

test('1. Servis dosyası ve public metotlar vardır', () => {
  for (const m of ['generateReport', 'listReports', 'getLatestReport', 'getReportById', 'updateReportContent', 'approveReport']) {
    assert.equal(typeof svc[m], 'function', `${m} eksik`);
  }
  assert.equal(typeof svc.ERROR_CODES, 'object');
});

// ── generate ────────────────────────────────────────────────────────────────

test('2. Generate review raporu üretir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    assert.equal(report.status, 'review');
    assert.ok(report.output && typeof report.output === 'object');
  });
});

test('3. Generate version 1 başlar', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    assert.equal(report.version, 1);
  });
});

test('4. İkinci generate version 2 (eski review superseded)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const r1 = await generateOk(pool, actor, assessmentId);
    const r2 = await generateOk(pool, actor, assessmentId);
    assert.equal(r2.version, 2);
    const old = await fetchRow(pool, r1.id);
    assert.equal(old.status, 'superseded');
  });
});

test('5. Eş zamanlı generate çakışmaz (distinct versions)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const results = await Promise.all([
      svc.generateReport(assessmentId, actor, { pool }),
      svc.generateReport(assessmentId, actor, { pool }),
      svc.generateReport(assessmentId, actor, { pool }),
    ]);
    for (const r of results) assert.ok(r.ok, JSON.stringify(r));
    const versions = results.map((r) => r.report.version).sort();
    assert.deepEqual(versions, [1, 2, 3], 'versiyonlar tekil ve ardışık olmalı');
  });
});

test('6. Assessment yok → NOT_FOUND', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const res = await svc.generateReport(crypto.randomUUID(), actor, { pool });
    assert.equal(res.ok, false);
    assert.equal(res.status, 404);
    assert.equal(res.code, svc.ERROR_CODES.NOT_FOUND);
  });
});

test('7. Geçersiz assessmentId → 400 INVALID', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const res = await svc.generateReport('not-a-uuid', actor, { pool });
    assert.equal(res.status, 400);
  });
});

test('8. Archived assessment → generate reddi (409 ARCHIVED)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    await archiveAssessment(assessmentId, actor, pool);
    const res = await svc.generateReport(assessmentId, actor, { pool });
    assert.equal(res.status, 409);
    assert.equal(res.code, svc.ERROR_CODES.ASSESSMENT_ARCHIVED);
  });
});

test('9. Summary yok → 409 ASSESSMENT_SUMMARY_REQUIRED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor, { calculate: false });
    const res = await svc.generateReport(assessmentId, actor, { pool });
    assert.equal(res.status, 409);
    assert.equal(res.code, 'ASSESSMENT_SUMMARY_REQUIRED');
  });
});

test('10. Score yok → 409 ASSESSMENT_SCORES_REQUIRED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const companyId = await seedCompany(pool, actor.id);
    const tpl = await seedTemplate(pool);
    const created = await createAssessment({ companyId, templateId: tpl.templateId, assessmentStatus: 'in_progress' }, actor, pool);
    const res = await svc.generateReport(created.id, actor, { pool });
    assert.equal(res.status, 409);
    assert.equal(res.code, 'ASSESSMENT_SCORES_REQUIRED');
  });
});

test('11. Unsupported provider → reddi (kayıt oluşmaz)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    // Yapılandırması eksik anthropic sağlayıcısı → AĞ ÇAĞRISI YAPILMADAN güvenli reddedilir.
    const res = await withoutAiCredentials(() =>
      svc.generateReport(assessmentId, actor, { pool, provider: 'anthropic' }));
    assert.equal(res.ok, false);
    const cnt = await pool.query('SELECT COUNT(*)::int AS c FROM ai_assessment_reports WHERE assessment_id = $1', [assessmentId]);
    assert.equal(cnt.rows[0].c, 0, 'unsupported provider hiç kayıt oluşturmamalı');
  });
});

test('12. Snapshot + comparison + output + generated_by + generated_at kaydedilir; edited null', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const row = await fetchRow(pool, report.id);
    assert.ok(row.input_snapshot && typeof row.input_snapshot === 'object');
    assert.ok(row.comparison_snapshot && typeof row.comparison_snapshot === 'object');
    assert.ok(row.output_json && typeof row.output_json === 'object');
    assert.equal(row.edited_output_json, null);
    assert.ok(['low', 'medium', 'high'].includes(row.confidence_level));
    assert.equal(row.generated_by, actor.id);
    assert.ok(row.generated_at);
  });
});

test('13. Provider input mutate edilmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    let seen = null;
    const factory = () => ({
      name: 'mock', modelName: 'kpy-mock-report-1',
      async generateStructuredReport(input) {
        seen = JSON.stringify(input);
        const { buildMockReport } = require('../src/services/mock-ai-provider.service');
        const out = buildMockReport(input);
        assert.equal(JSON.stringify(input), seen, 'provider input mutate etmemeli');
        return out;
      },
    });
    const res = await svc.generateReport(assessmentId, actor, { pool, createProvider: factory });
    assert.ok(res.ok, JSON.stringify(res));
  });
});

test('14. Provider exception → failed (güvenli error, stack/secret yok)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.generateReport(assessmentId, actor, { pool, createProvider: throwingProviderFactory() });
    assert.equal(res.ok, false);
    assert.equal(res.status, 502);
    assert.equal(res.code, svc.ERROR_CODES.GENERATION_FAILED);
    const row = await fetchRow(pool, res.reportId);
    assert.equal(row.status, 'failed');
    assert.ok(row.error_message && row.error_message.length <= 8000);
    const em = row.error_message.toLowerCase();
    assert.ok(!em.includes('sk-123') && !em.includes('secret') && !em.includes('patladı'), 'ham/secret sızmamalı');
    assert.ok(!em.includes('at ') || !em.includes('.js:'), 'stack izi olmamalı');
    assert.equal(row.output_json, null, 'başarısızlıkta output_json yazılmamalı');
  });
});

test('15. Invalid output → failed', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.generateReport(assessmentId, actor, { pool, createProvider: invalidOutputProviderFactory() });
    assert.equal(res.ok, false);
    const row = await fetchRow(pool, res.reportId);
    assert.equal(row.status, 'failed');
    assert.ok(row.error_message.includes('AI_REPORT_OUTPUT_'), 'validation kodu taşımalı');
  });
});

test('16. Failed generate önceki review raporu bozmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const r1 = await generateOk(pool, actor, assessmentId);
    const fail = await svc.generateReport(assessmentId, actor, { pool, createProvider: throwingProviderFactory() });
    assert.equal(fail.ok, false);
    const old = await fetchRow(pool, r1.id);
    assert.equal(old.status, 'review', 'eski review korunmalı');
    assert.equal((await fetchRow(pool, fail.reportId)).version, 2);
  });
});

test('17. Generate audit yazılır (AI_REPORT_GENERATED)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const a = await pool.query('SELECT * FROM audit_logs WHERE action = $1 AND entity_id = $2', ['AI_REPORT_GENERATED', report.id]);
    assert.equal(a.rows.length, 1);
  });
});

test('18. Failed audit yazılır (AI_REPORT_FAILED)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.generateReport(assessmentId, actor, { pool, createProvider: throwingProviderFactory() });
    const a = await pool.query('SELECT * FROM audit_logs WHERE action = $1 AND entity_id = $2', ['AI_REPORT_FAILED', res.reportId]);
    assert.equal(a.rows.length, 1);
  });
});

test('19. Generate izinsiz (viewer) → 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    const res = await svc.generateReport(assessmentId, viewer, { pool });
    assert.equal(res.status, 403);
  });
});

// ── list ─────────────────────────────────────────────────────────────────────

test('20. List version DESC + total + tam output dönmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    await generateOk(pool, actor, assessmentId);
    await generateOk(pool, actor, assessmentId);
    const res = await svc.listReports(assessmentId, actor, { pool });
    assert.ok(res.ok);
    assert.equal(res.total, 2);
    assert.deepEqual(res.items.map((i) => i.version), [2, 1]);
    for (const it of res.items) {
      assert.ok(!('output' in it) && !('originalOutput' in it), 'listede tam output olmamalı');
      assert.equal(typeof it.hasEditedOutput, 'boolean');
    }
  });
});

test('21. List pagination (limit/offset)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    for (let i = 0; i < 3; i++) await generateOk(pool, actor, assessmentId);
    const page = await svc.listReports(assessmentId, actor, { pool, limit: 2, offset: 0 });
    assert.equal(page.items.length, 2);
    assert.equal(page.total, 3);
    assert.equal(page.limit, 2);
    const page2 = await svc.listReports(assessmentId, actor, { pool, limit: 2, offset: 2 });
    assert.equal(page2.items.length, 1);
  });
});

test('22. List max limit uygulanır (>100 → 100)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    await generateOk(pool, actor, assessmentId);
    const res = await svc.listReports(assessmentId, actor, { pool, limit: 5000 });
    assert.equal(res.limit, 100);
  });
});

test('23. List assessment yok → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const res = await svc.listReports(crypto.randomUUID(), actor, { pool });
    assert.equal(res.status, 404);
  });
});

// ── latest / detail ────────────────────────────────────────────────────────────

test('24. Latest en yüksek versiyonu döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    await generateOk(pool, actor, assessmentId);
    const r2 = await generateOk(pool, actor, assessmentId);
    const res = await svc.getLatestReport(assessmentId, actor, { pool });
    assert.ok(res.ok);
    assert.equal(res.report.id, r2.id);
    assert.equal(res.report.version, 2);
  });
});

test('25. Latest rapor yoksa 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.getLatestReport(assessmentId, actor, { pool });
    assert.equal(res.status, 404);
  });
});

test('26. Detail doğru rapor + snapshot sızmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const res = await svc.getReportById(assessmentId, report.id, actor, { pool });
    assert.ok(res.ok);
    assert.equal(res.report.id, report.id);
    assert.ok(!('inputSnapshot' in res.report) && !('comparisonSnapshot' in res.report));
    assert.ok(!('input_snapshot' in res.report) && !('comparison_snapshot' in res.report));
  });
});

test('27. Detail assessment/report mismatch → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const s1 = await setupScored(pool, actor);
    const s2 = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, s1.assessmentId);
    const res = await svc.getReportById(s2.assessmentId, report.id, actor, { pool });
    assert.equal(res.status, 404);
  });
});

test('28. Detail effective output = edited varsa edited; originalOutput değişmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Düzenlenmiş yönetici özeti metni.';
    const upd = await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    assert.ok(upd.ok, JSON.stringify(upd));
    assert.equal(upd.report.output.executiveSummary, 'Düzenlenmiş yönetici özeti metni.');
    assert.equal(upd.report.originalOutput.executiveSummary, report.output.executiveSummary);
    assert.equal(upd.report.hasEditedOutput, true);
  });
});

// ── edit ──────────────────────────────────────────────────────────────────────

test('29. Review edit başarılı; output_json korunur, edited_output_json güncellenir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Yeni özet.';
    await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    const row = await fetchRow(pool, report.id);
    assert.equal(row.output_json.executiveSummary, report.output.executiveSummary, 'orijinal korunmalı');
    assert.equal(row.edited_output_json.executiveSummary, 'Yeni özet.');
  });
});

test('30. Edit sanitize: bilinmeyen alan elenir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.hackField = 'kötü';
    const upd = await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    assert.ok(upd.ok);
    assert.ok(!('hackField' in upd.report.output), 'bilinmeyen alan elenmiş olmalı');
  });
});

test('31. Edit grounding mismatch → 422', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    assert.ok(edited.strengths.length > 0, 'test için strength gerekli');
    edited.strengths[0].score = 50; // kaynak skorla (100) uyuşmaz
    const upd = await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    assert.equal(upd.status, 422);
    assert.equal(upd.code, 'AI_REPORT_OUTPUT_GROUNDING_MISMATCH');
  });
});

test('32. Edit güvenlik: HTML → 422', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Zararlı <script>alert(1)</script> içerik';
    const upd = await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    assert.equal(upd.status, 422);
    assert.equal(upd.code, 'AI_REPORT_OUTPUT_SECURITY_VIOLATION');
  });
});

test('33. Edit audit yazılır (AI_REPORT_EDITED, snapshot içermez)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Özet 2.';
    await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    const a = await pool.query('SELECT * FROM audit_logs WHERE action = $1 AND entity_id = $2', ['AI_REPORT_EDITED', report.id]);
    assert.equal(a.rows.length, 1);
    const details = a.rows[0].details_json;
    assert.ok(!('inputSnapshot' in details) && !('output' in details) && !('executiveSummary' in details));
  });
});

test('34. Non-review edit reddi (failed/superseded/approved)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    // failed
    const failed = await svc.generateReport(assessmentId, admin, { pool, createProvider: throwingProviderFactory() });
    const eFailed = await svc.updateReportContent(assessmentId, failed.reportId, { schemaVersion: '1.0' }, admin, { pool });
    assert.equal(eFailed.status, 409);
    assert.equal(eFailed.code, svc.ERROR_CODES.EDIT_NOT_ALLOWED);
    // approved
    const report = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, report.id, admin, { pool });
    const eApproved = await svc.updateReportContent(assessmentId, report.id, report.output, admin, { pool });
    assert.equal(eApproved.status, 409);
  });
});

test('35. Edit izinsiz (viewer) → 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    const res = await svc.updateReportContent(assessmentId, report.id, report.output, viewer, { pool });
    assert.equal(res.status, 403);
  });
});

// ── approve ─────────────────────────────────────────────────────────────────

test('36. Review approve → approved + approved_by/at', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    const res = await svc.approveReport(assessmentId, report.id, admin, { pool });
    assert.ok(res.ok, JSON.stringify(res));
    assert.equal(res.report.status, 'approved');
    assert.equal(res.report.approvedBy, admin.id);
    assert.ok(res.report.approvedAt);
  });
});

test('37. Tekrar approve → 409 ALREADY_APPROVED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, report.id, admin, { pool });
    const again = await svc.approveReport(assessmentId, report.id, admin, { pool });
    assert.equal(again.status, 409);
    assert.equal(again.code, svc.ERROR_CODES.ALREADY_APPROVED);
  });
});

test('38. Failed approve reddi → 409 APPROVAL_NOT_ALLOWED', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const failed = await svc.generateReport(assessmentId, admin, { pool, createProvider: throwingProviderFactory() });
    const res = await svc.approveReport(assessmentId, failed.reportId, admin, { pool });
    assert.equal(res.status, 409);
    assert.equal(res.code, svc.ERROR_CODES.APPROVAL_NOT_ALLOWED);
  });
});

test('39. Approve izinsiz (field_expert manage yok) → 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const fe = await seedUser(pool, 'field_expert');
    const { assessmentId } = await setupScored(pool, fe);
    const report = await generateOk(pool, fe, assessmentId);
    const res = await svc.approveReport(assessmentId, report.id, fe, { pool });
    assert.equal(res.status, 403);
  });
});

test('40. Yeni approve önceki approved raporu superseded yapar (eski metadata korunur)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const r1 = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, r1.id, admin, { pool });
    const oldApproved = await fetchRow(pool, r1.id);

    const r2 = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, r2.id, admin, { pool });

    const old = await fetchRow(pool, r1.id);
    assert.equal(old.status, 'superseded');
    assert.ok(old.approved_by, 'eski approved_by korunmalı');
    assert.deepEqual(old.approved_at, oldApproved.approved_at, 'eski approved_at korunmalı');
    const now = await fetchRow(pool, r2.id);
    assert.equal(now.status, 'approved');
  });
});

test('41. Yeni review oluşunca ESKİ approved korunur (superseded olmaz)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const r1 = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, r1.id, admin, { pool });
    // Yeni generate → review; approved henüz superseded OLMAMALI.
    await generateOk(pool, admin, assessmentId);
    const stillApproved = await fetchRow(pool, r1.id);
    assert.equal(stillApproved.status, 'approved');
  });
});

test('42. Approve audit yazılır (AI_REPORT_APPROVED)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, report.id, admin, { pool });
    const a = await pool.query('SELECT * FROM audit_logs WHERE action = $1 AND entity_id = $2', ['AI_REPORT_APPROVED', report.id]);
    assert.equal(a.rows.length, 1);
  });
});

test('43. Approve effective output (edited) yeniden validate edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Onaylanacak düzenlenmiş özet.';
    await svc.updateReportContent(assessmentId, report.id, edited, admin, { pool });
    const res = await svc.approveReport(assessmentId, report.id, admin, { pool });
    assert.ok(res.ok);
    assert.equal(res.report.output.executiveSummary, 'Onaylanacak düzenlenmiş özet.');
  });
});

test('44. Onaylanan rapor sonradan düzenlenemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    await svc.approveReport(assessmentId, report.id, admin, { pool });
    const edit = await svc.updateReportContent(assessmentId, report.id, report.output, admin, { pool });
    assert.equal(edit.status, 409);
  });
});

// ── serileştirme / güvenlik ─────────────────────────────────────────────────

test('45. Response JSON serialize edilebilir + secret anahtar yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const round = JSON.parse(JSON.stringify(report));
    assert.deepEqual(round, report);
    const FORBIDDEN = ['password', 'salt', 'session', 'csrf', 'token', 'apikey', 'secret', 'database_url'];
    walk(report, (k) => {
      const kl = k.toLowerCase();
      assert.ok(!FORBIDDEN.some((f) => kl.includes(f)), `yasak anahtar: ${k}`);
    });
  });
});

test('46. Report/assessment mismatch edit → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const s1 = await setupScored(pool, actor);
    const s2 = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, s1.assessmentId);
    const res = await svc.updateReportContent(s2.assessmentId, report.id, report.output, actor, { pool });
    assert.equal(res.status, 404);
  });
});

test('47. pool verilmezse programmer error', async () => {
  await assert.rejects(() => svc.generateReport(crypto.randomUUID(), { id: 'x', role: 'admin' }, {}), /pool/i);
});

// ── ek kenar durumlar ────────────────────────────────────────────────────────

test('48. ERROR_CODES tüm domain kodlarını içerir', () => {
  for (const k of ['ASSESSMENT_ARCHIVED', 'GENERATION_FAILED', 'NOT_FOUND', 'EDIT_NOT_ALLOWED',
    'APPROVAL_NOT_ALLOWED', 'ALREADY_APPROVED', 'VERSION_CONFLICT']) {
    assert.ok(svc.ERROR_CODES[k], `${k} eksik`);
  }
});

test('49. generate initial: output === originalOutput, edited yok', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    assert.deepEqual(report.output, report.originalOutput);
    assert.equal(report.hasEditedOutput, false);
  });
});

test('50. Mock çıktı temel alanları taşır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    for (const k of ['schemaVersion', 'executiveSummary', 'strengths', 'developmentAreas', 'risks',
      'priorityActions', 'shortTermRoadmap', 'mediumTermRoadmap', 'confidenceLevel', 'disclaimer']) {
      assert.ok(k in report.output, `output.${k} eksik`);
    }
    assert.equal(report.output.schemaVersion, '1.0');
  });
});

test('51. comparison_snapshot = input snapshot comparison', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const row = await fetchRow(pool, report.id);
    assert.deepEqual(row.comparison_snapshot, row.input_snapshot.comparison);
  });
});

test('52. confidence bizim skorlar için medium', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    assert.equal(report.confidenceLevel, 'medium'); // tam kapsam ama sampleCount<5
  });
});

test('53. custom promptVersion kaydedilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId, { promptVersion: 'kpy-report-v2-test' });
    assert.equal(report.promptVersion, 'kpy-report-v2-test');
  });
});

test('54. İki ayrı assessment bağımsız versiyonlanır (her biri v1)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const s1 = await setupScored(pool, actor);
    const s2 = await setupScored(pool, actor);
    const r1 = await generateOk(pool, actor, s1.assessmentId);
    const r2 = await generateOk(pool, actor, s2.assessmentId);
    assert.equal(r1.version, 1);
    assert.equal(r2.version, 1);
  });
});

test('55. listReports geçersiz id → 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    assert.equal((await svc.listReports('bad', actor, { pool })).status, 400);
  });
});

test('56. listReports boş → total 0', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.listReports(assessmentId, actor, { pool });
    assert.equal(res.total, 0);
    assert.deepEqual(res.items, []);
  });
});

test('57. list hasEditedOutput edit sonrası true', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    let list = await svc.listReports(assessmentId, actor, { pool });
    assert.equal(list.items[0].hasEditedOutput, false);
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'x düzenlendi.';
    await svc.updateReportContent(assessmentId, report.id, edited, actor, { pool });
    list = await svc.listReports(assessmentId, actor, { pool });
    assert.equal(list.items[0].hasEditedOutput, true);
  });
});

test('58. getLatest viewer görebilir (view izni)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    await generateOk(pool, admin, assessmentId);
    const res = await svc.getLatestReport(assessmentId, viewer, { pool });
    assert.ok(res.ok);
  });
});

test('59. getReportById geçersiz reportId → 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    assert.equal((await svc.getReportById(assessmentId, 'bad', actor, { pool })).status, 400);
  });
});

test('60. getReportById var olmayan rapor → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    assert.equal((await svc.getReportById(assessmentId, crypto.randomUUID(), actor, { pool })).status, 404);
  });
});

test('61. updateReportContent output nesne değil → 422', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    assert.equal((await svc.updateReportContent(assessmentId, report.id, 'düz metin', actor, { pool })).status, 422);
    assert.equal((await svc.updateReportContent(assessmentId, report.id, [1, 2], actor, { pool })).status, 422);
  });
});

test('62. updateReportContent var olmayan rapor → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.updateReportContent(assessmentId, crypto.randomUUID(), {}, actor, { pool });
    assert.equal(res.status, 404);
  });
});

test('63. approveReport geçersiz reportId → 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    assert.equal((await svc.approveReport(assessmentId, 'bad', admin, { pool })).status, 400);
  });
});

test('64. approveReport var olmayan rapor → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    assert.equal((await svc.approveReport(assessmentId, crypto.randomUUID(), admin, { pool })).status, 404);
  });
});

test('65. Superseded edit reddi (yeni review eskisini superseded yapınca)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const r1 = await generateOk(pool, actor, assessmentId);
    await generateOk(pool, actor, assessmentId); // r1 → superseded
    const res = await svc.updateReportContent(assessmentId, r1.id, r1.output, actor, { pool });
    assert.equal(res.status, 409);
    assert.equal(res.code, svc.ERROR_CODES.EDIT_NOT_ALLOWED);
  });
});

test('66. Failed rapor getReportById ile erişilebilir (status failed, output null)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const fail = await svc.generateReport(assessmentId, actor, { pool, createProvider: throwingProviderFactory() });
    const res = await svc.getReportById(assessmentId, fail.reportId, actor, { pool });
    assert.ok(res.ok);
    assert.equal(res.report.status, 'failed');
    assert.equal(res.report.output, null);
  });
});

test('67. Edit iki kez: output_json hep orijinal kalır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId);
    const original = report.output.executiveSummary;
    const e1 = JSON.parse(JSON.stringify(report.output)); e1.executiveSummary = 'Düzenleme 1.';
    await svc.updateReportContent(assessmentId, report.id, e1, actor, { pool });
    const e2 = JSON.parse(JSON.stringify(report.output)); e2.executiveSummary = 'Düzenleme 2.';
    const upd = await svc.updateReportContent(assessmentId, report.id, e2, actor, { pool });
    assert.equal(upd.report.originalOutput.executiveSummary, original);
    assert.equal(upd.report.output.executiveSummary, 'Düzenleme 2.');
  });
});

test('68. Approve sonrası originalOutput korunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    const res = await svc.approveReport(assessmentId, report.id, admin, { pool });
    assert.deepEqual(res.report.originalOutput, report.originalOutput);
  });
});

test('69. list/latest/detail archived assessment viewer için 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    await generateOk(pool, admin, assessmentId);
    await archiveAssessment(assessmentId, admin, pool);
    assert.equal((await svc.listReports(assessmentId, viewer, { pool })).status, 404);
    assert.equal((await svc.getLatestReport(assessmentId, viewer, { pool })).status, 404);
  });
});

test('70. Approve response snapshot içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const report = await generateOk(pool, admin, assessmentId);
    const res = await svc.approveReport(assessmentId, report.id, admin, { pool });
    assert.ok(!('inputSnapshot' in res.report) && !('comparisonSnapshot' in res.report));
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// WEB-10B1 — anthropic sağlayıcısı ile servis entegrasyonu (createProvider DI)
// ══════════════════════════════════════════════════════════════════════════════

const { buildMockReport } = require('../src/services/mock-ai-provider.service');

// name:'anthropic' taşıyan, grounded (geçerli) çıktı üreten stand-in provider.
function anthropicLikeFactory() {
  return () => ({
    name: 'anthropic',
    modelName: 'claude-test-model',
    async generateStructuredReport(input) { return buildMockReport(input); },
  });
}
// name:'anthropic', geçersiz (eksik alanlı) çıktı üreten stand-in.
function anthropicInvalidFactory() {
  return () => ({
    name: 'anthropic',
    modelName: 'claude-test-model',
    async generateStructuredReport() { return { schemaVersion: '1.0', executiveSummary: '' }; },
  });
}
// name:'anthropic', güvenli domain kodlu hata fırlatan stand-in (ham secret içeren mesajla).
function anthropicThrowingFactory() {
  return () => ({
    name: 'anthropic',
    modelName: 'claude-test-model',
    async generateStructuredReport() {
      const e = new Error('RAW anthropic error apiKey=sk-ant-LEAK request_id=req_LEAK999');
      e.code = 'AI_PROVIDER_REQUEST_FAILED';
      throw e;
    },
  });
}

test('71. (anthropic) Servis anthropic ile review raporu oluşturur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId, { provider: 'anthropic', createProvider: anthropicLikeFactory() });
    assert.equal(report.status, 'review');
    assert.equal(report.provider, 'anthropic');
    assert.equal(report.modelName, 'claude-test-model');
    assert.ok(report.output && typeof report.output === 'object');
  });
});

test('72. (anthropic) Geçersiz Claude çıktısı failed rapora dönüşür', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.generateReport(assessmentId, actor, { pool, provider: 'anthropic', createProvider: anthropicInvalidFactory() });
    assert.equal(res.ok, false);
    assert.equal(res.status, 502);
    assert.equal(res.code, svc.ERROR_CODES.GENERATION_FAILED);
    const row = await fetchRow(pool, res.reportId);
    assert.equal(row.status, 'failed');
  });
});

test('73. (anthropic) Failed rapor GÜVENLİ error_message taşır (ham secret sızmaz)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const res = await svc.generateReport(assessmentId, actor, { pool, provider: 'anthropic', createProvider: anthropicThrowingFactory() });
    assert.equal(res.ok, false);
    const row = await fetchRow(pool, res.reportId);
    assert.equal(row.status, 'failed');
    assert.ok(typeof row.error_message === 'string' && row.error_message.length > 0);
    assert.ok(!row.error_message.includes('sk-ant-LEAK'), 'API key sızdı');
    assert.ok(!row.error_message.includes('req_LEAK999'), 'request id sızdı');
    assert.ok(!row.error_message.includes('RAW anthropic error'), 'ham mesaj sızdı');
    assert.ok(row.error_message.includes('AI_PROVIDER_REQUEST_FAILED'), 'güvenli kod bekleniyor');
  });
});

test('74. (anthropic) Başarısız üretim önceki review raporu bozmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const first = await generateOk(pool, actor, assessmentId, { provider: 'anthropic', createProvider: anthropicLikeFactory() });
    // İkinci üretim başarısız.
    const res = await svc.generateReport(assessmentId, actor, { pool, provider: 'anthropic', createProvider: anthropicThrowingFactory() });
    assert.equal(res.ok, false);
    const prev = await fetchRow(pool, first.id);
    assert.equal(prev.status, 'review', 'önceki review korunmalı');
  });
});

test('75. (anthropic) Başarısız üretim önceki APPROVED raporu bozmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const first = await generateOk(pool, admin, assessmentId, { provider: 'anthropic', createProvider: anthropicLikeFactory() });
    const appr = await svc.approveReport(assessmentId, first.id, admin, { pool });
    assert.ok(appr.ok, 'approve: ' + JSON.stringify(appr));
    const res = await svc.generateReport(assessmentId, admin, { pool, provider: 'anthropic', createProvider: anthropicThrowingFactory() });
    assert.equal(res.ok, false);
    const prev = await fetchRow(pool, first.id);
    assert.equal(prev.status, 'approved', 'önceki approved korunmalı');
  });
});

test('76. (anthropic) Audit provider=anthropic metadata içerir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId, { provider: 'anthropic', createProvider: anthropicLikeFactory() });
    const aud = await pool.query(
      `SELECT details_json FROM audit_logs WHERE action = 'AI_REPORT_GENERATED' AND entity_id = $1`,
      [report.id]
    );
    assert.equal(aud.rows.length, 1);
    assert.equal(aud.rows[0].details_json.provider, 'anthropic');
  });
});

// name:'anthropic', grounding DIŞI çıktı üreten stand-in: yanlış skor + bilinmeyen kod +
// yanlış güçlü/gelişim sınıflaması. Enforcement bunları kaynaktan düzeltmeli/elemeli.
function anthropicOffGroundingFactory() {
  return () => ({
    name: 'anthropic',
    modelName: 'claude-test-model',
    async generateStructuredReport(input) {
      const out = buildMockReport(input);
      const sBase = out.strengths[0] || { title: 'x', evidence: 'y' };
      out.strengths = [
        Object.assign({}, sBase, { dimensionCode: 'A', score: 999 }), // yanlış skor → 100'e düzeltilir
        Object.assign({}, sBase, { dimensionCode: 'Z', score: 100 }), // bilinmeyen kod → elenir
        Object.assign({}, sBase, { dimensionCode: 'B', score: 25 }),  // 25<40 → güçlü olamaz, elenir
      ];
      const dBase = out.developmentAreas[0] || { title: 'x', evidence: 'y' };
      out.developmentAreas = [
        Object.assign({}, dBase, { dimensionCode: 'B', score: 5 }),   // yanlış skor → 25'e düzeltilir
        Object.assign({}, dBase, { dimensionCode: 'A', score: 100 }), // A güçlü + ≥80 → elenir
        Object.assign({}, dBase, { dimensionCode: 'Q', score: 10 }),  // bilinmeyen → elenir
      ];
      if (out.priorityActions && out.priorityActions[0]) {
        out.priorityActions[0].relatedDimensionCodes = ['A', 'X'];    // X bilinmeyen → filtrelenir
      }
      return out;
    },
  });
}

test('77b. (anthropic) Grounding dışı skor/kod çıktısı kaynaktan enforce edilip başarıyla üretilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const { assessmentId } = await setupScored(pool, actor); // A=100, B=25
    const report = await generateOk(pool, actor, assessmentId, { provider: 'anthropic', createProvider: anthropicOffGroundingFactory() });
    const s = report.output.strengths;
    assert.equal(s.length, 1, 'yalnız geçerli güçlü yön kalmalı');
    assert.equal(s[0].dimensionCode, 'A');
    assert.equal(s[0].score, 100, 'skor kaynaktan enjekte edilmeli');
    const d = report.output.developmentAreas;
    assert.equal(d.length, 1, 'yalnız geçerli gelişim alanı kalmalı');
    assert.equal(d[0].dimensionCode, 'B');
    assert.equal(d[0].score, 25, 'skor kaynaktan enjekte edilmeli');
    assert.deepEqual(report.output.priorityActions[0].relatedDimensionCodes, ['A'], 'bilinmeyen ilişki kodu filtrelenmeli');
  });
});

test('77. (anthropic) Snapshot response ve public seed korunur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tplCountBefore = (await pool.query('SELECT COUNT(*)::int AS c FROM assessment_templates')).rows[0].c;
    const { assessmentId } = await setupScored(pool, actor);
    const report = await generateOk(pool, actor, assessmentId, { provider: 'anthropic', createProvider: anthropicLikeFactory() });
    // Snapshot alanları response'a sızmaz.
    assert.ok(!('inputSnapshot' in report) && !('comparisonSnapshot' in report));
    const detail = await svc.getReportById(assessmentId, report.id, actor, { pool });
    assert.ok(!('inputSnapshot' in detail.report) && !('comparisonSnapshot' in detail.report));
    // anthropic üretimi ekstra template (seed) satırı oluşturmaz (yalnız bu testin kendi şablonu).
    const tplCountAfter = (await pool.query('SELECT COUNT(*)::int AS c FROM assessment_templates')).rows[0].c;
    assert.equal(tplCountAfter, tplCountBefore + 1);
  });
});
