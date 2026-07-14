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
    rows: 0,
    _innerHTML: '',
    setAttribute: function (k, v) { this['_a_' + k] = v; },
    getAttribute: function (k) { return this['_a_' + k] || null; },
    appendChild: function (child) { this._children.push(child); return child; },
    insertBefore: function (node, ref) {
      const idx = this._children.indexOf(ref);
      if (idx >= 0) this._children.splice(idx, 0, node); else this._children.push(node);
      return node;
    },
    addEventListener: function (t, fn) {
      if (!this._listeners[t]) this._listeners[t] = [];
      this._listeners[t].push(fn);
    },
    querySelector: function (sel) { if (sel === '.app-footer') return makeMockEl('div'); return null; },
    querySelectorAll: function () { return []; },
    classList: {
      _c: [],
      add: function (c) { if (!this._c.includes(c)) this._c.push(c); },
      remove: function (c) { this._c = this._c.filter(x => x !== c); },
      toggle: function (c, f) {
        if (f === true) this.add(c); else if (f === false) this.remove(c);
        else { const i = this._c.indexOf(c); if (i >= 0) this._c.splice(i, 1); else this._c.push(c); }
      },
      contains: function (c) { return this._c.includes(c); },
    },
    remove: function () {},
    focus: function () {},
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
    el.appendChild = function (child) { if (child && child.id) ids[child.id] = child; return orig(child); };
    const origInsert = el.insertBefore.bind(el);
    el.insertBefore = function (node, ref) { if (node && node.id) ids[node.id] = node; return origInsert(node, ref); };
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

function fire(el, type) {
  if (!el || !el._listeners[type]) return;
  el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: '' }); });
}

const VIEWER = ['visits.view', 'assessments.view', 'companies.view'];
const EXPERT = ['visits.view', 'visits.manage', 'assessments.view', 'assessments.edit', 'companies.view', 'companies.manage'];

function buildApp(opts) {
  opts = opts || {};
  const perms = opts.perms || EXPERT;
  const repoCalls = opts.repoCalls || [];
  const domCalls = opts.domCalls || [];
  const visitItems = opts.visitItems !== undefined ? opts.visitItems : [
    { id: 'v-1', companyId: 'c-1', visitDate: '2026-07-10', visitType: 'onsite', visitStatus: 'planned', isArchived: false },
    { id: 'v-2', companyId: 'c-2', visitDate: '2026-07-09', visitType: 'remote', visitStatus: 'completed', isArchived: true },
  ];
  const mockMain = makeMockEl('main');

  return {
    State: {
      _s: { permissions: perms, currentRoute: 'visits' },
      get: function (k) { return this._s[k]; },
      set: function (k, v) { this._s[k] = v; },
    },
    Router: {
      navigate: function (h) { repoCalls.push({ type: 'navigate', hash: h }); },
      currentHash: function () { return 'visits'; },
    },
    CompaniesRepository: {
      list: function (f) { repoCalls.push({ type: 'companies.list', filters: f }); return Promise.resolve({ ok: true, items: [{ id: 'c-1', companyName: 'Firma Bir' }], total: 1 }); },
    },
    VisitsRepository: {
      list: function (f) { repoCalls.push({ type: 'visits.list', filters: f }); return Promise.resolve({ ok: opts.listOk !== false, items: visitItems, total: visitItems.length, error: opts.listOk === false ? 'boom' : undefined }); },
      get: function (id) { repoCalls.push({ type: 'visits.get', id }); return Promise.resolve({ ok: true, visit: visitItems[0] }); },
      create: function (d) { repoCalls.push({ type: 'visits.create', data: d }); return Promise.resolve({ ok: true }); },
      update: function (id, d) { repoCalls.push({ type: 'visits.update', id, data: d }); return Promise.resolve({ ok: true }); },
      archive: function (id) { repoCalls.push({ type: 'visits.archive', id }); return Promise.resolve({ ok: true }); },
      restore: function (id) { repoCalls.push({ type: 'visits.restore', id }); return Promise.resolve({ ok: true }); },
    },
    AssessmentsRepository: {
      list: function (f) { repoCalls.push({ type: 'assessments.list', filters: f }); return Promise.resolve({ ok: true, items: [] }); },
    },
    views: {
      Shell: { render: function (fn) { domCalls.push({ type: 'shell.render' }); fn(mockMain); }, highlightNav: function () {} },
      VisitForm: { open: function (id, cb) { domCalls.push({ type: 'visit-form.open', id, cb }); } },
      VisitDetail: { render: function (id) { domCalls.push({ type: 'visit-detail.render', id }); } },
    },
  };
}

