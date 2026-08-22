'use strict';

/**
 * demo-pilot.service.js — Sentetik pilot demo verisi hazırlama SERVİSİ (§3).
 *
 * Hem CLI (scripts/prepare-ai-report-demo.js) hem admin endpoint (POST
 * /api/v1/admin/demo/prepare-kpy-pilot) AYNI servisi kullanır. child_process/shell YOK.
 *
 * KISITLAR:
 *   * YALNIZ DEMO-KPY-001 firması ve ona bağlı kayıtlar oluşturulur/güncellenir.
 *   * Başka firma/değerlendirme/kullanıcı SİLİNMEZ veya değiştirilmez.
 *   * Idempotent: tekrar çalıştırınca duplicate üretmez (çift-tık güvenli).
 *   * YALNIZ mock AI sağlayıcı; CANLI Anthropic/ağ çağrısı YOK.
 *   * Gerçek kişi/e-posta/PII YOK; hardcoded parola YOK; API key okunmaz/loglanmaz.
 *   * Response yalnız GÜVENLİ özet (tam AI output / snapshot / secret YAZILMAZ).
 *
 * İçerik (§3): ≥2 assessment, 8 boyut/40 kriter skorları, 20 açık uçlu soru, ≥16 açık uçlu
 * cevap, geçmiş dönem karşılaştırması, uzman analizleri (completed), approved+superseded+review rapor.
 */

const { prepareAiReportDemo, DEMO_COMPANY_CODE } = require('../../../../scripts/prepare-ai-report-demo');
const { seedKpyOpenEndedQuestions } = require('../../../../database/seeds/seed_kpy_open_ended_questions');
const { createAssessment, upsertScore } = require('./assessment.service');
const { calculateAssessmentSummary } = require('./assessment-calculation.service');
const oeSvc = require('./assessment-open-ended-answer.service');
const expertSvc = require('./assessment-ai-expert-analysis.service');

// İkinci (geçmiş) değerlendirme için daha düşük sentetik skorlar → karşılaştırma verir.
// Önceki dönem (mixed trend): genel iyileşme ama dim2 düşüş, dim4 sıçrama → gerçekçi.
const PREVIOUS_DIMENSION_SCORE = { '1': 3, '2': 3, '3': 3, '4': 3, '5': 2 };

// Gerçekçi açık uçlu yanıtlar (question_code → metin). Boyut başına ~3 soru (spread → tekrar az).
// '2.2' ve '4.2' "sorun" sinyalli (uzun); dim4 YÜKSEK skorlu olduğundan 4.2 → ÇELİŞKİ üretir.
const DEMO_ANSWERS = {
  '1.1': 'Kurumsal hedefler yıllık olarak Balanced Scorecard yaklaşımıyla, iştirak bütçeleri ve stratejik önceliklerle hizalı biçimde belirleniyor.',
  '1.3': 'Hedefler holding seviyesinden birim ve şeflik seviyesine kaskad ediliyor; süreç büyük ölçüde dijital sistemde yürütülüyor.',
  '1.5': 'Kurumsal KPI kartları aylık izleniyor, çeyreklik gözden geçiriliyor ve icra kuruluna düzenli raporlanıyor.',
  '2.1': 'Bireysel hedefler görev tanımına göre belirleniyor; ancak süreç halen büyük ölçüde amir inisiyatifine bağlı kalıyor.',
  '2.2': 'Bireysel hedeflerin kurumsal hedeflerle hizalanması zayıf; birçok çalışan hedefinin şirket önceliğine katkısını göremiyor. Kök neden: hedef kaskadının dijital sistemde uçtan uca tanımlı olmaması ve orta kademede sahiplenme eksikliği.',
  '2.5': 'Yönetici–çalışan görüşmeleri ağırlıkla yıl sonunda yapılıyor; ara dönem geri bildirim düzensiz ve derinliği yöneticiye göre değişiyor.',
  '3.1': 'Performans sonuçları yıl sonu prim ve baz maaş artış matrisine giriyor; yüksek performanslılar yetenek havuzuna alınıyor.',
  '3.3': 'Yüksek potansiyelli çalışanlar (HiPo) kalibrasyon sonrası belirleniyor ve yedekleme planlarında öncelikli aday oluyor.',
  '3.5': 'Dikey terfilerde son yılların performans notu zorunlu ön koşul; iştirakler arası rotasyonda performans geçmişi temel referans.',
  '4.1': 'Sürecin metodolojik sahipliği İK Başkanlığı\'nda; sahadaki asıl yürütücü hat yöneticileri. Süreç bulut tabanlı SAP SuccessFactors üzerinde işliyor.',
  '4.2': 'Dijital altyapı ve dokümantasyon güçlü görünmesine rağmen sistemin sahipliği İK ile iş birimleri arasında net paylaşılmamış; sahadaki yöneticiler süreci büyük ölçüde "İK\'nın işi" olarak görüyor. Yüksek sistemsel olgunluğa karşın benimseme ve veri kalitesi sahada zayıf kalıyor.',
  '4.3': 'Politikalar global İK vizyonu ile yerel dinamiklerin sentezinden oluşturulup üst yönetim onayıyla yürürlüğe giriyor.',
  '5.1': 'Performans yönetimi "yüksek performans kültürü" söyleminin merkezinde; ancak kültürel benimseme kademeler arasında değişkenlik gösteriyor.',
  '5.3': 'Sistem gelişim ve liyakat aracı olarak konumlandırılıyor; adalet algısı genelde olumlu, fakat orta kademede güven inşası sürüyor.',
  '5.5': 'En güçlü yön bulut tabanlı dijital altyapı ve raporlama şeffaflığı; süreç uçtan uca izlenebiliyor.',
  '6.1': 'Temel prensipler: stratejik hizalanma (Balanced Scorecard), şeffaflık, liyakat ve sürekli gelişim.',
  '6.2': 'Kritik başarı faktörleri: üst yönetim sahipliği, dijital sistem entegrasyonu ve İK–iş birimi koordinasyonu.',
  '6.3': 'Benchmark açısından hedef kaskadının dijital uçtan uca tanımı ve orta kademe benimseme metrikleri özellikle incelenmeli.',
};

