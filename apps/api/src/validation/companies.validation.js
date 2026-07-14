'use strict';

const OWNERSHIP_TYPES = ['private', 'public', 'mixed', 'ngo', 'other'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_RE = /^[A-Z0-9_-]{2,30}$/;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function normalizeCompanyCode(value) {
  if (typeof value !== 'string') return null;
  const c = value.trim().toUpperCase();
  if (!CODE_RE.test(c)) return null;
  return c;
}

function validateCompanyId(value) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    return 'Geçersiz firma kimliği formatı.';
  }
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

function _validateEmployeeCount(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'number' || !Number.isInteger(value)) return { ok: false };
  if (value < 0 || value > 10000000) return { ok: false };
  return { ok: true, value };
}

function _validateWebsite(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const w = value.trim();
  if (w.length === 0) return { ok: true, value: null };
  if (w.length > 250) return { ok: false };
  try {
    const url = new URL(w);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false };
  } catch (_) {
    return { ok: false };
  }
  return { ok: true, value: w };
}

function _validateCountry(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: 'Türkiye' };
  if (typeof value !== 'string') return { ok: false };
  const c = value.trim();
  if (c.length === 0) return { ok: true, value: 'Türkiye' };
  if (c.length > 100) return { ok: false };
  return { ok: true, value: c };
}

function validateCreateCompany(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  const code = normalizeCompanyCode(input.companyCode);
  if (!code) {
    errors.push({ field: 'companyCode', error: 'Firma kodu 2-30 karakter olmalı; yalnızca büyük harf, rakam, tire ve alt çizgi içerebilir.' });
  }

  if (typeof input.companyName !== 'string' || input.companyName.trim().length < 2 || input.companyName.trim().length > 150) {
    errors.push({ field: 'companyName', error: 'Firma adı 2-150 karakter arasında olmalıdır.' });
  }

  if (typeof input.sector !== 'string' || input.sector.trim().length < 2 || input.sector.trim().length > 100) {
    errors.push({ field: 'sector', error: 'Sektör 2-100 karakter arasında olmalıdır.' });
  }

  if (!_validateOptionalText(input.subSector, 100).ok) {
    errors.push({ field: 'subSector', error: 'Alt sektör en fazla 100 karakter olabilir.' });
  }

  if (!_validateEmployeeCount(input.employeeCount).ok) {
    errors.push({ field: 'employeeCount', error: 'Çalışan sayısı 0 ile 10.000.000 arasında bir tam sayı olmalıdır.' });
  }

  const ownership = (input.ownershipType === undefined || input.ownershipType === null || input.ownershipType === '')
    ? 'private' : input.ownershipType;
  if (!OWNERSHIP_TYPES.includes(ownership)) {
    errors.push({ field: 'ownershipType', error: 'Geçersiz sahiplik türü.' });
  }

  if (!_validateCountry(input.country).ok) {
    errors.push({ field: 'country', error: 'Ülke en fazla 100 karakter olabilir.' });
  }

  if (!_validateOptionalText(input.city, 100).ok) {
    errors.push({ field: 'city', error: 'Şehir en fazla 100 karakter olabilir.' });
  }

  if (!_validateWebsite(input.website).ok) {
    errors.push({ field: 'website', error: 'Web sitesi http:// veya https:// ile başlamalı ve en fazla 250 karakter olmalıdır.' });
  }

  if (!_validateOptionalText(input.notes, 2000).ok) {
    errors.push({ field: 'notes', error: 'Notlar en fazla 2000 karakter olabilir.' });
  }

  return errors;
}

