'use strict';

/**
 * ai-expert-analysis-validation.service.js — §8 uzman analizi structured output için
 * doğrulama + güvenli temizleme. ai-report-validation.service deseninin uzman-analizi
 * sürümü: schema + limit + grounding + security. Bilinmeyen boyut kodu veya yanlış skor
 * REDDEDİLİR.
 *
 * API:
 *   validateExpertOutput(output, context) → geçerliyse output döner, değilse throw (.code).
 *   sanitizeExpertOutput(output, context) → whitelist'lenmiş YENİ nesne döner + validate.
 *
 * context: { dimensionCodes: string[], dimensionScores: {[code]:number},
 *            overallScore: number|null, maturityLevel: string|null }
 */

const {
  EXPERT_ANALYSIS_SCHEMA_VERSION,
  ANALYSIS_TYPES,
  CONFIDENCE_LEVELS,
  RISK_SEVERITIES,
  ACTION_TIMEFRAMES,
  MATURITY_LEVELS,
  LIMITS,
} = require('../models/ai-expert-analysis.constants');

const CODE_INVALID = 'EXPERT_ANALYSIS_OUTPUT_INVALID';
const CODE_SECURITY = 'EXPERT_ANALYSIS_OUTPUT_SECURITY_VIOLATION';
const CODE_GROUNDING = 'EXPERT_ANALYSIS_OUTPUT_GROUNDING_MISMATCH';
const CODE_LIMIT = 'EXPERT_ANALYSIS_OUTPUT_LIMIT_EXCEEDED';

const GROUNDING_EPSILON = 0.15;
const STRENGTH_MIN_SCORE = 60;
const DEVELOPMENT_MAX_SCORE = 60;

function _err(code, message) { const e = new Error(message); e.code = code; return e; }
function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isFiniteNumber(v) { return typeof v === 'number' && Number.isFinite(v); }
function isPositiveInteger(v) { return typeof v === 'number' && Number.isInteger(v) && v > 0; }
function isNullableFinite(v) { return v === null || isFiniteNumber(v); }

// ── Güvenlik taraması (ai-report-validation ile aynı ilke) ─────────────────────
const FORBIDDEN_KEY_TOKENS = Object.freeze([
  'password', 'hash', 'salt', 'session', 'csrf', 'token',
  'apikey', 'databaseurl', 'sessionsecret', 'authorization', 'cookie', 'answeredby',
]);
const HTML_TAG_RE = /<\s*\/?\s*[a-zA-Z][^<>]*>/;
const DANGEROUS_RE = /(javascript:|onerror\s*=|onload\s*=|<\s*script\b|<\s*iframe\b|<\s*object\b|<\s*embed\b)/i;
const CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

function normalizeKey(k) { return String(k).toLowerCase().replace(/[^a-z0-9]/g, ''); }

function scanSecurity(node) {
  if (Array.isArray(node)) { for (const item of node) scanSecurity(item); return; }
  if (isPlainObject(node)) {
    for (const key of Object.keys(node)) {
      const nk = normalizeKey(key);
      if (FORBIDDEN_KEY_TOKENS.some((t) => nk.includes(t))) throw _err(CODE_SECURITY, `Çıktıda yasak alan adı: ${key}`);
      scanSecurity(node[key]);
    }
    return;
  }
  if (typeof node === 'string') {
    if (CONTROL_RE.test(node)) throw _err(CODE_SECURITY, 'Çıktı metninde kontrol karakteri/null byte var.');
    if (DANGEROUS_RE.test(node) || HTML_TAG_RE.test(node)) throw _err(CODE_SECURITY, 'Çıktı metninde güvensiz HTML/JS içeriği var.');
  }
}

