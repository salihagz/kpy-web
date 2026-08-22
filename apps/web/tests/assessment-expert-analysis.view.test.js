'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-expert-analysis.view.js'), 'utf8');
const REPO_SRC = readFileSync(path.join(REPO_DIR, 'expert-analysis.repository.js'), 'utf8');

// ── Mock DOM ────────────────────────────────────────────────────────────────
function buildMockDocument() {
  const ids = {};
  function register(n) { if (!n) return; if (n.id) ids[n.id] = n; (n._children || []).forEach(register); }
  function unregister(n) { if (!n) return; if (n.id && ids[n.id] === n) delete ids[n.id]; (n._children || []).forEach(unregister); }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(), _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '', type: '', disabled: false,
      setAttribute: function (k, v) { this._attrs[k] = String(v); }, getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      appendChild: function (c) { this._children.push(c); register(c); return c; },
      insertBefore: function (n, r) { const i = this._children.indexOf(r); if (i >= 0) this._children.splice(i, 0, n); else this._children.push(n); register(n); return n; },
      removeChild: function (c) { const i = this._children.indexOf(c); if (i >= 0) { this._children.splice(i, 1); unregister(c); } return c; },
      addEventListener: function (t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      querySelector: function () { return null; }, querySelectorAll: function () { return []; }, remove: function () {}, focus: function () {},
    };
    Object.defineProperty(el, 'firstChild', { get: function () { return this._children[0] || null; } });
    return el;
  }
  return { createElement: function (t) { return makeEl(t); }, getElementById: function (id) { return ids[id] || null; }, body: makeEl('body'), _ids: ids };
}
function fire(el, type) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el }); }); }
function collectText(n) { if (!n) return ''; let t = n.textContent || ''; (n._children || []).forEach(function (c) { t += ' ' + collectText(c); }); return t; }
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 8); i++) await tick(); }

const VIEWER = ['assessments.view'];
const EXPERT = ['assessments.view', 'assessments.edit'];

function sampleOutput() {
  return {
    schemaVersion: '1.0', analysisType: 'detailed_performance',
    executiveSummary: 'Genel skor 72/100.',
    overallAssessment: { scoreOutOf100: 72, scoreOutOf5: 3.6, maturityLevel: 'Yönetilen', confidenceLevel: 'high', dataCompleteness: 100 },
    keyFindings: ['Bulgu 1'], strengths: [{ title: 'A güçlü', detail: 'iyi', dimensionCode: 'A', score: 90 }],
    developmentAreas: [{ title: 'F zayıf', detail: 'gelişmeli', dimensionCode: 'F', score: 40 }],
    contradictions: [{ title: 'B çelişki', detail: 'yüksek skor sorun', dimensionCode: 'B', numericScore: 80 }],
    rootCauses: [{ title: 'Kök', detail: 'neden', dimensionCode: 'F' }],
    risks: [{ title: 'Risk 1', severity: 'high', detail: 'ciddi' }],
    quickWins: [{ title: 'Hızlı', detail: 'kazanım', dimensionCode: 'F' }],
    priorityActions: [{ title: 'Aksiyon 1', priority: 1, responsibleRole: 'Yönetici', timeframe: 'short', kpi: '+10', dependency: 'x', expectedBenefit: 'iyileşme', rationale: 'r', relatedDimensionCodes: ['F'] }],
    roadmap: { thirtyDays: [{ order: 1, action: '30g iş', dimensionCode: 'F' }], ninetyDays: [], sixMonths: [], twelveMonths: [{ order: 1, action: 'olgunlaş', dimensionCode: null }] },
    supportNeeds: [{ title: 'Destek', detail: 'd' }],
    recommendedKpis: [{ name: 'KPI 1', dimensionCode: 'F', target: '60' }],
    questionsForManagement: ['Soru 1?'], dataQualityWarnings: [{ code: 'X', message: 'uyarı' }],
    limitations: ['Sınır 1'], humanReviewNotes: '', disclaimer: 'İnsan onayı gerekir.',
  };
}
function completedRun(id) {
  return { id: id || 'run-1', assessmentId: 'a-1', analysisType: 'detailed_performance', provider: 'mock', status: 'completed', createdAt: '2026-07-16T10:00:00Z', output: sampleOutput(), steps: [
    { agentCode: 'data_quality', status: 'completed', displayOrder: 0 }, { agentCode: 'performance', status: 'completed', displayOrder: 1 },
    { agentCode: 'root_cause', status: 'completed', displayOrder: 2 }, { agentCode: 'risk_priority', status: 'completed', displayOrder: 3 },
    { agentCode: 'improvement_roadmap', status: 'completed', displayOrder: 4 }, { agentCode: 'report_synthesis', status: 'completed', displayOrder: 5 },
  ] };
}
function respond(opt, def) { if (opt === undefined) return Promise.resolve(def); if (typeof opt === 'function') { const r = opt(); return (r && typeof r.then === 'function') ? r : Promise.resolve(r); } if (opt && typeof opt.then === 'function') return opt; return Promise.resolve(opt); }

