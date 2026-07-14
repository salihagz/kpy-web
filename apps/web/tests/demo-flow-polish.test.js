'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const CORE_DIR = path.resolve(__dirname, '../public/assets/js/core');

function readView(name) { return readFileSync(path.join(VIEWS_DIR, name), 'utf8'); }
const DEMO = existsSync(path.join(ROOT, 'DEMO_SCENARIO.md')) ? readFileSync(path.join(ROOT, 'DEMO_SCENARIO.md'), 'utf8') : '';
const QA = existsSync(path.join(ROOT, 'MANUAL_QA_CHECKLIST.md')) ? readFileSync(path.join(ROOT, 'MANUAL_QA_CHECKLIST.md'), 'utf8') : '';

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
function fire(el, type) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el }); }); }
function findChild(node, pred) { if (!node || !node._children) return null; for (const c of node._children) { if (pred(c)) return c; const f = findChild(c, pred); if (f) return f; } return null; }
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 10); i++) await tick(); }

// ══════════════════════════════════════════════
// 1) DEMO_SCENARIO.md içerik doğrulaması
// ══════════════════════════════════════════════

describe('demo scenario document', () => {
  test('DEMO_SCENARIO.md exists', () => { assert.ok(existsSync(path.join(ROOT, 'DEMO_SCENARIO.md'))); });
  test('includes admin login step', () => { assert.ok(/admin login/i.test(DEMO)); });
  test('includes seed command', () => { assert.ok(DEMO.includes('seed:kpy-template')); });
  test('includes firma oluştur step', () => { assert.ok(/firma oluştur/i.test(DEMO)); });
  test('includes ziyaret oluştur step', () => { assert.ok(/ziyaret oluştur/i.test(DEMO)); });
  test('includes değerlendirme oluştur step', () => { assert.ok(/değerlendirme oluştur/i.test(DEMO)); });
  test('includes skor girişi step', () => { assert.ok(/skor/i.test(DEMO) && /kriter/i.test(DEMO)); });
  test('includes summary calculate step', () => { assert.ok(/özeti hesapla/i.test(DEMO)); });
  test('includes dashboard control step', () => { assert.ok(/dashboard/i.test(DEMO) && /KPI/i.test(DEMO)); });
  test('includes logout/login check', () => { assert.ok(/logout/i.test(DEMO) && /login/i.test(DEMO)); });
  test('demo data set has firma fields (DEMO001)', () => { assert.ok(DEMO.includes('DEMO001') && DEMO.includes('Demo Dijital Üretim')); });
  test('demo data set has visit fields (valid enum)', () => { assert.ok(/onsite/.test(DEMO) && /completed/.test(DEMO)); });
  test('demo data set has assessment fields (KPY_DEFAULT)', () => { assert.ok(DEMO.includes('KPY_DEFAULT')); });
  test('explains partial score / completion', () => { assert.ok(/completion/i.test(DEMO) && /(kısmi|normal)/i.test(DEMO)); });
  test('states seed is not auto-run', () => { assert.ok(/otomatik değil/i.test(DEMO) || /AÇIK ops/i.test(DEMO)); });
  test('final control list present', () => { assert.ok(/Son demo kontrol listesi/i.test(DEMO)); });
});

describe('manual QA checklist update', () => {
  test('MANUAL_QA has demo final control list', () => {
    assert.ok(/Demo akışı son kontrol/i.test(QA));
    assert.ok(/En az 8 kriter skoru girildi/i.test(QA));
  });
});

// ══════════════════════════════════════════════
// 2) Polish kaynak doğrulamaları
// ══════════════════════════════════════════════

