'use strict';

/**
 * assessment-template.service.js — Değerlendirme şablonu / boyut / kriter okuma ve
 * aktif-pasif yönetimi (WEB-08C).
 *
 * Kapsam: liste + detay + aktif/pasif toggle. Şablon/boyut/kriter YAPISI seed ile
 * gelir (WEB-08C seed script'i); burada CREATE/DELETE yoktur (bilinçli — paylaşımlı
 * ana yapı yalnız tohumlanır ve aktif/pasif edilir).
 *
 * İzinler:
 *   * assessments.view   → tüm liste/detay okuma (viewer/field_expert/admin)
 *   * assessments.manage → aktif/pasif toggle + includeInactive görünürlüğü (admin)
 */

const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');
const { validateUuidParam } = require('../validation/assessment-template.validation');

function _num(v) {
  return v === null || v === undefined ? null : Number(v);
}

function mapTemplate(r) {
  if (!r) return null;
  return {
    id:           r.id,
    templateCode: r.template_code,
    templateName: r.template_name,
    version:      r.version,
    description:  r.description,
    isActive:     r.is_active,
    createdAt:    r.created_at,
    updatedAt:    r.updated_at,
    dimensionCount: r.dimension_count !== undefined ? parseInt(r.dimension_count, 10) : undefined,
    criteriaCount:  r.criteria_count !== undefined ? parseInt(r.criteria_count, 10) : undefined,
  };
}

function mapDimension(r) {
  if (!r) return null;
  return {
    id:            r.id,
    templateId:    r.template_id,
    dimensionCode: r.dimension_code,
    dimensionName: r.dimension_name,
    description:   r.description,
    displayOrder:  r.display_order,
    weight:        _num(r.weight),
    isActive:      r.is_active,
    createdAt:     r.created_at,
    updatedAt:     r.updated_at,
    criteriaCount: r.criteria_count !== undefined ? parseInt(r.criteria_count, 10) : undefined,
  };
}

function mapCriterion(r) {
  if (!r) return null;
  return {
    id:            r.id,
    dimensionId:   r.dimension_id,
    criterionCode: r.criterion_code,
    criterionName: r.criterion_name,
    description:   r.description,
    questionText:  r.question_text,
    scoreType:     r.score_type,
    minScore:      _num(r.min_score),
    maxScore:      _num(r.max_score),
    weight:        _num(r.weight),
    displayOrder:  r.display_order,
    isRequired:    r.is_required,
    isActive:      r.is_active,
    createdAt:     r.created_at,
    updatedAt:     r.updated_at,
  };
}

function _canSeeInactive(actor, includeInactive) {
  return includeInactive === true && hasPermission(actor.role, 'assessments.manage');
}

/**
 * Ortak aktif/pasif toggle. Yalnız assessments.manage yetkisi olan (admin) çağırabilir.
 */
async function _setEntityActive(pool, opts) {
  const { table, id, isActive, actor, entityType, activatedAction, deactivatedAction, codeColumn, label } = opts;

  const idErr = validateUuidParam(id, label);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'assessments.manage')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query(
      `SELECT id, is_active, ${codeColumn} AS code FROM ${table} WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: `${label} bulunamadı.` };
    }

    const current = res.rows[0];
    if (current.is_active === isActive) {
      await client.query('ROLLBACK');
      return { ok: true, changed: false, isActive };
    }

    await client.query(
      `UPDATE ${table} SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [isActive, id]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      isActive ? activatedAction : deactivatedAction,
      entityType,
      entityId:    id,
      details:     { code: current.code },
    });

    await client.query('COMMIT');
    return { ok: true, changed: true, isActive };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ── Templates ──────────────────────────────────────────────────────────────────