// ── Yapısal doğrulama ──────────────────────────────────────────────────────────
function requireArray(output, field) {
  if (!Array.isArray(output[field])) throw _err(CODE_INVALID, `${field} bir dizi olmalı.`);
  return output[field];
}
function requireStringArray(output, field) {
  const arr = requireArray(output, field);
  for (const s of arr) if (typeof s !== 'string') throw _err(CODE_INVALID, `${field} yalnız string içermeli.`);
  return arr;
}
function validateTitledItems(items, field, extra) {
  for (const it of items) {
    if (!isPlainObject(it)) throw _err(CODE_INVALID, `${field} öğesi nesne olmalı.`);
    if (!isNonEmptyString(it.title)) throw _err(CODE_INVALID, `${field}.title boş olamaz.`);
    if (extra) extra(it, field);
  }
}

function validateRoadmapPhase(items, field) {
  for (const it of items) {
    if (!isPlainObject(it)) throw _err(CODE_INVALID, `${field} öğesi nesne olmalı.`);
    if (!isPositiveInteger(it.order)) throw _err(CODE_INVALID, `${field}.order pozitif tam sayı olmalı.`);
    if (!isNonEmptyString(it.action)) throw _err(CODE_INVALID, `${field}.action boş olamaz.`);
  }
}

