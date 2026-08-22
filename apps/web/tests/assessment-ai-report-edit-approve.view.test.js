'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-ai-report.view.js'), 'utf8');

// ── Mock DOM (firstChild/removeChild + id kaydı/temizliği) ──────────────────────
function buildMockDocument() {
  const ids = {};
  function register(node) { if (!node) return; if (node.id) ids[node.id] = node; (node._children || []).forEach(register); }
  function unregister(node) { if (!node) return; if (node.id && ids[node.id] === node) delete ids[node.id]; (node._children || []).forEach(unregister); }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(),
      _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '', type: '', disabled: false, readOnly: false, selected: false, htmlFor: '', _focused: false,
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      appendChild: function (c) { this._children.push(c); register(c); return c; },
      insertBefore: function (n, ref) { const i = this._children.indexOf(ref); if (i >= 0) this._children.splice(i, 0, n); else this._children.push(n); register(n); return n; },
      removeChild: function (c) { const i = this._children.indexOf(c); if (i >= 0) { this._children.splice(i, 1); unregister(c); } return c; },
      addEventListener: function (t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      remove: function () {}, focus: function () { this._focused = true; },
    };
    Object.defineProperty(el, 'firstChild', { get: function () { return this._children[0] || null; } });
    return el;
  }
  return { createElement: function (t) { return makeEl(t); }, getElementById: function (id) { return ids[id] || null; }, body: makeEl('body'), _ids: ids };
}
function fire(el, type) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: '' }); }); }
function fireKey(el, type, key) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: key }); }); }
function collectText(node) { if (!node) return ''; let t = node.textContent || ''; (node._children || []).forEach(function (c) { t += ' ' + collectText(c); }); return t; }
function findNode(node, pred) { if (!node) return null; if (pred(node)) return node; const k = node._children || []; for (let i = 0; i < k.length; i++) { const r = findNode(k[i], pred); if (r) return r; } return null; }

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 12); i++) await tick(); }

const VIEWER = ['assessments.view'];
const EXPERT = ['assessments.view', 'assessments.edit'];
const ADMIN = ['assessments.view', 'assessments.edit', 'assessments.manage'];

function baseOutput(over) {
  return Object.assign({
    schemaVersion: '1.0',
    executiveSummary: 'Firma yönetilen olgunluk seviyesindedir.',
    strengths: [{ title: 'Strateji güçlü', dimensionCode: 'STRATEGY', score: 78, evidence: 'Yüksek strateji puanı.' }],
    developmentAreas: [{ title: 'Veri zayıf', dimensionCode: 'DATA', score: 55, evidence: 'Düşük veri puanı.' }],
    risks: [{ title: 'Veri yönetişimi riski', severity: 'high', evidence: 'Düşük veri skoru.' }],
    priorityActions: [
      { priority: 1, title: 'Veri stratejisi', timeframe: 'short', rationale: 'DATA düşük.', relatedDimensionCodes: ['DATA'] },
      { priority: 2, title: 'Yetenek programı', timeframe: 'medium', rationale: 'PEOPLE düşük.', relatedDimensionCodes: ['PEOPLE'] },
    ],
    comparisonCommentary: 'Akran ortalamasının üzerinde.',
    shortTermRoadmap: [{ order: 1, action: 'Veri envanteri çıkar.' }],
    mediumTermRoadmap: [{ order: 1, action: 'Yönetişim çerçevesi kur.' }],
    dataQualityWarnings: [{ code: 'LIMITED_COMPARISON_DATA', message: 'Örneklem sınırlı.' }],
    confidenceLevel: 'medium',
    disclaimer: 'Bu rapor karar desteği amaçlıdır ve uzman onayı gerektirir.',
  }, over || {});
}
function makeReport(over) {
  var o = (over && over.output) || baseOutput();
  return Object.assign({
    id: 'r-1', assessmentId: 'a-1', version: 1, status: 'review', provider: 'anthropic',
    modelName: 'claude-sonnet-5', promptVersion: 'kpy-report-v1', confidenceLevel: 'medium',
    output: o, originalOutput: o, hasEditedOutput: false, errorMessage: null,
    generatedAt: '2026-07-15T10:00:00Z', approvedAt: null, generatedBy: 'u-1', approvedBy: null,
    createdAt: '2026-07-15T10:00:00Z', updatedAt: '2026-07-15T10:00:00Z',
  }, over || {});
}
function listItem(over) {
  const r = makeReport(over);
  return { id: r.id, assessmentId: r.assessmentId, version: r.version, status: r.status, provider: r.provider, modelName: r.modelName, promptVersion: r.promptVersion, confidenceLevel: r.confidenceLevel, generatedAt: r.generatedAt, approvedAt: r.approvedAt, generatedBy: r.generatedBy, approvedBy: r.approvedBy, createdAt: r.createdAt, updatedAt: r.updatedAt, hasEditedOutput: r.hasEditedOutput };
}
function respond(opt, def, args) {
  if (opt === undefined) return Promise.resolve(def);
  if (typeof opt === 'function') { const r = opt.apply(null, args); return (r && typeof r.then === 'function') ? r : Promise.resolve(r); }
  if (opt && typeof opt.then === 'function') return opt;
  return Promise.resolve(opt);
}