async function _findAdmin(pool) {
  const r = await pool.query("SELECT id FROM users WHERE role='admin' AND is_active=true ORDER BY created_at ASC LIMIT 1");
  return r.rows.length ? { id: r.rows[0].id, role: 'admin' } : null;
}

// "Ana" değerlendirme = AI raporu TAŞIYAN değerlendirme (created_at sırasından bağımsız;
// böylece geçmiş kaydı geriye tarihlense de ana kayıt stabil kalır → idempotent).
async function _reportBearingAssessment(pool, companyCode) {
  const r = await pool.query(
    `SELECT a.id, COUNT(r.id) AS rc FROM assessments a
       JOIN companies c ON c.id = a.company_id
       LEFT JOIN ai_assessment_reports r ON r.assessment_id = a.id
      WHERE c.company_code = $1 AND a.archived_at IS NULL
      GROUP BY a.id HAVING COUNT(r.id) > 0
      ORDER BY a.created_at ASC LIMIT 1`,
    [companyCode]
  );
  return r.rows.length ? r.rows[0].id : null;
}

async function _companyTemplate(pool, companyCode) {
  const c = await pool.query('SELECT id FROM companies WHERE company_code = $1', [companyCode]);
  if (c.rows.length === 0) return null;
  const t = await pool.query("SELECT id FROM assessment_templates WHERE template_code='KPY_DEFAULT' ORDER BY version DESC LIMIT 1");
  return { companyId: c.rows[0].id, templateId: t.rows[0].id };
}

// ≥16 açık uçlu cevap (idempotent: saveAnswers upsert). Boyut '2' ve '4'ün ".2" sorularına
// "sorun" yanıtı verilir → yüksek sayısal skora rağmen nitel sorun sinyali (çelişki demosu).
async function _seedOpenEnded(pool, assessmentId, actor) {
  await seedKpyOpenEndedQuestions(pool);
  const list = await oeSvc.listQuestionsAndAnswers(assessmentId, actor, { pool });
  if (!list.ok) return { answered: 0 };
  const alreadyAnswered = list.questions.filter((q) => q.answered).length;
  if (alreadyAnswered >= 16) return { answered: alreadyAnswered };
  // Boyutlara yayılmış, gerçekçi ve soruya-özel yanıtlar (DEMO_ANSWERS anahtarları = 18 soru).
  const answers = [];
  for (const q of list.questions) {
    if (Object.prototype.hasOwnProperty.call(DEMO_ANSWERS, q.questionCode)) {
      answers.push({ questionId: q.id, answerText: DEMO_ANSWERS[q.questionCode] });
    }
  }
  const res = await oeSvc.saveAnswers(assessmentId, { answers }, actor, { pool });
  return { answered: res.ok ? res.completion.answered : 0 };
}

