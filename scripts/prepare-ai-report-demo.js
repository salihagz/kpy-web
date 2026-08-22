'use strict';

/**
 * prepare-ai-report-demo.js — Sentetik AI rapor pilot demo verisi (WEB-10C3).
 *
 * AMAÇ: Yerel demo için, tamamen SENTETİK bir firma (DEMO-KPY-001) üzerinde
 * firma → ziyaret → değerlendirme → skor → özet → AI rapor sürümleri (approved,
 * superseded, düzenlenmiş review) hazırlar. Böylece demo, CANLI Claude çağrısı
 * gerektirmeden gerçek servis akışıyla gösterilebilir.
 *
 * GÜVENLİK / KISITLAR:
 *   * YALNIZ 'mock' AI sağlayıcı kullanılır — CANLI Anthropic/ağ çağrısı YOK.
 *   * API anahtarı okunmaz/loglanmaz; hardcoded parola üretilmez.
 *   * Gerçek kişi adı / e-posta / telefon / PII YOK.
 *   * YALNIZ DEMO-KPY-001 firması ve ona bağlı kayıtlar oluşturulur/güncellenir.
 *   * Başka firma / değerlendirme / kullanıcı SİLİNMEZ, değiştirilmez.
 *   * Idempotent: tekrar çalıştırıldığında duplicate üretmez (varsa yeniden kullanır).
 *   * Log YALNIZ güvenli metadata özetidir (tam AI output / snapshot / secret YAZILMAZ).
 *   * Normal `npm test` bu scripti ÇALIŞTIRMAZ (yalnız açık ops adımı).
 */

require('dotenv').config();

const crypto = require('node:crypto');
const { seedKpyDefaultTemplate } = require('../database/seeds/seed_kpy_default_template');
const { createCompany } = require('../apps/api/src/services/company.service');
const { createVisit } = require('../apps/api/src/services/visit.service');
const { createAssessment, upsertScore } = require('../apps/api/src/services/assessment.service');
const { calculateAssessmentSummary } = require('../apps/api/src/services/assessment-calculation.service');
const aiReport = require('../apps/api/src/services/assessment-ai-report.service');

const DEMO_COMPANY_CODE = 'DEMO-KPY-001';
const DEMO_COMPANY_NAME = 'KPY Pilot Üretim A.Ş. (Sentetik)';
const DEMO_VISIT_NOTE = 'Sentetik pilot demo ziyareti (DEMO-KPY-001).';

// 8 boyut (A–H) için sentetik, makul dağılımlı kriter skorları (1–5).
// Bazı boyutlar güçlü (5/4), bazıları gelişime açık (2/3) → grounded rapor üretir.
// Boyut kodu ('1'..'6') → demo ölçek skoru (1-5). ÇEŞİTLİ profil (anlamlı radar + gerçek
// güçlü/gelişim alanları + çelişki): dim4 yüksek ama açık uçlu sorun sinyalli → ÇELİŞKİ.
const DIMENSION_SCORE = { '1': 4, '2': 2, '3': 4, '4': 5, '5': 3 };

function defaultLog(msg) { process.stdout.write('[demo] ' + msg + '\n'); }

async function findAdminActor(pool) {
  const r = await pool.query(
    "SELECT id FROM users WHERE role = 'admin' AND is_active = true ORDER BY created_at ASC LIMIT 1"
  );
  if (r.rows.length === 0) return null;
  return { id: r.rows[0].id, role: 'admin' };
}

async function ensureCompany(pool, actor) {
  const existing = await pool.query('SELECT id FROM companies WHERE company_code = $1', [DEMO_COMPANY_CODE]);
  if (existing.rows.length > 0) return { id: existing.rows[0].id, created: false };
  const res = await createCompany({
    companyCode: DEMO_COMPANY_CODE,
    companyName: DEMO_COMPANY_NAME,
    sector: 'Üretim',
    subSector: 'Endüstriyel Otomasyon',
    employeeCount: 150,
    ownershipType: 'private',
    country: 'Türkiye',
    city: 'İstanbul',
  }, actor, pool);
  if (!res.ok) throw new Error('company-create-failed: ' + (res.error || res.status));
  return { id: res.company ? res.company.id : res.id, created: true };
}

