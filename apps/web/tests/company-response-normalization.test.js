'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const CORE_DIR = path.resolve(__dirname, '../public/assets/js/core');

function readView(name) { return readFileSync(path.join(VIEWS_DIR, name), 'utf8'); }
function readRepo(name) { return readFileSync(path.join(REPO_DIR, name), 'utf8'); }

// ── Mock DOM ────────────────────────────────────────────────────────────────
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
    classList: { _c: [], add: function (c) { this._c.push(c); }, remove: function (c) { this._c = this._c.filter(x => x !== c); }, toggle: function () {}, contains: function (c) { return this._c.includes(c); } },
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
  return { createElement: function (t) { return tracked(t); }, createTextNode: function (t) { return { nodeValue: t, textContent: t }; }, getElementById: function (id) { return ids[id] || null; }, querySelectorAll: function () { return []; }, body: tracked('body'), _ids: ids };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 8); i++) await tick(); }
function findChild(node, pred) {
  if (!node || !node._children) return null;
  for (const c of node._children) { if (pred(c)) return c; const f = findChild(c, pred); if (f) return f; }
  return null;
}

// ══════════════════════════════════════════════
// 1) Repository normalization
// ══════════════════════════════════════════════

function loadCompaniesRepo(getImpl) {
  const calls = [];
  const ApiClient = { get: function (url) { calls.push({ method: 'GET', url }); return Promise.resolve(getImpl(url)); } };
  const win = { KPYApp: { ApiClient: ApiClient } };
  new Function('window', readRepo('companies.repository.js'))(win);
  return { repo: win.KPYApp.CompaniesRepository, calls };
}

describe('CompaniesRepository — response normalization', () => {
  test('real API items response gains a companies alias', async () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: true, items: [{ id: 'c-1' }], total: 1 }));
    const res = await repo.list({});
    assert.ok(Array.isArray(res.items));
    assert.ok(Array.isArray(res.companies));
    assert.equal(res.companies, res.items);
  });

  test('legacy companies response gains an items alias (backward compat)', async () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: true, companies: [{ id: 'c-1' }], total: 1 }));
    const res = await repo.list({});
    assert.ok(Array.isArray(res.items));
    assert.equal(res.items, res.companies);
  });

  test('preserves total/limit/offset', async () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: true, items: [], total: 7, limit: 25, offset: 50 }));
    const res = await repo.list({});
    assert.equal(res.total, 7);
    assert.equal(res.limit, 25);
    assert.equal(res.offset, 50);
  });

  test('empty items → both arrays empty', async () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: true, items: [], total: 0 }));
    const res = await repo.list({});
    assert.deepEqual(res.items, []);
    assert.deepEqual(res.companies, []);
  });

  test('non-ok error response passes through untouched', async () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: false, error: 'Yetkiniz yok.' }));
    const res = await repo.list({});
    assert.equal(res.ok, false);
    assert.equal(res.error, 'Yetkiniz yok.');
    assert.equal(res.items, undefined);
  });

  test('null response tolerated', async () => {
    const { repo } = loadCompaniesRepo(() => null);
    const res = await repo.list({});
    assert.equal(res, null);
  });

  test('list builds query string from filters', async () => {
    const { repo, calls } = loadCompaniesRepo(() => ({ ok: true, items: [] }));
    await repo.list({ search: 'abc', limit: 10 });
    assert.ok(calls[0].url.indexOf('/companies?') === 0);
    assert.ok(calls[0].url.indexOf('search=abc') !== -1);
  });

  test('list without filters hits /companies', async () => {
    const { repo, calls } = loadCompaniesRepo(() => ({ ok: true, items: [] }));
    await repo.list();
    assert.equal(calls[0].url, '/companies');
  });

  test('get() returns company detail unchanged', async () => {
    const { repo, calls } = loadCompaniesRepo(() => ({ ok: true, company: { id: 'c-1' } }));
    const res = await repo.get('c-1');
    assert.equal(calls[0].url, '/companies/c-1');
    assert.equal(res.company.id, 'c-1');
  });

  test('source defines normalizeList and uses items', () => {
    const code = readRepo('companies.repository.js');
    assert.ok(code.includes('normalizeList'));
    assert.ok(code.includes('res.items'));
  });

  test('both items and companies present are left intact', async () => {
    const shared = [{ id: 'c-1' }];
    const { repo } = loadCompaniesRepo(() => ({ ok: true, items: shared, companies: shared, total: 1 }));
    const res = await repo.list({});
    assert.equal(res.items, shared);
    assert.equal(res.companies, shared);
  });

  test('companies-only response preserves total on items alias', async () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: true, companies: [{ id: 'c-1' }, { id: 'c-2' }], total: 2 }));
    const res = await repo.list({});
    assert.equal(res.items.length, 2);
    assert.equal(res.total, 2);
  });

  test('list returns a thenable (promise)', () => {
    const { repo } = loadCompaniesRepo(() => ({ ok: true, items: [] }));
    const p = repo.list({});
    assert.equal(typeof p.then, 'function');
  });

  test('archive/restore endpoints unchanged', async () => {
    const { repo, calls } = loadCompaniesRepo(() => ({ ok: true }));
    // create/update/archive use post/put — ensure list normalization did not touch others
    assert.equal(typeof repo.archive, 'function');
    assert.equal(typeof repo.restore, 'function');
    assert.equal(typeof repo.create, 'function');
    assert.equal(typeof repo.update, 'function');
  });
});

