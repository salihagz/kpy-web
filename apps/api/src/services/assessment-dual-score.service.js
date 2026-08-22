'use strict';

/**
 * assessment-dual-score.service.js — Kurumsal performans ÇİFT SKOR gösterimi (§1).
 *
 * Mevcut 8 boyut / 40 kriter skor motorunu (assessment-calculation.service) ve açık uçlu
 * tamamlanma (assessment-open-ended-answer.service) + önceki dönem kıyaslamasını (assessment-comparison)
 * BOZMADAN üstüne bir SUNUM katmanı ekler. Yeni bir skor modeli icat etmez:
 *   scoreOutOf5   = overallScore(0-100) / 20
 *   scoreOutOf100 = scoreOutOf5 * 20  (mevcut overallScore ile birebir)
 *
 * Olgunluk (yeni Türkçe sunum seviyesi — DB'deki İngilizce maturity_level DEĞİŞMEZ):
 *   0–20 Başlangıç · 21–40 Gelişmekte · 41–60 Tanımlı · 61–80 Yönetilen · 81–100 Optimize
 *
 * NaN / Infinity / sahte benchmark ÜRETİLMEZ. Eksik veri → açık uyarı (warnings[]).
 *
 * İzin: read → assessments.view.  computeDualScore saf/DB'siz; getDualScore DB sarmalayıcı.
 */

const { validateAssessmentId } = require('../validation/assessments.validation');
const { hasPermission } = require('../auth/permissions');
const { getAssessmentSummary } = require('./assessment-calculation.service');
const { getCompletionSummary } = require('./assessment-open-ended-answer.service');

const MATURITY_TR_BANDS = [
  { max: 20, level: 'Başlangıç' },
  { max: 40, level: 'Gelişmekte' },
  { max: 60, level: 'Tanımlı' },
  { max: 80, level: 'Yönetilen' },
];
const MATURITY_TR_TOP = 'Optimize';

const WARNING_CODES = {
  NO_SCORE: 'DUAL_SCORE_NO_OVERALL_SCORE',
  PARTIAL_DIMENSIONS: 'DUAL_SCORE_PARTIAL_DIMENSIONS',
  OPEN_ENDED_INCOMPLETE: 'DUAL_SCORE_OPEN_ENDED_INCOMPLETE',
  REQUIRED_OPEN_ENDED_MISSING: 'DUAL_SCORE_REQUIRED_OPEN_ENDED_MISSING',
  NO_PREVIOUS: 'DUAL_SCORE_NO_PREVIOUS_ASSESSMENT',
};

