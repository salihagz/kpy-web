'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');

const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const REPO_FILE = path.join(REPO_DIR, 'ai-report.repository.js');
const REPO_SRC = existsSync(REPO_FILE) ? readFileSync(REPO_FILE, 'utf8') : '';

function makeApiSpy() {
  const calls = [];
  const ApiClient = {
    calls,
    get: function (url) { calls.push({ method: 'GET', url }); return Promise.resolve({ ok: true }); },
    post: function (url, body) { calls.push({ method: 'POST', url, body }); return Promise.resolve({ ok: true }); },
    put: function (url, body) { calls.push({ method: 'PUT', url, body }); return Promise.resolve({ ok: true }); },
    patch: function (url, body) { calls.push({ method: 'PATCH', url, body }); return Promise.resolve({ ok: true }); },
    del: function (url) { calls.push({ method: 'DELETE', url }); return Promise.resolve({ ok: true }); },
  };
  return ApiClient;
}

function loadRepo(apiSpy) {
  const mockWindow = { KPYApp: { ApiClient: apiSpy } };
  new Function('window', REPO_SRC)(mockWindow);
  return mockWindow.KPYApp.AiReportRepository;
}

const FORBIDDEN_KEYS = ['apiKey', 'api_key', 'modelName', 'model_name', 'model', 'timeout',
  'maxTokens', 'max_tokens', 'systemPrompt', 'system_prompt', 'inputSnapshot', 'input_snapshot',
  'comparisonSnapshot', 'comparison_snapshot', 'generatedBy', 'approvedBy', 'status', 'version'];

