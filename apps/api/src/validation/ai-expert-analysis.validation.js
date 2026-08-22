'use strict';

/**
 * ai-expert-analysis.validation.js — Uzman analizi istek gövdesi doğrulama (§5,§7).
 *
 * POST gövdesi YALNIZ { analysisType, userInstruction? } içerebilir. Frontend'den provider/
 * model/apiKey/prompt/snapshot/status/requestedBy GÖNDERİLEMEZ (bilinmeyen alan reddedilir).
 *
 * userInstruction GÜVENİLMEYEN veridir: uzunluk sınırlanır, kontrol karakteri temizlenir,
 * prompt injection olarak ÇALIŞTIRILMAZ (prompt oluşturucu onu ayrı veri bloğunda taşır),
 * ve TAM METNİ audit log'a yazılmaz (yalnız uzunluk/var-yok metadata).
 */

const { ANALYSIS_TYPES, EXPERT_ERROR_CODES, LIMITS } = require('../models/ai-expert-analysis.constants');

const CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

function _fail(code, error) { return { ok: false, code, error }; }

function parseCreateRunBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return _fail(EXPERT_ERROR_CODES.INVALID_BODY, 'İstek gövdesi bir nesne olmalı.');
  }
  const allowed = new Set(['analysisType', 'userInstruction']);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return _fail(EXPERT_ERROR_CODES.INVALID_BODY, `İzin verilmeyen alan: ${key}`);
  }

  const analysisType = body.analysisType;
  if (typeof analysisType !== 'string' || !ANALYSIS_TYPES.includes(analysisType)) {
    return _fail(EXPERT_ERROR_CODES.INVALID_ANALYSIS_TYPE, 'Geçersiz analiz türü.');
  }

  let userInstruction = null;
  if (body.userInstruction !== undefined && body.userInstruction !== null) {
    if (typeof body.userInstruction !== 'string') {
      return _fail(EXPERT_ERROR_CODES.INVALID_BODY, 'userInstruction metin olmalı.');
    }
    // Kontrol karakterlerini temizle (null byte vb.), sonra uzunluk kontrolü.
    const cleaned = body.userInstruction.replace(CONTROL_RE, '').trim();
    if (cleaned.length > LIMITS.userInstructionMaxLength) {
      return _fail(EXPERT_ERROR_CODES.INSTRUCTION_TOO_LONG,
        `Ek talimat en fazla ${LIMITS.userInstructionMaxLength} karakter olabilir.`);
    }
    userInstruction = cleaned.length > 0 ? cleaned : null;
  }

  return { ok: true, analysisType, userInstruction };
}

module.exports = { parseCreateRunBody };