// Geçmiş (ikinci) değerlendirme: daha düşük skorlar → önceki dönem karşılaştırması.
async function _ensurePreviousAssessment(pool, companyId, templateId, actor) {
  const existing = await pool.query(
    'SELECT COUNT(*)::int AS c FROM assessments WHERE company_id = $1 AND archived_at IS NULL',
    [companyId]
  );
  if (existing.rows[0].c >= 2) return { created: false };

  const created = await createAssessment({ companyId, templateId, assessmentStatus: 'completed' }, actor, pool);
  if (!created.ok) return { created: false };
  const crit = await pool.query(
    `SELECT c.id, c.criterion_code, c.score_type FROM assessment_criteria c
       JOIN assessment_dimensions d ON d.id = c.dimension_id
      WHERE d.template_id = $1 AND c.is_active = true`,
    [templateId]
  );
  for (const c of crit.rows) {
    const dim = String(c.criterion_code || '').charAt(0);
    if (c.score_type === 'boolean') {
      await upsertScore(created.id, { criterionId: c.id, booleanValue: (PREVIOUS_DIMENSION_SCORE[dim] || 3) >= 3 }, actor, pool);
    } else if (c.score_type !== 'text') {
      await upsertScore(created.id, { criterionId: c.id, numericScore: PREVIOUS_DIMENSION_SCORE[dim] || 3 }, actor, pool);
    }
  }
  await calculateAssessmentSummary(created.id, actor, pool);
  // Geçmiş kaydın önce oluşması için created_at'i geriye al (yalnız demo firması).
  await pool.query("UPDATE assessments SET created_at = created_at - INTERVAL '90 days' WHERE id = $1", [created.id]);
  return { created: true, id: created.id };
}

// Uzman analizleri (mock, completed): idempotent (varsa yeniden üretmez).
async function _ensureExpertAnalyses(pool, assessmentId, actor) {
  const cnt = await pool.query('SELECT COUNT(*)::int AS c FROM ai_expert_analysis_runs WHERE assessment_id = $1', [assessmentId]);
  if (cnt.rows[0].c > 0) return { built: false, runs: cnt.rows[0].c };
  const savedProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'mock'; // demo YALNIZ mock; canlı çağrı yok
  try {
    await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'detailed_performance' }, actor, { pool });
    await expertSvc.generateExpertAnalysis(assessmentId, { analysisType: 'risk', userInstruction: 'Riskleri önceliklendir.' }, actor, { pool });
    return { built: true, runs: 2 };
  } finally {
    if (savedProvider === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = savedProvider;
  }
}

/**
 * Pilot demo verisini hazırlar. pool DI edilebilir (testte izole şema).
 * @returns { ok, reason?, summary } — summary GÜVENLİ metadata (secret/PII yok).
 */
async function preparePilotDemo(pool, options = {}) {
  const actor = options.actor || await _findAdmin(pool);
  if (!actor) return { ok: false, reason: 'NO_ADMIN' };

  // 1) Temel akış (firma+ziyaret+assessment+skor+summary+3 AI rapor) — mevcut servis.
  //    Zaten hazırsa (rapor taşıyan değerlendirme varsa) yeniden ÇALIŞTIRMA (idempotent;
  //    geçmiş kaydın geriye tarihlenmesi temel akışın hedefini kaydırmasın diye).
  let companyCreated = false;
  let mainId = await _reportBearingAssessment(pool, DEMO_COMPANY_CODE);
  if (!mainId) {
    const base = await prepareAiReportDemo(pool, { actor, log: options.log || (() => {}) });
    if (!base.ok) return { ok: false, reason: base.reason || 'BASE_FAILED' };
    companyCreated = Boolean(base.companyCreated);
    mainId = await _reportBearingAssessment(pool, DEMO_COMPANY_CODE);
  }

  const ct = await _companyTemplate(pool, DEMO_COMPANY_CODE);
  if (!ct || !mainId) return { ok: false, reason: 'DEMO_STATE_MISSING' };

  // 2) Açık uçlu cevaplar (≥16).
  const oe = await _seedOpenEnded(pool, mainId, actor);

  // 3) Geçmiş dönem değerlendirmesi (karşılaştırma).
  const prev = await _ensurePreviousAssessment(pool, ct.companyId, ct.templateId, actor);

  // 4) Uzman analizleri (mock, completed).
  const expert = await _ensureExpertAnalyses(pool, mainId, actor);

  // GÜVENLİ özet.
  const assessmentsCount = await pool.query('SELECT COUNT(*)::int AS c FROM assessments WHERE company_id = $1 AND archived_at IS NULL', [ct.companyId]);
  const reportsCount = await pool.query(
    `SELECT COUNT(*)::int AS c FROM ai_assessment_reports r
       JOIN assessments a ON a.id = r.assessment_id WHERE a.company_id = $1`,
    [ct.companyId]
  );
  return {
    ok: true,
    summary: {
      companyCode: DEMO_COMPANY_CODE,
      companyCreated,
      assessments: assessmentsCount.rows[0].c,
      openEndedAnswered: oe.answered,
      previousAssessmentCreated: Boolean(prev.created),
      expertAnalysesBuilt: Boolean(expert.built),
      expertAnalysisRuns: expert.runs,
      aiReports: reportsCount.rows[0].c,
      provider: 'mock',
      liveApiCall: false,
    },
  };
}

module.exports = { preparePilotDemo, DEMO_COMPANY_CODE };
