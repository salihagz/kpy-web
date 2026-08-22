'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const JS_DIR = path.resolve(__dirname, '../public/assets/js');
const API_CLIENT_SRC = readFileSync(path.join(JS_DIR, 'core/api-client.js'), 'utf8');
const REPO_SRC = readFileSync(path.join(JS_DIR, 'repositories/ai-report.repository.js'), 'utf8');

// ── ApiClient'ı sahte global fetch/setTimeout/AbortController ile yükle ──────────
function mockResponse() {
  return { status: 200, headers: { get: function () { return 'application/json'; } }, json: function () { return Promise.resolve({ ok: true }); } };
}
function withStubs(fn) {
  const orig = { st: global.setTimeout, ct: global.clearTimeout, fetch: global.fetch, ac: global.AbortController };
  const calls = { timeouts: [], lastUrl: null, lastOpts: null };
  global.setTimeout = function (cb, ms) { calls.timeouts.push(ms); return { _fake: true }; };
  global.clearTimeout = function () {};
  global.AbortController = function () { this.signal = {}; this.abort = function () {}; };
  global.fetch = function (url, opts) { calls.lastUrl = url; calls.lastOpts = opts; return Promise.resolve(mockResponse()); };
  const win = { KPYApp: {} };
  new Function('window', API_CLIENT_SRC)(win);
  return Promise.resolve(fn(win.KPYApp.ApiClient, calls)).finally(function () {
    global.setTimeout = orig.st; global.clearTimeout = orig.ct; global.fetch = orig.fetch; global.AbortController = orig.ac;
  });
}
function lastTimeout(calls) { return calls.timeouts[calls.timeouts.length - 1]; }

// ── Repository spy (options yakalar) ────────────────────────────────────────────
function makeApiSpy() {
  const calls = [];
  return {
    calls,
    get: function (url, options) { calls.push({ method: 'GET', url, options: options }); return Promise.resolve({ ok: true }); },
    post: function (url, body, options) { calls.push({ method: 'POST', url, body: body, options: options }); return Promise.resolve({ ok: true }); },
    put: function (url, body, options) { calls.push({ method: 'PUT', url, body: body, options: options }); return Promise.resolve({ ok: true }); },
    del: function (url, options) { calls.push({ method: 'DELETE', url, options: options }); return Promise.resolve({ ok: true }); },
  };
}
function loadRepo(spy) {
  const win = { KPYApp: { ApiClient: spy } };
  new Function('window', REPO_SRC)(win);
  return win.KPYApp.AiReportRepository;
}
const GENERATE_TIMEOUT = 240000;
const DEFAULT_TIMEOUT = 30000;

describe('ApiClient — per-request timeout', () => {
  test('1. Varsayılan timeout korunur (30000)', async () => {
    await withStubs(async function (api, calls) { await api.get('/x'); assert.equal(lastTimeout(calls), DEFAULT_TIMEOUT); });
  });
  test('2. Per-request timeout desteklenir (240000)', async () => {
    await withStubs(async function (api, calls) { await api.post('/x', { a: 1 }, { timeoutMs: GENERATE_TIMEOUT }); assert.equal(lastTimeout(calls), GENERATE_TIMEOUT); });
  });
  test('3. timeoutMs istek gövdesine gönderilmez', async () => {
    await withStubs(async function (api, calls) { await api.post('/x', { a: 1 }, { timeoutMs: GENERATE_TIMEOUT }); assert.ok(!/timeoutMs/.test(calls.lastOpts.body)); assert.ok(!/240000/.test(calls.lastOpts.body)); });
  });
  test('4. timeoutMs başlıklara konmaz', async () => {
    await withStubs(async function (api, calls) { await api.post('/x', { a: 1 }, { timeoutMs: GENERATE_TIMEOUT }); assert.ok(!Object.prototype.hasOwnProperty.call(calls.lastOpts.headers, 'timeoutMs')); assert.ok(!/240000/.test(JSON.stringify(calls.lastOpts.headers))); });
  });
  test('5. Geçersiz timeoutMs varsayılana düşer', async () => {
    await withStubs(async function (api, calls) { await api.get('/x', { timeoutMs: -5 }); assert.equal(lastTimeout(calls), DEFAULT_TIMEOUT); });
    await withStubs(async function (api, calls) { await api.get('/x', { timeoutMs: 'çok' }); assert.equal(lastTimeout(calls), DEFAULT_TIMEOUT); });
  });
  test('6. Global timeout değişmedi (kaynak sabit 30000)', () => {
    assert.match(API_CLIENT_SRC, /TIMEOUT_MS\s*=\s*30000/);
  });
});

describe('AiReportRepository — generate uzun timeout, diğerleri varsayılan', () => {
  test('7. generate 240000 ms timeout geçer', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).generate('a-1');
    const c = spy.calls[0];
    assert.equal(c.method, 'POST');
    assert.ok(c.options && c.options.timeoutMs === GENERATE_TIMEOUT, 'generate timeoutMs 240000 olmalı');
  });
  test('8. generate gövdesi timeout/model içermez', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).generate('a-1');
    const s = JSON.stringify(spy.calls[0].body);
    assert.ok(!/timeout/i.test(s) && !/model/i.test(s) && !/240000/.test(s));
  });
  test('9. list varsayılan timeout kullanır (timeoutMs yok)', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).list('a-1', {});
    assert.ok(!spy.calls[0].options || spy.calls[0].options.timeoutMs === undefined);
  });
  test('10. getLatest varsayılan timeout', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).getLatest('a-1');
    assert.ok(!spy.calls[0].options || spy.calls[0].options.timeoutMs === undefined);
  });
  test('11. getById varsayılan timeout', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).getById('a-1', 'r-1');
    assert.ok(!spy.calls[0].options || spy.calls[0].options.timeoutMs === undefined);
  });
  test('12. update varsayılan timeout', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).update('a-1', 'r-1', {});
    assert.ok(!spy.calls[0].options || spy.calls[0].options.timeoutMs === undefined);
  });
  test('13. approve varsayılan timeout', async () => {
    const spy = makeApiSpy();
    await loadRepo(spy).approve('a-1', 'r-1');
    assert.ok(!spy.calls[0].options || spy.calls[0].options.timeoutMs === undefined);
  });
  test('14. GENERATE_TIMEOUT_MS repo kaynağında 240000 ve backend\'e gitmez', () => {
    assert.match(REPO_SRC, /GENERATE_TIMEOUT_MS\s*=\s*240000/);
    // yalnız 3. argümanda (request options) geçer, gövdede değil.
    assert.match(REPO_SRC, /timeoutMs:\s*GENERATE_TIMEOUT_MS/);
  });
});