describe('AiReportRepository (WEB-10C1)', () => {
  // 1
  test('repository dosyası vardır ve tüm metotları dışa açar', () => {
    assert.ok(existsSync(REPO_FILE), 'ai-report.repository.js var olmalı');
    const repo = loadRepo(makeApiSpy());
    ['generate', 'list', 'getLatest', 'getById'].forEach((m) => {
      assert.equal(typeof repo[m], 'function', m + ' fonksiyon olmalı');
    });
    assert.ok(REPO_SRC.startsWith('(function'), 'IIFE olmalı');
    assert.ok(REPO_SRC.includes("'use strict'"), 'strict mode olmalı');
  });

  // 2 + 3
  test('generate() doğru URL ile POST kullanır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).generate('a-1');
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/assessments/a-1/ai-reports');
  });

  // 4
  test('generate() anthropic provider gönderir', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).generate('a-1');
    assert.equal(spy.calls[0].body.provider, 'anthropic');
  });

  // 5
  test('generate() promptVersion gönderir', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).generate('a-1');
    assert.equal(spy.calls[0].body.promptVersion, 'kpy-report-v1');
  });

  // 6-10 + gövde yalnız güvenli iki alan
  test('generate() gövdesi yalnız {provider, promptVersion} içerir (gizli alan yok)', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).generate('a-1');
    const body = spy.calls[0].body;
    assert.deepEqual(Object.keys(body).sort(), ['promptVersion', 'provider']);
    const serialized = JSON.stringify(body);
    FORBIDDEN_KEYS.forEach((k) => {
      assert.ok(!Object.prototype.hasOwnProperty.call(body, k), 'gövde ' + k + ' içermemeli');
    });
    // 6 apiKey / 7 modelName / 8 timeout / 9 input snapshot / 10 comparison snapshot
    assert.ok(!/apikey/i.test(serialized), 'apiKey gönderilmemeli');
    assert.ok(!/model/i.test(serialized), 'modelName gönderilmemeli');
    assert.ok(!/timeout/i.test(serialized), 'timeout gönderilmemeli');
    assert.ok(!/snapshot/i.test(serialized), 'snapshot gönderilmemeli');
  });

  // 6b — kaynak taraması: repo hiçbir gizli alanı ismen taşımaz
  test('repository kaynağı gizli sağlayıcı alanlarını göndermez', () => {
    assert.ok(!/apiKey/i.test(REPO_SRC), 'kaynak apiKey içermemeli');
    assert.ok(!/modelName/i.test(REPO_SRC), 'kaynak modelName içermemeli');
    assert.ok(!/systemPrompt/i.test(REPO_SRC), 'kaynak systemPrompt içermemeli');
    assert.ok(!/inputSnapshot/i.test(REPO_SRC) && !/comparisonSnapshot/i.test(REPO_SRC), 'kaynak snapshot içermemeli');
  });

  // 11
  test('list() doğru URL ile GET kullanır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).list('a-1', {});
    assert.equal(spy.calls[0].method, 'GET');
    assert.ok(spy.calls[0].url.startsWith('/assessments/a-1/ai-reports'), 'URL /assessments/a-1/ai-reports ile başlamalı');
  });

  // 12
  test('list() limit ve offset query string olarak geçer', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).list('a-1', { limit: 50, offset: 0 });
    assert.ok(spy.calls[0].url.includes('limit=50'), 'limit=50 olmalı');
    assert.ok(spy.calls[0].url.includes('offset=0'), 'offset=0 olmalı');
  });

  test('list() filtresiz temiz URL üretir', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).list('a-1');
    assert.equal(spy.calls[0].url, '/assessments/a-1/ai-reports');
  });

  // 13
  test('getLatest() doğru URL ile GET kullanır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).getLatest('a-1');
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/assessments/a-1/ai-reports/latest');
  });

  // 14
  test('getById() doğru URL ile GET kullanır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).getById('a-1', 'r-9');
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/assessments/a-1/ai-reports/r-9');
  });

  test('URL parçaları encodeURIComponent ile kaçırılır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).getById('a/1', 'r 9');
    assert.ok(spy.calls[0].url.includes('a%2F1'), 'assessmentId kaçırılmalı');
    assert.ok(spy.calls[0].url.includes('r%209'), 'reportId kaçırılmalı');
  });

  // 15
  test('CSRF/merkezî davranış: repo yalnız ApiClient üzerinden çağırır (kendi fetch yok)', async () => {
    const spy = makeApiSpy();
    const repo = loadRepo(spy);
    await repo.generate('a-1');
    await repo.list('a-1', {});
    // Tüm çağrılar ApiClient'e delege edildi (CSRF/timeout orada uygulanır).
    assert.equal(spy.calls.length, 2);
    assert.ok(!/\bfetch\s*\(/.test(REPO_SRC), 'repo doğrudan fetch kullanmamalı');
    assert.ok(!/XMLHttpRequest/.test(REPO_SRC), 'repo XHR kullanmamalı');
    assert.ok(REPO_SRC.includes('window.KPYApp.ApiClient'), 'ApiClient kullanılmalı');
  });

  // 16
  test('error code korunur (repo yanıtı olduğu gibi geçirir)', async () => {
    const calls = [];
    const api = {
      get: () => Promise.resolve({ ok: false, error: 'x', code: 'AI_REPORT_GENERATION_FAILED' }),
      post: (url, body) => { calls.push({ url, body }); return Promise.resolve({ ok: false, error: 'x', code: 'ASSESSMENT_SUMMARY_REQUIRED' }); },
    };
    const repo = loadRepo(api);
    const g = await repo.generate('a-1');
    assert.equal(g.code, 'ASSESSMENT_SUMMARY_REQUIRED');
    const l = await repo.list('a-1', {});
    assert.equal(l.code, 'AI_REPORT_GENERATION_FAILED');
  });

  // 17
  test('getLatest() 404 yanıtı boş-durum olarak yorumlanabilir (kod korunur, yutulmaz)', async () => {
    const api = { get: () => Promise.resolve({ ok: false, error: 'Rapor yok', code: 'AI_REPORT_NOT_FOUND' }) };
    const res = await loadRepo(api).getLatest('a-1');
    assert.equal(res.ok, false);
    assert.equal(res.code, 'AI_REPORT_NOT_FOUND', 'çağıran taraf 404\'ü boş-durum olarak ele alabilsin');
  });

  // 18
  test('ham sağlayıcı hata yanıtı loglanmaz (repo console kullanmaz)', () => {
    assert.ok(!/console\./.test(REPO_SRC), 'repository console kullanmamalı');
  });
});

