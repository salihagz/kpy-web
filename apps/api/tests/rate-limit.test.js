'use strict';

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

// Rate limiting DB'den bağımsızdır. Basit bir sahte pool ile testler hızlı ve deterministik.
function fakePool() {
  const fakeClient = { query: async () => ({ rows: [{ count: '0', c: '0' }] }), release() {} };
  return {
    query: async () => ({ rows: [{ count: '0', c: '0' }] }),
    connect: async () => fakeClient,
    healthCheck: async () => true,
  };
}

function createRateLimitApp(rlConfig) {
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
    rateLimiters: createRateLimiters(rlConfig),
    trustProxy: 0,
  });
}

async function hitN(app, method, path, n, body) {
  const statuses = [];
  for (let i = 0; i < n; i++) {
    let req = supertest(app)[method](path);
    if (body) req = req.send(body);
    // eslint-disable-next-line no-await-in-loop
    const res = await req;
    statuses.push(res.status);
  }
  return statuses;
}

// ── Rate Limit Tests ──────────────────────────────────────────────────────────

test('616. Genel API limit aşılınca 429 döner', async () => {
  const app = createRateLimitApp({ generalMax: 2, authMax: 100, mutationMax: 100 });
  const statuses = await hitN(app, 'get', '/api/v1/auth/bootstrap', 3);
  assert.equal(statuses[2], 429, `3. istek 429 olmalı, alınan: ${statuses}`);
});

test('617. Auth limiti genel limitten daha sıkıdır', async () => {
  const app = createRateLimitApp({ generalMax: 100, authMax: 2, mutationMax: 100 });
  const statuses = await hitN(app, 'post', '/api/v1/auth/login', 3, { username: 'x', password: 'y' });
  assert.equal(statuses[2], 429, `auth limiti 3. istekte devreye girmeli: ${statuses}`);
});

test('618. Login limit aşılınca 429 döner', async () => {
  const app = createRateLimitApp({ generalMax: 100, authMax: 2, mutationMax: 100 });
  const statuses = await hitN(app, 'post', '/api/v1/auth/login', 3, { username: 'x', password: 'y' });
  assert.ok(statuses.includes(429), `login 429 dönmeli: ${statuses}`);
});

test('619. Bootstrap limit aşılınca 429 döner', async () => {
  const app = createRateLimitApp({ generalMax: 100, authMax: 2, mutationMax: 100 });
  const statuses = await hitN(app, 'post', '/api/v1/auth/bootstrap', 3, { username: 'x' });
  assert.equal(statuses[2], 429, `bootstrap 3. istek 429: ${statuses}`);
});

test('620. Change-password limit aşılınca 429 döner', async () => {
  const app = createRateLimitApp({ generalMax: 100, authMax: 2, mutationMax: 100 });
  const statuses = await hitN(app, 'post', '/api/v1/auth/change-password', 3, {});
  assert.equal(statuses[2], 429, `change-password 3. istek 429: ${statuses}`);
});

test('621. Admin mutasyon limiti aşılınca 429 döner', async () => {
  const app = createRateLimitApp({ generalMax: 100, authMax: 100, mutationMax: 2 });
  const statuses = await hitN(app, 'post', '/api/v1/companies', 3, { companyName: 'x' });
  assert.equal(statuses[2], 429, `mutation 3. istek 429: ${statuses}`);
});

test('622. 429 response stack trace içermez', async () => {
  const app = createRateLimitApp({ generalMax: 1, authMax: 100, mutationMax: 100 });
  await supertest(app).get('/api/v1/auth/bootstrap');
  const res = await supertest(app).get('/api/v1/auth/bootstrap');
  assert.equal(res.status, 429);
  const raw = JSON.stringify(res.body);
  assert.ok(!/stack|at Object|node_modules|\.js:\d+/i.test(raw), 'stack trace sızmamalı');
});

test('623. 429 response IP / internal key / secret içermez', async () => {
  const app = createRateLimitApp({ generalMax: 1, authMax: 100, mutationMax: 100 });
  await supertest(app).get('/api/v1/auth/bootstrap');
  const res = await supertest(app).get('/api/v1/auth/bootstrap');
  assert.equal(res.body.error.code, 'RATE_LIMIT_EXCEEDED');
  const keys = Object.keys(res.body.error);
  assert.deepEqual(keys.sort(), ['code', 'message'], 'yalnız code+message dönmeli');
  const raw = JSON.stringify(res.body).toLowerCase();
  assert.ok(!raw.includes('127.0.0.1') && !raw.includes('::1') && !raw.includes('ip'), 'IP sızmamalı');
});

test('624. Test ortamında limit store yeni app ile sıfırlanır', async () => {
  const app1 = createRateLimitApp({ generalMax: 1, authMax: 100, mutationMax: 100 });
  await supertest(app1).get('/api/v1/auth/bootstrap');
  const exhausted = await supertest(app1).get('/api/v1/auth/bootstrap');
  assert.equal(exhausted.status, 429, 'app1 ikinci istekte tükenmeli');

  const app2 = createRateLimitApp({ generalMax: 1, authMax: 100, mutationMax: 100 });
  const fresh = await supertest(app2).get('/api/v1/auth/bootstrap');
  assert.notEqual(fresh.status, 429, 'yeni app taze limiter ile başlamalı');
});

test('625. Health endpoint rate limitten etkilenmez', async () => {
  const app = createRateLimitApp({ generalMax: 1, authMax: 100, mutationMax: 100 });
  const statuses = await hitN(app, 'get', '/api/v1/health', 5);
  assert.ok(statuses.every((s) => s !== 429), `health throttle edilmemeli: ${statuses}`);
});