function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument(); global.document = doc;
  const calls = [];
  const repo = {
    list: function (id) { calls.push({ m: 'list', id }); return respond(opts.list, { ok: true, items: opts.items || [] }); },
    get: function (id, runId) { calls.push({ m: 'get', id, runId }); return respond(opts.get, { ok: true, run: completedRun(runId) }); },
    create: function (id, type, instr) { calls.push({ m: 'create', id, type, instr }); return respond(opts.create, { ok: true, run: completedRun('run-new') }); },
    createReport: function (id, runId) { calls.push({ m: 'createReport', id, runId }); return respond(opts.createReport, { ok: true, report: { id: 'rep-1', output: { schemaVersion: '2.0', sections: [] } } }); },
  };
  const state = { permissions: opts.perms || EXPERT, aiProvider: opts.aiProvider || 'mock' };
  const win = { KPYApp: { State: { _s: state, get: function (k) { return this._s[k]; } }, ExpertAnalysisRepository: repo, views: {} } };
  new Function('window', VIEW_SRC)(win);
  const container = doc.createElement('div'); container.id = 'exp-host';
  const inst = win.KPYApp.views.AssessmentExpertAnalysis.mount(container, opts.assessment || { id: 'a-1', isArchived: false });
  return { doc, repo, calls, container, inst };
}
function byId(ctx, id) { return ctx.doc.getElementById(id); }
async function loaded(opts) { const ctx = build(opts); await flush(); return ctx; }

