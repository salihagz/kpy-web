'use strict';

/**
 * visits.validation.js — Ziyaret modülü giriş doğrulaması.
 *
 * companies.validation.js deseniyle birebir tutarlıdır: saf (pure) fonksiyonlar,
 * DB erişimi yok, hata mesajları Türkçe. Sabit değer listeleri
 * `models/visit.constants.js`'ten alınır (migration CHECK'leriyle senkron).
 */

const { VISIT_TYPES, VISIT_STATUSES, DEFAULT_VISIT_TYPE, DEFAULT_VISIT_STATUS } =
  require('../models/visit.constants');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const NOTES_MAX = 4000;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function validateVisitId(value) {
  if (!isUuid(value)) return 'Geçersiz ziyaret kimliği formatı.';
  return null;
}

/**
 * Takvimsel olarak geçerli bir YYYY-MM-DD tarihi mi?
 * (2026-02-30 gibi biçimsel doğru ama geçersiz tarihleri de reddeder.)
 */
function _isValidDateString(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map((n) => parseInt(n, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function _validateOptionalText(value, max) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const t = value.trim();
  if (t.length === 0) return { ok: true, value: null };
  if (t.length > max) return { ok: false };
  return { ok: true, value: t };
}

function validateCreateVisit(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  if (!isUuid(input.companyId)) {
    errors.push({ field: 'companyId', error: 'Geçerli bir firma kimliği zorunludur.' });
  }

  if (!_isValidDateString(input.visitDate)) {
    errors.push({ field: 'visitDate', error: 'Ziyaret tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.' });
  }

  const visitType = (input.visitType === undefined || input.visitType === null || input.visitType === '')
    ? DEFAULT_VISIT_TYPE : input.visitType;
  if (!VISIT_TYPES.includes(visitType)) {
    errors.push({ field: 'visitType', error: 'Geçersiz ziyaret türü.' });
  }

  const visitStatus = (input.visitStatus === undefined || input.visitStatus === null || input.visitStatus === '')
    ? DEFAULT_VISIT_STATUS : input.visitStatus;
  if (!VISIT_STATUSES.includes(visitStatus)) {
    errors.push({ field: 'visitStatus', error: 'Geçersiz ziyaret durumu.' });
  }

  if (input.leadUserId !== undefined && input.leadUserId !== null && input.leadUserId !== '') {
    if (!isUuid(input.leadUserId)) {
      errors.push({ field: 'leadUserId', error: 'Geçersiz sorumlu kullanıcı kimliği.' });
    }
  }

  if (!_validateOptionalText(input.notes, NOTES_MAX).ok) {
    errors.push({ field: 'notes', error: `Notlar en fazla ${NOTES_MAX} karakter olabilir.` });
  }

  return errors;
}

function validateUpdateVisit(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  if ('companyId' in input && !isUuid(input.companyId)) {
    errors.push({ field: 'companyId', error: 'Geçerli bir firma kimliği zorunludur.' });
  }

  if ('visitDate' in input && !_isValidDateString(input.visitDate)) {
    errors.push({ field: 'visitDate', error: 'Ziyaret tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.' });
  }

  if ('visitType' in input && !VISIT_TYPES.includes(input.visitType)) {
    errors.push({ field: 'visitType', error: 'Geçersiz ziyaret türü.' });
  }

  if ('visitStatus' in input && !VISIT_STATUSES.includes(input.visitStatus)) {
    errors.push({ field: 'visitStatus', error: 'Geçersiz ziyaret durumu.' });
  }

  if ('leadUserId' in input && input.leadUserId !== null && input.leadUserId !== '') {
    if (!isUuid(input.leadUserId)) {
      errors.push({ field: 'leadUserId', error: 'Geçersiz sorumlu kullanıcı kimliği.' });
    }
  }

  if ('notes' in input && !_validateOptionalText(input.notes, NOTES_MAX).ok) {
    errors.push({ field: 'notes', error: `Notlar en fazla ${NOTES_MAX} karakter olabilir.` });
  }

  return errors;
}

function validateVisitFilters(query) {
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

  if (q.visitType !== undefined) {
    if (!VISIT_TYPES.includes(q.visitType)) {
      errors.push({ field: 'visitType', error: 'Geçersiz ziyaret türü filtresi.' });
    } else {
      filters.visitType = q.visitType;
    }
  }

  if (q.visitStatus !== undefined) {
    if (!VISIT_STATUSES.includes(q.visitStatus)) {
      errors.push({ field: 'visitStatus', error: 'Geçersiz ziyaret durumu filtresi.' });
    } else {
      filters.visitStatus = q.visitStatus;
    }
  }

  if (q.leadUserId !== undefined) {
    if (!isUuid(q.leadUserId)) {
      errors.push({ field: 'leadUserId', error: 'Geçersiz sorumlu kullanıcı filtresi.' });
    } else {
      filters.leadUserId = q.leadUserId;
    }
  }

  if (q.dateFrom !== undefined) {
    if (!_isValidDateString(q.dateFrom)) {
      errors.push({ field: 'dateFrom', error: 'dateFrom geçerli bir YYYY-MM-DD tarihi olmalıdır.' });
    } else {
      filters.dateFrom = q.dateFrom;
    }
  }

  if (q.dateTo !== undefined) {
    if (!_isValidDateString(q.dateTo)) {
      errors.push({ field: 'dateTo', error: 'dateTo geçerli bir YYYY-MM-DD tarihi olmalıdır.' });
    } else {
      filters.dateTo = q.dateTo;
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

module.exports = {
  validateVisitId,
  validateCreateVisit,
  validateUpdateVisit,
  validateVisitFilters,
  isUuid,
  UUID_RE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
};
