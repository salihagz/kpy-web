'use strict';

const crypto = require('node:crypto');
const { normalizeCompanyCode, validateCreateCompany, validateUpdateCompany } = require('../validation/companies.validation');
const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UPDATABLE_FIELDS = [
  'companyCode', 'companyName', 'sector', 'subSector', 'employeeCount',
  'ownershipType', 'country', 'city', 'website', 'notes',
];

function mapCompany(r) {
  if (!r) return null;
  return {
    id:            r.id,
    companyCode:   r.company_code,
    companyName:   r.company_name,
    sector:        r.sector,
    subSector:     r.sub_sector,
    employeeCount: r.employee_count,
    ownershipType: r.ownership_type,
    country:       r.country,
    city:          r.city,
    website:       r.website,
    notes:         r.notes,
    isArchived:    r.is_archived,
    createdBy:     r.created_by,
    updatedBy:     r.updated_by,
    archivedBy:    r.archived_by,
    createdAt:     r.created_at,
    updatedAt:     r.updated_at,
    archivedAt:    r.archived_at,
  };
}

async function listCompanies(filters, actor, pool) {
  const f = filters || {};
  const limit  = f.limit  !== undefined ? f.limit  : 50;
  const offset = f.offset !== undefined ? f.offset : 0;

  const where  = [];
  const params = [];
  let   idx    = 1;

  if (!f.includeArchived || !hasPermission(actor.role, 'companies.archive')) {
    where.push('is_archived = false');
  }

  if (f.search) {
    const term = '%' + f.search + '%';
    where.push(`(company_code ILIKE $${idx} OR company_name ILIKE $${idx + 1})`);
    params.push(term, term);
    idx += 2;
  }

  if (f.sector) {
    where.push(`sector = $${idx}`);
    params.push(f.sector);
    idx++;
  }

  if (f.ownershipType) {
    where.push(`ownership_type = $${idx}`);
    params.push(f.ownershipType);
    idx++;
  }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const totalRes = await pool.query(
    `SELECT COUNT(*) AS c FROM companies ${whereSql}`,
    params
  );
  const total = parseInt(totalRes.rows[0].c, 10);

  const listParams = [...params, limit, offset];
  const rows = await pool.query(
    `SELECT * FROM companies ${whereSql} ORDER BY company_name ASC, company_code ASC LIMIT $${idx} OFFSET $${idx + 1}`,
    listParams
  );

  return { ok: true, items: rows.rows.map(mapCompany), total, limit, offset };
}

async function getCompany(companyId, actor, pool) {
  if (!UUID_RE.test(companyId)) {
    return { ok: false, status: 400, error: 'Geçersiz firma kimliği formatı.' };
  }

  const res = await pool.query('SELECT * FROM companies WHERE id = $1', [companyId]);
  if (res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Firma bulunamadı.' };
  }

  const company = res.rows[0];
  if (company.is_archived && !hasPermission(actor.role, 'companies.archive')) {
    return { ok: false, status: 404, error: 'Firma bulunamadı.' };
  }

  return { ok: true, company: mapCompany(company) };
}

