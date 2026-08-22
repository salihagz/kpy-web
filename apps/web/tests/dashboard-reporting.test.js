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
function findChild(el, tag) { return el._children.find((c) => c.tagName === tag); }
function tbodyOf(table) { return findChild(table, 'TBODY'); }

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 12); i++) await tick(); }

const ALL_PERMS = ['companies.view', 'visits.view', 'assessments.view'];

const PORTFOLIO = {
  ok: true,
  generatedAt: '2026-08-22T00:00:00Z',
  totals: { companies: 3, activeCompanies: 3, assessments: 4, completedAssessments: 2, calculatedSummaries: 2, avgScore: 70, pendingReports: 1 },
  maturityDistribution: { initial: 0, developing: 1, managed: 0, optimized: 1, leading: 1, unknown: 0 },
  portfolio: [
    { companyId: 'c-1', companyCode: 'C1', companyName: 'Firma Bir', sector: 'Üretim', assessmentId: 'a-1', assessmentStatus: 'completed', overallScore: 80, maturityLevel: 'leading', reportId: 'r-1', reportStatus: 'review', reportVersion: 2, alerts: [{ type: 'pending-approval', severity: 'info' }] },
    { companyId: 'c-2', companyCode: 'C2', companyName: 'Firma İki', sector: 'Hizmet', assessmentId: 'a-2', assessmentStatus: 'approved', overallScore: 30, maturityLevel: 'developing', reportId: null, reportStatus: 'approved', reportVersion: 1, alerts: [{ type: 'low-score', severity: 'high' }] },
    { companyId: 'c-3', companyCode: 'C3', companyName: 'Firma Üç', sector: null, assessmentId: null, assessmentStatus: null, overallScore: null, maturityLevel: null, reportId: null, reportStatus: null, reportVersion: null, alerts: [{ type: 'no-assessment', severity: 'medium' }] },
  ],
  pendingApprovals: [{ companyId: 'c-1', companyName: 'Firma Bir', assessmentId: 'a-1', reportId: 'r-1', version: 2 }],
  alerts: [
    { type: 'low-score', severity: 'high', companyId: 'c-2', companyName: 'Firma İki', assessmentId: 'a-2' },
    { type: 'no-assessment', severity: 'medium', companyId: 'c-3', companyName: 'Firma Üç', assessmentId: null },
    { type: 'pending-approval', severity: 'info', companyId: 'c-1', companyName: 'Firma Bir', assessmentId: 'a-1' },
  ],
};

