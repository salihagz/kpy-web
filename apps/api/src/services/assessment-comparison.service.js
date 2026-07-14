'use strict';

/**
 * assessment-comparison.service.js — Aynı değerlendirme şablonuyla yapılmış uygun
 * değerlendirmeler üzerinden TEMEL kıyaslama (peer benchmark + önceki değerlendirme)
 * verisi üretir (WEB-10A2).
 *
 * Bu servis yalnızca OKUR; hiçbir tabloya YAZMAZ ve AI/dış model çağrısı yapmaz.
 * Sonuç, sade (JSON-serileştirilebilir) bir kıyaslama nesnesidir.
 *
 * Peer seçim kuralları (WEB-10A2 §5):
 *   * current assessment hariç
 *   * arşivli olmayan (archived_at IS NULL)
 *   * summary hesaplanmış (overall satırı var) ve overallScore ≠ null
 *   * AYNI template_id — bu zaten aynı template code + version demektir, çünkü
 *     assessment_templates (template_code, version) üzerinde UNIQUE'tir; her farklı
 *     sürüm ayrı bir template_id satırıdır. Böylece farklı sürümler (farklı boyut/
 *     kriter/ağırlık seti → farklı ölçek) aynı ortalamaya KARIŞMAZ.
 *   * geçerli assessment durumu (completed / approved) — constants'tan türetilir.
 *
 * İlk sürüm bilinçli sınırları: percentile YOK, sektör ortalaması YOK, istatistiksel
 * güven iddiası YOK. Yalnız aritmetik ortalama + fark + örnek sayısı.
 */