async function ensureVisit(pool, companyId, actor) {
  const existing = await pool.query(
    "SELECT id FROM visits WHERE company_id = $1 AND notes = $2 LIMIT 1",
    [companyId, DEMO_VISIT_NOTE]
  );
  if (existing.rows.length > 0) return { id: existing.rows[0].id, created: false };
  const res = await createVisit({
    companyId: companyId,
    visitDate: '2026-07-10',
    visitType: 'onsite',
    visitStatus: 'completed',
    notes: DEMO_VISIT_NOTE,
  }, actor, pool);
  if (!res.ok) throw new Error('visit-create-failed: ' + (res.error || res.status));
  return { id: res.visit ? res.visit.id : res.id, created: true };
}

async function getKpyTemplate(pool) {
  const t = await pool.query("SELECT id FROM assessment_templates WHERE template_code = 'KPY_DEFAULT' ORDER BY version DESC LIMIT 1");
  if (t.rows.length === 0) throw new Error('KPY_DEFAULT şablonu yok (önce seed:kpy-template).');
  const templateId = t.rows[0].id;
  const crit = await pool.query(
    `SELECT c.id, c.criterion_code, c.score_type
       FROM assessment_criteria c
       JOIN assessment_dimensions d ON c.dimension_id = d.id
      WHERE d.template_id = $1 AND c.is_active = true AND d.is_active = true`,
    [templateId]
  );
  return { templateId, criteria: crit.rows };
}

async function ensureAssessment(pool, companyId, templateId, actor) {
  const existing = await pool.query(
    'SELECT id FROM assessments WHERE company_id = $1 AND template_id = $2 AND archived_at IS NULL ORDER BY created_at ASC LIMIT 1',
    [companyId, templateId]
  );
  if (existing.rows.length > 0) return { id: existing.rows[0].id, created: false };
  const res = await createAssessment({ companyId: companyId, templateId: templateId, assessmentStatus: 'in_progress' }, actor, pool);
  if (!res.ok) throw new Error('assessment-create-failed: ' + (res.error || res.status));
  return { id: res.id, created: true };
}

async function scoreAllCriteria(pool, assessmentId, criteria, actor) {
  let count = 0;
  for (const c of criteria) {
    let r;
    const dimCode = String(c.criterion_code || '').charAt(0);
    const dimScore = DIMENSION_SCORE[dimCode] || 3;
    if (c.score_type === 'boolean') {
      // Evet/Hayır: boyut güçlüyse (≥3) "Evet", zayıfsa "Hayır" → gerçekçi (ör. dijital var, 360° yok).
      r = await upsertScore(assessmentId, { criterionId: c.id, booleanValue: dimScore >= 3 }, actor, pool);
    } else if (c.score_type === 'text') {
      continue; // text kriter skorlanmaz (bu modelde yok; savunma amaçlı)
    } else {
      r = await upsertScore(assessmentId, { criterionId: c.id, numericScore: dimScore }, actor, pool);
    }
    if (r && r.ok) count += 1;
  }
  return count;
}

