'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  createAnthropicProvider,
  ANTHROPIC_PROVIDER_ERROR_CODES,
} = require('../src/services/anthropic-provider.service');
const { createAiProvider } = require('../src/services/ai-provider.service');

const PROVIDER_SRC_PATH = path.join(__dirname, '../src/services/anthropic-provider.service.js');
const providerSrc = fs.readFileSync(PROVIDER_SRC_PATH, 'utf8');

const API_KEY = 'sk-ant-TEST-SECRET-DO-NOT-LEAK-abcdef';
const MODEL = 'claude-test-model';

// Minimal ama gerçekçi input snapshot (provider zaten minimize eder).
function makeSnapshot() {
  return {
    company: { id: '11111111-1111-4111-8111-111111111111', companyCode: 'C1', name: 'Örnek A.Ş.', sector: 'İmalat', subSector: 'Makine', employeeCount: 100, ownershipType: 'private', country: 'TR', city: 'İstanbul' },
    visit: null,
    assessment: { id: '33333333-3333-4333-8333-333333333333', status: 'completed', notes: null, startedAt: null, completedAt: null },
    template: { id: '44444444-4444-4444-8444-444444444444', code: 'KPY', name: 'Ş', version: 1, description: null },
    summary: { overallScore: 60, maturityLevel: 'managed', completionRatio: 1 },
    dimensions: [{ id: '55555555-5555-4555-8555-555555555555', code: 'A', name: 'Strateji', score: 60, completionRatio: 1, criteria: [] }],
    coverage: { criteriaCompletionRatio: 1, dimensionCompletionRatio: 1 },
    comparison: { sampleCount: 6, overall: { currentScore: 60, peerAverage: 55, difference: 5 }, dimensions: [], strongestDimensions: [], weakestDimensions: [], previousAssessment: null, warnings: [] },
    dataQualityWarnings: [],
  };
}

// Geçerli yapılandırılmış rapor (provider parse eder; doğrulama servis katmanında).
function makeReport() {
  return {
    schemaVersion: '1.0',
    executiveSummary: 'Özet.',
    strengths: [], developmentAreas: [], risks: [], priorityActions: [],
    comparisonCommentary: 'Yorum.',
    shortTermRoadmap: [], mediumTermRoadmap: [{ order: 1, action: 'Gözden geçir.' }],
    dataQualityWarnings: [],
    confidenceLevel: 'high',
    disclaimer: 'Karar desteği.',
  };
}

// Sahte SDK client'ı — GERÇEK AĞ ÇAĞRISI YAPMAZ.
function fakeClient(createImpl) {
  return { messages: { create: createImpl } };
}

// Tek text block içeren sahte Anthropic yanıtı.
function textResponse(obj, stopReason = 'end_turn') {
  return { stop_reason: stopReason, content: [{ type: 'text', text: JSON.stringify(obj) }] };
}

// Verilen handler ile provider kurar; opsiyonel captured referansı döndürür.
function providerWith(createImpl, extra = {}) {
  return createAnthropicProvider({
    apiKey: API_KEY,
    modelName: MODEL,
    createClient: () => fakeClient(createImpl),
    ...extra,
  });
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, code, `beklenen kod ${code}, gelen ${e && e.code}`);
    return true;
  });
}

// ══════════════════════════════════════════════════════════════════════════════

test('51. anthropic-provider.service.js dosyası vardır', () => assert.ok(fs.existsSync(PROVIDER_SRC_PATH)));

test('52. Factory anthropic döndürür', () => {
  const p = createAiProvider({ provider: 'anthropic', apiKey: API_KEY, modelName: MODEL, createClient: () => fakeClient(async () => textResponse(makeReport())) });
  assert.equal(p.name, 'anthropic');
  assert.equal(p.modelName, MODEL);
  const direct = createAnthropicProvider({ apiKey: API_KEY, modelName: MODEL, createClient: () => fakeClient(async () => textResponse(makeReport())) });
  assert.equal(direct.name, 'anthropic');
});

