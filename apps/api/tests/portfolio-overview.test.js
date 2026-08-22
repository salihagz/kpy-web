'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { getPortfolioOverview, _rowAlerts } = require('../src/services/portfolio-overview.service');

const HAS_DB = !!process.env.DATABASE_URL;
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
  const schemaName = `test_pf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

// ── seed yardımcıları ────────────────────────────────────────────────────────
async function seedUser(pool) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', 'admin', true)`,
    [id, 'u_' + id.slice(0, 8), hash, salt]
  );
  return { id, role: 'admin' };
}

async function seedTemplate(pool) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, description, is_active)
     VALUES ($1, $2, 'KPY', 1, 'x', true)`,
    [id, 'CT' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  return id;
}

async function seedCompany(pool, actorId, opts = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies
       (id, company_code, company_name, sector, ownership_type, country, city, created_by, updated_by, archived_at)
     VALUES ($1, $2, $3, $4, 'private', 'Türkiye', 'İstanbul', $5, $5, $6)`,
    [id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase(), opts.name || 'Firma', opts.sector || 'Genel', actorId, opts.archivedAt || null]
  );
  return id;
}

async function seedAssessment(pool, companyId, templateId, opts = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessments
       (id, company_id, template_id, assessment_status, completed_at, archived_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, companyId, templateId, opts.status || 'in_progress', opts.completedAt || null,
     opts.archivedAt || null, opts.createdAt || new Date().toISOString()]
  );
  return id;
}

async function seedSummaryOverall(pool, assessmentId, score, maturity) {
  await pool.query(
    `INSERT INTO assessment_summary (id, assessment_id, dimension_id, overall_score, maturity_level)
     VALUES ($1, $2, NULL, $3, $4)`,
    [crypto.randomUUID(), assessmentId, score, maturity]
  );
}

async function seedReport(pool, assessmentId, version, status, approverId) {
  // 'approved' durumu approved_by + approved_at ister (chk_ai_reports_approved_required).
  const approvedBy = status === 'approved' ? (approverId || null) : null;
  await pool.query(
    `INSERT INTO ai_assessment_reports
       (id, assessment_id, version, status, prompt_version, input_snapshot,
        approved_by, approved_at, generated_at)
     VALUES ($1, $2, $3, $4, 'kpy-report-v1', '{}'::jsonb,
        $5, ${status === 'approved' ? 'CURRENT_TIMESTAMP' : 'NULL'}, CURRENT_TIMESTAMP)`,
    [crypto.randomUUID(), assessmentId, version, status, approvedBy]
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Saf yardımcı: _rowAlerts
// ══════════════════════════════════════════════════════════════════════════════

test('1. _rowAlerts: değerlendirme yoksa no-assessment', () => {
  const a = _rowAlerts({ assessmentId: null });
  assert.deepEqual(a, [{ type: 'no-assessment', severity: 'medium' }]);
});

test('2. _rowAlerts: özet yoksa no-summary', () => {
  const a = _rowAlerts({ assessmentId: 'a-1', overallScore: null });
  assert.ok(a.some((x) => x.type === 'no-summary' && x.severity === 'medium'));
});

test('3. _rowAlerts: düşük skor → low-score (high)', () => {
  const a = _rowAlerts({ assessmentId: 'a-1', overallScore: 30 });
  assert.ok(a.some((x) => x.type === 'low-score' && x.severity === 'high'));
});

test('4. _rowAlerts: yeterli skor → düşük skor uyarısı yok', () => {
  const a = _rowAlerts({ assessmentId: 'a-1', overallScore: 75 });
  assert.ok(!a.some((x) => x.type === 'low-score'));
});

test('5. _rowAlerts: rapor review → pending-approval (info)', () => {
  const a = _rowAlerts({ assessmentId: 'a-1', overallScore: 75, reportStatus: 'review' });
  assert.ok(a.some((x) => x.type === 'pending-approval' && x.severity === 'info'));
});

// ══════════════════════════════════════════════════════════════════════════════
// Entegrasyon: getPortfolioOverview
// ══════════════════════════════════════════════════════════════════════════════

test('6. Boş portföy → sıfır sayımlar, boş diziler', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await getPortfolioOverview({ id: 'x', role: 'admin' }, { pool });
    assert.equal(res.ok, true);
    assert.equal(res.totals.companies, 0);
    assert.equal(res.totals.avgScore, null);
    assert.equal(res.totals.pendingReports, 0);
    assert.deepEqual(res.portfolio, []);
    assert.deepEqual(res.pendingApprovals, []);
    assert.deepEqual(res.alerts, []);
  });
});

test('7. Firma + hesaplanmış özet → portföy satırı + KPI', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    const c = await seedCompany(pool, actor.id, { name: 'Alfa', sector: 'Üretim' });
    const a = await seedAssessment(pool, c, tpl, { status: 'completed' });
    await seedSummaryOverall(pool, a, 80, 'leading');

    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.totals.companies, 1);
    assert.equal(res.totals.completedAssessments, 1);
    assert.equal(res.totals.calculatedSummaries, 1);
    assert.equal(res.totals.avgScore, 80);
    assert.equal(res.maturityDistribution.leading, 1);
    assert.equal(res.portfolio.length, 1);
    const row = res.portfolio[0];
    assert.equal(row.companyName, 'Alfa');
    assert.equal(row.sector, 'Üretim');
    assert.equal(row.overallScore, 80);
    assert.equal(row.maturityLevel, 'leading');
    assert.deepEqual(row.alerts, []); // skor yeterli, rapor yok
  });
});

