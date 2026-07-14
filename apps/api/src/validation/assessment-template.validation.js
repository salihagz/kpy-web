'use strict';

/**
 * assessment-template.validation.js — Şablon / boyut / kriter API'si için giriş
 * doğrulaması (saf fonksiyonlar; DB erişimi yok).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function validateUuidParam(value, label) {
  if (!isUuid(value)) return `Geçersiz ${label} kimliği formatı.`;
  return null;
}

/**
 * `includeInactive` yalnız "true"/"false" (query) veya boolean (test) kabul eder.
 */
function parseIncludeInactive(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: false };
  if (value === true || value === 'true') return { ok: true, value: true };
  if (value === false || value === 'false') return { ok: true, value: false };
  return { ok: false };
}

/**
 * Aktif/pasif gövdesi: `{ isActive: boolean }` — strict boolean.
 */
function validateSetActiveBody(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Geçersiz istek gövdesi.' };
  }
  if (typeof body.isActive !== 'boolean') {
    return { ok: false, error: 'isActive alanı yalnızca true veya false olabilir.' };
  }
  return { ok: true, value: body.isActive };
}

function validateListFilters(query) {
  const errors = [];
  const filters = {};
  const q = query || {};

  const inc = parseIncludeInactive(q.includeInactive);
  if (!inc.ok) {
    errors.push({ field: 'includeInactive', error: 'includeInactive yalnızca "true" veya "false" olabilir.' });
  } else {
    filters.includeInactive = inc.value;
  }

  return { errors, filters };
}

module.exports = {
  isUuid,
  validateUuidParam,
  parseIncludeInactive,
  validateSetActiveBody,
  validateListFilters,
  UUID_RE,
};
