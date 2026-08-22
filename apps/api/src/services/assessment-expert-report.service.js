'use strict';

/**
 * assessment-expert-report.service.js — Uzman analizinden 25 bölümlü nihai kurumsal
 * performans raporu üretimi ve yaşam döngüsü (§10,§11).
 *
 * Yeni rapor ŞEMA SÜRÜMÜ '2.0'dır ve mevcut ai_assessment_reports tablosunda saklanır;
 * ESKİ '1.0' raporlar bozulmadan görüntülenmeye devam eder (list/detail output_json'u
 * olduğu gibi döner; frontend schemaVersion'a göre şekillenir).
 *
 * 25 bölüm (§10): buildExpertReport(expertOutput) → { schemaVersion:'2.0', sections:[...25], meta }.
 * Bölümler expert analizinin (structured output) alanlarından TÜRETİLİR; yeni içerik uydurulmaz.
 */

const crypto = require('node:crypto');
const { hasPermission } = require('../auth/permissions');
const { writeAuditLog } = require('./audit.service');
const { getRun } = require('./assessment-ai-expert-analysis.service');
const { EXPERT_ERROR_CODES, EXPERT_AUDIT_ACTIONS } = require('../models/ai-expert-analysis.constants');

const EXPERT_REPORT_SCHEMA_VERSION = '2.0';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// §10'daki 25 bölüm başlığı (sıra korunur).
const SECTION_TITLES = Object.freeze([
  'Yönetici Özeti', 'Metodoloji', 'Kurumsal Performans Derecesi', 'Genel Skor ve Olgunluk',
  'Boyut Performansları', 'Açık Uçlu Bulgular', 'Güçlü Alanlar', 'Gelişim Alanları',
  'Sayısal ve Nitel Çelişkiler', 'Kök Nedenler', 'Riskler', 'Hızlı Kazanımlar',
  'Öncelikli Aksiyonlar', '30 Gün', '90 Gün', '6 Ay', '12 Ay', 'KPI Önerileri',
  'Destek İhtiyaçları', 'Yönetim Soruları', 'Veri Kalitesi Uyarıları', 'Sınırlılıklar',
  'İnsan Uzman Notu', 'Öncelik Özeti', 'AI ve İnsan Onayı Açıklaması',
]);

function _fail(status, code, error) { return { ok: false, status, code, error }; }
function _isUuid(v) { return typeof v === 'string' && UUID_RE.test(v); }
function _iso(d) { if (!d) return null; const p = new Date(d); return Number.isNaN(p.getTime()) ? null : p.toISOString(); }
function _arr(v) { return Array.isArray(v) ? v : []; }
function _str(v) { return typeof v === 'string' ? v : ''; }

