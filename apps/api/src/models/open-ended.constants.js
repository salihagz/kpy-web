'use strict';

/**
 * open-ended.constants.js — Açık uçlu soru/yanıt modülü sabitleri (WEB pilot final).
 * models/*.constants.js desenine uygundur; servis/API mantığı içermez.
 */

// Yanıt uzunluğu için mutlak üst sınır (soru bazlı max_length bunu aşamaz; migration CHECK 100–8000).
const OPEN_ENDED_ANSWER_ABS_MAX = 8000;

const OPEN_ENDED_ERROR_CODES = Object.freeze({
  QUESTION_NOT_FOUND: 'OPEN_ENDED_QUESTION_NOT_FOUND',
  TEMPLATE_MISMATCH: 'OPEN_ENDED_QUESTION_TEMPLATE_MISMATCH',
  ANSWER_TOO_LONG: 'OPEN_ENDED_ANSWER_TOO_LONG',
  ANSWER_INVALID: 'OPEN_ENDED_ANSWER_INVALID',
  ASSESSMENT_ARCHIVED: 'ASSESSMENT_ARCHIVED',
  ASSESSMENT_NOT_FOUND: 'ASSESSMENT_NOT_FOUND',
  INVALID_ID: 'INVALID_ASSESSMENT_ID',
  FORBIDDEN: 'FORBIDDEN',
});

module.exports = Object.freeze({
  OPEN_ENDED_ANSWER_ABS_MAX,
  OPEN_ENDED_ERROR_CODES,
});
