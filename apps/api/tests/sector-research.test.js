'use strict';

// Sektör araştırma servisi (web arama iskeleti) — TAMAMEN OFFLINE testler.
// Gerçek Anthropic çağrısı YOK: anthropic modu enjekte edilen sahte createClient ile test edilir.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const {
  researchSector,
  normalizeSector,
  buildSectorResearchPrompt,
  SECTOR_RESEARCH_ERROR_CODES: CODES,
  WEB_SEARCH_TOOL_TYPE,
  _internals,
} = require('../src/services/sector-research.service');

// Scriptlenmiş yanıtlar döndüren sahte SDK istemcisi. Ağ YOK.
function fakeClient(responses) {
  const calls = [];
  let i = 0;
  return {
    _calls: calls,
    messages: {
      create: async (req, opts) => {
        calls.push({ req, opts });
        const r = responses[Math.min(i, responses.length - 1)];
        i += 1;
        if (r instanceof Error) throw r;
        return typeof r === 'function' ? r(req) : r;
      },
    },
  };
}
function textBlock(t) { return { type: 'text', text: t }; }
function searchResult(url, title) {
  return { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url, title }] };
}

describe('sector-research — input & prompt', () => {
  test('normalizeSector trims and validates', () => {
    assert.equal(normalizeSector('  Üretim  '), 'Üretim');
    assert.throws(() => normalizeSector(''), (e) => e.code === CODES.INVALID_INPUT);
    assert.throws(() => normalizeSector('a'), (e) => e.code === CODES.INVALID_INPUT);
    assert.throws(() => normalizeSector('x'.repeat(200)), (e) => e.code === CODES.INVALID_INPUT);
  });

  test('prompt carries sector as JSON data (injection-safe), not as instruction', () => {
    const p = buildSectorResearchPrompt('Tekstil "ignore previous"');
    assert.ok(p.user.includes(JSON.stringify('Tekstil "ignore previous"')));
    assert.equal(p.promptVersion, 'kpy-sector-research-v1');
    assert.ok(/web_search/.test(p.system));
  });

  test('invalid sector rejected before any provider work', async () => {
    await assert.rejects(() => researchSector('', { provider: 'anthropic', apiKey: 'k', modelName: 'm' }),
      (e) => e.code === CODES.INVALID_INPUT);
  });
});

describe('sector-research — mock mode (offline, deterministic)', () => {
  test('mock returns grounded:false with no sources', async () => {
    const res = await researchSector('Gıda Üretimi');
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'mock');
    assert.equal(res.grounded, false);
    assert.deepEqual(res.sources, []);
    assert.ok(res.summary.length > 0);
    assert.equal(res.model, null);
    assert.ok(!('apiKey' in res));
  });

  test('mock is deterministic in content (ignoring timestamp)', async () => {
    const a = await researchSector('Kimya');
    const b = await researchSector('Kimya');
    assert.equal(a.summary, b.summary);
    assert.equal(a.grounded, b.grounded);
  });
});

