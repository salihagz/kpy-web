'use strict';

/**
 * assessment.service.js — Değerlendirme oturumu + kriter skoru iş mantığı.
 *
 * Kapsam (WEB-08B): değerlendirme oturumu CRUD + kriter bazlı skor upsert/list/delete.
 * Şablon/boyut/kriter yönetimi ve skor hesaplama motoru KAPSAM DIŞIDIR (WEB-08C).
 *
 * İzinler:
 *   * assessments.view     → listeleme / detay / skor okuma
 *   * assessments.edit     → oturum oluşturma/güncelleme/arşiv, skor upsert/silme
 *   * assessments.validate → durumu 'approved' yapmak (onaylama) için ek zorunlu izin
 *
 * Durum tutarlılığı (migration chk_assessments_completed_consistency ile uyumlu):
 *   completed_at yalnız status ∈ {completed, approved, archived} iken dolu olabilir.
 */

const crypto = require('node:crypto');
const {
  validateAssessmentId,
  validateCreateAssessment,
  validateUpdateAssessment,
  validateUpsertScore,
} = require('../validation/assessments.validation');
const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPLETED_STATUSES = new Set(['completed', 'approved', 'archived']);
const UPDATABLE_FIELDS = ['visitId', 'assessmentStatus', 'assessedBy', 'notes'];

function mapAssessment(r) {
  if (!r) return null;
  return {
    id:               r.id,
    companyId:        r.company_id,
    visitId:          r.visit_id,
    templateId:       r.template_id,
    assessmentStatus: r.assessment_status,
    startedAt:        r.started_at,
    completedAt:      r.completed_at,
    assessedBy:       r.assessed_by,
    notes:            r.notes,
    createdBy:        r.created_by,
    updatedBy:        r.updated_by,
    createdAt:        r.created_at,
    updatedAt:        r.updated_at,
    archivedAt:       r.archived_at,
    isArchived:       r.archived_at !== null && r.archived_at !== undefined,
  };
}

