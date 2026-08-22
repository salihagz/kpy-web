'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  computeDualScore,
  mapScoreToTurkishMaturity,
  WARNING_CODES,
} = require('../src/services/assessment-dual-score.service');

function baseInput(overrides = {}) {
  return {
    overall: { overallScore: 72, scoredDimensionsCount: 8, totalDimensionsCount: 8, completionRatio: 1 },
    dimensions: [
      { dimensionCode: 'A', dimensionName: 'Strateji', dimensionScore: 90, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'B', dimensionName: 'Finans', dimensionScore: 80, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'C', dimensionName: 'Operasyon', dimensionScore: 75, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'D', dimensionName: 'İK', dimensionScore: 70, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'E', dimensionName: 'Müşteri', dimensionScore: 65, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'F', dimensionName: 'ESG', dimensionScore: 60, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'G', dimensionName: 'Dijital', dimensionScore: 55, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
      { dimensionCode: 'H', dimensionName: 'Risk', dimensionScore: 45, scoredCriteriaCount: 5, totalCriteriaCount: 5 },
    ],
    openEnded: { total: 20, answered: 20, required: 10, requiredAnswered: 10, percentage: 100, requiredPercentage: 100 },
    previous: { overallScore: 66, assessmentId: 'prev-1' },
    ...overrides,
  };
}

// ── Maturity mapping ─────────────────────────────────────────────
test('1. maturity: 0-20 → Başlangıç', () => {
  assert.equal(mapScoreToTurkishMaturity(0), 'Başlangıç');
  assert.equal(mapScoreToTurkishMaturity(20), 'Başlangıç');
});
test('2. maturity: 21-40 → Gelişmekte', () => {
  assert.equal(mapScoreToTurkishMaturity(20.1), 'Gelişmekte');
  assert.equal(mapScoreToTurkishMaturity(40), 'Gelişmekte');
});
test('3. maturity: 41-60 → Tanımlı', () => {
  assert.equal(mapScoreToTurkishMaturity(41), 'Tanımlı');
  assert.equal(mapScoreToTurkishMaturity(60), 'Tanımlı');
});
test('4. maturity: 61-80 → Yönetilen', () => {
  assert.equal(mapScoreToTurkishMaturity(61), 'Yönetilen');
  assert.equal(mapScoreToTurkishMaturity(80), 'Yönetilen');
});
test('5. maturity: 81-100 → Optimize', () => {
  assert.equal(mapScoreToTurkishMaturity(81), 'Optimize');
  assert.equal(mapScoreToTurkishMaturity(100), 'Optimize');
});
test('6. maturity: null/NaN/Infinity → null', () => {
  assert.equal(mapScoreToTurkishMaturity(null), null);
  assert.equal(mapScoreToTurkishMaturity(undefined), null);
  assert.equal(mapScoreToTurkishMaturity(NaN), null);
  assert.equal(mapScoreToTurkishMaturity(Infinity), null);
});

// ── Dual score core ─────────────────────────────────────────────
test('7. scoreOutOf5 = overall/20, scoreOutOf100 = overall', () => {
  const r = computeDualScore(baseInput());
  assert.equal(r.scoreOutOf100, 72);
  assert.equal(r.scoreOutOf5, 3.6);
  assert.equal(r.maturityLevel, 'Yönetilen');
});
test('8. scoreOutOf5 rounds to 2 decimals', () => {
  const r = computeDualScore(baseInput({ overall: { overallScore: 73.33, scoredDimensionsCount: 8, totalDimensionsCount: 8 } }));
  assert.equal(r.scoreOutOf5, 3.67);
  assert.equal(r.scoreOutOf100, 73.3);
});
test('9. null overall score → null scores + NO_SCORE warning + hasData false', () => {
  const r = computeDualScore({ overall: { overallScore: null, totalDimensionsCount: 8 }, dimensions: [] });
  assert.equal(r.scoreOutOf5, null);
  assert.equal(r.scoreOutOf100, null);
  assert.equal(r.maturityLevel, null);
  assert.equal(r.hasData, false);
  assert.ok(r.warnings.some((w) => w.code === WARNING_CODES.NO_SCORE));
});
test('10. Infinity overall → treated as no score (no NaN/Infinity leaks)', () => {
  const r = computeDualScore({ overall: { overallScore: Infinity, totalDimensionsCount: 8 }, dimensions: [] });
  assert.equal(r.scoreOutOf100, null);
  assert.equal(r.scoreOutOf5, null);
});
test('11. criteria completion aggregates across dimensions', () => {
  const r = computeDualScore(baseInput());
  assert.equal(r.criteriaCompletion.scored, 40);
  assert.equal(r.criteriaCompletion.total, 40);
  assert.equal(r.criteriaCompletion.percentage, 100);
});
test('12. partial criteria completion', () => {
  const input = baseInput();
  input.dimensions[0].scoredCriteriaCount = 2;
  const r = computeDualScore(input);
  assert.equal(r.criteriaCompletion.scored, 37);
  assert.equal(r.criteriaCompletion.percentage, Math.round((37 / 40) * 100));
});
test('13. dimension completion partial → PARTIAL_DIMENSIONS warning', () => {
  const r = computeDualScore(baseInput({ overall: { overallScore: 72, scoredDimensionsCount: 6, totalDimensionsCount: 8 } }));
  assert.equal(r.dimensionCompletion.scored, 6);
  assert.equal(r.dimensionCompletion.total, 8);
  assert.equal(r.dimensionCompletion.percentage, 75);
  assert.ok(r.warnings.some((w) => w.code === WARNING_CODES.PARTIAL_DIMENSIONS));
});
test('14. top 3 strengths are highest-scored dimensions', () => {
  const r = computeDualScore(baseInput());
  assert.deepEqual(r.topStrengths.map((d) => d.dimensionCode), ['A', 'B', 'C']);
});
test('15. top 3 development areas are lowest-scored dimensions', () => {
  const r = computeDualScore(baseInput());
  assert.deepEqual(r.topDevelopmentAreas.map((d) => d.dimensionCode), ['H', 'G', 'F']);
});
test('16. dimensions without score excluded from strengths/dev', () => {
  const input = baseInput();
  input.dimensions[7].dimensionScore = null; // H
  const r = computeDualScore(input);
  assert.ok(!r.topStrengths.some((d) => d.dimensionCode === 'H'));
  assert.ok(!r.topDevelopmentAreas.some((d) => d.dimensionCode === 'H'));
});
test('17. open-ended completion reflected', () => {
  const r = computeDualScore(baseInput());
  assert.equal(r.openEndedCompletion.percentage, 100);
  assert.equal(r.openEndedCompletion.requiredPercentage, 100);
});
test('18. incomplete open-ended → warnings', () => {
  const r = computeDualScore(baseInput({ openEnded: { total: 20, answered: 12, required: 10, requiredAnswered: 7, percentage: 60, requiredPercentage: 70 } }));
  assert.ok(r.warnings.some((w) => w.code === WARNING_CODES.OPEN_ENDED_INCOMPLETE));
  assert.ok(r.warnings.some((w) => w.code === WARNING_CODES.REQUIRED_OPEN_ENDED_MISSING));
});
test('19. previous comparison computes delta + direction', () => {
  const r = computeDualScore(baseInput());
  assert.equal(r.previousComparison.deltaOutOf100, 6);
  assert.equal(r.previousComparison.direction, 'up');
  assert.equal(r.previousComparison.previousScoreOutOf5, 3.3);
});
test('20. no previous → null + NO_PREVIOUS warning + benchmark self basis', () => {
  const r = computeDualScore(baseInput({ previous: null }));
  assert.equal(r.previousComparison, null);
  assert.ok(r.warnings.some((w) => w.code === WARNING_CODES.NO_PREVIOUS));
  assert.equal(r.benchmarkSummary.basis, 'self');
  assert.equal(r.benchmarkSummary.hasPrevious, false);
});
test('21. benchmark never fabricates external/sector data', () => {
  const r = computeDualScore(baseInput());
  assert.equal(r.benchmarkSummary.basis, 'self');
  const serialized = JSON.stringify(r.benchmarkSummary).toLowerCase();
  assert.ok(!serialized.includes('sektör ortalama'));
  assert.ok(!serialized.includes('percentile'));
});
test('22. down direction when score decreases', () => {
  const r = computeDualScore(baseInput({ previous: { overallScore: 80 } }));
  assert.equal(r.previousComparison.direction, 'down');
  assert.equal(r.previousComparison.deltaOutOf100, -8);
});
test('23. flat direction when equal', () => {
  const r = computeDualScore(baseInput({ previous: { overallScore: 72 } }));
  assert.equal(r.previousComparison.direction, 'flat');
});
test('24. no dimensions → empty strengths, zero completion, no crash', () => {
  const r = computeDualScore({ overall: { overallScore: null, totalDimensionsCount: 0 }, dimensions: [] });
  assert.deepEqual(r.topStrengths, []);
  assert.equal(r.criteriaCompletion.percentage, 0);
  assert.equal(r.dimensionCompletion.percentage, 0);
});
test('25. output is JSON-serializable and contains no NaN/Infinity', () => {
  const s = JSON.stringify(computeDualScore(baseInput({ overall: { overallScore: NaN, totalDimensionsCount: 8 } })));
  assert.ok(!s.includes('NaN'));
  assert.ok(!s.includes('Infinity'));
  assert.ok(!s.includes('null,null')); // sanity: structured
});
test('26. missing openEnded → openEndedCompletion null, no crash', () => {
  const r = computeDualScore(baseInput({ openEnded: undefined }));
  assert.equal(r.openEndedCompletion, null);
});
