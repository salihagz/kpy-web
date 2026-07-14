'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createAiProvider, KNOWN_EXTERNAL_PROVIDERS } = require('../src/services/ai-provider.service');
const { createMockAiProvider, buildMockReport, DISCLAIMER_TEXT } = require('../src/services/mock-ai-provider.service');
const { validateReportOutput } = require('../src/services/ai-report-validation.service');
const { AI_REPORT_LIMITS } = require('../src/models/ai-report-output.constants');

const PROVIDER_SRC_PATH = path.join(__dirname, '../src/services/ai-provider.service.js');
const MOCK_SRC_PATH = path.join(__dirname, '../src/services/mock-ai-provider.service.js');
const providerSrc = fs.readFileSync(PROVIDER_SRC_PATH, 'utf8');
const mockSrc = fs.readFileSync(MOCK_SRC_PATH, 'utf8');

const FORBIDDEN_KEYS = ['password', 'hash', 'salt', 'session', 'csrf', 'token', 'apikey', 'databaseurl', 'sessionsecret', 'authorization', 'cookie'];

function makeSnapshot(o = {}) {
  const criteriaRatio = 'criteriaRatio' in o ? o.criteriaRatio : 0.9;
  const overallScore = 'overallScore' in o ? o.overallScore : 72.5;
  const sampleCount = 'sampleCount' in o ? o.sampleCount : 6;
  return {
    company: { name: o.companyName || 'Demo A.Ş.' },
    summary: { overallScore, maturityLevel: o.maturityLevel || 'optimized' },
    coverage: { criteriaCompletionRatio: criteriaRatio, dimensionCompletionRatio: 1 },
    comparison: {
      sampleCount,
      overall: { currentScore: overallScore, peerAverage: o.peerAverage ?? 60, difference: o.difference ?? 12.5 },
      strongestDimensions: o.strongest || [
        { code: 'A', name: 'Strateji', currentScore: 90 },
        { code: 'C', name: 'Süreç', currentScore: 80 },
        { code: 'E', name: 'Teknoloji', currentScore: 70 },
      ],
      weakestDimensions: o.weakest || [
        { code: 'B', name: 'Kültür', currentScore: 30 },
        { code: 'D', name: 'Veri', currentScore: 45 },
        { code: 'F', name: 'Risk', currentScore: 55 },
      ],
      dimensions: o.compDims || [
        { code: 'A', currentScore: 90, peerAverage: 70 },
        { code: 'B', currentScore: 30, peerAverage: 40 },
      ],
      previousAssessment: null,
    },
    dimensions: o.dimensions || [
      { code: 'A', name: 'Strateji', score: 90 }, { code: 'B', name: 'Kültür', score: 30 },
      { code: 'C', name: 'Süreç', score: 80 }, { code: 'D', name: 'Veri', score: 45 },
      { code: 'E', name: 'Teknoloji', score: 70 }, { code: 'F', name: 'Risk', score: 55 },
    ],
    dataQualityWarnings: o.warnings || [{ code: 'NO_VISIT_LINKED', severity: 'info', message: 'Ziyaret yok' }],
  };
}

function contextFrom(snap) {
  return {
    dimensionCodes: snap.dimensions.map((d) => d.code),
    dimensionScores: Object.fromEntries(snap.dimensions.map((d) => [d.code, d.score])),
    inputSnapshot: snap,
  };
}

async function gen(snap, opts) {
  return createAiProvider({ provider: 'mock' }).generateStructuredReport(snap, opts);
}

