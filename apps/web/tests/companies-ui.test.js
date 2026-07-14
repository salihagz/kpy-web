'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const CORE_DIR  = path.resolve(__dirname, '../public/assets/js/core');

function readView(name) {
  return readFileSync(path.join(VIEWS_DIR, name), 'utf8');
}

function makeMockEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    _children: [],
    _listeners: {},
    style: {},
    id: '',
    className: '',
    textContent: '',
    value: '',
    type: '',
    disabled: false,
    checked: false,
    href: '',
    _innerHTML: '',
    setAttribute: function (k, v) { this['_a_' + k] = v; },
    getAttribute: function (k) { return this['_a_' + k] || null; },
    appendChild: function (child) { this._children.push(child); return child; },
    insertBefore: function (node, ref) {
      const idx = this._children.indexOf(ref);
      if (idx >= 0) this._children.splice(idx, 0, node);
      else this._children.push(node);
      return node;
    },
    addEventListener: function (t, fn) {
      if (!this._listeners[t]) this._listeners[t] = [];
      this._listeners[t].push(fn);
    },
    querySelector: function (sel) {
      if (sel === '.app-footer') return makeMockEl('div');
      return null;
    },
    querySelectorAll: function () { return []; },
    classList: {
      _c: [],
      add: function (c) { if (!this._c.includes(c)) this._c.push(c); },
      remove: function (c) { this._c = this._c.filter(x => x !== c); },
      toggle: function (c, f) {
        if (f === true) this.add(c);
        else if (f === false) this.remove(c);
        else { const i = this._c.indexOf(c); if (i >= 0) this._c.splice(i, 1); else this._c.push(c); }
      },
      contains: function (c) { return this._c.includes(c); },
    },
    remove: function () {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this._children = []; },
  };
  return el;
}

function buildMockDocument() {
  const ids = {};
  function makeTrackedEl(tag) {
    const el = makeMockEl(tag);
    const orig = el.appendChild.bind(el);
    el.appendChild = function (child) {
      if (child && child.id) ids[child.id] = child;
      return orig(child);
    };
    return el;
  }
  return {
    createElement: function (tag) { return makeTrackedEl(tag); },
    createTextNode: function (t) { return { nodeValue: t, textContent: t }; },
    getElementById: function (id) { return ids[id] || null; },
    querySelectorAll: function () { return []; },
    body: makeTrackedEl('body'),
    _ids: ids,
  };
}

function buildMockKPYApp(repoCalls, domCalls, permOverride) {
  const RC = repoCalls || [];
  const DC = domCalls || [];
  const perms = permOverride !== undefined ? permOverride : ['companies.view', 'companies.manage', 'companies.archive'];
  const mockMain = makeMockEl('main');

  const app = {
    State: {
      _s: { permissions: perms },
      get: function (k) { return this._s[k]; },
      set: function (k, v) { this._s[k] = v; },
    },
    Router: {
      navigate: function (h) { RC.push({ type: 'navigate', hash: h }); },
      currentHash: function () { return 'companies'; },
    },
    CompaniesRepository: {
      list: function (f) { RC.push({ type: 'list', filters: f }); return Promise.resolve({ ok: true, items: [], total: 0 }); },
      get: function (id) { RC.push({ type: 'get', id }); return Promise.resolve({ ok: true, company: { id, companyCode: 'TST', companyName: 'Test Co', isArchived: false, sector: 'Tech', ownershipType: 'private' } }); },
      create: function (d) { RC.push({ type: 'create', data: d }); return Promise.resolve({ ok: true }); },
      update: function (id, d) { RC.push({ type: 'update', id, data: d }); return Promise.resolve({ ok: true }); },
      archive: function (id) { RC.push({ type: 'archive', id }); return Promise.resolve({ ok: true }); },
      restore: function (id) { RC.push({ type: 'restore', id }); return Promise.resolve({ ok: true }); },
    },
    views: {
      Shell: {
        render: function (fn) { DC.push({ type: 'shell.render' }); fn(mockMain); },
        highlightNav: function () {},
      },
      CompanyForm: { open: function (id) { DC.push({ type: 'company-form.open', id }); } },
      CompanyDetail: { render: function (id) { DC.push({ type: 'company-detail.render', id }); } },
    },
  };
  return app;
}