describe('polish — source', () => {
  const detail = readView('assessment-detail.view.js');
  const dash = readView('dashboard.view.js');
  const aform = readView('assessment-form.view.js');

  test('assessment-detail fmtScore rounds to 1 decimal', () => {
    assert.ok(/Math\.round\(Number\(v\)\s*\*\s*10\)\s*\/\s*10/.test(detail));
  });
  test('dashboard fmtScore rounds to 1 decimal', () => {
    assert.ok(/Math\.round\(Number\(v\)\s*\*\s*10\)\s*\/\s*10/.test(dash));
  });
  test('assessment-detail keeps summary empty message', () => {
    assert.ok(detail.includes('Henüz özet hesaplanmadı'));
  });
  test('assessment-detail calculate uses aria-busy', () => {
    assert.ok(detail.includes("setAttribute('aria-busy', 'true')"));
  });
  test('assessment-detail maturity Turkish labels', () => {
    ['Başlangıç', 'Gelişen', 'Yönetilen', 'Optimize', 'Lider'].forEach(function (l) { assert.ok(detail.includes(l), l); });
  });
  test('dashboard maturity Turkish labels', () => {
    ['Başlangıç', 'Gelişen', 'Yönetilen', 'Optimize', 'Lider'].forEach(function (l) { assert.ok(dash.includes(l), l); });
  });
  test('dashboard has "no calculated summary" message', () => {
    assert.ok(dash.includes('Henüz hesaplanmış değerlendirme özeti yok'));
  });
  test('assessment-form template-missing message contains seed command', () => {
    assert.ok(aform.includes('seed:kpy-template'));
  });
  test('assessment-form empty-company message is assessment-specific', () => {
    assert.ok(aform.includes('Değerlendirme oluşturmak için önce firma'));
  });
  test('dashboard overview navigates to assessment detail', () => {
    assert.ok(dash.includes("navigate('assessments/'"));
  });
  test('dashboard recent visits navigate to visit detail', () => {
    assert.ok(dash.includes("navigate('visits/'"));
  });
  test('visit-detail links to related assessment', () => {
    assert.ok(readView('visit-detail.view.js').includes("navigate('assessments/'"));
  });
  test('assessment-detail back navigates to assessments list', () => {
    assert.ok(detail.includes("navigate('assessments')"));
  });
});

// ══════════════════════════════════════════════
// 3) Dashboard davranış — no-summary note + navigasyon
// ══════════════════════════════════════════════

function dashApp(opts) {
  opts = opts || {};
  const calls = opts.calls || [];
  const assessments = opts.assessments !== undefined ? opts.assessments : [{ id: 'a-1', companyId: 'c-1', assessmentStatus: 'draft' }];
  const summaries = opts.summaries !== undefined ? opts.summaries : { 'a-1': { calculated: false, overall: {} } };
  const mockMain = makeMockEl('main');
  return {
    State: { _s: { permissions: ['companies.view', 'visits.view', 'assessments.view'], currentUser: { fullName: 'A', role: 'admin' }, currentRoute: 'dashboard' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function (h) { calls.push({ type: 'navigate', hash: h }); } },
    ApiClient: { get: function () { return Promise.resolve({ ok: true, database: 'connected' }); } },
    CompaniesRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 'c-1', companyName: 'Firma Bir' }], total: 1 }); } },
    VisitsRepository: { list: function () { return Promise.resolve({ ok: true, items: [{ id: 'v-1', companyId: 'c-1', visitDate: '2026-07-10', visitStatus: 'planned' }], total: 1 }); } },
    AssessmentsRepository: {
      list: function () { return Promise.resolve({ ok: true, items: assessments, total: assessments.length }); },
      getSummary: function (id) { return Promise.resolve({ ok: true, data: summaries[id] || { calculated: false, overall: {} } }); },
    },
    views: { Shell: { render: function (fn) { fn(mockMain); }, highlightNav: function () {} } },
  };
}
function withDash(app, cb) { const doc = buildMockDocument(); global.document = doc; new Function('window', readView('dashboard.view.js'))({ KPYApp: app }); return cb({ views: app.views, doc }); }

