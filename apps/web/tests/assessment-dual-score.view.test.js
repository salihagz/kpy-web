'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-dual-score.view.js'), 'utf8');
const REPO_SRC = readFileSync(path.join(REPO_DIR, 'dual-score.repository.js'), 'utf8');

function buildMockDocument() {
  const ids = {};
  function register(n) { if (!n) return; if (n.id) ids[n.id] = n; (n._children || []).forEach(register); }
  function unregister(n) { if (!n) return; if (n.id && ids[n.id] === n) delete ids[n.id]; (n._children || []).forEach(unregister); }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(), _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '',
      setAttribute: function (k, v) { this._attrs[k] = String(v); }, getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      appendChild: function (c) { this._children.push(c); register(c); return c; },
      removeChild: function (c) { const i = this._children.indexOf(c); if (i >= 0) { this._children.splice(i, 1); unregister(c); } return c; },
      addEventListener: function () {}, remove: function () {},
    };
    Object.defineProperty(el, 'firstChild', { get: function () { return this._children[0] || null; } });
    return el;
  }
  return { createElement: function (t) { return makeEl(t); }, getElementById: function (id) { return ids[id] || null; }, body: makeEl('body'), _ids: ids };
}
function collectText(n) { if (!n) return ''; let t = n.textContent || ''; (n._children || []).forEach(function (c) { t += ' ' + collectText(c); }); return t; }
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 6); i++) await tick(); }

function sampleData(overrides) {
  return Object.assign({
    scoreOutOf100: 72, scoreOutOf5: 3.6, maturityLevel: 'Yönetilen',
    criteriaCompletion: { scored: 40, total: 40, percentage: 100 },
    dimensionCompletion: { scored: 8, total: 8, percentage: 100 },
    openEndedCompletion: { total: 20, answered: 20, required: 10, requiredAnswered: 10, percentage: 100, requiredPercentage: 100 },
    topStrengths: [{ dimensionCode: 'A', dimensionName: 'Strateji', dimensionScore: 90 }],
    topDevelopmentAreas: [{ dimensionCode: 'H', dimensionName: 'Risk', dimensionScore: 45 }],
    previousComparison: { previousScoreOutOf100: 66, deltaOutOf100: 6, direction: 'up' },
    benchmarkSummary: { basis: 'self', hasPrevious: true, note: 'Kıyaslama yalnızca bu firmanın önceki dönem skoruna göredir.' },
    warnings: [],
  }, overrides || {});
}
function respond(opt, def) { if (opt === undefined) return Promise.resolve(def); if (typeof opt === 'function') return Promise.resolve(opt()); if (opt && opt.then) return opt; return Promise.resolve(opt); }

function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument(); global.document = doc;
  const calls = [];
  const repo = { get: function (id) { calls.push({ id }); return respond(opts.get, { ok: true, data: opts.data || sampleData() }); } };
  const win = { KPYApp: { DualScoreRepository: repo, views: {} } };
  new Function('window', VIEW_SRC)(win);
  const container = doc.createElement('div'); container.id = 'ds-host';
  const inst = win.KPYApp.views.AssessmentDualScore.mount(container, opts.assessment || { id: 'a-1' });
  return { doc, repo, calls, container, inst };
}
function byId(ctx, id) { return ctx.doc.getElementById(id); }
async function loaded(opts) { const ctx = build(opts); await flush(); return ctx; }

describe('dual-score repository', () => {
  test('1. get GET url', async () => { const calls = []; const spy = { get: function (u) { calls.push(u); return Promise.resolve({ ok: true }); } }; const w = { KPYApp: { ApiClient: spy } }; new Function('window', REPO_SRC)(w); await w.KPYApp.DualScoreRepository.get('a-1'); assert.equal(calls[0], '/assessments/a-1/dual-score'); });
  test('2. no fetch; encodeURIComponent', () => { assert.ok(!/\bfetch\s*\(/.test(REPO_SRC)); assert.match(REPO_SRC, /encodeURIComponent/); });
});

describe('dual-score view', () => {
  test('3. heading', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'dual-score-heading').textContent, /Kurumsal Performans Derecesi/); });
  test('4. loads on mount', async () => { const ctx = await loaded({}); assert.equal(ctx.calls.length, 1); });
  test('5. shows 100 and 5 scores', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'dual-score-100').textContent, '72'); assert.equal(byId(ctx, 'dual-score-5').textContent, '3.6'); });
  test('6. shows maturity level', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'dual-score-maturity').textContent, 'Yönetilen'); });
  test('7. completion percentages', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'dual-score-completion')), /Kriter tamamlanma: %100/); assert.match(collectText(byId(ctx, 'dual-score-completion')), /Zorunlu soru tamamlanma: %100/); });
  test('8. top strengths + development', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'dual-score-strengths')), /Strateji/); assert.match(collectText(byId(ctx, 'dual-score-development')), /Risk/); });
  test('9. previous comparison with delta', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'dual-score-previous').textContent, /6 puan/); });
  test('10. no previous → veri yok', async () => { const ctx = await loaded({ data: sampleData({ previousComparison: null }) }); assert.match(byId(ctx, 'dual-score-previous').textContent, /veri yok/i); });
  test('11. benchmark note is self-basis', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'dual-score-benchmark').textContent, /önceki dönem/); });
  test('12. null score shows Veri Yok not NaN', async () => { const ctx = await loaded({ data: sampleData({ scoreOutOf100: null, scoreOutOf5: null, maturityLevel: null }) }); assert.equal(byId(ctx, 'dual-score-100').textContent, 'Veri Yok'); assert.ok(!/NaN/.test(collectText(ctx.container))); });
  test('13. warnings rendered', async () => { const ctx = await loaded({ data: sampleData({ warnings: [{ code: 'X', message: 'Eksik veri' }] }) }); assert.match(collectText(byId(ctx, 'dual-score-warnings')), /Eksik veri/); });
  test('14. destroy prevents stale render', async () => {
    let resolve; const ctx = build({ get: () => new Promise((r) => { resolve = r; }) });
    ctx.inst.destroy(); resolve({ ok: true, data: sampleData() }); await flush();
    assert.equal(byId(ctx, 'dual-score-100'), null);
  });
  test('15. no innerHTML/eval in source', () => { assert.ok(!/innerHTML/.test(VIEW_SRC)); assert.ok(!/\beval\s*\(/.test(VIEW_SRC)); assert.ok(!/new Function/.test(VIEW_SRC)); });
});
