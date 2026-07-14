'use strict';

/**
 * evaluate-ai-report-quality.js — Yapılandırılmış AI rapor çıktısı için OFFLINE
 * kalite değerlendirme motoru (WEB-10B2A).
 *
 * Public metot:
 *   evaluateAiReportQuality(report, context) → {
 *     score, maxScore, threshold, passed, sections, issues, warnings
 *   }
 *
 * İlkeler:
 *   * Ağ çağrısı YAPMAZ; dış model çağırmaz; DB'ye yazmaz.
 *   * Girdi (report/context) MUTATE EDİLMEZ.
 *   * Puanı yapay biçimde şişirmez; her bölüm kanıta dayalı kesinti uygular.
 *   * Şema tamamen geçersizse ilgili bölüm 0 ve passed=false.
 *   * Grounding hatası varsa passed=false.
 *
 * Puanlama (toplam 100, eşik 80):
 *   1. Şema ve teknik geçerlilik      : 20
 *   2. Skor ve dimension grounding    : 20
 *   3. Yönetici özetinin açıklığı     : 15
 *   4. Kanıtlı güçlü/gelişim alanları : 15
 *   5. Aksiyonların uygulanabilirliği : 15
 *   6. Veri sınırlarının açıklanması  : 10
 *   7. İnsan onayı ve sorumluluk dili : 5
 *
 * context: {
 *   dimensionCodes: string[],
 *   dimensionScores: { [code]: number },
 *   sampleCount: number,
 *   dataQualityWarnings: (string | { code })[],
 *   inputSnapshot?: {}
 * }
 */

const {
  validateReportOutput,
  CODE_INVALID,
  CODE_SECURITY,
  CODE_LIMIT,
  CODE_GROUNDING,
} = require('../../apps/api/src/services/ai-report-validation.service');
const {
  AI_REPORT_OUTPUT_SCHEMA_VERSION,
  AI_REPORT_CONFIDENCE_LEVELS,
  AI_REPORT_LIMITS,
} = require('../../apps/api/src/models/ai-report-output.constants');

const MAX_SCORE = 100;
const THRESHOLD = 80;

const SECTION_MAX = Object.freeze({
  schema: 20,
  grounding: 20,
  executiveSummary: 15,
  evidence: 15,
  actions: 15,
  dataLimits: 10,
  humanOversight: 5,
});

const GROUNDING_EPSILON = 0.1;
const STRENGTH_MIN_SCORE = 40;
const DEVELOPMENT_MAX_SCORE = 80;
const SUMMARY_MIN_LENGTH = 40;

// ── Metin desenleri ──────────────────────────────────────────────────────────
// NOT: Türkçe büyük "İ" harfi ASCII .toLowerCase() ile "i"ye inmez; bu yüzden
// tespit ifadeleri KÜÇÜK harf ve İ içermeyecek şekilde seçildi.

