'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const CORE_DIR = path.resolve(__dirname, '../public/assets/js/core');

function readView(name) { return readFileSync(path.join(VIEWS_DIR, name), 'utf8'); }

function makeMockEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    _children: [], _listeners: {}, style: {}, id: '', className: '', textContent: '',
    value: '', type: '', disabled: false, checked: false, href: '', rows: 0, _innerHTML: '',
    setAttribute: function (k, v) { this['_a_' + k] = v; },
    getAttribute: function (k) { return this['_a_' + k] || null; },
    appendChild: function (child) { this._children.push(child); return child; },
    insertBefore: function (node, ref) { const i = this._children.indexOf(ref); if (i >= 0) this._children.splice(i, 0, node); else this._children.push(node); return node; },
    addEventListener: function (t, fn) { if (!this._listeners[t]) this._listeners[t] = []; this._listeners[t].push(fn); },
    querySelector: function (sel) { if (sel === '.app-footer') return makeMockEl('div'); return null; },
    querySelectorAll: function () { return []; },
    classList: {
      _c: [],
      add: function (c) { if (!this._c.includes(c)) this._c.push(c); },
      remove: function (c) { this._c = this._c.filter(x => x !== c); },
      toggle: function (c, f) { if (f === true) this.add(c); else if (f === false) this.remove(c); else { const i = this._c.indexOf(c); if (i >= 0) this._c.splice(i, 1); else this._c.push(c); } },
      contains: function (c) { return this._c.includes(c); },
    },
    remove: function () {}, focus: function () {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this._children = []; },
  };
  return el;
}

function buildMockDocument() {
  const ids = {};
  function tracked(tag) {
    const el = makeMockEl(tag);
    const a = el.appendChild.bind(el);
    el.appendChild = function (c) { if (c && c.id) ids[c.id] = c; return a(c); };
    const ins = el.insertBefore.bind(el);
    el.insertBefore = function (n, r) { if (n && n.id) ids[n.id] = n; return ins(n, r); };
    return el;
  }
  return {
    createElement: function (t) { return tracked(t); },
    createTextNode: function (t) { return { nodeValue: t, textContent: t }; },
    getElementById: function (id) { return ids[id] || null; },
    querySelectorAll: function () { return []; },
    body: tracked('body'), _ids: ids,
  };
}

function fire(el, type) {
  if (!el || !el._listeners[type]) return;
  el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: '' }); });
}

const VIEWER = ['assessments.view', 'companies.view'];
const EXPERT = ['assessments.view', 'assessments.edit', 'companies.view', 'companies.manage'];