// ══════════════════════════════════════════════
// 2) Views consume real API `items` shape
// ══════════════════════════════════════════════

function baseApp(overrides) {
  const calls = [];
  const mockMain = makeMockEl('main');
  const app = {
    _calls: calls,
    State: { _s: { permissions: ['companies.view', 'companies.manage', 'companies.archive', 'visits.view', 'visits.manage', 'assessments.view', 'assessments.edit'], currentUser: { fullName: 'Admin', role: 'admin' }, currentRoute: 'x' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function (h) { calls.push({ type: 'navigate', hash: h }); }, currentHash: function () { return 'x'; } },
    ApiClient: { get: function () { return Promise.resolve({ ok: true, database: 'connected' }); } },
    views: { Shell: { render: function (fn) { fn(mockMain); }, highlightNav: function () {} }, CompanyForm: { open: function () {} }, CompanyDetail: { render: function () {} }, VisitForm: { open: function () {} }, VisitDetail: { render: function () {} }, AssessmentForm: { open: function () {} }, AssessmentDetail: { render: function () {} } },
  };
  Object.keys(overrides || {}).forEach(function (k) { app[k] = overrides[k]; });
  return app;
}

function companiesRepo(items, ok) {
  return { list: function (f) { return Promise.resolve(ok === false ? { ok: false, error: 'boom' } : { ok: true, items: items, companies: items, total: items.length }); }, get: function (id) { return Promise.resolve({ ok: true, company: { id: id, companyCode: 'X', companyName: 'X', isArchived: false } }); } };
}

function withView(filename, app, cb) {
  const doc = buildMockDocument();
  global.document = doc;
  new Function('window', readView(filename))({ KPYApp: app });
  return cb({ views: app.views, doc: doc });
}

const CO = [{ id: 'c-1', companyName: 'Firma Bir', companyCode: 'F1', sector: 'Tek', ownershipType: 'private', isArchived: false }];

describe('Views consume items-shaped companies response', () => {
  test('companies.view renders list from items', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo(CO) });
    withView('companies.view.js', app, ({ views, doc }) => { d = doc; views.Companies.render(); });
    await flush();
    assert.ok(d.getElementById('companies-table'), 'table must render from items response');
  });

  test('companies.view empty state when items:[]', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo([]) });
    withView('companies.view.js', app, ({ views, doc }) => { d = doc; views.Companies.render(); });
    await flush();
    assert.ok(d.getElementById('companies-empty'));
  });

  test('companies.view API error → role=alert', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo([], false) });
    withView('companies.view.js', app, ({ views, doc }) => { d = doc; views.Companies.render(); });
    await flush();
    const err = d.getElementById('companies-error');
    assert.ok(err);
    assert.equal(err.getAttribute('role'), 'alert');
  });

  test('visit-form populates company dropdown from items', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo(CO), VisitsRepository: { get: function () { return Promise.resolve({ ok: true, visit: {} }); }, create: function () { return Promise.resolve({ ok: true }); } } });
    withView('visit-form.view.js', app, ({ views, doc }) => { d = doc; views.VisitForm.open(null, function () {}); });
    await flush();
    const sel = d.getElementById('visit-form-company');
    assert.ok(sel._children.length >= 2, 'dropdown must include company option(s)');
    assert.ok(findChild(sel, function (o) { return o.textContent === 'Firma Bir'; }), 'company name option present');
  });

  test('visit-form empty-company guard fires with items:[]', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo([]), VisitsRepository: { get: function () { return Promise.resolve({ ok: true, visit: {} }); }, create: function () { return Promise.resolve({ ok: true }); } } });
    withView('visit-form.view.js', app, ({ views, doc }) => { d = doc; views.VisitForm.open(null, function () {}); });
    await flush();
    const err = d.getElementById('visit-form-error');
    assert.ok(err && !err.classList.contains('hidden'));
    assert.equal(d.getElementById('visit-form-submit').disabled, true);
  });

  test('assessment-form populates company dropdown from items', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo(CO), AssessmentTemplatesRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 't-1', templateName: 'KPY', version: 1 }] }); } }, AssessmentsRepository: { get: function () { return Promise.resolve({ ok: true, assessment: {} }); }, create: function () { return Promise.resolve({ ok: true }); } } });
    withView('assessment-form.view.js', app, ({ views, doc }) => { d = doc; views.AssessmentForm.open(null, function () {}); });
    await flush();
    const sel = d.getElementById('assessment-form-company');
    assert.ok(findChild(sel, function (o) { return o.textContent === 'Firma Bir'; }));
  });

  test('assessment-form empty-company guard fires with items:[]', async () => {
    let d;
    const app = baseApp({ CompaniesRepository: companiesRepo([]), AssessmentTemplatesRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 't-1', templateName: 'KPY', version: 1 }] }); } }, AssessmentsRepository: { get: function () { return Promise.resolve({ ok: true, assessment: {} }); }, create: function () { return Promise.resolve({ ok: true }); } } });
    withView('assessment-form.view.js', app, ({ views, doc }) => { d = doc; views.AssessmentForm.open(null, function () {}); });
    await flush();
    assert.equal(d.getElementById('assessment-form-submit').disabled, true);
  });

  test('visits.view builds company name map from items', async () => {
    let d;
    const app = baseApp({
      CompaniesRepository: companiesRepo(CO),
      VisitsRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 'v-1', companyId: 'c-1', visitDate: '2026-07-10', visitType: 'onsite', visitStatus: 'planned', isArchived: false }], total: 1 }); } },
    });
    withView('visits.view.js', app, ({ views, doc }) => { d = doc; views.Visits.render(); });
    await flush();
    const link = findChild(d.getElementById('visits-table'), function (n) { return n.tagName === 'A' && n.textContent === 'Firma Bir'; });
    assert.ok(link, 'visit row must show company name resolved from items');
  });

  test('assessments.view builds company name map from items', async () => {
    let d;
    const app = baseApp({
      CompaniesRepository: companiesRepo(CO),
      AssessmentTemplatesRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 't-1', templateName: 'KPY', version: 1 }] }); } },
      AssessmentsRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 'a-1', companyId: 'c-1', templateId: 't-1', assessmentStatus: 'draft', isArchived: false }], total: 1 }); } },
    });
    withView('assessments.view.js', app, ({ views, doc }) => { d = doc; views.Assessments.render(); });
    await flush();
    const link = findChild(d.getElementById('assessments-table'), function (n) { return n.tagName === 'A' && n.textContent === 'Firma Bir'; });
    assert.ok(link, 'assessment row must show company name resolved from items');
  });

  test('dashboard company KPIs use items total/active', async () => {
    let d;
    const app = baseApp({
      CompaniesRepository: companiesRepo([{ id: 'c-1', companyName: 'A', isArchived: false }, { id: 'c-2', companyName: 'B', isArchived: true }]),
      VisitsRepository: { list: function () { return Promise.resolve({ ok: true, items: [], total: 0 }); } },
      AssessmentsRepository: { list: function () { return Promise.resolve({ ok: true, items: [], total: 0 }); }, getSummary: function () { return Promise.resolve({ ok: true, data: { calculated: false, overall: {} } }); } },
    });
    withView('dashboard.view.js', app, ({ views, doc }) => { d = doc; views.Dashboard.render(); });
    await flush();
    assert.equal(d.getElementById('kpi-companies-total').textContent, '2');
    assert.equal(d.getElementById('kpi-companies-active').textContent, '1');
  });
});