function buildApp(opts) {
  opts = opts || {};
  const perms = opts.perms || ALL_PERMS;
  const calls = opts.calls || [];
  const payload = opts.payload !== undefined ? opts.payload : PORTFOLIO;
  const mockMain = makeMockEl('main');
  return {
    _calls: calls,
    State: { _s: { permissions: perms, currentUser: { fullName: 'Admin', role: 'admin' }, currentRoute: 'dashboard' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function (h) { calls.push({ type: 'navigate', hash: h }); } },
    ApiClient: { get: function (p) { calls.push({ type: 'health', p }); return Promise.resolve({ ok: true, database: 'connected' }); } },
    DashboardRepository: {
      getPortfolio: function () {
        calls.push({ type: 'portfolio.get' });
        if (opts.portfolioReject) return Promise.reject(new Error('net'));
        if (opts.portfolioOk === false) return Promise.resolve({ ok: false, error: 'boom' });
        return Promise.resolve(payload);
      },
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

  test('fmtScore rounds to at most 1 decimal', () => {
    assert.equal(H.fmtScore(72.5), '72.5');
    assert.equal(H.fmtScore(66.666), '66.7');
  });

  test('fmtScore null → dash', () => {
    assert.equal(H.fmtScore(null), '—');
    assert.equal(H.fmtScore(undefined), '—');
  });

  test('assessmentStatusLabel maps + fallback', () => {
    assert.equal(H.assessmentStatusLabel('completed'), 'Tamamlandı');
    assert.equal(H.assessmentStatusLabel('approved'), 'Onaylandı');
    assert.equal(H.assessmentStatusLabel(null), '—');
  });

  test('reportStatusLabel maps + null → Rapor yok', () => {
    assert.equal(H.reportStatusLabel('review'), 'Onay bekliyor');
    assert.equal(H.reportStatusLabel('approved'), 'Onaylandı');
    assert.equal(H.reportStatusLabel(null), 'Rapor yok');
  });

  test('alertLabel maps known types', () => {
    assert.equal(H.alertLabel('low-score'), 'Düşük olgunluk');
    assert.equal(H.alertLabel('no-assessment'), 'Değerlendirme yok');
    assert.equal(H.alertLabel('no-summary'), 'Özet hesaplanmadı');
    assert.equal(H.alertLabel('pending-approval'), 'Onay bekliyor');
    assert.equal(H.alertLabel('unknown'), 'unknown');
  });

  test('maturityBarData produces 5 ordered bars with pct relative to max', () => {
    const bars = H.maturityBarData({ initial: 0, developing: 1, managed: 0, optimized: 1, leading: 1, unknown: 0 });
    assert.equal(bars.length, 5);
    assert.deepEqual(bars.map((b) => b.level), ['initial', 'developing', 'managed', 'optimized', 'leading']);
    const dev = bars.find((b) => b.level === 'developing');
    assert.equal(dev.count, 1);
    assert.equal(dev.pct, 100); // max count is 1 → pct 100
    const init = bars.find((b) => b.level === 'initial');
    assert.equal(init.count, 0);
    assert.equal(init.pct, 0);
  });

  test('maturityBarData all zero → pct 0', () => {
    const bars = H.maturityBarData({});
    assert.ok(bars.every((b) => b.count === 0 && b.pct === 0));
  });

  test('computeKpis formats totals + safe defaults', () => {
    const k = H.computeKpis({ companies: 3, avgScore: 70, completedAssessments: 2, pendingReports: 1, calculatedSummaries: 2 });
    assert.equal(k.companies, '3');
    assert.equal(k.avgScore, '70');
    assert.equal(k.pendingReports, '1');
    assert.equal(k.completedAssessments, '2');
    assert.equal(k.calculatedSummaries, '2');
  });

  test('computeKpis null totals → dashes', () => {
    const k = H.computeKpis({});
    assert.equal(k.companies, '—');
    assert.equal(k.avgScore, '—');
    assert.equal(k.pendingReports, '—');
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

  test('KPI cards present with assessments.view', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.ok(mockDocument.getElementById('kpi-companies-total'));
      assert.ok(mockDocument.getElementById('kpi-avg-score'));
      assert.ok(mockDocument.getElementById('kpi-completed-assessments'));
      assert.ok(mockDocument.getElementById('kpi-pending-reports'));
      assert.ok(mockDocument.getElementById('kpi-calculated'));
    });
  });

  test('KPI values populated from totals', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-total').textContent, '3');
    assert.equal(doc.getElementById('kpi-avg-score').textContent, '70');
    assert.equal(doc.getElementById('kpi-completed-assessments').textContent, '2');
    assert.equal(doc.getElementById('kpi-pending-reports').textContent, '1');
    assert.equal(doc.getElementById('kpi-calculated').textContent, '2');
  });

  test('single portfolio call (no N+1)', async () => {
    const calls = [];
    withDashboard(buildApp({ calls }), ({ views }) => { views.Dashboard.render(); });
    await flush();
    assert.equal(calls.filter((c) => c.type === 'portfolio.get').length, 1);
  });

  test('loading state sets aria-busy on portfolio body', () => {
    withDashboard(buildApp({}), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.equal(mockDocument.getElementById('portfolio-body').getAttribute('aria-busy'), 'true');
    });
  });
});

// ══════════════════════════════════════════════
// Maturity distribution
// ══════════════════════════════════════════════

describe('dashboard — maturity distribution', () => {
  test('renders maturity bars', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('maturity-bars'));
  });

  test('empty distribution → empty state', async () => {
    let doc;
    const payload = Object.assign({}, PORTFOLIO, { maturityDistribution: { initial: 0, developing: 0, managed: 0, optimized: 0, leading: 0, unknown: 0 } });
    withDashboard(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('maturity-empty'));
  });
});

// ══════════════════════════════════════════════
// Pending approvals + alerts
// ══════════════════════════════════════════════