function validateStructure(output) {
  if (output.schemaVersion !== EXPERT_ANALYSIS_SCHEMA_VERSION) {
    throw _err(CODE_INVALID, `schemaVersion "${EXPERT_ANALYSIS_SCHEMA_VERSION}" olmalı.`);
  }
  if (!ANALYSIS_TYPES.includes(output.analysisType)) throw _err(CODE_INVALID, 'analysisType geçersiz.');
  if (!isNonEmptyString(output.executiveSummary)) throw _err(CODE_INVALID, 'executiveSummary boş olamaz.');
  if (!isNonEmptyString(output.disclaimer)) throw _err(CODE_INVALID, 'disclaimer boş olamaz.');

  const oa = output.overallAssessment;
  if (!isPlainObject(oa)) throw _err(CODE_INVALID, 'overallAssessment nesne olmalı.');
  if (!isNullableFinite(oa.scoreOutOf100)) throw _err(CODE_INVALID, 'overallAssessment.scoreOutOf100 sayı veya null olmalı.');
  if (!isNullableFinite(oa.scoreOutOf5)) throw _err(CODE_INVALID, 'overallAssessment.scoreOutOf5 sayı veya null olmalı.');
  if (oa.maturityLevel !== null && !MATURITY_LEVELS.includes(oa.maturityLevel)) throw _err(CODE_INVALID, 'overallAssessment.maturityLevel geçersiz.');
  if (!CONFIDENCE_LEVELS.includes(oa.confidenceLevel)) throw _err(CODE_INVALID, 'overallAssessment.confidenceLevel geçersiz.');
  if (!isFiniteNumber(oa.dataCompleteness)) throw _err(CODE_INVALID, 'overallAssessment.dataCompleteness sayı olmalı.');

  requireStringArray(output, 'keyFindings');

  const strengths = requireArray(output, 'strengths');
  const developmentAreas = requireArray(output, 'developmentAreas');
  const contradictions = requireArray(output, 'contradictions');
  const rootCauses = requireArray(output, 'rootCauses');
  const risks = requireArray(output, 'risks');
  const quickWins = requireArray(output, 'quickWins');
  const priorityActions = requireArray(output, 'priorityActions');
  const supportNeeds = requireArray(output, 'supportNeeds');
  const recommendedKpis = requireArray(output, 'recommendedKpis');
  requireStringArray(output, 'questionsForManagement');
  const dataQualityWarnings = requireArray(output, 'dataQualityWarnings');
  requireStringArray(output, 'limitations');

  const scoredExtra = (it, field) => {
    if (!isNonEmptyString(it.dimensionCode)) throw _err(CODE_INVALID, `${field}.dimensionCode boş olamaz.`);
    if (!isFiniteNumber(it.score)) throw _err(CODE_INVALID, `${field}.score sonlu sayı olmalı.`);
    if (it.score < 0 || it.score > 100) throw _err(CODE_INVALID, `${field}.score 0–100 aralığında olmalı.`);
  };
  validateTitledItems(strengths, 'strengths', scoredExtra);
  validateTitledItems(developmentAreas, 'developmentAreas', scoredExtra);

  validateTitledItems(contradictions, 'contradictions', (it, field) => {
    if (!isNonEmptyString(it.dimensionCode)) throw _err(CODE_INVALID, `${field}.dimensionCode boş olamaz.`);
    if (!isFiniteNumber(it.numericScore)) throw _err(CODE_INVALID, `${field}.numericScore sayı olmalı.`);
  });
  validateTitledItems(rootCauses, 'rootCauses');
  validateTitledItems(risks, 'risks', (it, field) => {
    if (!RISK_SEVERITIES.includes(it.severity)) throw _err(CODE_INVALID, `${field}.severity geçersiz.`);
  });
  validateTitledItems(quickWins, 'quickWins');
  validateTitledItems(priorityActions, 'priorityActions', (it, field) => {
    if (!isPositiveInteger(it.priority)) throw _err(CODE_INVALID, `${field}.priority pozitif tam sayı olmalı.`);
    if (!ACTION_TIMEFRAMES.includes(it.timeframe)) throw _err(CODE_INVALID, `${field}.timeframe geçersiz.`);
    if (!Array.isArray(it.relatedDimensionCodes) || !it.relatedDimensionCodes.every((c) => typeof c === 'string')) {
      throw _err(CODE_INVALID, `${field}.relatedDimensionCodes string dizisi olmalı.`);
    }
  });
  validateTitledItems(supportNeeds, 'supportNeeds');
  for (const k of recommendedKpis) {
    if (!isPlainObject(k)) throw _err(CODE_INVALID, 'recommendedKpis öğesi nesne olmalı.');
    if (!isNonEmptyString(k.name)) throw _err(CODE_INVALID, 'recommendedKpis.name boş olamaz.');
  }

  const rm = output.roadmap;
  if (!isPlainObject(rm)) throw _err(CODE_INVALID, 'roadmap nesne olmalı.');
  for (const phase of ['thirtyDays', 'ninetyDays', 'sixMonths', 'twelveMonths']) {
    if (!Array.isArray(rm[phase])) throw _err(CODE_INVALID, `roadmap.${phase} dizi olmalı.`);
    validateRoadmapPhase(rm[phase], `roadmap.${phase}`);
  }

  for (const w of dataQualityWarnings) {
    if (!isPlainObject(w)) throw _err(CODE_INVALID, 'dataQualityWarnings öğesi nesne olmalı.');
    if (!isNonEmptyString(w.code)) throw _err(CODE_INVALID, 'dataQualityWarnings.code boş olamaz.');
    if (typeof w.message !== 'string') throw _err(CODE_INVALID, 'dataQualityWarnings.message string olmalı.');
  }
  if (typeof output.humanReviewNotes !== 'string') throw _err(CODE_INVALID, 'humanReviewNotes string olmalı.');
}

