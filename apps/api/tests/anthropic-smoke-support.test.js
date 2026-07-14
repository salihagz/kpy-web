'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../../');
const FIXTURE_PATH = path.join(ROOT, 'scripts/fixtures/anthropic-report-smoke-input.js');
const SCRIPT_PATH = path.join(ROOT, 'scripts/anthropic-ai-report-smoke.js');
const PKG_PATH = path.join(ROOT, 'package.json');

const { getSmokeFixtureInput, SMOKE_FIXTURE_INPUT } = require(FIXTURE_PATH);
const smoke = require(SCRIPT_PATH);
const { createAiProvider } = require('../src/services/ai-provider.service');

const FIXTURE_SRC = fs.readFileSync(FIXTURE_PATH, 'utf8');
const SCRIPT_SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const PKG = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function fixtureJson() {
  return JSON.stringify(getSmokeFixtureInput());
}

// Env'i geçici temizleyip geri yükleyen yardımcı (canlı mod ağ çağrısı yapmasın).
function withClearedAiEnv(fn) {
  const saved = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODEL: process.env.AI_MODEL,
  };
  delete process.env.AI_PROVIDER;
  delete process.env.AI_API_KEY;
  delete process.env.AI_MODEL;
  try { return fn(); }
  finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════

test('33. Sentetik fixture dosyası vardır', () => {
  assert.ok(fs.existsSync(FIXTURE_PATH));
  assert.equal(typeof getSmokeFixtureInput, 'function');
});

test('34. Fixture gerçek firma içermez (sentetik işaretli)', () => {
  const snap = getSmokeFixtureInput();
  assert.equal(snap.company.companyCode, 'SYNTH-001');
  assert.match(snap.company.name, /Sentetik/i);
});

test('35. Fixture UUID içermez', () => {
  assert.doesNotMatch(fixtureJson(), UUID_RE);
});

test('36. Fixture PII içermez (e-posta/kullanıcı adı yok)', () => {
  const json = fixtureJson();
  assert.doesNotMatch(json, /@/);
  assert.doesNotMatch(json.toLowerCase(), /"(email|username|createdby|updatedby|approvedby)"/);
});

test('37. Fixture secret içermez', () => {
  const json = fixtureJson().toLowerCase();
  for (const token of ['password', 'apikey', 'api_key', 'secret', 'token', 'authorization', 'cookie', 'sessionsecret']) {
    assert.ok(!json.includes(token), `secret token sızmış: ${token}`);
  }
});

test('38. Fixture immutable/deep clone (çağrılar bağımsız)', () => {
  const a = getSmokeFixtureInput();
  const b = getSmokeFixtureInput();
  assert.notEqual(a, b); // farklı referans
  assert.deepEqual(a, b); // aynı içerik
  a.company.name = 'DEĞİŞTİ';
  a.dimensions[0].score = -999;
  const c = getSmokeFixtureInput();
  assert.equal(c.company.name, 'Sentetik Üretim Test A.Ş.'); // kaynak etkilenmedi
  assert.equal(c.dimensions[0].score, 78);
});

test('39. Kaynak şablon deep-frozen (mutate edilemez)', () => {
  assert.ok(Object.isFrozen(SMOKE_FIXTURE_INPUT));
  assert.ok(Object.isFrozen(SMOKE_FIXTURE_INPUT.company));
  assert.ok(Object.isFrozen(SMOKE_FIXTURE_INPUT.dimensions));
});

test('40. Fixture 8 boyut + doğru strongest/weakest içerir', () => {
  const snap = getSmokeFixtureInput();
  assert.equal(snap.dimensions.length, 8);
  assert.deepEqual(snap.comparison.strongestDimensions.map((d) => d.code), ['STRATEGY', 'DIGITAL', 'GOVERNANCE']);
  assert.deepEqual(snap.comparison.weakestDimensions.map((d) => d.code), ['DATA', 'SUSTAINABILITY', 'PEOPLE']);
});

test('41. Offline script API key İSTEMEZ (env temiz iken çalışır)', async () => {
  await withClearedAiEnv(async () => {
    const logs = [];
    const r = await smoke.runOffline({ logger: (m) => logs.push(m) });
    assert.equal(r.provider, 'mock');
    assert.equal(r.result, 'PASS');
  });
});

test('42. Offline script MOCK sağlayıcı kullanır', async () => {
  const r = await smoke.runOffline({ logger: () => {} });
  assert.equal(r.provider, 'mock');
});

