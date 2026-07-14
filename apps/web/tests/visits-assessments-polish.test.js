'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const JS_DIR = path.resolve(__dirname, '../public/assets/js');
const CORE_DIR = path.resolve(__dirname, '../public/assets/js/core');
const ROOT = path.resolve(__dirname, '../../..');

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

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 8); i++) await tick(); }

function allJsFiles(dir) {
  const out = [];
  readdirSync(dir).forEach(function (f) {
    const full = path.join(dir, f);
    if (statSync(full).isDirectory()) allJsFiles(full).forEach(x => out.push(x));
    else if (f.endsWith('.js')) out.push(full);
  });
  return out;
}
const ALL_JS = allJsFiles(JS_DIR).map(f => readFileSync(f, 'utf8')).join('\n');

// ══════════════════════════════════════════════
// Form harness (visit-form / assessment-form)
// ══════════════════════════════════════════════

function formApp(opts) {
  opts = opts || {};
  const repoCalls = opts.repoCalls || [];
  const companies = opts.companies !== undefined ? opts.companies : [{ id: 'c-1', companyName: 'Firma Bir' }];
  const templates = opts.templates !== undefined ? opts.templates : [{ id: 't-1', templateName: 'KPY', version: 1 }];
  return {
    State: { _s: { permissions: opts.perms || ['visits.manage', 'assessments.edit', 'companies.view'] }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function () {}, currentHash: function () { return ''; } },
    CompaniesRepository: { list: function (f) { repoCalls.push({ type: 'companies.list' }); return Promise.resolve({ ok: true, items: companies, total: companies.length }); } },
    AssessmentTemplatesRepository: { list: function (f) { repoCalls.push({ type: 'templates.list' }); return Promise.resolve({ ok: true, items: templates }); } },
    VisitsRepository: { get: function (id) { return Promise.resolve({ ok: true, visit: { id: id, companyId: 'c-1', visitDate: '2026-07-10' } }); }, create: function () { return Promise.resolve({ ok: true }); }, update: function () { return Promise.resolve({ ok: true }); } },
    AssessmentsRepository: { get: function (id) { return Promise.resolve({ ok: true, assessment: { id: id, companyId: 'c-1', templateId: 't-1', assessmentStatus: 'draft' } }); }, create: function () { return Promise.resolve({ ok: true }); }, update: function () { return Promise.resolve({ ok: true }); } },
    views: {},
  };
}

function withForm(filename, kpyApp, cb) {
  const mockDocument = buildMockDocument();
  global.document = mockDocument;
  new Function('window', readView(filename))({ KPYApp: kpyApp });
  return cb({ views: kpyApp.views, mockDocument });
}