async function listTemplates(filters, actor, pool) {
  const f = filters || {};
  const where = [];
  if (!_canSeeInactive(actor, f.includeInactive)) {
    where.push('t.is_active = true');
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const rows = await pool.query(
    `SELECT t.*,
       (SELECT COUNT(*) FROM assessment_dimensions d WHERE d.template_id = t.id) AS dimension_count,
       (SELECT COUNT(*) FROM assessment_criteria c
          JOIN assessment_dimensions d ON d.id = c.dimension_id
         WHERE d.template_id = t.id) AS criteria_count
     FROM assessment_templates t
     ${whereSql}
     ORDER BY t.template_code ASC, t.version DESC`
  );
  return { ok: true, items: rows.rows.map(mapTemplate) };
}

async function getTemplateById(id, actor, pool) {
  const idErr = validateUuidParam(id, 'şablon');
  if (idErr) return { ok: false, status: 400, error: idErr };

  const res = await pool.query(
    `SELECT t.*,
       (SELECT COUNT(*) FROM assessment_dimensions d WHERE d.template_id = t.id) AS dimension_count,
       (SELECT COUNT(*) FROM assessment_criteria c
          JOIN assessment_dimensions d ON d.id = c.dimension_id
         WHERE d.template_id = t.id) AS criteria_count
     FROM assessment_templates t WHERE t.id = $1`,
    [id]
  );
  if (res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Şablon bulunamadı.' };
  }
  const template = res.rows[0];
  if (!template.is_active && !hasPermission(actor.role, 'assessments.manage')) {
    return { ok: false, status: 404, error: 'Şablon bulunamadı.' };
  }

  // İlişkili boyutlar (yetkiye göre pasifler gizlenir).
  const dimWhere = hasPermission(actor.role, 'assessments.manage') ? '' : 'AND d.is_active = true';
  const dims = await pool.query(
    `SELECT d.*,
       (SELECT COUNT(*) FROM assessment_criteria c WHERE c.dimension_id = d.id) AS criteria_count
     FROM assessment_dimensions d
     WHERE d.template_id = $1 ${dimWhere}
     ORDER BY d.display_order ASC, d.dimension_code ASC`,
    [id]
  );

  const mapped = mapTemplate(template);
  mapped.dimensions = dims.rows.map(mapDimension);
  return { ok: true, template: mapped };
}

async function setTemplateActive(id, isActive, actor, pool) {
  return _setEntityActive(pool, {
    table: 'assessment_templates',
    id, isActive, actor,
    entityType: 'assessment_template',
    activatedAction: 'TEMPLATE_ACTIVATED',
    deactivatedAction: 'TEMPLATE_DEACTIVATED',
    codeColumn: 'template_code',
    label: 'şablon',
  });
}

// ── Dimensions ───────────────────────────────────────────────────────────────

async function listDimensions(templateId, filters, actor, pool) {
  const idErr = validateUuidParam(templateId, 'şablon');
  if (idErr) return { ok: false, status: 400, error: idErr };

  const tRes = await pool.query('SELECT id, is_active FROM assessment_templates WHERE id = $1', [templateId]);
  if (tRes.rows.length === 0) {
    return { ok: false, status: 404, error: 'Şablon bulunamadı.' };
  }
  if (!tRes.rows[0].is_active && !hasPermission(actor.role, 'assessments.manage')) {
    return { ok: false, status: 404, error: 'Şablon bulunamadı.' };
  }

  const f = filters || {};
  const where = ['d.template_id = $1'];
  if (!_canSeeInactive(actor, f.includeInactive)) {
    where.push('d.is_active = true');
  }

  const rows = await pool.query(
    `SELECT d.*,
       (SELECT COUNT(*) FROM assessment_criteria c WHERE c.dimension_id = d.id) AS criteria_count
     FROM assessment_dimensions d
     WHERE ${where.join(' AND ')}
     ORDER BY d.display_order ASC, d.dimension_code ASC`,
    [templateId]
  );
  return { ok: true, items: rows.rows.map(mapDimension) };
}

async function getDimensionById(id, actor, pool) {
  const idErr = validateUuidParam(id, 'boyut');
  if (idErr) return { ok: false, status: 400, error: idErr };

  const res = await pool.query(
    `SELECT d.*,
       (SELECT COUNT(*) FROM assessment_criteria c WHERE c.dimension_id = d.id) AS criteria_count
     FROM assessment_dimensions d WHERE d.id = $1`,
    [id]
  );
  if (res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Boyut bulunamadı.' };
  }
  if (!res.rows[0].is_active && !hasPermission(actor.role, 'assessments.manage')) {
    return { ok: false, status: 404, error: 'Boyut bulunamadı.' };
  }
  return { ok: true, dimension: mapDimension(res.rows[0]) };
}

async function setDimensionActive(id, isActive, actor, pool) {
  return _setEntityActive(pool, {
    table: 'assessment_dimensions',
    id, isActive, actor,
    entityType: 'assessment_dimension',
    activatedAction: 'DIMENSION_ACTIVATED',
    deactivatedAction: 'DIMENSION_DEACTIVATED',
    codeColumn: 'dimension_code',
    label: 'boyut',
  });
}

// ── Criteria ─────────────────────────────────────────────────────────────────

async function listCriteria(dimensionId, filters, actor, pool) {
  const idErr = validateUuidParam(dimensionId, 'boyut');
  if (idErr) return { ok: false, status: 400, error: idErr };

  const dRes = await pool.query('SELECT id, is_active FROM assessment_dimensions WHERE id = $1', [dimensionId]);
  if (dRes.rows.length === 0) {
    return { ok: false, status: 404, error: 'Boyut bulunamadı.' };
  }
  if (!dRes.rows[0].is_active && !hasPermission(actor.role, 'assessments.manage')) {
    return { ok: false, status: 404, error: 'Boyut bulunamadı.' };
  }

  const f = filters || {};
  const where = ['c.dimension_id = $1'];
  if (!_canSeeInactive(actor, f.includeInactive)) {
    where.push('c.is_active = true');
  }

  const rows = await pool.query(
    `SELECT c.* FROM assessment_criteria c
     WHERE ${where.join(' AND ')}
     ORDER BY c.display_order ASC, c.criterion_code ASC`,
    [dimensionId]
  );
  return { ok: true, items: rows.rows.map(mapCriterion) };
}

async function getCriterionById(id, actor, pool) {
  const idErr = validateUuidParam(id, 'kriter');
  if (idErr) return { ok: false, status: 400, error: idErr };

  const res = await pool.query('SELECT * FROM assessment_criteria WHERE id = $1', [id]);
  if (res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Kriter bulunamadı.' };
  }
  if (!res.rows[0].is_active && !hasPermission(actor.role, 'assessments.manage')) {
    return { ok: false, status: 404, error: 'Kriter bulunamadı.' };
  }
  return { ok: true, criterion: mapCriterion(res.rows[0]) };
}

async function setCriterionActive(id, isActive, actor, pool) {
  return _setEntityActive(pool, {
    table: 'assessment_criteria',
    id, isActive, actor,
    entityType: 'assessment_criterion',
    activatedAction: 'CRITERION_ACTIVATED',
    deactivatedAction: 'CRITERION_DEACTIVATED',
    codeColumn: 'criterion_code',
    label: 'kriter',
  });
}

module.exports = {
  listTemplates,
  getTemplateById,
  setTemplateActive,
  listDimensions,
  getDimensionById,
  setDimensionActive,
  listCriteria,
  getCriterionById,
  setCriterionActive,
};