/** Uzman analizi çıktısından 25 bölümlü rapor gövdesini üretir (saf/DB'siz; test edilebilir). */
function buildExpertReport(expertOutput) {
  const o = expertOutput && typeof expertOutput === 'object' ? expertOutput : {};
  const oa = o.overallAssessment && typeof o.overallAssessment === 'object' ? o.overallAssessment : {};
  const rm = o.roadmap && typeof o.roadmap === 'object' ? o.roadmap : {};

  const maturityText = oa.maturityLevel || 'belirlenmedi';
  const s100 = oa.scoreOutOf100 == null ? 'hesaplanamadı' : oa.scoreOutOf100;
  const s5 = oa.scoreOutOf5 == null ? 'hesaplanamadı' : oa.scoreOutOf5;

  const S = (title, kind, content) => ({ title, kind, content });

  const sections = [
    S('Yönetici Özeti', 'text', _str(o.executiveSummary)),
    S('Metodoloji', 'text',
      'Bu rapor; 8 boyut ve 40 kriterden oluşan sayısal değerlendirme, açık uçlu yanıtlar ve önceki dönem kıyaslaması birlikte kullanılarak çok-ajanlı YZ uzman analizinden türetilmiştir. Sektör/dış benchmark üretilmez.'),
    S('Kurumsal Performans Derecesi', 'keyValue', [
      { label: 'Olgunluk Seviyesi', value: maturityText },
      { label: 'Güven Düzeyi', value: oa.confidenceLevel || 'belirlenmedi' },
      { label: 'Veri Tamlığı', value: `%${oa.dataCompleteness == null ? 0 : oa.dataCompleteness}` },
    ]),
    S('Genel Skor ve Olgunluk', 'keyValue', [
      { label: 'Genel Skor (100)', value: String(s100) },
      { label: 'Genel Skor (5)', value: String(s5) },
      { label: 'Olgunluk', value: maturityText },
    ]),
    S('Boyut Performansları', 'scoredList', _arr(o.strengths).concat(_arr(o.developmentAreas))
      .map((d) => ({ title: _str(d.title), dimensionCode: d.dimensionCode, score: d.score }))),
    S('Açık Uçlu Bulgular', 'list', _arr(o.keyFindings).map((t) => ({ text: _str(t) }))),
    S('Güçlü Alanlar', 'detailList', _arr(o.strengths).map((d) => ({ title: _str(d.title), detail: _str(d.detail), dimensionCode: d.dimensionCode, score: d.score }))),
    S('Gelişim Alanları', 'detailList', _arr(o.developmentAreas).map((d) => ({ title: _str(d.title), detail: _str(d.detail), dimensionCode: d.dimensionCode, score: d.score }))),
    S('Sayısal ve Nitel Çelişkiler', 'detailList', _arr(o.contradictions).map((c) => ({ title: _str(c.title), detail: _str(c.detail), dimensionCode: c.dimensionCode }))),
    S('Kök Nedenler', 'detailList', _arr(o.rootCauses).map((r) => ({ title: _str(r.title), detail: _str(r.detail), dimensionCode: r.dimensionCode }))),
    S('Riskler', 'riskList', _arr(o.risks).map((r) => ({ title: _str(r.title), severity: r.severity, detail: _str(r.detail) }))),
    S('Hızlı Kazanımlar', 'detailList', _arr(o.quickWins).map((q) => ({ title: _str(q.title), detail: _str(q.detail), dimensionCode: q.dimensionCode }))),
    S('Öncelikli Aksiyonlar', 'actionList', _arr(o.priorityActions).map((a) => ({
      title: _str(a.title), priority: a.priority, responsibleRole: _str(a.responsibleRole),
      timeframe: a.timeframe, kpi: _str(a.kpi), dependency: _str(a.dependency), expectedBenefit: _str(a.expectedBenefit), rationale: _str(a.rationale),
    }))),
    S('30 Gün', 'roadmapList', _arr(rm.thirtyDays).map((i) => ({ order: i.order, action: _str(i.action) }))),
    S('90 Gün', 'roadmapList', _arr(rm.ninetyDays).map((i) => ({ order: i.order, action: _str(i.action) }))),
    S('6 Ay', 'roadmapList', _arr(rm.sixMonths).map((i) => ({ order: i.order, action: _str(i.action) }))),
    S('12 Ay', 'roadmapList', _arr(rm.twelveMonths).map((i) => ({ order: i.order, action: _str(i.action) }))),
    S('KPI Önerileri', 'kpiList', _arr(o.recommendedKpis).map((k) => ({ name: _str(k.name), dimensionCode: k.dimensionCode, target: _str(k.target) }))),
    S('Destek İhtiyaçları', 'detailList', _arr(o.supportNeeds).map((s) => ({ title: _str(s.title), detail: _str(s.detail) }))),
    S('Yönetim Soruları', 'list', _arr(o.questionsForManagement).map((t) => ({ text: _str(t) }))),
    S('Veri Kalitesi Uyarıları', 'warningList', _arr(o.dataQualityWarnings).map((w) => ({ code: _str(w.code), message: _str(w.message) }))),
    S('Sınırlılıklar', 'list', _arr(o.limitations).map((t) => ({ text: _str(t) }))),
    S('İnsan Uzman Notu', 'text', _str(o.humanReviewNotes)),
    S('Öncelik Özeti', 'list', _arr(o.priorityActions).slice(0, 5).map((a) => ({ text: `${a.priority}. ${_str(a.title)} (${a.timeframe})` }))),
    S('AI ve İnsan Onayı Açıklaması', 'text',
      `${_str(o.disclaimer)} Bu rapor yapay zekâ uzman analizinden türetilmiştir; yayımlanmadan önce yetkili insan uzman tarafından gözden geçirilip onaylanmalıdır.`),
  ];

  return {
    schemaVersion: EXPERT_REPORT_SCHEMA_VERSION,
    reportType: 'expert_corporate_performance',
    analysisType: _str(o.analysisType),
    overallAssessment: {
      scoreOutOf100: oa.scoreOutOf100 ?? null,
      scoreOutOf5: oa.scoreOutOf5 ?? null,
      maturityLevel: oa.maturityLevel ?? null,
      confidenceLevel: oa.confidenceLevel || null,
      dataCompleteness: oa.dataCompleteness ?? null,
    },
    sections,
    disclaimer: _str(o.disclaimer),
  };
}

