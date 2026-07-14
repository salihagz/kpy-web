'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const JS_DIR = path.resolve(__dirname, '../public/assets/js');
const CLIENT_CODE = readFileSync(path.join(JS_DIR, 'core/api-client.js'), 'utf8');

function jsonRes(status, body) {
  return {
    status,
    headers: { get: (h) => (h === 'content-type' ? 'application/json' : null) },
    json: () => Promise.resolve(body),
  };
}

function makeClient(mockFetch) {
  const savedFetch = global.fetch;
  const savedWindow = global.window;
  const mockWindow = { KPYApp: {} };
  global.fetch = mockFetch;
  global.window = mockWindow;
  new Function(CLIENT_CODE)();
  return {
    client: mockWindow.KPYApp.ApiClient,
    done: function () { global.fetch = savedFetch; global.window = savedWindow; },
  };
}

function tokenAwareFetch(calls, opts) {
  opts = opts || {};
  return function (url, options) {
    calls.push({ url, options });
    if (url.indexOf('/security/csrf-token') !== -1) {
      return Promise.resolve(jsonRes(200, { success: true, data: { csrfToken: opts.token || 'TOK123' } }));
    }
    if (opts.responder) return opts.responder(url, options, calls);
    return Promise.resolve(jsonRes(200, { ok: true }));
  };
}

// ── Frontend CSRF Tests ────────────────────────────────────────────────────────

describe('api-client — CSRF integration', () => {
  test('643. API client CSRF token alır (GET /security/csrf-token)', async () => {
    const calls = [];
    const { client, done } = makeClient(tokenAwareFetch(calls));
    try {
      const ok = await client.fetchCsrfToken();
      assert.equal(ok, true);
      assert.ok(calls.some((c) => c.url.indexOf('/api/v1/security/csrf-token') !== -1));
      assert.equal(client.hasCsrfToken(), true);
    } finally { done(); }
  });

  test('644. POST isteğine X-CSRF-Token ekler', async () => {
    const calls = [];
    const { client, done } = makeClient(tokenAwareFetch(calls, { token: 'ABC' }));
    try {
      await client.fetchCsrfToken();
      await client.post('/auth/login', { u: 1 });
      const call = calls.find((c) => c.url.indexOf('/auth/login') !== -1);
      assert.equal(call.options.headers['X-CSRF-Token'], 'ABC');
    } finally { done(); }
  });

  test('645. PUT isteğine X-CSRF-Token ekler', async () => {
    const calls = [];
    const { client, done } = makeClient(tokenAwareFetch(calls, { token: 'PUTT' }));
    try {
      await client.fetchCsrfToken();
      await client.put('/companies/1', { name: 'x' });
      const call = calls.find((c) => c.url.indexOf('/companies/1') !== -1);
      assert.equal(call.options.headers['X-CSRF-Token'], 'PUTT');
    } finally { done(); }
  });

  test('646. PATCH isteğine X-CSRF-Token ekler', async () => {
    const calls = [];
    const { client, done } = makeClient(tokenAwareFetch(calls, { token: 'PATCHH' }));
    try {
      await client.fetchCsrfToken();
      await client.patch('/users/1/role', { role: 'admin' });
      const call = calls.find((c) => c.url.indexOf('/users/1/role') !== -1);
      assert.equal(call.options.headers['X-CSRF-Token'], 'PATCHH');
    } finally { done(); }
  });

  test('647. DELETE isteğine X-CSRF-Token ekler', async () => {
    const calls = [];
    const { client, done } = makeClient(tokenAwareFetch(calls, { token: 'DELL' }));
    try {
      await client.fetchCsrfToken();
      await client.del('/companies/1');
      const call = calls.find((c) => c.url.indexOf('/companies/1') !== -1);
      assert.equal(call.options.headers['X-CSRF-Token'], 'DELL');
    } finally { done(); }
  });

  test('648. GET isteği X-CSRF-Token göndermez', async () => {
    const calls = [];
    const { client, done } = makeClient(tokenAwareFetch(calls));
    try {
      await client.fetchCsrfToken();
      await client.get('/health');
      const call = calls.find((c) => c.url.indexOf('/health') !== -1);
      assert.ok(!('X-CSRF-Token' in call.options.headers), 'GET token header taşımamalı');
    } finally { done(); }
  });

  test('649. CSRF 403 alınca token yeniler ve isteği tekrar eder', async () => {
    const calls = [];
    let postCount = 0;
    let tokenCount = 0;
    const { client, done } = makeClient(function (url, options) {
      calls.push({ url, options });
      if (url.indexOf('/security/csrf-token') !== -1) {
        tokenCount++;
        return Promise.resolve(jsonRes(200, { success: true, data: { csrfToken: 'T' + tokenCount } }));
      }
      postCount++;
      if (postCount === 1) {
        return Promise.resolve(jsonRes(403, { success: false, error: { code: 'CSRF_TOKEN_INVALID', message: 'x' } }));
      }
      return Promise.resolve(jsonRes(200, { ok: true }));
    });
    try {
      await client.fetchCsrfToken();
      const res = await client.post('/auth/login', {});
      assert.equal(res.ok, true, 'retry sonrası başarılı olmalı');
      assert.equal(postCount, 2, 'istek tam bir kez retry edilmeli');
      assert.ok(tokenCount >= 2, '403 sonrası token yenilenmeli');
    } finally { done(); }
  });

  test('650. CSRF 403 sonrası isteği yalnız BİR kez retry eder', async () => {
    const calls = [];
    let postCount = 0;
    const { client, done } = makeClient(function (url, options) {
      calls.push({ url, options });
      if (url.indexOf('/security/csrf-token') !== -1) {
        return Promise.resolve(jsonRes(200, { success: true, data: { csrfToken: 'TOK' } }));
      }
      postCount++;
      // her zaman CSRF 403 → sonsuz retry olmamalı
      return Promise.resolve(jsonRes(403, { success: false, error: { code: 'CSRF_TOKEN_INVALID', message: 'x' } }));
    });
    try {
      await client.fetchCsrfToken();
      const res = await client.post('/auth/login', {});
      assert.equal(postCount, 2, 'ilk istek + tek retry = 2 (sonsuz döngü yok)');
      assert.equal(res.ok, false, 'kalıcı 403 sonrası güvenli hata dönmeli');
      assert.ok(res.error && res.error.length > 0);
      assert.ok(!res.error.toLowerCase().includes('csrf_token_invalid'), 'teknik kod kullanıcıya sızmamalı');
    } finally { done(); }
  });

  test('651. Token localStorage\'a yazılmaz', () => {
    assert.ok(!/localStorage/.test(CLIENT_CODE), 'api-client localStorage kullanmamalı');
  });

  test('652. Token sessionStorage\'a yazılmaz', () => {
    assert.ok(!/sessionStorage/.test(CLIENT_CODE), 'api-client sessionStorage kullanmamalı');
  });

  test('653. Token console\'a yazılmaz', () => {
    assert.ok(!/console\./.test(CLIENT_CODE), 'api-client console kullanmamalı (token sızıntısı riski)');
  });

  test('654. main.js açılışta CSRF token alır', () => {
    const mainCode = readFileSync(path.join(JS_DIR, 'main.js'), 'utf8');
    assert.ok(/fetchCsrfToken\s*\(/.test(mainCode), 'main.js açılışta token prefetch etmeli');
  });
});
