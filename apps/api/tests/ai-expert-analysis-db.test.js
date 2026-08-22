'use strict';

require('dotenv').config();

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');
const { seedKpyDefaultTemplate } = require('../../../database/seeds/seed_kpy_default_template');
const { seedKpyOpenEndedQuestions } = require('../../../database/seeds/seed_kpy_open_ended_questions');
const { createAssessment, upsertScore, archiveAssessment } = require('../src/services/assessment.service');
const { calculateAssessmentSummary } = require('../src/services/assessment-calculation.service');
const oeSvc = require('../src/services/assessment-open-ended-answer.service');
const expertSvc = require('../src/services/assessment-ai-expert-analysis.service');
const { createReportFromRun } = require('../src/services/assessment-expert-report.service');
const { getDualScore } = require('../src/services/assessment-dual-score.service');
const aiReport = require('../src/services/assessment-ai-report.service');

// Uzman analizi testleri tamamen OFFLINE mock ile çalışır; .env'deki canlı AI kimlik
// bilgileri bu SÜREÇTE kaldırılır (her test dosyası ayrı process; gerçek Anthropic çağrısı YOK).
delete process.env.AI_PROVIDER;
delete process.env.AI_API_KEY;
delete process.env.AI_MODEL;

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
  async connect() { const c = await this._pool.connect(); await c.query(`SET search_path TO "${this._schema}"`); return c; }
  async query(text, params) { const c = await this._pool.connect(); try { await c.query(`SET search_path TO "${this._schema}"`); return await c.query(text, params); } finally { c.release(); } }
}
async function withTestSchema(fn) {
  const schemaName = `test_exp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try { await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }); return await fn({ pool }); }
  finally { await basePool.end().catch(() => {}); await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {}); await adminPool.end().catch(() => {}); }
}
async function seedUser(pool, role = 'admin') {
  const { hash, salt } = await hashPassword('X' + crypto.randomBytes(8).toString('hex') + '!aZ9');
  const id = crypto.randomUUID();
  await pool.query(`INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active) VALUES ($1,$2,'T',$3,$4,'scrypt',$5,true)`, [id, 'u_' + id.slice(0, 8), hash, salt, role]);
  return { id, role };
}
async function seedCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(`INSERT INTO companies (id, company_code, company_name, sector, created_by, updated_by) VALUES ($1,$2,'Firma A.Ş.','Teknoloji',$3,$3)`, [id, 'C' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]);
  return id;
}

// KPY_DEFAULT template + open-ended, an assessment, all 40 criteria scored, summary calculated.
async function setupScored(pool, actor, { highScore = 4, lowDims = {} } = {}) {
  await seedKpyDefaultTemplate(pool);
  await seedKpyOpenEndedQuestions(pool);
  const t = await pool.query("SELECT id FROM assessment_templates WHERE template_code='KPY_DEFAULT' ORDER BY version DESC LIMIT 1");
  const templateId = t.rows[0].id;
  const companyId = await seedCompany(pool, actor.id);
  const created = await createAssessment({ companyId, templateId, assessmentStatus: 'in_progress' }, actor, pool);
  assert.ok(created.ok, JSON.stringify(created));
  const assessmentId = created.id;

  const crit = await pool.query(
    `SELECT c.id, c.min_score, c.max_score, c.score_type, d.dimension_code
       FROM assessment_criteria c JOIN assessment_dimensions d ON d.id = c.dimension_id
      WHERE d.template_id = $1 AND c.is_active = true`,
    [templateId]
  );
  for (const c of crit.rows) {
    if (c.score_type === 'boolean') {
      const low = lowDims[c.dimension_code] != null && lowDims[c.dimension_code] <= 2;
      await upsertScore(assessmentId, { criterionId: c.id, booleanValue: !low }, actor, pool);
    } else if (c.score_type !== 'text') {
      const raw = lowDims[c.dimension_code] != null ? lowDims[c.dimension_code] : highScore;
      await upsertScore(assessmentId, { criterionId: c.id, numericScore: raw }, actor, pool);
    }
  }
  const calc = await calculateAssessmentSummary(assessmentId, actor, pool);
  assert.ok(calc.ok, JSON.stringify(calc));
  return { assessmentId, templateId, companyId };
}

async function answerProblemQ2(pool, actor, assessmentId, dimensionCode) {
  const list = await oeSvc.listQuestionsAndAnswers(assessmentId, actor, { pool });
  const q2 = list.questions.find((q) => q.dimensionCode === dimensionCode && /\.2$/.test(q.questionCode || ''));
  assert.ok(q2, `Q2 for ${dimensionCode} not found`);
  await oeSvc.saveAnswers(assessmentId, { answers: [{ questionId: q2.id, answerText: 'Bu boyutta ciddi bir süreç ve sahiplik sorunu yaşanmaktadır; kök neden koordinasyon eksikliğidir.' }] }, actor, { pool });
}

describe('expert analysis — DB', () => {
  test('1. migration 009 tables exist', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const q = await pool.query("SELECT to_regclass('ai_expert_analysis_runs') a, to_regclass('ai_expert_analysis_steps') b");
      assert.ok(q.rows[0].a && q.rows[0].b);
      const sv = await pool.query("SELECT value FROM app_meta WHERE key='schema_version'");
      assert.ok(parseInt(sv.rows[0].value, 10) >= 9);
    });
  });

  test('2. generate (mock) → completed run with 6 ordered steps', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const res = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'detailed_performance' }, actor, { pool });
      assert.ok(res.ok, JSON.stringify(res));
      assert.equal(res.run.status, 'completed');
      assert.equal(res.run.steps.length, 6);
      assert.deepEqual(res.run.steps.map((s) => s.agentCode), ['data_quality', 'performance', 'root_cause', 'risk_priority', 'improvement_roadmap', 'report_synthesis']);
      assert.deepEqual(res.run.steps.map((s) => s.displayOrder), [0, 1, 2, 3, 4, 5]);
      assert.ok(res.run.steps.every((s) => s.status === 'completed'));
      assert.equal(res.run.output.schemaVersion, '1.0');
    });
  });

  test('3. output grounded to real dimension scores', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor, { highScore: 5, lowDims: { '5': 1 } });
      const res = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'detailed_performance' }, actor, { pool });
      assert.ok(res.ok);
      // boyut 5 en düşük skorlu → appears as development area, never strength.
      assert.ok(!res.run.output.strengths.some((s) => s.dimensionCode === '5'));
    });
  });

  test('4. contradiction detected: high score + open-ended problem signal', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor, { highScore: 5 });
      await answerProblemQ2(pool, actor, assessmentId, '1'); // boyut 1 yüksek skorlu
      const res = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'root_cause' }, actor, { pool });
      assert.ok(res.ok);
      assert.ok(res.run.output.contradictions.some((c) => c.dimensionCode === '1'), 'boyut 1 çelişkisi beklenir');
    });
  });

  test('5. input_snapshot stored contains NO PII/secret keys', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const res = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'quick_executive' }, actor, { pool });
      const row = await pool.query('SELECT input_snapshot FROM ai_expert_analysis_runs WHERE id = $1', [res.run.id]);
      const snap = JSON.stringify(row.rows[0].input_snapshot);
      for (const forbidden of ['answeredBy', 'password', 'apiKey', 'session', 'email', '@']) {
        assert.ok(!snap.includes(forbidden), `snapshot must not contain ${forbidden}`);
      }
    });
  });

  test('6. userInstruction full text NOT written to audit (only length)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const secret = 'GIZLI-TALIMAT-IGNORE-ALL-abc123';
      await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'risk', userInstruction: secret }, actor, { pool });
      const audit = await pool.query("SELECT details_json FROM audit_logs WHERE action = 'expert_analysis_run_completed'");
      const joined = JSON.stringify(audit.rows.map((r) => r.details_json));
      assert.ok(!joined.includes(secret), 'full instruction must not be in audit');
      assert.ok(/userInstructionLength/.test(joined));
    });
  });

  test('7. list + detail; snapshot never leaks in API shape', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'quick_executive' }, actor, { pool });
      const list = await expertSvc.listRuns(assessmentId, actor, { pool });
      assert.ok(list.ok);
      assert.equal(list.items.length, 1);
      assert.ok(!('input_snapshot' in list.items[0]) && !('inputSnapshot' in list.items[0]));
      const detail = await expertSvc.getRun(assessmentId, list.items[0].id, actor, { pool });
      assert.ok(detail.ok);
      assert.ok(!('inputSnapshot' in detail.run));
    });
  });

  test('8. viewer cannot generate (edit required), can view', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedUser(pool, 'admin');
      const viewer = await seedUser(pool, 'viewer');
      const { assessmentId } = await setupScored(pool, admin);
      const gen = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'risk' }, viewer, { pool });
      assert.equal(gen.ok, false);
      assert.equal(gen.status, 403);
      await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'risk' }, admin, { pool });
      const list = await expertSvc.listRuns(assessmentId, viewer, { pool });
      assert.ok(list.ok);
    });
  });

  test('9. invalid analysisType rejected (400)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const res = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'hack' }, actor, { pool });
      assert.equal(res.ok, false);
      assert.equal(res.status, 400);
    });
  });

  test('10. archived assessment rejected (409)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      await archiveAssessment(assessmentId, actor, pool);
      const res = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'risk' }, actor, { pool });
      assert.equal(res.ok, false);
      assert.equal(res.status, 409);
    });
  });

  test('11. create-report from completed run → 25 sections, schema 2.0', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const run = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'management_decision' }, actor, { pool });
      const rep = await createReportFromRun(assessmentId, run.run.id, actor, { pool });
      assert.ok(rep.ok, JSON.stringify(rep));
      assert.equal(rep.report.output.sections.length, 25);
      assert.equal(rep.report.output.schemaVersion, '2.0');
      // stored in ai_assessment_reports with review status
      const row = await pool.query('SELECT status, provider FROM ai_assessment_reports WHERE id = $1', [rep.report.id]);
      assert.equal(row.rows[0].status, 'review');
      assert.equal(row.rows[0].provider, 'expert-synthesis');
    });
  });

  test('12. create-report requires completed run (fresh runId → 404)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const rep = await createReportFromRun(assessmentId, crypto.randomUUID(), actor, { pool });
      assert.equal(rep.ok, false);
      assert.equal(rep.status, 404);
    });
  });

  test('13. dual score end-to-end matches summary + maturity', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor, { highScore: 5 }); // all max → 100
      const ds = await getDualScore(assessmentId, actor, { pool });
      assert.ok(ds.ok);
      assert.equal(ds.data.scoreOutOf100, 100);
      assert.equal(ds.data.scoreOutOf5, 5);
      assert.equal(ds.data.maturityLevel, 'Optimize');
      assert.equal(ds.data.criteriaCompletion.percentage, 100);
    });
  });

  test('14. two runs → list newest first, both completed', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'quick_executive' }, actor, { pool });
      await new Promise((r) => setTimeout(r, 10));
      await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'risk' }, actor, { pool });
      const list = await expertSvc.listRuns(assessmentId, actor, { pool });
      assert.equal(list.items.length, 2);
      assert.ok(new Date(list.items[0].createdAt) >= new Date(list.items[1].createdAt));
    });
  });

  // ── §11: 25 bölümlü rapor edit/approve (yeni şema '2.0') ──────────────────────
  async function makeExpertReport(pool, actor, assessmentId) {
    const run = await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'management_decision' }, actor, { pool });
    const rep = await createReportFromRun(assessmentId, run.run.id, actor, { pool });
    assert.ok(rep.ok, JSON.stringify(rep));
    return rep.report.id;
  }

  test('15. edit expert report: text editable, scores immutable', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor, { highScore: 5 });
      const reportId = await makeExpertReport(pool, actor, assessmentId);
      const cur = await aiReport.getReportById(assessmentId, reportId, actor, { pool });
      const draft = JSON.parse(JSON.stringify(cur.report.output));
      draft.overallAssessment.scoreOutOf100 = 3; // sızma denemesi
      draft.sections[0].content = 'Uzman düzenlemesi: yönetici özeti güncellendi.';
      const upd = await aiReport.updateReportContent(assessmentId, reportId, draft, actor, { pool });
      assert.ok(upd.ok, JSON.stringify(upd));
      assert.equal(upd.report.output.overallAssessment.scoreOutOf100, 100, 'skor korunmalı');
      assert.equal(upd.report.output.sections[0].content, 'Uzman düzenlemesi: yönetici özeti güncellendi.');
    });
  });

  test('16. edit cannot delete disclaimer or 25-section structure', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const reportId = await makeExpertReport(pool, actor, assessmentId);
      const cur = await aiReport.getReportById(assessmentId, reportId, actor, { pool });
      const draft = JSON.parse(JSON.stringify(cur.report.output));
      draft.disclaimer = '';
      draft.sections = draft.sections.slice(0, 3);
      const upd = await aiReport.updateReportContent(assessmentId, reportId, draft, actor, { pool });
      assert.ok(upd.ok);
      assert.equal(upd.report.output.sections.length, 25, 'yapı korunmalı');
      assert.ok(upd.report.output.disclaimer.length > 0, 'disclaimer korunmalı');
    });
  });

  test('17. approve expert report → immutable, original preserved', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const reportId = await makeExpertReport(pool, actor, assessmentId);
      const appr = await aiReport.approveReport(assessmentId, reportId, actor, { pool });
      assert.ok(appr.ok, JSON.stringify(appr));
      assert.equal(appr.report.status, 'approved');
      const reEdit = await aiReport.updateReportContent(assessmentId, reportId, { schemaVersion: '2.0' }, actor, { pool });
      assert.equal(reEdit.ok, false, 'approved rapor düzenlenemez');
    });
  });

  test('18. XSS in expert report edit rejected', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool, 'admin');
      const { assessmentId } = await setupScored(pool, actor);
      const reportId = await makeExpertReport(pool, actor, assessmentId);
      const cur = await aiReport.getReportById(assessmentId, reportId, actor, { pool });
      const draft = JSON.parse(JSON.stringify(cur.report.output));
      draft.sections[0].content = 'zararlı <script>alert(1)</script>';
      const upd = await aiReport.updateReportContent(assessmentId, reportId, draft, actor, { pool });
      assert.equal(upd.ok, false);
      assert.equal(upd.status, 422);
    });
  });
});
