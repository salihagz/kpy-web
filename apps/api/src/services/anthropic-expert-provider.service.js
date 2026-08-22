'use strict';

/**
 * anthropic-expert-provider.service.js — Çok-ajanlı uzman analizi için CANLI Claude sağlayıcısı.
 *
 * Sözleşme (ai-expert-provider ile aynı): { name, modelName, generateExpertAnalysis(snapshot, opts) }.
 *
 * TASARIM (grounding güvenliği): Claude YALNIZ nitel içeriği üretir; sağlayıcı dönen çıktıya
 * snapshot'tan AUTORİTE sayısal alanları ENJEKTE eder ve boyut kodlarını FİLTRELER
 * (_enforceGrounding). Böylece skorlar gerçek veriden gelir ve downstream grounding daima geçer.
 * Ham Claude cevabı / API anahtarı / stack ASLA loglanmaz veya döndürülmez.
 *
 * ZAMAN AŞIMI/RETRY: tek mekanizma SDK timeout; maxRetries:0 (client + istek). Tek çağrı.
 */

const { buildExpertAnalysisPrompt } = require('../prompts/kpy-expert-analysis.prompt');
const {
  EXPERT_ANALYSIS_SCHEMA_VERSION,
  CONFIDENCE_LEVELS,
  RISK_SEVERITIES,
  ACTION_TIMEFRAMES,
} = require('../models/ai-expert-analysis.constants');
const { DISCLAIMER } = require('./mock-expert-analysis.service');

const PROVIDER_NAME = 'anthropic';
const DEFAULT_TIMEOUT_MS = 60000;
const DEFAULT_MAX_OUTPUT_TOKENS = 8000;
const NO_RETRIES = 0;
const STRENGTH_MIN_SCORE = 60;
const DEVELOPMENT_MAX_SCORE = 60;
const SAFE_STOP_REASONS = Object.freeze(['end_turn', 'stop_sequence']);

const CODES = Object.freeze({
  CONFIGURATION_REQUIRED: 'AI_EXPERT_PROVIDER_CONFIGURATION_REQUIRED',
  TIMEOUT: 'AI_EXPERT_PROVIDER_TIMEOUT',
  AUTHENTICATION_FAILED: 'AI_EXPERT_PROVIDER_AUTHENTICATION_FAILED',
  RATE_LIMITED: 'AI_EXPERT_PROVIDER_RATE_LIMITED',
  RESPONSE_INVALID: 'AI_EXPERT_PROVIDER_RESPONSE_INVALID',
  RESPONSE_TRUNCATED: 'AI_EXPERT_PROVIDER_RESPONSE_TRUNCATED',
  REFUSED: 'AI_EXPERT_PROVIDER_REFUSED',
  REQUEST_FAILED: 'AI_EXPERT_PROVIDER_REQUEST_FAILED',
});
const SAFE_MESSAGES = Object.freeze({
  [CODES.TIMEOUT]: 'Uzman analizi sağlayıcısı yanıt vermedi (zaman aşımı).',
  [CODES.AUTHENTICATION_FAILED]: 'Uzman analizi sağlayıcısı kimlik doğrulaması başarısız.',
  [CODES.RATE_LIMITED]: 'Uzman analizi sağlayıcısı istek sınırına ulaşıldı.',
  [CODES.RESPONSE_INVALID]: 'Uzman analizi sağlayıcısı geçersiz/beklenmeyen bir yanıt döndürdü.',
  [CODES.RESPONSE_TRUNCATED]: 'Uzman analizi yanıtı çıktı sınırında kesildi (max_tokens).',
  [CODES.REFUSED]: 'Uzman analizi sağlayıcısı isteği reddetti.',
  [CODES.REQUEST_FAILED]: 'Uzman analizi sağlayıcısına yapılan istek başarısız oldu.',
});
function _err(code) { const e = new Error(SAFE_MESSAGES[code] || 'Uzman analizi sağlayıcısı hatası.'); e.code = code; return e; }
function _isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function _positiveIntOr(value, fallback) { const n = Number.parseInt(value, 10); return Number.isFinite(n) && n > 0 ? n : fallback; }
function _num(v) { return typeof v === 'number' && Number.isFinite(v) ? v : null; }
function _str(v) { return typeof v === 'string' ? v : ''; }
function _arr(v) { return Array.isArray(v) ? v : []; }
function _strList(v) { return _arr(v).filter((x) => typeof x === 'string' && x.trim().length > 0); }

function _defaultCreateClient({ apiKey, timeoutMs }) {
  // eslint-disable-next-line global-require
  const SDK = require('@anthropic-ai/sdk');
  const Anthropic = SDK.Anthropic || SDK.default || SDK;
  return new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: NO_RETRIES });
}