// AI rapor sürümlerini YALNIZ hiç rapor yoksa (idempotent) mock sağlayıcıyla kurar:
//   v1 approved → v2 approved (v1 superseded olur) → v3 review + uzman düzenlemesi.
async function ensureReports(pool, assessmentId, actor, log) {
  const cnt = await pool.query('SELECT COUNT(*)::int AS c FROM ai_assessment_reports WHERE assessment_id = $1', [assessmentId]);
  if (cnt.rows[0].c > 0) {
    log('reports=existing (' + cnt.rows[0].c + ' sürüm) — yeniden üretilmedi (idempotent)');
    return { built: false };
  }
  // v1 → approve
  const v1 = await aiReport.generateReport(assessmentId, actor, { pool, provider: 'mock' });
  if (!v1.ok) throw new Error('v1-generate-failed: ' + (v1.code || v1.error));
  const a1 = await aiReport.approveReport(assessmentId, v1.report.id, actor, { pool });
  if (!a1.ok) throw new Error('v1-approve-failed: ' + (a1.code || a1.error));
  // v2 → approve (v1 superseded olur)
  const v2 = await aiReport.generateReport(assessmentId, actor, { pool, provider: 'mock' });
  if (!v2.ok) throw new Error('v2-generate-failed: ' + (v2.code || v2.error));
  const a2 = await aiReport.approveReport(assessmentId, v2.report.id, actor, { pool });
  if (!a2.ok) throw new Error('v2-approve-failed: ' + (a2.code || a2.error));
  // v3 → uzman düzenlemesi (review + hasEditedOutput)
  const v3 = await aiReport.generateReport(assessmentId, actor, { pool, provider: 'mock' });
  if (!v3.ok) throw new Error('v3-generate-failed: ' + (v3.code || v3.error));
  const edited = JSON.parse(JSON.stringify(v3.report.output));
  edited.executiveSummary = '[Uzman düzenlemesi] ' + String(edited.executiveSummary || '');
  const e3 = await aiReport.updateReportContent(assessmentId, v3.report.id, edited, actor, { pool });
  if (!e3.ok) throw new Error('v3-edit-failed: ' + (e3.code || e3.error));
  log('reports=built (v1 superseded, v2 approved, v3 review+düzenlenmiş)');
  return { built: true };
}

// ── Ana akış (pool DI edilebilir; testte izole şema pool'u geçilir) ─────────────
async function prepareAiReportDemo(pool, options = {}) {
  const log = options.log || defaultLog;
  const actor = options.actor || await findAdminActor(pool);
  if (!actor) {
    log('atlandı: aktif admin kullanıcı yok. Önce bir admin oluşturun (bootstrap).');
    return { ok: false, reason: 'NO_ADMIN' };
  }

  // KPY_DEFAULT şablonu (idempotent seed).
  await seedKpyDefaultTemplate(pool);
  const tpl = await getKpyTemplate(pool);

  const company = await ensureCompany(pool, actor);
  log('company=' + DEMO_COMPANY_CODE + ' (' + (company.created ? 'oluşturuldu' : 'mevcut') + ')');

  const visit = await ensureVisit(pool, company.id, actor);
  log('visit=' + (visit.created ? 'oluşturuldu' : 'mevcut'));

  const assessment = await ensureAssessment(pool, company.id, tpl.templateId, actor);
  log('assessment=' + (assessment.created ? 'oluşturuldu' : 'mevcut'));

  const scored = await scoreAllCriteria(pool, assessment.id, tpl.criteria, actor);
  log('scored=' + scored + ' kriter');

  const summary = await calculateAssessmentSummary(assessment.id, actor, pool);
  if (!summary.ok) throw new Error('summary-failed: ' + (summary.error || summary.status));
  log('summary=hesaplandı');

  const reports = await ensureReports(pool, assessment.id, actor, log);

  return { ok: true, companyCreated: company.created, reportsBuilt: reports.built };
}

// ── CLI ───────────────────────────────────────────────────────────────────────
async function main() {
  // eslint-disable-next-line global-require
  const { Pool } = require('pg');
  if (!process.env.DATABASE_URL) {
    defaultLog('atlandı: DATABASE_URL tanımlı değil.');
    return 0;
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await prepareAiReportDemo(pool, {});
    defaultLog('sonuç=' + (res.ok ? 'hazır' : ('atlandı (' + res.reason + ')')));
    return res.ok ? 0 : 0; // atlanması hata değildir
  } finally {
    await pool.end().catch(function () {});
  }
}

if (require.main === module) {
  main()
    .then(function (code) { process.exit(code); })
    .catch(function () { defaultLog('beklenmeyen hata; çıkılıyor.'); process.exit(1); });
}

module.exports = {
  prepareAiReportDemo,
  DEMO_COMPANY_CODE,
  DEMO_COMPANY_NAME,
};