function withView(filename, kpyApp, cb) {
  const mockDocument = buildMockDocument();
  const mockWindow = { KPYApp: kpyApp };
  global.document = mockDocument;
  new Function('window', readView(filename))(mockWindow);
  return cb({ views: kpyApp.views, mockDocument });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// ══════════════════════════════════════════════
// visits.view.js
// ══════════════════════════════════════════════

describe('visits.view.js — module & structure', () => {
  test('exports Visits.render as function', () => {
    withView('visits.view.js', buildApp({}), ({ views }) => {
      assert.equal(typeof views.Visits.render, 'function');
    });
  });

  test('is an IIFE with use strict', () => {
    const code = readView('visits.view.js');
    assert.ok(code.startsWith('(function'));
    assert.ok(code.includes("'use strict'"));
  });

  test('render() calls Shell.render', () => {
    const domCalls = [];
    withView('visits.view.js', buildApp({ domCalls }), ({ views }) => {
      views.Visits.render();
      assert.ok(domCalls.some(c => c.type === 'shell.render'));
    });
  });

  test('render() calls VisitsRepository.list', () => {
    const repoCalls = [];
    withView('visits.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.Visits.render();
      assert.ok(repoCalls.some(c => c.type === 'visits.list'));
    });
  });

  test('list() called with limit', () => {
    const repoCalls = [];
    withView('visits.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.Visits.render();
      const c = repoCalls.find(x => x.type === 'visits.list');
      assert.ok(typeof c.filters.limit === 'number');
    });
  });
});

describe('visits.view.js — permissions', () => {
  test('viewer sees the list (list is called)', () => {
    const repoCalls = [];
    withView('visits.view.js', buildApp({ repoCalls, perms: VIEWER }), ({ views }) => {
      views.Visits.render();
      assert.ok(repoCalls.some(c => c.type === 'visits.list'));
    });
  });

  test('viewer does NOT see "Yeni Ziyaret" button', () => {
    withView('visits.view.js', buildApp({ perms: VIEWER }), ({ views, mockDocument }) => {
      views.Visits.render();
      assert.equal(mockDocument.getElementById('btn-add-visit'), null);
    });
  });

  test('field_expert (visits.manage) sees "Yeni Ziyaret" button', () => {
    withView('visits.view.js', buildApp({ perms: EXPERT }), ({ views, mockDocument }) => {
      views.Visits.render();
      assert.ok(mockDocument.getElementById('btn-add-visit'));
    });
  });

  test('viewer does NOT see includeArchived checkbox', () => {
    withView('visits.view.js', buildApp({ perms: VIEWER }), ({ views, mockDocument }) => {
      views.Visits.render();
      assert.equal(mockDocument.getElementById('visits-include-archived'), null);
    });
  });

  test('manager sees includeArchived checkbox', () => {
    withView('visits.view.js', buildApp({ perms: EXPERT }), ({ views, mockDocument }) => {
      views.Visits.render();
      assert.ok(mockDocument.getElementById('visits-include-archived'));
    });
  });

  test('clicking add button opens VisitForm', () => {
    const domCalls = [];
    withView('visits.view.js', buildApp({ domCalls }), ({ views, mockDocument }) => {
      views.Visits.render();
      fire(mockDocument.getElementById('btn-add-visit'), 'click');
      assert.ok(domCalls.some(c => c.type === 'visit-form.open'));
    });
  });
});

