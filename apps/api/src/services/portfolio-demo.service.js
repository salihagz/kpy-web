'use strict';

/**
 * portfolio-demo.service.js — Çok-firmalı portföy demo verisi (Faz C görselleştirme).
 *
 * AMAÇ: Yönetici portföy kokpitinin olgunluk dağılımı, onay-bekleyen ve uyarı panelleri
 * ANLAMLI görünsün diye, farklı olgunluk seviyeleri ve uyarı tipleri taşıyan birkaç
 * SENTETİK firma (DEMO-PF-00x) oluşturur. Mevcut DEMO-KPY-001'e DOKUNMAZ.
 *
 * KISITLAR (demo-pilot.service ile aynı):
 *   * YALNIZ DEMO-PF-* firmaları ve onlara bağlı kayıtlar oluşturulur/güncellenir.
 *   * Başka firma/değerlendirme/kullanıcı SİLİNMEZ veya değiştirilmez.
 *   * Idempotent: tekrar çalıştırınca duplicate üretmez (company_code ile kontrol).
 *   * YALNIZ mock AI sağlayıcı; CANLI Anthropic/ağ çağrısı YOK.
 *   * Gerçek kişi/e-posta/PII YOK; hardcoded parola YOK; API key okunmaz/loglanmaz.
 */

const { createCompany } = require('./company.service');
const { createVisit } = require('./visit.service');
const { createAssessment, upsertScore } = require('./assessment.service');
const { calculateAssessmentSummary } = require('./assessment-calculation.service');
const aiReport = require('./assessment-ai-report.service');
const { seedKpyDefaultTemplate } = require('../../../../database/seeds/seed_kpy_default_template');

// Olgunluk profili → tüm kriterlere uygulanacak ölçek (1-5) değeri.
// Skor normalizasyonu (v-1)/4*100 ≈ leading 100 / optimized 75 / managed 50 /
// developing 25 / initial 0 (boolean'lar ölçek≥3 → Evet). Bu, summary olgunluk
// eşiklerinde (initial<20, developing<40, managed<60, optimized<80, leading≥80)
// beklenen kovaya düşer.
const PROFILE_SCALE = { leading: 5, optimized: 4, managed: 3, developing: 2, initial: 1 };

// Sentetik portföy firmaları — tüm olgunluk kovalarını ve uyarı tiplerini kapsar.
//   report: 'approved' → onaylı; 'review' → onay bekliyor (pending-approval); null → rapor yok.
//   profile: 'no-summary' → değerlendirme var ama hesaplanmadı (no-summary uyarısı).
//            'no-assessment' → yalnız firma (no-assessment uyarısı).
const FIRMS = [
  { code: 'DEMO-PF-001', name: 'Anadolu Çelik Sanayi A.Ş. (Sentetik)', sector: 'Üretim', city: 'Karabük', profile: 'leading', report: 'approved' },
  { code: 'DEMO-PF-002', name: 'Ege Liman Lojistik A.Ş. (Sentetik)', sector: 'Lojistik', city: 'İzmir', profile: 'optimized', report: 'review' },
  { code: 'DEMO-PF-003', name: 'Marmara Tekstil Grup A.Ş. (Sentetik)', sector: 'Tekstil', city: 'Bursa', profile: 'managed', report: null },
  { code: 'DEMO-PF-004', name: 'Karadeniz Gıda A.Ş. (Sentetik)', sector: 'Gıda', city: 'Trabzon', profile: 'developing', report: null },
  { code: 'DEMO-PF-005', name: 'İç Anadolu Enerji A.Ş. (Sentetik)', sector: 'Enerji', city: 'Ankara', profile: 'initial', report: null },
  { code: 'DEMO-PF-006', name: 'Akdeniz Turizm Holding A.Ş. (Sentetik)', sector: 'Turizm', city: 'Antalya', profile: 'no-summary', report: null },
  { code: 'DEMO-PF-007', name: 'Trakya Kimya A.Ş. (Sentetik)', sector: 'Kimya', city: 'Tekirdağ', profile: 'no-assessment', report: null },
];

function _log(options, msg) {
  (options.log || (() => {}))(msg);
}

async function _findAdmin(pool) {
  const r = await pool.query("SELECT id FROM users WHERE role='admin' AND is_active=true ORDER BY created_at ASC LIMIT 1");
  return r.rows.length ? { id: r.rows[0].id, role: 'admin' } : null;
}

async function _kpyTemplate(pool) {
  const t = await pool.query("SELECT id FROM assessment_templates WHERE template_code='KPY_DEFAULT' ORDER BY version DESC LIMIT 1");
  if (t.rows.length === 0) return null;
  const crit = await pool.query(
    `SELECT c.id, c.criterion_code, c.score_type FROM assessment_criteria c
       JOIN assessment_dimensions d ON d.id = c.dimension_id
      WHERE d.template_id = $1 AND c.is_active = true AND d.is_active = true`,
    [t.rows[0].id]
  );
  return { templateId: t.rows[0].id, criteria: crit.rows };
}

