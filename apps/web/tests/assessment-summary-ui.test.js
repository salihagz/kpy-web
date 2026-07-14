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

const VIEWER = ['assessments.view'];
const EXPERT = ['assessments.view', 'assessments.edit'];

const DIM = { id: 'd-1', dimensionCode: 'A', dimensionName: 'Boyut A' };
const CRIT = { id: 'cr-1', criterionCode: 'A1', criterionName: 'Kriter 1', questionText: 'Soru?', minScore: 1, maxScore: 5, isActive: true };

const CALC_SUMMARY = {
  calculated: true,
  overall: { overallScore: 75, maturityLevel: 'optimized', scoredDimensionsCount: 1, totalDimensionsCount: 1, completionRatio: 1 },
  dimensions: [{ dimensionId: 'd-1', dimensionCode: 'A', dimensionName: 'Boyut A', dimensionScore: 75, scoredCriteriaCount: 1, totalCriteriaCount: 1, completionRatio: 1 }],
  calculatedAt: '2026-07-10T12:00:00Z',
};
const EMPTY_SUMMARY = { calculated: false, overall: {}, dimensions: [] };

function buildApp(opts) {
  opts = opts || {};
  const perms = opts.perms || EXPERT;
  const repoCalls = opts.repoCalls || [];
  const assessment = opts.assessment || { id: 'a-1', companyId: 'c-1', templateId: 't-1', assessmentStatus: 'in_progress', isArchived: false };
  const scores = opts.scores !== undefined ? opts.scores : [{ criterionId: 'cr-1', numericScore: 4 }];
  const summary = opts.summary !== undefined ? opts.summary : EMPTY_SUMMARY;
  const mockMain = makeMockEl('main');

  return {
    State: { _s: { permissions: perms, currentRoute: 'assessments' }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    Router: { navigate: function (h) { repoCalls.push({ type: 'navigate', hash: h }); }, currentHash: function () { return 'assessments'; } },
    AssessmentTemplatesRepository: {
      listDimensions: function (tid, f) { repoCalls.push({ type: 'dimensions.list', tid }); return Promise.resolve({ ok: true, items: opts.dimensions !== undefined ? opts.dimensions : [DIM] }); },
      listCriteria: function (did, f) { repoCalls.push({ type: 'criteria.list', did }); return Promise.resolve({ ok: true, items: opts.criteria !== undefined ? opts.criteria : [CRIT] }); },
    },
    AssessmentsRepository: {
      get: function (id) { repoCalls.push({ type: 'assessments.get', id }); return Promise.resolve({ ok: true, assessment: assessment }); },
      listScores: function (id) { repoCalls.push({ type: 'scores.list', id }); return Promise.resolve({ ok: true, items: scores }); },
      upsertScore: function (id, body) { repoCalls.push({ type: 'scores.upsert', id, body }); return Promise.resolve({ ok: true, id: 's-1' }); },
      deleteScore: function (id, cid) { repoCalls.push({ type: 'scores.delete', id, cid }); return Promise.resolve({ ok: true }); },
      calculateSummary: function (id) { repoCalls.push({ type: 'summary.calc', id }); return Promise.resolve({ ok: true, success: true, data: CALC_SUMMARY }); },
      getSummary: function (id) { repoCalls.push({ type: 'summary.get', id }); return Promise.resolve({ ok: true, success: true, data: summary }); },
    },
    views: {
      Shell: { render: function (fn) { fn(mockMain); }, highlightNav: function () {} },
      AssessmentForm: { open: function () {} },
    },
  };
}

function withDetail(kpyApp, cb) {
  const mockDocument = buildMockDocument();
  global.document = mockDocument;
  new Function('window', readView('assessment-detail.view.js'))({ KPYApp: kpyApp });
  return cb({ views: kpyApp.views, mockDocument });
}

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 8); i++) await tick(); }

// ══════════════════════════════════════════════
// Score input section
// ══════════════════════════════════════════════