function withView(filename, kpyApp, cb) {
  const mockDocument = buildMockDocument();
  const mockWindow = { KPYApp: kpyApp };
  const savedDoc = global.document;
  global.document = mockDocument;
  try {
    new Function('window', readView(filename))(mockWindow);
    return cb({ views: kpyApp.views, mockDocument });
  } finally {
    // Keep a valid mock document installed instead of restoring to undefined.
    // Views load data asynchronously (repo.list().then(renderResults)); those
    // microtasks resolve after this sync callback returns. renderResults guards
    // with `if (!area) return`, so a live-but-stale mock document lets the late
    // continuation no-op safely instead of throwing on `undefined.getElementById`.
    global.document = savedDoc || mockDocument;
  }
}

// ══════════════════════════════════════════════
// Companies View — Module structure
// ══════════════════════════════════════════════

// Test 487
describe('companies.view.js — module structure', () => {
  test('exports Companies.render as function', () => {
    const app = buildMockKPYApp([], []);
    withView('companies.view.js', app, ({ views }) => {
      assert.equal(typeof views.Companies.render, 'function');
    });
  });

  // Test 488
  test('companies.view.js is an IIFE with use strict', () => {
    const code = readView('companies.view.js');
    assert.ok(code.includes("'use strict'"), 'Must use strict mode');
    assert.ok(code.startsWith('(function'), 'Must be an IIFE');
  });

  // Test 489
  test('render() calls Shell.render', () => {
    const domCalls = [];
    const app = buildMockKPYApp([], domCalls);
    withView('companies.view.js', app, ({ views }) => {
      views.Companies.render();
      assert.ok(domCalls.some(c => c.type === 'shell.render'), 'Shell.render must be called');
    });
  });

  // Test 490
  test('render() calls CompaniesRepository.list', () => {
    const repoCalls = [];
    const app = buildMockKPYApp(repoCalls, []);
    withView('companies.view.js', app, ({ views }) => {
      views.Companies.render();
      assert.ok(repoCalls.some(c => c.type === 'list'), 'list() must be called on render');
    });
  });

  // Test 491
  test('list() is called with limit parameter', () => {
    const repoCalls = [];
    const app = buildMockKPYApp(repoCalls, []);
    withView('companies.view.js', app, ({ views }) => {
      views.Companies.render();
      const listCall = repoCalls.find(c => c.type === 'list');
      assert.ok(listCall, 'list call must exist');
      assert.ok(typeof listCall.filters.limit === 'number', 'limit must be a number');
    });
  });
});

// ══════════════════════════════════════════════
// Companies View — Source code analysis
// ══════════════════════════════════════════════

// Test 492
describe('companies.view.js — source code', () => {
  const code = readView('companies.view.js');

  test('uses CompaniesRepository.list for fetching', () => {
    assert.ok(code.includes('CompaniesRepository.list'), 'Must call CompaniesRepository.list');
  });

  // Test 493
  test('uses archive/restore methods', () => {
    assert.ok(code.includes('.archive(') || code.includes('CompaniesRepository.archive'), 'Must call archive');
    assert.ok(code.includes('.restore(') || code.includes('CompaniesRepository.restore'), 'Must call restore');
  });

  // Test 494
  test('checks companies.manage permission', () => {
    assert.ok(code.includes("'companies.manage'") || code.includes('"companies.manage"'), 'Must check companies.manage');
  });

  // Test 495
  test('checks companies.archive permission', () => {
    assert.ok(code.includes("'companies.archive'") || code.includes('"companies.archive"'), 'Must check companies.archive');
  });

  // Test 495a — archived rows are visually distinct
  test('applies row-inactive class to archived company rows', () => {
    assert.ok(code.includes('row-inactive'), 'Archived company rows must be visually distinct');
    assert.ok(/company\.isArchived\)\s*tr\.className/.test(code) || /isArchived.*row-inactive/.test(code),
      'row-inactive must be gated on company.isArchived');
  });

  // Test 496
  test('checks companies.view permission', () => {
    assert.ok(code.includes("'companies.view'") || code.includes('"companies.view"') || code.includes('hasPermission'), 'Must gate on companies.view');
  });

  // Test 497
  test('does not interpolate company data into innerHTML', () => {
    assert.ok(!(/innerHTML\s*=\s*[^;]*(?:company\.|companyName|companyCode|\.sector)/i.test(code)),
      'Must not interpolate company data into innerHTML');
  });

  // Test 498
  test('navigation uses Router.navigate for company detail link', () => {
    assert.ok(code.includes('Router.navigate'), 'Must use Router.navigate for navigation');
  });

  // Test 499
  test('implements debounce for search input', () => {
    assert.ok(code.includes('clearTimeout') && code.includes('setTimeout'), 'Search must be debounced');
  });

  // Test 500
  test('includes pagination support', () => {
    assert.ok(code.includes('pagination') || code.includes('Pagination'), 'Must support pagination');
  });
});