function buildApp(opts) {
  opts = opts || {};
  const perms = opts.perms || EXPERT;
  const repoCalls = opts.repoCalls || [];
  const domCalls = opts.domCalls || [];
  const items = opts.items !== undefined ? opts.items : [
    { id: 'a-1', companyId: 'c-1', templateId: 't-1', assessmentStatus: 'draft', startedAt: null, isArchived: false },
    { id: 'a-2', companyId: 'c-2', templateId: 't-1', assessmentStatus: 'approved', startedAt: '2026-07-01T00:00:00Z', isArchived: true },
  ];
  const mockMain = makeMockEl('main');

  return {
    State: {
      _s: { permissions: perms, currentRoute: 'assessments' },
      get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; },
    },
    Router: {
      navigate: function (h) { repoCalls.push({ type: 'navigate', hash: h }); },
      currentHash: function () { return 'assessments'; },
    },
    CompaniesRepository: {
      list: function (f) { repoCalls.push({ type: 'companies.list', filters: f }); return Promise.resolve({ ok: true, items: [{ id: 'c-1', companyName: 'Firma Bir' }], total: 1 }); },
    },
    AssessmentTemplatesRepository: {
      list: function (f) { repoCalls.push({ type: 'templates.list', filters: f }); return Promise.resolve({ ok: true, items: opts.templates !== undefined ? opts.templates : [{ id: 't-1', templateName: 'KPY', version: 1 }] }); },
      listDimensions: function (tid, f) { repoCalls.push({ type: 'dimensions.list', tid }); return Promise.resolve({ ok: true, items: [] }); },
      listCriteria: function (did, f) { repoCalls.push({ type: 'criteria.list', did }); return Promise.resolve({ ok: true, items: [] }); },
    },
    AssessmentsRepository: {
      list: function (f) { repoCalls.push({ type: 'assessments.list', filters: f }); return Promise.resolve({ ok: opts.listOk !== false, items, total: items.length, error: opts.listOk === false ? 'boom' : undefined }); },
      get: function (id) { repoCalls.push({ type: 'assessments.get', id }); return Promise.resolve({ ok: true, assessment: items[0] }); },
      create: function (d) { repoCalls.push({ type: 'assessments.create', data: d }); return Promise.resolve({ ok: true }); },
      update: function (id, d) { repoCalls.push({ type: 'assessments.update', id, data: d }); return Promise.resolve({ ok: true }); },
      archive: function (id) { repoCalls.push({ type: 'assessments.archive', id }); return Promise.resolve({ ok: true }); },
      restore: function (id) { repoCalls.push({ type: 'assessments.restore', id }); return Promise.resolve({ ok: true }); },
      listScores: function (id) { repoCalls.push({ type: 'scores.list', id }); return Promise.resolve({ ok: true, items: [] }); },
      getSummary: function (id) { repoCalls.push({ type: 'summary.get', id }); return Promise.resolve({ ok: true, success: true, data: { calculated: false, overall: {}, dimensions: [] } }); },
    },
    views: {
      Shell: { render: function (fn) { domCalls.push({ type: 'shell.render' }); fn(mockMain); }, highlightNav: function () {} },
      AssessmentForm: { open: function (id, cb) { domCalls.push({ type: 'assessment-form.open', id, cb }); } },
      AssessmentDetail: { render: function (id) { domCalls.push({ type: 'assessment-detail.render', id }); } },
    },
  };
}