// ── WEB-10C2: update + approve ──────────────────────────────────────────────
describe('AiReportRepository — update/approve (WEB-10C2)', () => {
  // 1
  test('update metodu vardır', () => {
    const repo = loadRepo(makeApiSpy());
    assert.equal(typeof repo.update, 'function');
  });
  // 2 + 3
  test('update() doğru URL ile PUT kullanır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).update('a-1', 'r-1', { schemaVersion: '1.0' });
    assert.equal(spy.calls[0].method, 'PUT');
    assert.equal(spy.calls[0].url, '/assessments/a-1/ai-reports/r-1');
  });
  // 4 + 5 + 6 + 7
  test('update() gövdesi yalnız {output} taşır (status/apiKey/snapshot yok)', async () => {
    const spy = makeApiSpy();
    const output = { schemaVersion: '1.0', executiveSummary: 'x' };
    await loadRepo(spy).update('a-1', 'r-1', output);
    const body = spy.calls[0].body;
    assert.deepEqual(Object.keys(body), ['output'], 'gövde yalnız output içermeli');
    assert.deepEqual(body.output, output);
    const serialized = JSON.stringify(body);
    assert.ok(!/"status"/.test(serialized), 'status gönderilmemeli');
    assert.ok(!/"version"/.test(serialized), 'version gönderilmemeli');
    assert.ok(!/apikey/i.test(serialized), 'apiKey gönderilmemeli');
    assert.ok(!/snapshot/i.test(serialized), 'snapshot gönderilmemeli');
    assert.ok(!/approvedBy|generatedBy/i.test(serialized), 'approvedBy/generatedBy gönderilmemeli');
  });
  test('update() URL parçaları encodeURIComponent ile kaçırılır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).update('a/1', 'r 1', {});
    assert.ok(spy.calls[0].url.includes('a%2F1') && spy.calls[0].url.includes('r%201'));
  });
  // 8
  test('approve metodu vardır', () => {
    const repo = loadRepo(makeApiSpy());
    assert.equal(typeof repo.approve, 'function');
  });
  // 9 + 10
  test('approve() doğru URL ile POST kullanır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).approve('a-1', 'r-1');
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/assessments/a-1/ai-reports/r-1/approve');
  });
  // 11 + 12
  test('approve() gövdesi güvenli/boştur (apiKey yok)', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).approve('a-1', 'r-1');
    assert.deepEqual(spy.calls[0].body, {});
    assert.ok(!/apikey/i.test(JSON.stringify(spy.calls[0].body)));
  });
  test('approve() URL parçaları encodeURIComponent ile kaçırılır', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).approve('a/1', 'r 1');
    assert.ok(spy.calls[0].url.includes('a%2F1') && spy.calls[0].url.includes('r%201'));
  });
  // 13
  test('CSRF/merkezî: update+approve yalnız ApiClient üzerinden gider', async () => {
    const spy = makeApiSpy();
    const repo = loadRepo(spy);
    await repo.update('a-1', 'r-1', {});
    await repo.approve('a-1', 'r-1');
    assert.equal(spy.calls.length, 2);
    assert.ok(!/\bfetch\s*\(/.test(REPO_SRC));
  });
  // 14
  test('update/approve error code korunur; ham output loglanmaz', async () => {
    const api = {
      put: () => Promise.resolve({ ok: false, error: 'x', code: 'AI_REPORT_OUTPUT_SECURITY_VIOLATION' }),
      post: () => Promise.resolve({ ok: false, error: 'x', code: 'AI_REPORT_ALREADY_APPROVED' }),
    };
    const repo = loadRepo(api);
    assert.equal((await repo.update('a-1', 'r-1', {})).code, 'AI_REPORT_OUTPUT_SECURITY_VIOLATION');
    assert.equal((await repo.approve('a-1', 'r-1')).code, 'AI_REPORT_ALREADY_APPROVED');
    assert.ok(!/console\./.test(REPO_SRC));
  });
});
