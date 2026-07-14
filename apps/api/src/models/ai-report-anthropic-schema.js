'use strict';

/**
 * ai-report-anthropic-schema.js — Claude (Anthropic) Structured Outputs için UYUMLU,
 * SADE JSON Schema üreticisi (WEB-10B1).
 *
 * İki katmanlı doğrulama yaklaşımının 1. katmanıdır:
 *   1) Buradaki SADE şema Anthropic'e `output_config.format` içinde gönderilir. Yalnız
 *      Structured Outputs'un desteklediği anahtar sözcükleri kullanır.
 *   2) Dönen çıktı, mevcut TAM doğrulama katmanından geçer (ai-report-validation.service:
 *      sanitizeReportOutput + validateReportOutput + grounding). Uzunluk/adet/skor aralığı
 *      gibi kurallar ORADA zorlanır.
 *
 * Bu nedenle aşağıdaki desteklenmeyen JSON Schema anahtarları buraya BİLİNÇLİ olarak
 * KONMAZ (Structured Outputs tarafından doğrudan desteklenmez / şema derlemesini bozar):
 *   minimum, maximum, multipleOf, minLength, maxLength, minItems, maxItems, pattern.
 *
 * Yapı kuralları (§6):
 *   * type: object, tüm object'lerde additionalProperties: false
 *   * tüm zorunlu alanlar `required` içinde açıkça listelenir
 *   * enum değerleri constants dosyalarından türetilir (ikinci kez tanımlanmaz)
 *   * schemaVersion sabit (const) değerdir
 *
 * `buildAnthropicReportSchema()` her çağrıda TAZE (paylaşılmayan) bir nesne döndürür;
 * böylece çağıran taraf döndürülen nesneyi değiştirse bile bir sonraki çağrı etkilenmez
 * ve sabit bir referans mutate edilmez.
 */

const {
  AI_REPORT_OUTPUT_SCHEMA_VERSION,
  AI_REPORT_RISK_SEVERITIES,
  AI_REPORT_ACTION_TIMEFRAMES,
  AI_REPORT_CONFIDENCE_LEVELS,
} = require('./ai-report-output.constants');

// Sağlayıcı şemasının sürümü = çıktı sözleşmesi şema sürümü (tek kaynak).
const ANTHROPIC_REPORT_SCHEMA_VERSION = AI_REPORT_OUTPUT_SCHEMA_VERSION;

function _string() {
  return { type: 'string' };
}

// title/evidence/dimensionCode/score taşıyan puanlı öğe (strengths / developmentAreas).
function _scoredItemSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'evidence', 'dimensionCode', 'score'],
    properties: {
      title: _string(),
      evidence: _string(),
      dimensionCode: _string(),
      // Aralık (0–100) TAM doğrulamada zorlanır; sağlayıcı şemasında minimum/maximum YOK.
      score: { type: 'number' },
    },
  };
}

function _riskItemSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'severity', 'evidence'],
    properties: {
      title: _string(),
      severity: { type: 'string', enum: [...AI_REPORT_RISK_SEVERITIES] },
      evidence: _string(),
    },
  };
}

function _priorityActionSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'priority', 'timeframe', 'rationale', 'relatedDimensionCodes'],
    properties: {
      title: _string(),
      // Pozitiflik/sıra TAM doğrulamada zorlanır; minimum YOK.
      priority: { type: 'integer' },
      timeframe: { type: 'string', enum: [...AI_REPORT_ACTION_TIMEFRAMES] },
      rationale: _string(),
      relatedDimensionCodes: { type: 'array', items: _string() },
    },
  };
}

function _roadmapItemSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['order', 'action'],
    properties: {
      order: { type: 'integer' },
      action: _string(),
    },
  };
}

function _warningItemSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['code', 'message'],
    properties: {
      code: _string(),
      message: _string(),
    },
  };
}

/**
 * Anthropic Structured Outputs'a gönderilecek sade rapor şeması. Her çağrıda taze nesne.
 */
function buildAnthropicReportSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'schemaVersion',
      'executiveSummary',
      'strengths',
      'developmentAreas',
      'risks',
      'priorityActions',
      'comparisonCommentary',
      'shortTermRoadmap',
      'mediumTermRoadmap',
      'dataQualityWarnings',
      'confidenceLevel',
      'disclaimer',
    ],
    properties: {
      schemaVersion: { type: 'string', const: ANTHROPIC_REPORT_SCHEMA_VERSION },
      executiveSummary: _string(),
      strengths: { type: 'array', items: _scoredItemSchema() },
      developmentAreas: { type: 'array', items: _scoredItemSchema() },
      risks: { type: 'array', items: _riskItemSchema() },
      priorityActions: { type: 'array', items: _priorityActionSchema() },
      comparisonCommentary: _string(),
      shortTermRoadmap: { type: 'array', items: _roadmapItemSchema() },
      mediumTermRoadmap: { type: 'array', items: _roadmapItemSchema() },
      dataQualityWarnings: { type: 'array', items: _warningItemSchema() },
      confidenceLevel: { type: 'string', enum: [...AI_REPORT_CONFIDENCE_LEVELS] },
      disclaimer: _string(),
    },
  };
}

module.exports = {
  buildAnthropicReportSchema,
  ANTHROPIC_REPORT_SCHEMA_VERSION,
};