function withView(filename, kpyApp, cb) {
  const mockDocument = buildMockDocument();
  global.document = mockDocument;
  new Function('window', readView(filename))({ KPYApp: kpyApp });
  return cb({ views: kpyApp.views, mockDocument });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// ══════════════════════════════════════════════
// assessments.view.js
// ══════════════════════════════════════════════

describe('assessments.view.js', () => {
  test('exports Assessments.render', () => {
    withView('assessments.view.js', buildApp({}), ({ views }) => {
      assert.equal(typeof views.Assessments.render, 'function');
    });
  });

  test('is IIFE strict', () => {
    const code = readView('assessments.view.js');
    assert.ok(code.startsWith('(function'));
    assert.ok(code.includes("'use strict'"));
  });

  test('render calls Shell.render and list', () => {
    const repoCalls = []; const domCalls = [];
    withView('assessments.view.js', buildApp({ repoCalls, domCalls }), ({ views }) => {
      views.Assessments.render();
      assert.ok(domCalls.some(c => c.type === 'shell.render'));
      assert.ok(repoCalls.some(c => c.type === 'assessments.list'));
    });
  });

  test('viewer sees list', () => {
    const repoCalls = [];
    withView('assessments.view.js', buildApp({ repoCalls, perms: VIEWER }), ({ views }) => {
      views.Assessments.render();
      assert.ok(repoCalls.some(c => c.type === 'assessments.list'));
    });
  });

  test('viewer does NOT see create button', () => {
    withView('assessments.view.js', buildApp({ perms: VIEWER }), ({ views, mockDocument }) => {
      views.Assessments.render();
      assert.equal(mockDocument.getElementById('btn-add-assessment'), null);
    });
  });

  test('field_expert sees create button', () => {
    withView('assessments.view.js', buildApp({ perms: EXPERT }), ({ views, mockDocument }) => {
      views.Assessments.render();
      assert.ok(mockDocument.getElementById('btn-add-assessment'));
    });
  });

  test('clicking create opens AssessmentForm', () => {
    const domCalls = [];
    withView('assessments.view.js', buildApp({ domCalls }), ({ views, mockDocument }) => {
      views.Assessments.render();
      fire(mockDocument.getElementById('btn-add-assessment'), 'click');
      assert.ok(domCalls.some(c => c.type === 'assessment-form.open'));
    });
  });

  test('loads company + template lookups', () => {
    const repoCalls = [];
    withView('assessments.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.Assessments.render();
      assert.ok(repoCalls.some(c => c.type === 'companies.list'));
      assert.ok(repoCalls.some(c => c.type === 'templates.list'));
    });
  });

  test('status filter reaches repository', () => {
    const repoCalls = [];
    withView('assessments.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => {
      views.Assessments.render();
      const sel = mockDocument.getElementById('assessments-status');
      sel.value = 'approved';
      fire(sel, 'change');
      assert.ok(repoCalls.some(c => c.type === 'assessments.list' && c.filters.assessmentStatus === 'approved'));
    });
  });

  test('includeArchived only for editors', () => {
    withView('assessments.view.js', buildApp({ perms: VIEWER }), ({ views, mockDocument }) => {
      views.Assessments.render();
      assert.equal(mockDocument.getElementById('assessments-include-archived'), null);
    });
    withView('assessments.view.js', buildApp({ perms: EXPERT }), ({ views, mockDocument }) => {
      views.Assessments.render();
      assert.ok(mockDocument.getElementById('assessments-include-archived'));
    });
  });

  test('renders table after load', async () => {
    let doc;
    withView('assessments.view.js', buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Assessments.render(); });
    await tick();
    assert.ok(doc.getElementById('assessments-table'));
  });

  test('status badge rendered in table', async () => {
    let doc;
    withView('assessments.view.js', buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Assessments.render(); });
    await tick();
    const code = readView('assessments.view.js');
    assert.ok(code.includes('badge'));
    assert.ok(doc.getElementById('assessments-table'));
  });

  test('empty state when no assessments', async () => {
    let doc;
    withView('assessments.view.js', buildApp({ items: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.Assessments.render(); });
    await tick();
    assert.ok(doc.getElementById('assessments-empty'));
  });

  test('API error shown as safe alert', async () => {
    let doc;
    withView('assessments.view.js', buildApp({ listOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Assessments.render(); });
    await tick();
    const err = doc.getElementById('assessments-error');
    assert.ok(err);
    assert.equal(err.getAttribute('role'), 'alert');
  });

  test('archived rows get row-inactive class (source)', () => {
    const code = readView('assessments.view.js');
    assert.ok(code.includes('row-inactive'));
    assert.ok(/isArchived\)\s*tr\.className/.test(code));
  });

  test('checks assessments.edit permission (source)', () => {
    const code = readView('assessments.view.js');
    assert.ok(code.includes("'assessments.edit'"));
  });

  test('no innerHTML data interpolation', () => {
    const code = readView('assessments.view.js');
    assert.ok(!(/innerHTML\s*=\s*[^;']*(?:a\.|companyId|templateId)/i.test(code)));
  });
});

// ══════════════════════════════════════════════
// assessment-form.view.js
// ══════════════════════════════════════════════

describe('assessment-form.view.js', () => {
  test('exports AssessmentForm.open', () => {
    withView('assessment-form.view.js', buildApp({}), ({ views }) => {
      assert.equal(typeof views.AssessmentForm.open, 'function');
    });
  });

  test('open(null) builds dialog overlay', () => {
    withView('assessment-form.view.js', buildApp({}), ({ views, mockDocument }) => {
      views.AssessmentForm.open(null, function () {});
      const ov = mockDocument.getElementById('assessment-form-overlay');
      assert.ok(ov);
      assert.equal(ov.getAttribute('role'), 'dialog');
    });
  });

  test('open loads templates for the select', () => {
    const repoCalls = [];
    withView('assessment-form.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.AssessmentForm.open(null, function () {});
      assert.ok(repoCalls.some(c => c.type === 'templates.list'));
    });
  });

  test('open loads companies for the select', () => {
    const repoCalls = [];
    withView('assessment-form.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.AssessmentForm.open(null, function () {});
      assert.ok(repoCalls.some(c => c.type === 'companies.list'));
    });
  });

  test('shows message when no templates available', async () => {
    let doc;
    withView('assessment-form.view.js', buildApp({ templates: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentForm.open(null, function () {}); });
    await tick();
    const err = doc.getElementById('assessment-form-error');
    assert.ok(err);
    assert.ok(!err.classList.contains('hidden'));
  });

  test('submit create calls create()', () => {
    const repoCalls = [];
    withView('assessment-form.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => {
      views.AssessmentForm.open(null, function () {});
      fire(mockDocument.getElementById('assessment-form-fields'), 'submit');
      assert.ok(repoCalls.some(c => c.type === 'assessments.create'));
    });
  });

  test('open(id) loads assessment via get()', () => {
    const repoCalls = [];
    withView('assessment-form.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.AssessmentForm.open('a-1', function () {});
      assert.ok(repoCalls.some(c => c.type === 'assessments.get' && c.id === 'a-1'));
    });
  });

  test('closes on Escape and moves focus (source)', () => {
    const code = readView('assessment-form.view.js');
    assert.ok(code.includes('Escape'));
    assert.ok(code.includes('.focus('));
  });
});

