'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  validateReportOutput,
  sanitizeReportOutput,
  CODE_INVALID,
  CODE_SECURITY,
  CODE_GROUNDING,
  CODE_LIMIT,
} = require('../src/services/ai-report-validation.service');
const { AI_REPORT_LIMITS } = require('../src/models/ai-report-output.constants');

const VALIDATION_SRC = fs.readFileSync(path.join(__dirname, '../src/services/ai-report-validation.service.js'), 'utf8');
const MOCK_SRC = fs.readFileSync(path.join(__dirname, '../src/services/mock-ai-provider.service.js'), 'utf8');
const PROVIDER_SRC = fs.readFileSync(path.join(__dirname, '../src/services/ai-provider.service.js'), 'utf8');

const CTX = { dimensionCodes: ['A', 'B', 'C'], dimensionScores: { A: 90, B: 30, C: 60 }, inputSnapshot: {} };

function validOutput() {
  return {
    schemaVersion: '1.0',
    executiveSummary: 'Genel değerlendirme özeti metni.',
    strengths: [{ title: 'A güçlü', evidence: 'A skoru 90', dimensionCode: 'A', score: 90 }],
    developmentAreas: [{ title: 'B zayıf', evidence: 'B skoru 30', dimensionCode: 'B', score: 30 }],
    risks: [{ title: 'Veri riski', severity: 'medium', evidence: 'Kapsam kısmi' }],
    priorityActions: [{ title: 'B iyileştir', priority: 1, timeframe: 'short', rationale: 'B düşük', relatedDimensionCodes: ['B'] }],
    comparisonCommentary: 'Kıyaslama verisi sınırlı.',
    shortTermRoadmap: [{ order: 1, action: 'Kısa vade eylem' }],
    mediumTermRoadmap: [{ order: 1, action: 'Orta vade eylem' }],
    dataQualityWarnings: [{ code: 'NO_VISIT_LINKED', message: 'Ziyaret yok' }],
    confidenceLevel: 'medium',
    disclaimer: 'Bu rapor karar desteği sunar; nihai değerlendirme uzman tarafından yapılır.',
  };
}

function expectCode(fn, code) {
  assert.throws(fn, (e) => e.code === code, `beklenen kod: ${code}`);
}

function walk(node, cb) {
  if (Array.isArray(node)) node.forEach((n) => walk(n, cb));
  else if (node && typeof node === 'object') { for (const k of Object.keys(node)) { cb(k, node[k]); walk(node[k], cb); } }
}

// ══════════════════════════════════════════════════════════════════════════════

test('1. Validation service vardır (validate + sanitize fonksiyon)', () => {
  assert.equal(typeof validateReportOutput, 'function');
  assert.equal(typeof sanitizeReportOutput, 'function');
});

test('2. Geçerli output kabul edilir', () => {
  assert.doesNotThrow(() => validateReportOutput(validOutput(), CTX));
  assert.equal(validateReportOutput(validOutput(), CTX).schemaVersion, '1.0');
});

test('3. Null output reddedilir', () => expectCode(() => validateReportOutput(null, CTX), CODE_INVALID));
test('4. Array top-level reddedilir', () => expectCode(() => validateReportOutput([], CTX), CODE_INVALID));