function _looksLikeTimeout(err) {
  if (!err) return false;
  const name = typeof err.name === 'string' ? err.name : '';
  const code = typeof err.code === 'string' ? err.code : '';
  return name === 'APIConnectionTimeoutError' || name === 'APIUserAbortError'
    || name === 'AbortError' || name === 'TimeoutError' || code === 'ETIMEDOUT';
}
function _mapProviderError(err) {
  if (err && typeof err.code === 'string' && err.code.startsWith('AI_EXPERT_PROVIDER_')) return err;
  if (_looksLikeTimeout(err)) return _err(CODES.TIMEOUT);
  const status = err && typeof err.status === 'number' ? err.status : null;
  if (status === 401 || status === 403) return _err(CODES.AUTHENTICATION_FAILED);
  if (status === 429) return _err(CODES.RATE_LIMITED);
  if (status === 400) return _err(CODES.RESPONSE_INVALID);
  if (status !== null && status >= 500 && status <= 599) return _err(CODES.REQUEST_FAILED);
  return _err(CODES.REQUEST_FAILED);
}

// Uzman şeması Structured Outputs grammar sınırını aştığından, çıktı prompt ile JSON olarak
// istenir ve buradan ESNEK biçimde ayrıştırılır (```json``` çiti + ilk '{'…son '}').
function _extractJson(text) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s === -1 || e === -1 || e <= s) return null;
  return t.slice(s, e + 1);
}
function _parseJsonResponse(response) {
  if (!_isPlainObject(response)) throw _err(CODES.RESPONSE_INVALID);
  const stopReason = typeof response.stop_reason === 'string' ? response.stop_reason : null;
  if (stopReason === 'refusal') throw _err(CODES.REFUSED);
  if (stopReason === 'max_tokens') throw _err(CODES.RESPONSE_TRUNCATED);
  const content = response.content;
  if (!Array.isArray(content) || content.length === 0) throw _err(CODES.RESPONSE_INVALID);
  const textBlock = content.find((b) => _isPlainObject(b) && b.type === 'text' && typeof b.text === 'string');
  if (!textBlock || textBlock.text.trim().length === 0) throw _err(CODES.RESPONSE_INVALID);
  const jsonStr = _extractJson(textBlock.text);
  if (!jsonStr) throw _err(CODES.RESPONSE_INVALID);
  let parsed;
  try { parsed = JSON.parse(jsonStr); } catch (_e) { throw _err(CODES.RESPONSE_INVALID); }
  if (!_isPlainObject(parsed)) throw _err(CODES.RESPONSE_INVALID);
  return parsed;
}