describe('visits.view.js — filters & states', () => {
  test('status filter reaches the repository', () => {
    const repoCalls = [];
    withView('visits.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => {
      views.Visits.render();
      const sel = mockDocument.getElementById('visits-status');
      sel.value = 'planned';
      fire(sel, 'change');
      assert.ok(repoCalls.some(c => c.type === 'visits.list' && c.filters.visitStatus === 'planned'));
    });
  });

  test('type filter reaches the repository', () => {
    const repoCalls = [];
    withView('visits.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => {
      views.Visits.render();
      const sel = mockDocument.getElementById('visits-type');
      sel.value = 'remote';
      fire(sel, 'change');
      assert.ok(repoCalls.some(c => c.type === 'visits.list' && c.filters.visitType === 'remote'));
    });
  });

  test('includeArchived checkbox reaches the repository', () => {
    const repoCalls = [];
    withView('visits.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => {
      views.Visits.render();
      const chk = mockDocument.getElementById('visits-include-archived');
      chk.checked = true;
      fire(chk, 'change');
      assert.ok(repoCalls.some(c => c.type === 'visits.list' && c.filters.includeArchived === 'true'));
    });
  });

  test('renders table after load', async () => {
    let doc;
    withView('visits.view.js', buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Visits.render(); });
    await tick();
    assert.ok(doc.getElementById('visits-table'), 'table must render');
  });

  test('empty state shows when no visits', async () => {
    let doc;
    withView('visits.view.js', buildApp({ visitItems: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.Visits.render(); });
    await tick();
    assert.ok(doc.getElementById('visits-empty'));
  });

  test('loading spinner shows while fetching', () => {
    withView('visits.view.js', buildApp({}), ({ views, mockDocument }) => {
      views.Visits.render();
      assert.ok(mockDocument.getElementById('visits-spinner'));
    });
  });

  test('API error shows a safe alert', async () => {
    let doc;
    withView('visits.view.js', buildApp({ listOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Visits.render(); });
    await tick();
    const err = doc.getElementById('visits-error');
    assert.ok(err);
    assert.equal(err.getAttribute('role'), 'alert');
  });

  test('archived rows get row-inactive class', () => {
    const code = readView('visits.view.js');
    assert.ok(code.includes('row-inactive'));
    assert.ok(/isArchived\)\s*tr\.className/.test(code));
  });
});

describe('visits.view.js — source & a11y', () => {
  const code = readView('visits.view.js');
  test('does not interpolate data into innerHTML', () => {
    assert.ok(!(/innerHTML\s*=\s*[^;']*(?:visit\.|companyId|visitDate)/i.test(code)));
  });
  test('uses Router.navigate for detail', () => {
    assert.ok(code.includes("navigate('visits/'"));
  });
  test('error uses role=alert', () => {
    assert.ok(code.includes("'alert'"));
  });
  test('results toggle aria-busy', () => {
    assert.ok(code.includes('aria-busy'));
  });
  test('filter labels associated (htmlFor/for)', () => {
    assert.ok(code.includes('htmlFor') || code.includes("'for'"));
  });
  test('checks visits.manage permission', () => {
    assert.ok(code.includes("'visits.manage'"));
  });
});

// ══════════════════════════════════════════════
// visit-form.view.js
// ══════════════════════════════════════════════

describe('visit-form.view.js', () => {
  test('exports VisitForm.open', () => {
    withView('visit-form.view.js', buildApp({}), ({ views }) => {
      assert.equal(typeof views.VisitForm.open, 'function');
    });
  });

  test('is IIFE strict', () => {
    const code = readView('visit-form.view.js');
    assert.ok(code.startsWith('(function'));
    assert.ok(code.includes("'use strict'"));
  });

  test('open(null) builds a dialog overlay', () => {
    withView('visit-form.view.js', buildApp({}), ({ views, mockDocument }) => {
      views.VisitForm.open(null, function () {});
      const ov = mockDocument.getElementById('visit-form-overlay');
      assert.ok(ov);
      assert.equal(ov.getAttribute('role'), 'dialog');
      assert.equal(ov.getAttribute('aria-modal'), 'true');
    });
  });

  test('open(id) loads visit via get()', () => {
    const repoCalls = [];
    withView('visit-form.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.VisitForm.open('v-1', function () {});
      assert.ok(repoCalls.some(c => c.type === 'visits.get' && c.id === 'v-1'));
    });
  });

  test('open loads companies for the select', () => {
    const repoCalls = [];
    withView('visit-form.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.VisitForm.open(null, function () {});
      assert.ok(repoCalls.some(c => c.type === 'companies.list'));
    });
  });

  test('submit create calls VisitsRepository.create', () => {
    const repoCalls = [];
    withView('visit-form.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => {
      views.VisitForm.open(null, function () {});
      fire(mockDocument.getElementById('visit-form-fields'), 'submit');
      assert.ok(repoCalls.some(c => c.type === 'visits.create'));
    });
  });

  test('closes on Escape (source)', () => {
    const code = readView('visit-form.view.js');
    assert.ok(code.includes('Escape'));
  });

  test('moves focus into dialog (source)', () => {
    const code = readView('visit-form.view.js');
    assert.ok(code.includes('.focus('));
  });

  test('sends visitDate in YYYY-MM-DD (date input, source)', () => {
    const code = readView('visit-form.view.js');
    assert.ok(code.includes("'date'"));
  });
});