test('5. schemaVersion yok reddedilir', () => {
  const o = validOutput(); delete o.schemaVersion;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('6. Yanlış schemaVersion reddedilir', () => {
  const o = validOutput(); o.schemaVersion = '2.0';
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('7. executiveSummary boş reddedilir', () => {
  const o = validOutput(); o.executiveSummary = '   ';
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('8. strengths array değil reddedilir', () => {
  const o = validOutput(); o.strengths = {};
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('9. developmentAreas array değil reddedilir', () => {
  const o = validOutput(); o.developmentAreas = 'x';
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('10. risks array değil reddedilir', () => {
  const o = validOutput(); o.risks = null;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('11. priorityActions array değil reddedilir', () => {
  const o = validOutput(); o.priorityActions = 5;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('12. confidence geçersiz reddedilir', () => {
  const o = validOutput(); o.confidenceLevel = 'ultra';
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('13. risk severity geçersiz reddedilir', () => {
  const o = validOutput(); o.risks[0].severity = 'critical-plus';
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('14. action timeframe geçersiz reddedilir', () => {
  const o = validOutput(); o.priorityActions[0].timeframe = 'long';
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('15. priority 0 reddedilir', () => {
  const o = validOutput(); o.priorityActions[0].priority = 0;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('16. priority duplicate reddedilir', () => {
  const o = validOutput();
  o.priorityActions = [
    { title: 'a', priority: 1, timeframe: 'short', rationale: '', relatedDimensionCodes: ['B'] },
    { title: 'b', priority: 1, timeframe: 'short', rationale: '', relatedDimensionCodes: ['B'] },
  ];
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('17. priority sırasız reddedilir', () => {
  const o = validOutput();
  o.priorityActions = [
    { title: 'a', priority: 2, timeframe: 'short', rationale: '', relatedDimensionCodes: ['B'] },
    { title: 'b', priority: 1, timeframe: 'short', rationale: '', relatedDimensionCodes: ['B'] },
  ];
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('18. roadmap order duplicate reddedilir', () => {
  const o = validOutput(); o.shortTermRoadmap = [{ order: 1, action: 'x' }, { order: 1, action: 'y' }];
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('19. roadmap order sırasız reddedilir', () => {
  const o = validOutput(); o.mediumTermRoadmap = [{ order: 2, action: 'x' }, { order: 1, action: 'y' }];
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('20. text max length aşımı reddedilir', () => {
  const o = validOutput(); o.executiveSummary = 'a'.repeat(AI_REPORT_LIMITS.executiveSummaryMaxLength + 1);
  expectCode(() => validateReportOutput(o, CTX), CODE_LIMIT);
});
test('21. array max limit aşımı reddedilir', () => {
  const o = validOutput();
  o.strengths = Array.from({ length: AI_REPORT_LIMITS.maxStrengths + 1 }, () => ({ title: 'A', evidence: 'e', dimensionCode: 'A', score: 90 }));
  expectCode(() => validateReportOutput(o, CTX), CODE_LIMIT);
});
test('22. score NaN reddedilir', () => {
  const o = validOutput(); o.strengths[0].score = NaN;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('23. score Infinity reddedilir', () => {
  const o = validOutput(); o.strengths[0].score = Infinity;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('24. score <0 reddedilir', () => {
  const o = validOutput(); o.strengths[0].score = -1;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('25. score >100 reddedilir', () => {
  const o = validOutput(); o.strengths[0].score = 101;
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});
test('26. boş item reddedilir', () => {
  const o = validOutput(); o.strengths = [{}];
  expectCode(() => validateReportOutput(o, CTX), CODE_INVALID);
});

test('27. Bilinmeyen dimension strength reddedilir', () => {
  const o = validOutput(); o.strengths = [{ title: 'Z', evidence: 'e', dimensionCode: 'Z', score: 90 }]; o.developmentAreas = [];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('28. Bilinmeyen dimension development reddedilir', () => {
  const o = validOutput(); o.developmentAreas = [{ title: 'Z', evidence: 'e', dimensionCode: 'Z', score: 30 }]; o.strengths = [];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('29. Bilinmeyen relatedDimensionCode reddedilir', () => {
  const o = validOutput(); o.priorityActions[0].relatedDimensionCodes = ['Z'];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('30. Score context ile eşleşmezse reddedilir', () => {
  const o = validOutput(); o.strengths[0].score = 55; // ctx A=90
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('31. Strength score <40 reddedilir', () => {
  const o = validOutput();
  o.strengths = [{ title: 'B', evidence: 'e', dimensionCode: 'B', score: 30 }]; // ctx B=30, <40
  o.developmentAreas = [];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('32. Development score >=80 reddedilir', () => {
  const o = validOutput();
  o.developmentAreas = [{ title: 'A', evidence: 'e', dimensionCode: 'A', score: 90 }]; // ctx A=90, >=80
  o.strengths = [];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('33. Strength duplicate dimension reddedilir', () => {
  const o = validOutput();
  o.strengths = [
    { title: 'A', evidence: 'e', dimensionCode: 'A', score: 90 },
    { title: 'A2', evidence: 'e', dimensionCode: 'A', score: 90 },
  ];
  o.developmentAreas = [];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('34. Development duplicate dimension reddedilir', () => {
  const o = validOutput();
  o.developmentAreas = [
    { title: 'B', evidence: 'e', dimensionCode: 'B', score: 30 },
    { title: 'B2', evidence: 'e', dimensionCode: 'B', score: 30 },
  ];
  o.strengths = [];
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});
test('35. Overlap (aynı boyut strength+development) reddedilir', () => {
  const o = validOutput();
  o.strengths = [{ title: 'C', evidence: 'e', dimensionCode: 'C', score: 60 }];
  o.developmentAreas = [{ title: 'C', evidence: 'e', dimensionCode: 'C', score: 60 }]; // ctx C=60
  expectCode(() => validateReportOutput(o, CTX), CODE_GROUNDING);
});

test('36. password anahtarı reddedilir', () => {
  const o = validOutput(); o.password = 'x';
  expectCode(() => validateReportOutput(o, CTX), CODE_SECURITY);
});
test('37. token anahtarı reddedilir', () => {
  const o = validOutput(); o.userToken = 'x';
  expectCode(() => validateReportOutput(o, CTX), CODE_SECURITY);
});
test('38. authorization/cookie anahtarı reddedilir', () => {
  const a = validOutput(); a.authorization = 'Bearer x';
  expectCode(() => validateReportOutput(a, CTX), CODE_SECURITY);
  const c = validOutput(); c.cookie = 'sid=1';
  expectCode(() => validateReportOutput(c, CTX), CODE_SECURITY);
});
test('39. hash/salt anahtarı reddedilir', () => {
  const h = validOutput(); h.passwordHash = 'x';
  expectCode(() => validateReportOutput(h, CTX), CODE_SECURITY);
  const s = validOutput(); s.salt = 'x';
  expectCode(() => validateReportOutput(s, CTX), CODE_SECURITY);
});
test('40. script tag reddedilir', () => {
  const o = validOutput(); o.executiveSummary = '<script>alert(1)</script>';
  expectCode(() => validateReportOutput(o, CTX), CODE_SECURITY);
});
test('41. javascript: reddedilir', () => {
  const o = validOutput(); o.disclaimer = 'Bak: javascript:alert(1) tıkla.';
  expectCode(() => validateReportOutput(o, CTX), CODE_SECURITY);
});
test('42. onerror/onload reddedilir', () => {
  const e = validOutput(); e.comparisonCommentary = 'x onerror=alert(1)';
  expectCode(() => validateReportOutput(e, CTX), CODE_SECURITY);
  const l = validOutput(); l.comparisonCommentary = 'x onload=alert(1)';
  expectCode(() => validateReportOutput(l, CTX), CODE_SECURITY);
});
test('43. iframe/object/embed reddedilir', () => {
  for (const html of ['<iframe src=x></iframe>', '<object data=x></object>', '<embed src=x>']) {
    const o = validOutput(); o.executiveSummary = 'Metin ' + html;
    expectCode(() => validateReportOutput(o, CTX), CODE_SECURITY);
  }
});
test('44. Null byte / kontrol karakteri reddedilir', () => {
  const o = validOutput(); o.executiveSummary = 'a' + String.fromCharCode(0) + 'b';
  expectCode(() => validateReportOutput(o, CTX), CODE_SECURITY);
});

test('45. sanitize trim yapar', () => {
  const o = validOutput(); o.executiveSummary = '   Merhaba dünya   ';
  assert.equal(sanitizeReportOutput(o, CTX).executiveSummary, 'Merhaba dünya');
});
test('46. sanitize newline normalize eder', () => {
  const o = validOutput(); o.executiveSummary = 'satır1\r\nsatır2';
  assert.equal(sanitizeReportOutput(o, CTX).executiveSummary, 'satır1\nsatır2');
});
test('47. sanitize çoklu boşluğu sadeleştirir', () => {
  const o = validOutput(); o.executiveSummary = 'çok     boşluk';
  assert.equal(sanitizeReportOutput(o, CTX).executiveSummary, 'çok boşluk');
});
test('48. sanitize input mutate etmez', () => {
  const o = validOutput(); o.executiveSummary = '  trimlensin  ';
  const clone = JSON.parse(JSON.stringify(o));
  sanitizeReportOutput(o, CTX);
  assert.deepEqual(o, clone);
});
test('49. unknown field politikası (sanitize eler)', () => {
  const o = validOutput();
  o.extraTop = 'atılmalı';
  o.strengths[0].extraItem = 'atılmalı';
  const clean = sanitizeReportOutput(o, CTX);
  assert.ok(!('extraTop' in clean));
  assert.ok(!('extraItem' in clean.strengths[0]));
});
test('50. sanitize gizli malicious payload\'ı sessizce temizlemez (throw)', () => {
  const o = validOutput(); o.hiddenExtra = '<script>evil()</script>'; // bilinmeyen alanda HTML
  expectCode(() => sanitizeReportOutput(o, CTX), CODE_SECURITY);
});
test('51. sanitize output JSON serialize edilebilir', () => {
  const clean = sanitizeReportOutput(validOutput(), CTX);
  assert.deepEqual(JSON.parse(JSON.stringify(clean)), clean);
});
test('52. sanitize output\'ta undefined yoktur', () => {
  const clean = sanitizeReportOutput(validOutput(), CTX);
  walk(clean, (k, v) => assert.notEqual(v, undefined, `undefined @ ${k}`));
});
test('53. evidence max length aşımı reddedilir (LIMIT)', () => {
  const o = validOutput(); o.strengths[0].evidence = 'e'.repeat(AI_REPORT_LIMITS.evidenceMaxLength + 1);
  expectCode(() => validateReportOutput(o, CTX), CODE_LIMIT);
});
test('54. dataQualityWarnings adet limiti aşımı reddedilir (LIMIT)', () => {
  const o = validOutput();
  o.dataQualityWarnings = Array.from({ length: AI_REPORT_LIMITS.maxDataQualityWarnings + 1 }, (_, i) => ({ code: 'W' + i, message: 'm' }));
  expectCode(() => validateReportOutput(o, CTX), CODE_LIMIT);
});

test('55. Public schema kirlenmez — servisler DB\'ye dokunmaz', () => {
  for (const src of [VALIDATION_SRC, MOCK_SRC, PROVIDER_SRC]) {
    for (const bad of ["require('pg')", 'require("pg")', 'pool.query', 'pool.connect', 'DATABASE_URL', 'INSERT INTO', 'SELECT ']) {
      assert.ok(!src.includes(bad), `servis DB'ye dokunmamalı: "${bad}"`);
    }
  }
});

// ── Sektör araştırması (sistemce enjekte edilen grounded dış veri) ────────────
test('S1. sanitize sectorResearch\'ü güvenli URL\'lerle korur', () => {
  const o = validOutput();
  o.sectorResearch = {
    sector: 'Üretim',
    summary: 'OEE ortalaması %55-65.',
    sources: [
      { url: 'https://godlan.com/oee', title: 'OEE Benchmarks' },
      { url: 'ftp://ornek.com/dosya', title: 'Geçersiz şema' }, // http(s) değil → elenmeli
      { url: 'http://ornek.com/rapor', title: 'Rapor' },
    ],
    grounded: true,
    provider: 'anthropic',
  };
  const clean = sanitizeReportOutput(o, CTX);
  assert.ok(clean.sectorResearch, 'sectorResearch korunmalı');
  assert.equal(clean.sectorResearch.grounded, true);
  assert.equal(clean.sectorResearch.sources.length, 2, 'yalnız http(s) kaynaklar kalmalı');
  assert.ok(clean.sectorResearch.sources.every((s) => /^https?:\/\//i.test(s.url)));
});

test('S2. sectorResearch yoksa çıktıya eklenmez', () => {
  const clean = sanitizeReportOutput(validOutput(), CTX);
  assert.ok(!('sectorResearch' in clean));
});