// ══════════════════════════════════════════════
// Company Form View — Module structure
// ══════════════════════════════════════════════

// Test 501
describe('company-form.view.js — module structure', () => {
  test('exports CompanyForm.open as function', () => {
    const app = buildMockKPYApp([], []);
    withView('company-form.view.js', app, ({ views }) => {
      assert.equal(typeof views.CompanyForm.open, 'function');
    });
  });

  // Test 502
  test('company-form.view.js is an IIFE with use strict', () => {
    const code = readView('company-form.view.js');
    assert.ok(code.startsWith('(function'), 'Must be an IIFE');
    assert.ok(code.includes("'use strict'"), 'Must use strict mode');
  });
});

// Test 503
describe('company-form.view.js — source code', () => {
  const code = readView('company-form.view.js');

  test('creates modal overlay for form', () => {
    assert.ok(code.includes('overlay'), 'Must create an overlay');
  });

  // Test 504
  test('calls CompaniesRepository.create for new company', () => {
    assert.ok(code.includes('CompaniesRepository.create') || code.includes('.create('), 'Must call create');
  });

  // Test 505
  test('calls CompaniesRepository.update for edit', () => {
    assert.ok(code.includes('CompaniesRepository.update') || code.includes('.update('), 'Must call update');
  });

  // Test 506
  test('calls CompaniesRepository.get to load company for edit', () => {
    assert.ok(code.includes('CompaniesRepository.get') || code.includes('.get('), 'Must call get() in edit mode');
  });

  // Test 507
  test('companyCode field is disabled in edit mode', () => {
    assert.ok(code.includes('disabled'), 'Code field must be disabled in edit');
  });

  // Test 508
  test('includes ownershipType select with valid options', () => {
    assert.ok(code.includes('private') && code.includes('public'), 'Must include ownership type options');
  });

  // Test 509
  test('shows error from API response', () => {
    assert.ok(code.includes('res.errors') || code.includes('res.error'), 'Must show API errors');
  });

  // Test 510
  test('calls onSave callback after successful submit', () => {
    assert.ok(code.includes('onSave'), 'Must call onSave callback');
  });
});

// ══════════════════════════════════════════════
// Company Detail View — Module structure & source
// ══════════════════════════════════════════════

// Test 511
describe('company-detail.view.js — module structure', () => {
  test('exports CompanyDetail.render as function', () => {
    const app = buildMockKPYApp([], []);
    withView('company-detail.view.js', app, ({ views }) => {
      assert.equal(typeof views.CompanyDetail.render, 'function');
    });
  });
});

