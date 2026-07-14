'use strict';

/**
 * anthropic-ai-report-smoke.js — Claude AI rapor smoke testi (WEB-10B2A).
 *
 * İKİ MOD:
 *   --offline  (npm run smoke:anthropic-report:offline)
 *     * Sentetik fixture + MOCK sağlayıcı kullanır.
 *     * Ağ çağrısı YAPMAZ, API anahtarı İSTEMEZ.
 *     * sanitize/validate/grounding + kalite değerlendirme motorunu çalıştırır.
 *   --live     (npm run smoke:anthropic-report)
 *     * AI_PROVIDER=anthropic + AI_API_KEY + AI_MODEL gerektirir.
 *     * Env eksikse ağ çağrısı YAPMADAN güvenli kodla (ANTHROPIC_SMOKE_CONFIGURATION_REQUIRED) çıkar.
 *     * Otomatik retry YAPMAZ; tek sağlayıcı çağrısı yapar.
 *     * NOT: WEB-10B2A aşamasında CANLI mod ÇALIŞTIRILMAZ.
 *
 * LOG GÜVENLİĞİ — yalnız şu güvenli özet alanları yazılır:
 *   mode, provider, model, schemaValid, validationValid, groundingValid, confidenceLevel,
 *   strengthCount, developmentAreaCount, riskCount, actionCount, qualityScore, threshold, result.
 * ASLA yazılmaz: API key, tam/parça prompt, system/user mesajı, tam input fixture, tam AI output,
 *   request header, request id, stack trace, environment değerleri, firma notlarının tam metni.
 */

require('dotenv').config();

const { createAiProvider } = require('../apps/api/src/services/ai-provider.service');
const { sanitizeReportOutput } = require('../apps/api/src/services/ai-report-validation.service');
const { getSmokeFixtureInput } = require('./fixtures/anthropic-report-smoke-input');
const { evaluateAiReportQuality, THRESHOLD } = require('./lib/evaluate-ai-report-quality');

const RESULT_CONFIG_REQUIRED = 'ANTHROPIC_SMOKE_CONFIGURATION_REQUIRED';

function defaultLog(msg) {
  process.stdout.write(`[anthropic-smoke] ${msg}\n`);
}

// ── Değerlendirme context'i (sentetik fixture'dan türetilir) ─────────────────────
function buildEvaluationContext(snapshot) {
  const dimensions = Array.isArray(snapshot.dimensions) ? snapshot.dimensions : [];
  const dimensionCodes = dimensions.map((d) => d.code);
  const dimensionScores = Object.fromEntries(dimensions.map((d) => [d.code, d.score]));
  const comparison = snapshot.comparison && typeof snapshot.comparison === 'object' ? snapshot.comparison : {};
  return {
    dimensionCodes,
    dimensionScores,
    sampleCount: typeof comparison.sampleCount === 'number' ? comparison.sampleCount : null,
    dataQualityWarnings: Array.isArray(snapshot.dataQualityWarnings) ? snapshot.dataQualityWarnings : [],
    inputSnapshot: snapshot,
  };
}

// ── Güvenli özet satırlarını yaz ─────────────────────────────────────────────────
function logSummary(log, s) {
  log(`mode=${s.mode}`);
  log(`provider=${s.provider} model=${s.model}`);
  log(`schemaValid=${s.schemaValid} validationValid=${s.validationValid} groundingValid=${s.groundingValid}`);
  log(`confidence=${s.confidenceLevel}`);
  log(`strengths=${s.strengthCount} developmentAreas=${s.developmentAreaCount} risks=${s.riskCount} actions=${s.actionCount}`);
  log(`qualityScore=${s.qualityScore}/${s.maxScore} threshold=${s.threshold}`);
  log(`result=${s.result}`);
}

// ── OFFLINE MOD ──────────────────────────────────────────────────────────────────
async function runOffline({ logger } = {}) {
  const log = logger || defaultLog;

  const snapshot = getSmokeFixtureInput();
  const context = buildEvaluationContext(snapshot);

  // Mock sağlayıcı: API anahtarı GEREKMEZ, ağ çağrısı YOK.
  const provider = createAiProvider({ provider: 'mock' });

  const raw = await provider.generateStructuredReport(snapshot);

  let clean = null;
  let schemaValid = false;
  let validationValid = false;
  try {
    clean = sanitizeReportOutput(raw, context);
    schemaValid = true;
    validationValid = true;
  } catch (e) {
    // Ham içerik loglanmaz; yalnız güvenli domain kodu.
    log(`validation-failed code=${e && e.code ? e.code : 'UNKNOWN'}`);
  }

  const reportForQuality = clean || raw;
  const quality = evaluateAiReportQuality(reportForQuality, context);
  const groundingValid = !quality.issues.some((i) => i.section === 'grounding');

  const summary = {
    mode: 'offline',
    provider: provider.name,
    model: provider.modelName,
    schemaValid,
    validationValid,
    groundingValid,
    confidenceLevel: reportForQuality && reportForQuality.confidenceLevel ? reportForQuality.confidenceLevel : 'unknown',
    strengthCount: Array.isArray(reportForQuality.strengths) ? reportForQuality.strengths.length : 0,
    developmentAreaCount: Array.isArray(reportForQuality.developmentAreas) ? reportForQuality.developmentAreas.length : 0,
    riskCount: Array.isArray(reportForQuality.risks) ? reportForQuality.risks.length : 0,
    actionCount: Array.isArray(reportForQuality.priorityActions) ? reportForQuality.priorityActions.length : 0,
    qualityScore: quality.score,
    maxScore: quality.maxScore,
    threshold: quality.threshold,
    result: quality.passed ? 'PASS' : 'FAIL',
  };

  logSummary(log, summary);
  return summary;
}

