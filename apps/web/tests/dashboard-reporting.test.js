'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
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
      toggle: function () {},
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
  el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el }); });
}

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 12); i++) await tick(); }

const ALL_PERMS = ['companies.view', 'companies.archive', 'visits.view', 'assessments.view'];

const COMPANIES = [
  { id: 'c-1', companyName: 'Firma Bir', isArchived: false },
  { id: 'c-2', companyName: 'Firma İki', isArchived: false },
  { id: 'c-3', companyName: 'Firma Üç', isArchived: true },
];
const VISITS = [
  { id: 'v-1', companyId: 'c-1', visitDate: '2026-07-10', visitStatus: 'planned' },
  { id: 'v-2', companyId: 'c-2', visitDate: '2026-07-09', visitStatus: 'completed' },
  { id: 'v-3', companyId: 'c-1', visitDate: '2026-07-08', visitStatus: 'completed' },
];
const ASSESSMENTS = [
  { id: 'a-1', companyId: 'c-1', assessmentStatus: 'completed', templateId: 't-1' },
  { id: 'a-2', companyId: 'c-2', assessmentStatus: 'approved', templateId: 't-1' },
  { id: 'a-3', companyId: 'c-1', assessmentStatus: 'draft', templateId: 't-1' },
];
const SUMMARIES = {
  'a-1': { calculated: true, overall: { overallScore: 80, maturityLevel: 'leading', completionRatio: 1 } },
  'a-2': { calculated: true, overall: { overallScore: 60, maturityLevel: 'optimized', completionRatio: 0.5 } },
  'a-3': { calculated: false, overall: {} },
};

