'use strict';

/**
 * assessment-calculation.service.js — Skor hesaplama, assessment_summary üretimi ve
 * olgunluk (maturity) seviyesi motoru (WEB-08D).
 *
 * Skor modeli (WEB_08D_RESULT.md §3-6):
 *   * Kriter skoru: numeric_score → 0-100 normalize:  ((n-min)/(max-min))*100 (clamp 0-100).
 *     - scale/numeric → numeric_score; boolean → boolean_value (true→100, false→0).
 *       text kriterler skor hesabına GİRMEZ (yalnız nitel).
 *     - min>=max anormal kriter → geçersiz sayılır (null), hesaptan çıkarılır (§3).
 *   * Boyut skoru: yalnız SKORLANMIŞ + AKTİF kriterlerin ağırlıklı ortalaması
 *     (Σ norm*critWeight / Σ critWeight). Skor yoksa dimension_score = null.
 *   * Genel skor: yalnız skoru olan AKTİF boyutların ağırlıklı ortalaması,
 *     skorlanmış boyutların ağırlıkları üzerinden YENİDEN normalize (Σ dimScore*dimWeight / Σ dimWeight).
 *   * Pasif kriter/boyut hesaba dahil edilmez.
 *   * maturity: <20 initial, <40 developing, <60 managed, <80 optimized, >=80 leading; null skor → null.
 *   * Coverage (scored/total/completionRatio) hesaplanır ama TABLOYA YAZILMAZ (kolon yok → migration yok),
 *     yalnız response'ta döner.
 *
 * İzinler: calculate → assessments.edit · read → assessments.view.
 */

const { validateAssessmentId } = require('../validation/assessments.validation');
const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');

const MATURITY_THRESHOLDS = [
  { max: 20, level: 'initial' },
  { max: 40, level: 'developing' },
  { max: 60, level: 'managed' },
  { max: 80, level: 'optimized' },
];

/**
 * Ham skoru (kriter min-max aralığında) 0-100'e normalize eder.
 * min>=max ise kriter geçersizdir → null döner (division-by-zero engellenir; §3).
 * @returns {number|null}
 */
function normalizeScore(rawScore, minScore, maxScore) {
  if (rawScore === null || rawScore === undefined) return null;
  const r = Number(rawScore);
  const mn = Number(minScore);
  const mx = Number(maxScore);
  if (!Number.isFinite(r) || !Number.isFinite(mn) || !Number.isFinite(mx)) return null;
  if (!(mx > mn)) return null; // min == max veya min > max → geçersiz kriter
  const pct = ((r - mn) / (mx - mn)) * 100;
  return Math.max(0, Math.min(100, pct));
}

/**
 * 0-100 genel skoru olgunluk seviyesine eşler. null skor → null.
 * @returns {string|null}
 */
function mapScoreToMaturityLevel(score) {
  if (score === null || score === undefined) return null;
  const s = Number(score);
  if (!Number.isFinite(s)) return null;
  for (const t of MATURITY_THRESHOLDS) {
    if (s < t.max) return t.level;
  }
  return 'leading';
}

function _round(v, digits) {
  if (v === null || v === undefined) return null;
  const f = Math.pow(10, digits);
  return Math.round(Number(v) * f) / f;
}

/**
 * Aktif boyut + aktif kriter + (varsa) skor verisini DB'den toplayıp boyut bazında
 * gruplayarak ham hesaplama yapısı üretir. Yazma yapmaz.
 */
