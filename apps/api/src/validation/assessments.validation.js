'use strict';

/**
 * assessments.validation.js — Değerlendirme (oturum) ve skor giriş doğrulaması.
 *
 * Saf fonksiyonlar; DB erişimi yok. score_type'a uygun alan seçimi ve min/max
 * aralık doğrulaması SERVİS katmanında (kritere erişim gerektiği için) yapılır;
 * burada yalnız biçimsel/tip doğrulaması yer alır.
 */

const { ASSESSMENT_STATUSES, DEFAULT_ASSESSMENT_STATUS } = require('../models/assessment.constants');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const NOTES_MAX = 4000;
const TEXT_MAX = 4000;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function validateAssessmentId(value) {
  if (!isUuid(value)) return 'Geçersiz değerlendirme kimliği formatı.';
  return null;
}

function _validateOptionalText(value, max) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const t = value.trim();
  if (t.length === 0) return { ok: true, value: null };
  if (t.length > max) return { ok: false };
  return { ok: true, value: t };
}

function validateCreateAssessment(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  if (!isUuid(input.companyId)) {
    errors.push({ field: 'companyId', error: 'Geçerli bir firma kimliği zorunludur.' });
  }

  if (!isUuid(input.templateId)) {
    errors.push({ field: 'templateId', error: 'Geçerli bir şablon kimliği zorunludur.' });
  }

  if (input.visitId !== undefined && input.visitId !== null && input.visitId !== '') {
    if (!isUuid(input.visitId)) {
      errors.push({ field: 'visitId', error: 'Geçersiz ziyaret kimliği.' });
    }
  }

  const status = (input.assessmentStatus === undefined || input.assessmentStatus === null || input.assessmentStatus === '')
    ? DEFAULT_ASSESSMENT_STATUS : input.assessmentStatus;
  if (!ASSESSMENT_STATUSES.includes(status)) {
    errors.push({ field: 'assessmentStatus', error: 'Geçersiz değerlendirme durumu.' });
  }

  if (input.assessedBy !== undefined && input.assessedBy !== null && input.assessedBy !== '') {
    if (!isUuid(input.assessedBy)) {
      errors.push({ field: 'assessedBy', error: 'Geçersiz değerlendiren kullanıcı kimliği.' });
    }
  }

  if (!_validateOptionalText(input.notes, NOTES_MAX).ok) {
    errors.push({ field: 'notes', error: `Notlar en fazla ${NOTES_MAX} karakter olabilir.` });
  }

  return errors;
}

function validateUpdateAssessment(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  if ('visitId' in input && input.visitId !== null && input.visitId !== '') {
    if (!isUuid(input.visitId)) {
      errors.push({ field: 'visitId', error: 'Geçersiz ziyaret kimliği.' });
    }
  }

  if ('assessmentStatus' in input && !ASSESSMENT_STATUSES.includes(input.assessmentStatus)) {
    errors.push({ field: 'assessmentStatus', error: 'Geçersiz değerlendirme durumu.' });
  }

  if ('assessedBy' in input && input.assessedBy !== null && input.assessedBy !== '') {
    if (!isUuid(input.assessedBy)) {
      errors.push({ field: 'assessedBy', error: 'Geçersiz değerlendiren kullanıcı kimliği.' });
    }
  }

  if ('notes' in input && !_validateOptionalText(input.notes, NOTES_MAX).ok) {
    errors.push({ field: 'notes', error: `Notlar en fazla ${NOTES_MAX} karakter olabilir.` });
  }

  return errors;
}

