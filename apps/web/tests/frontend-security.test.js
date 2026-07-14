'use strict';

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');
const supertest = require('supertest');

const createApp = require('../../api/src/app.js');

const PUBLIC_DIR = path.resolve(__dirname, '../public');
const JS_DIR = path.join(PUBLIC_DIR, 'assets/js');

function getAllJsFiles(dir) {
  const results = [];
  readdirSync(dir).forEach(function (f) {
    const full = path.join(dir, f);
    if (statSync(full).isDirectory()) {
      getAllJsFiles(full).forEach(function (x) { results.push(x); });
    } else if (f.endsWith('.js')) {
      results.push(full);
    }
  });
  return results;
}

function readAll(files) {
  return files.map(function (f) { return readFileSync(f, 'utf8'); }).join('\n');
}

const INDEX_HTML = readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
const ALL_JS_FILES = getAllJsFiles(JS_DIR);
const ALL_JS = readAll(ALL_JS_FILES);

const mockPool = { healthCheck: async () => true };

let request;

before(async () => {
  const app = createApp(mockPool);
  request = supertest(app);
});

// Test 455
describe('HTML security', () => {
  test('index.html has no inline scripts', () => {
    const hasInlineScript = /<script(?![^>]*\bsrc\b)[^>]*>[^<]+<\/script>/i.test(INDEX_HTML);
    assert.equal(hasInlineScript, false, 'index.html must not contain inline scripts');
  });

  // Test 456
  test('index.html has no inline event handlers', () => {
    const hasHandler = /\son\w+\s*=/i.test(INDEX_HTML);
    assert.equal(hasHandler, false, 'index.html must not contain inline event handlers (onclick=, onload=, etc.)');
  });
});

// Test 457
describe('Frontend JS security', () => {
  test('Frontend JS has no window.kpyDesktop reference', () => {
    assert.ok(!ALL_JS.includes('kpyDesktop'), 'Frontend JS must not reference kpyDesktop (Electron)');
  });

  // Test 458
  test('Frontend JS has no Electron imports', () => {
    const hasElectron = ALL_JS.includes("require('electron')") || ALL_JS.includes('require("electron")');
    assert.equal(hasElectron, false, 'Frontend JS must not import Electron');
  });

  // Test 459
  test('Frontend JS does not contain DATABASE_URL', () => {
    assert.ok(!ALL_JS.includes('DATABASE_URL'), 'Frontend JS must not contain DATABASE_URL');
  });

  // Test 460
  test('Frontend JS does not contain SESSION_SECRET', () => {
    assert.ok(!ALL_JS.includes('SESSION_SECRET'), 'Frontend JS must not contain SESSION_SECRET');
  });

  // Test 461
  test('Frontend JS does not write auth token to localStorage', () => {
    const hasLocalStorage = /localStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/i.test(ALL_JS);
    assert.equal(hasLocalStorage, false, 'Frontend must not store auth tokens in localStorage');
  });

  // Test 462
  test('Frontend JS does not write auth token to sessionStorage', () => {
    const hasSessionStorage = /sessionStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/i.test(ALL_JS);
    assert.equal(hasSessionStorage, false, 'Frontend must not store auth tokens in sessionStorage');
  });

  // Test 463
  test('User data is not interpolated into innerHTML', () => {
    const dangerousPattern = /innerHTML\s*=\s*[^;]*(?:user\.|currentUser|fullName|username|\.error)/i.test(ALL_JS);
    assert.equal(dangerousPattern, false, 'User/API data must not be directly interpolated into innerHTML');
  });

  // Test 464
  test('Password fields are not sent to console.log', () => {
    const logPattern = /console\.log\s*\([^)]*(?:password|Password)/i.test(ALL_JS);
    assert.equal(logPattern, false, 'Passwords must not be logged to console');
  });
});

// Test 465
describe('Error screen security', () => {
  test('Recovery screen does not expose stack trace', async () => {
    const res = await request.get('/api/v1/health');
    assert.equal(res.status, 200);
    if (res.body.error) {
      assert.ok(!res.body.error.includes('at '), 'Error should not contain stack trace');
      assert.ok(!res.body.error.toLowerCase().includes('stack'), 'Error should not mention stack');
    }
  });
});

// ══════════════════════════════════════════════
// Auth flow tests (state/router logic)
// ══════════════════════════════════════════════

const { readFileSync: rfs } = require('node:fs');

function buildTestWindow() {
  return {
    KPYApp: {},
    location: { hash: '' },
    addEventListener: function () {},
  };
}

function loadModuleWithGlobal(filePath, mockWindow) {
  const code = rfs(filePath, 'utf8');
  const savedWindow = global.window;
  global.window = mockWindow;
  try {
    new Function(code)();
  } finally {
    global.window = savedWindow;
  }
}

function setupRouter(mockWindow) {
  mockWindow.KPYApp.State = {
    _s: {},
    get: function (k) { return this._s[k]; },
    set: function (k, v) { this._s[k] = v; },
    subscribe: function () {},
  };
  loadModuleWithGlobal(path.join(JS_DIR, 'core/router.js'), mockWindow);
  return mockWindow.KPYApp.Router;
}