describe('dashboard behavior — demo polish', () => {
  test('shows no-summary note when nothing calculated', async () => {
    let d;
    withDash(dashApp({}), ({ views, doc }) => { d = doc; views.Dashboard.render(); });
    await flush();
    assert.ok(d.getElementById('dashboard-no-summary-note'));
    assert.equal(d.getElementById('dashboard-no-summary-note').getAttribute('role'), 'status');
  });

  test('hides no-summary note when a summary is calculated', async () => {
    let d;
    withDash(dashApp({ summaries: { 'a-1': { calculated: true, overall: { overallScore: 70, maturityLevel: 'optimized', completionRatio: 1 } } } }), ({ views, doc }) => { d = doc; views.Dashboard.render(); });
    await flush();
    assert.equal(d.getElementById('dashboard-no-summary-note'), null);
  });

  test('overview detail button navigates to assessments/:id', async () => {
    let d; const calls = [];
    withDash(dashApp({ calls }), ({ views, doc }) => { d = doc; views.Dashboard.render(); });
    await flush();
    const tbody = findChild(d.getElementById('assessment-overview-table'), n => n.tagName === 'TBODY');
    const row = tbody._children[0];
    fire(row._children[row._children.length - 1]._children[0], 'click');
    assert.ok(calls.some(c => c.hash === 'assessments/a-1'));
  });

  test('recent visit detail button navigates to visits/:id', async () => {
    let d; const calls = [];
    withDash(dashApp({ calls }), ({ views, doc }) => { d = doc; views.Dashboard.render(); });
    await flush();
    const tbody = findChild(d.getElementById('recent-visits-table'), n => n.tagName === 'TBODY');
    const row = tbody._children[0];
    fire(row._children[row._children.length - 1]._children[0], 'click');
    assert.ok(calls.some(c => c.hash === 'visits/v-1'));
  });

  test('avg score KPI shows at most 1 decimal', async () => {
    let d;
    withDash(dashApp({ assessments: [{ id: 'a-1', companyId: 'c-1', assessmentStatus: 'completed' }, { id: 'a-2', companyId: 'c-1', assessmentStatus: 'completed' }], summaries: { 'a-1': { calculated: true, overall: { overallScore: 66.6, maturityLevel: 'optimized' } }, 'a-2': { calculated: true, overall: { overallScore: 66.7, maturityLevel: 'optimized' } } } }), ({ views, doc }) => { d = doc; views.Dashboard.render(); });
    await flush();
    const v = d.getElementById('kpi-avg-score').textContent;
    assert.ok(v.indexOf('.') === -1 || v.split('.')[1].length <= 1, 'avg score must have ≤1 decimal: ' + v);
  });
});

// ══════════════════════════════════════════════
// 4) Assessment detail — 1 decimal overall render
// ══════════════════════════════════════════════