function validateAssessmentFilters(query) {
  const errors = [];
  const filters = { limit: DEFAULT_LIMIT, offset: 0 };
  const q = query || {};

  if (q.companyId !== undefined) {
    if (!isUuid(q.companyId)) {
      errors.push({ field: 'companyId', error: 'Geçersiz firma kimliği filtresi.' });
    } else {
      filters.companyId = q.companyId;
    }
  }

  if (q.visitId !== undefined) {
    if (!isUuid(q.visitId)) {
      errors.push({ field: 'visitId', error: 'Geçersiz ziyaret kimliği filtresi.' });
    } else {
      filters.visitId = q.visitId;
    }
  }

  if (q.templateId !== undefined) {
    if (!isUuid(q.templateId)) {
      errors.push({ field: 'templateId', error: 'Geçersiz şablon kimliği filtresi.' });
    } else {
      filters.templateId = q.templateId;
    }
  }

  if (q.assessmentStatus !== undefined) {
    if (!ASSESSMENT_STATUSES.includes(q.assessmentStatus)) {
      errors.push({ field: 'assessmentStatus', error: 'Geçersiz değerlendirme durumu filtresi.' });
    } else {
      filters.assessmentStatus = q.assessmentStatus;
    }
  }

  if (q.includeArchived !== undefined) {
    if (q.includeArchived !== 'true' && q.includeArchived !== 'false') {
      errors.push({ field: 'includeArchived', error: 'includeArchived yalnızca "true" veya "false" olabilir.' });
    } else {
      filters.includeArchived = q.includeArchived === 'true';
    }
  }

  if (q.limit !== undefined) {
    const lim = parseInt(q.limit, 10);
    if (!Number.isInteger(lim) || lim <= 0) {
      errors.push({ field: 'limit', error: 'Limit pozitif tam sayı olmalıdır.' });
    } else {
      filters.limit = Math.min(lim, MAX_LIMIT);
    }
  }

  if (q.offset !== undefined) {
    const off = parseInt(q.offset, 10);
    if (!Number.isInteger(off) || off < 0) {
      errors.push({ field: 'offset', error: 'Offset negatif olamaz.' });
    } else {
      filters.offset = off;
    }
  }

  return { errors, filters };
}

/**
 * Skor upsert biçimsel doğrulaması. score_type'a uygunluk ve aralık kontrolü
 * servis katmanında (kritere erişerek) yapılır.
 */
function validateUpsertScore(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  if (!isUuid(input.criterionId)) {
    errors.push({ field: 'criterionId', error: 'Geçerli bir kriter kimliği zorunludur.' });
  }

  const hasNumeric = input.numericScore !== undefined && input.numericScore !== null;
  const hasText    = input.textValue !== undefined && input.textValue !== null && input.textValue !== '';
  const hasBool    = input.booleanValue !== undefined && input.booleanValue !== null;

  if (hasNumeric && (typeof input.numericScore !== 'number' || !Number.isFinite(input.numericScore))) {
    errors.push({ field: 'numericScore', error: 'Sayısal skor geçerli bir sayı olmalıdır.' });
  }

  if (hasText && (typeof input.textValue !== 'string' || input.textValue.trim().length > TEXT_MAX)) {
    errors.push({ field: 'textValue', error: `Metin cevap en fazla ${TEXT_MAX} karakter olabilir.` });
  }

  if (hasBool && typeof input.booleanValue !== 'boolean') {
    errors.push({ field: 'booleanValue', error: 'Mantıksal cevap yalnızca true/false olabilir.' });
  }

  if (!hasNumeric && !hasText && !hasBool) {
    errors.push({ field: 'value', error: 'En az bir cevap alanı (sayısal, metin veya mantıksal) doldurulmalıdır.' });
  }

  if (!_validateOptionalText(input.comment, TEXT_MAX).ok) {
    errors.push({ field: 'comment', error: `Yorum en fazla ${TEXT_MAX} karakter olabilir.` });
  }

  if (!_validateOptionalText(input.evidenceNote, TEXT_MAX).ok) {
    errors.push({ field: 'evidenceNote', error: `Kanıt notu en fazla ${TEXT_MAX} karakter olabilir.` });
  }

  return errors;
}

module.exports = {
  validateAssessmentId,
  validateCreateAssessment,
  validateUpdateAssessment,
  validateAssessmentFilters,
  validateUpsertScore,
  isUuid,
  UUID_RE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
};