// ── LIVE MOD (bu aşamada çalıştırılmaz) ───────────────────────────────────────────
async function runLive({ logger } = {}) {
  const log = logger || defaultLog;

  const provider = String(process.env.AI_PROVIDER || '').toLowerCase().trim();
  const hasKey = Boolean(process.env.AI_API_KEY);
  const hasModel = Boolean(process.env.AI_MODEL);

  // Env eksikse: HİÇBİR sağlayıcı oluşturulmaz, HİÇBİR ağ çağrısı yapılmaz.
  if (provider !== 'anthropic' || !hasKey || !hasModel) {
    log(`result=${RESULT_CONFIG_REQUIRED}`);
    return { mode: 'live', result: RESULT_CONFIG_REQUIRED, networkCalled: false };
  }

  const snapshot = getSmokeFixtureInput();
  const context = buildEvaluationContext(snapshot);

  let providerObj;
  try {
    providerObj = createAiProvider({ provider: 'anthropic' });
  } catch (e) {
    log(`provider-init-failed code=${e && e.code ? e.code : 'UNKNOWN'}`);
    return { mode: 'live', result: 'FAIL', code: e && e.code ? e.code : 'UNKNOWN' };
  }

  let raw;
  try {
    // TEK çağrı; otomatik retry YOK.
    raw = await providerObj.generateStructuredReport(snapshot, {});
  } catch (e) {
    log(`generation-failed code=${e && e.code ? e.code : 'UNKNOWN'}`);
    return { mode: 'live', result: 'FAIL', code: e && e.code ? e.code : 'UNKNOWN' };
  }

  let clean = null;
  let schemaValid = false;
  let validationValid = false;
  try {
    clean = sanitizeReportOutput(raw, context);
    schemaValid = true;
    validationValid = true;
  } catch (e) {
    log(`validation-failed code=${e && e.code ? e.code : 'UNKNOWN'}`);
  }

  const reportForQuality = clean || raw || {};
  const quality = evaluateAiReportQuality(reportForQuality, context);
  const groundingValid = !quality.issues.some((i) => i.section === 'grounding');

  const summary = {
    mode: 'live',
    provider: providerObj.name,
    model: providerObj.modelName,
    schemaValid,
    validationValid,
    groundingValid,
    confidenceLevel: reportForQuality.confidenceLevel || 'unknown',
    strengthCount: Array.isArray(reportForQuality.strengths) ? reportForQuality.strengths.length : 0,
    developmentAreaCount: Array.isArray(reportForQuality.developmentAreas) ? reportForQuality.developmentAreas.length : 0,
    riskCount: Array.isArray(reportForQuality.risks) ? reportForQuality.risks.length : 0,
    actionCount: Array.isArray(reportForQuality.priorityActions) ? reportForQuality.priorityActions.length : 0,
    qualityScore: quality.score,
    maxScore: quality.maxScore,
    threshold: quality.threshold,
    result: quality.passed ? 'PASS' : 'FAIL',
  };
  logSummary(log, summary);
  return summary;
}

// ── CLI ───────────────────────────────────────────────────────────────────────
function parseMode(argv) {
  if (argv.includes('--offline')) return 'offline';
  if (argv.includes('--live')) return 'live';
  return 'offline'; // varsayılan güvenli mod
}

async function main() {
  const mode = parseMode(process.argv.slice(2));
  if (mode === 'live') {
    const r = await runLive({});
    // Env eksik → güvenli çıkış (kod 0); ağ çağrısı yapılmadı.
    if (r.result === RESULT_CONFIG_REQUIRED) return 0;
    return r.result === 'PASS' ? 0 : 1;
  }
  const r = await runOffline({});
  return r.result === 'PASS' ? 0 : 1;
}

if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch(() => {
      // Ham hata içeriği loglanmaz.
      defaultLog('unexpected-error; exiting code=1');
      process.exit(1);
    });
}

module.exports = {
  runOffline,
  runLive,
  buildEvaluationContext,
  parseMode,
  RESULT_CONFIG_REQUIRED,
  THRESHOLD,
};