describe('dashboard — pending & alerts', () => {
  test('pending approvals list renders', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('pending-list'));
  });

  test('pending empty state when none', async () => {
    let doc;
    const payload = Object.assign({}, PORTFOLIO, { pendingApprovals: [] });
    withDashboard(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const empty = doc.getElementById('pending-empty');
    assert.ok(empty);
    assert.equal(empty.getAttribute('role'), 'status');
  });

  test('pending İncele navigates to assessment', async () => {
    let doc; const calls = [];
    withDashboard(buildApp({ calls }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const li = doc.getElementById('pending-list')._children[0];
    const btn = li._children[li._children.length - 1];
    fire(btn, 'click');
    assert.ok(calls.some((c) => c.type === 'navigate' && c.hash === 'assessments/a-1'));
  });

  test('alerts list renders and is sorted with high severity first', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const list = doc.getElementById('alerts-list');
    assert.ok(list);
    // İlk öğe high severity (Firma İki, low-score) — backend sıralamasını korur.
    assert.equal(list._children[0]._children[0]._children[0].textContent, 'Firma İki');
  });

  test('alerts empty state when none', async () => {
    let doc;
    const payload = Object.assign({}, PORTFOLIO, { alerts: [] });
    withDashboard(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('alerts-empty'));
  });
});

// ══════════════════════════════════════════════
// Portfolio table
// ══════════════════════════════════════════════

describe('dashboard — portfolio table', () => {
  test('portfolio table renders', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('portfolio-table'));
  });

  test('portfolio row shows company name, score, report label', async () => {
    let doc;
    withDashboard(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const tbody = tbodyOf(doc.getElementById('portfolio-table'));
    const first = tbody._children[0];
    assert.equal(first._children[0].textContent, 'Firma Bir'); // Firma
    assert.equal(first._children[1].textContent, 'Üretim');    // Sektör
    assert.equal(first._children[3].textContent, '80');        // Skor
    assert.equal(first._children[5].textContent, 'Onay bekliyor'); // Rapor
  });

  test('portfolio empty state when no companies', async () => {
    let doc;
    const payload = Object.assign({}, PORTFOLIO, { portfolio: [] });
    withDashboard(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.ok(doc.getElementById('portfolio-empty'));
  });

  test('detail button navigates to assessment when assessed', async () => {
    let doc; const calls = [];
    withDashboard(buildApp({ calls }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const tbody = tbodyOf(doc.getElementById('portfolio-table'));
    const row = tbody._children[0]; // Firma Bir, a-1
    const btn = row._children[row._children.length - 1]._children[0];
    fire(btn, 'click');
    assert.ok(calls.some((c) => c.type === 'navigate' && c.hash === 'assessments/a-1'));
  });

  test('detail button navigates to company when no assessment', async () => {
    let doc; const calls = [];
    withDashboard(buildApp({ calls }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    const tbody = tbodyOf(doc.getElementById('portfolio-table'));
    const row = tbody._children[2]; // Firma Üç, no assessment
    const btn = row._children[row._children.length - 1]._children[0];
    fire(btn, 'click');
    assert.ok(calls.some((c) => c.type === 'navigate' && c.hash === 'companies/c-3'));
  });
});

// ══════════════════════════════════════════════
// Permissions + errors
// ══════════════════════════════════════════════

describe('dashboard — permissions & errors', () => {
  test('no assessments.view hides portfolio (system status only)', () => {
    withDashboard(buildApp({ perms: ['companies.view'] }), ({ views, mockDocument }) => {
      views.Dashboard.render();
      assert.equal(mockDocument.getElementById('kpi-companies-total'), null);
      assert.equal(mockDocument.getElementById('portfolio-section'), null);
      assert.ok(mockDocument.getElementById('system-status-rows'));
    });
  });

  test('no assessments.view does not call portfolio endpoint', async () => {
    const calls = [];
    withDashboard(buildApp({ calls, perms: ['companies.view'] }), ({ views }) => { views.Dashboard.render(); });
    await flush();
    assert.equal(calls.filter((c) => c.type === 'portfolio.get').length, 0);
  });

  test('portfolio error → KPI N/A + error alert', async () => {
    let doc;
    withDashboard(buildApp({ portfolioOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-total').textContent, 'N/A');
    const body = doc.getElementById('portfolio-body');
    const alert = body._children.find((c) => c.getAttribute && c.getAttribute('role') === 'alert');
    assert.ok(alert);
  });

  test('portfolio network reject → error handled gracefully', async () => {
    let doc;
    withDashboard(buildApp({ portfolioReject: true }), ({ views, mockDocument }) => { doc = mockDocument; views.Dashboard.render(); });
    await flush();
    assert.equal(doc.getElementById('kpi-companies-total').textContent, 'N/A');
    assert.ok(doc.getElementById('portfolio-body'));
  });
});
