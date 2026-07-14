'use strict';

/**
 * visit.service.js — Ziyaret modülü iş mantığı katmanı.
 *
 * company.service.js deseniyle birebir tutarlı: { ok, status, error } dönen saf
 * servis fonksiyonları, transaction + audit log, izin kontrolü. UUID PK'ler
 * uygulama katmanında üretilir.
 *
 * İzinler:
 *   * visits.view   → listeleme / detay
 *   * visits.manage → oluşturma / güncelleme / arşivleme / geri yükleme
 */

const crypto = require('node:crypto');
const {
  validateVisitId,
  validateCreateVisit,
  validateUpdateVisit,
} = require('../validation/visits.validation');
const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');

const UPDATABLE_FIELDS = ['companyId', 'visitDate', 'visitType', 'visitStatus', 'leadUserId', 'notes'];

function _formatDate(value) {
  if (value === null || value === undefined) return null;
  // pg DATE'i yerel gece yarısı bir Date olarak döndürür; UTC'ye kaymayı önlemek
  // için ISO değil YEREL tarih bileşenlerinden YYYY-MM-DD üretiriz.
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function mapVisit(r) {
  if (!r) return null;
  return {
    id:          r.id,
    companyId:   r.company_id,
    visitDate:   _formatDate(r.visit_date),
    visitType:   r.visit_type,
    visitStatus: r.visit_status,
    leadUserId:  r.lead_user_id,
    notes:       r.notes,
    createdBy:   r.created_by,
    updatedBy:   r.updated_by,
    createdAt:   r.created_at,
    updatedAt:   r.updated_at,
    archivedAt:  r.archived_at,
    isArchived:  r.archived_at !== null && r.archived_at !== undefined,
  };
}

function _optionalText(value) {
  if (value === undefined || value === null || value === '') return null;
  return value.trim() || null;
}

function _optionalUuid(value) {
  if (value === undefined || value === null || value === '') return null;
  return value;
}

async function listVisits(filters, actor, pool) {
  const f = filters || {};
  const limit  = f.limit  !== undefined ? f.limit  : 50;
  const offset = f.offset !== undefined ? f.offset : 0;

  const where  = [];
  const params = [];
  let   idx    = 1;

  // Arşivlenmiş ziyaretleri yalnız visits.manage yetkisi olan ve açıkça isteyen görür.
  if (!f.includeArchived || !hasPermission(actor.role, 'visits.manage')) {
    where.push('archived_at IS NULL');
  }

  if (f.companyId)   { where.push(`company_id = $${idx++}`);   params.push(f.companyId); }
  if (f.visitType)   { where.push(`visit_type = $${idx++}`);   params.push(f.visitType); }
  if (f.visitStatus) { where.push(`visit_status = $${idx++}`); params.push(f.visitStatus); }
  if (f.leadUserId)  { where.push(`lead_user_id = $${idx++}`); params.push(f.leadUserId); }
  if (f.dateFrom)    { where.push(`visit_date >= $${idx++}`);  params.push(f.dateFrom); }
  if (f.dateTo)      { where.push(`visit_date <= $${idx++}`);  params.push(f.dateTo); }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const totalRes = await pool.query(`SELECT COUNT(*) AS c FROM visits ${whereSql}`, params);
  const total = parseInt(totalRes.rows[0].c, 10);

  const listParams = [...params, limit, offset];
  const rows = await pool.query(
    `SELECT * FROM visits ${whereSql} ORDER BY visit_date DESC, created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`,
    listParams
  );

  return { ok: true, items: rows.rows.map(mapVisit), total, limit, offset };
}

async function getVisit(visitId, actor, pool) {
  const idErr = validateVisitId(visitId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  const res = await pool.query('SELECT * FROM visits WHERE id = $1', [visitId]);
  if (res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Ziyaret bulunamadı.' };
  }

  const visit = res.rows[0];
  if (visit.archived_at && !hasPermission(actor.role, 'visits.manage')) {
    return { ok: false, status: 404, error: 'Ziyaret bulunamadı.' };
  }

  return { ok: true, visit: mapVisit(visit) };
}

async function createVisit(input, actor, pool) {
  if (!hasPermission(actor.role, 'visits.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const errors = validateCreateVisit(input);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const id         = crypto.randomUUID();
  const visitType  = input.visitType   || 'onsite';
  const visitStatus = input.visitStatus || 'planned';
  const leadUser   = _optionalUuid(input.leadUserId);
  const notes      = _optionalText(input.notes);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    try {
      await client.query(
        `INSERT INTO visits
           (id, company_id, visit_date, visit_type, visit_status, lead_user_id, notes, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
        [id, input.companyId, input.visitDate, visitType, visitStatus, leadUser, notes, actor.id]
      );
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23503') {
        if (err.constraint === 'fk_visits_company') {
          return { ok: false, status: 400, error: 'Belirtilen firma bulunamadı.' };
        }
        if (err.constraint === 'fk_visits_lead_user') {
          return { ok: false, status: 400, error: 'Belirtilen sorumlu kullanıcı bulunamadı.' };
        }
      }
      throw err;
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'VISIT_CREATED',
      entityType:  'visit',
      entityId:    id,
      details:     { companyId: input.companyId, visitDate: input.visitDate, visitType, visitStatus },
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

async function updateVisit(visitId, input, actor, pool) {
  const idErr = validateVisitId(visitId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'visits.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const inp = input || {};
  if (!UPDATABLE_FIELDS.some((k) => k in inp)) {
    return { ok: false, status: 400, error: 'Güncellenecek alan bulunamadı.' };
  }

  const errors = validateUpdateVisit(inp);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existsRes = await client.query('SELECT id FROM visits WHERE id = $1 FOR UPDATE', [visitId]);
    if (existsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Ziyaret bulunamadı.' };
    }

    const sets = [];
    const params = [];
    const changedFields = [];
    let idx = 1;

    function addSet(col, value) {
      sets.push(`${col} = $${idx++}`);
      params.push(value);
      changedFields.push(col);
    }

    if ('companyId' in inp)   addSet('company_id', inp.companyId);
    if ('visitDate' in inp)   addSet('visit_date', inp.visitDate);
    if ('visitType' in inp)   addSet('visit_type', inp.visitType);
    if ('visitStatus' in inp) addSet('visit_status', inp.visitStatus);
    if ('leadUserId' in inp)  addSet('lead_user_id', _optionalUuid(inp.leadUserId));
    if ('notes' in inp)       addSet('notes', _optionalText(inp.notes));

    sets.push(`updated_by = $${idx++}`);
    params.push(actor.id);
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(visitId);

    try {
      await client.query(`UPDATE visits SET ${sets.join(', ')} WHERE id = $${idx}`, params);
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23503') {
        if (err.constraint === 'fk_visits_company') {
          return { ok: false, status: 400, error: 'Belirtilen firma bulunamadı.' };
        }
        if (err.constraint === 'fk_visits_lead_user') {
          return { ok: false, status: 400, error: 'Belirtilen sorumlu kullanıcı bulunamadı.' };
        }
      }
      throw err;
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'VISIT_UPDATED',
      entityType:  'visit',
      entityId:    visitId,
      details:     { changedFields },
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

async function archiveVisit(visitId, actor, pool) {
  const idErr = validateVisitId(visitId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'visits.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query('SELECT id, archived_at FROM visits WHERE id = $1 FOR UPDATE', [visitId]);
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Ziyaret bulunamadı.' };
    }
    if (res.rows[0].archived_at) {
      await client.query('ROLLBACK');
      return { ok: true, alreadyArchived: true };
    }

    await client.query(
      `UPDATE visits SET archived_at = CURRENT_TIMESTAMP, updated_by = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [actor.id, visitId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'VISIT_ARCHIVED',
      entityType:  'visit',
      entityId:    visitId,
      details:     null,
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

async function restoreVisit(visitId, actor, pool) {
  const idErr = validateVisitId(visitId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'visits.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query('SELECT id, archived_at FROM visits WHERE id = $1 FOR UPDATE', [visitId]);
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Ziyaret bulunamadı.' };
    }
    if (!res.rows[0].archived_at) {
      await client.query('ROLLBACK');
      return { ok: true, alreadyActive: true };
    }

    await client.query(
      `UPDATE visits SET archived_at = NULL, updated_by = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [actor.id, visitId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'VISIT_RESTORED',
      entityType:  'visit',
      entityId:    visitId,
      details:     null,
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
  listVisits,
  getVisit,
  createVisit,
  updateVisit,
  archiveVisit,
  restoreVisit,
};