describe('assessment-detail — score input', () => {
  test('loads dimensions + criteria + existing scores', async () => {
    const repoCalls = [];
    withDetail(buildApp({ repoCalls }), ({ views }) => { views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(repoCalls.some(c => c.type === 'scores.list'));
    assert.ok(repoCalls.some(c => c.type === 'dimensions.list'));
    assert.ok(repoCalls.some(c => c.type === 'criteria.list'));
  });

  test('renders a score input per criterion', async () => {
    let doc;
    withDetail(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('score-input-cr-1'));
  });

  test('existing score prefills the input', async () => {
    let doc;
    withDetail(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('score-input-cr-1').value, '4');
  });

  test('field_expert can save (upsertScore called)', async () => {
    const repoCalls = [];
    let doc;
    withDetail(buildApp({ repoCalls }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    const sel = doc.getElementById('score-input-cr-1');
    sel.value = '5';
    fire(doc.getElementById('save-score-cr-1'), 'click');
    await tick();
    const call = repoCalls.find(c => c.type === 'scores.upsert');
    assert.ok(call);
    assert.equal(call.body.numericScore, 5);
    assert.equal(call.body.criterionId, 'cr-1');
  });

  test('admin can save (edit permission)', async () => {
    const repoCalls = [];
    let doc;
    withDetail(buildApp({ repoCalls, perms: ['assessments.view', 'assessments.edit', 'assessments.manage'] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    doc.getElementById('score-input-cr-1').value = '3';
    fire(doc.getElementById('save-score-cr-1'), 'click');
    await tick();
    assert.ok(repoCalls.some(c => c.type === 'scores.upsert'));
  });

  test('clear button deletes the score', async () => {
    const repoCalls = [];
    let doc;
    withDetail(buildApp({ repoCalls }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    fire(doc.getElementById('clear-score-cr-1'), 'click');
    await tick();
    assert.ok(repoCalls.some(c => c.type === 'scores.delete' && c.cid === 'cr-1'));
  });

  test('viewer sees disabled inputs and no save button', async () => {
    let doc;
    withDetail(buildApp({ perms: VIEWER }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('score-input-cr-1').disabled, true);
    assert.equal(doc.getElementById('save-score-cr-1'), null);
  });

  test('archived assessment disables inputs', async () => {
    let doc;
    withDetail(buildApp({ assessment: { id: 'a-1', templateId: 't-1', assessmentStatus: 'archived', isArchived: true } }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('score-input-cr-1').disabled, true);
    assert.ok(doc.getElementById('assessment-scores-readonly-note'));
  });

  test('only active criteria are requested (no includeInactive)', () => {
    const code = readView('assessment-detail.view.js');
    assert.ok(!code.includes('includeInactive'), 'Detail must not request inactive criteria');
  });

  test('empty state when template has no dimensions', async () => {
    let doc;
    withDetail(buildApp({ dimensions: [] }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('assessment-scores-empty'));
  });
});

// ══════════════════════════════════════════════
// Summary section
// ══════════════════════════════════════════════

describe('assessment-detail — summary', () => {
  test('getSummary is called on load', async () => {
    const repoCalls = [];
    withDetail(buildApp({ repoCalls }), ({ views }) => { views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(repoCalls.some(c => c.type === 'summary.get'));
  });

  test('empty state when not calculated', async () => {
    let doc;
    withDetail(buildApp({ summary: EMPTY_SUMMARY }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('assessment-summary-empty'));
  });

  test('calculate button visible for field_expert', async () => {
    let doc;
    withDetail(buildApp({ perms: EXPERT }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('btn-calculate-summary'));
  });

  test('calculate button hidden for viewer', async () => {
    let doc;
    withDetail(buildApp({ perms: VIEWER }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('btn-calculate-summary'), null);
  });

  test('calculate button hidden when archived', async () => {
    let doc;
    withDetail(buildApp({ assessment: { id: 'a-1', templateId: 't-1', assessmentStatus: 'archived', isArchived: true } }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('btn-calculate-summary'), null);
  });

  test('clicking calculate calls calculateSummary then getSummary', async () => {
    const repoCalls = [];
    let doc;
    withDetail(buildApp({ repoCalls }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    fire(doc.getElementById('btn-calculate-summary'), 'click');
    await flush();
    assert.ok(repoCalls.some(c => c.type === 'summary.calc'));
    // getSummary called at least twice: initial load + after calculate.
    assert.ok(repoCalls.filter(c => c.type === 'summary.get').length >= 2);
  });

  test('renders overall score after calculation', async () => {
    let doc;
    withDetail(buildApp({ summary: CALC_SUMMARY }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('summary-overall-score').textContent, '75');
  });

  test('maturity rendered in Turkish', async () => {
    let doc;
    withDetail(buildApp({ summary: CALC_SUMMARY }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('summary-maturity').textContent, 'Optimize');
  });

  test('completion ratio rendered as percentage', async () => {
    let doc;
    withDetail(buildApp({ summary: CALC_SUMMARY }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.equal(doc.getElementById('summary-completion').textContent, '%100');
  });

  test('dimension scores rendered in a table', async () => {
    let doc;
    withDetail(buildApp({ summary: CALC_SUMMARY }), ({ views, mockDocument }) => { doc = mockDocument; views.AssessmentDetail.render('a-1'); });
    await flush();
    assert.ok(doc.getElementById('assessment-summary-table'));
  });

  test('all Turkish maturity labels present in source', () => {
    const code = readView('assessment-detail.view.js');
    ['Başlangıç', 'Gelişen', 'Yönetilen', 'Optimize', 'Lider'].forEach(function (lbl) {
      assert.ok(code.includes(lbl), 'must include maturity label ' + lbl);
    });
  });

  test('maturity keys mapped (initial/developing/managed/optimized/leading)', () => {
    const code = readView('assessment-detail.view.js');
    ['initial', 'developing', 'managed', 'optimized', 'leading'].forEach(function (k) {
      assert.ok(code.includes(k), 'must map ' + k);
    });
  });

  test('summary section uses calculateSummary + getSummary (source)', () => {
    const code = readView('assessment-detail.view.js');
    assert.ok(code.includes('calculateSummary'));
    assert.ok(code.includes('getSummary'));
  });

  test('no innerHTML data interpolation in detail view', () => {
    const code = readView('assessment-detail.view.js');
    assert.ok(!(/innerHTML\s*=\s*[^;']*(?:overall\.|data\.|\.maturityLevel|dimensionScore)/i.test(code)));
  });
});
