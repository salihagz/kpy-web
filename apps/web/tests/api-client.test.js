'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const JS_DIR = path.resolve(__dirname, '../public/assets/js');
const CLIENT_CODE = readFileSync(path.join(JS_DIR, 'core/api-client.js'), 'utf8');

function makeClient(mockFetch, stateOverride) {
  const savedFetch = global.fetch;
  const savedWindow = global.window;

  const mockWindow = { KPYApp: {} };
  if (stateOverride) mockWindow.KPYApp.State = stateOverride;

  global.fetch = mockFetch;
  global.window = mockWindow;
  new Function(CLIENT_CODE)();

  return {
    client: mockWindow.KPYApp.ApiClient,
    window: mockWindow,
    done: function () {
      global.fetch = savedFetch;
      global.window = savedWindow;
    },
  };
}

// Test 421
describe('ApiClient — GET', () => {
  test('GET builds correct URL with /api/v1 base', async () => {
    let capturedUrl;
    const { client, done } = makeClient(function (url) {
      capturedUrl = url;
      return Promise.resolve({ status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ ok: true }) });
    });
    try {
      await client.get('/health');
      assert.equal(capturedUrl, '/api/v1/health');
    } finally { done(); }
  });

  // Test 422
  test('POST sends JSON body', async () => {
    let capturedBody;
    const { client, done } = makeClient(function (url, opts) {
      capturedBody = opts.body;
      return Promise.resolve({ status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ ok: true }) });
    });
    try {
      await client.post('/auth/login', { username: 'test', password: 'x' });
      const parsed = JSON.parse(capturedBody);
      assert.equal(parsed.username, 'test');
    } finally { done(); }
  });

  // Test 423
  test('PUT uses PUT method', async () => {
    let capturedMethod;
    const { client, done } = makeClient(function (url, opts) {
      capturedMethod = opts.method;
      return Promise.resolve({ status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ ok: true }) });
    });
    try {
      await client.put('/companies/123', { companyName: 'Test' });
      assert.equal(capturedMethod, 'PUT');
    } finally { done(); }
  });

  // Test 424
  test('Credentials include is always set', async () => {
    let capturedCredentials;
    const { client, done } = makeClient(function (url, opts) {
      capturedCredentials = opts.credentials;
      return Promise.resolve({ status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ ok: true }) });
    });
    try {
      await client.get('/auth/me');
      assert.equal(capturedCredentials, 'include');
    } finally { done(); }
  });

  // Test 425
  test('204 response returns { ok: true } safely', async () => {
    const { client, done } = makeClient(function () {
      return Promise.resolve({ status: 204, headers: { get: () => null } });
    });
    try {
      const result = await client.post('/auth/logout', {});
      assert.equal(result.ok, true);
    } finally { done(); }
  });

  // Test 426
  test('API error code is preserved in response', async () => {
    const { client, done } = makeClient(function () {
      return Promise.resolve({
        status: 401,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ ok: false, error: 'Oturum bulunamadı' }),
      });
    });
    try {
      const result = await client.get('/auth/me');
      assert.equal(result.ok, false);
      assert.equal(result.error, 'Oturum bulunamadı');
    } finally { done(); }
  });

  // Test 427
  test('Network error is normalized to user-friendly message', async () => {
    const { client, done } = makeClient(function () {
      return Promise.reject(new Error('Network failure'));
    });
    try {
      const result = await client.get('/health');
      assert.equal(result.ok, false);
      assert.ok(result.error, 'Error message should be present');
      assert.ok(!result.error.includes('Network failure'), 'Raw network error should not be exposed');
    } finally { done(); }
  });

  // Test 428
  test('AbortController timeout produces safe error', async () => {
    const { client, done } = makeClient(function (url, opts) {
      return new Promise(function (resolve, reject) {
        if (opts.signal) {
          opts.signal.addEventListener('abort', function () {
            const err = new Error('AbortError');
            err.name = 'AbortError';
            reject(err);
          });
        }
        setTimeout(function () {
          const err = new Error('AbortError');
          err.name = 'AbortError';
          reject(err);
        }, 50);
      });
    });
    try {
      const result = await client.get('/health');
      assert.equal(result.ok, false);
      assert.ok(result.error.length > 0, 'Timeout error message should be present');
    } finally { done(); }
  });

  // Test 429
  test('HTML response does not cause JSON parse error to bubble', async () => {
    const { client, done } = makeClient(function () {
      return Promise.resolve({
        status: 200,
        headers: { get: () => 'text/html; charset=utf-8' },
        text: () => Promise.resolve('<html>...</html>'),
        json: () => Promise.reject(new SyntaxError('JSON parse error')),
      });
    });
    try {
      const result = await client.get('/some-path');
      assert.equal(result.ok, false);
      assert.ok(result.error, 'Should have error message');
      assert.ok(!result.error.toLowerCase().includes('json'), 'Should not expose JSON parse error to user');
    } finally { done(); }
  });

  // Test 430
  test('401 response triggers state auth reset', async () => {
    const stateStore = {};
    const mockState = {
      set: function (k, v) { stateStore[k] = v; },
      get: function (k) { return stateStore[k]; },
    };

    const { client, done } = makeClient(
      function () {
        return Promise.resolve({
          status: 401,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({ ok: false, error: 'Unauthorized' }),
        });
      },
      mockState,
    );

    try {
      await client.get('/auth/me');
      assert.equal(stateStore['authStatus'], 'unauthenticated');
      assert.equal(stateStore['currentUser'], null);
    } finally { done(); }
  });
});