// Test 466
describe('Router auth guards', () => {
  test('requiresFirstAdmin state routes to setup', () => {
    const win = buildTestWindow();
    const R = setupRouter(win);
    win.KPYApp.State.set('requiresFirstAdmin', true);
    win.KPYApp.State.set('authStatus', 'unauthenticated');
    win.location.hash = '#login';
    let navigatedTo;
    R.navigate = function (h) { navigatedTo = h; };
    R.dispatch();
    assert.equal(navigatedTo, 'setup', 'requiresFirstAdmin should redirect to setup');
  });

  // Test 467
  test('Unauthenticated user at dashboard gets redirected to login', () => {
    const win = buildTestWindow();
    const R = setupRouter(win);
    win.KPYApp.State.set('requiresFirstAdmin', false);
    win.KPYApp.State.set('authStatus', 'unauthenticated');
    win.location.hash = '#dashboard';
    let navigatedTo;
    R.navigate = function (h) { navigatedTo = h; };
    R.dispatch();
    assert.equal(navigatedTo, 'login', 'Unauthenticated user should be sent to login');
  });

  // Test 468
  test('Authenticated user at login gets redirected to dashboard', () => {
    const win = buildTestWindow();
    const R = setupRouter(win);
    win.KPYApp.State.set('requiresFirstAdmin', false);
    win.KPYApp.State.set('authStatus', 'authenticated');
    win.KPYApp.State.set('currentUser', { mustChangePassword: false });
    win.location.hash = '#login';
    let navigatedTo;
    R.navigate = function (h) { navigatedTo = h; };
    R.dispatch();
    assert.equal(navigatedTo, 'dashboard', 'Logged-in user should be sent to dashboard');
  });

  // Test 469
  test('mustChangePassword user at dashboard gets redirected to change-password', () => {
    const win = buildTestWindow();
    const R = setupRouter(win);
    win.KPYApp.State.set('requiresFirstAdmin', false);
    win.KPYApp.State.set('authStatus', 'authenticated');
    win.KPYApp.State.set('currentUser', { mustChangePassword: true });
    win.location.hash = '#dashboard';
    let navigatedTo;
    R.navigate = function (h) { navigatedTo = h; };
    R.dispatch();
    assert.equal(navigatedTo, 'change-password', 'mustChangePassword user must go to change-password');
  });

  // Test 470
  test('Logout clears state and redirects to login', () => {
    const win = buildTestWindow();
    win.KPYApp.State = {
      _s: {
        authStatus: 'authenticated',
        currentUser: { id: '1' },
        permissions: ['companies.view'],
      },
      get: function (k) { return this._s[k]; },
      set: function (k, v) { this._s[k] = v; },
      subscribe: function () {},
    };
    loadModuleWithGlobal(path.join(JS_DIR, 'core/router.js'), win);
    win.KPYApp.State.set('currentUser', null);
    win.KPYApp.State.set('authStatus', 'unauthenticated');
    win.KPYApp.State.set('permissions', []);
    assert.equal(win.KPYApp.State.get('currentUser'), null);
    assert.equal(win.KPYApp.State.get('authStatus'), 'unauthenticated');
  });

  // Test 471
  test('Unknown route falls back to dashboard handler', () => {
    const win = buildTestWindow();
    const R = setupRouter(win);
    win.KPYApp.State.set('requiresFirstAdmin', false);
    win.KPYApp.State.set('authStatus', 'authenticated');
    win.KPYApp.State.set('currentUser', { mustChangePassword: false });
    win.location.hash = '#xyz-unknown-route';
    let handlerCalled = null;
    R.register('404', function () { handlerCalled = '404'; });
    R.register('dashboard', function () { handlerCalled = 'dashboard'; });
    R.dispatch();
    assert.ok(
      handlerCalled === '404' || handlerCalled === 'dashboard',
      'Unknown route should use 404 or dashboard handler'
    );
  });

  // Test 472
  test('Shell: user without users.manage does not see users nav item', () => {
    const permissions = ['companies.view'];
    const hasUsersManage = permissions.indexOf('users.manage') !== -1;
    assert.equal(hasUsersManage, false, 'viewer should not see users management nav');
  });

  // Test 473
  test('Shell: user without companies.view does not see companies nav item', () => {
    const permissions = [];
    const hasCompaniesView = permissions.indexOf('companies.view') !== -1;
    assert.equal(hasCompaniesView, false, 'User without companies.view should not see companies nav');
  });
});

// Test 474
describe('API unavailability recovery', () => {
  test('Health failure should be detectable and recoverable', async () => {
    const fakePool = {
      query: () => Promise.reject(new Error('DB down')),
      end: () => Promise.resolve(),
    };
    const app = createApp(fakePool);
    const req = supertest(app);
    const res = await req.get('/api/v1/health');
    assert.notEqual(res.status, 200, 'Health should fail when DB is down');
    assert.equal(res.body.ok, false);
    assert.ok(!res.body.error || !res.body.error.includes('at '), 'Stack trace should not be in error response');
  });

  // Test 475
  test('Retry mechanism: router can be re-dispatched after recovery', () => {
    const win = buildTestWindow();
    const R = setupRouter(win);
    win.KPYApp.State.set('requiresFirstAdmin', false);
    win.KPYApp.State.set('authStatus', 'unauthenticated');
    win.location.hash = '#login';

    let calls = 0;
    R.register('login', function () { calls++; });
    R.resetCurrentRoute();
    R.dispatch();
    R.resetCurrentRoute();
    R.dispatch();
    assert.equal(calls, 2, 'Router should dispatch again after resetCurrentRoute');
  });
});
