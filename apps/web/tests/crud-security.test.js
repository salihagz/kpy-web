'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const JS_DIR    = path.resolve(__dirname, '../public/assets/js');

function readView(name) {
  return readFileSync(path.join(VIEWS_DIR, name), 'utf8');
}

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

const ALL_JS_FILES = getAllJsFiles(JS_DIR);
const ALL_JS = ALL_JS_FILES.map(f => readFileSync(f, 'utf8')).join('\n');

const COMPANIES_VIEW   = readView('companies.view.js');
const COMPANY_FORM     = readView('company-form.view.js');
const COMPANY_DETAIL   = readView('company-detail.view.js');
const USERS_VIEW       = readView('users.view.js');
const ALL_NEW_VIEWS    = [COMPANIES_VIEW, COMPANY_FORM, COMPANY_DETAIL, USERS_VIEW].join('\n');

// ══════════════════════════════════════════════
// Password security in new views
// ══════════════════════════════════════════════

// Test 546
describe('CRUD views — password security', () => {
  test('No plaintext password in console.log in new views', () => {
    const hasLogWithPassword = /console\.log\s*\([^)]*(?:password|Password)/i.test(ALL_NEW_VIEWS);
    assert.equal(hasLogWithPassword, false, 'Plaintext passwords must not be logged');
  });

  // Test 547
  test('Password inputs use type=password in users form', () => {
    assert.ok(USERS_VIEW.includes("'password'") || USERS_VIEW.includes('"password"'),
      'Password input must use type=password');
  });

  // Test 548
  test('Reset password modal sends temporaryPassword not plaintext', () => {
    assert.ok(USERS_VIEW.includes('temporaryPassword'), 'Must use temporaryPassword field name');
  });

  // Test 549
  test('Reset password sends confirmation field', () => {
    assert.ok(USERS_VIEW.includes('temporaryPasswordConfirmation'), 'Must send passwordConfirmation');
  });

  // Test 550
  test('Create user form uses type=password for password fields', () => {
    const pwFieldCount = (USERS_VIEW.match(/type.*=.*'password'|type.*=.*"password"/g) || []).length;
    assert.ok(pwFieldCount >= 1, 'At least 1 password-type input must be in users view');
  });
});

// ══════════════════════════════════════════════
// Credential leakage prevention in new views
// ══════════════════════════════════════════════

// Test 551
describe('CRUD views — credential leakage', () => {
  test('New views do not contain DATABASE_URL', () => {
    assert.ok(!ALL_NEW_VIEWS.includes('DATABASE_URL'), 'DATABASE_URL must not appear in views');
  });

  // Test 552
  test('New views do not contain SESSION_SECRET', () => {
    assert.ok(!ALL_NEW_VIEWS.includes('SESSION_SECRET'), 'SESSION_SECRET must not appear in views');
  });

  // Test 553
  test('New views do not write tokens to localStorage', () => {
    const hasLocalStorage = /localStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/i.test(ALL_NEW_VIEWS);
    assert.equal(hasLocalStorage, false, 'Views must not store tokens in localStorage');
  });

  // Test 554
  test('New views do not write tokens to sessionStorage', () => {
    const hasSessionStorage = /sessionStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/i.test(ALL_NEW_VIEWS);
    assert.equal(hasSessionStorage, false, 'Views must not store tokens in sessionStorage');
  });

  // Test 555
  test('New views do not reference kpyDesktop (Electron)', () => {
    assert.ok(!ALL_NEW_VIEWS.includes('kpyDesktop'), 'Views must not reference Electron');
  });

  // Test 556
  test('New views do not require Electron', () => {
    const hasElectron = ALL_NEW_VIEWS.includes("require('electron')") || ALL_NEW_VIEWS.includes('require("electron")');
    assert.equal(hasElectron, false, 'Views must not import Electron');
  });
});

// ══════════════════════════════════════════════
// DOM security: no innerHTML with user data
// ══════════════════════════════════════════════

