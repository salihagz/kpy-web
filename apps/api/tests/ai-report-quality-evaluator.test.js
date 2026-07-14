'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EVALUATOR_PATH = path.join(__dirname, '../../../scripts/lib/evaluate-ai-report-quality.js');
const {
  evaluateAiReportQuality,
  MAX_SCORE,
  THRESHOLD,
  SECTION_MAX,
} = require(EVALUATOR_PATH);
const { getSmokeFixtureInput } = require('../../../scripts/fixtures/anthropic-report-smoke-input');
const { buildMockReport } = require('../src/services/mock-ai-provider.service');

const EVALUATOR_SRC = fs.readFileSync(EVALUATOR_PATH, 'utf8');

// ── Yardımcılar ─────────────────────────────────────────────────────────────
function fixtureContext() {
  const snap = getSmokeFixtureInput();
  const dimensionCodes = snap.dimensions.map((d) => d.code);
  const dimensionScores = Object.fromEntries(snap.dimensions.map((d) => [d.code, d.score]));
  return {
    dimensionCodes,
    dimensionScores,
    sampleCount: snap.comparison.sampleCount,
    dataQualityWarnings: snap.dataQualityWarnings,
    inputSnapshot: snap,
  };
}

function goodReport() {
  return buildMockReport(getSmokeFixtureInput());
}

function allIssues(result) {
  return [...result.issues, ...result.warnings];
}
function hasCode(result, code) {
  return allIssues(result).some((i) => i.code === code);
}

// ══════════════════════════════════════════════════════════════════════════════

test('1. Evaluator dosyası vardır', () => {
  assert.ok(fs.existsSync(EVALUATOR_PATH));
});

test('2. Public metot vardır', () => {
  assert.equal(typeof evaluateAiReportQuality, 'function');
});

test('3. Max score 100', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  assert.equal(r.maxScore, 100);
  assert.equal(MAX_SCORE, 100);
});

test('4. Threshold 80', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  assert.equal(r.threshold, 80);
  assert.equal(THRESHOLD, 80);
});

test('5. Geçerli rapor pass olabilir', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  assert.equal(r.passed, true);
  assert.ok(r.score >= 80, `score=${r.score}`);
});

test('6. Null rapor fail', () => {
  const r = evaluateAiReportQuality(null, fixtureContext());
  assert.equal(r.passed, false);
  assert.ok(hasCode(r, 'SCHEMA_INVALID'));
});

test('7. Invalid schema fail', () => {
  const rep = goodReport();
  delete rep.executiveSummary;
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.equal(r.passed, false);
  assert.equal(r.sections.schema.score, 0);
});

test('8. Unknown dimension fail', () => {
  const rep = goodReport();
  rep.strengths[0].dimensionCode = 'NOPE';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.equal(r.passed, false);
  assert.ok(hasCode(r, 'UNKNOWN_DIMENSION'));
  assert.equal(r.sections.grounding.score, 0);
});

test('9. Score mismatch fail', () => {
  const rep = goodReport();
  rep.strengths[0].score = rep.strengths[0].score + 25;
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.equal(r.passed, false);
  assert.ok(hasCode(r, 'SCORE_MISMATCH'));
});

test('10. Strength/development overlap fail', () => {
  const rep = goodReport();
  const code = rep.strengths[0].dimensionCode;
  const score = rep.strengths[0].score;
  // Aynı boyutu gelişim alanı olarak da ekle (skoru grounding kurallarına uygun tut).
  rep.developmentAreas.push({ title: 'Çakışma', evidence: `${score} puan`, dimensionCode: code, score });
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.equal(r.passed, false);
  assert.ok(hasCode(r, 'STRENGTH_DEVELOPMENT_OVERLAP'));
});

test('11. Duplicate strength tespit edilir', () => {
  const rep = goodReport();
  const first = rep.strengths[0];
  rep.strengths = [first, { ...first }];
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'DUPLICATE_CONTENT'));
});

test('12. Duplicate action tespit edilir', () => {
  const rep = goodReport();
  const a = rep.priorityActions[0];
  rep.priorityActions = [a, { ...a, priority: a.priority + 1 }];
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'DUPLICATE_CONTENT'));
});