function validateUpdateCompany(input) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  if ('companyCode' in input) {
    if (!normalizeCompanyCode(input.companyCode)) {
      errors.push({ field: 'companyCode', error: 'Firma kodu 2-30 karakter olmalı; yalnızca büyük harf, rakam, tire ve alt çizgi içerebilir.' });
    }
  }

  if ('companyName' in input) {
    if (typeof input.companyName !== 'string' || input.companyName.trim().length < 2 || input.companyName.trim().length > 150) {
      errors.push({ field: 'companyName', error: 'Firma adı 2-150 karakter arasında olmalıdır.' });
    }
  }

  if ('sector' in input) {
    if (typeof input.sector !== 'string' || input.sector.trim().length < 2 || input.sector.trim().length > 100) {
      errors.push({ field: 'sector', error: 'Sektör 2-100 karakter arasında olmalıdır.' });
    }
  }

  if ('subSector' in input && !_validateOptionalText(input.subSector, 100).ok) {
    errors.push({ field: 'subSector', error: 'Alt sektör en fazla 100 karakter olabilir.' });
  }

  if ('employeeCount' in input && !_validateEmployeeCount(input.employeeCount).ok) {
    errors.push({ field: 'employeeCount', error: 'Çalışan sayısı 0 ile 10.000.000 arasında bir tam sayı olmalıdır.' });
  }

  if ('ownershipType' in input && !OWNERSHIP_TYPES.includes(input.ownershipType)) {
    errors.push({ field: 'ownershipType', error: 'Geçersiz sahiplik türü.' });
  }

  if ('country' in input && !_validateCountry(input.country).ok) {
    errors.push({ field: 'country', error: 'Ülke en fazla 100 karakter olabilir.' });
  }

  if ('city' in input && !_validateOptionalText(input.city, 100).ok) {
    errors.push({ field: 'city', error: 'Şehir en fazla 100 karakter olabilir.' });
  }

  if ('website' in input && !_validateWebsite(input.website).ok) {
    errors.push({ field: 'website', error: 'Web sitesi http:// veya https:// ile başlamalı ve en fazla 250 karakter olmalıdır.' });
  }

  if ('notes' in input && !_validateOptionalText(input.notes, 2000).ok) {
    errors.push({ field: 'notes', error: 'Notlar en fazla 2000 karakter olabilir.' });
  }

  return errors;
}

function validateCompanyFilters(query) {
  const errors = [];
  const result = { limit: DEFAULT_LIMIT, offset: 0 };

  if (query.search !== undefined) {
    if (typeof query.search !== 'string') {
      errors.push({ field: 'search', error: 'Arama terimi metin olmalıdır.' });
    } else {
      const s = query.search.trim();
      if (s) result.search = s;
    }
  }

  if (query.sector !== undefined) {
    if (typeof query.sector !== 'string') {
      errors.push({ field: 'sector', error: 'Sektör metin olmalıdır.' });
    } else {
      const s = query.sector.trim();
      if (s) result.sector = s;
    }
  }

  if (query.ownershipType !== undefined) {
    if (!OWNERSHIP_TYPES.includes(query.ownershipType)) {
      errors.push({ field: 'ownershipType', error: 'Geçersiz sahiplik türü filtresi.' });
    } else {
      result.ownershipType = query.ownershipType;
    }
  }

  if (query.includeArchived !== undefined) {
    if (query.includeArchived !== 'true' && query.includeArchived !== 'false') {
      errors.push({ field: 'includeArchived', error: 'includeArchived yalnızca "true" veya "false" olabilir.' });
    } else {
      result.includeArchived = query.includeArchived === 'true';
    }
  }

  if (query.limit !== undefined) {
    const lim = parseInt(query.limit, 10);
    if (!Number.isInteger(lim) || lim <= 0) {
      errors.push({ field: 'limit', error: 'Limit pozitif tam sayı olmalıdır.' });
    } else {
      result.limit = Math.min(lim, MAX_LIMIT);
    }
  }

  if (query.offset !== undefined) {
    const off = parseInt(query.offset, 10);
    if (!Number.isInteger(off) || off < 0) {
      errors.push({ field: 'offset', error: 'Offset negatif olamaz.' });
    } else {
      result.offset = off;
    }
  }

  return { errors, filters: result };
}

module.exports = {
  normalizeCompanyCode,
  validateCompanyId,
  validateCreateCompany,
  validateUpdateCompany,
  validateCompanyFilters,
  OWNERSHIP_TYPES,
  UUID_RE,
  CODE_RE,
};