async function createCompany(input, actor, pool) {
  if (!hasPermission(actor.role, 'companies.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const errors = validateCreateCompany(input);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const code      = normalizeCompanyCode(input.companyCode);
  const name      = input.companyName.trim();
  const sector    = input.sector.trim();
  const subSector = (input.subSector === undefined || input.subSector === null || input.subSector === '')
    ? null : (input.subSector.trim() || null);
  const emp       = (input.employeeCount === undefined || input.employeeCount === null || input.employeeCount === '')
    ? null : input.employeeCount;
  const ownership = input.ownershipType || 'private';
  const country   = input.country ? (input.country.trim() || 'Türkiye') : 'Türkiye';
  const city      = (input.city === undefined || input.city === null || input.city === '')
    ? null : (input.city.trim() || null);
  const website   = (input.website === undefined || input.website === null || input.website === '')
    ? null : (input.website.trim() || null);
  const notes     = (input.notes === undefined || input.notes === null || input.notes === '')
    ? null : (input.notes.trim() || null);
  const id        = crypto.randomUUID();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    try {
      await client.query(
        `INSERT INTO companies
           (id, company_code, company_name, sector, sub_sector, employee_count,
            ownership_type, country, city, website, notes, is_archived, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, false, $12, $12)`,
        [id, code, name, sector, subSector, emp, ownership, country, city, website, notes, actor.id]
      );
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23505') {
        return { ok: false, status: 409, error: 'Bu firma kodu zaten kullanılıyor.' };
      }
      throw err;
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'COMPANY_CREATED',
      entityType:  'company',
      entityId:    id,
      details:     { companyCode: code },
    });

    await client.query('COMMIT');
    return { ok: true, id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function updateCompany(companyId, input, actor, pool) {
  if (!UUID_RE.test(companyId)) {
    return { ok: false, status: 400, error: 'Geçersiz firma kimliği formatı.' };
  }

  if (!hasPermission(actor.role, 'companies.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const inp = input || {};

  if (!UPDATABLE_FIELDS.some(f => f in inp)) {
    return { ok: false, status: 400, error: 'Güncellenecek alan bulunamadı.' };
  }

  const errors = validateUpdateCompany(inp);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existsRes = await client.query(
      'SELECT id, company_code FROM companies WHERE id = $1 FOR UPDATE',
      [companyId]
    );
    if (existsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Firma bulunamadı.' };
    }

    const current      = existsRes.rows[0];
    const sets         = [];
    const params       = [];
    const changedFields = [];
    let   idx          = 1;

    function addSet(col, value) {
      sets.push(`${col} = $${idx++}`);
      params.push(value);
      changedFields.push(col);
    }

    if ('companyCode' in inp)    addSet('company_code',   normalizeCompanyCode(inp.companyCode));
    if ('companyName' in inp)    addSet('company_name',   inp.companyName.trim());
    if ('sector' in inp)         addSet('sector',         inp.sector.trim());
    if ('subSector' in inp)      addSet('sub_sector',     (inp.subSector === undefined || inp.subSector === null || inp.subSector === '') ? null : (inp.subSector.trim() || null));
    if ('employeeCount' in inp)  addSet('employee_count', inp.employeeCount === undefined || inp.employeeCount === null ? null : inp.employeeCount);
    if ('ownershipType' in inp)  addSet('ownership_type', inp.ownershipType);
    if ('country' in inp)        addSet('country',        inp.country ? (inp.country.trim() || 'Türkiye') : 'Türkiye');
    if ('city' in inp)           addSet('city',           (inp.city === undefined || inp.city === null || inp.city === '') ? null : (inp.city.trim() || null));
    if ('website' in inp)        addSet('website',        (inp.website === undefined || inp.website === null || inp.website === '') ? null : (inp.website.trim() || null));
    if ('notes' in inp)          addSet('notes',          (inp.notes === undefined || inp.notes === null || inp.notes === '') ? null : (inp.notes.trim() || null));

    sets.push(`updated_by = $${idx}`);
    params.push(actor.id);
    idx++;
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(companyId);

    try {
      await client.query(
        `UPDATE companies SET ${sets.join(', ')} WHERE id = $${idx}`,
        params
      );
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23505') {
        return { ok: false, status: 409, error: 'Bu firma kodu zaten kullanılıyor.' };
      }
      throw err;
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'COMPANY_UPDATED',
      entityType:  'company',
      entityId:    companyId,
      details:     { companyCode: current.company_code, changedFields },
    });

    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function archiveCompany(companyId, actor, pool) {
  if (!UUID_RE.test(companyId)) {
    return { ok: false, status: 400, error: 'Geçersiz firma kimliği formatı.' };
  }

  if (!hasPermission(actor.role, 'companies.archive')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query(
      'SELECT id, company_code, is_archived FROM companies WHERE id = $1 FOR UPDATE',
      [companyId]
    );
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Firma bulunamadı.' };
    }

    const company = res.rows[0];
    if (company.is_archived) {
      await client.query('ROLLBACK');
      return { ok: true, alreadyArchived: true };
    }

    await client.query(
      `UPDATE companies SET is_archived = true, archived_by = $1, archived_at = CURRENT_TIMESTAMP,
       updated_by = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [actor.id, companyId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'COMPANY_ARCHIVED',
      entityType:  'company',
      entityId:    companyId,
      details:     { companyCode: company.company_code },
    });

    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function restoreCompany(companyId, actor, pool) {
  if (!UUID_RE.test(companyId)) {
    return { ok: false, status: 400, error: 'Geçersiz firma kimliği formatı.' };
  }

  if (!hasPermission(actor.role, 'companies.archive')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query(
      'SELECT id, company_code, is_archived FROM companies WHERE id = $1 FOR UPDATE',
      [companyId]
    );
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Firma bulunamadı.' };
    }

    const company = res.rows[0];
    if (!company.is_archived) {
      await client.query('ROLLBACK');
      return { ok: true, alreadyActive: true };
    }

    await client.query(
      `UPDATE companies SET is_archived = false, archived_by = NULL, archived_at = NULL,
       updated_by = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [actor.id, companyId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'COMPANY_RESTORED',
      entityType:  'company',
      entityId:    companyId,
      details:     { companyCode: company.company_code },
    });

    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  listCompanies,
  getCompany,
  createCompany,
  updateCompany,
  archiveCompany,
  restoreCompany,
};