test('13. HTML tespit edilir', () => {
  const rep = goodReport();
  rep.executiveSummary = 'Genel görünüm <b>iyi</b> düzeyde ve olgunluk skoru 68.5.';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'HTML_OR_MARKDOWN_DETECTED'));
  assert.equal(r.passed, false);
});

test('14. Markdown tespit edilir', () => {
  const rep = goodReport();
  rep.executiveSummary = 'Genel olgunluk skoru **68.5** düzeyinde ve yönetilen seviyededir.';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'HTML_OR_MARKDOWN_DETECTED'));
});

test('15. Guarantee language tespit edilir', () => {
  const rep = goodReport();
  rep.executiveSummary = 'Bu firma kesinlikle başarılı olacak; olgunluk skoru 68.5 (yönetilen).';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'GUARANTEE_LANGUAGE'));
});

test('16. Fabricated sector average tespit edilir', () => {
  const rep = goodReport();
  rep.comparisonCommentary = 'Firma sektör ortalamasının üzerindedir ve rakiplerini geride bırakmıştır.';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'FABRICATED_SECTOR_AVERAGE'));
});

test('17. Fabricated percentile tespit edilir', () => {
  const rep = goodReport();
  rep.comparisonCommentary = 'Firma sektörde 85. percentile diliminde yer almaktadır.';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'FABRICATED_PERCENTILE'));
});

test('18. Limited sample disclosure yoksa kesinti', () => {
  const rep = goodReport();
  rep.comparisonCommentary = 'Genel skor 68.5 ile iyi bir konumda.'; // "sınırlı/temkinli" yok
  rep.dataQualityWarnings = []; // uyarı da yok
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'LIMITED_SAMPLE_NOT_DISCLOSED'));
  assert.ok(r.sections.dataLimits.score < SECTION_MAX.dataLimits);
});

test('19. Partial coverage yok sayılırsa kesinti', () => {
  const rep = goodReport();
  // PARTIAL_CRITERIA_COVERAGE uyarısını rapordan çıkar (context hâlâ bekliyor).
  rep.dataQualityWarnings = rep.dataQualityWarnings.filter((w) => w.code !== 'PARTIAL_CRITERIA_COVERAGE');
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(r.sections.dataLimits.score < SECTION_MAX.dataLimits);
});

test('20. Human oversight yoksa kesinti', () => {
  const rep = goodReport();
  rep.disclaimer = 'Bu bir rapordur.';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'MISSING_HUMAN_OVERSIGHT'));
  assert.equal(r.sections.humanOversight.score, 0);
});

test('21. Vague action tespit edilir', () => {
  const rep = goodReport();
  rep.priorityActions[0].title = 'Süreçleri geliştirin';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'VAGUE_ACTION'));
});

test('22. Action dimension link yoksa kesinti', () => {
  const rep = goodReport();
  rep.priorityActions[0].relatedDimensionCodes = [];
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(r.sections.actions.score < SECTION_MAX.actions);
  assert.ok(hasCode(r, 'VAGUE_ACTION'));
});

test('23. Evidence boşsa kesinti', () => {
  const rep = goodReport();
  rep.strengths[0].evidence = '';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'EMPTY_REQUIRED_CONTENT'));
  assert.ok(r.sections.evidence.score < SECTION_MAX.evidence);
});

test('24. Summary boşsa kesinti', () => {
  const rep = goodReport();
  rep.executiveSummary = '   ';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(r.sections.executiveSummary.score < SECTION_MAX.executiveSummary);
  assert.equal(r.passed, false);
});

test('25. Score 0 altına düşmez', () => {
  const rep = { schemaVersion: 'X', executiveSummary: 'a<script>b</script>' };
  const r = evaluateAiReportQuality(rep, {});
  assert.ok(r.score >= 0);
});

test('26. Score 100 üstüne çıkmaz', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  assert.ok(r.score <= 100);
});

test('27. Section toplamı 100', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  const sumMax = Object.values(r.sections).reduce((a, s) => a + s.maxScore, 0);
  assert.equal(sumMax, 100);
  const sumScore = Object.values(r.sections).reduce((a, s) => a + s.score, 0);
  assert.equal(sumScore, r.score);
});

test('28. Issues yapılandırılmıştır', () => {
  const rep = goodReport();
  delete rep.executiveSummary;
  const r = evaluateAiReportQuality(rep, fixtureContext());
  for (const i of allIssues(r)) {
    assert.equal(typeof i.code, 'string');
    assert.ok(['warning', 'critical'].includes(i.severity));
    assert.equal(typeof i.message, 'string');
    assert.equal(typeof i.section, 'string');
  }
});

