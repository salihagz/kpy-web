'use strict';

// Canlı Claude uzman sağlayıcısı — TAMAMEN OFFLINE testler (enjekte sahte client; ağ YOK).
// Kanıt: enforce edilen çıktı, gerçek sanitize/validate/grounding katmanından geçer.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { createAnthropicExpertProvider, AI_EXPERT_PROVIDER_ERROR_CODES: CODES } = require('../src/services/anthropic-expert-provider.service');
const { createExpertProvider } = require('../src/services/ai-expert-provider.service');
const { sanitizeExpertOutput } = require('../src/services/ai-expert-analysis-validation.service');

function fakeClient(responder) {
  const calls = [];
  return { _calls: calls, messages: { create: async (req, opts) => { calls.push({ req, opts }); return responder(req); } } };
}
function textResponse(objOrStr, stopReason) {
  const text = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
  return { stop_reason: stopReason || 'end_turn', content: [{ type: 'text', text }] };
}

const SNAPSHOT = {
  analysisType: 'detailed_performance',
  overall: { scoreOutOf100: 72, scoreOutOf5: 3.6, maturityLevel: 'Yönetilen', criteriaCompletionPct: 100, dimensionCompletionPct: 100 },
  dimensions: [
    { code: '1', name: 'Kurumsal', score: 80, hasProblemSignal: true },
    { code: '2', name: 'Bireysel', score: 40, hasProblemSignal: false },
    { code: '3', name: 'Sonuçlar', score: 65, hasProblemSignal: false },
  ],
  openEnded: { answered: 5, total: 6, requiredPercentage: 100, problemSignalCount: 1 },
  previous: null, dataQualityWarnings: [],
};
const CONTEXT = { dimensionCodes: ['1', '2', '3'], dimensionScores: { 1: 80, 2: 40, 3: 65 }, overallScore: 72, maturityLevel: 'Yönetilen' };

// Claude'un döndürdüğü NİTEL çıktı (bilerek bazı geçersiz/uydurma öğeler içerir → enforce elemeli).
const CLAUDE_RAW = {
  executiveSummary: 'Kurum genel olarak yönetilen olgunlukta; bazı çelişkiler mevcut.',
  keyFindings: ['Genel skor 72.', 'Boyut 1 güçlü.'],
  confidenceLevel: 'high',
  strengths: [
    { title: 'Kurumsal performans güçlü', evidence: 'Skor yüksek', dimensionCode: '1' },
    { title: 'Yanlış güçlü (skor düşük)', evidence: 'x', dimensionCode: '2' }, // 40<60 → elenmeli
  ],
  developmentAreas: [
    { title: 'Bireysel gelişim', evidence: 'Skor düşük', dimensionCode: '2' },
    { title: 'Bilinmeyen boyut', evidence: 'x', dimensionCode: '9' }, // bilinmeyen → elenmeli
  ],
  contradictions: [{ title: 'Çelişki', detail: 'Yüksek skor + sorun sinyali', dimensionCode: '1' }],
  rootCauses: [
    { title: 'Kök neden', detail: 'süreç', dimensionCode: '2' },
    { title: 'Kök neden 2', detail: 'x', dimensionCode: 'x' }, // bilinmeyen → dimensionCode null
  ],
  risks: [
    { title: 'Risk', severity: 'high', detail: 'd' },
    { title: 'Geçersiz severity', severity: 'critical', detail: 'd' }, // geçersiz → elenmeli
  ],
  quickWins: [{ title: 'Hızlı kazanım', detail: 'd' }],
  priorityActions: [{ title: 'Aksiyon', priority: 1, timeframe: 'short', rationale: 'r', relatedDimensionCodes: ['1', '9'] }],
  supportNeeds: [{ title: 'Destek', detail: 'd' }],
  recommendedKpis: [{ name: 'KPI-1', dimensionCode: '1' }, { name: 'KPI-2', dimensionCode: 'z' }],
  questionsForManagement: ['Çelişki nasıl açıklanıyor?'],
  roadmap: { thirtyDays: [{ order: 1, action: 'Aksiyon al' }], ninetyDays: [], sixMonths: [], twelveMonths: [] },
  limitations: ['Kısmi veri'],
};

describe('anthropic expert provider — config & request', () => {
  test('apiKey/model eksikse CONFIGURATION_REQUIRED', () => {
    assert.throws(() => createAnthropicExpertProvider({}), (e) => e.code === CODES.CONFIGURATION_REQUIRED);
    assert.throws(() => createAnthropicExpertProvider({ apiKey: 'k' }), (e) => e.code === CODES.CONFIGURATION_REQUIRED);
  });

  test('istek web_search/tool içermez; JSON prompt ile (structured output grammar sınırı nedeniyle)', async () => {
    const client = fakeClient(() => textResponse(CLAUDE_RAW));
    const p = createAnthropicExpertProvider({ apiKey: 'k', modelName: 'claude-sonnet-5', createClient: () => client });
    await p.generateExpertAnalysis(SNAPSHOT, {});
    const req = client._calls[0].req;
    assert.equal(req.tools, undefined);
    assert.equal(req.output_config, undefined);
    assert.equal(req.model, 'claude-sonnet-5');
    assert.ok(Array.isArray(req.messages) && req.messages[0].role === 'user');
  });

  test('```json``` çiti içindeki yanıt da ayrıştırılır', async () => {
    const fenced = '```json\n' + JSON.stringify(CLAUDE_RAW) + '\n```';
    const client = fakeClient(() => textResponse(fenced));
    const p = createAnthropicExpertProvider({ apiKey: 'k', modelName: 'm', createClient: () => client });
    const out = await p.generateExpertAnalysis(SNAPSHOT, {});
    assert.equal(out.overallAssessment.scoreOutOf100, 72);
  });
});