// ══════════════════════════════════════════════
// assessment-detail.view.js (general section)
// ══════════════════════════════════════════════

describe('assessment-detail.view.js — general', () => {
  test('exports AssessmentDetail.render', () => {
    withView('assessment-detail.view.js', buildApp({}), ({ views }) => {
      assert.equal(typeof views.AssessmentDetail.render, 'function');
    });
  });

  test('render(id) loads assessment via get()', () => {
    const repoCalls = [];
    withView('assessment-detail.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.AssessmentDetail.render('a-1');
      assert.ok(repoCalls.some(c => c.type === 'assessments.get' && c.id === 'a-1'));
    });
  });

  test('render calls Shell.render', () => {
    const domCalls = [];
    withView('assessment-detail.view.js', buildApp({ domCalls }), ({ views }) => {
      views.AssessmentDetail.render('a-1');
      assert.ok(domCalls.some(c => c.type === 'shell.render'));
    });
  });

  test('back button navigates to assessments (source)', () => {
    const code = readView('assessment-detail.view.js');
    assert.ok(code.includes("navigate('assessments')"));
  });

  test('no innerHTML data interpolation', () => {
    const code = readView('assessment-detail.view.js');
    assert.ok(!(/innerHTML\s*=\s*[^;']*(?:a\.|assessment\.|companyId|\.notes)/i.test(code)));
  });
});

// ══════════════════════════════════════════════
// Router — prefix matching for assessments/:id
// ══════════════════════════════════════════════

describe('Router — assessments/:id prefix match', () => {
  test('assessments/uuid routes to assessments handler', () => {
    const dispatched = [];
    const app = {
      State: { _s: { authStatus: 'authenticated', currentUser: { mustChangePassword: false }, requiresFirstAdmin: false, currentRoute: null }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
      Router: {},
    };
    const code = readFileSync(path.join(CORE_DIR, 'router.js'), 'utf8');
    new Function('window', code)({ KPYApp: app, location: { hash: '#/assessments/some-uuid' }, addEventListener: function () {} });
    const R = app.Router;
    R.register('assessments', function () { dispatched.push('assessments'); });
    R.register('404', function () { dispatched.push('404'); });
    R.dispatch();
    assert.ok(dispatched.includes('assessments'));
    assert.ok(!dispatched.includes('404'));
  });
});