const { ASSESSMENT_STATUSES } = require('../models/assessment.constants');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Kıyaslamaya alınacak geçerli assessment durumları (mevcut constants'tan türetilir;
// rastgele status uydurulmaz). Yalnız kesinleşmiş/anlamlı değerlendirmeler peer olur.
const COMPARISON_ELIGIBLE_STATUSES = Object.freeze(
  ['completed', 'approved'].filter((s) => ASSESSMENT_STATUSES.includes(s))
);

// Temel karşılaştırma için "yeterli" kabul edilen asgari peer sayısı. Altındaki
// örneklerde LIMITED_COMPARISON_DATA uyarısı üretilir.
const COMPARISON_MIN_RELIABLE_SAMPLE = 5;

const MAX_HIGHLIGHT_DIMENSIONS = 3;

function _num(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function _round(v, digits) {
  const n = _num(v);
  if (n === null) return null;
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

function _iso(d) {
  if (d === null || d === undefined) return null;
  if (d instanceof Date) return d.toISOString();
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

// Sade, DB'den kopuk JSON nesnesi üretir (undefined düşer, Date ISO olur,
// NaN/Infinity null olur). Kaynak veri sonradan değişse bile bu kopya sabittir.
function _plain(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function _domainError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function _pushWarning(list, code, severity, message) {
  if (list.some((w) => w.code === code)) return;
  list.push({ code, severity, message });
}

/**
 * buildComparison(assessmentId, options)
 *   options.pool — pg-uyumlu pool (zorunlu, DI).
 *
 * Domain hataları (throw): INVALID_ASSESSMENT_ID, ASSESSMENT_NOT_FOUND.
 * Veri yetersizliği HATA DEĞİLDİR → yapılandırılmış warning ile döner.
 */
async function buildComparison(assessmentId, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('buildComparison: pool gereklidir (options.pool).');

  if (typeof assessmentId !== 'string' || !UUID_RE.test(assessmentId)) {
    throw _domainError('INVALID_ASSESSMENT_ID', 'Geçersiz değerlendirme kimliği formatı.');
  }

  const curRes = await pool.query(
    `SELECT a.id, a.company_id, a.template_id, a.assessment_status,
            a.started_at, a.completed_at, a.created_at,
            t.version AS template_version
       FROM assessments a
       JOIN assessment_templates t ON t.id = a.template_id
      WHERE a.id = $1`,
    [assessmentId]
  );
  if (curRes.rows.length === 0) {
    throw _domainError('ASSESSMENT_NOT_FOUND', 'Değerlendirme bulunamadı.');
  }
  const current = curRes.rows[0];

  // Current'ın kayıtlı özeti (overall + boyut skorları).
  const curSum = await pool.query(
    `SELECT dimension_id, overall_score, dimension_score
       FROM assessment_summary WHERE assessment_id = $1`,
    [assessmentId]
  );
  let currentOverall = null;
  const currentDimScore = new Map();
  for (const r of curSum.rows) {
    if (r.dimension_id === null) currentOverall = _num(r.overall_score);
    else currentDimScore.set(r.dimension_id, _num(r.dimension_score));
  }

  // Aktif boyutlar (template sırasında).
  const dimRes = await pool.query(
    `SELECT id, dimension_code, dimension_name, display_order
       FROM assessment_dimensions
      WHERE template_id = $1 AND is_active = true
      ORDER BY display_order ASC, dimension_code ASC`,
    [current.template_id]
  );

  // Peer overall skorları (aynı template, uygun durum, arşivsiz, summary'li).
  const peerRes = await pool.query(
    `SELECT a.id, sm.overall_score
       FROM assessments a
       JOIN assessment_summary sm
         ON sm.assessment_id = a.id AND sm.dimension_id IS NULL
      WHERE a.template_id = $1
        AND a.id <> $2
        AND a.archived_at IS NULL
        AND sm.overall_score IS NOT NULL
        AND a.assessment_status = ANY($3::text[])`,
    [current.template_id, assessmentId, COMPARISON_ELIGIBLE_STATUSES]
  );
  const peerIds = peerRes.rows.map((r) => r.id);
  const peerScores = peerRes.rows.map((r) => _num(r.overall_score)).filter((n) => n !== null);
  const sampleCount = peerScores.length;
  const peerAverage = sampleCount > 0
    ? _round(peerScores.reduce((a, b) => a + b, 0) / sampleCount, 2)
    : null;

  // Peer boyut ortalamaları (yalnız peer kümesinden).
  const peerDimMap = new Map(); // dimId → { sum, count }
  if (peerIds.length > 0) {
    const pdRes = await pool.query(
      `SELECT sm.dimension_id, sm.dimension_score
         FROM assessment_summary sm
        WHERE sm.dimension_id IS NOT NULL
          AND sm.dimension_score IS NOT NULL
          AND sm.assessment_id = ANY($1::uuid[])`,
      [peerIds]
    );
    for (const r of pdRes.rows) {
      const v = _num(r.dimension_score);
      if (v === null) continue;
      const e = peerDimMap.get(r.dimension_id) || { sum: 0, count: 0 };
      e.sum += v;
      e.count += 1;
      peerDimMap.set(r.dimension_id, e);
    }
  }

  const dimensions = dimRes.rows.map((d) => {
    const currentScore = currentDimScore.has(d.id) ? currentDimScore.get(d.id) : null;
    const pd = peerDimMap.get(d.id) || null;
    const dPeerAvg = pd && pd.count > 0 ? _round(pd.sum / pd.count, 2) : null;
    const difference = (currentScore !== null && dPeerAvg !== null)
      ? _round(currentScore - dPeerAvg, 2)
      : null;
    return {
      dimensionId: d.id,
      code: d.dimension_code,
      name: d.dimension_name,
      currentScore: currentScore !== null ? _round(currentScore, 2) : null,
      peerAverage: dPeerAvg,
      difference,
      peerSampleCount: pd ? pd.count : 0,
    };
  });

  // Güçlü/zayıf boyutlar: yalnız skoru olan boyutlar; eşitlikte TEMPLATE SIRASI korunur.
  const scored = dimRes.rows
    .map((d, idx) => ({
      dimensionId: d.id,
      code: d.dimension_code,
      name: d.dimension_name,
      order: idx,
      currentScore: currentDimScore.has(d.id) ? currentDimScore.get(d.id) : null,
    }))
    .filter((x) => x.currentScore !== null);

  const toHighlight = (x) => ({
    dimensionId: x.dimensionId,
    code: x.code,
    name: x.name,
    currentScore: _round(x.currentScore, 2),
  });

  const strongestDimensions = [...scored]
    .sort((a, b) => (b.currentScore - a.currentScore) || (a.order - b.order))
    .slice(0, MAX_HIGHLIGHT_DIMENSIONS)
    .map(toHighlight);

  const weakestDimensions = [...scored]
    .sort((a, b) => (a.currentScore - b.currentScore) || (a.order - b.order))
    .slice(0, MAX_HIGHLIGHT_DIMENSIONS)
    .map(toHighlight);

  // Önceki değerlendirme: aynı firma + aynı template, current'tan ÖNCE, summary'li.
  const currentRefDate = current.completed_at || current.started_at || current.created_at;
  const prevRes = await pool.query(
    `SELECT a.id, a.completed_at, a.started_at, a.created_at,
            sm.overall_score, sm.maturity_level
       FROM assessments a
       JOIN assessment_summary sm
         ON sm.assessment_id = a.id AND sm.dimension_id IS NULL
      WHERE a.company_id = $1
        AND a.template_id = $2
        AND a.id <> $3
        AND a.archived_at IS NULL
        AND sm.overall_score IS NOT NULL
        AND COALESCE(a.completed_at, a.started_at, a.created_at) < $4
      ORDER BY COALESCE(a.completed_at, a.started_at, a.created_at) DESC
      LIMIT 1`,
    [current.company_id, current.template_id, assessmentId, currentRefDate]
  );

  let previousAssessment = null;
  if (prevRes.rows.length > 0) {
    const p = prevRes.rows[0];
    const prevOverall = _round(p.overall_score, 2);
    const prevDate = p.completed_at || p.started_at || p.created_at;
    previousAssessment = {
      assessmentId: p.id,
      date: _iso(prevDate),
      overallScore: prevOverall,
      difference: (currentOverall !== null && prevOverall !== null)
        ? _round(currentOverall - prevOverall, 2)
        : null,
      maturityLevel: p.maturity_level,
    };
  }

  const warnings = [];
  if (sampleCount < COMPARISON_MIN_RELIABLE_SAMPLE) {
    _pushWarning(
      warnings,
      'LIMITED_COMPARISON_DATA',
      'warning',
      `Kıyaslama için yeterli benzer değerlendirme yok (örnek: ${sampleCount}, önerilen ≥ ${COMPARISON_MIN_RELIABLE_SAMPLE}).`
    );
  }
  if (!previousAssessment) {
    _pushWarning(
      warnings,
      'NO_PREVIOUS_ASSESSMENT',
      'info',
      'Aynı firma ve şablon için önceki bir değerlendirme bulunamadı.'
    );
  }

  const overallCurrent = currentOverall !== null ? _round(currentOverall, 2) : null;
  const comparison = {
    method: 'same-template',
    templateId: current.template_id,
    templateVersion: _num(current.template_version),
    sampleCount,
    overall: {
      currentScore: overallCurrent,
      peerAverage,
      difference: (overallCurrent !== null && peerAverage !== null)
        ? _round(overallCurrent - peerAverage, 2)
        : null,
    },
    dimensions,
    strongestDimensions,
    weakestDimensions,
    previousAssessment,
    warnings,
  };

  return _plain(comparison);
}

module.exports = {
  buildComparison,
  COMPARISON_ELIGIBLE_STATUSES,
  COMPARISON_MIN_RELIABLE_SAMPLE,
};