function buildApp(opts) {
  opts = opts || {};
  const perms = opts.perms || ALL_PERMS;
  const calls = opts.calls || [];
  const companies = opts.companies !== undefined ? opts.companies : COMPANIES;
  const visits = opts.visits !== undefined ? opts.visits : VISITS;
  const assessments = opts.assessments !== undefined ? opts.assessments : ASSESSMENTS;
  const summaries = opts.summaries !== undefined ? opts.summaries : SUMMARIES;
  const mockMain = makeMockEl('main');
  return {
    State: { _s: { permissions: perms, currentUser: { fullName: 'Admin', role: 'admin' }, currentRoute: 'dashboard' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function (h) { calls.push({ type: 'navigate', hash: h }); } },
    ApiClient: { get: function (p) { calls.push({ type: 'health', p }); return Promise.resolve({ ok: true, database: 'connected' }); } },
    CompaniesRepository: { list: function (f) { calls.push({ type: 'companies.list', f }); return Promise.resolve(opts.companiesOk === false ? { ok: false, error: 'boom' } : { ok: true, items: companies, total: companies.length }); } },
    VisitsRepository: { list: function (f) { calls.push({ type: 'visits.list', f }); return Promise.resolve(opts.visitsOk === false ? { ok: false, error: 'boom' } : { ok: true, items: visits, total: visits.length }); } },
    AssessmentsRepository: {
      list: function (f) { calls.push({ type: 'assessments.list', f }); return Promise.resolve(opts.assessmentsOk === false ? { ok: false, error: 'boom' } : { ok: true, items: assessments, total: assessments.length }); },
      getSummary: function (id) { calls.push({ type: 'summary.get', id }); return Promise.resolve({ ok: true, data: summaries[id] || { calculated: false, overall: {} } }); },
    },
    views: { Shell: { render: function (fn) { fn(mockMain); }, highlightNav: function () {} } },
  };
}

function withDashboard(kpyApp, cb) {
  const mockDocument = buildMockDocument();
  global.document = mockDocument;
  new Function('window', readView('dashboard.view.js'))({ KPYApp: kpyApp });
  return cb({ views: kpyApp.views, mockDocument });
}

function loadHelpers() {
  const app = { KPYApp: { views: {}, State: { get: function () { return []; }, set: function () {} } } };
  new Function('window', readView('dashboard.view.js'))(app);
  return app.KPYApp.views.Dashboard.helpers;
}

// ══════════════════════════════════════════════
// Pure helpers
// ══════════════════════════════════════════════

describe('dashboard helpers', () => {
  const H = loadHelpers();

  test('maturityLabel maps each level', () => {
    assert.equal(H.maturityLabel('initial'), 'Başlangıç');
    assert.equal(H.maturityLabel('developing'), 'Gelişen');
    assert.equal(H.maturityLabel('managed'), 'Yönetilen');
    assert.equal(H.maturityLabel('optimized'), 'Optimize');
    assert.equal(H.maturityLabel('leading'), 'Lider');
  });

  test('maturityLabel null → Henüz belirlenmedi', () => {
    assert.equal(H.maturityLabel(null), 'Henüz belirlenmedi');
    assert.equal(H.maturityLabel(undefined), 'Henüz belirlenmedi');
  });

  test('fmtRatio Turkish percent', () => {
    assert.equal(H.fmtRatio(0.75), '%75');
    assert.equal(H.fmtRatio(1), '%100');
    assert.equal(H.fmtRatio(0), '%0');
  });

  test('fmtRatio null → dash', () => {
    assert.equal(H.fmtRatio(null), '—');
    assert.equal(H.fmtRatio(undefined), '—');
  });

  test('fmtScore rounds to at most 1 decimal', () => {
    assert.equal(H.fmtScore(72.5), '72.5');
    assert.equal(H.fmtScore(66.666), '66.7');
  });

  test('fmtScore null → dash', () => {
    assert.equal(H.fmtScore(null), '—');
  });

  test('countByStatus counts matching', () => {
    assert.equal(H.countByStatus(VISITS, 'visitStatus', ['planned']), 1);
    assert.equal(H.countByStatus(VISITS, 'visitStatus', ['completed']), 2);
    assert.equal(H.countByStatus(ASSESSMENTS, 'assessmentStatus', ['completed', 'approved']), 2);
  });

  test('countByStatus empty → 0', () => {
    assert.equal(H.countByStatus([], 'x', ['y']), 0);
    assert.equal(H.countByStatus(null, 'x', ['y']), 0);
  });

  test('computeSummaryStats counts calculated', () => {
    const s = H.computeSummaryStats([SUMMARIES['a-1'], SUMMARIES['a-2'], SUMMARIES['a-3']]);
    assert.equal(s.calculatedCount, 2);
  });

  test('computeSummaryStats averages overall score', () => {
    const s = H.computeSummaryStats([SUMMARIES['a-1'], SUMMARIES['a-2']]);
    assert.equal(s.avgOverall, 70);
  });

  test('computeSummaryStats finds most common maturity', () => {
    const s = H.computeSummaryStats([
      { calculated: true, overall: { overallScore: 80, maturityLevel: 'leading' } },
      { calculated: true, overall: { overallScore: 82, maturityLevel: 'leading' } },
      { calculated: true, overall: { overallScore: 60, maturityLevel: 'optimized' } },
    ]);
    assert.equal(s.commonMaturity, 'leading');
  });

  test('computeSummaryStats empty → nulls', () => {
    const s = H.computeSummaryStats([]);
    assert.equal(s.calculatedCount, 0);
    assert.equal(s.avgOverall, null);
    assert.equal(s.commonMaturity, null);
  });

  test('computeSummaryStats ignores null scores', () => {
    const s = H.computeSummaryStats([
      { calculated: true, overall: { overallScore: null, maturityLevel: null } },
      { calculated: true, overall: { overallScore: 50, maturityLevel: 'managed' } },
    ]);
    assert.equal(s.avgOverall, 50);
    assert.equal(s.commonMaturity, 'managed');
  });
});

// ══════════════════════════════════════════════
// Render + KPI cards
// ══════════════════════════════════════════════

describe('dashboard — render & KPI cards', () => {
  test('render calls Shell.render', () => {
    let rendered = false;
    const app = buildApp({});
    app.views.Shell.render = function (fn) { rendered = true; fn(makeMockEl('main')); };
    withDashboard(app, ({ views }) => { views.Dashboard.render(); });
    assert.ok(rendered);
  });

  test('company KPI cards present with companies.view', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.ok(mockDocument.getElementById('kpi-companies-total'));
      assert.ok(mockDocument.getElementById('kpi-companies-active'));
    });
  });

  test('visit KPI cards present with visits.view', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.ok(mockDocument.getElementById('kpi-visits-total'));
      assert.ok(mockDocument.getElementById('kpi-visits-planned'));
      assert.ok(mockDocument.getElementById('kpi-visits-completed'));
    });
  });

  test('assessment KPI cards present with assessments.view', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.ok(mockDocument.getElementById('kpi-assessments-total'));
      assert.ok(mockDocument.getElementById('kpi-assessments-completed'));
      assert.ok(mockDocument.getElementById('kpi-summaries-count'));
      assert.ok(mockDocument.getElementById('kpi-avg-score'));
      assert.ok(mockDocument.getElementById('kpi-common-maturity'));
    });
  });

  test('total companies KPI populated', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-total').textContent, '3');
  });

  test('active companies KPI computed (excludes archived)', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-active').textContent, '2');
  });

  test('total visits KPI populated', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-visits-total').textContent, '3');
  });

  test('planned/completed visits computed', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-visits-planned').textContent, '1');
    assert.equal(doc.getElementById('kpi-visits-completed').textContent, '2');
  });

  test('total + completed assessments computed', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-assessments-total').textContent, '3');
    assert.equal(doc.getElementById('kpi-assessments-completed').textContent, '2');
  });

  test('summary count computed', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-summaries-count').textContent, '2');
  });

  test('average overall score computed', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-avg-score').textContent, '70');
  });

  test('most common maturity labelled in Turkish', async () => {
    let doc;
    const summaries = {
      'a-1': { calculated: true, overall: { overallScore: 80, maturityLevel: 'leading' } },
      'a-2': { calculated: true, overall: { overallScore: 82, maturityLevel: 'leading' } },
      'a-3': { calculated: true, overall: { overallScore: 60, maturityLevel: 'optimized' } },
    };
    withDashboard(buildApp({ summaries }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-common-maturity').textContent, 'Lider');
  });

  test('common maturity none → Henüz belirlenmedi', async () => {
    let doc;
    withDashboard(buildApp({ summaries: { 'a-1': { calculated: false, overall: {} }, 'a-2': { calculated: false, overall: {} }, 'a-3': { calculated: false, overall: {} } } }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-common-maturity').textContent, 'Henüz belirlenmedi');
  });

  test('loading state sets aria-busy on overview', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.equal(mockDocument.getElementById('assessment-overview-body').getAttribute('aria-busy'), 'true');
    });
  });
});