function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument();
  global.document = doc;
  const repoCalls = [];
  const items = opts.items !== undefined ? opts.items : [listItem(opts.reportOver)];
  const latestReport = opts.latest !== undefined ? opts.latest : makeReport(opts.reportOver);
  const reportsById = opts.reports || {};
  const repo = {
    generate: function (id) { repoCalls.push({ m: 'generate', id }); return respond(opts.generate, { ok: true, report: makeReport({ id: 'r-new' }) }, [id]); },
    list: function (id, o) { repoCalls.push({ m: 'list', id, o }); return respond(opts.list, { ok: true, items: items, total: items.length, limit: 50, offset: 0 }, [id, o]); },
    getLatest: function (id) { repoCalls.push({ m: 'getLatest', id }); const def = latestReport ? { ok: true, report: latestReport } : { ok: false, code: 'AI_REPORT_NOT_FOUND' }; return respond(opts.getLatest, def, [id]); },
    getById: function (id, rid) { repoCalls.push({ m: 'getById', id, rid }); return respond(opts.getById, { ok: true, report: reportsById[rid] || makeReport({ id: rid }) }, [id, rid]); },
    update: function (id, rid, output) { repoCalls.push({ m: 'update', id, rid, output }); return respond(opts.update, { ok: true, report: opts.updatedReport || makeReport({ hasEditedOutput: true, output: Object.assign(baseOutput(), { executiveSummary: 'DÜZENLENMİŞ ÖZET' }) }) }, [id, rid, output]); },
    approve: function (id, rid) { repoCalls.push({ m: 'approve', id, rid }); return respond(opts.approve, { ok: true, report: opts.approvedReport || makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z', hasEditedOutput: false }) }, [id, rid]); },
  };
  const win = { KPYApp: {
    State: { _s: { permissions: opts.perms || EXPERT }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    AiReportRepository: repo, views: {},
  } };
  new Function('window', VIEW_SRC)(win);
  const container = doc.createElement('div'); container.id = 'ai-host';
  const inst = win.KPYApp.views.AssessmentAiReport.mount(container, opts.assessment || { id: 'a-1', isArchived: false });
  return { doc, repo, repoCalls, win, container, inst };
}
function byId(ctx, id) { return ctx.doc.getElementById(id); }
async function loaded(opts) { const ctx = build(opts); await flush(); return ctx; }
async function inEdit(opts) { const ctx = await loaded(opts); fire(byId(ctx, 'ai-report-edit-btn'), 'click'); await flush(); return ctx; }

// ════════════════════════════════════════════════════════════════════════════
// Edit görünürlüğü
// ════════════════════════════════════════════════════════════════════════════
describe('edit — buton görünürlüğü', () => {
  test('15. Review + edit izni → edit butonu', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(byId(ctx, 'ai-report-edit-btn')); });
  test('16. Viewer edit butonu görmez', async () => { const ctx = await loaded({ perms: VIEWER }); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); });
  test('17. Approved edit butonu yok', async () => { const ctx = await loaded({ perms: ADMIN, latest: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); });
  test('18. Superseded edit butonu yok', async () => { const ctx = await loaded({ perms: ADMIN, items: [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1, status: 'superseded' })], latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, status: 'superseded', approvedAt: '2026-07-14T10:00:00Z' }) } }); fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush(); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); });
  test('19. Failed edit butonu yok', async () => { const ctx = await loaded({ perms: EXPERT, latest: makeReport({ status: 'failed', output: null }) }); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); });
  test('20. Arşivli assessment edit yok', async () => { const ctx = await loaded({ perms: EXPERT, assessment: { id: 'a-1', isArchived: true } }); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); });
});