async function _gatherDimensions(executor, assessmentId, templateId) {
  const res = await executor.query(
    `SELECT d.id            AS dimension_id,
            d.dimension_code AS dimension_code,
            d.dimension_name AS dimension_name,
            d.display_order  AS dim_order,
            d.weight         AS dim_weight,
            c.id             AS criterion_id,
            c.weight         AS crit_weight,
            c.min_score      AS min_score,
            c.max_score      AS max_score,
            c.score_type     AS score_type,
            s.numeric_score  AS numeric_score,
            s.boolean_value  AS boolean_value
       FROM assessment_dimensions d
       LEFT JOIN assessment_criteria c
         ON c.dimension_id = d.id AND c.is_active = true
       LEFT JOIN assessment_scores s
         ON s.criterion_id = c.id AND s.assessment_id = $1
      WHERE d.template_id = $2 AND d.is_active = true
      ORDER BY d.display_order ASC, d.dimension_code ASC`,
    [assessmentId, templateId]
  );

  const byId = new Map();
  const order = [];
  for (const row of res.rows) {
    let dim = byId.get(row.dimension_id);
    if (!dim) {
      dim = {
        dimensionId: row.dimension_id,
        dimensionCode: row.dimension_code,
        dimensionName: row.dimension_name,
        displayOrder: row.dim_order,
        dimWeight: Number(row.dim_weight),
        totalCriteriaCount: 0,
        scoredCriteriaCount: 0,
        _weightedSum: 0,
        _weightTotal: 0,
      };
      byId.set(row.dimension_id, dim);
      order.push(dim);
    }
    if (row.criterion_id) {
      dim.totalCriteriaCount += 1;
      // Normalize edilmiş 0-100 skor: scale/numeric → numeric_score; boolean → boolean_value
      // (true→max→100, false→min→0). text kriterler skora GİRMEZ (norm null kalır).
      let norm = null;
      if (row.score_type === 'boolean') {
        if (row.boolean_value !== null && row.boolean_value !== undefined) {
          norm = normalizeScore(row.boolean_value ? 1 : 0, row.min_score, row.max_score);
        }
      } else if (row.score_type === 'text') {
        norm = null;
      } else if (row.numeric_score !== null && row.numeric_score !== undefined) {
        norm = normalizeScore(row.numeric_score, row.min_score, row.max_score);
      }
      if (norm !== null) {
        const w = Number(row.crit_weight);
        const cw = Number.isFinite(w) && w > 0 ? w : 0;
        dim.scoredCriteriaCount += 1;
        dim._weightedSum += norm * cw;
        dim._weightTotal += cw;
      }
    }
  }
  return order;
}

/**
 * Toplanan boyut verisinden genel + boyut skorlarını ve coverage metadata'sını hesaplar.
 */
function _compute(dims) {
  const dimensions = dims.map((d) => {
    let dimensionScore = null;
    if (d.scoredCriteriaCount > 0 && d._weightTotal > 0) {
      dimensionScore = d._weightedSum / d._weightTotal;
    }
    return {
      dimensionId: d.dimensionId,
      dimensionCode: d.dimensionCode,
      dimensionName: d.dimensionName,
      dimWeight: d.dimWeight,
      _dimensionScoreRaw: dimensionScore, // yuvarlanmamış (genel skorda kullanılır)
      dimensionScore: _round(dimensionScore, 2),
      scoredCriteriaCount: d.scoredCriteriaCount,
      totalCriteriaCount: d.totalCriteriaCount,
      completionRatio: d.totalCriteriaCount > 0
        ? _round(d.scoredCriteriaCount / d.totalCriteriaCount, 4)
        : 0,
    };
  });

  const scoredDims = dimensions.filter((d) => d._dimensionScoreRaw !== null);
  let overallScoreRaw = null;
  const weightTotal = scoredDims.reduce((a, d) => a + (d.dimWeight > 0 ? d.dimWeight : 0), 0);
  if (scoredDims.length > 0 && weightTotal > 0) {
    overallScoreRaw = scoredDims.reduce((a, d) => a + d._dimensionScoreRaw * d.dimWeight, 0) / weightTotal;
  }

  const overall = {
    overallScore: _round(overallScoreRaw, 2),
    maturityLevel: mapScoreToMaturityLevel(overallScoreRaw),
    scoredDimensionsCount: scoredDims.length,
    totalDimensionsCount: dimensions.length,
    completionRatio: dimensions.length > 0
      ? _round(scoredDims.length / dimensions.length, 4)
      : 0,
  };

  return { overall, dimensions, overallScoreRaw };
}

function _publicDimension(d) {
  return {
    dimensionId: d.dimensionId,
    dimensionCode: d.dimensionCode,
    dimensionName: d.dimensionName,
    dimensionScore: d.dimensionScore,
    scoredCriteriaCount: d.scoredCriteriaCount,
    totalCriteriaCount: d.totalCriteriaCount,
    completionRatio: d.completionRatio,
  };
}

/**
 * Değerlendirmeyi hesaplar, assessment_summary'yi (overall + boyut satırları) atomik
 * olarak yeniden yazar ve sonucu (coverage metadata ile) döner.
 */