// Test 512
describe('company-detail.view.js — source code', () => {
  const code = readView('company-detail.view.js');

  test('calls CompaniesRepository.get with company id', () => {
    assert.ok(code.includes('CompaniesRepository.get'), 'Must call CompaniesRepository.get');
  });

  // Test 513
  test('checks companies.manage permission for edit button', () => {
    assert.ok(code.includes("'companies.manage'") || code.includes('"companies.manage"'), 'Must guard edit with permission');
  });

  // Test 514
  test('checks companies.archive permission for archive button', () => {
    assert.ok(code.includes("'companies.archive'") || code.includes('"companies.archive"'), 'Must guard archive with permission');
  });

  // Test 515
  test('provides back navigation to companies list', () => {
    assert.ok(code.includes("navigate('companies')") || code.includes('navigate("companies")'), 'Must navigate back to companies list');
  });

  // Test 516
  test('calls archive/restore on action buttons', () => {
    assert.ok(code.includes('.archive(') && code.includes('.restore('), 'Must call archive and restore');
  });

  // Test 517
  test('does not interpolate company data into innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:company\.|companyName|\.notes|\.website)/i.test(code);
    assert.equal(dangerous, false, 'Company detail data must not be injected into innerHTML');
  });

  // Test 518
  test('loads company detail when render() is called with an id', () => {
    const repoCalls = [];
    const app = buildMockKPYApp(repoCalls, []);
    withView('company-detail.view.js', app, ({ views }) => {
      views.CompanyDetail.render('test-uuid');
      assert.ok(repoCalls.some(c => c.type === 'get' && c.id === 'test-uuid'), 'Must call get(id) with correct id');
    });
  });

  // Test 519
  test('calls Shell.render for layout', () => {
    const domCalls = [];
    const app = buildMockKPYApp([], domCalls);
    withView('company-detail.view.js', app, ({ views }) => {
      views.CompanyDetail.render('some-id');
      assert.ok(domCalls.some(c => c.type === 'shell.render'), 'Shell.render must be called');
    });
  });
});

// ══════════════════════════════════════════════
// Accessibility — companies + company-form
// ══════════════════════════════════════════════

describe('companies UI — accessibility', () => {
  const listCode = readView('companies.view.js');
  const detailCode = readView('company-detail.view.js');
  const formCode = readView('company-form.view.js');

  test('list error uses role="alert"', () => {
    assert.ok(/role'?\s*,?\s*'?alert'?/.test(listCode) || listCode.includes("'alert'"),
      'Error must be announced with role="alert"');
  });

  test('list results toggle aria-busy while loading', () => {
    assert.ok(listCode.includes('aria-busy'), 'Loading state must set aria-busy');
  });

  test('filter labels are associated with their inputs (htmlFor/for)', () => {
    assert.ok(listCode.includes('htmlFor') || listCode.includes("'for'"),
      'Filter labels must be associated with inputs');
  });

  test('detail error uses role="alert"', () => {
    assert.ok(detailCode.includes("'alert'"), 'Detail error must use role=alert');
  });

  test('form dialog exposes role=dialog and aria-modal', () => {
    assert.ok(formCode.includes("'dialog'"), 'Form overlay must be a dialog');
    assert.ok(formCode.includes('aria-modal'), 'Form overlay must set aria-modal');
  });

  test('form closes on Escape key', () => {
    assert.ok(formCode.includes('Escape'), 'Form must close on Escape');
  });

  test('form labels are associated with inputs (htmlFor/for)', () => {
    assert.ok(formCode.includes('htmlFor') || formCode.includes("'for'"),
      'Form labels must be associated with inputs');
  });

  test('form moves focus into the dialog', () => {
    assert.ok(formCode.includes('.focus('), 'Form must move focus for keyboard users');
  });
});

// ══════════════════════════════════════════════
// Router prefix matching (supports companies/:id)
// ══════════════════════════════════════════════

// Test 520
describe('Router — prefix matching for companies/:id', () => {
  test('companies/uuid routes to companies handler via prefix match', () => {
    const dispatchedRoutes = [];
    const app = {
      State: {
        _s: {
          authStatus: 'authenticated',
          currentUser: { mustChangePassword: false },
          requiresFirstAdmin: false,
          currentRoute: null,
        },
        get: function (k) { return this._s[k]; },
        set: function (k, v) { this._s[k] = v; },
      },
      Router: {},
    };

    const code = readFileSync(path.join(CORE_DIR, 'router.js'), 'utf8');
    const mockWindow = {
      KPYApp: app,
      location: { hash: '#/companies/some-uuid' },
      addEventListener: function () {},
    };
    new Function('window', code)(mockWindow);

    const R = app.Router;
    R.register('companies', function () { dispatchedRoutes.push('companies'); });
    R.register('404', function () { dispatchedRoutes.push('404'); });
    R.dispatch();

    assert.ok(dispatchedRoutes.includes('companies'), 'companies/uuid must route to companies handler via prefix matching');
    assert.ok(!dispatchedRoutes.includes('404'), '404 handler must not be called for valid prefix route');
  });
});