test('43. Offline script ağ çağrısı yapmaz (mock provider, statik kontrol)', () => {
  // Offline mod açıkça provider:'mock' ister; anthropic/http kullanımı yok.
  assert.match(SCRIPT_SRC, /createAiProvider\(\{\s*provider:\s*'mock'\s*\}\)/);
  assert.doesNotMatch(SCRIPT_SRC, /require\(['"](node:)?(http|https|net)['"]\)/);
  assert.doesNotMatch(SCRIPT_SRC, /@anthropic-ai\/sdk/);
});

test('44. Offline script quality evaluator çalıştırır', () => {
  assert.match(SCRIPT_SRC, /evaluate-ai-report-quality/);
  assert.match(SCRIPT_SRC, /evaluateAiReportQuality\(/);
});

test('45. Offline script validation çalıştırır', () => {
  assert.match(SCRIPT_SRC, /sanitizeReportOutput\(/);
});

test('46. Offline sonucu güvenli özet alanları içerir', async () => {
  const r = await smoke.runOffline({ logger: () => {} });
  for (const f of ['mode', 'provider', 'model', 'schemaValid', 'validationValid', 'groundingValid',
    'confidenceLevel', 'strengthCount', 'developmentAreaCount', 'riskCount', 'actionCount',
    'qualityScore', 'threshold', 'result']) {
    assert.ok(Object.prototype.hasOwnProperty.call(r, f), `alan yok: ${f}`);
  }
});

test('47. Live env eksikse ağ çağrısı YOK', async () => {
  await withClearedAiEnv(async () => {
    const r = await smoke.runLive({ logger: () => {} });
    assert.equal(r.networkCalled, false);
  });
});

test('48. Live env eksikse güvenli code döner', async () => {
  await withClearedAiEnv(async () => {
    const logs = [];
    const r = await smoke.runLive({ logger: (m) => logs.push(m) });
    assert.equal(r.result, smoke.RESULT_CONFIG_REQUIRED);
    assert.equal(r.result, 'ANTHROPIC_SMOKE_CONFIGURATION_REQUIRED');
    assert.ok(logs.some((l) => l.includes('ANTHROPIC_SMOKE_CONFIGURATION_REQUIRED')));
  });
});

test('49. API key loglanmaz (kaynak + çıktı)', async () => {
  // Kaynak: ham AI_API_KEY değeri hiçbir log satırına konmuyor.
  assert.doesNotMatch(SCRIPT_SRC, /log\([^)]*process\.env\.AI_API_KEY/);
  assert.doesNotMatch(SCRIPT_SRC, /\$\{[^}]*AI_API_KEY[^}]*\}/);
  const logs = [];
  await smoke.runOffline({ logger: (m) => logs.push(m) });
  assert.ok(!logs.join('\n').toLowerCase().includes('apikey'));
});

test('50. Prompt loglanmaz', () => {
  assert.doesNotMatch(SCRIPT_SRC, /log\([^)]*(system|user|prompt)/i);
});

test('51. Tam input loglanmaz', async () => {
  const logs = [];
  await smoke.runOffline({ logger: (m) => logs.push(m) });
  const joined = logs.join('\n');
  // Firma adı, notlar ve kanıt metni gibi ham veriler log'a girmemeli.
  assert.ok(!joined.includes('Sentetik Üretim Test'));
  assert.ok(!joined.includes('Sentetik smoke test değerlendirmesi'));
  assert.doesNotMatch(SCRIPT_SRC, /log\([^)]*JSON\.stringify/);
});

test('52. Tam output loglanmaz', async () => {
  const logs = [];
  await smoke.runOffline({ logger: (m) => logs.push(m) });
  const joined = logs.join('\n');
  assert.ok(!joined.includes('boyutunda 78 puan')); // evidence metni
  assert.doesNotMatch(SCRIPT_SRC, /log\([^)]*\b(raw|clean|reportForQuality)\b/);
});

test('53. Request id / header loglanmaz (kod düzeyi)', () => {
  // Yorumlarda "request header" / "request id" prose olarak geçebilir; asıl mesele
  // bunları kodda okuyup loglamamaktır.
  assert.doesNotMatch(SCRIPT_SRC, /\.headers\b/);
  assert.doesNotMatch(SCRIPT_SRC, /request[_-]?id/i); // "request id" (boşluklu) eşleşmez
  assert.doesNotMatch(SCRIPT_SRC, /log\([^)]*(header|requestid|request_id)/i);
});

test('54. Stack trace loglanmaz', () => {
  assert.doesNotMatch(SCRIPT_SRC, /\.stack\b/);
  assert.doesNotMatch(SCRIPT_SRC, /console\.error\(/);
});

test('55. Offline script TEK provider çağrısı yapar', () => {
  const calls = (SCRIPT_SRC.match(/generateStructuredReport\(/g) || []).length;
  // runOffline + runLive her biri en fazla 1 kez çağırır → toplam 2, döngü yok.
  assert.ok(calls <= 2, `çok fazla çağrı: ${calls}`);
  assert.doesNotMatch(SCRIPT_SRC, /for\s*\([^)]*retry/i);
  assert.doesNotMatch(SCRIPT_SRC, /while\s*\(/);
});

test('56. Live script otomatik retry YAPMAZ (döngü/setTimeout yok)', () => {
  // "retry" kelimesi yorumda geçebilir; asıl mesele tekrar-çağıran döngü olmamasıdır.
  assert.doesNotMatch(SCRIPT_SRC, /\bfor\s*\(/);
  assert.doesNotMatch(SCRIPT_SRC, /\bwhile\s*\(/);
  assert.doesNotMatch(SCRIPT_SRC, /setTimeout\s*\(/);
  assert.doesNotMatch(SCRIPT_SRC, /\.catch\([^)]*generateStructuredReport/);
});

test('57. Live script normal npm test içinde DEĞİLDİR', () => {
  assert.doesNotMatch(PKG.scripts.test, /smoke/);
});

test('58. Offline package script vardır', () => {
  assert.equal(PKG.scripts['smoke:anthropic-report:offline'], 'node scripts/anthropic-ai-report-smoke.js --offline');
});

test('59. Live package script vardır', () => {
  assert.equal(PKG.scripts['smoke:anthropic-report'], 'node scripts/anthropic-ai-report-smoke.js --live');
});

test('60. Quality/support test scriptleri vardır', () => {
  assert.equal(PKG.scripts['test:ai-report-quality'], 'node --test apps/api/tests/ai-report-quality-evaluator.test.js');
  assert.equal(PKG.scripts['test:anthropic-smoke-support'], 'node --test apps/api/tests/anthropic-smoke-support.test.js');
});

test('61. Script/fixture public DB\'ye yazmaz', () => {
  for (const src of [SCRIPT_SRC, FIXTURE_SRC]) {
    assert.doesNotMatch(src, /require\(['"]pg['"]\)/);
    assert.doesNotMatch(src, /\b(INSERT|UPDATE|DELETE)\s+/i);
    assert.doesNotMatch(src, /\.query\(/);
  }
});

test('62. Script/fixture public seed\'e dokunmaz (kod düzeyi)', () => {
  for (const src of [SCRIPT_SRC, FIXTURE_SRC]) {
    // Yorumlarda "seed" kelimesi geçebilir; asıl mesele seed'i require/çalıştırmamaktır.
    assert.doesNotMatch(src, /require\([^)]*seed/i);
    assert.doesNotMatch(src, /seed_kpy|seedKpy|runSeed|database\/seeds/i);
    assert.doesNotMatch(src, /require\([^)]*migrat/i);
  }
});

test('63. Mevcut provider factory bozulmadı (mock hâlâ çalışır)', () => {
  const p = createAiProvider({ provider: 'mock' });
  assert.equal(p.name, 'mock');
  assert.equal(typeof p.generateStructuredReport, 'function');
});

test('64. parseMode varsayılan güvenli mod (offline)', () => {
  assert.equal(smoke.parseMode([]), 'offline');
  assert.equal(smoke.parseMode(['--offline']), 'offline');
  assert.equal(smoke.parseMode(['--live']), 'live');
});

test('65. buildEvaluationContext fixture\'dan boyut kodu/skoru çıkarır', () => {
  const ctx = smoke.buildEvaluationContext(getSmokeFixtureInput());
  assert.equal(ctx.dimensionCodes.length, 8);
  assert.equal(ctx.dimensionScores.STRATEGY, 78);
  assert.equal(ctx.sampleCount, 4);
});

test('66. Offline sonucu determinstik (aynı özet)', async () => {
  const a = await smoke.runOffline({ logger: () => {} });
  const b = await smoke.runOffline({ logger: () => {} });
  assert.deepEqual(a, b);
});