async function _ensureCompany(pool, firm, actor) {
  const existing = await pool.query('SELECT id FROM companies WHERE company_code = $1', [firm.code]);
  if (existing.rows.length > 0) return { id: existing.rows[0].id, created: false };
  const res = await createCompany({
    companyCode: firm.code,
    companyName: firm.name,
    sector: firm.sector,
    employeeCount: 120,
    ownershipType: 'private',
    country: 'Türkiye',
    city: firm.city,
  }, actor, pool);
  if (!res.ok) throw new Error('company-create-failed: ' + (res.error || res.status));
  return { id: res.company ? res.company.id : res.id, created: true };
}

async function _scoreAll(pool, assessmentId, criteria, scale, actor) {
  for (const c of criteria) {
    if (c.score_type === 'boolean') {
      await upsertScore(assessmentId, { criterionId: c.id, booleanValue: scale >= 3 }, actor, pool);
    } else if (c.score_type !== 'text') {
      await upsertScore(assessmentId, { criterionId: c.id, numericScore: scale }, actor, pool);
    }
  }
}

// Firma için değerlendirme + skor + summary + (opsiyonel) mock rapor kurar (idempotent).
async function _ensureFirmData(pool, firm, tpl, actor) {
  const company = await _ensureCompany(pool, firm, actor);

  if (firm.profile === 'no-assessment') {
    return { code: firm.code, created: company.created, profile: firm.profile };
  }

  // Değerlendirme (idempotent).
  const existingA = await pool.query(
    'SELECT id FROM assessments WHERE company_id = $1 AND archived_at IS NULL ORDER BY created_at ASC LIMIT 1',
    [company.id]
  );
  let assessmentId;
  if (existingA.rows.length > 0) {
    assessmentId = existingA.rows[0].id;
  } else {
    await createVisit({ companyId: company.id, visitDate: '2026-07-15', visitType: 'onsite', visitStatus: 'completed', notes: 'Sentetik portföy demo ziyareti (' + firm.code + ').' }, actor, pool);
    const status = firm.profile === 'no-summary' ? 'in_progress' : 'completed';
    const a = await createAssessment({ companyId: company.id, templateId: tpl.templateId, assessmentStatus: status }, actor, pool);
    if (!a.ok) throw new Error('assessment-create-failed: ' + (a.error || a.status));
    assessmentId = a.id;
  }

  if (firm.profile === 'no-summary') {
    return { code: firm.code, created: company.created, profile: firm.profile, assessmentId };
  }

  // Skorla + summary (yalnız henüz özet yoksa).
  const hasSummary = await pool.query(
    'SELECT COUNT(*)::int AS c FROM assessment_summary WHERE assessment_id = $1 AND dimension_id IS NULL',
    [assessmentId]
  );
  if (hasSummary.rows[0].c === 0) {
    await _scoreAll(pool, assessmentId, tpl.criteria, PROFILE_SCALE[firm.profile], actor);
    const sum = await calculateAssessmentSummary(assessmentId, actor, pool);
    if (!sum.ok) throw new Error('summary-failed: ' + (sum.error || sum.status));
  }

  // Rapor (mock, idempotent).
  if (firm.report) {
    const rc = await pool.query('SELECT COUNT(*)::int AS c FROM ai_assessment_reports WHERE assessment_id = $1', [assessmentId]);
    if (rc.rows[0].c === 0) {
      const gen = await aiReport.generateReport(assessmentId, actor, { pool, provider: 'mock' });
      if (!gen.ok) throw new Error('report-gen-failed: ' + (gen.code || gen.error));
      if (firm.report === 'approved') {
        const ap = await aiReport.approveReport(assessmentId, gen.report.id, actor, { pool });
        if (!ap.ok) throw new Error('report-approve-failed: ' + (ap.code || ap.error));
      }
      // 'review' → mock rapor zaten review durumunda kalır (onay bekliyor).
    }
  }

  return { code: firm.code, created: company.created, profile: firm.profile, assessmentId, report: firm.report };
}

/**
 * Çok-firmalı portföy demosunu hazırlar. pool DI edilebilir (testte izole şema).
 * @returns { ok, reason?, summary }
 */
async function preparePortfolioDemo(pool, options = {}) {
  const actor = options.actor || await _findAdmin(pool);
  if (!actor) return { ok: false, reason: 'NO_ADMIN' };

  await seedKpyDefaultTemplate(pool);
  const tpl = await _kpyTemplate(pool);
  if (!tpl) return { ok: false, reason: 'NO_TEMPLATE' };

  const results = [];
  for (const firm of FIRMS) {
    const r = await _ensureFirmData(pool, firm, tpl, actor);
    results.push(r);
    _log(options, firm.code + ' → ' + firm.profile + (r.created ? ' (oluşturuldu)' : ' (mevcut)'));
  }

  const createdCount = results.filter((r) => r.created).length;
  return {
    ok: true,
    summary: {
      firms: FIRMS.length,
      firmsCreated: createdCount,
      profiles: FIRMS.map((f) => f.profile),
      provider: 'mock',
      liveApiCall: false,
    },
  };
}

module.exports = { preparePortfolioDemo, FIRMS, PROFILE_SCALE };