// Test 557
describe('CRUD views — DOM security', () => {
  test('companies.view.js: no user data interpolated into innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:company\.|\.companyName|\.companyCode|\.sector|\.notes|\.error)/i.test(COMPANIES_VIEW);
    assert.equal(dangerous, false, 'Company data must not be injected into innerHTML');
  });

  // Test 558
  test('company-form.view.js: no user data interpolated into innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:company\.|\.companyName|input\.|data\.)/i.test(COMPANY_FORM);
    assert.equal(dangerous, false, 'Form data must not be injected into innerHTML');
  });

  // Test 559
  test('company-detail.view.js: no user data interpolated into innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:company\.|\.companyName|\.notes|\.website)/i.test(COMPANY_DETAIL);
    assert.equal(dangerous, false, 'Company detail data must not be injected into innerHTML');
  });

  // Test 560
  test('users.view.js: no user data interpolated into innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:user\.|\.username|\.fullName|\.role)/i.test(USERS_VIEW);
    assert.equal(dangerous, false, 'User data must not be injected into innerHTML');
  });

  // Test 561
  test('All new views together: combined innerHTML scan passes', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:user\.|company\.|currentUser|fullName|username|\.error\b)/i.test(ALL_NEW_VIEWS);
    assert.equal(dangerous, false, 'No user/company data should be interpolated into innerHTML in any new view');
  });
});

// ══════════════════════════════════════════════
// Full frontend JS scan (including new files)
// ══════════════════════════════════════════════

// Test 562
describe('Full frontend JS security (with new WEB-06B files)', () => {
  test('All JS files: no DATABASE_URL anywhere', () => {
    assert.ok(!ALL_JS.includes('DATABASE_URL'), 'DATABASE_URL must not appear in any frontend JS');
  });

  // Test 563
  test('All JS files: no SESSION_SECRET anywhere', () => {
    assert.ok(!ALL_JS.includes('SESSION_SECRET'), 'SESSION_SECRET must not appear in any frontend JS');
  });

  // Test 564
  test('All JS files: no Electron imports', () => {
    const hasElectron = ALL_JS.includes("require('electron')") || ALL_JS.includes('require("electron")');
    assert.equal(hasElectron, false, 'No frontend JS should import Electron');
  });

  // Test 565
  test('All JS files: no kpyDesktop reference', () => {
    assert.ok(!ALL_JS.includes('kpyDesktop'), 'No frontend JS should reference kpyDesktop');
  });

  // Test 566
  test('All JS files: password not sent to console.log', () => {
    const hasLogWithPassword = /console\.log\s*\([^)]*(?:password|Password)/i.test(ALL_JS);
    assert.equal(hasLogWithPassword, false, 'Passwords must not be logged');
  });

  // Test 567
  test('index.html includes 4 new WEB-06B script tags', () => {
    const indexHtml = readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    assert.ok(indexHtml.includes('companies.view.js'), 'index.html must include companies.view.js');
    assert.ok(indexHtml.includes('company-form.view.js'), 'index.html must include company-form.view.js');
    assert.ok(indexHtml.includes('company-detail.view.js'), 'index.html must include company-detail.view.js');
    assert.ok(indexHtml.includes('users.view.js'), 'index.html must include users.view.js');
  });

  // Test 568
  test('index.html: no inline scripts', () => {
    const indexHtml = readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const hasInlineScript = /<script(?![^>]*\bsrc\b)[^>]*>[^<]+<\/script>/i.test(indexHtml);
    assert.equal(hasInlineScript, false, 'index.html must not contain inline scripts');
  });

  // Test 569
  test('All new views are proper IIFEs (start with (function)', () => {
    [
      { name: 'companies.view.js', code: COMPANIES_VIEW },
      { name: 'company-form.view.js', code: COMPANY_FORM },
      { name: 'company-detail.view.js', code: COMPANY_DETAIL },
      { name: 'users.view.js', code: USERS_VIEW },
    ].forEach(function (v) {
      assert.ok(v.code.startsWith('(function'), v.name + ' must be an IIFE');
    });
  });

  // Test 570
  test('All new views use strict mode', () => {
    [COMPANIES_VIEW, COMPANY_FORM, COMPANY_DETAIL, USERS_VIEW].forEach(function (code) {
      assert.ok(code.includes("'use strict'"), 'Must use strict mode');
    });
  });

  // Test 571
  test('New views all assign to window.KPYApp namespace', () => {
    assert.ok(COMPANIES_VIEW.includes('window.KPYApp'), 'companies.view must assign to window.KPYApp');
    assert.ok(COMPANY_FORM.includes('window.KPYApp'), 'company-form.view must assign to window.KPYApp');
    assert.ok(COMPANY_DETAIL.includes('window.KPYApp'), 'company-detail.view must assign to window.KPYApp');
    assert.ok(USERS_VIEW.includes('window.KPYApp'), 'users.view must assign to window.KPYApp');
  });
});
