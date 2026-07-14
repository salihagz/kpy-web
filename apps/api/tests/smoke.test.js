'use strict';

// WEB-07B — Güvenlik sonrası smoke testi.
// Güvenlik katmanının (CSRF + rate limit + routing + cookie + hata güvenliği) doğru
// bağlandığını tek dosyada, DB'den bağımsız (sahte pool) olarak hızlıca doğrular.
// Gerçek DB bağlantısı ayrıca health.test.js ve integration testlerinde doğrulanır.

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const session = require('express-session');
const supertest = require('supertest');

const createApp = require('../src/app');
const createAuthRouter = require('../src/routes/auth.routes');
const createUsersRouter = require('../src/routes/users.routes');
const createCompaniesRouter = require('../src/routes/companies.routes');
const { createSessionMiddleware } = require('../src/auth/session');
const { createRateLimiters } = require('../src/middleware/rate-limit');

const TEST_SECRET = 'kpy-test-secret-must-be-at-least-32-chars-ok';

function fakePool() {
  return {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} }),
    healthCheck: async () => true,
  };
}

function smokeApp(rlConfig) {
  const pool = fakePool();
  const sess = createSessionMiddleware({
    store: new session.MemoryStore(),
    secret: TEST_SECRET,
    cookieName: 'kpy.sid',
    ttlMinutes: 60,
    isProduction: false,
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    usersRouter: createUsersRouter(pool),
    companiesRouter: createCompaniesRouter(pool),
    csrf: true,
    csrfTokenBytes: 32,
    rateLimiters: createRateLimiters(rlConfig || { generalMax: 500, authMax: 50, mutationMax: 100 }),
    trustProxy: 0,
  });
}

// ── Smoke Tests ─────────────────────────────────────────────────────────────────

test('S1. Health endpoint çalışıyor (200)', async () => {
  const res = await supertest(smokeApp()).get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});

test('S2. CSRF token endpoint çalışıyor', async () => {
  const res = await supertest(smokeApp()).get('/api/v1/security/csrf-token');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(typeof res.body.data.csrfToken === 'string' && res.body.data.csrfToken.length >= 32);
});

test('S3. CSRF token response secret içermiyor', async () => {
  const res = await supertest(smokeApp()).get('/api/v1/security/csrf-token');
  const raw = JSON.stringify(res.body);
  assert.ok(!raw.includes(TEST_SECRET), 'SESSION_SECRET sızmamalı');
  assert.ok(!raw.includes(process.env.DATABASE_URL || 'no-db-url'), 'DATABASE_URL sızmamalı');
});

test('S4. API 404 JSON dönüyor', async () => {
  const res = await supertest(smokeApp()).get('/api/v1/no-such-endpoint');
  assert.equal(res.status, 404);
  assert.equal(res.body.ok, false);
});

test('S5. SPA fallback API route\'larını yutmuyor', async () => {
  const res = await supertest(smokeApp()).get('/api/v1/no-such-endpoint').set('Accept', 'text/html');
  assert.equal(res.status, 404);
  assert.equal(res.body.ok, false);
});

test('S6. Statik /.env erişilemez', async () => {
  const res = await supertest(smokeApp()).get('/.env');
  const raw = (typeof res.text === 'string' ? res.text : '') + JSON.stringify(res.body || {});
  assert.ok(!raw.includes('SESSION_SECRET=') && !raw.includes('DATABASE_URL='), '.env içeriği servis edilmemeli');
});

test('S7. Session cookie HttpOnly içeriyor', async () => {
  const res = await supertest(smokeApp()).get('/api/v1/security/csrf-token');
  const setCookie = res.headers['set-cookie'] || [];
  const joined = Array.isArray(setCookie) ? setCookie.join('; ') : String(setCookie);
  assert.ok(/kpy\.sid=/.test(joined), 'session cookie ayarlanmalı');
  assert.ok(/HttpOnly/i.test(joined), 'session cookie HttpOnly olmalı');
  assert.ok(/SameSite=Strict/i.test(joined), 'session cookie SameSite=Strict olmalı');
});

test('S8. Login token olmadan 403 dönüyor', async () => {
  const res = await supertest(smokeApp()).post('/api/v1/auth/login').send({ username: 'a', password: 'b' });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
});

test('S9. Login yanlış token ile 403 dönüyor', async () => {
  const agent = supertest.agent(smokeApp());
  await agent.get('/api/v1/security/csrf-token');
  const res = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', 'wrong').send({ username: 'a', password: 'b' });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
});

test('S10. Rate limit 429 response formatı güvenli', async () => {
  const app = smokeApp({ generalMax: 1, authMax: 100, mutationMax: 100 });
  await supertest(app).get('/api/v1/auth/bootstrap');
  const res = await supertest(app).get('/api/v1/auth/bootstrap');
  assert.equal(res.status, 429);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error.code, 'RATE_LIMIT_EXCEEDED');
  assert.deepEqual(Object.keys(res.body.error).sort(), ['code', 'message']);
  const raw = JSON.stringify(res.body).toLowerCase();
  assert.ok(!/stack|node_modules|127\.0\.0\.1|\.js:\d+/.test(raw), 'stack/IP sızmamalı');
});