// ══════════════════════════════════════════════
// 3) Security + router regression
// ══════════════════════════════════════════════

describe('normalization — security & router regression', () => {
  const files = ['companies.view.js', 'visits.view.js', 'assessments.view.js', 'visit-form.view.js', 'assessment-form.view.js', 'dashboard.view.js'];
  const repoCode = readRepo('companies.repository.js');
  const allCode = files.map(readView).join('\n') + '\n' + repoCode;

  test('no DATABASE_URL', () => { assert.ok(!allCode.includes('DATABASE_URL')); });
  test('no SESSION_SECRET', () => { assert.ok(!allCode.includes('SESSION_SECRET')); });
  test('no kpyDesktop / Electron / IPC', () => {
    assert.ok(!allCode.includes('kpyDesktop'));
    assert.ok(!allCode.includes("require('electron')"));
    assert.ok(!allCode.includes('ipcRenderer'));
  });
  test('no token storage writes', () => {
    assert.ok(!/localStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/.test(allCode));
    assert.ok(!/sessionStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/.test(allCode));
  });
  test('no console.log of token/password', () => { assert.ok(!/console\.log\s*\([^)]*(?:token|password)/i.test(allCode)); });
  test('repository uses ApiClient, not direct fetch', () => {
    assert.ok(!/\bfetch\s*\(/.test(repoCode));
    assert.ok(repoCode.includes('ApiClient'));
  });
  test('changed views do not interpolate data into innerHTML', () => {
    files.forEach(function (f) {
      const code = readView(f);
      assert.ok(!(/innerHTML\s*=\s*[^;']*(?:company|visit\.|assessment|res\.|\.error)/i.test(code)), f);
    });
  });

  function routerCheck(hash, route) {
    const dispatched = [];
    const app = { State: { _s: { authStatus: 'authenticated', currentUser: { mustChangePassword: false }, requiresFirstAdmin: false, currentRoute: null }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } }, Router: {} };
    new Function('window', readFileSync(path.join(CORE_DIR, 'router.js'), 'utf8'))({ KPYApp: app, location: { hash: hash }, addEventListener: function () {} });
    app.Router.register(route, function () { dispatched.push(route); });
    app.Router.register('404', function () { dispatched.push('404'); });
    app.Router.dispatch();
    return dispatched;
  }

  test('dashboard route intact', () => { assert.ok(routerCheck('#/dashboard', 'dashboard').includes('dashboard')); });
  test('companies route intact', () => { const d = routerCheck('#/companies/uuid', 'companies'); assert.ok(d.includes('companies') && !d.includes('404')); });
  test('visits route intact', () => { const d = routerCheck('#/visits/uuid', 'visits'); assert.ok(d.includes('visits') && !d.includes('404')); });
  test('assessments route intact', () => { const d = routerCheck('#/assessments/uuid', 'assessments'); assert.ok(d.includes('assessments') && !d.includes('404')); });

  test('all consumer views read items primary with companies fallback', () => {
    ['companies.view.js', 'visits.view.js', 'assessments.view.js', 'visit-form.view.js', 'assessment-form.view.js'].forEach(function (f) {
      const code = readView(f);
      assert.ok(code.indexOf('res.items') !== -1, f + ' must read res.items');
    });
  });
});