// ── Repository ──────────────────────────────────────────────────────────────
describe('expert-analysis repository', () => {
  function makeApiSpy() { const calls = []; return { calls, get: function (u) { calls.push({ method: 'GET', url: u }); return Promise.resolve({ ok: true }); }, post: function (u, b, o) { calls.push({ method: 'POST', url: u, body: b, options: o }); return Promise.resolve({ ok: true }); } }; }
  function loadRepo(spy) { const w = { KPYApp: { ApiClient: spy } }; new Function('window', REPO_SRC)(w); return w.KPYApp.ExpertAnalysisRepository; }
  test('1. list GET url', async () => { const s = makeApiSpy(); await loadRepo(s).list('a-1'); assert.equal(s.calls[0].url, '/assessments/a-1/expert-analyses'); });
  test('2. get GET url', async () => { const s = makeApiSpy(); await loadRepo(s).get('a-1', 'r-1'); assert.equal(s.calls[0].url, '/assessments/a-1/expert-analyses/r-1'); });
  test('3. create POST body only analysisType', async () => { const s = makeApiSpy(); await loadRepo(s).create('a-1', 'risk'); assert.equal(s.calls[0].method, 'POST'); assert.deepEqual(Object.keys(s.calls[0].body), ['analysisType']); });
  test('4. create includes userInstruction when provided', async () => { const s = makeApiSpy(); await loadRepo(s).create('a-1', 'risk', 'talimat'); assert.equal(s.calls[0].body.userInstruction, 'talimat'); });
  test('5. create omits empty instruction', async () => { const s = makeApiSpy(); await loadRepo(s).create('a-1', 'risk', '   '); assert.ok(!('userInstruction' in s.calls[0].body)); });
  test('6. create uses longer timeout', async () => { const s = makeApiSpy(); await loadRepo(s).create('a-1', 'risk'); assert.ok(s.calls[0].options && s.calls[0].options.timeoutMs >= 60000); });
  test('7. createReport POST url', async () => { const s = makeApiSpy(); await loadRepo(s).createReport('a-1', 'r-1'); assert.equal(s.calls[0].url, '/assessments/a-1/expert-analyses/r-1/create-report'); });
  test('8. no fetch, uses encodeURIComponent', () => { assert.ok(!/\bfetch\s*\(/.test(REPO_SRC)); assert.match(REPO_SRC, /encodeURIComponent/); });
  test('9. repo never sends provider/apiKey/prompt/snapshot keys', () => { assert.ok(!/apiKey|provider:|prompt:|snapshot|modelName/.test(REPO_SRC)); });
});

// ── View ────────────────────────────────────────────────────────────────────
describe('expert-analysis view', () => {
  test('10. heading + subtitle', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'expert-heading').textContent, /AI Uzman Analizi/); });
  test('11. loads history on mount', async () => { const ctx = await loaded({}); assert.ok(ctx.calls.some((c) => c.m === 'list')); });
  test('12. editor sees controls (type select + run button)', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(byId(ctx, 'expert-analysis-type')); assert.ok(byId(ctx, 'expert-run-btn')); });
  test('13. viewer has no run controls', async () => { const ctx = await loaded({ perms: VIEWER }); assert.equal(byId(ctx, 'expert-run-btn'), null); });
  test('14. archived assessment: no run controls', async () => { const ctx = await loaded({ perms: EXPERT, assessment: { id: 'a-1', isArchived: true } }); assert.equal(byId(ctx, 'expert-run-btn'), null); });
  test('15. 6 analysis types offered', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'expert-analysis-type')._children.length, 6); });
  test('16. provider label mock → Demo Motoru', async () => { const ctx = await loaded({ aiProvider: 'mock' }); assert.match(byId(ctx, 'expert-provider-note').textContent, /Demo Motoru/); });
  test('17. provider label anthropic → Claude', async () => { const ctx = await loaded({ aiProvider: 'anthropic' }); assert.match(byId(ctx, 'expert-provider-note').textContent, /Claude/); });
  test('18. run triggers create with selected type + instruction', async () => {
    const ctx = await loaded({}); byId(ctx, 'expert-analysis-type').value = 'risk'; byId(ctx, 'expert-instruction').value = 'öncelik';
    fire(byId(ctx, 'expert-run-btn'), 'click'); await flush();
    const c = ctx.calls.find((x) => x.m === 'create'); assert.ok(c); assert.equal(c.type, 'risk'); assert.equal(c.instr, 'öncelik');
  });
  test('19. loading message shown during run', async () => {
    let resolve; const ctx = await loaded({ create: () => new Promise((r) => { resolve = r; }) });
    fire(byId(ctx, 'expert-run-btn'), 'click'); await tick();
    assert.match(byId(ctx, 'expert-status').textContent, /birkaç dakika sürebilir/);
    resolve({ ok: true, run: completedRun('run-x') }); await flush();
  });
  test('20. single-click single-call (double click → one create)', async () => {
    let resolve; const ctx = await loaded({ create: () => new Promise((r) => { resolve = r; }) });
    fire(byId(ctx, 'expert-run-btn'), 'click'); fire(byId(ctx, 'expert-run-btn'), 'click'); await tick();
    assert.equal(ctx.calls.filter((c) => c.m === 'create').length, 1);
    resolve({ ok: true, run: completedRun('run-x') }); await flush();
  });
  test('21. result renders score line', async () => {
    const ctx = await loaded({}); fire(byId(ctx, 'expert-run-btn'), 'click'); await flush();
    assert.match(byId(ctx, 'expert-score-line').textContent, /72\/100/);
    assert.match(byId(ctx, 'expert-score-line').textContent, /Yönetilen/);
  });
  test('22. result renders contradictions section', async () => {
    const ctx = await loaded({}); fire(byId(ctx, 'expert-run-btn'), 'click'); await flush();
    assert.ok(byId(ctx, 'expert-contradictions'));
    assert.match(collectText(byId(ctx, 'expert-contradictions')), /B/);
  });
  test('23. steps rendered (6 agents)', async () => {
    const ctx = await loaded({}); fire(byId(ctx, 'expert-run-btn'), 'click'); await flush();
    assert.match(collectText(byId(ctx, 'expert-steps')), /Rapor Sentezi/);
  });
  test('24. history lists past runs', async () => {
    const ctx = await loaded({ items: [{ id: 'r-9', analysisType: 'risk', status: 'completed', createdAt: '2026-07-16T09:00:00Z' }] });
    assert.ok(byId(ctx, 'expert-history-item-r-9'));
  });
  test('25. selecting a past run fetches detail', async () => {
    const ctx = await loaded({ items: [{ id: 'r-9', analysisType: 'risk', status: 'completed', createdAt: '2026-07-16T09:00:00Z' }] });
    fire(byId(ctx, 'expert-history-item-r-9')._children[0], 'click'); await flush();
    assert.ok(ctx.calls.some((c) => c.m === 'get' && c.runId === 'r-9'));
  });
  test('26. create-report button after completed run; triggers createReport', async () => {
    const ctx = await loaded({}); fire(byId(ctx, 'expert-run-btn'), 'click'); await flush();
    const btn = byId(ctx, 'expert-create-report-btn'); assert.ok(btn);
    fire(btn, 'click'); await flush();
    assert.ok(ctx.calls.some((c) => c.m === 'createReport'));
  });
  test('27. safe error on failed create (no raw message)', async () => {
    const ctx = await loaded({ create: { ok: false, code: 'EXPERT_ANALYSIS_GENERATION_FAILED' } });
    fire(byId(ctx, 'expert-run-btn'), 'click'); await flush();
    assert.match(byId(ctx, 'expert-error').textContent, /tekrar deneyin/);
  });
  test('28. destroy() prevents stale render', async () => {
    let resolve; const ctx = await loaded({ create: () => new Promise((r) => { resolve = r; }) });
    fire(byId(ctx, 'expert-run-btn'), 'click'); ctx.inst.destroy();
    resolve({ ok: true, run: completedRun('run-late') }); await flush();
    assert.equal(byId(ctx, 'expert-output'), null);
  });
});

// ── Security (source scan) ────────────────────────────────────────────────────
describe('expert-analysis security', () => {
  test('29. no innerHTML/insertAdjacentHTML/document.write/eval/new Function in view', () => {
    assert.ok(!/innerHTML/.test(VIEW_SRC));
    assert.ok(!/insertAdjacentHTML/.test(VIEW_SRC));
    assert.ok(!/document\.write/.test(VIEW_SRC));
    assert.ok(!/\beval\s*\(/.test(VIEW_SRC));
    assert.ok(!/new Function/.test(VIEW_SRC));
  });
  test('30. no apiKey/prompt/snapshot leakage tokens in view', () => {
    assert.ok(!/apiKey|api_key|systemPrompt|inputSnapshot/.test(VIEW_SRC));
  });
});