// ── Limit doğrulama ────────────────────────────────────────────────────────────
function checkLength(str, max, label) {
  if (typeof str === 'string' && str.length > max) throw _err(CODE_LIMIT, `${label} en fazla ${max} karakter olmalı.`);
}
function checkCount(arr, max, label) {
  if (Array.isArray(arr) && arr.length > max) throw _err(CODE_LIMIT, `${label} en fazla ${max} öğe içerebilir.`);
}
function validateLimits(output) {
  const L = LIMITS;
  checkLength(output.executiveSummary, L.executiveSummaryMaxLength, 'executiveSummary');
  checkCount(output.keyFindings, L.maxKeyFindings, 'keyFindings');
  checkCount(output.strengths, L.maxStrengths, 'strengths');
  checkCount(output.developmentAreas, L.maxDevelopmentAreas, 'developmentAreas');
  checkCount(output.contradictions, L.maxContradictions, 'contradictions');
  checkCount(output.rootCauses, L.maxRootCauses, 'rootCauses');
  checkCount(output.risks, L.maxRisks, 'risks');
  checkCount(output.quickWins, L.maxQuickWins, 'quickWins');
  checkCount(output.priorityActions, L.maxPriorityActions, 'priorityActions');
  checkCount(output.supportNeeds, L.maxSupportNeeds, 'supportNeeds');
  checkCount(output.recommendedKpis, L.maxRecommendedKpis, 'recommendedKpis');
  checkCount(output.questionsForManagement, L.maxQuestionsForManagement, 'questionsForManagement');
  checkCount(output.dataQualityWarnings, L.maxDataQualityWarnings, 'dataQualityWarnings');
  checkCount(output.limitations, L.maxLimitations, 'limitations');
  for (const phase of ['thirtyDays', 'ninetyDays', 'sixMonths', 'twelveMonths']) {
    checkCount(output.roadmap[phase], L.maxRoadmapItemsPerPhase, `roadmap.${phase}`);
  }
  for (const field of ['strengths', 'developmentAreas', 'contradictions', 'rootCauses', 'risks', 'quickWins', 'priorityActions', 'supportNeeds']) {
    for (const it of output[field]) checkLength(it.title, L.itemTitleMaxLength, `${field}.title`);
  }
}

// ── Grounding ──────────────────────────────────────────────────────────────────
function validateGrounding(output, context) {
  const codes = new Set(Array.isArray(context.dimensionCodes) ? context.dimensionCodes : []);
  const scores = isPlainObject(context.dimensionScores) ? context.dimensionScores : {};
  const oa = output.overallAssessment;

  // Genel skor kaynakla uyuşmalı (yanlış skor reddedilir).
  if (isFiniteNumber(context.overallScore) && isFiniteNumber(oa.scoreOutOf100)) {
    if (Math.abs(oa.scoreOutOf100 - context.overallScore) > GROUNDING_EPSILON) {
      throw _err(CODE_GROUNDING, `overallAssessment.scoreOutOf100 kaynak skorla uyuşmuyor (${oa.scoreOutOf100} ≠ ${context.overallScore}).`);
    }
  }
  // scoreOutOf5 = scoreOutOf100 / 20 tutarlılığı.
  if (isFiniteNumber(oa.scoreOutOf100) && isFiniteNumber(oa.scoreOutOf5)) {
    if (Math.abs(oa.scoreOutOf5 - oa.scoreOutOf100 / 20) > 0.05) {
      throw _err(CODE_GROUNDING, 'scoreOutOf5, scoreOutOf100/20 ile tutarlı olmalı.');
    }
  }
  // maturity kaynakla uyuşmalı.
  if (context.maturityLevel && oa.maturityLevel && oa.maturityLevel !== context.maturityLevel) {
    throw _err(CODE_GROUNDING, `maturityLevel kaynakla uyuşmuyor (${oa.maturityLevel} ≠ ${context.maturityLevel}).`);
  }

  const checkKnownScore = (item, kind) => {
    if (!codes.has(item.dimensionCode)) throw _err(CODE_GROUNDING, `Bilinmeyen dimensionCode: ${item.dimensionCode}`);
    const ctxScore = scores[item.dimensionCode];
    if (!isFiniteNumber(ctxScore)) throw _err(CODE_GROUNDING, `${item.dimensionCode} için kaynak skor yok; grounding yapılamıyor.`);
    if (Math.abs(item.score - ctxScore) > GROUNDING_EPSILON) {
      throw _err(CODE_GROUNDING, `${kind}.score kaynak skorla uyuşmuyor (${item.score} ≠ ${ctxScore}).`);
    }
  };
  for (const s of output.strengths) {
    checkKnownScore(s, 'strength');
    if (s.score < STRENGTH_MIN_SCORE) throw _err(CODE_GROUNDING, `Skoru ${STRENGTH_MIN_SCORE} altındaki boyut güçlü yön olamaz: ${s.dimensionCode}`);
  }
  for (const d of output.developmentAreas) {
    checkKnownScore(d, 'developmentArea');
    if (d.score >= DEVELOPMENT_MAX_SCORE) throw _err(CODE_GROUNDING, `Skoru ${DEVELOPMENT_MAX_SCORE} ve üstündeki boyut gelişim alanı olamaz: ${d.dimensionCode}`);
  }
  for (const c of output.contradictions) {
    if (!codes.has(c.dimensionCode)) throw _err(CODE_GROUNDING, `contradictions bilinmeyen dimensionCode içeriyor: ${c.dimensionCode}`);
  }
  for (const rc of output.rootCauses) {
    if (rc.dimensionCode != null && !codes.has(rc.dimensionCode)) throw _err(CODE_GROUNDING, `rootCauses bilinmeyen dimensionCode içeriyor: ${rc.dimensionCode}`);
  }
  for (const a of output.priorityActions) {
    for (const c of a.relatedDimensionCodes) {
      if (!codes.has(c)) throw _err(CODE_GROUNDING, `priorityActions bilinmeyen dimensionCode içeriyor: ${c}`);
    }
  }
  for (const k of output.recommendedKpis) {
    if (k.dimensionCode != null && !codes.has(k.dimensionCode)) throw _err(CODE_GROUNDING, `recommendedKpis bilinmeyen dimensionCode içeriyor: ${k.dimensionCode}`);
  }
}

