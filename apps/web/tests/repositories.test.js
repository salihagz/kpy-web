'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const JS_DIR = path.resolve(__dirname, '../public/assets/js');

function makeApiSpy() {
  const calls = [];
  const ApiClient = {
    calls,
    get: function (url) { calls.push({ method: 'GET', url }); return Promise.resolve({ ok: true }); },
    post: function (url, body) { calls.push({ method: 'POST', url, body }); return Promise.resolve({ ok: true }); },
    put: function (url, body) { calls.push({ method: 'PUT', url, body }); return Promise.resolve({ ok: true }); },
    patch: function (url, body) { calls.push({ method: 'PATCH', url, body }); return Promise.resolve({ ok: true }); },
  };
  return ApiClient;
}

function loadRepo(filename, apiSpy) {
  const mockWindow = { KPYApp: { ApiClient: apiSpy } };
  const code = readFileSync(path.join(JS_DIR, 'repositories', filename), 'utf8');
  const fn = new Function('window', code);
  fn(mockWindow);
  return mockWindow.KPYApp;
}

// ══════════════════════════════════════════════
// AUTH REPOSITORY
// ══════════════════════════════════════════════

// Test 431
describe('AuthRepository', () => {
  test('getBootstrapStatus calls GET /auth/bootstrap', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.getBootstrapStatus();
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/auth/bootstrap');
  });

  // Test 432
  test('createFirstAdmin calls POST /auth/bootstrap', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.createFirstAdmin({ username: 'a', fullName: 'A B', password: 'x', passwordConfirmation: 'x' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/auth/bootstrap');
  });

  // Test 433
  test('login calls POST /auth/login', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.login({ username: 'u', password: 'p' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/auth/login');
  });

  // Test 434
  test('logout calls POST /auth/logout', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.logout();
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/auth/logout');
  });

  // Test 435
  test('getCurrentUser calls GET /auth/me', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.getCurrentUser();
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/auth/me');
  });

  // Test 436
  test('changePassword calls POST /auth/change-password', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.changePassword({ currentPassword: 'a', newPassword: 'b', newPasswordConfirmation: 'b' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/auth/change-password');
  });

  // Test 437
  test('checkPermission URL encodes the permission name', async () => {
    const spy = makeApiSpy();
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.checkPermission('companies.view');
    assert.equal(spy.calls[0].url, '/auth/permission/companies.view');
    assert.equal(spy.calls[0].method, 'GET');
  });

  // Test 438
  test('AuthRepository does not log password', async () => {
    const spy = makeApiSpy();
    const logCalls = [];
    const originalLog = console.log;
    console.log = function () { logCalls.push(Array.from(arguments)); };
    const { AuthRepository } = loadRepo('auth.repository.js', spy);
    await AuthRepository.login({ username: 'u', password: 'secret123' });
    console.log = originalLog;
    const logged = logCalls.map(a => a.join(' ')).join(' ');
    assert.ok(!logged.includes('secret123'), 'Password must not be logged');
  });

  // Test 439
  test('AuthRepository does not write token to localStorage', () => {
    const localStorageCalls = [];
    const mockWindow = {
      KPYApp: { ApiClient: makeApiSpy() },
      localStorage: {
        setItem: function (k, v) { localStorageCalls.push({ k, v }); },
        getItem: function () { return null; },
      },
    };
    const code = readFileSync(path.join(JS_DIR, 'repositories/auth.repository.js'), 'utf8');
    const fn = new Function('window', code);
    fn(mockWindow);
    assert.equal(localStorageCalls.length, 0, 'No localStorage writes during module load');
  });

  // Test 440
  test('AuthRepository does not read document.cookie', () => {
    let cookieAccessed = false;
    const mockWindow = {
      KPYApp: { ApiClient: makeApiSpy() },
    };
    const mockDocument = {};
    Object.defineProperty(mockDocument, 'cookie', {
      get: function () { cookieAccessed = true; return ''; },
    });
    const code = readFileSync(path.join(JS_DIR, 'repositories/auth.repository.js'), 'utf8');
    const fn = new Function('window', 'document', code);
    fn(mockWindow, mockDocument);
    assert.equal(cookieAccessed, false, 'Cookie must not be read by auth repository');
  });
});

// ══════════════════════════════════════════════
// USERS REPOSITORY
// ══════════════════════════════════════════════