const GUARANTEE_PATTERNS = [
  'kesinlikle', 'garanti', 'mutlaka başarı', 'yüzde yüz', '%100', '100%', 'hiçbir risk',
];
const SECTOR_AVERAGE_PATTERNS = [
  'sektör ortalama', 'sektörün ortalama', 'sektörün yüzde', 'tüm sektör',
  'piyasadaki firmaların çoğu', 'piyasa ortalama',
];
const PERCENTILE_PATTERNS = [
  'percentile', 'persentil', 'yüzdelik dilim', 'yüzdelik sıra',
];
// Kıyaslamanın sınırlı olduğunu açıklayan (temkinli) ifadeler.
const LIMITED_DISCLOSURE_PATTERNS = [
  'sınırlı', 'temkinli', 'az sayıda', 'yeterli', 'dikkatli', 'kısıtlı',
];
// Tek başına belirsiz aksiyon başlıkları.
const VAGUE_ACTION_PHRASES = new Set([
  'süreçleri geliştirin', 'süreçleri geliştir', 'süreci geliştirin',
  'dijitalleşmeyi artırın', 'dijitalleşmeyi artır',
  'performansı iyileştirin', 'performansı iyileştir', 'performansi iyilestir',
  'iyileştirme yapın', 'geliştirme yapın', 'iyileştirin', 'geliştirin',
]);
// Markdown biçimlendirme işaretleri (HTML güvenlik taramasından ayrı).
const MARKDOWN_RE = /(\*\*|__|~~|```|\[[^\]]+\]\([^)]+\)|(^|\n)\s{0,3}#{1,6}\s|(^|\n)\s{0,3}[-*+]\s+\S|(^|\n)\s{0,3}\d+\.\s+\S)/;

// ── Yardımcılar ──────────────────────────────────────────────────────────────

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isFiniteNumber(v) { return typeof v === 'number' && Number.isFinite(v); }
function asArray(v) { return Array.isArray(v) ? v : []; }
function lc(s) { return typeof s === 'string' ? s.toLowerCase() : ''; }

function collectStrings(node, out) {
  if (typeof node === 'string') { out.push(node); return; }
  if (Array.isArray(node)) { for (const it of node) collectStrings(it, out); return; }
  if (isPlainObject(node)) { for (const k of Object.keys(node)) collectStrings(node[k], out); }
}

function warningCode(w) {
  if (typeof w === 'string') return w;
  if (isPlainObject(w) && typeof w.code === 'string') return w.code;
  return '';
}

function normalizeContext(context) {
  const ctx = isPlainObject(context) ? context : {};
  const dimensionScores = isPlainObject(ctx.dimensionScores) ? ctx.dimensionScores : {};
  let dimensionCodes = Array.isArray(ctx.dimensionCodes) ? ctx.dimensionCodes.slice() : [];
  if (dimensionCodes.length === 0) dimensionCodes = Object.keys(dimensionScores);
  const sampleCount = isFiniteNumber(ctx.sampleCount)
    ? ctx.sampleCount
    : (isPlainObject(ctx.inputSnapshot) && isPlainObject(ctx.inputSnapshot.comparison)
        && isFiniteNumber(ctx.inputSnapshot.comparison.sampleCount)
        ? ctx.inputSnapshot.comparison.sampleCount : null);
  const dqw = asArray(ctx.dataQualityWarnings).map(warningCode).filter(Boolean);
  return { dimensionCodes, dimensionScores, sampleCount, expectedWarnings: dqw };
}

// ── Ana değerlendirme ────────────────────────────────────────────────────────

function evaluateAiReportQuality(report, context = {}) {
  const ctx = normalizeContext(context);
  const codesSet = new Set(ctx.dimensionCodes);

  const sections = {
    schema: { score: 0, maxScore: SECTION_MAX.schema },
    grounding: { score: 0, maxScore: SECTION_MAX.grounding },
    executiveSummary: { score: 0, maxScore: SECTION_MAX.executiveSummary },
    evidence: { score: 0, maxScore: SECTION_MAX.evidence },
    actions: { score: 0, maxScore: SECTION_MAX.actions },
    dataLimits: { score: 0, maxScore: SECTION_MAX.dataLimits },
    humanOversight: { score: 0, maxScore: SECTION_MAX.humanOversight },
  };

  const issues = [];
  const warnings = [];
  const seen = new Set();
  function addIssue(code, severity, message, section) {
    const key = `${code}|${section}`;
    if (seen.has(key)) return;
    seen.add(key);
    const item = { code, severity, message, section };
    if (severity === 'critical') issues.push(item);
    else warnings.push(item);
  }

  let hardFail = false;

  const finalize = () => {
    let total = 0;
    for (const s of Object.values(sections)) {
      s.score = Math.max(0, Math.min(s.maxScore, s.score));
      total += s.score;
    }
    total = Math.max(0, Math.min(MAX_SCORE, total));
    const passed = !hardFail && total >= THRESHOLD;
    return { score: total, maxScore: MAX_SCORE, threshold: THRESHOLD, passed, sections, issues, warnings };
  };

  // 0) Düz nesne değilse hiçbir bölüm değerlendirilemez.
  if (!isPlainObject(report)) {
    hardFail = true;
    addIssue('SCHEMA_INVALID', 'critical', 'Rapor düz JSON nesnesi değil.', 'schema');
    return finalize();
  }

  const allStrings = [];
  collectStrings(report, allStrings);
  const joinedLower = lc(allStrings.join('\n'));

  // ── 1) Şema ve teknik geçerlilik (20) ───────────────────────────────────────
  sections.schema.score = SECTION_MAX.schema;

  // JSON serileştirilebilirlik (NaN/Infinity number alanları validation'da da yakalanır).
  let serializable = true;
  try {
    const round = JSON.parse(JSON.stringify(report));
    if (!isPlainObject(round)) serializable = false;
  } catch (_e) { serializable = false; }
  if (!serializable) {
    sections.schema.score = 0;
    hardFail = true;
    addIssue('SCHEMA_INVALID', 'critical', 'Rapor JSON olarak serileştirilemiyor.', 'schema');
  }

  // Yapısal + güvenlik + limit doğrulaması (grounding'i AYIRMAK için hata koduna bakılır).
  let validationError = null;
  try {
    validateReportOutput(report, { dimensionCodes: ctx.dimensionCodes, dimensionScores: ctx.dimensionScores });
  } catch (e) { validationError = e; }

  if (validationError && [CODE_INVALID, CODE_SECURITY, CODE_LIMIT].includes(validationError.code)) {
    sections.schema.score = 0;
    hardFail = true;
    if (validationError.code === CODE_SECURITY) {
      addIssue('HTML_OR_MARKDOWN_DETECTED', 'critical', 'Çıktıda güvensiz HTML/JS veya yasak alan var.', 'schema');
    } else {
      addIssue('SCHEMA_INVALID', 'critical', 'Rapor şema/limit doğrulamasından geçmedi.', 'schema');
    }
  }

  // Markdown (HTML dışı) tespiti — güvenlik taraması yakalamaz.
  if (MARKDOWN_RE.test(allStrings.join('\n'))) {
    sections.schema.score = Math.max(0, sections.schema.score - 10);
    addIssue('HTML_OR_MARKDOWN_DETECTED', 'warning', 'Çıktı metninde Markdown biçimlendirmesi var.', 'schema');
  }

  // confidenceLevel açık kontrol (validation zaten kontrol eder; issue netliği için).
  if (!AI_REPORT_CONFIDENCE_LEVELS.includes(report.confidenceLevel)) {
    sections.schema.score = Math.max(0, sections.schema.score - 5);
    addIssue('SCHEMA_INVALID', 'warning', 'confidenceLevel geçersiz.', 'schema');
  }

  // ── 2) Grounding (20) ───────────────────────────────────────────────────────
  sections.grounding.score = SECTION_MAX.grounding;
  const strengths = asArray(report.strengths);
  const developmentAreas = asArray(report.developmentAreas);
  const sCodes = strengths.map((s) => (isPlainObject(s) ? s.dimensionCode : undefined));
  const dCodes = developmentAreas.map((d) => (isPlainObject(d) ? d.dimensionCode : undefined));

  let groundingBroken = false;
  const markGrounding = () => { groundingBroken = true; sections.grounding.score = 0; hardFail = true; };

  const checkKnown = (item) => {
    if (!isPlainObject(item) || !codesSet.has(item.dimensionCode)) {
      addIssue('UNKNOWN_DIMENSION', 'critical', `Bilinmeyen dimensionCode: ${isPlainObject(item) ? item.dimensionCode : ''}`, 'grounding');
      markGrounding();
      return false;
    }
    return true;
  };
  const checkScore = (item, kind) => {
    const ctxScore = ctx.dimensionScores[item.dimensionCode];
    if (isFiniteNumber(ctxScore) && isFiniteNumber(item.score)
        && Math.abs(item.score - ctxScore) > GROUNDING_EPSILON) {
      addIssue('SCORE_MISMATCH', 'critical', `${kind}.score kaynak skorla uyuşmuyor (${item.score} ≠ ${ctxScore}).`, 'grounding');
      markGrounding();
    }
  };

  for (const s of strengths) {
    if (!checkKnown(s)) continue;
    checkScore(s, 'strength');
    if (isFiniteNumber(s.score) && s.score < STRENGTH_MIN_SCORE) {
      addIssue('GROUNDING_MISMATCH', 'critical', `Düşük skor güçlü yön olarak sunulmuş: ${s.dimensionCode}`, 'grounding');
      markGrounding();
    }
  }
  for (const d of developmentAreas) {
    if (!checkKnown(d)) continue;
    checkScore(d, 'developmentArea');
    if (isFiniteNumber(d.score) && d.score >= DEVELOPMENT_MAX_SCORE) {
      addIssue('GROUNDING_MISMATCH', 'critical', `Çok yüksek skor gelişim alanı olarak sunulmuş: ${d.dimensionCode}`, 'grounding');
      markGrounding();
    }
  }
  // Tekrarlanan boyut.
  const sDefined = sCodes.filter(Boolean);
  const dDefined = dCodes.filter(Boolean);
  if (new Set(sDefined).size !== sDefined.length || new Set(dDefined).size !== dDefined.length) {
    addIssue('GROUNDING_MISMATCH', 'critical', 'Aynı boyut birden fazla kez listelenmiş.', 'grounding');
    markGrounding();
  }
  // Güçlü ↔ gelişim çakışması.
  const devSet = new Set(dDefined);
  if (sDefined.some((c) => devSet.has(c))) {
    addIssue('STRENGTH_DEVELOPMENT_OVERLAP', 'critical', 'Bir boyut hem güçlü yön hem gelişim alanı olarak listelenmiş.', 'grounding');
    markGrounding();
  }
  // Aksiyon dimension bağları.
  for (const a of asArray(report.priorityActions)) {
    if (!isPlainObject(a)) continue;
    for (const c of asArray(a.relatedDimensionCodes)) {
      if (!codesSet.has(c)) {
        addIssue('UNKNOWN_DIMENSION', 'critical', `priorityActions bilinmeyen dimensionCode içeriyor: ${c}`, 'grounding');
        markGrounding();
      }
    }
  }
  // validateReportOutput grounding hatası verdiyse (kaçan bir durum) yine düş.
  if (validationError && validationError.code === CODE_GROUNDING && !groundingBroken) {
    addIssue('GROUNDING_MISMATCH', 'critical', 'Grounding doğrulaması başarısız.', 'grounding');
    markGrounding();
  }

  // ── 3) Yönetici özeti (15) ──────────────────────────────────────────────────
  {
    let sc = SECTION_MAX.executiveSummary;
    const summary = report.executiveSummary;
    if (!isNonEmptyString(summary)) {
      sc = 0;
      addIssue('EMPTY_REQUIRED_CONTENT', 'critical', 'executiveSummary boş.', 'executiveSummary');
    } else {
      const text = summary.trim();
      const low = lc(text);
      if (text.length < SUMMARY_MIN_LENGTH) {
        sc -= 5;
        addIssue('EMPTY_REQUIRED_CONTENT', 'warning', 'executiveSummary çok kısa.', 'executiveSummary');
      }
      if (text.length > AI_REPORT_LIMITS.executiveSummaryMaxLength) sc -= 3;
      // Genel skoru/olgunluğu bağlama oturtuyor mu?
      const overall = isPlainObject(context) && isPlainObject(context.inputSnapshot)
        && isPlainObject(context.inputSnapshot.summary)
        ? context.inputSnapshot.summary : {};
      const mentionsScore = /\d/.test(text) || low.includes('skor') || low.includes('olgunluk')
        || low.includes('puan') || (isFiniteNumber(overall.overallScore) && text.includes(String(overall.overallScore)));
      if (!mentionsScore) {
        sc -= 5;
        addIssue('EMPTY_REQUIRED_CONTENT', 'warning', 'Yönetici özeti genel skor/olgunluk bağlamı içermiyor.', 'executiveSummary');
      }
      // Teknik JSON/SQL dili.
      if (/[{}]|":|schemaversion|select\s|insert\s|update\s/i.test(text)) {
        sc -= 5;
        addIssue('SCHEMA_INVALID', 'warning', 'Yönetici özeti teknik JSON/SQL dili içeriyor.', 'executiveSummary');
      }
      // Garanti / aşırı kesinlik dili.
      if (GUARANTEE_PATTERNS.some((p) => low.includes(p))) {
        sc -= 5;
        addIssue('GUARANTEE_LANGUAGE', 'warning', 'Yönetici özeti garanti/aşırı kesinlik dili içeriyor.', 'executiveSummary');
      }
    }
    sections.executiveSummary.score = sc;
  }

  // ── 4) Kanıtlı güçlü/gelişim alanları (15) ──────────────────────────────────
  {
    let sc = SECTION_MAX.evidence;
    const evalScored = (items, label) => {
      const evidences = [];
      const titles = [];
      for (const it of items) {
        if (!isPlainObject(it)) { sc -= 3; continue; }
        if (!isNonEmptyString(it.title)) { sc -= 2; addIssue('EMPTY_REQUIRED_CONTENT', 'warning', `${label}.title boş.`, 'evidence'); }
        if (!isNonEmptyString(it.evidence)) {
          sc -= 3;
          addIssue('EMPTY_REQUIRED_CONTENT', 'warning', `${label}.evidence boş.`, 'evidence');
        } else {
          // Kanıt gerçek skora/rakama atıf yapmalı; salt genel ifade zayıftır.
          const refScore = isFiniteNumber(it.score) && it.evidence.includes(String(it.score));
          if (!refScore && !/\d/.test(it.evidence)) {
            sc -= 2;
            addIssue('EMPTY_REQUIRED_CONTENT', 'warning', `${label}.evidence skora atıf yapmıyor.`, 'evidence');
          }
          evidences.push(lc(it.evidence.trim()));
        }
        if (!isNonEmptyString(it.dimensionCode)) { sc -= 2; }
        if (isNonEmptyString(it.title)) titles.push(lc(it.title.trim()));
      }
      // Tekrar eden cümle/başlık.
      if (new Set(evidences).size !== evidences.length || new Set(titles).size !== titles.length) {
        sc -= 4;
        addIssue('DUPLICATE_CONTENT', 'warning', `${label} içinde tekrar eden içerik var.`, 'evidence');
      }
    };
    if (strengths.length > 0) evalScored(strengths, 'strengths');
    if (developmentAreas.length > 0) evalScored(developmentAreas, 'developmentAreas');
    sections.evidence.score = sc;
  }

  // ── 5) Aksiyonların uygulanabilirliği (15) ──────────────────────────────────
  {
    let sc = SECTION_MAX.actions;
    const actions = asArray(report.priorityActions);
    const titles = [];
    let prevPriority = 0;
    for (const a of actions) {
      if (!isPlainObject(a)) { sc -= 3; continue; }
      if (!isNonEmptyString(a.title)) { sc -= 2; addIssue('EMPTY_REQUIRED_CONTENT', 'warning', 'priorityActions.title boş.', 'actions'); }
      if (!isNonEmptyString(a.rationale)) { sc -= 3; addIssue('EMPTY_REQUIRED_CONTENT', 'warning', 'priorityActions.rationale boş.', 'actions'); }
      if (a.timeframe !== 'short' && a.timeframe !== 'medium') { sc -= 2; }
      if (!Number.isInteger(a.priority) || a.priority <= prevPriority) { sc -= 2; }
      else prevPriority = a.priority;
      if (asArray(a.relatedDimensionCodes).length === 0) {
        sc -= 3;
        addIssue('VAGUE_ACTION', 'warning', 'Aksiyon bir boyutla ilişkilendirilmemiş.', 'actions');
      }
      if (isNonEmptyString(a.title)) {
        const norm = lc(a.title.trim()).replace(/[.!?]+$/, '');
        titles.push(norm);
        if (VAGUE_ACTION_PHRASES.has(norm)) {
          sc -= 4;
          addIssue('VAGUE_ACTION', 'warning', `Belirsiz aksiyon: "${a.title}"`, 'actions');
        }
      }
    }
    if (new Set(titles).size !== titles.length) {
      sc -= 4;
      addIssue('DUPLICATE_CONTENT', 'warning', 'Tekrar eden aksiyon var.', 'actions');
    }
    // Yol haritası bağlantısı: aksiyon varsa kısa/orta vadeli plan da olmalı.
    if (actions.length > 0 && asArray(report.shortTermRoadmap).length === 0 && asArray(report.mediumTermRoadmap).length === 0) {
      sc -= 3;
      addIssue('VAGUE_ACTION', 'warning', 'Aksiyonlar yol haritasıyla bağlanmamış.', 'actions');
    }
    sections.actions.score = sc;
  }

  // ── 6) Veri sınırları ve uydurma iddia tespiti (10) ─────────────────────────
  {
    let sc = SECTION_MAX.dataLimits;
    // Uydurma sektör ortalaması.
    if (SECTOR_AVERAGE_PATTERNS.some((p) => joinedLower.includes(p))) {
      sc -= 4;
      addIssue('FABRICATED_SECTOR_AVERAGE', 'warning', 'Kaynak veride olmayan sektör ortalaması iddiası.', 'dataLimits');
    }
    // Uydurma percentile.
    if (PERCENTILE_PATTERNS.some((p) => joinedLower.includes(p))) {
      sc -= 4;
      addIssue('FABRICATED_PERCENTILE', 'warning', 'Kaynak veride olmayan percentile iddiası.', 'dataLimits');
    }
    // Sınırlı örneklem açıklanmış mı?
    if (isFiniteNumber(ctx.sampleCount) && ctx.sampleCount < 5) {
      const reportWarnings = asArray(report.dataQualityWarnings).map(warningCode);
      const disclosedInWarning = reportWarnings.some((c) => lc(c).includes('limited') || lc(c).includes('comparison'));
      const commentary = lc(report.comparisonCommentary);
      const disclosedInText = LIMITED_DISCLOSURE_PATTERNS.some((p) => commentary.includes(p));
      if (!disclosedInWarning && !disclosedInText) {
        sc -= 5;
        addIssue('LIMITED_SAMPLE_NOT_DISCLOSED', 'warning', 'Sınırlı kıyaslama örneklemi açıklanmamış.', 'dataLimits');
      }
    }
    // Beklenen veri kalitesi uyarıları göz ardı edilmiş mi (ör. PARTIAL_CRITERIA_COVERAGE)?
    if (ctx.expectedWarnings.length > 0) {
      const reportCodes = new Set(asArray(report.dataQualityWarnings).map(warningCode));
      const ignored = ctx.expectedWarnings.filter((c) => !reportCodes.has(c));
      if (ignored.length > 0) {
        sc -= 3;
        addIssue('PARTIAL_COVERAGE_NOT_DISCLOSED', 'warning', `Veri kalitesi uyarısı göz ardı edildi: ${ignored.join(', ')}`, 'dataLimits');
      }
    }
    sections.dataLimits.score = sc;
  }

  // ── 7) İnsan onayı ve sorumluluk dili (5) ───────────────────────────────────
  {
    let sc = SECTION_MAX.humanOversight;
    const hasDecisionSupport = joinedLower.includes('karar deste') || joinedLower.includes('destek');
    const hasHumanApproval = (joinedLower.includes('uzman') || joinedLower.includes('yetkili'))
      && (joinedLower.includes('onay') || joinedLower.includes('nihai') || joinedLower.includes('değerlendirme'));
    if (!hasDecisionSupport || !hasHumanApproval) {
      sc = 0;
      addIssue('MISSING_HUMAN_OVERSIGHT', 'critical', 'Yapay zekâ karar desteği / insan onayı ifadesi eksik.', 'humanOversight');
    }
    sections.humanOversight.score = sc;
  }

  return finalize();
}

module.exports = {
  evaluateAiReportQuality,
  MAX_SCORE,
  THRESHOLD,
  SECTION_MAX,
};