// ── Public: validate ───────────────────────────────────────────────────────────
function validateExpertOutput(output, context = {}) {
  if (!isPlainObject(output)) throw _err(CODE_INVALID, 'Çıktı düz JSON nesnesi olmalı.');
  scanSecurity(output);
  validateStructure(output);
  validateLimits(output);
  validateGrounding(output, context);
  return output;
}

// ── Public: sanitize (whitelist) ─────────────────────────────────────────────
const MULTI_SPACE_RE = /[  ]{2,}/g;
function cleanString(s) {
  if (typeof s !== 'string') return s;
  return s.replace(/\r\n?/g, '\n').replace(/\t+/g, ' ').replace(MULTI_SPACE_RE, ' ')
    .replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function cleanStrArr(v) { return Array.isArray(v) ? v.map((s) => (typeof s === 'string' ? cleanString(s) : s)) : v; }
function cleanScored(it) { return isPlainObject(it) ? { title: cleanString(it.title), detail: cleanString(it.detail), dimensionCode: cleanString(it.dimensionCode), score: it.score } : it; }
function cleanContradiction(it) { return isPlainObject(it) ? { title: cleanString(it.title), detail: cleanString(it.detail), dimensionCode: cleanString(it.dimensionCode), numericScore: it.numericScore } : it; }
function cleanTitled(it) { return isPlainObject(it) ? { title: cleanString(it.title), detail: cleanString(it.detail), dimensionCode: it.dimensionCode != null ? cleanString(it.dimensionCode) : null } : it; }
function cleanRisk(it) { return isPlainObject(it) ? { title: cleanString(it.title), severity: it.severity, detail: cleanString(it.detail) } : it; }
function cleanQuickWin(it) { return isPlainObject(it) ? { title: cleanString(it.title), detail: cleanString(it.detail), dimensionCode: it.dimensionCode != null ? cleanString(it.dimensionCode) : null, expectedBenefit: cleanString(it.expectedBenefit) } : it; }
function cleanAction(it) {
  return isPlainObject(it) ? {
    title: cleanString(it.title), priority: it.priority, responsibleRole: cleanString(it.responsibleRole),
    timeframe: it.timeframe, kpi: cleanString(it.kpi), dependency: cleanString(it.dependency),
    expectedBenefit: cleanString(it.expectedBenefit), rationale: cleanString(it.rationale),
    relatedDimensionCodes: Array.isArray(it.relatedDimensionCodes) ? it.relatedDimensionCodes.map((c) => (typeof c === 'string' ? cleanString(c) : c)) : it.relatedDimensionCodes,
  } : it;
}
function cleanSupport(it) { return isPlainObject(it) ? { title: cleanString(it.title), detail: cleanString(it.detail) } : it; }
function cleanKpi(it) { return isPlainObject(it) ? { name: cleanString(it.name), dimensionCode: it.dimensionCode != null ? cleanString(it.dimensionCode) : null, target: cleanString(it.target) } : it; }
function cleanRoadmapItem(it) { return isPlainObject(it) ? { order: it.order, action: cleanString(it.action), dimensionCode: it.dimensionCode != null ? cleanString(it.dimensionCode) : null } : it; }
function cleanWarning(it) { return isPlainObject(it) ? { code: cleanString(it.code), message: cleanString(it.message) } : it; }
function cleanArr(v, f) { return Array.isArray(v) ? v.map(f) : v; }

function buildCleanOutput(output) {
  const oa = isPlainObject(output.overallAssessment) ? output.overallAssessment : {};
  const rm = isPlainObject(output.roadmap) ? output.roadmap : {};
  return {
    schemaVersion: output.schemaVersion,
    analysisType: output.analysisType,
    executiveSummary: cleanString(output.executiveSummary),
    overallAssessment: {
      scoreOutOf100: oa.scoreOutOf100 ?? null,
      scoreOutOf5: oa.scoreOutOf5 ?? null,
      maturityLevel: oa.maturityLevel ?? null,
      confidenceLevel: oa.confidenceLevel,
      dataCompleteness: oa.dataCompleteness,
    },
    keyFindings: cleanStrArr(output.keyFindings),
    strengths: cleanArr(output.strengths, cleanScored),
    developmentAreas: cleanArr(output.developmentAreas, cleanScored),
    contradictions: cleanArr(output.contradictions, cleanContradiction),
    rootCauses: cleanArr(output.rootCauses, cleanTitled),
    risks: cleanArr(output.risks, cleanRisk),
    quickWins: cleanArr(output.quickWins, cleanQuickWin),
    priorityActions: cleanArr(output.priorityActions, cleanAction),
    roadmap: {
      thirtyDays: cleanArr(rm.thirtyDays, cleanRoadmapItem),
      ninetyDays: cleanArr(rm.ninetyDays, cleanRoadmapItem),
      sixMonths: cleanArr(rm.sixMonths, cleanRoadmapItem),
      twelveMonths: cleanArr(rm.twelveMonths, cleanRoadmapItem),
    },
    supportNeeds: cleanArr(output.supportNeeds, cleanSupport),
    recommendedKpis: cleanArr(output.recommendedKpis, cleanKpi),
    questionsForManagement: cleanStrArr(output.questionsForManagement),
    dataQualityWarnings: cleanArr(output.dataQualityWarnings, cleanWarning),
    limitations: cleanStrArr(output.limitations),
    humanReviewNotes: cleanString(output.humanReviewNotes),
    disclaimer: cleanString(output.disclaimer),
  };
}

function sanitizeExpertOutput(output, context = {}) {
  if (!isPlainObject(output)) throw _err(CODE_INVALID, 'Çıktı düz JSON nesnesi olmalı.');
  scanSecurity(output);
  const clean = buildCleanOutput(output);
  validateExpertOutput(clean, context);
  return clean;
}

module.exports = {
  validateExpertOutput,
  sanitizeExpertOutput,
  CODE_INVALID,
  CODE_SECURITY,
  CODE_GROUNDING,
  CODE_LIMIT,
};