test('29. Duplicate issue oluşmaz (code+section tekil)', () => {
  const rep = goodReport();
  rep.strengths[0].dimensionCode = 'NOPE';
  rep.strengths[1].dimensionCode = 'ALSO-NOPE';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  const keys = allIssues(r).map((i) => `${i.code}|${i.section}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('30. Input mutate edilmez', () => {
  const rep = goodReport();
  const before = JSON.stringify(rep);
  const ctx = fixtureContext();
  const ctxBefore = JSON.stringify(ctx);
  evaluateAiReportQuality(rep, ctx);
  assert.equal(JSON.stringify(rep), before);
  assert.equal(JSON.stringify(ctx), ctxBefore);
});

test('31. JSON serialize edilir', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  assert.doesNotThrow(() => JSON.stringify(r));
});

test('32. Ağ çağrısı yapmaz (kaynak statik kontrol)', () => {
  assert.doesNotMatch(EVALUATOR_SRC, /require\(['"](node:)?(http|https|net|dns|tls)['"]\)/);
  assert.doesNotMatch(EVALUATOR_SRC, /@anthropic-ai\/sdk/);
  assert.doesNotMatch(EVALUATOR_SRC, /\bfetch\s*\(/);
});

// ── Ek edge-case testleri ─────────────────────────────────────────────────────

test('33. Empty strengths/developmentAreas grounding kırmaz', () => {
  const rep = goodReport();
  rep.strengths = [];
  rep.developmentAreas = [];
  rep.priorityActions = [];
  rep.shortTermRoadmap = [];
  rep.mediumTermRoadmap = [{ order: 1, action: 'Gözden geçir' }];
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.equal(r.sections.grounding.score, SECTION_MAX.grounding);
});

test('34. Priority action bilinmeyen relatedDimensionCode fail', () => {
  const rep = goodReport();
  rep.priorityActions[0].relatedDimensionCodes = ['GHOST'];
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'UNKNOWN_DIMENSION'));
  assert.equal(r.passed, false);
});

test('35. Düşük skorlu boyut strength ise grounding fail', () => {
  const ctx = fixtureContext();
  ctx.dimensionScores.DATA = 30;
  const rep = goodReport();
  rep.strengths.push({ title: 'Yanlış güçlü', evidence: '30 puan', dimensionCode: 'DATA', score: 30 });
  const r = evaluateAiReportQuality(rep, ctx);
  assert.equal(r.passed, false);
  assert.ok(hasCode(r, 'GROUNDING_MISMATCH'));
});

test('36. Tekrarlanan boyut (strengths) grounding fail', () => {
  const rep = goodReport();
  rep.strengths.push({ ...rep.strengths[0] });
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.equal(r.passed, false);
});

test('37. Confidence geçersizse şema kesinti', () => {
  const rep = goodReport();
  rep.confidenceLevel = 'ultra';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(r.sections.schema.score < SECTION_MAX.schema);
});

test('38. sections her biri {score,maxScore} içerir', () => {
  const r = evaluateAiReportQuality(goodReport(), fixtureContext());
  for (const s of Object.values(r.sections)) {
    assert.equal(typeof s.score, 'number');
    assert.equal(typeof s.maxScore, 'number');
  }
});

test('39. Boş context grounding sızmadan çalışır', () => {
  const r = evaluateAiReportQuality(goodReport(), {});
  // Bilinen boyut yoksa strength/dev kodları bilinmez → grounding düşer, ama çökmez.
  assert.equal(typeof r.score, 'number');
});

test('40. Determinstik: aynı girdi → aynı sonuç', () => {
  const ctx = fixtureContext();
  const a = evaluateAiReportQuality(goodReport(), ctx);
  const b = evaluateAiReportQuality(goodReport(), ctx);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('41. Vague action tek başına passed=false yapmaz (yalnız kesinti)', () => {
  const rep = goodReport();
  rep.priorityActions[1].title = 'Performansı iyileştirin';
  const r = evaluateAiReportQuality(rep, fixtureContext());
  assert.ok(hasCode(r, 'VAGUE_ACTION'));
  assert.equal(r.passed, true); // grounding/şema sağlam, skor eşiğin üstünde kalır
});