async function calculateAssessmentSummary(assessmentId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  if (!hasPermission(actor.role, 'assessments.edit')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const aRes = await client.query(
      'SELECT id, template_id, assessment_status, archived_at FROM assessments WHERE id = $1 FOR UPDATE',
      [assessmentId]
    );
    if (aRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
    }
    const assessment = aRes.rows[0];
    if (assessment.archived_at) {
      await client.query('ROLLBACK');
      return { ok: false, status: 409, error: 'Arşivlenmiş değerlendirme için hesaplama yapılamaz.' };
    }

    const dims = await _gatherDimensions(client, assessmentId, assessment.template_id);
    const { overall, dimensions } = _compute(dims);

    // Upsert = eski özet satırlarını sil + yeniden yaz (atomik, bayat boyut satırı kalmaz).
    await client.query('DELETE FROM assessment_summary WHERE assessment_id = $1', [assessmentId]);

    const crypto = require('node:crypto');
    // Overall satırı (dimension_id NULL).
    await client.query(
      `INSERT INTO assessment_summary
         (id, assessment_id, dimension_id, overall_score, dimension_score, maturity_level, calculated_by)
       VALUES ($1, $2, NULL, $3, NULL, $4, $5)`,
      [crypto.randomUUID(), assessmentId, overall.overallScore, overall.maturityLevel, actor.id]
    );
    // Boyut satırları.
    for (const d of dimensions) {
      await client.query(
        `INSERT INTO assessment_summary
           (id, assessment_id, dimension_id, overall_score, dimension_score, maturity_level, calculated_by)
         VALUES ($1, $2, $3, NULL, $4, NULL, $5)`,
        [crypto.randomUUID(), assessmentId, d.dimensionId, d.dimensionScore, actor.id]
      );
    }

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action:      'ASSESSMENT_SUMMARY_CALCULATED',
      entityType:  'assessment',
      entityId:    assessmentId,
      details: {
        overallScore: overall.overallScore,
        maturityLevel: overall.maturityLevel,
        scoredDimensionsCount: overall.scoredDimensionsCount,
        totalDimensionsCount: overall.totalDimensionsCount,
      },
    });

    const calcRow = await client.query(
      'SELECT calculated_at FROM assessment_summary WHERE assessment_id = $1 AND dimension_id IS NULL',
      [assessmentId]
    );

    await client.query('COMMIT');

    return {
      ok: true,
      data: {
        assessmentId,
        overall,
        dimensions: dimensions.map(_publicDimension),
        calculatedAt: calcRow.rows[0] ? calcRow.rows[0].calculated_at : null,
        calculatedBy: actor.id,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Kayıtlı özeti (varsa) canlı coverage metadata'sıyla birleştirip döner.
 * Arşivli değerlendirme için de OKUMA yapılabilir (yalnız hesaplama engellidir).
 */
async function getAssessmentSummary(assessmentId, actor, pool) {
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };

  const aRes = await pool.query(
    'SELECT id, template_id FROM assessments WHERE id = $1',
    [assessmentId]
  );
  if (aRes.rows.length === 0) {
    return { ok: false, status: 404, error: 'Değerlendirme bulunamadı.' };
  }
  const templateId = aRes.rows[0].template_id;

  // Canlı coverage + skorlar (kriter/boyut yapısından).
  const dims = await _gatherDimensions(pool, assessmentId, templateId);
  const { dimensions } = _compute(dims);

  // Kayıtlı özet (varsa) — skor/olgunluk kalıcı snapshot'tan okunur.
  const sumRes = await pool.query(
    'SELECT dimension_id, overall_score, dimension_score, maturity_level, calculated_at, calculated_by FROM assessment_summary WHERE assessment_id = $1',
    [assessmentId]
  );
  const overallRow = sumRes.rows.find((r) => r.dimension_id === null);
  const dimScoreById = new Map();
  for (const r of sumRes.rows) {
    if (r.dimension_id !== null) dimScoreById.set(r.dimension_id, r);
  }

  const dimensionsOut = dimensions.map((d) => {
    const stored = dimScoreById.get(d.dimensionId);
    return {
      dimensionId: d.dimensionId,
      dimensionCode: d.dimensionCode,
      dimensionName: d.dimensionName,
      dimensionScore: stored ? _round(stored.dimension_score, 2) : null,
      scoredCriteriaCount: d.scoredCriteriaCount,
      totalCriteriaCount: d.totalCriteriaCount,
      completionRatio: d.completionRatio,
    };
  });

  const scoredDimsLive = dimensions.filter((d) => d._dimensionScoreRaw !== null).length;

  return {
    ok: true,
    data: {
      assessmentId,
      calculated: Boolean(overallRow),
      overall: {
        overallScore: overallRow ? _round(overallRow.overall_score, 2) : null,
        maturityLevel: overallRow ? overallRow.maturity_level : null,
        scoredDimensionsCount: scoredDimsLive,
        totalDimensionsCount: dimensions.length,
        completionRatio: dimensions.length > 0 ? _round(scoredDimsLive / dimensions.length, 4) : 0,
      },
      dimensions: dimensionsOut,
      calculatedAt: overallRow ? overallRow.calculated_at : null,
      calculatedBy: overallRow ? overallRow.calculated_by : null,
    },
  };
}

module.exports = {
  normalizeScore,
  mapScoreToMaturityLevel,
  calculateAssessmentSummary,
  getAssessmentSummary,
};