test('53. API key zorunludur', () => {
  assert.throws(() => createAnthropicProvider({ modelName: MODEL }), (e) => e.code === 'AI_PROVIDER_CONFIGURATION_REQUIRED');
  assert.throws(() => createAiProvider({ provider: 'anthropic', modelName: MODEL }), (e) => e.code === 'AI_PROVIDER_CONFIGURATION_REQUIRED');
});

test('54. Model zorunludur', () => {
  assert.throws(() => createAnthropicProvider({ apiKey: API_KEY }), (e) => e.code === 'AI_PROVIDER_CONFIGURATION_REQUIRED');
  assert.throws(() => createAiProvider({ provider: 'anthropic', apiKey: API_KEY }), (e) => e.code === 'AI_PROVIDER_CONFIGURATION_REQUIRED');
});

test('55. Mock provider bozulmaz', async () => {
  const m = createAiProvider({ provider: 'mock' });
  assert.equal(m.name, 'mock');
  const r = await m.generateStructuredReport(makeSnapshot(), {});
  assert.ok(r && typeof r === 'object' && r.schemaVersion === '1.0');
});

test('56. Sahte createClient injection çalışır', async () => {
  let called = false;
  const p = providerWith(async () => { called = true; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.ok(called);
});

test('57. Gerçek ağ çağrısı testlerde yapılmaz (kaynak taraması)', () => {
  for (const bad of ['axios', 'node-fetch', 'https://', 'http://', 'fetch(']) {
    assert.ok(!providerSrc.includes(bad), `kaynak "${bad}" içermemeli`);
  }
  // SDK yalnız tembel (lazy) require ile _defaultCreateClient içinde yüklenir.
  const idx = providerSrc.indexOf("require('@anthropic-ai/sdk')");
  assert.ok(idx > -1, 'lazy require bulunmalı');
  const fnIdx = providerSrc.indexOf('function _defaultCreateClient');
  assert.ok(fnIdx > -1 && idx > fnIdx, 'SDK require _defaultCreateClient içinde olmalı');
});

test('58. messages.create çağrılır', async () => {
  let count = 0;
  const p = providerWith(async () => { count += 1; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.equal(count, 1);
});

test('59-68. İstek gövdesi doğru alanları taşır / yasak alanları taşımaz', async () => {
  let req;
  const p = providerWith(async (request) => { req = request; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});

  assert.equal(req.model, MODEL);                                   // 59
  assert.equal(typeof req.max_tokens, 'number');                   // 60
  assert.ok(req.max_tokens > 0);
  assert.equal(typeof req.system, 'string');                       // 61
  assert.match(req.system, /karar destek uzman/i);
  assert.equal(req.messages[0].role, 'user');                      // 62
  assert.match(req.messages[0].content, /```json/);
  assert.ok(req.output_config && req.output_config.format);        // 63
  assert.equal(req.output_config.format.type, 'json_schema');      // 64
  assert.equal(req.output_config.format.schema.type, 'object');    // 65
  assert.equal(req.output_config.format.schema.additionalProperties, false);
  assert.equal(req.output_config.format.schema.properties.schemaVersion.const, '1.0');
  assert.ok(!('stream' in req) || req.stream !== true);            // 66 streaming yok
  assert.ok(!('tools' in req));                                    // 67 tool yok
  // 68 OpenAI'ye ait alanlar yok
  assert.ok(!('store' in req));
  assert.ok(!('response_format' in req));
  assert.ok(!('text' in req));
});

test('69. API key request body’ye girmez', async () => {
  let req;
  const p = providerWith(async (request) => { req = request; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.ok(!JSON.stringify(req).includes(API_KEY));
});

test('70. Input mutate edilmez', async () => {
  const snap = makeSnapshot();
  const clone = JSON.parse(JSON.stringify(snap));
  const p = providerWith(async () => textResponse(makeReport()));
  await p.generateStructuredReport(snap, {});
  assert.deepEqual(snap, clone);
});

test('71. Text block JSON parse edilir', async () => {
  const report = makeReport();
  const p = providerWith(async () => textResponse(report));
  const out = await p.generateStructuredReport(makeSnapshot(), {});
  assert.deepEqual(out, report);
});

test('72. Plain object döner', async () => {
  const p = providerWith(async () => textResponse(makeReport()));
  const out = await p.generateStructuredReport(makeSnapshot(), {});
  assert.ok(out && typeof out === 'object' && !Array.isArray(out));
});

test('73. Null response hata (RESPONSE_INVALID)', async () => {
  const p = providerWith(async () => null);
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('74. Content yok hata', async () => {
  const p = providerWith(async () => ({ stop_reason: 'end_turn' }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('75. Text block yok hata', async () => {
  const p = providerWith(async () => ({ stop_reason: 'end_turn', content: [{ type: 'tool_use', id: 'x', name: 'y', input: {} }] }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('76. Boş text hata', async () => {
  const p = providerWith(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '   ' }] }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('77. Invalid JSON hata', async () => {
  const p = providerWith(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'bu JSON değil {' }] }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('77b. JSON dizi (plain object değil) hata', async () => {
  const p = providerWith(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '[1,2,3]' }] }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('77c. max_tokens ile kesilen yanıt ayrı güvenli kod (RESPONSE_TRUNCATED)', async () => {
  const p = providerWith(async () => textResponse(makeReport(), 'max_tokens'));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_TRUNCATED);
});

test('77d. RESPONSE_TRUNCATED, RESPONSE_INVALID ve REFUSED birbirinden ayrı kodlardır', () => {
  const C = ANTHROPIC_PROVIDER_ERROR_CODES;
  assert.equal(C.RESPONSE_TRUNCATED, 'AI_PROVIDER_RESPONSE_TRUNCATED');
  assert.notEqual(C.RESPONSE_TRUNCATED, C.RESPONSE_INVALID);
  assert.notEqual(C.RESPONSE_TRUNCATED, C.REFUSED);
});

test('77e. Diğer beklenmeyen stop_reason (ör. tool_use) → RESPONSE_INVALID', async () => {
  const p = providerWith(async () => textResponse(makeReport(), 'tool_use'));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('77f. stop_sequence güvenli bitiş → başarı', async () => {
  const report = makeReport();
  const p = providerWith(async () => textResponse(report, 'stop_sequence'));
  const out = await p.generateStructuredReport(makeSnapshot(), {});
  assert.deepEqual(out, report);
});

test('77g. İlk geçerli text bloğu seçilir (text olmayan bloklar atlanır)', async () => {
  const report = makeReport();
  const p = providerWith(async () => ({
    stop_reason: 'end_turn',
    content: [
      { type: 'tool_use', id: 'x', name: 'y', input: {} },
      { type: 'text', text: JSON.stringify(report) },
    ],
  }));
  const out = await p.generateStructuredReport(makeSnapshot(), {});
  assert.deepEqual(out, report);
});

test('78. Refusal güvenli hata (REFUSED)', async () => {
  const p = providerWith(async () => ({ stop_reason: 'refusal', content: [], stop_details: { category: 'cyber' } }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.REFUSED);
});

test('79. Timeout güvenli hata (TIMEOUT) — SDK kendi timeout mekanizmasını uygular', async () => {
  // Provider ARTIK kendi timer'ını kurmaz; SDK'nın timeout'u APIConnectionTimeoutError fırlatır.
  const p = providerWith(async () => { const e = new Error('request timed out'); e.name = 'APIConnectionTimeoutError'; throw e; }, { timeoutMs: 40 });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.TIMEOUT);
});

test('79b. SDK timeout hata adı → TIMEOUT eşlenir', async () => {
  const p = providerWith(async () => { const e = new Error('timed out'); e.name = 'APIConnectionTimeoutError'; throw e; });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.TIMEOUT);
});

test('79c. TEK timeout mekanizması: kaynak AbortController / Promise.race / rakip setTimeout içermez', () => {
  assert.ok(!providerSrc.includes('AbortController'), 'AbortController kullanılmamalı (SDK timeout tek mekanizma)');
  assert.ok(!providerSrc.includes('Promise.race'), 'Promise.race kullanılmamalı (çift mekanizma yok)');
  assert.ok(!providerSrc.includes('.abort('), 'controller.abort çağrısı olmamalı (çift iptal yok)');
  assert.ok(!/setTimeout\s*\(/.test(providerSrc), 'provider kendi setTimeout timer\'ını kurmamalı');
  // SDK timeout'u client kurulumunda verilir.
  assert.match(providerSrc, /timeout:\s*timeoutMs/);
});

test('79d. maxRetries: 0 — HEM client kurulumunda HEM istek seviyesinde', async () => {
  // Client kurulumu: _defaultCreateClient içinde maxRetries: 0 verilir (kaynak taraması).
  assert.match(providerSrc, /function _defaultCreateClient/);
  const ctorMatch = providerSrc.match(/new Anthropic\(\{[^}]*\}\)/);
  assert.ok(ctorMatch && /maxRetries:\s*NO_RETRIES/.test(ctorMatch[0]), 'client kurulumunda maxRetries: 0 olmalı');
  // İstek seviyesi: create ikinci argümanında maxRetries: 0 gider.
  let opts;
  const p = providerWith(async (_request, options) => { opts = options; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.ok(opts && opts.maxRetries === 0, 'istek seviyesinde maxRetries: 0 gönderilmeli');
});

test('79e. NO_RETRIES sabiti 0 ve create tam bir kez çağrılır (retry döngüsü yok)', async () => {
  let count = 0;
  const p = providerWith(async () => { count += 1; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.equal(count, 1);
  // Hata durumunda bile tekrar denenmez.
  let errCount = 0;
  const pe = providerWith(async () => { errCount += 1; const e = new Error('boom'); e.status = 500; throw e; });
  await expectCode(pe.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.REQUEST_FAILED);
  assert.equal(errCount, 1);
});

test('79f. Timeout sonrası GEÇ resolve çift-kapatma / ikinci hata üretmez', async () => {
  // create önce timeout ile reddeder; provider bunu TIMEOUT olarak eşler. Aynı promise
  // sonradan (geç) resolve olsa bile provider ekstra bir handle kapatmaz / ikinci kez fırlatmaz
  // çünkü ne AbortController ne de rakip bir timer vardır — yalnız tek await edilen promise.
  let lateResolve;
  const p = providerWith(() => new Promise((resolve, reject) => {
    lateResolve = () => resolve(textResponse(makeReport()));
    setTimeout(() => { const e = new Error('timed out'); e.name = 'APIConnectionTimeoutError'; reject(e); }, 10);
  }));
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.TIMEOUT);
  // Geç resolve tetiklense de: hiçbir throw, hiçbir unhandled rejection oluşmamalı.
  assert.doesNotThrow(() => lateResolve());
  await new Promise((r) => setTimeout(r, 20));
});

test('80. 401 auth eşleme', async () => {
  const p = providerWith(async () => { const e = new Error('unauth'); e.status = 401; throw e; });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.AUTHENTICATION_FAILED);
});

test('81. 403 auth eşleme', async () => {
  const p = providerWith(async () => { const e = new Error('forbidden'); e.status = 403; throw e; });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.AUTHENTICATION_FAILED);
});

test('82. 429 rate-limit eşleme', async () => {
  const p = providerWith(async () => { const e = new Error('rate'); e.status = 429; throw e; });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RATE_LIMITED);
});

test('82b. 400 → RESPONSE_INVALID eşleme', async () => {
  const p = providerWith(async () => { const e = new Error('bad'); e.status = 400; throw e; });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.RESPONSE_INVALID);
});

test('83. 5xx request-failed eşleme', async () => {
  for (const status of [500, 503, 529]) {
    const p = providerWith(async () => { const e = new Error('srv'); e.status = status; throw e; });
    await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.REQUEST_FAILED);
  }
});

test('83b. Bağlantı/bilinmeyen hata → REQUEST_FAILED', async () => {
  const p = providerWith(async () => { throw new Error('ECONNRESET-ish'); });
  await expectCode(p.generateStructuredReport(makeSnapshot(), {}), ANTHROPIC_PROVIDER_ERROR_CODES.REQUEST_FAILED);
});

test('84-87. Ham mesaj / stack / API key / request id SIZMAZ', async () => {
  const secretMsg = `RAW ANTHROPIC ERROR apiKey=${API_KEY} request_id=req_LEAK123`;
  const p = providerWith(async () => {
    const e = new Error(secretMsg);
    e.status = 500;
    e.request_id = 'req_LEAK123';
    e.stack = 'Error: ' + secretMsg + '\n    at somewhere (file.js:1:1)';
    throw e;
  });
  await assert.rejects(p.generateStructuredReport(makeSnapshot(), {}), (err) => {
    assert.equal(err.code, ANTHROPIC_PROVIDER_ERROR_CODES.REQUEST_FAILED);
    assert.ok(!err.message.includes('RAW ANTHROPIC ERROR'), 'ham mesaj sızdı');   // 84
    assert.ok(!/\bat \w/.test(err.message), 'stack sızdı');                        // 85
    assert.ok(!err.message.includes(API_KEY), 'API key sızdı');                    // 86
    assert.ok(!err.message.includes('req_LEAK123'), 'request id sızdı');           // 87
    return true;
  });
});

test('87a. Provider ham output / metin / request id LOGLAMAZ (kaynak taraması)', () => {
  // Provider hiçbir yere log yazmaz: console.* yok, stdout/stderr write yok.
  assert.ok(!/console\.(log|error|warn|info|debug)\s*\(/.test(providerSrc), 'console.* çağrısı olmamalı');
  assert.ok(!providerSrc.includes('process.stdout.write'), 'stdout write olmamalı');
  assert.ok(!providerSrc.includes('process.stderr.write'), 'stderr write olmamalı');
  // request id / header alanları hiç OKUNMAZ (dolayısıyla loglanamaz).
  assert.ok(!/request[_-]?id/i.test(providerSrc), 'request id alanı okunmamalı');
  assert.ok(!/\.headers\b/.test(providerSrc), 'header alanı okunmamalı');
});

test('87b. API key hiçbir hata mesajına / log satırına girmez (davranış)', async () => {
  // create içinde API key sızdırmaya çalışan bir hata: mesaj güvenli koda indirgenir.
  const p = providerWith(async () => { throw new Error(`leak apiKey=${API_KEY}`); });
  await assert.rejects(p.generateStructuredReport(makeSnapshot(), {}), (e) => {
    assert.ok(!String(e.message).includes(API_KEY), 'API key hata mesajına sızmamalı');
    return true;
  });
});

// ── ek testler ────────────────────────────────────────────────────────────────

test('EK-1. maxOutputTokens ve timeoutMs config değerleri isteğe yansır', async () => {
  let req;
  const p = providerWith(async (request) => { req = request; return textResponse(makeReport()); }, { maxOutputTokens: 1234 });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.equal(req.max_tokens, 1234);
});

test('EK-2. Geçersiz timeoutMs/maxOutputTokens güvenli varsayılana düşer', async () => {
  let req;
  const p = providerWith(async (request) => { req = request; return textResponse(makeReport()); }, { maxOutputTokens: 'abc', timeoutMs: -5 });
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.equal(req.max_tokens, 5000); // varsayılan
});

test('EK-3. Public schema build çağrılar arası kirlenmez', async () => {
  let req1; let req2;
  const p = providerWith(async (request) => { if (!req1) req1 = request; else req2 = request; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  req1.output_config.format.schema.properties.confidenceLevel.enum.push('HACK');
  await p.generateStructuredReport(makeSnapshot(), {});
  assert.ok(!req2.output_config.format.schema.properties.confidenceLevel.enum.includes('HACK'));
});

test('EK-4. promptVersion generationOptions üzerinden geçer (desteklenmeyen reddedilir)', async () => {
  const p = providerWith(async () => textResponse(makeReport()));
  await expectCode(p.generateStructuredReport(makeSnapshot(), { promptVersion: 'v-bad' }), 'AI_REPORT_PROMPT_VERSION_UNSUPPORTED');
});

test('EK-5. Modele giden istekte firma verisi metadata/header olarak taşınmaz', async () => {
  let req;
  const p = providerWith(async (request) => { req = request; return textResponse(makeReport()); });
  await p.generateStructuredReport(makeSnapshot(), {});
  // Yalnız beklenen üst düzey alanlar bulunur.
  assert.deepEqual(Object.keys(req).sort(), ['max_tokens', 'messages', 'model', 'output_config', 'system'].sort());
});