function _finiteOrNull(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function _round(v, digits) {
  const n = _finiteOrNull(v);
  if (n === null) return null;
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

/** 0–100 skoru Türkçe olgunluk seviyesine eşler. Geçersiz/eksik → null. */
function mapScoreToTurkishMaturity(scoreOutOf100) {
  const s = _finiteOrNull(scoreOutOf100);
  if (s === null) return null;
  for (const b of MATURITY_TR_BANDS) {
    if (s <= b.max) return b.level;
  }
  return MATURITY_TR_TOP;
}

/**
 * Saf hesap: verilen özet/açık-uçlu/önceki verisinden §1 gösterim nesnesini üretir.
 * DB'ye erişmez. NaN/Infinity guard'lı; eksik veri warnings[]'e yazılır.
 *
 * @param {object} input
 * @param {object} input.overall  { overallScore, scoredDimensionsCount, totalDimensionsCount, completionRatio }
 * @param {Array}  input.dimensions [{ dimensionCode, dimensionName, dimensionScore, scoredCriteriaCount, totalCriteriaCount, completionRatio }]
 * @param {object} [input.openEnded] { total, answered, required, requiredAnswered, percentage, requiredPercentage }
 * @param {object|null} [input.previous] { overallScore, assessmentId?, calculatedAt? }
 */
function computeDualScore(input = {}) {
  const warnings = [];
  const overallIn = input.overall || {};
  const dimsIn = Array.isArray(input.dimensions) ? input.dimensions : [];

  const overallScore = _finiteOrNull(overallIn.overallScore);
  const scoreOutOf100 = overallScore === null ? null : _round(overallScore, 1);
  const scoreOutOf5 = overallScore === null ? null : _round(overallScore / 20, 2);
  const maturityLevel = mapScoreToTurkishMaturity(overallScore);

  if (overallScore === null) {
    warnings.push({ code: WARNING_CODES.NO_SCORE, message: 'Genel skor hesaplanmadı; en az bir kritere skor girin.' });
  }

  // Kriter tamamlanma (tüm boyutlar toplamı).
  let scoredCriteria = 0;
  let totalCriteria = 0;
  for (const d of dimsIn) {
    scoredCriteria += _finiteOrNull(d.scoredCriteriaCount) || 0;
    totalCriteria += _finiteOrNull(d.totalCriteriaCount) || 0;
  }
  const criteriaCompletion = {
    scored: scoredCriteria,
    total: totalCriteria,
    percentage: totalCriteria > 0 ? Math.round((scoredCriteria / totalCriteria) * 100) : 0,
  };

  // Boyut tamamlanma.
  const scoredDimensions = _finiteOrNull(overallIn.scoredDimensionsCount);
  const totalDimensions = _finiteOrNull(overallIn.totalDimensionsCount) || dimsIn.length;
  const dimensionCompletion = {
    scored: scoredDimensions === null ? dimsIn.filter((d) => _finiteOrNull(d.dimensionScore) !== null).length : scoredDimensions,
    total: totalDimensions,
    percentage: totalDimensions > 0
      ? Math.round(((scoredDimensions === null ? dimsIn.filter((d) => _finiteOrNull(d.dimensionScore) !== null).length : scoredDimensions) / totalDimensions) * 100)
      : 0,
  };
  if (dimensionCompletion.total > 0 && dimensionCompletion.scored < dimensionCompletion.total) {
    warnings.push({ code: WARNING_CODES.PARTIAL_DIMENSIONS, message: 'Bazı boyutlar henüz skorlanmadı; genel skor kısmi veriye dayanıyor.' });
  }

  // En güçlü / gelişime açık 3 boyut (yalnız skoru olanlar).
  const scored = dimsIn
    .map((d) => ({
      dimensionCode: d.dimensionCode,
      dimensionName: d.dimensionName,
      dimensionScore: _round(d.dimensionScore, 1),
    }))
    .filter((d) => d.dimensionScore !== null);

  const byDesc = [...scored].sort((a, b) => b.dimensionScore - a.dimensionScore || String(a.dimensionCode).localeCompare(String(b.dimensionCode)));
  const byAsc = [...scored].sort((a, b) => a.dimensionScore - b.dimensionScore || String(a.dimensionCode).localeCompare(String(b.dimensionCode)));
  const topStrengths = byDesc.slice(0, 3);
  const topDevelopmentAreas = byAsc.slice(0, 3);

  // Açık uçlu tamamlanma.
  const oe = input.openEnded || null;
  let openEndedCompletion = null;
  if (oe) {
    openEndedCompletion = {
      total: _finiteOrNull(oe.total) || 0,
      answered: _finiteOrNull(oe.answered) || 0,
      required: _finiteOrNull(oe.required) || 0,
      requiredAnswered: _finiteOrNull(oe.requiredAnswered) || 0,
      percentage: _finiteOrNull(oe.percentage) || 0,
      requiredPercentage: _finiteOrNull(oe.requiredPercentage) || 0,
    };
    if (openEndedCompletion.total > 0 && openEndedCompletion.answered < openEndedCompletion.total) {
      warnings.push({ code: WARNING_CODES.OPEN_ENDED_INCOMPLETE, message: 'Açık uçlu sorular tamamlanmadı.' });
    }
    if (openEndedCompletion.required > 0 && openEndedCompletion.requiredAnswered < openEndedCompletion.required) {
      warnings.push({ code: WARNING_CODES.REQUIRED_OPEN_ENDED_MISSING, message: 'Zorunlu açık uçlu sorular eksik.' });
    }
  }

  // Önceki dönem değişimi (sahte veri üretmez; yoksa null + uyarı).
  let previousComparison = null;
  const prev = input.previous || null;
  const prevScore = prev ? _finiteOrNull(prev.overallScore) : null;
  if (prev && prevScore !== null && overallScore !== null) {
    const delta = _round(overallScore - prevScore, 1);
    previousComparison = {
      previousScoreOutOf100: _round(prevScore, 1),
      previousScoreOutOf5: _round(prevScore / 20, 2),
      currentScoreOutOf100: scoreOutOf100,
      deltaOutOf100: delta,
      direction: delta > 0 ? 'up' : (delta < 0 ? 'down' : 'flat'),
      previousAssessmentId: prev.assessmentId || null,
    };
  } else {
    warnings.push({ code: WARNING_CODES.NO_PREVIOUS, message: 'Karşılaştırılacak önceki dönem değerlendirmesi bulunamadı.' });
  }

  // Güvenli kıyaslama özeti (yalnız kendi verisi; dış benchmark YOK).
  const benchmarkSummary = {
    basis: 'self', // yalnız firmanın kendi geçmişi; sektör/dış benchmark ÜRETİLMEZ
    hasPrevious: Boolean(previousComparison),
    note: previousComparison
      ? 'Kıyaslama yalnızca bu firmanın önceki dönem skoruna göredir.'
      : 'Önceki dönem verisi olmadığından kıyaslama yapılmadı. Sektör/dış benchmark üretilmez.',
  };

  return {
    scoreOutOf5,
    scoreOutOf100,
    maturityLevel,
    criteriaCompletion,
    dimensionCompletion,
    openEndedCompletion,
    topStrengths,
    topDevelopmentAreas,
    previousComparison,
    benchmarkSummary,
    hasData: overallScore !== null,
    warnings,
  };
}

/** DB sarmalayıcı: özet + açık uçlu + önceki dönemi toplar, computeDualScore'a verir. */
async function getDualScore(assessmentId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('getDualScore: pool gereklidir.');
  const idErr = validateAssessmentId(assessmentId);
  if (idErr) return { ok: false, status: 400, error: idErr };
  if (!actor || !hasPermission(actor.role, 'assessments.view')) {
    return { ok: false, status: 403, error: 'Bu işlem için yetkiniz yok.' };
  }

  const summary = await getAssessmentSummary(assessmentId, actor, pool);
  if (!summary.ok) return summary;

  let openEnded = null;
  try {
    const oe = await getCompletionSummary(assessmentId, { pool });
    openEnded = oe && oe.ok ? oe.completion : (oe && oe.completion) || oe;
  } catch { openEnded = null; }

  const previous = await _loadPreviousScore(pool, assessmentId, summary.data);

  const dual = computeDualScore({
    overall: summary.data.overall,
    dimensions: summary.data.dimensions,
    openEnded,
    previous,
  });

  return { ok: true, data: { assessmentId, ...dual } };
}

/** Aynı firmanın bir önceki (bu değerlendirmeden eski) skorlanmış assessment'ının genel skoru. */
async function _loadPreviousScore(pool, assessmentId, currentData) {
  try {
    const res = await pool.query(
      `SELECT s.assessment_id, s.overall_score, s.calculated_at
         FROM assessment_summary s
         JOIN assessments a  ON a.id = s.assessment_id
         JOIN assessments cur ON cur.id = $1
        WHERE s.dimension_id IS NULL
          AND s.overall_score IS NOT NULL
          AND a.company_id = cur.company_id
          AND a.id <> $1
          AND a.created_at < cur.created_at
        ORDER BY a.created_at DESC
        LIMIT 1`,
      [assessmentId]
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return { overallScore: r.overall_score, assessmentId: r.assessment_id, calculatedAt: r.calculated_at };
  } catch {
    return null;
  }
}

module.exports = {
  computeDualScore,
  mapScoreToTurkishMaturity,
  getDualScore,
  WARNING_CODES,
  MATURITY_TR_BANDS,
};