describe('anthropic expert provider — grounding enforce', () => {
  test('sayısal alanlar snapshot\'tan enjekte edilir; geçersiz öğeler elenir', async () => {
    const client = fakeClient(() => textResponse(CLAUDE_RAW));
    const p = createAnthropicExpertProvider({ apiKey: 'k', modelName: 'm', createClient: () => client });
    const out = await p.generateExpertAnalysis(SNAPSHOT, {});

    assert.equal(out.schemaVersion, '1.0');
    assert.equal(out.analysisType, 'detailed_performance');
    assert.equal(out.overallAssessment.scoreOutOf100, 72);
    assert.equal(out.overallAssessment.scoreOutOf5, 3.6);
    assert.equal(out.overallAssessment.maturityLevel, 'Yönetilen');
    assert.equal(out.overallAssessment.confidenceLevel, 'high');
    assert.equal(out.overallAssessment.dataCompleteness, 100);

    // strengths: yalnız skoru ≥60 olan '1' kalır, score enjekte.
    assert.equal(out.strengths.length, 1);
    assert.equal(out.strengths[0].dimensionCode, '1');
    assert.equal(out.strengths[0].score, 80);
    // developmentAreas: yalnız skoru <60 olan '2' kalır; bilinmeyen '9' elenir.
    assert.equal(out.developmentAreas.length, 1);
    assert.equal(out.developmentAreas[0].dimensionCode, '2');
    assert.equal(out.developmentAreas[0].score, 40);
    // contradictions: numericScore enjekte (80).
    assert.equal(out.contradictions.length, 1);
    assert.equal(out.contradictions[0].numericScore, 80);
    // rootCauses: bilinmeyen kod → null.
    const rcUnknown = out.rootCauses.find((r) => r.title === 'Kök neden 2');
    assert.equal(rcUnknown.dimensionCode, null);
    // risks: geçersiz severity elenir.
    assert.equal(out.risks.length, 1);
    // priorityActions: bilinmeyen ilişkili kod filtrelenir.
    assert.deepEqual(out.priorityActions[0].relatedDimensionCodes, ['1']);
    // recommendedKpis: bilinmeyen kod → null.
    assert.equal(out.recommendedKpis.find((k) => k.name === 'KPI-2').dimensionCode, null);
    assert.ok(out.disclaimer && out.disclaimer.length > 0);
  });

  test('enforce edilen çıktı gerçek sanitize/validate/grounding katmanından GEÇER', async () => {
    const client = fakeClient(() => textResponse(CLAUDE_RAW));
    const p = createAnthropicExpertProvider({ apiKey: 'k', modelName: 'm', createClient: () => client });
    const out = await p.generateExpertAnalysis(SNAPSHOT, {});
    // Bu, hata FIRLATMAMALI (grounding + schema geçerli).
    const clean = sanitizeExpertOutput(out, CONTEXT);
    assert.ok(clean && typeof clean === 'object');
    assert.equal(clean.overallAssessment.scoreOutOf100, 72);
  });
});

describe('anthropic expert provider — hata eşleme', () => {
  const mk = (responder) => createAnthropicExpertProvider({ apiKey: 'k', modelName: 'm', createClient: () => fakeClient(responder) });
  test('max_tokens → RESPONSE_TRUNCATED', async () => {
    await assert.rejects(() => mk(() => textResponse(CLAUDE_RAW, 'max_tokens')).generateExpertAnalysis(SNAPSHOT, {}), (e) => e.code === CODES.RESPONSE_TRUNCATED);
  });
  test('refusal → REFUSED', async () => {
    await assert.rejects(() => mk(() => ({ stop_reason: 'refusal', content: [] })).generateExpertAnalysis(SNAPSHOT, {}), (e) => e.code === CODES.REFUSED);
  });
  test('geçersiz JSON → RESPONSE_INVALID', async () => {
    await assert.rejects(() => mk(() => textResponse('{bozuk json')).generateExpertAnalysis(SNAPSHOT, {}), (e) => e.code === CODES.RESPONSE_INVALID);
  });
  test('HTTP 401 → AUTHENTICATION_FAILED', async () => {
    await assert.rejects(() => mk(() => { throw Object.assign(new Error('x'), { status: 401 }); }).generateExpertAnalysis(SNAPSHOT, {}), (e) => e.code === CODES.AUTHENTICATION_FAILED);
  });
  test('apiKey çıktıya/hataya sızmaz', async () => {
    const client = fakeClient(() => textResponse(CLAUDE_RAW));
    const p = createAnthropicExpertProvider({ apiKey: 'sk-secret-xyz', modelName: 'm', createClient: () => client });
    const out = await p.generateExpertAnalysis(SNAPSHOT, {});
    assert.ok(!JSON.stringify(out).includes('sk-secret-xyz'));
  });
});

describe('factory — anthropic uzman provider', () => {
  test('createExpertProvider anthropic + createClient DI ile canlı provider döndürür ve çalışır', async () => {
    const client = fakeClient(() => textResponse(CLAUDE_RAW));
    const p = createExpertProvider({ providerName: 'anthropic', apiKey: 'k', modelName: 'm', createClient: () => client });
    assert.equal(p.name, 'anthropic');
    const out = await p.generateExpertAnalysis(SNAPSHOT, {});
    assert.equal(out.overallAssessment.scoreOutOf100, 72);
  });
});
