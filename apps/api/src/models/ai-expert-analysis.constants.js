'use strict';

/**
 * ai-expert-analysis.constants.js — Çok-ajanlı YZ uzman analizi sözleşme sabitleri (§4,§5,§8).
 *
 * Yalnız sabitleri toplar; servis/doğrulama mantığı içermez. Değerler migration 009'daki
 * CHECK constraint'leri ile BİREBİR senkron olmalıdır.
 */

// Çıktı şema sürümü. Doğrulama yalnız bu sürümü kabul eder. (Eski AI rapor 1.0'dan AYRI.)
const EXPERT_ANALYSIS_SCHEMA_VERSION = '1.0';

// Prompt sürümü (izlenebilirlik).
const EXPERT_ANALYSIS_PROMPT_VERSION = 'kpy-expert-v1';

// Varsayılan sağlayıcı (API key yoksa mock; canlı Anthropic yalnız yapılandırılırsa).
const EXPERT_ANALYSIS_DEFAULT_PROVIDER = 'mock';

// Analiz türleri (§5) — migration CHECK ile senkron.
const ANALYSIS_TYPES = Object.freeze([
  'quick_executive',
  'detailed_performance',
  'root_cause',
  'risk',
  'improvement_roadmap',
  'management_decision',
]);

// Türe göre maliyet politikası (§6). quick → 1 provider çağrısı; diğerleri detailed → ≤3.
const ANALYSIS_TYPE_TIER = Object.freeze({
  quick_executive: 'quick',
  detailed_performance: 'detailed',
  root_cause: 'detailed',
  risk: 'detailed',
  improvement_roadmap: 'detailed',
  management_decision: 'detailed',
});

// Mantıksal uzman ajan kodları (§6) — migration CHECK ile senkron. display_order ile aynı sıra.
const AGENT_CODES = Object.freeze([
  'data_quality',
  'performance',
  'root_cause',
  'risk_priority',
  'improvement_roadmap',
  'report_synthesis',
]);

// Çalıştırma ve adım statüleri — migration CHECK ile senkron.
const RUN_STATUSES = Object.freeze(['queued', 'running', 'completed', 'failed']);
const STEP_STATUSES = Object.freeze(['queued', 'running', 'completed', 'failed']);

// Olgunluk seviyeleri (Türkçe) — dual-score ile aynı sözlük.
const MATURITY_LEVELS = Object.freeze(['Başlangıç', 'Gelişmekte', 'Tanımlı', 'Yönetilen', 'Optimize']);

// Güven / severity / timeframe enum'ları.
const CONFIDENCE_LEVELS = Object.freeze(['low', 'medium', 'high']);
const RISK_SEVERITIES = Object.freeze(['low', 'medium', 'high']);
const ACTION_TIMEFRAMES = Object.freeze(['immediate', 'short', 'medium', 'long']);

// Uzunluk / adet limitleri. Doğrulama servisi bunları zorlar.
const LIMITS = Object.freeze({
  userInstructionMaxLength: 2000,
  executiveSummaryMaxLength: 3000,
  textFieldMaxLength: 2000,
  itemTitleMaxLength: 240,
  longTextMaxLength: 2000,
  maxKeyFindings: 12,
  maxStrengths: 8,
  maxDevelopmentAreas: 8,
  maxContradictions: 8,
  maxRootCauses: 10,
  maxRisks: 10,
  maxQuickWins: 10,
  maxPriorityActions: 12,
  maxRoadmapItemsPerPhase: 10,
  maxSupportNeeds: 10,
  maxRecommendedKpis: 15,
  maxQuestionsForManagement: 12,
  maxDataQualityWarnings: 20,
  maxLimitations: 15,
});

// GÜVENLİ domain hata kodları.
const EXPERT_ERROR_CODES = Object.freeze({
  INVALID_ID: 'EXPERT_ANALYSIS_INVALID_ID',
  ASSESSMENT_NOT_FOUND: 'EXPERT_ANALYSIS_ASSESSMENT_NOT_FOUND',
  ASSESSMENT_ARCHIVED: 'EXPERT_ANALYSIS_ASSESSMENT_ARCHIVED',
  FORBIDDEN: 'EXPERT_ANALYSIS_FORBIDDEN',
  INVALID_BODY: 'EXPERT_ANALYSIS_INVALID_BODY',
  INVALID_ANALYSIS_TYPE: 'EXPERT_ANALYSIS_INVALID_TYPE',
  INSTRUCTION_TOO_LONG: 'EXPERT_ANALYSIS_INSTRUCTION_TOO_LONG',
  NOT_FOUND: 'EXPERT_ANALYSIS_RUN_NOT_FOUND',
  GENERATION_FAILED: 'EXPERT_ANALYSIS_GENERATION_FAILED',
  PROVIDER_UNAVAILABLE: 'EXPERT_ANALYSIS_PROVIDER_UNAVAILABLE',
  CONFIGURATION_REQUIRED: 'EXPERT_ANALYSIS_CONFIGURATION_REQUIRED',
  OUTPUT_INVALID: 'EXPERT_ANALYSIS_OUTPUT_INVALID',
  NOT_COMPLETED: 'EXPERT_ANALYSIS_NOT_COMPLETED',
});

// Audit aksiyonları (güvenli metadata ile).
const EXPERT_AUDIT_ACTIONS = Object.freeze({
  RUN_CREATED: 'expert_analysis_run_created',
  RUN_COMPLETED: 'expert_analysis_run_completed',
  RUN_FAILED: 'expert_analysis_run_failed',
  REPORT_CREATED: 'expert_analysis_report_created',
});

module.exports = Object.freeze({
  EXPERT_ANALYSIS_SCHEMA_VERSION,
  EXPERT_ANALYSIS_PROMPT_VERSION,
  EXPERT_ANALYSIS_DEFAULT_PROVIDER,
  ANALYSIS_TYPES,
  ANALYSIS_TYPE_TIER,
  AGENT_CODES,
  RUN_STATUSES,
  STEP_STATUSES,
  MATURITY_LEVELS,
  CONFIDENCE_LEVELS,
  RISK_SEVERITIES,
  ACTION_TIMEFRAMES,
  LIMITS,
  EXPERT_ERROR_CODES,
  EXPERT_AUDIT_ACTIONS,
});