function walkKeys(node, cb) {
  if (Array.isArray(node)) node.forEach((n) => walkKeys(n, cb));
  else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) { cb(k); walkKeys(node[k], cb); }
  }
}

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); }
  finally { for (const k of Object.keys(vars)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}

// ══════════════════════════════════════════════════════════════════════════════

test('1. ai-provider.service.js dosyası vardır', () => assert.ok(fs.existsSync(PROVIDER_SRC_PATH)));
test('2. mock-ai-provider.service.js dosyası vardır', () => assert.ok(fs.existsSync(MOCK_SRC_PATH)));

test('3. createAiProvider mock döndürür', () => {
  assert.equal(createAiProvider({ provider: 'mock' }).name, 'mock');
});

test('4. Varsayılan provider mock olur', () => {
  withEnv({ AI_PROVIDER: undefined }, () => assert.equal(createAiProvider().name, 'mock'));
});

test('5. Mock API key istemez', () => {
  withEnv({ AI_API_KEY: undefined }, () => {
    const p = createAiProvider({ provider: 'mock' });
    assert.equal(p.name, 'mock');
  });
});

test('6. Bilinmeyen provider reddedilir (AI_PROVIDER_UNSUPPORTED)', () => {
  assert.throws(() => createAiProvider({ provider: 'zzz-unknown' }), (e) => e.code === 'AI_PROVIDER_UNSUPPORTED');
});

test('7. Provider contract name içerir', () => {
  assert.equal(typeof createAiProvider({ provider: 'mock' }).name, 'string');
});

test('8. Provider contract modelName içerir', () => {
  assert.equal(typeof createAiProvider({ provider: 'mock' }).modelName, 'string');
});

test('9. generateStructuredReport function\'dır', () => {
  assert.equal(typeof createAiProvider({ provider: 'mock' }).generateStructuredReport, 'function');
});

test('10. generateStructuredReport Promise döndürür', () => {
  const ret = createAiProvider({ provider: 'mock' }).generateStructuredReport(makeSnapshot());
  assert.ok(ret && typeof ret.then === 'function');
  return ret;
});

test('11. Aynı input aynı output üretir (deterministik)', async () => {
  const snap = makeSnapshot();
  const [r1, r2] = [await gen(snap), await gen(snap)];
  assert.deepEqual(r1, r2);
  assert.equal(JSON.stringify(r1), JSON.stringify(r2));
});

test('12. Math.random kullanılmaz', () => assert.ok(!mockSrc.includes('Math.random')));
test('13. Date.now / new Date kullanılmaz', () => {
  assert.ok(!mockSrc.includes('Date.now'));
  assert.ok(!mockSrc.includes('new Date'));
});
test('14. Dış fetch kullanılmaz', () => {
  assert.ok(!mockSrc.includes('fetch'));
  assert.ok(!providerSrc.includes('fetch'));
});
test('15. Axios/http/https çağrısı yoktur', () => {
  for (const src of [mockSrc, providerSrc]) {
    for (const bad of ['axios', 'node-fetch', "require('http", 'require("http', "require('https", 'require("https', 'https://', 'http://']) {
      assert.ok(!src.includes(bad), `kaynak "${bad}" içermemeli`);
    }
  }
});

test('16. Input mutate edilmez', async () => {
  const snap = makeSnapshot();
  const clone = JSON.parse(JSON.stringify(snap));
  await gen(snap);
  assert.deepEqual(snap, clone);
});

test('17. Output plain JSON\'dur', async () => {
  const r = await gen(makeSnapshot());
  assert.ok(r && typeof r === 'object' && !Array.isArray(r));
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
});

test('18. Executive summary company adını içerir', async () => {
  const r = await gen(makeSnapshot({ companyName: 'Özgün Firma A.Ş.' }));
  assert.ok(r.executiveSummary.includes('Özgün Firma A.Ş.'));
});

test('19. Executive summary overall score\'a dayanır', async () => {
  const r = await gen(makeSnapshot({ overallScore: 63.5 }));
  assert.ok(r.executiveSummary.includes('63.5'));
});

test('20. Strengths strongestDimensions\'tan gelir', async () => {
  const r = await gen(makeSnapshot());
  assert.deepEqual(r.strengths.map((s) => s.dimensionCode), ['A', 'C', 'E']);
});

test('21. Development areas weakestDimensions\'tan gelir', async () => {
  const r = await gen(makeSnapshot());
  assert.deepEqual(r.developmentAreas.map((d) => d.dimensionCode), ['B', 'D', 'F']);
});

test('22. Strength/development overlap olmaz', async () => {
  const r = await gen(makeSnapshot());
  const s = new Set(r.strengths.map((x) => x.dimensionCode));
  assert.ok(!r.developmentAreas.some((d) => s.has(d.dimensionCode)));
});

test('23. Risk coverage <0.5 → high', async () => {
  const r = await gen(makeSnapshot({ criteriaRatio: 0.4 }));
  assert.ok(r.risks.some((x) => x.severity === 'high' && /kapsam/i.test(x.title)));
});

test('24. Risk coverage <0.8 → medium', async () => {
  const r = await gen(makeSnapshot({ criteriaRatio: 0.7 }));
  assert.ok(r.risks.some((x) => x.severity === 'medium' && /kapsam/i.test(x.title)));
});

test('25. Overall <40 → high risk', async () => {
  const r = await gen(makeSnapshot({ overallScore: 30 }));
  assert.ok(r.risks.some((x) => x.severity === 'high' && /performans/i.test(x.title)));
});

test('26. Overall 40–59.99 → medium risk', async () => {
  const r = await gen(makeSnapshot({ overallScore: 50 }));
  assert.ok(r.risks.some((x) => x.severity === 'medium' && /gelişim/i.test(x.title)));
});

test('27. Sample <5 → kıyaslama riski (medium)', async () => {
  const r = await gen(makeSnapshot({ sampleCount: 3 }));
  assert.ok(r.risks.some((x) => x.severity === 'medium' && /kıyaslama/i.test(x.title)));
});

test('27b. Aynı risk iki kez üretilmez', async () => {
  const r = await gen(makeSnapshot({ criteriaRatio: 0.4 }));
  const titles = r.risks.map((x) => x.title);
  assert.equal(titles.length, new Set(titles).size);
});

test('28. Priority sıralı başlar (1..n)', async () => {
  const r = await gen(makeSnapshot());
  assert.deepEqual(r.priorityActions.map((a) => a.priority), [1, 2, 3]);
});

test('29. İlk iki action short', async () => {
  const r = await gen(makeSnapshot());
  assert.equal(r.priorityActions[0].timeframe, 'short');
  assert.equal(r.priorityActions[1].timeframe, 'short');
});

test('30. Kalan action medium', async () => {
  const r = await gen(makeSnapshot());
  assert.equal(r.priorityActions[2].timeframe, 'medium');
});

test('31. Comparison sample 0 mesajı', async () => {
  const r = await gen(makeSnapshot({ sampleCount: 0 }));
  assert.match(r.comparisonCommentary, /yeterli benzer değerlendirme bulunmuyor/i);
});

test('32. Comparison sample 1–4 sınırlı mesajı', async () => {
  const r = await gen(makeSnapshot({ sampleCount: 3 }));
  assert.match(r.comparisonCommentary, /sınırlı/i);
});

test('33. Comparison sample 5+ fark mesajı', async () => {
  const r = await gen(makeSnapshot({ sampleCount: 8, peerAverage: 60, difference: 12.5 }));
  assert.match(r.comparisonCommentary, /ortalaması/i);
  assert.ok(r.comparisonCommentary.includes('60'));
});

test('34. Percentile yoktur', async () => {
  const r = await gen(makeSnapshot());
  assert.ok(!JSON.stringify(r).toLowerCase().includes('percentile'));
});

test('35. Sektör ortalaması yoktur', async () => {
  const r = await gen(makeSnapshot());
  const s = JSON.stringify(r).toLowerCase();
  assert.ok(!s.includes('sector') && !s.includes('sektör ortalama'));
});

test('36. Confidence low doğru', async () => {
  const r = await gen(makeSnapshot({ criteriaRatio: 0.4 }));
  assert.equal(r.confidenceLevel, 'low');
});

test('37. Confidence medium doğru', async () => {
  const r = await gen(makeSnapshot({ criteriaRatio: 0.7, sampleCount: 8 }));
  assert.equal(r.confidenceLevel, 'medium');
});

test('38. Confidence high doğru', async () => {
  const r = await gen(makeSnapshot({ criteriaRatio: 0.9, sampleCount: 8 }));
  assert.equal(r.confidenceLevel, 'high');
});

test('39. Input warnings taşınır', async () => {
  const r = await gen(makeSnapshot({ warnings: [{ code: 'PARTIAL_CRITERIA_COVERAGE', severity: 'warning', message: 'Kısmi' }] }));
  assert.ok(r.dataQualityWarnings.some((w) => w.code === 'PARTIAL_CRITERIA_COVERAGE'));
});

test('40. Warning duplicate olmaz', async () => {
  const r = await gen(makeSnapshot({ warnings: [
    { code: 'NO_VISIT_LINKED', severity: 'info', message: 'a' },
    { code: 'NO_VISIT_LINKED', severity: 'info', message: 'b' },
  ] }));
  assert.equal(r.dataQualityWarnings.filter((w) => w.code === 'NO_VISIT_LINKED').length, 1);
});

test('41. Disclaimer sabittir', async () => {
  const r = await gen(makeSnapshot());
  assert.equal(r.disclaimer, DISCLAIMER_TEXT);
  assert.equal(r.disclaimer, 'Bu rapor yapay zekâ destekli karar desteği sunar; nihai değerlendirme yetkili uzman tarafından yapılmalıdır.');
});

test('42. Array limitleri aşılmaz', async () => {
  const many = (n, prefix, score) => Array.from({ length: n }, (_, i) => ({ code: `${prefix}${i}`, name: `${prefix}${i}`, currentScore: score }));
  const r = await gen(makeSnapshot({ strongest: many(9, 'S', 90), weakest: many(9, 'W', 30) }));
  assert.ok(r.strengths.length <= AI_REPORT_LIMITS.maxStrengths);
  assert.ok(r.developmentAreas.length <= AI_REPORT_LIMITS.maxDevelopmentAreas);
  assert.ok(r.risks.length <= AI_REPORT_LIMITS.maxRisks);
  assert.ok(r.priorityActions.length <= AI_REPORT_LIMITS.maxPriorityActions);
  assert.ok(r.shortTermRoadmap.length <= AI_REPORT_LIMITS.maxShortTermRoadmapItems);
  assert.ok(r.mediumTermRoadmap.length <= AI_REPORT_LIMITS.maxMediumTermRoadmapItems);
  assert.ok(r.dataQualityWarnings.length <= AI_REPORT_LIMITS.maxDataQualityWarnings);
});

test('43. Secret key output\'ta yoktur', async () => {
  const r = await gen(makeSnapshot());
  walkKeys(r, (k) => {
    const nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    assert.ok(!FORBIDDEN_KEYS.some((f) => nk.includes(f)), `yasak anahtar: ${k}`);
  });
});

test('44. Mock çıktısı validateReportOutput ile geçer (grounding dahil)', async () => {
  const snap = makeSnapshot();
  const r = await gen(snap);
  assert.doesNotThrow(() => validateReportOutput(r, contextFrom(snap)));
});

test('45. Bilinen dış provider anahtar olmadan → CONFIGURATION_REQUIRED', () => {
  withEnv({ AI_API_KEY: undefined }, () => {
    assert.throws(() => createAiProvider({ provider: 'anthropic' }), (e) => e.code === 'AI_PROVIDER_CONFIGURATION_REQUIRED');
  });
});

test('46. Bilinen dış provider anahtarla → UNSUPPORTED (bu sürümde uygulanmadı)', () => {
  assert.throws(() => createAiProvider({ provider: 'openai', apiKey: 'dummy-not-used' }), (e) => e.code === 'AI_PROVIDER_UNSUPPORTED');
  assert.ok(KNOWN_EXTERNAL_PROVIDERS.includes('openai'));
});

test('47. createMockAiProvider varsayılan modelName üretir', () => {
  assert.equal(typeof createMockAiProvider().modelName, 'string');
  assert.ok(createMockAiProvider().modelName.length > 0);
  assert.equal(createMockAiProvider({ modelName: 'özel-model' }).modelName, 'özel-model');
});

test('48. Degenerate snapshot (comparison yok) → geçerli yapı + boş vurgular', async () => {
  const snap = { company: { name: 'X' }, summary: { overallScore: 50, maturityLevel: 'managed' }, coverage: { criteriaCompletionRatio: 0.9 }, dataQualityWarnings: [] };
  const r = await buildMockReport(snap);
  assert.equal(r.strengths.length, 0);
  assert.equal(r.developmentAreas.length, 0);
  assert.ok(Array.isArray(r.mediumTermRoadmap) && r.mediumTermRoadmap.length >= 1); // güvenli fallback
  assert.doesNotThrow(() => validateReportOutput(r, { dimensionCodes: [], dimensionScores: {} }));
});