// ══════════════════════════════════════════════
// visit-detail.view.js
// ══════════════════════════════════════════════

describe('visit-detail.view.js', () => {
  test('exports VisitDetail.render', () => {
    withView('visit-detail.view.js', buildApp({}), ({ views }) => {
      assert.equal(typeof views.VisitDetail.render, 'function');
    });
  });

  test('render(id) loads the visit via get()', () => {
    const repoCalls = [];
    withView('visit-detail.view.js', buildApp({ repoCalls }), ({ views }) => {
      views.VisitDetail.render('v-1');
      assert.ok(repoCalls.some(c => c.type === 'visits.get' && c.id === 'v-1'));
    });
  });

  test('render calls Shell.render', () => {
    const domCalls = [];
    withView('visit-detail.view.js', buildApp({ domCalls }), ({ views }) => {
      views.VisitDetail.render('v-1');
      assert.ok(domCalls.some(c => c.type === 'shell.render'));
    });
  });

  test('loads related assessments filtered by visitId', async () => {
    const repoCalls = [];
    let doc;
    withView('visit-detail.view.js', buildApp({ repoCalls }), ({ views, mockDocument }) => { doc = mockDocument; views.VisitDetail.render('v-1'); });
    await tick(); await tick();
    assert.ok(repoCalls.some(c => c.type === 'assessments.list' && c.filters.visitId === 'v-1'));
  });

  test('shows back button to visits list (source)', () => {
    const code = readView('visit-detail.view.js');
    assert.ok(code.includes("navigate('visits')"));
  });

  test('error uses role=alert (source)', () => {
    const code = readView('visit-detail.view.js');
    assert.ok(code.includes("'alert'"));
  });

  test('does not interpolate data into innerHTML', () => {
    const code = readView('visit-detail.view.js');
    assert.ok(!(/innerHTML\s*=\s*[^;']*(?:visit\.|companyId|\.notes)/i.test(code)));
  });
});

// ══════════════════════════════════════════════
// Router — prefix matching for visits/:id
// ══════════════════════════════════════════════

describe('Router — visits/:id prefix match', () => {
  test('visits/uuid routes to visits handler', () => {
    const dispatched = [];
    const app = {
      State: {
        _s: { authStatus: 'authenticated', currentUser: { mustChangePassword: false }, requiresFirstAdmin: false, currentRoute: null },
        get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; },
      },
      Router: {},
    };
    const code = readFileSync(path.join(CORE_DIR, 'router.js'), 'utf8');
    new Function('window', code)({ KPYApp: app, location: { hash: '#/visits/some-uuid' }, addEventListener: function () {} });
    const R = app.Router;
    R.register('visits', function () { dispatched.push('visits'); });
    R.register('404', function () { dispatched.push('404'); });
    R.dispatch();
    assert.ok(dispatched.includes('visits'));
    assert.ok(!dispatched.includes('404'));
  });
});