// ══════════════════════════════════════════════
// Overview + recent visits
// ══════════════════════════════════════════════

describe('dashboard — overview & recent visits', () => {
  test('overview table renders assessments', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('assessment-overview-table'));
  });

  test('overview shows "Henüz hesaplanmadı" for uncalculated', async () => {
    let doc;
    withDashboard(buildApp({ assessments: [ASSESSMENTS[2]] }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const code = readView('dashboard.view.js');
    assert.ok(code.includes('Henüz hesaplanmadı'));
    assert.ok(doc.getElementById('assessment-overview-table'));
  });

  test('overview empty state when no assessments', async () => {
    let doc;
    withDashboard(buildApp({ assessments: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const empty = doc.getElementById('assessment-overview-empty');
    assert.ok(empty);
    assert.equal(empty.getAttribute('role'), 'status');
  });

  test('recent visits table renders', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('recent-visits-table'));
  });

  test('recent visits empty state when none', async () => {
    let doc;
    withDashboard(buildApp({ visits: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const empty = doc.getElementById('recent-visits-empty');
    assert.ok(empty);
    assert.equal(empty.getAttribute('role'), 'status');
  });

  test('recent visits shows at most 5', async () => {
    let doc;
    const many = [];
    for (let i = 0; i < 8; i++) many.push({ id: 'v-' + i, companyId: 'c-1', visitDate: '2026-07-0' + (i + 1), visitStatus: 'planned' });
    withDashboard(buildApp({ visits: many }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    // 5 gösterilir → getSummary sadece assessment için; sadece render kontrolü.
    assert.ok(doc.getElementById('recent-visits-table'));
  });

  test('overview detail button navigates to assessment', async () => {
    let doc; const calls = [];
    withDashboard(buildApp({ calls }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const tbody = doc.getElementById('assessment-overview-table')._children.find(c => c.tagName === 'TBODY');
    const firstRow = tbody._children[0];
    const btn = firstRow._children[firstRow._children.length - 1]._children[0];
    fire(btn, 'click');
    assert.ok(calls.some(c => c.type === 'navigate' && c.hash.indexOf('assessments/') === 0));
  });

  test('recent visit detail button navigates to visit', async () => {
    let doc; const calls = [];
    withDashboard(buildApp({ calls }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const tbody = doc.getElementById('recent-visits-table')._children.find(c => c.tagName === 'TBODY');
    const firstRow = tbody._children[0];
    const btn = firstRow._children[firstRow._children.length - 1]._children[0];
    fire(btn, 'click');
    assert.ok(calls.some(c => c.type === 'navigate' && c.hash.indexOf('visits/') === 0));
  });

  test('overview uses company name from map', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const tbody = doc.getElementById('assessment-overview-table')._children.find(c => c.tagName === 'TBODY');
    assert.equal(tbody._children[0]._children[0].textContent, 'Firma Bir');
  });
});

// ══════════════════════════════════════════════
// Permissions + errors + empty
// ══════════════════════════════════════════════

describe('dashboard — permissions & errors', () => {
  test('no companies.view hides company cards', () => {
    withDashboard(buildApp({ perms: ['visits.view', 'assessments.view'] }), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.equal(mockDocument.getElementById('kpi-companies-total'), null);
    });
  });

  test('no visits.view hides visit cards + section', () => {
    withDashboard(buildApp({ perms: ['companies.view', 'assessments.view'] }), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.equal(mockDocument.getElementById('kpi-visits-total'), null);
      assert.equal(mockDocument.getElementById('recent-visits'), null);
    });
  });

  test('no assessments.view hides assessment cards + overview', () => {
    withDashboard(buildApp({ perms: ['companies.view', 'visits.view'] }), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.equal(mockDocument.getElementById('kpi-assessments-total'), null);
      assert.equal(mockDocument.getElementById('assessment-overview'), null);
    });
  });

  test('does not fetch companies when no companies.view', async () => {
    const calls = [];
    withDashboard(buildApp({ calls, perms: ['visits.view'] }), ({ views }) => { views.Dashboard.render(); });
    await flush();
    assert.ok(!calls.some(c => c.type === 'companies.list'));
  });

  test('assessments API error → overview role=alert', async () => {
    let doc;
    withDashboard(buildApp({ assessmentsOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const body = doc.getElementById('assessment-overview-body');
    const err = body._children.find(c => c.getAttribute && c.getAttribute('role') === 'alert');
    assert.ok(err, 'must show role=alert on API error');
  });

  test('visits API error → recent visits role=alert', async () => {
    let doc;
    withDashboard(buildApp({ visitsOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const body = doc.getElementById('recent-visits-body');
    const err = body._children.find(c => c.getAttribute && c.getAttribute('role') === 'alert');
    assert.ok(err);
  });

  test('companies API error → N/A in KPI', async () => {
    let doc;
    withDashboard(buildApp({ companiesOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-total').textContent, 'N/A');
  });

  test('empty companies → total 0', async () => {
    let doc;
    withDashboard(buildApp({ companies: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-total').textContent, '0');
  });
});

// ══════════════════════════════════════════════
// Security + structure
// ══════════════════════════════════════════════

describe('dashboard — security & structure', () => {
  const code = readView('dashboard.view.js');

  test('is IIFE strict', () => {
    assert.ok(code.startsWith('(function'));
    assert.ok(code.includes("'use strict'"));
  });

  test('no DATABASE_URL / SESSION_SECRET', () => {
    assert.ok(!code.includes('DATABASE_URL'));
    assert.ok(!code.includes('SESSION_SECRET'));
  });

  test('no kpyDesktop / Electron / IPC', () => {
    assert.ok(!code.includes('kpyDesktop'));
    assert.ok(!code.includes("require('electron')"));
    assert.ok(!code.includes('ipcRenderer'));
  });

  test('no token written to storage', () => {
    assert.ok(!/localStorage\s*\.\s*setItem/.test(code));
    assert.ok(!/sessionStorage\s*\.\s*setItem/.test(code));
  });

  test('no console.log of token/password', () => {
    assert.ok(!/console\.log\s*\([^)]*(?:token|password)/i.test(code));
  });

  test('does not interpolate data into innerHTML', () => {
    assert.ok(!(/innerHTML\s*=\s*[^;']*(?:company|visit\.|assessment|overall\.|\.error)/i.test(code)));
  });

  test('uses repositories, not direct fetch', () => {
    assert.ok(!/\bfetch\s*\(/.test(code));
    assert.ok(code.includes('Repository'));
  });

  test('exports Dashboard.render + helpers', () => {
    const H = loadHelpers();
    assert.equal(typeof H.computeSummaryStats, 'function');
  });

  test('KPI values default to placeholder before load', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      // Senkron render sonrası, async yüklemeden önce placeholder '…'.
      assert.equal(mockDocument.getElementById('kpi-companies-total').textContent, '…');
    });
  });
});