// ════════════════════════════════════════════════════════════════════════════
// Edit form
// ════════════════════════════════════════════════════════════════════════════
describe('edit — form yapısı', () => {
  test('21. Edit modu açılır', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.ok(byId(ctx, 'ai-report-edit-form')); });
  test('22. Form effective output ile dolar', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-exec-summary').value, 'Firma yönetilen olgunluk seviyesindedir.'); });
  test('23. selectedReport mutate edilmez (deep clone)', async () => {
    const rep = makeReport();
    const ctx = await inEdit({ perms: EXPERT, latest: rep });
    const f = byId(ctx, 'ai-report-edit-exec-summary'); f.value = 'değişti'; fire(f, 'input');
    assert.equal(rep.output.executiveSummary, 'Firma yönetilen olgunluk seviyesindedir.', 'orijinal rapor değişmemeli');
  });
  test('24. executiveSummary textarea', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-exec-summary').tagName, 'TEXTAREA'); });
  test('25. Strength title editable (input)', async () => { const ctx = await inEdit({ perms: EXPERT }); const f = byId(ctx, 'ai-report-edit-strength-0-title'); assert.ok(f); assert.equal(f.readOnly, false); });
  test('26. Strength evidence editable (textarea)', async () => { const ctx = await inEdit({ perms: EXPERT }); const f = byId(ctx, 'ai-report-edit-strength-0-evidence'); assert.equal(f.tagName, 'TEXTAREA'); assert.equal(f.readOnly, false); });
  test('27. Strength dimension readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-strength-0-dimension').readOnly, true); });
  test('28. Strength score readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-strength-0-score').readOnly, true); });
  test('29. Development title editable', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-development-0-title').readOnly, false); });
  test('30. Development evidence editable', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.ok(byId(ctx, 'ai-report-edit-development-0-evidence')); });
  test('31. Development dimension readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-development-0-dimension').readOnly, true); });
  test('32. Development score readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-development-0-score').readOnly, true); });
  test('33. Risk severity select', async () => { const ctx = await inEdit({ perms: EXPERT }); const s = byId(ctx, 'ai-report-edit-risk-0-severity'); assert.equal(s.tagName, 'SELECT'); assert.equal(s.value, 'high'); });
  test('34. Action timeframe select', async () => { const ctx = await inEdit({ perms: EXPERT }); const s = byId(ctx, 'ai-report-edit-action-0-timeframe'); assert.equal(s.tagName, 'SELECT'); assert.equal(s.value, 'short'); });
  test('35. Priority readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-action-0-priority').readOnly, true); });
  test('36. relatedDimensionCodes readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); const f = byId(ctx, 'ai-report-edit-action-0-related'); assert.equal(f.readOnly, true); assert.match(f.value, /DATA/); });
  test('37. Data warnings readonly (input alanı yok)', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.ok(byId(ctx, 'ai-report-edit-warnings-readonly')); assert.equal(byId(ctx, 'ai-report-edit-warning-0-message'), null); });
  test('38. Disclaimer readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); const d = byId(ctx, 'ai-report-edit-disclaimer'); assert.ok(d); assert.equal(d.getAttribute('aria-readonly'), 'true'); });
  test('39. Confidence readonly', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-confidence').readOnly, true); });
  test('40. Maxlength uygulanır', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    assert.equal(byId(ctx, 'ai-report-edit-exec-summary').getAttribute('maxlength'), '2000');
    assert.equal(byId(ctx, 'ai-report-edit-strength-0-title').getAttribute('maxlength'), '200');
    assert.equal(byId(ctx, 'ai-report-edit-strength-0-evidence').getAttribute('maxlength'), '800');
    assert.equal(byId(ctx, 'ai-report-edit-comparison').getAttribute('maxlength'), '1500');
    assert.equal(byId(ctx, 'ai-report-edit-short-0').getAttribute('maxlength'), '500');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Validation
// ════════════════════════════════════════════════════════════════════════════
describe('edit — frontend validation', () => {
  async function saveWith(ctx, mutate) { mutate(ctx); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); return byId(ctx, 'ai-report-edit-validation'); }
  test('41. Boş özet validation', async () => { const ctx = await inEdit({ perms: EXPERT }); const v = await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-exec-summary').value = '   '; }); assert.notEqual(v.style.display, 'none'); assert.match(collectText(v), /özeti boş bırakılamaz/i); assert.ok(!ctx.repoCalls.some(function (c) { return c.m === 'update'; })); });
  test('42. Boş kanıt validation', async () => { const ctx = await inEdit({ perms: EXPERT }); const v = await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-strength-0-evidence').value = ''; }); assert.match(collectText(v), /kanıtı boş/i); });
  test('43. Boş gerekçe validation', async () => { const ctx = await inEdit({ perms: EXPERT }); const v = await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-action-0-rationale').value = ''; }); assert.match(collectText(v), /gerekçesi boş/i); });
  test('44. Boş roadmap maddesi validation', async () => { const ctx = await inEdit({ perms: EXPERT }); const v = await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-short-0').value = ''; }); assert.match(collectText(v), /madde/i); });
  test('45. Geçersiz severity engellenir', async () => { const ctx = await inEdit({ perms: EXPERT }); const v = await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-risk-0-severity').value = 'HACK'; }); assert.match(collectText(v), /önem düzeyi geçersiz/i); assert.ok(!ctx.repoCalls.some(function (c) { return c.m === 'update'; })); });
  test('46. Geçersiz timeframe engellenir', async () => { const ctx = await inEdit({ perms: EXPERT }); const v = await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-action-0-timeframe').value = 'HACK'; }); assert.match(collectText(v), /vadesi geçersiz/i); });
  test('46b. Validation error alanla ilişkilendirilir (aria-invalid)', async () => { const ctx = await inEdit({ perms: EXPERT }); await saveWith(ctx, function () { byId(ctx, 'ai-report-edit-exec-summary').value = ''; }); assert.equal(byId(ctx, 'ai-report-edit-exec-summary').getAttribute('aria-invalid'), 'true'); });
  test('46c. Validation özeti role=alert', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-validation').getAttribute('role'), 'alert'); });
});

// ════════════════════════════════════════════════════════════════════════════
// Save akışı
// ════════════════════════════════════════════════════════════════════════════
describe('edit — save akışı', () => {
  test('47. Save repository update çağırır', async () => { const ctx = await inEdit({ perms: EXPERT }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.ok(ctx.repoCalls.some(function (c) { return c.m === 'update'; })); });
  test('48. Save gövdesi yalnız whitelist output alanları (unknown/snapshot elenir)', async () => {
    const dirtyOut = baseOutput({ hackField: 'ZZHACK', inputSnapshot: { x: 1 }, comparisonSnapshot: { y: 2 } });
    const ctx = await inEdit({ perms: EXPERT, latest: makeReport({ output: dirtyOut }) });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    const keys = Object.keys(call.output).sort();
    assert.deepEqual(keys, ['comparisonCommentary', 'confidenceLevel', 'dataQualityWarnings', 'developmentAreas', 'disclaimer', 'executiveSummary', 'mediumTermRoadmap', 'priorityActions', 'risks', 'schemaVersion', 'shortTermRoadmap', 'strengths']);
    const s = JSON.stringify(call.output);
    assert.ok(!/ZZHACK/.test(s) && !/inputSnapshot/i.test(s) && !/comparisonSnapshot/i.test(s));
  });
  test('49. Çift save tek çağrı', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await inEdit({ perms: EXPERT, update: function () { return p; } });
    fire(byId(ctx, 'ai-report-edit-save'), 'click');
    fire(byId(ctx, 'ai-report-edit-save'), 'click');
    await tick();
    assert.equal(ctx.repoCalls.filter(function (c) { return c.m === 'update'; }).length, 1);
    resolve({ ok: true, report: makeReport({ hasEditedOutput: true }) });
  });
  test('50. Save sırasında disabled + aria-live durum', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await inEdit({ perms: EXPERT, update: function () { return p; } });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await tick();
    assert.equal(byId(ctx, 'ai-report-edit-save').disabled, true);
    assert.equal(byId(ctx, 'ai-report-edit-status').getAttribute('aria-live'), 'polite');
    assert.match(byId(ctx, 'ai-report-edit-status').textContent, /kaydediliyor/i);
    resolve({ ok: true, report: makeReport({ hasEditedOutput: true }) });
  });
  test('51. edit-status aria-live taşır', async () => { const ctx = await inEdit({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-edit-status').getAttribute('aria-live'), 'polite'); });
  test('52. Başarı edit modunu kapatır', async () => { const ctx = await inEdit({ perms: EXPERT }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.equal(byId(ctx, 'ai-report-edit-form'), null); assert.ok(byId(ctx, 'ai-report-exec-summary')); });
  test('53. Backend report response esas alınır', async () => {
    const ctx = await inEdit({ perms: EXPERT, updatedReport: makeReport({ hasEditedOutput: true, output: baseOutput({ executiveSummary: 'BACKEND-DÖNEN-ÖZET' }) }) });
    byId(ctx, 'ai-report-edit-exec-summary').value = 'yerel-değişiklik';
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    assert.match(collectText(byId(ctx, 'ai-report-exec-summary')), /BACKEND-DÖNEN-ÖZET/);
  });
  test('54. hasEditedOutput badge görünür', async () => { const ctx = await inEdit({ perms: EXPERT }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.ok(byId(ctx, 'ai-report-edited-badge')); });
  test('55. Başarı mesajı gösterilir', async () => { const ctx = await inEdit({ perms: EXPERT }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.match(collectText(byId(ctx, 'ai-report-action-status')), /kaydedildi/i); });
  test('56. Save hatası formu korur (değerler + edit modu)', async () => {
    const ctx = await inEdit({ perms: EXPERT, update: { ok: false, code: 'AI_REPORT_OUTPUT_INVALID' } });
    byId(ctx, 'ai-report-edit-exec-summary').value = 'korunmalı';
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    assert.ok(byId(ctx, 'ai-report-edit-form'), 'edit modu açık kalmalı');
    assert.equal(byId(ctx, 'ai-report-edit-exec-summary').value, 'korunmalı', 'değerler korunmalı');
  });
  test('57. Security violation Türkçe mesaj', async () => { const ctx = await inEdit({ perms: EXPERT, update: { ok: false, code: 'AI_REPORT_OUTPUT_SECURITY_VIOLATION' } }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.match(collectText(byId(ctx, 'ai-report-edit-validation')), /güvenli olmayan/i); });
  test('58. Grounding mismatch Türkçe mesaj', async () => { const ctx = await inEdit({ perms: EXPERT, update: { ok: false, code: 'AI_REPORT_OUTPUT_GROUNDING_MISMATCH' } }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.match(collectText(byId(ctx, 'ai-report-edit-validation')), /uyuşmuyor/i); });
  test('59. Limit exceeded Türkçe mesaj', async () => { const ctx = await inEdit({ perms: EXPERT, update: { ok: false, code: 'AI_REPORT_OUTPUT_LIMIT_EXCEEDED' } }); fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush(); assert.match(collectText(byId(ctx, 'ai-report-edit-validation')), /uzunluğu aşıyor/i); });
  test('60. Stack/API key gösterilmez', async () => {
    const ctx = await inEdit({ perms: EXPERT, update: { ok: false, error: 'apiKey=sk-ant-SECRET at line 5', code: 'AI_REPORT_GENERATION_FAILED' } });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const t = collectText(byId(ctx, 'ai-report-edit-validation'));
    assert.ok(!/sk-ant/i.test(t) && !/at line/i.test(t));
  });
  test('64. Geç save yanıtı yanlış raporu overwrite etmez', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = await inEdit({ perms: EXPERT, items: items, latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, output: baseOutput({ executiveSummary: 'R1-ÖZET' }) }) }, update: function () { return p; } });
    byId(ctx, 'ai-report-edit-exec-summary').value = 'x'; fire(byId(ctx, 'ai-report-edit-exec-summary'), 'input');
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await tick();
    fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush(); // save sürerken sürüm değişimi
    resolve({ ok: true, report: makeReport({ id: 'r-2', version: 2, output: baseOutput({ executiveSummary: 'R2-KAYDEDİLDİ' }) }) });
    await flush();
    assert.match(collectText(byId(ctx, 'ai-report-exec-summary')), /R1-ÖZET/);
    assert.ok(!/R2-KAYDEDİLDİ/.test(collectText(byId(ctx, 'ai-report-content'))));
  });
  test('65. Unmount sonrası save yanıtı DOM güncellemez', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await inEdit({ perms: EXPERT, update: function () { return p; } });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await tick();
    ctx.inst.destroy();
    resolve({ ok: true, report: makeReport({ hasEditedOutput: true }) });
    await flush();
    assert.ok(byId(ctx, 'ai-report-edit-form'), 'destroy sonrası form kapanmamalı (DOM güncellenmez)');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Cancel / dirty
// ════════════════════════════════════════════════════════════════════════════
describe('edit — cancel / dirty', () => {
  test('61. Cancel dirty ise confirmation', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    const f = byId(ctx, 'ai-report-edit-exec-summary'); f.value = 'değişti'; fire(f, 'input');
    fire(byId(ctx, 'ai-report-edit-cancel'), 'click');
    assert.ok(byId(ctx, 'ai-report-unsaved-dialog'));
  });
  test('62. Cancel temizse doğrudan çıkar', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    fire(byId(ctx, 'ai-report-edit-cancel'), 'click'); await flush();
    assert.equal(byId(ctx, 'ai-report-unsaved-dialog'), null);
    assert.equal(byId(ctx, 'ai-report-edit-form'), null);
    assert.ok(byId(ctx, 'ai-report-exec-summary'));
  });
  test('62b. Dirty cancel confirm → edit kapanır', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    const f = byId(ctx, 'ai-report-edit-exec-summary'); f.value = 'x'; fire(f, 'input');
    fire(byId(ctx, 'ai-report-edit-cancel'), 'click');
    fire(byId(ctx, 'ai-report-unsaved-confirm'), 'click'); await flush();
    assert.equal(byId(ctx, 'ai-report-edit-form'), null);
  });
  test('63. Dirty iken sürüm değişiminde confirmation', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = await inEdit({ perms: EXPERT, items: items, latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1 }) } });
    const f = byId(ctx, 'ai-report-edit-exec-summary'); f.value = 'x'; fire(f, 'input');
    fire(byId(ctx, 'ai-report-version-r-1'), 'click');
    assert.ok(byId(ctx, 'ai-report-unsaved-dialog'));
    assert.ok(!ctx.repoCalls.some(function (c) { return c.m === 'getById'; }), 'onay verilmeden sürüm yüklenmemeli');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Orijinal Claude çıktısı
// ════════════════════════════════════════════════════════════════════════════
describe('original output', () => {
  function editedReport() { return makeReport({ hasEditedOutput: true, output: baseOutput({ executiveSummary: 'DÜZENLENMİŞ' }), originalOutput: baseOutput({ executiveSummary: 'ORİJİNAL CLAUDE' }) }); }
  test('66. hasEditedOutput true → toggle butonu görünür', async () => { const ctx = await loaded({ perms: EXPERT, latest: editedReport() }); assert.ok(byId(ctx, 'ai-report-toggle-original-btn')); });
  test('66b. hasEditedOutput false → toggle yok', async () => { const ctx = await loaded({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-toggle-original-btn'), null); });
  test('67. Orijinal görünüm salt-okunur (form yok, orijinal içerik)', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: editedReport() });
    fire(byId(ctx, 'ai-report-toggle-original-btn'), 'click'); await flush();
    assert.ok(byId(ctx, 'ai-report-original'));
    assert.equal(byId(ctx, 'ai-report-edit-form'), null);
    assert.match(collectText(byId(ctx, 'ai-report-original')), /ORİJİNAL CLAUDE/);
  });
  test('68. Orijinal bilgi mesajı', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: editedReport() });
    fire(byId(ctx, 'ai-report-toggle-original-btn'), 'click'); await flush();
    assert.match(collectText(byId(ctx, 'ai-report-original-info')), /düzenlenmemiş raporu görüntülüyorsunuz/i);
  });
  test('69. Orijinal görünümden edit yok', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: editedReport() });
    fire(byId(ctx, 'ai-report-toggle-original-btn'), 'click'); await flush();
    assert.equal(byId(ctx, 'ai-report-edit-btn'), null);
  });
  test('70. Effective rapora dön', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: editedReport() });
    fire(byId(ctx, 'ai-report-toggle-original-btn'), 'click'); await flush();
    fire(byId(ctx, 'ai-report-back-to-edited'), 'click'); await flush();
    assert.equal(byId(ctx, 'ai-report-original'), null);
    assert.match(collectText(byId(ctx, 'ai-report-exec-summary')), /DÜZENLENMİŞ/);
  });
  test('71. aria-pressed doğru', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: editedReport() });
    assert.equal(byId(ctx, 'ai-report-toggle-original-btn').getAttribute('aria-pressed'), 'false');
    fire(byId(ctx, 'ai-report-toggle-original-btn'), 'click'); await flush();
    assert.equal(byId(ctx, 'ai-report-back-to-edited').getAttribute('aria-pressed'), 'true');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Approve
// ════════════════════════════════════════════════════════════════════════════
describe('approve — görünürlük ve dialog', () => {
  test('72. Review + manage → approve butonu', async () => { const ctx = await loaded({ perms: ADMIN }); assert.ok(byId(ctx, 'ai-report-approve-btn')); });
  test('73. Field expert approve görmez', async () => { const ctx = await loaded({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('74. Viewer approve görmez', async () => { const ctx = await loaded({ perms: VIEWER }); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('75. Admin approve görür', async () => { const ctx = await loaded({ perms: ADMIN }); assert.ok(byId(ctx, 'ai-report-approve-btn')); });
  test('76. Approved approve yok', async () => { const ctx = await loaded({ perms: ADMIN, latest: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('77. Superseded approve yok', async () => { const ctx = await loaded({ perms: ADMIN, items: [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1, status: 'superseded' })], latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, status: 'superseded' }) } }); fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush(); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('78. Edit modunda approve butonu yok', async () => { const ctx = await inEdit({ perms: ADMIN }); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('79. Onay confirmation dialog açılır', async () => { const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click'); const dlg = byId(ctx, 'ai-report-approve-dialog'); assert.ok(dlg); assert.equal(dlg.getAttribute('role'), 'dialog'); assert.equal(dlg.getAttribute('aria-modal'), 'true'); });
  test('80. Dialog doğru mesaj + başlık', async () => { const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click'); assert.match(collectText(byId(ctx, 'ai-report-approve-dialog-title')), /AI Raporunu Onayla/); assert.match(collectText(byId(ctx, 'ai-report-approve-dialog')), /sonradan düzenlenemeyecektir/i); });
  test('81. Escape dialog kapatır', async () => { const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click'); fireKey(byId(ctx, 'ai-report-approve-dialog'), 'keydown', 'Escape'); assert.equal(byId(ctx, 'ai-report-approve-dialog'), null); });
  test('82. Kapanınca odak tetikleyici butona döner', async () => { const ctx = await loaded({ perms: ADMIN }); const btn = byId(ctx, 'ai-report-approve-btn'); fire(btn, 'click'); fire(byId(ctx, 'ai-report-approve-cancel'), 'click'); assert.equal(btn._focused, true); });
  test('82b. Dialog ilk odak güvenli (Vazgeç) butonda', async () => { const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click'); assert.equal(byId(ctx, 'ai-report-approve-cancel')._focused, true); });
});

describe('approve — akış', () => {
  async function openApprove(ctx) { fire(byId(ctx, 'ai-report-approve-btn'), 'click'); fire(byId(ctx, 'ai-report-approve-confirm'), 'click'); }
  test('83. Approve repository çağırır', async () => { const ctx = await loaded({ perms: ADMIN }); await openApprove(ctx); await flush(); assert.ok(ctx.repoCalls.some(function (c) { return c.m === 'approve'; })); });
  test('84. Çift approve tek çağrı', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: ADMIN, approve: function () { return p; } });
    fire(byId(ctx, 'ai-report-approve-btn'), 'click');
    fire(byId(ctx, 'ai-report-approve-confirm'), 'click');
    // dialog kapandı; ikinci onayı simüle et
    fire(byId(ctx, 'ai-report-approve-btn'), 'click');
    if (byId(ctx, 'ai-report-approve-confirm')) fire(byId(ctx, 'ai-report-approve-confirm'), 'click');
    await tick();
    assert.equal(ctx.repoCalls.filter(function (c) { return c.m === 'approve'; }).length, 1);
    resolve({ ok: true, report: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) });
  });
  test('85. Approving sırasında buton disabled', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: ADMIN, approve: function () { return p; } });
    await openApprove(ctx); await tick();
    assert.equal(byId(ctx, 'ai-report-approve-btn').disabled, true);
    resolve({ ok: true, report: makeReport({ status: 'approved' }) });
  });
  test('86. Approving aria-live durum', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: ADMIN, approve: function () { return p; } });
    await openApprove(ctx); await tick();
    const st = byId(ctx, 'ai-report-action-status');
    assert.equal(st.getAttribute('aria-live'), 'polite');
    assert.match(st.textContent, /onaylanıyor/i);
    resolve({ ok: true, report: makeReport({ status: 'approved' }) });
  });
  test('87. Başarı: status approved', async () => { const ctx = await loaded({ perms: ADMIN }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Onaylandı/); });
  test('88. Onay tarihi görünür', async () => { const ctx = await loaded({ perms: ADMIN }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-status-card')), /2026-07-15/); });
  test('89. Onay sonrası edit/approve butonları kalkar (immutable)', async () => { const ctx = await loaded({ perms: ADMIN }); await openApprove(ctx); await flush(); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('90. Başarı mesajı', async () => { const ctx = await loaded({ perms: ADMIN }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-action-status')), /onaylandı/i); });
  test('91. Already approved mesajı', async () => { const ctx = await loaded({ perms: ADMIN, approve: { ok: false, code: 'AI_REPORT_ALREADY_APPROVED' } }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-error')), /daha önce onaylanmış/i); });
  test('92. Approval not allowed mesajı', async () => { const ctx = await loaded({ perms: ADMIN, approve: { ok: false, code: 'AI_REPORT_APPROVAL_NOT_ALLOWED' } }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-error')), /mevcut durumunda onaylanamaz/i); });
  test('93. 403 mesajı', async () => { const ctx = await loaded({ perms: ADMIN, approve: { ok: false, code: 'FORBIDDEN' } }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-error')), /yetkiniz bulunmuyor/i); });
  test('94. Conflict mesajı', async () => { const ctx = await loaded({ perms: ADMIN, approve: { ok: false, code: 'AI_REPORT_VERSION_CONFLICT' } }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-error')), /Sayfayı yenileyin/i); });
  test('95. Approve hatası selectedReport korur', async () => { const ctx = await loaded({ perms: ADMIN, approve: { ok: false, code: 'AI_REPORT_APPROVAL_NOT_ALLOWED' } }); await openApprove(ctx); await flush(); assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Uzman İncelemesi Bekliyor/); assert.ok(byId(ctx, 'ai-report-approve-btn')); });
  test('96. Geç approve yanıtı yanlış raporu overwrite etmez', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = await loaded({ perms: ADMIN, items: items, latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, output: baseOutput({ executiveSummary: 'R1' }) }) }, approve: function () { return p; } });
    await openApprove(ctx); await tick();
    fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush();
    resolve({ ok: true, report: makeReport({ id: 'r-2', version: 2, status: 'approved' }) });
    await flush();
    assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Uzman İncelemesi Bekliyor/, 'r-1 (review) kalmalı, approved r-2 ezmemeli');
  });
  test('97. Unmount sonrası approve DOM güncellemez', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: ADMIN, approve: function () { return p; } });
    await openApprove(ctx); await tick();
    ctx.inst.destroy();
    resolve({ ok: true, report: makeReport({ status: 'approved' }) });
    await flush();
    assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Uzman İncelemesi Bekliyor/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Durum & güvenlik
// ════════════════════════════════════════════════════════════════════════════
describe('durum ve güvenlik', () => {
  function supersededCtx(perms) {
    return loaded({ perms: perms || ADMIN, items: [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1, status: 'superseded' })], latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, status: 'superseded', approvedAt: '2026-07-14T09:00:00Z' }) } });
  }
  test('98. Superseded bilgi kutusu', async () => { const ctx = await supersededCtx(); fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush(); assert.ok(byId(ctx, 'ai-report-superseded-info')); assert.match(collectText(byId(ctx, 'ai-report-superseded-info')), /daha yeni ve onaylanmış/i); });
  test('99. Superseded onay metadata korunur (approvedAt görünür)', async () => { const ctx = await supersededCtx(); fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush(); assert.match(collectText(byId(ctx, 'ai-report-status-card')), /2026-07-14/); });
  test('99b. Superseded salt görüntüleme + En Güncel Sürüme Dön', async () => { const ctx = await supersededCtx(); fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush(); assert.ok(byId(ctx, 'ai-report-back-to-latest')); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); });
  test('100. Approved insan onayı metni (yalnız renk değil)', async () => { const ctx = await loaded({ perms: ADMIN, latest: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }); assert.ok(byId(ctx, 'ai-report-approved-info')); assert.match(collectText(byId(ctx, 'ai-report-approved-info')), /uzman onayı tamamlandı/i); });
  test('101. Kullanıcı script metni çalışmaz (edit textarea value literal)', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    const f = byId(ctx, 'ai-report-edit-exec-summary');
    f.value = '<script>window.__x2=1</script>'; fire(f, 'input');
    assert.equal(f.value, '<script>window.__x2=1</script>');
    assert.equal(f._children.length, 0, 'textarea içine düğüm enjekte edilmemeli');
    assert.equal(global.window && global.window.__x2, undefined);
  });
  test('102. img onerror içeren AI metni inert kalır', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: makeReport({ output: baseOutput({ disclaimer: '<img src=x onerror=alert(1)>' }) }) });
    const node = findNode(byId(ctx, 'ai-report-disclaimer'), function (n) { return n.textContent && n.textContent.indexOf('onerror') !== -1; });
    assert.ok(node && node._children.length === 0);
  });
  test('103. Form innerHTML kullanmaz (kaynak taraması)', () => {
    assert.ok(!/innerHTML/.test(VIEW_SRC));
    assert.ok(!/insertAdjacentHTML/.test(VIEW_SRC));
  });
  test('104. Görüntüleme textContent kullanır (value string interpolation yok)', () => {
    // AI metni value'ya doğrudan atanır (element.value = safeString); şablon-HTML yok.
    assert.ok(/\.value = asStr\(/.test(VIEW_SRC) || /ta\.value = asStr/.test(VIEW_SRC));
    assert.ok(!/value\s*=\s*['"`][^'"`]*\+/.test(VIEW_SRC), 'value string interpolation olmamalı');
  });
  test('105. Bilinmeyen output alanı kaydedilmez', async () => {
    const ctx = await inEdit({ perms: EXPERT, latest: makeReport({ output: baseOutput({ evilField: 'ZZEVIL' }) }) });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    assert.ok(!Object.prototype.hasOwnProperty.call(call.output, 'evilField'));
  });
  test('106. Snapshot alanları kaydedilmez', async () => {
    const ctx = await inEdit({ perms: EXPERT, latest: makeReport({ output: baseOutput({ inputSnapshot: { x: 1 }, comparisonSnapshot: { y: 2 } }) }) });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    const s = JSON.stringify(call.output);
    assert.ok(!/snapshot/i.test(s));
  });
  test('107. API key / model gövdeye girmez', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    const s = JSON.stringify(call.output);
    assert.ok(!/apikey/i.test(s) && !/modelname/i.test(s));
  });
  test('108. View kaynağı canlı Anthropic çağrısı içermez', () => {
    assert.ok(!/api\.anthropic\.com/.test(VIEW_SRC));
    assert.ok(!/require\(/.test(VIEW_SRC));
    assert.ok(!/console\.log/.test(VIEW_SRC));
  });
  test('109. Save gövdesi yalnız output taşır (repository sözleşmesi)', async () => {
    const ctx = await inEdit({ perms: EXPERT });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    // repository katmanı {output} sarmalar; view yalnız output nesnesi geçirir.
    assert.ok(call.output && typeof call.output === 'object' && call.output.schemaVersion === '1.0');
  });
  test('110. schemaVersion 1.0 korunur/zorlanır', async () => {
    const ctx = await inEdit({ perms: EXPERT, latest: makeReport({ output: baseOutput({ schemaVersion: 'HACK' }) }) });
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    assert.equal(call.output.schemaVersion, '1.0');
  });
});