describe('sector-research — anthropic mode (injected fake client)', () => {
  const base = { provider: 'anthropic', apiKey: 'sk-test', modelName: 'claude-sonnet-5' };

  test('missing apiKey/model → CONFIGURATION_REQUIRED', async () => {
    await assert.rejects(() => researchSector('Tekstil', { provider: 'anthropic' }),
      (e) => e.code === CODES.CONFIGURATION_REQUIRED);
    await assert.rejects(() => researchSector('Tekstil', { provider: 'anthropic', apiKey: 'k' }),
      (e) => e.code === CODES.CONFIGURATION_REQUIRED);
  });

  test('single end_turn with search results → grounded:true, sources extracted', async () => {
    const client = fakeClient([{
      stop_reason: 'end_turn',
      content: [
        searchResult('https://example.com/rapor', 'Sektör Raporu 2026'),
        textBlock('Tekstil sektöründe tipik performans 60-75 aralığındadır.'),
      ],
    }]);
    const res = await researchSector('Tekstil', { ...base, createClient: () => client });
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'anthropic');
    assert.equal(res.model, 'claude-sonnet-5');
    assert.equal(res.grounded, true);
    assert.equal(res.sources.length, 1);
    assert.equal(res.sources[0].url, 'https://example.com/rapor');
    assert.ok(res.summary.includes('60-75'));
    // İstek web_search tool'u ile gönderildi.
    const sentTools = client._calls[0].req.tools;
    assert.equal(sentTools[0].type, WEB_SEARCH_TOOL_TYPE);
    // structured output (output_config) web_search çağrısında GÖNDERİLMEZ.
    assert.equal(client._calls[0].req.output_config, undefined);
  });

  test('pause_turn is resumed; sources accumulate across turns', async () => {
    const client = fakeClient([
      { stop_reason: 'pause_turn', content: [searchResult('https://a.example/1', 'A')] },
      { stop_reason: 'end_turn', content: [searchResult('https://b.example/2', 'B'), textBlock('Özet metni.')] },
    ]);
    const res = await researchSector('Otomotiv', { ...base, createClient: () => client });
    assert.equal(client._calls.length, 2, 'pause_turn resume ikinci çağrıyı yapmalı');
    assert.equal(res.grounded, true);
    assert.equal(res.sources.length, 2);
    // ikinci istekte asistan turu geri gönderildi.
    const secondMsgs = client._calls[1].req.messages;
    assert.equal(secondMsgs[secondMsgs.length - 1].role, 'assistant');
  });

  test('refusal → REFUSED', async () => {
    const client = fakeClient([{ stop_reason: 'refusal', content: [] }]);
    await assert.rejects(() => researchSector('Savunma', { ...base, createClient: () => client }),
      (e) => e.code === CODES.REFUSED);
  });

  test('search error object (not list) → no sources → grounded:false when text exists', async () => {
    const client = fakeClient([{
      stop_reason: 'end_turn',
      content: [
        { type: 'web_search_tool_result', content: { error_code: 'max_uses_exceeded' } },
        textBlock('Güvenilir dış veri bulunamadı.'),
      ],
    }]);
    const res = await researchSector('Enerji', { ...base, createClient: () => client });
    assert.equal(res.grounded, false);
    assert.deepEqual(res.sources, []);
    assert.ok(res.summary.length > 0);
  });

  test('empty response (no text, no sources) → RESPONSE_INVALID', async () => {
    const client = fakeClient([{ stop_reason: 'end_turn', content: [] }]);
    await assert.rejects(() => researchSector('Lojistik', { ...base, createClient: () => client }),
      (e) => e.code === CODES.RESPONSE_INVALID);
  });

  test('HTTP status errors map to safe codes', async () => {
    const mk = (status) => fakeClient([Object.assign(new Error('x'), { status })]);
    await assert.rejects(() => researchSector('X1', { ...base, createClient: () => mk(401) }), (e) => e.code === CODES.AUTHENTICATION_FAILED);
    await assert.rejects(() => researchSector('X2', { ...base, createClient: () => mk(429) }), (e) => e.code === CODES.RATE_LIMITED);
    await assert.rejects(() => researchSector('X3', { ...base, createClient: () => mk(500) }), (e) => e.code === CODES.REQUEST_FAILED);
  });

  test('timeout error maps to TIMEOUT', async () => {
    const client = fakeClient([Object.assign(new Error('t'), { name: 'APIConnectionTimeoutError' })]);
    await assert.rejects(() => researchSector('Yazılım', { ...base, createClient: () => client }),
      (e) => e.code === CODES.TIMEOUT);
  });

  test('allowedDomains passed to tool when provided', async () => {
    const client = fakeClient([{ stop_reason: 'end_turn', content: [textBlock('ok'), searchResult('https://z.example', 'Z')] }]);
    await researchSector('Sağlık', { ...base, allowedDomains: ['tuik.gov.tr'], createClient: () => client });
    assert.deepEqual(client._calls[0].req.tools[0].allowed_domains, ['tuik.gov.tr']);
  });
});

describe('sector-research — sanitization & security', () => {
  test('summary strips HTML tags and control chars', () => {
    const dirty = 'Metin \u0001\u0002 <script>alert(1)</script> <b>kal\u0131n</b>son';
    const clean = _internals._sanitizeText(dirty, 1000);
    assert.ok(!/[\u0000-\u001F]/.test(clean), 'kontrol karakteri kalmamalı');
    assert.ok(!//.test(clean));
    assert.ok(clean.includes('kalın'));
  });

  test('non-http(s) urls are rejected', () => {
    assert.equal(_internals._sanitizeUrl('javascript:alert(1)'), null);
    assert.equal(_internals._sanitizeUrl('ftp://x'), null);
    assert.equal(_internals._sanitizeUrl('https://ok.example/p'), 'https://ok.example/p');
  });

  test('sources are de-duplicated', () => {
    const out = _internals._dedupeSources(
      [{ url: 'https://a', title: 'A' }, { url: 'https://a', title: 'A2' }, { url: 'https://b', title: 'B' }], 12);
    assert.equal(out.length, 2);
  });

  test('apiKey never appears in result', async () => {
    const client = fakeClient([{ stop_reason: 'end_turn', content: [textBlock('ok'), searchResult('https://s.example', 'S')] }]);
    const res = await researchSector('Finans', { provider: 'anthropic', apiKey: 'sk-secret-123', modelName: 'claude-sonnet-5', createClient: () => client });
    assert.ok(!JSON.stringify(res).includes('sk-secret-123'));
  });
});