function mapScore(r) {
  if (!r) return null;
  return {
    id:           r.id,
    assessmentId: r.assessment_id,
    criterionId:  r.criterion_id,
    numericScore: r.numeric_score !== null && r.numeric_score !== undefined ? Number(r.numeric_score) : null,
    textValue:    r.text_value,
    booleanValue: r.boolean_value,
    comment:      r.comment,
    evidenceNote: r.evidence_note,
    scoredBy:     r.scored_by,
    scoredAt:     r.scored_at,
    createdAt:    r.created_at,
    updatedAt:    r.updated_at,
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

function _mapFkError(err) {
  if (err.code !== '23503') return null;
  switch (err.constraint) {
    case 'fk_assessments_company': return 'Belirtilen firma bulunamadı.';
    case 'fk_assessments_template': return 'Belirtilen şablon bulunamadı.';
    case 'fk_assessments_visit': return 'Belirtilen ziyaret bulunamadı.';
    case 'fk_assessments_assessed_by': return 'Belirtilen değerlendiren kullanıcı bulunamadı.';
    default: return null;
  }
}

// ── Oturum (session) CRUD ──────────────────────────────────────────────────────

async function listAssessments(filters, actor, pool) {
  const f = filters || {};
  const limit  = f.limit  !== undefined ? f.limit  : 50;
  const offset = f.offset !== undefined ? f.offset : 0;

  const where  = [];
  const params = [];
  let   idx    = 1;

  if (!f.includeArchived || !hasPermission(actor.role, 'assessments.edit')) {
    where.push('archived_at IS NULL');
  }

  if (f.companyId)        { where.push(`company_id = $${idx++}`);        params.push(f.companyId); }
  if (f.visitId)          { where.push(`visit_id = $${idx++}`);          params.push(f.visitId); }
  if (f.templateId)       { where.push(`template_id = $${idx++}`);       params.push(f.templateId); }
  if (f.assessmentStatus) { where.push(`assessment_status = $${idx++}`); params.push(f.assessmentStatus); }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const totalRes = await pool.query(`SELECT COUNT(*) AS c FROM assessments ${whereSql}`, params);
  const total = parseInt(totalRes.rows[0].c, 10);

  const listParams = [...params, limit, offset];
  const rows = await pool.query(
    `SELECT * FROM assessments ${whereSql} ORDER BY created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`,
    listParams
  );

  return { ok: true, items: rows.rows.map(mapAssessment), total, limit, offset };
}

async function getAssessment(assessmentId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  const res = await pool.query('SELECT * FROM assessments WHERE id = $1', [assessmentId]);
  if (res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
  }

  const a = res.rows[0];
  if (a.archived_at && !hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
  }

  return { ok: true, assessment: mapAssessment(a) };
}

async function createAssessment(input, actor, pool) {
  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const errors = validateCreateAssessment(input);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const status = input.assessmentStatus || 'draft';

  // 'approved' olarak oluşturmak onaylama iznini gerektirir.
  if (status === 'approved' && !hasPermission(actor.role, 'assessments.validate')) {
    return { ok: false, status: 403, error: 'Değerlendirmeyi onaylama yetkiniz yok.' };
  }

  const id         = crypto.randomUUID();
  const visitId    = _optionalUuid(input.visitId);
  const assessedBy = _optionalUuid(input.assessedBy);
  const notes      = _optionalText(input.notes);
  const startedAt  = status === 'draft' ? null : new Date();
  const completedAt = COMPLETED_STATUSES.has(status) ? new Date() : null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    try {
      await client.query(
        `INSERT INTO assessments
           (id, company_id, visit_id, template_id, assessment_status, started_at, completed_at,
            assessed_by, notes, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
        [id, input.companyId, visitId, input.templateId, status, startedAt, completedAt, assessedBy, notes, actor.id]
      );
    } catch (err) {
      await client.query('ROLLBACK');
      const fkMsg = _mapFkError(err);
      if (fkMsg) return { ok: false, status: 400, error: fkMsg };
      throw err;
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'ASSESSMENT_CREATED',
      entityType:  'assessment',
      entityId:    id,
      details:     { companyId: input.companyId, templateId: input.templateId, status },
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

async function updateAssessment(assessmentId, input, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const inp = input || {};
  if (!UPDATABLE_FIELDS.some((k) => k in inp)) {
    return { ok: false, status: 400, error: 'Güncellenecek alan bulunamadı.' };
  }

  const errors = validateUpdateAssessment(inp);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const newStatus = 'assessmentStatus' in inp ? inp.assessmentStatus : null;
  if (newStatus === 'approved' && !hasPermission(actor.role, 'assessments.validate')) {
    return { ok: false, status: 403, error: 'Değerlendirmeyi onaylama yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existsRes = await client.query(
      'SELECT id, assessment_status, started_at, completed_at FROM assessments WHERE id = $1 FOR UPDATE',
      [assessmentId]
    );
    if (existsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
    }

    const current = existsRes.rows[0];
    const sets = [];
    const params = [];
    const changedFields = [];
    let idx = 1;

    function addSet(col, value) {
      sets.push(`${col} = $${idx++}`);
      params.push(value);
      changedFields.push(col);
    }

    if ('visitId' in inp)    addSet('visit_id', _optionalUuid(inp.visitId));
    if ('assessedBy' in inp) addSet('assessed_by', _optionalUuid(inp.assessedBy));
    if ('notes' in inp)      addSet('notes', _optionalText(inp.notes));

    if (newStatus !== null && newStatus !== current.assessment_status) {
      addSet('assessment_status', newStatus);

      // started_at: aktifleşme anında (draft dışına ilk çıkış) doldurulur.
      if (newStatus !== 'draft' && !current.started_at) {
        addSet('started_at', new Date());
      }

      // completed_at tutarlılığı (DB CHECK ile uyumlu):
      //   tamamlanan durumlar → completed_at doldur (yoksa şimdi),
      //   draft/in_progress'e dönüş → completed_at temizle.
      if (COMPLETED_STATUSES.has(newStatus)) {
        if (!current.completed_at) addSet('completed_at', new Date());
      } else {
        addSet('completed_at', null);
      }
    }

    sets.push(`updated_by = $${idx++}`);
    params.push(actor.id);
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(assessmentId);

    try {
      await client.query(`UPDATE assessments SET ${sets.join(', ')} WHERE id = $${idx}`, params);
    } catch (err) {
      await client.query('ROLLBACK');
      const fkMsg = _mapFkError(err);
      if (fkMsg) return { ok: false, status: 400, error: fkMsg };
      throw err;
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'ASSESSMENT_UPDATED',
      entityType:  'assessment',
      entityId:    assessmentId,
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

async function archiveAssessment(assessmentId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query('SELECT id, archived_at FROM assessments WHERE id = $1 FOR UPDATE', [assessmentId]);
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
    }
    if (res.rows[0].archived_at) {
      await client.query('ROLLBACK');
      return { ok: true, alreadyArchived: true };
    }

    await client.query(
      `UPDATE assessments SET archived_at = CURRENT_TIMESTAMP, updated_by = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [actor.id, assessmentId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'ASSESSMENT_ARCHIVED',
      entityType:  'assessment',
      entityId:    assessmentId,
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

async function restoreAssessment(assessmentId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query('SELECT id, archived_at FROM assessments WHERE id = $1 FOR UPDATE', [assessmentId]);
    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
    }
    if (!res.rows[0].archived_at) {
      await client.query('ROLLBACK');
      return { ok: true, alreadyActive: true };
    }

    await client.query(
      `UPDATE assessments SET archived_at = NULL, updated_by = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [actor.id, assessmentId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'ASSESSMENT_RESTORED',
      entityType:  'assessment',
      entityId:    assessmentId,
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

// ── Kriter skorları ────────────────────────────────────────────────────────────

async function listScores(assessmentId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  const aRes = await pool.query('SELECT id, archived_at FROM assessments WHERE id = $1', [assessmentId]);
  if (aRes.rows.length === 0) {
    return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
  }
  if (aRes.rows[0].archived_at && !hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
  }

  const rows = await pool.query(
    'SELECT * FROM assessment_scores WHERE assessment_id = $1 ORDER BY created_at ASC',
    [assessmentId]
  );
  return { ok: true, items: rows.rows.map(mapScore) };
}

/**
 * Kriterin score_type'ına göre uygun cevap alanının doldurulduğunu ve
 * (numeric/scale için) min/max aralığında olduğunu doğrular.
 */
function _validateScoreAgainstCriterion(criterion, input) {
  const st = criterion.score_type;
  const hasNumeric = input.numericScore !== undefined && input.numericScore !== null;
  const hasText    = input.textValue !== undefined && input.textValue !== null && input.textValue !== '';
  const hasBool    = input.booleanValue !== undefined && input.booleanValue !== null;

  if (st === 'numeric' || st === 'scale') {
    if (!hasNumeric) return 'Bu kriter için sayısal bir skor girilmelidir.';
    const min = Number(criterion.min_score);
    const max = Number(criterion.max_score);
    if (input.numericScore < min || input.numericScore > max) {
      return `Skor ${min} ile ${max} aralığında olmalıdır.`;
    }
  } else if (st === 'boolean') {
    if (!hasBool) return 'Bu kriter için mantıksal (true/false) bir cevap girilmelidir.';
  } else if (st === 'text') {
    if (!hasText) return 'Bu kriter için metin cevap girilmelidir.';
  }

  return null;
}

async function upsertScore(assessmentId, input, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const errors = validateUpsertScore(input);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors[0].error };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const aRes = await client.query(
      'SELECT id, template_id, archived_at FROM assessments WHERE id = $1 FOR UPDATE',
      [assessmentId]
    );
    if (aRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
    }
    const assessment = aRes.rows[0];
    if (assessment.archived_at) {
      await client.query('ROLLBACK');
      return { ok: false, status: 409, error: 'Arşivlenmiş değerlendirmeye skor girilemez.' };
    }

    const cRes = await client.query(
      `SELECT c.id, c.score_type, c.min_score, c.max_score, c.is_active, d.template_id
       FROM assessment_criteria c
       JOIN assessment_dimensions d ON d.id = c.dimension_id
       WHERE c.id = $1`,
      [input.criterionId]
    );
    if (cRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: 'Belirtilen kriter bulunamadı.' };
    }
    const criterion = cRes.rows[0];
    if (criterion.template_id !== assessment.template_id) {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: 'Kriter bu değerlendirmenin şablonuna ait değil.' };
    }
    if (!criterion.is_active) {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: 'Pasif bir kritere skor girilemez.' };
    }

    const scoreErr = _validateScoreAgainstCriterion(criterion, input);
    if (scoreErr) {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: scoreErr };
    }

    const numeric = input.numericScore !== undefined && input.numericScore !== null ? input.numericScore : null;
    const text    = _optionalText(input.textValue);
    const bool    = input.booleanValue !== undefined && input.booleanValue !== null ? input.booleanValue : null;
    const comment = _optionalText(input.comment);
    const evidence = _optionalText(input.evidenceNote);
    const scoreId = crypto.randomUUID();

    const upsertRes = await client.query(
      `INSERT INTO assessment_scores
         (id, assessment_id, criterion_id, numeric_score, text_value, boolean_value,
          comment, evidence_note, scored_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (assessment_id, criterion_id) DO UPDATE SET
         numeric_score = EXCLUDED.numeric_score,
         text_value    = EXCLUDED.text_value,
         boolean_value = EXCLUDED.boolean_value,
         comment       = EXCLUDED.comment,
         evidence_note = EXCLUDED.evidence_note,
         scored_by     = EXCLUDED.scored_by,
         scored_at     = CURRENT_TIMESTAMP,
         updated_at    = CURRENT_TIMESTAMP
       RETURNING id, (xmax = 0) AS inserted`,
      [scoreId, assessmentId, input.criterionId, numeric, text, bool, comment, evidence, actor.id]
    );

    const row = upsertRes.rows[0];
    const created = row.inserted === true;

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      created ? 'SCORE_CREATED' : 'SCORE_UPDATED',
      entityType:  'assessment_score',
      entityId:    row.id,
      details:     { assessmentId, criterionId: input.criterionId },
    });

    await client.query('COMMIT');
    return { ok: true, id: row.id, created };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function deleteScore(assessmentId, criterionId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };
  if (typeof criterionId !== 'string' || !UUID_RE.test(criterionId)) {
    return { ok: false, status: 400, error: 'Geçersiz kriter kimliği formatı.' };
  }

  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const del = await client.query(
      'DELETE FROM assessment_scores WHERE assessment_id = $1 AND criterion_id = $2 RETURNING id',
      [assessmentId, criterionId]
    );
    if (del.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Skor kaydı bulunamadı.' };
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'SCORE_DELETED',
      entityType:  'assessment_score',
      entityId:    del.rows[0].id,
      details:     { assessmentId, criterionId },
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
  listAssessments,
  getAssessment,
  createAssessment,
  updateAssessment,
  archiveAssessment,
  restoreAssessment,
  listScores,
  upsertScore,
  deleteScore,
};