describe('polish — empty company/template guards', () => {
  test('visit form shows "önce firma" message when no companies', async () => {
    let doc;
    withForm('visit-form.view.js', formApp({ companies: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.VisitForm.open(null, function () {}); });
    await flush();
    const err = doc.getElementById('visit-form-error');
    assert.ok(err);
    assert.ok(!err.classList.contains('hidden'));
    assert.ok(err.textContent.indexOf('firma') !== -1);
  });

  test('visit form disables submit when no companies', async () => {
    let doc;
    withForm('visit-form.view.js', formApp({ companies: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.VisitForm.open(null, function () {}); });
    await flush();
    assert.equal(doc.getElementById('visit-form-submit').disabled, true);
  });

  test('visit form enabled when companies exist', async () => {
    let doc;
    withForm('visit-form.view.js', formApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.VisitForm.open(null, function () {}); });
    await flush();
    assert.equal(doc.getElementById('visit-form-submit').disabled, false);
  });

  test('assessment form shows seed message when no templates', async () => {
    let doc;
    withForm('assessment-form.view.js', formApp({ templates: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentForm.open(null, function () {}); });
    await flush();
    const err = doc.getElementById('assessment-form-error');
    assert.ok(err);
    assert.ok(err.textContent.indexOf('seed:kpy-template') !== -1, 'must mention seed command');
  });

  test('assessment form disables submit when no templates', async () => {
    let doc;
    withForm('assessment-form.view.js', formApp({ templates: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentForm.open(null, function () {}); });
    await flush();
    assert.equal(doc.getElementById('assessment-form-submit').disabled, true);
  });

  test('assessment form shows "önce firma" when no companies', async () => {
    let doc;
    withForm('assessment-form.view.js', formApp({ companies: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentForm.open(null, function () {}); });
    await flush();
    const err = doc.getElementById('assessment-form-error');
    assert.ok(err);
    assert.ok(err.textContent.indexOf('firma') !== -1);
  });

  test('assessment form disables submit when no companies', async () => {
    let doc;
    withForm('assessment-form.view.js', formApp({ companies: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentForm.open(null, function () {}); });
    await flush();
    assert.equal(doc.getElementById('assessment-form-submit').disabled, true);
  });

  test('both forms close on Escape (source)', () => {
    assert.ok(readView('visit-form.view.js').includes('Escape'));
    assert.ok(readView('assessment-form.view.js').includes('Escape'));
  });

  test('both forms guard against double submit (source)', () => {
    ['visit-form.view.js', 'assessment-form.view.js'].forEach(function (f) {
      const code = readView(f);
      assert.ok(/submitBtn\.disabled\s*=\s*true/.test(code), f + ' must disable submit on handleSubmit');
    });
  });
});

// ══════════════════════════════════════════════
// Detail harness (assessment-detail summary + score polish)
// ══════════════════════════════════════════════

const DIM = { id: 'd-1', dimensionCode: 'A', dimensionName: 'Boyut A' };
const CRIT = { id: 'cr-1', criterionCode: 'A1', criterionName: 'Kriter 1', minScore: 1, maxScore: 5 };

function detailApp(opts) {
  opts = opts || {};
  const repoCalls = opts.repoCalls || [];
  const perms = opts.perms || ['assessments.view', 'assessments.edit'];
  const assessment = opts.assessment || { id: 'a-1', companyId: 'c-1', templateId: 't-1', assessmentStatus: 'in_progress', isArchived: false };
  const scores = opts.scores !== undefined ? opts.scores : [];
  const summary = opts.summary !== undefined ? opts.summary : { calculated: false, overall: {}, dimensions: [] };
  const dimensions = opts.dimensions !== undefined ? opts.dimensions : [DIM];
  const criteria = opts.criteria !== undefined ? opts.criteria : [CRIT];
  const mockMain = makeMockEl('main');
  return {
    State: { _s: { permissions: perms, currentRoute: 'assessments' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function (h) { repoCalls.push({ type: 'navigate', hash: h }); }, currentHash: function () { return 'assessments'; } },
    AssessmentTemplatesRepository: {
      listDimensions: function () { return Promise.resolve({ ok: true, items: dimensions }); },
      listCriteria: function () { return Promise.resolve({ ok: true, items: criteria }); },
    },
    AssessmentsRepository: {
      get: function (id) { return Promise.resolve({ ok: true, assessment: assessment }); },
      listScores: function () { return Promise.resolve({ ok: true, items: scores }); },
      upsertScore: function (id, body) { repoCalls.push({ type: 'scores.upsert', body }); return Promise.resolve({ ok: opts.upsertOk !== false, id: 's-1', error: opts.upsertOk === false ? 'Skor 1 ile 5 aralığında olmalıdır.' : undefined }); },
      deleteScore: function () { repoCalls.push({ type: 'scores.delete' }); return Promise.resolve({ ok: true }); },
      calculateSummary: function () { repoCalls.push({ type: 'summary.calc' }); return Promise.resolve({ ok: true, data: summary }); },
      getSummary: function () { repoCalls.push({ type: 'summary.get' }); return Promise.resolve({ ok: true, data: summary }); },
    },
    views: { Shell: { render: function (fn) { fn(mockMain); }, highlightNav: function () {} }, AssessmentForm: { open: function () {} } },
  };
}

function withDetail(kpyApp, cb) {
  const mockDocument = buildMockDocument();
  global.document = mockDocument;
  new Function('window', readView('assessment-detail.view.js'))({ KPYApp: kpyApp });
  return cb({ views: kpyApp.views, mockDocument });
}

const CALC = {
  calculated: true,
  overall: { overallScore: 75, maturityLevel: 'optimized', scoredDimensionsCount: 1, totalDimensionsCount: 1, completionRatio: 0.75 },
  dimensions: [{ dimensionId: 'd-1', dimensionCode: 'A', dimensionName: 'Boyut A', dimensionScore: 75, scoredCriteriaCount: 1, totalCriteriaCount: 1, completionRatio: 0.75 }],
  calculatedAt: '2026-07-10T12:00:00Z',
};
const CALC_NULL = {
  calculated: true,
  overall: { overallScore: null, maturityLevel: null, scoredDimensionsCount: 0, totalDimensionsCount: 1, completionRatio: 0 },
  dimensions: [{ dimensionId: 'd-1', dimensionCode: 'A', dimensionName: 'Boyut A', dimensionScore: null, scoredCriteriaCount: 0, totalCriteriaCount: 1, completionRatio: 0 }],
  calculatedAt: '2026-07-10T12:00:00Z',
};

describe('polish — summary states', () => {
  test('empty summary shows detailed guidance', async () => {
    let doc;
    withDetail(detailApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    const empty = doc.getElementById('assessment-summary-empty');
    assert.ok(empty);
    assert.ok(empty.textContent.indexOf('Özeti Hesapla') !== -1);
  });

  test('overall null shows "yeterli skor yok" message', async () => {
    let doc;
    withDetail(detailApp({ summary: CALC_NULL }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('assessment-summary-insufficient'));
  });

  test('maturity null renders "Henüz belirlenmedi"', async () => {
    let doc;
    withDetail(detailApp({ summary: CALC_NULL }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('summary-maturity').textContent, 'Henüz belirlenmedi');
  });

  test('completion ratio uses Turkish %NN format', async () => {
    let doc;
    withDetail(detailApp({ summary: CALC }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('summary-completion').textContent, '%75');
  });

  test('overall score rendered when present', async () => {
    let doc;
    withDetail(detailApp({ summary: CALC }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('summary-overall-score').textContent, '75');
  });

  test('insufficient message uses role=status', async () => {
    let doc;
    withDetail(detailApp({ summary: CALC_NULL }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('assessment-summary-insufficient').getAttribute('role'), 'status');
  });
});

describe('polish — calculate button', () => {
  test('field_expert sees calculate button', async () => {
    let doc;
    withDetail(detailApp({ perms: ['assessments.view', 'assessments.edit'] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('btn-calculate-summary'));
  });

  test('viewer does not see calculate button', async () => {
    let doc;
    withDetail(detailApp({ perms: ['assessments.view'] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('btn-calculate-summary'), null);
  });

  test('archived assessment hides calculate button', async () => {
    let doc;
    withDetail(detailApp({ assessment: { id: 'a-1', templateId: 't-1', assessmentStatus: 'archived', isArchived: true } }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('btn-calculate-summary'), null);
  });

  test('calculate sets aria-busy while running', async () => {
    let doc;
    withDetail(detailApp({ summary: CALC }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    const btn = doc.getElementById('btn-calculate-summary');
    fire(btn, 'click');
    // İşlem başlar başlamaz aria-busy=true olur (async bitmeden önce senkron set edilir).
    assert.equal(btn.getAttribute('aria-busy'), 'true');
    await flush();
    assert.equal(btn.getAttribute('aria-busy'), 'false');
  });
});

describe('polish — score input', () => {
  test('score select shows "Puan seç" placeholder', async () => {
    let doc;
    withDetail(detailApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(readView('assessment-detail.view.js').includes('Puan seç'));
    assert.ok(doc.getElementById('score-input-cr-1'));
  });

  test('score select has aria-label bound to criterion', async () => {
    let doc;
    withDetail(detailApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    const sel = doc.getElementById('score-input-cr-1');
    const aria = sel.getAttribute('aria-label') || '';
    assert.ok(aria.indexOf('A1') !== -1 || aria.indexOf('Kriter 1') !== -1, 'aria-label must reference criterion');
  });

  test('dimension header shows scored count', async () => {
    let doc;
    withDetail(detailApp({ criteria: [CRIT, { id: 'cr-2', criterionCode: 'A2', criterionName: 'K2', minScore: 1, maxScore: 5 }], scores: [{ criterionId: 'cr-1', numericScore: 4 }] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    const prog = doc.getElementById('dim-progress-d-1');
    assert.ok(prog);
    assert.equal(prog.textContent, '1/2 kriter puanlandı');
  });

  test('saving a score updates dimension progress', async () => {
    let doc;
    withDetail(detailApp({ criteria: [CRIT, { id: 'cr-2', criterionCode: 'A2', criterionName: 'K2', minScore: 1, maxScore: 5 }] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('dim-progress-d-1').textContent, '0/2 kriter puanlandı');
    doc.getElementById('score-input-cr-1').value = '4';
    fire(doc.getElementById('save-score-cr-1'), 'click');
    await flush();
    assert.equal(doc.getElementById('dim-progress-d-1').textContent, '1/2 kriter puanlandı');
  });

  test('save shows success status message (role=status)', async () => {
    let doc;
    withDetail(detailApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    doc.getElementById('score-input-cr-1').value = '4';
    fire(doc.getElementById('save-score-cr-1'), 'click');
    await flush();
    const msg = doc.getElementById('score-msg-cr-1');
    assert.ok(msg);
    assert.equal(msg.getAttribute('role'), 'status');
    assert.equal(msg.textContent, 'Kaydedildi');
  });

  test('save error shows alert message (role=alert)', async () => {
    let doc;
    withDetail(detailApp({ upsertOk: false }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    doc.getElementById('score-input-cr-1').value = '4';
    fire(doc.getElementById('save-score-cr-1'), 'click');
    await flush();
    const msg = doc.getElementById('score-msg-cr-1');
    assert.ok(msg);
    assert.equal(msg.getAttribute('role'), 'alert');
  });

  test('viewer sees disabled inputs and no save button', async () => {
    let doc;
    withDetail(detailApp({ perms: ['assessments.view'] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('score-input-cr-1').disabled, true);
    assert.equal(doc.getElementById('save-score-cr-1'), null);
  });

  test('archived assessment disables score inputs', async () => {
    let doc;
    withDetail(detailApp({ assessment: { id: 'a-1', templateId: 't-1', assessmentStatus: 'archived', isArchived: true } }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('score-input-cr-1').disabled, true);
    assert.ok(doc.getElementById('assessment-scores-readonly-note'));
  });
});

// ══════════════════════════════════════════════
// Security regression (all frontend JS scanned)
// ══════════════════════════════════════════════

describe('polish — security regression', () => {
  test('no DATABASE_URL in frontend JS', () => { assert.ok(!ALL_JS.includes('DATABASE_URL')); });
  test('no SESSION_SECRET in frontend JS', () => { assert.ok(!ALL_JS.includes('SESSION_SECRET')); });
  test('no kpyDesktop / Electron references', () => {
    assert.ok(!ALL_JS.includes('kpyDesktop'));
    assert.ok(!ALL_JS.includes("require('electron')"));
    assert.ok(!ALL_JS.includes('ipcRenderer'));
  });
  test('no token written to storage', () => {
    assert.ok(!/localStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/.test(ALL_JS));
    assert.ok(!/sessionStorage\s*\.\s*setItem\s*\([^)]*[Tt]oken/.test(ALL_JS));
  });
  test('no password/hash/salt rendered via textContent', () => {
    assert.ok(!/textContent\s*=\s*[^;]*(?:password|passwordHash|\.salt)/i.test(ALL_JS));
  });
  test('no console.log of password/token', () => {
    assert.ok(!/console\.log\s*\([^)]*(?:password|token)/i.test(ALL_JS));
  });
  test('new views do not interpolate data into innerHTML', () => {
    ['visits.view.js', 'visit-form.view.js', 'visit-detail.view.js', 'assessments.view.js', 'assessment-form.view.js', 'assessment-detail.view.js'].forEach(function (f) {
      const code = readView(f);
      assert.ok(!(/innerHTML\s*=\s*[^;']*(?:visit\.|assessment\.|company|\.notes|overall\.|data\.)/i.test(code)), f + ' must not interpolate data into innerHTML');
    });
  });
  test('views delegate mutations through repositories (no direct fetch)', () => {
    ['visits.view.js', 'assessment-detail.view.js', 'assessment-form.view.js'].forEach(function (f) {
      assert.ok(!/\bfetch\s*\(/.test(readView(f)), f + ' must not call fetch directly');
    });
  });
});

// ══════════════════════════════════════════════
// Router integrity + exports + artifacts
// ══════════════════════════════════════════════

describe('polish — router & exports', () => {
  function routerCheck(hash, route) {
    const dispatched = [];
    const app = {
      State: { _s: { authStatus: 'authenticated', currentUser: { mustChangePassword: false }, requiresFirstAdmin: false, currentRoute: null }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
      Router: {},
    };
    const code = readFileSync(path.join(CORE_DIR, 'router.js'), 'utf8');
    new Function('window', code)({ KPYApp: app, location: { hash }, addEventListener: function () {} });
    app.Router.register(route, function () { dispatched.push(route); });
    app.Router.register('404', function () { dispatched.push('404'); });
    app.Router.dispatch();
    return dispatched;
  }

  test('visits/:id still routes to visits', () => {
    const d = routerCheck('#/visits/uuid-1', 'visits');
    assert.ok(d.includes('visits') && !d.includes('404'));
  });

  test('assessments/:id still routes to assessments', () => {
    const d = routerCheck('#/assessments/uuid-1', 'assessments');
    assert.ok(d.includes('assessments') && !d.includes('404'));
  });

  test('all new views export their render/open API', () => {
    const map = {
      'visits.view.js': ['Visits', 'render'],
      'visit-form.view.js': ['VisitForm', 'open'],
      'visit-detail.view.js': ['VisitDetail', 'render'],
      'assessments.view.js': ['Assessments', 'render'],
      'assessment-form.view.js': ['AssessmentForm', 'open'],
      'assessment-detail.view.js': ['AssessmentDetail', 'render'],
    };
    Object.keys(map).forEach(function (f) {
      const app = { KPYApp: { views: {}, State: { get: function () { return []; }, set: function () {} } } };
      new Function('window', readView(f))(app);
      const [view, method] = map[f];
      assert.equal(typeof app.KPYApp.views[view][method], 'function', f + ' must export ' + view + '.' + method);
    });
  });

  test('WEB_08F_RESULT.md exists', () => {
    assert.ok(existsSync(path.join(ROOT, 'WEB_08F_RESULT.md')), 'WEB_08F_RESULT.md must exist');
  });

  test('MANUAL_QA_CHECKLIST.md exists', () => {
    assert.ok(existsSync(path.join(ROOT, 'MANUAL_QA_CHECKLIST.md')), 'MANUAL_QA_CHECKLIST.md must exist');
  });
});