test('8. Değerlendirmesi olmayan firma → no-assessment uyarısı', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    await seedCompany(pool, actor.id, { name: 'Beta' });
    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.portfolio.length, 1);
    assert.equal(res.portfolio[0].assessmentId, null);
    assert.ok(res.alerts.some((x) => x.type === 'no-assessment' && x.companyName === 'Beta'));
  });
});

test('9. Düşük skorlu firma → low-score uyarısı (high, en başta)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    const c1 = await seedCompany(pool, actor.id, { name: 'DüşükCo' });
    const a1 = await seedAssessment(pool, c1, tpl, { status: 'completed' });
    await seedSummaryOverall(pool, a1, 25, 'initial');
    const c2 = await seedCompany(pool, actor.id, { name: 'YoktaCo' }); // no-assessment (medium)

    const res = await getPortfolioOverview(actor, { pool });
    assert.ok(res.alerts.length >= 2);
    assert.equal(res.alerts[0].severity, 'high'); // high önce sıralanır
    assert.equal(res.alerts[0].type, 'low-score');
  });
});

test('10. Review rapor → pendingApprovals + pendingReports sayacı', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    const c = await seedCompany(pool, actor.id, { name: 'Gama' });
    const a = await seedAssessment(pool, c, tpl, { status: 'completed' });
    await seedSummaryOverall(pool, a, 70, 'optimized');
    await seedReport(pool, a, 1, 'review');

    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.totals.pendingReports, 1);
    assert.equal(res.pendingApprovals.length, 1);
    assert.equal(res.pendingApprovals[0].companyName, 'Gama');
    assert.equal(res.pendingApprovals[0].version, 1);
    assert.equal(res.portfolio[0].reportStatus, 'review');
  });
});

test('11. En son rapor sürümü seçilir (v2 approved > v1)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    const c = await seedCompany(pool, actor.id, { name: 'Delta' });
    const a = await seedAssessment(pool, c, tpl, { status: 'approved' });
    await seedSummaryOverall(pool, a, 70, 'optimized');
    await seedReport(pool, a, 1, 'superseded');
    await seedReport(pool, a, 2, 'approved', actor.id);

    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.portfolio[0].reportStatus, 'approved');
    assert.equal(res.portfolio[0].reportVersion, 2);
    assert.equal(res.totals.pendingReports, 0);
  });
});

test('12. Firma başına EN SON değerlendirme alınır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    const c = await seedCompany(pool, actor.id, { name: 'Epsilon' });
    const older = await seedAssessment(pool, c, tpl, { status: 'completed', createdAt: '2026-01-01T00:00:00Z' });
    await seedSummaryOverall(pool, older, 40, 'developing');
    const newer = await seedAssessment(pool, c, tpl, { status: 'in_progress', createdAt: '2026-06-01T00:00:00Z' });
    await seedSummaryOverall(pool, newer, 90, 'leading');

    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.portfolio.length, 1);
    assert.equal(res.portfolio[0].assessmentId, newer);
    assert.equal(res.portfolio[0].overallScore, 90);
  });
});

test('13. Arşivlenmiş firma/değerlendirme hariç tutulur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    // Arşivli firma → hiç görünmez
    await seedCompany(pool, actor.id, { name: 'ArşivCo', archivedAt: new Date().toISOString() });
    // Aktif firma + arşivli değerlendirme → firma görünür ama değerlendirmesiz
    const c = await seedCompany(pool, actor.id, { name: 'AktifCo' });
    await seedAssessment(pool, c, tpl, { status: 'completed', archivedAt: new Date().toISOString() });

    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.portfolio.length, 1);
    assert.equal(res.portfolio[0].companyName, 'AktifCo');
    assert.equal(res.portfolio[0].assessmentId, null);
  });
});

test('14. avgScore yalnız hesaplanmış özetlerin ortalaması', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedUser(pool);
    const tpl = await seedTemplate(pool);
    const c1 = await seedCompany(pool, actor.id, { name: 'Alfa' });
    const a1 = await seedAssessment(pool, c1, tpl, { status: 'completed' });
    await seedSummaryOverall(pool, a1, 60, 'optimized');
    const c2 = await seedCompany(pool, actor.id, { name: 'Beta' });
    const a2 = await seedAssessment(pool, c2, tpl, { status: 'completed' });
    await seedSummaryOverall(pool, a2, 80, 'leading');
    const c3 = await seedCompany(pool, actor.id, { name: 'Ceta' }); // özetsiz → ortalamaya girmez
    await seedAssessment(pool, c3, tpl, { status: 'in_progress' });

    const res = await getPortfolioOverview(actor, { pool });
    assert.equal(res.totals.calculatedSummaries, 2);
    assert.equal(res.totals.avgScore, 70); // (60+80)/2
  });
});

test('15. Pool yoksa güvenli hata', async () => {
  const res = await getPortfolioOverview({ id: 'x', role: 'admin' }, {});
  assert.equal(res.ok, false);
  assert.equal(res.code, 'PORTFOLIO_NO_POOL');
});