// ── public: createReportFromRun ────────────────────────────────────────────────
async function createReportFromRun(assessmentId, runId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('createReportFromRun: pool gereklidir.');
  if (!actor || !hasPermission(actor.role, 'assessments.edit')) {
    return _fail(403, EXPERT_ERROR_CODES.FORBIDDEN, 'Bu işlem için yetkiniz yok.');
  }
  if (!_isUuid(assessmentId) || !_isUuid(runId)) return _fail(400, EXPERT_ERROR_CODES.INVALID_ID, 'Geçersiz kimlik.');

  const runRes = await getRun(assessmentId, runId, actor, { pool });
  if (!runRes.ok) return runRes;
  const run = runRes.run;
  if (run.status !== 'completed' || !run.output) {
    return _fail(409, EXPERT_ERROR_CODES.NOT_COMPLETED, 'Yalnızca tamamlanmış analizden rapor oluşturulabilir.');
  }

  const reportBody = buildExpertReport(run.output);
  const reportId = crypto.randomUUID();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const aRes = await client.query('SELECT id, archived_at FROM assessments WHERE id = $1 FOR UPDATE', [assessmentId]);
    if (aRes.rows.length === 0) { await client.query('ROLLBACK'); return _fail(404, EXPERT_ERROR_CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.'); }
    if (aRes.rows[0].archived_at) { await client.query('ROLLBACK'); return _fail(409, EXPERT_ERROR_CODES.ASSESSMENT_ARCHIVED, 'Arşivlenmiş değerlendirme için rapor oluşturulamaz.'); }

    const vRes = await client.query('SELECT COALESCE(MAX(version),0)+1 AS next FROM ai_assessment_reports WHERE assessment_id = $1', [assessmentId]);
    const version = vRes.rows[0].next;

    await client.query(
      `INSERT INTO ai_assessment_reports
         (id, assessment_id, version, status, provider, model_name, prompt_version,
          input_snapshot, output_json, confidence_level, generated_by, generated_at)
       VALUES ($1,$2,$3,'review',$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,CURRENT_TIMESTAMP)`,
      [reportId, assessmentId, version, 'expert-synthesis', run.modelName || null, 'kpy-expert-report-v1',
       JSON.stringify({ sourceRunId: runId, analysisType: run.analysisType }),
       JSON.stringify(reportBody),
       reportBody.overallAssessment.confidenceLevel || null,
       actor.id]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id, action: EXPERT_AUDIT_ACTIONS.REPORT_CREATED,
      entityType: 'ai_assessment_report', entityId: reportId,
      details: { assessmentId, sourceRunId: runId, version, schemaVersion: EXPERT_REPORT_SCHEMA_VERSION, sectionCount: reportBody.sections.length },
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    throw err;
  }
  client.release();

  return { ok: true, status: 201, report: { id: reportId, assessmentId, status: 'review', schemaVersion: EXPERT_REPORT_SCHEMA_VERSION, sourceRunId: runId, output: reportBody, generatedAt: _iso(new Date()) } };
}

module.exports = {
  buildExpertReport,
  createReportFromRun,
  EXPERT_REPORT_SCHEMA_VERSION,
  SECTION_TITLES,
};