function detailApp(summary) {
  const mockMain = makeMockEl('main');
  return {
    State: { _s: { permissions: ['assessments.view', 'assessments.edit'], currentRoute: 'assessments' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function () {}, currentHash: function () { return 'assessments'; } },
    AssessmentTemplatesRepository: { listDimensions: function () { return Promise.resolve({ ok: true, items: [] }); }, listCriteria: function () { return Promise.resolve({ ok: true, items: [] }); } },
    AssessmentsRepository: {
      get: function (id) { return Promise.resolve({ ok: true, assessment: { id: id, companyId: 'c-1', templateId: 't-1', assessmentStatus: 'in_progress', isArchived: false } }); },
      listScores: function () { return Promise.resolve({ ok: true, items: [] }); },
      getSummary: function () { return Promise.resolve({ ok: true, data: summary }); },
      calculateSummary: function () { return Promise.resolve({ ok: true, data: summary }); },
    },
    views: { Shell: { render: function (fn) { fn(mockMain); }, highlightNav: function () {} }, AssessmentForm: { open: function () {} } },
  };
}

describe('assessment detail — 1 decimal + empty summary', () => {
  test('overall score rendered with at most 1 decimal', async () => {
    let d;
    const app = detailApp({ calculated: true, overall: { overallScore: 66.666, maturityLevel: 'optimized', scoredDimensionsCount: 1, totalDimensionsCount: 1, completionRatio: 0.5 }, dimensions: [], calculatedAt: '2026-07-10' });
    const doc = buildMockDocument(); global.document = doc;
    new Function('window', readView('assessment-detail.view.js'))({ KPYApp: app });
    app.views.AssessmentDetail.render('a-1');
    await flush();
    assert.equal(doc.getElementById('summary-overall-score').textContent, '66.7');
  });

  test('empty summary shows guidance message', async () => {
    const app = detailApp({ calculated: false, overall: {}, dimensions: [] });
    const doc = buildMockDocument(); global.document = doc;
    new Function('window', readView('assessment-detail.view.js'))({ KPYApp: app });
    app.views.AssessmentDetail.render('a-1');
    await flush();
    const empty = doc.getElementById('assessment-summary-empty');
    assert.ok(empty);
    assert.ok(empty.textContent.indexOf('Özeti Hesapla') !== -1);
  });
});

// ══════════════════════════════════════════════
// 5) Security + router regression
// ══════════════════════════════════════════════

describe('demo-flow — security & router', () => {
  const files = ['dashboard.view.js', 'assessment-detail.view.js', 'assessment-form.view.js', 'visits.view.js', 'assessments.view.js', 'visit-detail.view.js', 'companies.view.js'];
  const allCode = files.map(readView).join('\n') + '\n' + readFileSync(path.join(REPO_DIR, 'companies.repository.js'), 'utf8');

  test('no DATABASE_URL', () => { assert.ok(!allCode.includes('DATABASE_URL')); });
  test('no SESSION_SECRET', () => { assert.ok(!allCode.includes('SESSION_SECRET')); });
  test('no kpyDesktop / Electron / IPC', () => { assert.ok(!allCode.includes('kpyDesktop') && !allCode.includes("require('electron')") && !allCode.includes('ipcRenderer')); });
  test('no token storage writes', () => { assert.ok(!/localStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/.test(allCode) && !/sessionStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/.test(allCode)); });
  test('no password/hash/salt rendered', () => { assert.ok(!/textContent\s*=\s*[^;]*(?:password|passwordHash|\.salt)/i.test(allCode)); });
  test('no console.log of token/password', () => { assert.ok(!/console\.log\s*\([^)]*(?:token|password)/i.test(allCode)); });
  test('no stack trace exposed to UI', () => { assert.ok(!/textContent\s*=\s*[^;]*\.stack\b/.test(allCode)); });

  function routerCheck(hash, route) {
    const dispatched = [];
    const app = { State: { _s: { authStatus: 'authenticated', currentUser: { mustChangePassword: false }, requiresFirstAdmin: false, currentRoute: null }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } }, Router: {} };
    new Function('window', readFileSync(path.join(CORE_DIR, 'router.js'), 'utf8'))({ KPYApp: app, location: { hash }, addEventListener: function () {} });
    app.Router.register(route, function () { dispatched.push(route); });
    app.Router.register('404', function () { dispatched.push('404'); });
    app.Router.dispatch();
    return dispatched;
  }
  test('dashboard route intact', () => { assert.ok(routerCheck('#/dashboard', 'dashboard').includes('dashboard')); });
  test('visits route intact', () => { const d = routerCheck('#/visits/x', 'visits'); assert.ok(d.includes('visits') && !d.includes('404')); });
  test('assessments route intact', () => { const d = routerCheck('#/assessments/x', 'assessments'); assert.ok(d.includes('assessments') && !d.includes('404')); });

  test('WEB_09C_RESULT.md exists', () => { assert.ok(existsSync(path.join(ROOT, 'WEB_09C_RESULT.md'))); });
});
