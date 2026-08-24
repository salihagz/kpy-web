'use strict';

/**
 * ai-report-output.constants.js — Yapılandırılmış AI rapor çıktısının sözleşme
 * sabitleri (şema sürümü, enum'lar, uzunluk/adet limitleri) — WEB-10A3.
 *
 * Bu dosya SERVİS/DOĞRULAMA mantığı içermez; yalnız sabitleri tek yerde toplar.
 * `models/*.constants.js` desenine uygundur. Confidence seviyeleri mevcut
 * `ai-report.constants.js`'ten YENİDEN KULLANILIR (ikinci kez tanımlanmaz).
 */

const { AI_REPORT_CONFIDENCE_LEVELS } = require('./ai-report.constants');

// Çıktı şema sürümü. Doğrulama yalnız bu sürümü kabul eder.
const AI_REPORT_OUTPUT_SCHEMA_VERSION = '1.0';

// risks[].severity CHECK ile birebir.
const AI_REPORT_RISK_SEVERITIES = Object.freeze(['low', 'medium', 'high']);

// priorityActions[].timeframe geçerli değerleri (kısa/orta vade).
const AI_REPORT_ACTION_TIMEFRAMES = Object.freeze(['short', 'medium']);

// Uzunluk (karakter) ve adet limitleri. Doğrulama servisi bunları zorlar.
const AI_REPORT_LIMITS = Object.freeze({
  executiveSummaryMaxLength: 3000,
  comparisonCommentaryMaxLength: 4000, // sektör araştırması (web) kıyaslama yorumunu uzatır
  itemTitleMaxLength: 200,
  evidenceMaxLength: 1200,             // sektör kaynaklı kanıt metni daha uzun olabilir
  rationaleMaxLength: 1000,
  roadmapItemMaxLength: 500,
  warningMaxLength: 500,
  maxStrengths: 5,
  maxDevelopmentAreas: 5,
  maxRisks: 5,
  maxPriorityActions: 8,
  maxShortTermRoadmapItems: 8,
  maxMediumTermRoadmapItems: 8,
  maxDataQualityWarnings: 15,
});

module.exports = Object.freeze({
  AI_REPORT_OUTPUT_SCHEMA_VERSION,
  AI_REPORT_RISK_SEVERITIES,
  AI_REPORT_ACTION_TIMEFRAMES,
  // Mevcut sabitten yeniden kullanım (aynı değerler ikinci kez tanımlanmaz).
  AI_REPORT_CONFIDENCE_LEVELS,
  AI_REPORT_LIMITS,
});