// Test 441
describe('UsersRepository', () => {
  test('list calls GET /users', async () => {
    const spy = makeApiSpy();
    const { UsersRepository } = loadRepo('users.repository.js', spy);
    await UsersRepository.list();
    assert.equal(spy.calls[0].method, 'GET');
    assert.ok(spy.calls[0].url.startsWith('/users'));
  });

  // Test 442
  test('create calls POST /users', async () => {
    const spy = makeApiSpy();
    const { UsersRepository } = loadRepo('users.repository.js', spy);
    await UsersRepository.create({ username: 'u', fullName: 'U N', password: 'x', passwordConfirmation: 'x', role: 'viewer' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/users');
  });

  // Test 443
  test('updateRole calls PATCH /users/:id/role', async () => {
    const spy = makeApiSpy();
    const { UsersRepository } = loadRepo('users.repository.js', spy);
    await UsersRepository.updateRole('uuid-123', 'viewer');
    assert.equal(spy.calls[0].method, 'PATCH');
    assert.ok(spy.calls[0].url.includes('/users/uuid-123/role'));
  });

  // Test 444
  test('setActive calls PATCH /users/:id/active', async () => {
    const spy = makeApiSpy();
    const { UsersRepository } = loadRepo('users.repository.js', spy);
    await UsersRepository.setActive('uuid-456', false);
    assert.equal(spy.calls[0].method, 'PATCH');
    assert.ok(spy.calls[0].url.includes('/users/uuid-456/active'));
  });

  // Test 445
  test('resetPassword calls POST /users/:id/reset-password', async () => {
    const spy = makeApiSpy();
    const { UsersRepository } = loadRepo('users.repository.js', spy);
    await UsersRepository.resetPassword('uuid-789', { temporaryPassword: 'x', temporaryPasswordConfirmation: 'x' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.ok(spy.calls[0].url.includes('/users/uuid-789/reset-password'));
  });

  // Test 446
  test('list query parameters are safely encoded', async () => {
    const spy = makeApiSpy();
    const { UsersRepository } = loadRepo('users.repository.js', spy);
    await UsersRepository.list({ role: 'admin&injected=true' });
    const url = spy.calls[0].url;
    assert.ok(!url.includes('&injected=true'), 'Query params must be URL-encoded');
  });
});

// ══════════════════════════════════════════════
// COMPANIES REPOSITORY
// ══════════════════════════════════════════════

// Test 447
describe('CompaniesRepository', () => {
  test('list calls GET /companies', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.list();
    assert.equal(spy.calls[0].method, 'GET');
    assert.ok(spy.calls[0].url.startsWith('/companies'));
  });

  // Test 448
  test('get calls GET /companies/:id', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.get('company-uuid');
    assert.equal(spy.calls[0].method, 'GET');
    assert.ok(spy.calls[0].url.includes('/companies/company-uuid'));
  });

  // Test 449
  test('create calls POST /companies', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.create({ companyCode: 'TEST', companyName: 'Test', sector: 'IT', employeeCount: 10, ownershipType: 'private' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/companies');
  });

  // Test 450
  test('update uses PUT method', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.update('company-uuid', { companyName: 'Updated' });
    assert.equal(spy.calls[0].method, 'PUT');
    assert.ok(spy.calls[0].url.includes('/companies/company-uuid'));
  });

  // Test 451
  test('archive calls POST /companies/:id/archive', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.archive('company-uuid');
    assert.equal(spy.calls[0].method, 'POST');
    assert.ok(spy.calls[0].url.includes('/companies/company-uuid/archive'));
  });

  // Test 452
  test('restore calls POST /companies/:id/restore', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.restore('company-uuid');
    assert.equal(spy.calls[0].method, 'POST');
    assert.ok(spy.calls[0].url.includes('/companies/company-uuid/restore'));
  });

  // Test 453
  test('UUID in path is safely encoded', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.get('uuid with spaces');
    const url = spy.calls[0].url;
    assert.ok(!url.includes(' '), 'UUID with spaces should be encoded');
  });

  // Test 454
  test('Query filters are safely encoded', async () => {
    const spy = makeApiSpy();
    const { CompaniesRepository } = loadRepo('companies.repository.js', spy);
    await CompaniesRepository.list({ search: 'test & inject=1' });
    const url = spy.calls[0].url;
    assert.ok(!url.includes('inject=1'), 'Injected query params must be encoded');
    assert.ok(url.includes('search='), 'Search param should be present');
  });
});