// Claude'un nitel çıktısına snapshot'tan otorite sayısal alanları enjekte eder ve boyut
// kodlarını filtreler → grounding daima geçer. Boş/başlıksız öğeler elenir.
function _enforceGrounding(out, snapshot) {
  const snap = _isPlainObject(snapshot) ? snapshot : {};
  const overall = _isPlainObject(snap.overall) ? snap.overall : {};
  const dims = _arr(snap.dimensions);
  const codes = new Set();
  const scoreByCode = {};
  dims.forEach((d) => {
    if (d && typeof d.code === 'string') { codes.add(d.code); if (_num(d.score) !== null) scoreByCode[d.code] = d.score; }
  });
  const s100 = _num(overall.scoreOutOf100);
  const s5 = s100 === null ? null : Math.round((s100 / 20) * 100) / 100;
  const titled = (it) => _isPlainObject(it) && typeof it.title === 'string' && it.title.trim().length > 0;

  const strengths = _arr(out.strengths)
    .filter((it) => titled(it) && codes.has(it.dimensionCode) && scoreByCode[it.dimensionCode] >= STRENGTH_MIN_SCORE)
    .map((it) => ({ title: _str(it.title), evidence: _str(it.evidence), dimensionCode: it.dimensionCode, score: scoreByCode[it.dimensionCode] }));
  const developmentAreas = _arr(out.developmentAreas)
    .filter((it) => titled(it) && codes.has(it.dimensionCode) && scoreByCode[it.dimensionCode] < DEVELOPMENT_MAX_SCORE)
    .map((it) => ({ title: _str(it.title), evidence: _str(it.evidence), dimensionCode: it.dimensionCode, score: scoreByCode[it.dimensionCode] }));
  const contradictions = _arr(out.contradictions)
    .filter((it) => titled(it) && codes.has(it.dimensionCode))
    .map((it) => ({ title: _str(it.title), detail: _str(it.detail), dimensionCode: it.dimensionCode, numericScore: _num(scoreByCode[it.dimensionCode]) === null ? 0 : scoreByCode[it.dimensionCode] }));
  const rootCauses = _arr(out.rootCauses).filter(titled)
    .map((it) => ({ title: _str(it.title), detail: _str(it.detail), dimensionCode: codes.has(it.dimensionCode) ? it.dimensionCode : null }));
  const risks = _arr(out.risks).filter((it) => titled(it) && RISK_SEVERITIES.includes(it.severity))
    .map((it) => ({ title: _str(it.title), severity: it.severity, detail: _str(it.detail) }));
  const quickWins = _arr(out.quickWins).filter(titled).map((it) => ({ title: _str(it.title), detail: _str(it.detail) }));
  const priorityActions = _arr(out.priorityActions).filter(titled).map((it, i) => ({
    title: _str(it.title),
    priority: Number.isInteger(it.priority) && it.priority > 0 ? it.priority : i + 1,
    timeframe: ACTION_TIMEFRAMES.includes(it.timeframe) ? it.timeframe : 'short',
    rationale: _str(it.rationale),
    relatedDimensionCodes: _arr(it.relatedDimensionCodes).filter((c) => codes.has(c)),
  }));
  const supportNeeds = _arr(out.supportNeeds).filter(titled).map((it) => ({ title: _str(it.title), detail: _str(it.detail) }));
  const recommendedKpis = _arr(out.recommendedKpis).filter((it) => _isPlainObject(it) && typeof it.name === 'string' && it.name.trim())
    .map((it) => ({ name: _str(it.name), dimensionCode: codes.has(it.dimensionCode) ? it.dimensionCode : null }));
  const phase = (v) => _arr(v).map((it, i) => ({ order: Number.isInteger(it.order) && it.order > 0 ? it.order : i + 1, action: _str(_isPlainObject(it) ? it.action : '') })).filter((x) => x.action.trim());
  const rm = _isPlainObject(out.roadmap) ? out.roadmap : {};

  return {
    schemaVersion: EXPERT_ANALYSIS_SCHEMA_VERSION,
    analysisType: typeof snap.analysisType === 'string' ? snap.analysisType : 'detailed_performance',
    executiveSummary: _str(out.executiveSummary),
    overallAssessment: {
      scoreOutOf100: s100,
      scoreOutOf5: s5,
      maturityLevel: overall.maturityLevel === undefined ? null : overall.maturityLevel,
      confidenceLevel: CONFIDENCE_LEVELS.includes(out.confidenceLevel) ? out.confidenceLevel : 'medium',
      dataCompleteness: _num(overall.criteriaCompletionPct) === null ? 0 : overall.criteriaCompletionPct,
    },
    keyFindings: _strList(out.keyFindings),
    strengths, developmentAreas, contradictions, rootCauses, risks, quickWins,
    priorityActions, supportNeeds, recommendedKpis,
    questionsForManagement: _strList(out.questionsForManagement),
    roadmap: { thirtyDays: phase(rm.thirtyDays), ninetyDays: phase(rm.ninetyDays), sixMonths: phase(rm.sixMonths), twelveMonths: phase(rm.twelveMonths) },
    dataQualityWarnings: _arr(snap.dataQualityWarnings),
    limitations: _strList(out.limitations),
    humanReviewNotes: '',
    disclaimer: DISCLAIMER,
  };
}

function createAnthropicExpertProvider(options = {}) {
  const apiKey = options.apiKey ? String(options.apiKey) : '';
  const modelName = options.modelName ? String(options.modelName).trim() : '';
  if (!apiKey || !modelName) {
    const e = new Error('anthropic uzman sağlayıcısı için apiKey ve modelName zorunludur.');
    e.code = CODES.CONFIGURATION_REQUIRED;
    throw e;
  }
  const timeoutMs = _positiveIntOr(options.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxOutputTokens = _positiveIntOr(options.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS);
  const createClient = typeof options.createClient === 'function' ? options.createClient : _defaultCreateClient;

  return {
    name: PROVIDER_NAME,
    modelName,
    async generateExpertAnalysis(snapshot, generationOptions = {}) {
      const prompt = buildExpertAnalysisPrompt(snapshot, { promptVersion: generationOptions.promptVersion });
      // NOT: Structured Outputs (output_config) KULLANILMAZ — uzman şeması grammar sınırını aşıyor.
      // JSON prompt ile istenir; esnek parse + _enforceGrounding + downstream validation güvenceyi sağlar.
      const request = {
        model: modelName,
        max_tokens: maxOutputTokens,
        system: prompt.system,
        messages: [{ role: 'user', content: prompt.user }],
      };
      const client = createClient({ apiKey, timeoutMs, maxOutputTokens });
      let response;
      try {
        response = await client.messages.create(request, { maxRetries: NO_RETRIES });
      } catch (err) {
        throw _mapProviderError(err);
      }
      const parsed = _parseJsonResponse(response);
      // Sayısal grounding'i snapshot'tan enforce et (skorlar/koder gerçek veriden).
      return _enforceGrounding(parsed, snapshot);
    },
  };
}

module.exports = {
  createAnthropicExpertProvider,
  AI_EXPERT_PROVIDER_ERROR_CODES: CODES,
  _enforceGrounding, // test görünürlüğü
};
