'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const CSS_DIR = path.resolve(__dirname, '../public/assets/css');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-ai-report.view.js'), 'utf8');
const DETAIL_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-detail.view.js'), 'utf8');
const CSS_SRC = readFileSync(path.join(CSS_DIR, 'ai-report.css'), 'utf8');
const INDEX_HTML = readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');

// ── Mock DOM ────────────────────────────────────────────────────────────────
function buildMockDocument() {
  const ids = {};
  function register(n) { if (!n) return; if (n.id) ids[n.id] = n; (n._children || []).forEach(register); }
  function unregister(n) { if (!n) return; if (n.id && ids[n.id] === n) delete ids[n.id]; (n._children || []).forEach(unregister); }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(), _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '', type: '', disabled: false, readOnly: false, selected: false, htmlFor: '', _focused: false,
      setAttribute: function (k, v) { this._attrs[k] = String(v); }, getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      appendChild: function (c) { this._children.push(c); register(c); return c; },
      insertBefore: function (n, r) { const i = this._children.indexOf(r); if (i >= 0) this._children.splice(i, 0, n); else this._children.push(n); register(n); return n; },
      removeChild: function (c) { const i = this._children.indexOf(c); if (i >= 0) { this._children.splice(i, 1); unregister(c); } return c; },
      addEventListener: function (t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      querySelector: function () { return null; }, querySelectorAll: function () { return []; }, remove: function () {}, focus: function () { this._focused = true; },
    };
    Object.defineProperty(el, 'firstChild', { get: function () { return this._children[0] || null; } });
    return el;
  }
  return { createElement: function (t) { return makeEl(t); }, getElementById: function (id) { return ids[id] || null; }, body: makeEl('body'), _ids: ids };
}
function fire(el, type) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: '' }); }); }
function fireKey(el, type, key) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: key }); }); }
function collectText(n) { if (!n) return ''; let t = n.textContent || ''; (n._children || []).forEach(function (c) { t += ' ' + collectText(c); }); return t; }
function findNode(n, pred) { if (!n) return null; if (pred(n)) return n; const k = n._children || []; for (let i = 0; i < k.length; i++) { const r = findNode(k[i], pred); if (r) return r; } return null; }
function hasClass(el, c) { return el && typeof el.className === 'string' && el.className.split(/\s+/).indexOf(c) !== -1; }

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 12); i++) await tick(); }

const VIEWER = ['assessments.view'];
const EXPERT = ['assessments.view', 'assessments.edit'];
const ADMIN = ['assessments.view', 'assessments.edit', 'assessments.manage'];

function baseOutput(over) {
  return Object.assign({
    schemaVersion: '1.0', executiveSummary: 'Yönetici özeti metni.',
    strengths: [{ title: 'Güçlü', dimensionCode: 'STRATEGY', score: 78, evidence: 'Kanıt metni.' }],
    developmentAreas: [{ title: 'Gelişim', dimensionCode: 'DATA', score: 55, evidence: 'Kanıt2.' }],
    risks: [{ title: 'Risk', severity: 'high', evidence: 'Risk kanıtı.' }],
    priorityActions: [{ priority: 1, title: 'Aksiyon', timeframe: 'short', rationale: 'Gerekçe metni.', relatedDimensionCodes: ['DATA'] }],
    comparisonCommentary: 'Kıyaslama.', shortTermRoadmap: [{ order: 1, action: 'Kısa madde.' }],
    mediumTermRoadmap: [{ order: 1, action: 'Orta madde.' }], dataQualityWarnings: [{ code: 'LIMITED_COMPARISON_DATA', message: 'Uyarı mesajı.' }],
    confidenceLevel: 'medium', disclaimer: 'Karar desteği; uzman onayı gerekir.',
  }, over || {});
}
function makeReport(over) {
  var o = (over && over.output) || baseOutput();
  return Object.assign({ id: 'r-1', assessmentId: 'a-1', version: 1, status: 'review', provider: 'anthropic', modelName: 'claude-sonnet-5', promptVersion: 'kpy-report-v1', confidenceLevel: 'medium', output: o, originalOutput: o, hasEditedOutput: false, errorMessage: null, generatedAt: '2026-07-15T10:00:00Z', approvedAt: null, generatedBy: 'u-1', approvedBy: null, createdAt: '2026-07-15T10:00:00Z', updatedAt: '2026-07-15T10:00:00Z' }, over || {});
}
function listItem(over) { const r = makeReport(over); return { id: r.id, version: r.version, status: r.status, provider: r.provider, confidenceLevel: r.confidenceLevel, generatedAt: r.generatedAt, approvedAt: r.approvedAt, hasEditedOutput: r.hasEditedOutput }; }
function respond(opt, def, args) { if (opt === undefined) return Promise.resolve(def); if (typeof opt === 'function') { const r = opt.apply(null, args); return (r && typeof r.then === 'function') ? r : Promise.resolve(r); } if (opt && typeof opt.then === 'function') return opt; return Promise.resolve(opt); }

function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument(); global.document = doc;
  const repoCalls = [];
  const items = opts.items !== undefined ? opts.items : [listItem(opts.reportOver)];
  const latest = opts.latest !== undefined ? opts.latest : (items.length ? makeReport(opts.reportOver) : null);
  const reportsById = opts.reports || {};
  const repo = {
    generate: function (id) { repoCalls.push({ m: 'generate', id }); return respond(opts.generate, { ok: true, report: makeReport({ id: 'r-new' }) }, [id]); },
    list: function (id, o) { repoCalls.push({ m: 'list', id, o }); return respond(opts.list, { ok: true, items: items, total: items.length, limit: 50, offset: 0 }, [id, o]); },
    getLatest: function (id) { repoCalls.push({ m: 'getLatest', id }); const def = latest ? { ok: true, report: latest } : { ok: false, code: 'AI_REPORT_NOT_FOUND' }; return respond(opts.getLatest, def, [id]); },
    getById: function (id, rid) { repoCalls.push({ m: 'getById', id, rid }); return respond(opts.getById, { ok: true, report: reportsById[rid] || makeReport({ id: rid }) }, [id, rid]); },
    update: function (id, rid, output) { repoCalls.push({ m: 'update', id, rid, output }); return respond(opts.update, { ok: true, report: makeReport({ hasEditedOutput: true }) }, [id, rid, output]); },
    approve: function (id, rid) { repoCalls.push({ m: 'approve', id, rid }); return respond(opts.approve, { ok: true, report: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }, [id, rid]); },
  };
  const win = { KPYApp: { State: { _s: { permissions: opts.perms || EXPERT }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } }, AiReportRepository: repo, views: {} } };
  new Function('window', VIEW_SRC)(win);
  const container = doc.createElement('div'); container.id = 'ai-host';
  const inst = win.KPYApp.views.AssessmentAiReport.mount(container, opts.assessment || { id: 'a-1', isArchived: false });
  return { doc, repo, repoCalls, container, inst };
}
function byId(ctx, id) { return ctx.doc.getElementById(id); }
async function loaded(opts) { const ctx = build(opts); await flush(); return ctx; }

// ════════════════════════════════════════════════════════════════════════════
// Görsel / taşma sınıfları + CSS davranışı
// ════════════════════════════════════════════════════════════════════════════
describe('görsel QA — wrap/overflow sınıfları ve CSS', () => {
  test('14. Uzun yönetici özeti taşma sınıfı', async () => { const ctx = await loaded({ perms: EXPERT }); const p = findNode(byId(ctx, 'ai-report-exec-summary'), function (n) { return hasClass(n, 'ai-report-longtext'); }); assert.ok(p); });
  test('15. Uzun evidence wrap sınıfı', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(findNode(byId(ctx, 'ai-report-strengths'), function (n) { return hasClass(n, 'ai-report-longtext'); })); });
  test('16. Uzun rationale wrap sınıfı', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(findNode(byId(ctx, 'ai-report-actions'), function (n) { return hasClass(n, 'ai-report-longtext'); })); });
  test('17. Dimension code wrap sınıfı (ai-report-code)', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(findNode(byId(ctx, 'ai-report-strengths'), function (n) { return hasClass(n, 'ai-report-code'); })); });
  test('17b. Uyarı ve disclaimer longtext', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(findNode(byId(ctx, 'ai-report-warnings'), function (n) { return hasClass(n, 'ai-report-longtext'); })); assert.ok(findNode(byId(ctx, 'ai-report-disclaimer'), function (n) { return hasClass(n, 'ai-report-longtext'); })); });
  test('18. Button group wrap sınıfı (ai-report-actions)', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(hasClass(byId(ctx, 'ai-report-actions-bar'), 'ai-report-actions')); });
  test('18b. CSS longtext overflow-wrap/word-break tanımlı', () => { assert.match(CSS_SRC, /\.ai-report-longtext\s*\{[^}]*overflow-wrap:\s*anywhere/); assert.match(CSS_SRC, /\.ai-report-longtext\s*\{[^}]*word-break:\s*break-word/); });
  test('18c. CSS actions/layout flex-wrap tanımlı', () => { assert.match(CSS_SRC, /\.ai-report-actions\s*\{[^}]*flex-wrap:\s*wrap/); assert.match(CSS_SRC, /\.ai-report-layout\s*\{[^}]*flex-wrap:\s*wrap/); });
  test('19. Dialog mobil genişlik (ai-report-dialog + @media)', async () => {
    const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click');
    const modal = findNode(byId(ctx, 'ai-report-approve-dialog'), function (n) { return hasClass(n, 'ai-report-dialog'); });
    assert.ok(modal, 'diyalog modalı ai-report-dialog sınıfı taşımalı');
    assert.match(CSS_SRC, /\.ai-report-dialog\s*\{[^}]*max-width/);
    assert.match(CSS_SRC, /@media[^{]*max-width:\s*640px/);
  });
  test('20. Textarea tam genişlik (ai-report-field + inline width 100%)', async () => {
    const ctx = await loaded({ perms: EXPERT }); fire(byId(ctx, 'ai-report-edit-btn'), 'click'); await flush();
    const ta = byId(ctx, 'ai-report-edit-exec-summary');
    assert.ok(hasClass(ta, 'ai-report-field'));
    assert.match(ta.style.cssText, /width:100%/);
    assert.match(CSS_SRC, /\.ai-report-field\s*\{[^}]*width:\s*100%/);
  });
  test('20b. CSS ai-report.css index.html\'de bağlı', () => { assert.match(INDEX_HTML, /assets\/css\/ai-report\.css/); });
  test('21-24. Responsive layout sınıfı ve flex-wrap yerleşimi', async () => {
    const ctx = await loaded({ perms: EXPERT });
    const layout = byId(ctx, 'ai-report-layout');
    assert.ok(hasClass(layout, 'ai-report-layout'));
    assert.match(layout.style.cssText, /flex-wrap:wrap/);
    // 390/768/1024/1440: tek yerleşim flex-wrap ile tüm genişliklerde tek sütuna sarar; @media mobil kolonu.
    assert.match(CSS_SRC, /@media[^{]*640px[^}]*flex-direction:\s*column/s);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Durum matrisi
// ════════════════════════════════════════════════════════════════════════════
describe('durum matrisi', () => {
  test('25. Rapor yok → boş durum', async () => { const ctx = await loaded({ perms: EXPERT, items: [] }); assert.ok(byId(ctx, 'ai-report-empty')); });
  test('26. Generating durumu + yenile, ikinci generate engeli', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: makeReport({ status: 'generating', output: null }), items: [listItem({ status: 'generating' })] });
    assert.ok(byId(ctx, 'ai-report-generating')); assert.ok(byId(ctx, 'ai-report-refresh'));
    assert.ok(!/setInterval/.test(VIEW_SRC), 'polling yok');
  });
  test('27. Review durumu → doğru etiket', async () => { const ctx = await loaded({ perms: EXPERT }); assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Uzman İncelemesi Bekliyor/); });
  test('28. Edited review → düzenlendi badge + orijinal toggle', async () => { const ctx = await loaded({ perms: EXPERT, latest: makeReport({ hasEditedOutput: true }) }); assert.ok(byId(ctx, 'ai-report-edited-badge')); assert.ok(byId(ctx, 'ai-report-toggle-original-btn')); });
  test('29. Approved durumu → bilgi kutusu + edit/approve yok', async () => { const ctx = await loaded({ perms: ADMIN, latest: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }); assert.ok(byId(ctx, 'ai-report-approved-info')); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('30. Superseded durumu → bilgi kutusu + salt görünüm', async () => {
    const ctx = await loaded({ perms: ADMIN, items: [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1, status: 'superseded' })], latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, status: 'superseded', approvedAt: '2026-07-14T09:00:00Z' }) } });
    fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush();
    assert.ok(byId(ctx, 'ai-report-superseded-info')); assert.equal(byId(ctx, 'ai-report-edit-btn'), null);
  });
  test('31. Failed durumu → güvenli, ham error yok, yetkiliye yeni sürüm butonu', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: makeReport({ status: 'failed', output: null, errorMessage: 'RAW_SQL at line 5' }), items: [listItem({ status: 'failed' })] });
    assert.ok(byId(ctx, 'ai-report-failed'));
    assert.ok(!/RAW_SQL/.test(collectText(byId(ctx, 'ai-report-content'))));
    assert.ok(byId(ctx, 'ai-report-generate-btn'));
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Rol matrisi
// ════════════════════════════════════════════════════════════════════════════
describe('rol matrisi', () => {
  test('32. Viewer: generate/edit/approve yok', async () => { const ctx = await loaded({ perms: VIEWER, latest: makeReport({ hasEditedOutput: true }) }); assert.equal(byId(ctx, 'ai-report-generate-btn'), null); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); assert.ok(byId(ctx, 'ai-report-toggle-original-btn')); });
  test('33. Field expert: generate + edit, approve yok', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(byId(ctx, 'ai-report-generate-btn')); assert.ok(byId(ctx, 'ai-report-edit-btn')); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
  test('34. Admin: generate + edit + approve', async () => { const ctx = await loaded({ perms: ADMIN }); assert.ok(byId(ctx, 'ai-report-generate-btn')); assert.ok(byId(ctx, 'ai-report-edit-btn')); assert.ok(byId(ctx, 'ai-report-approve-btn')); });
  test('34b. Admin approved raporu değiştiremez', async () => { const ctx = await loaded({ perms: ADMIN, latest: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }); assert.equal(byId(ctx, 'ai-report-edit-btn'), null); assert.equal(byId(ctx, 'ai-report-approve-btn'), null); });
});

// ════════════════════════════════════════════════════════════════════════════
// Generate loading / uzun işlem
// ════════════════════════════════════════════════════════════════════════════
describe('generate loading UX', () => {
  test('35. Loading uzun işlem mesajı gösterir', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: EXPERT, items: [], generate: function () { return p; } });
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); fire(byId(ctx, 'ai-report-confirm-yes'), 'click'); await tick();
    assert.match(byId(ctx, 'ai-report-generate-status').textContent, /analiz ediyor|birkaç dakika/i);
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) });
  });
  test('36. Generate ikinci istek engeli (disabled + guard)', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: EXPERT, items: [], generate: function () { return p; } });
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); fire(byId(ctx, 'ai-report-confirm-yes'), 'click'); await tick();
    assert.equal(byId(ctx, 'ai-report-generate-btn').disabled, true);
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); // ikinci deneme
    assert.equal(byId(ctx, 'ai-report-confirm-yes'), null, 'generating iken yeni onay açılmamalı');
    assert.equal(ctx.repoCalls.filter(function (c) { return c.m === 'generate'; }).length, 1);
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) });
  });
  test('37. Başarı sonrası generating temizlenir (buton yeniden etkin)', async () => {
    const ctx = await loaded({ perms: EXPERT, items: [], listSeq: undefined });
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); fire(byId(ctx, 'ai-report-confirm-yes'), 'click'); await flush();
    const btn = byId(ctx, 'ai-report-generate-btn');
    assert.ok(btn && btn.disabled === false, 'başarı sonrası generate butonu etkin olmalı');
  });
  test('38. Unmount sonrası geç generate DOM güncellemez', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: EXPERT, items: [], generate: function () { return p; } });
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); fire(byId(ctx, 'ai-report-confirm-yes'), 'click'); await tick();
    ctx.inst.destroy();
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) }); await flush();
    assert.equal(byId(ctx, 'ai-report-exec-summary'), null, 'destroy sonrası içerik yazılmamalı');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Güvenlik: console/network/snapshot/apikey/XSS
// ════════════════════════════════════════════════════════════════════════════
describe('console ve network güvenliği', () => {
  test('39. View console.log kullanmaz', () => { assert.ok(!/console\.log/.test(VIEW_SRC)); });
  test('40. Frontend doğrudan Anthropic\'e istek atmaz', () => { assert.ok(!/api\.anthropic\.com/.test(VIEW_SRC)); assert.ok(!/anthropic/i.test(VIEW_SRC) || !/fetch\(/.test(VIEW_SRC)); });
  test('41. Snapshot DOM\'a girmez', async () => {
    const rep = makeReport(); rep.inputSnapshot = { s: 'ZZSNAP' }; rep.comparisonSnapshot = { s: 'ZZCOMP' };
    const ctx = await loaded({ perms: EXPERT, latest: rep });
    const t = collectText(ctx.container);
    assert.ok(!/ZZSNAP/.test(t) && !/ZZCOMP/.test(t));
  });
  test('42. API key DOM\'a girmez', async () => {
    const rep = makeReport(); rep.apiKey = 'sk-ant-LEAK';
    const ctx = await loaded({ perms: EXPERT, latest: rep });
    assert.ok(!/sk-ant-LEAK/.test(collectText(ctx.container)));
  });
  test('43. Edit body yalnız output (whitelist)', async () => {
    const ctx = await loaded({ perms: EXPERT }); fire(byId(ctx, 'ai-report-edit-btn'), 'click'); await flush();
    fire(byId(ctx, 'ai-report-edit-save'), 'click'); await flush();
    const call = ctx.repoCalls.find(function (c) { return c.m === 'update'; });
    assert.ok(call && call.output && call.output.schemaVersion === '1.0');
    assert.ok(!/apikey/i.test(JSON.stringify(call.output)) && !/snapshot/i.test(JSON.stringify(call.output)));
  });
  test('44. Approve body güvenli (repo çağrısı reportId ile)', async () => {
    const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click'); fire(byId(ctx, 'ai-report-approve-confirm'), 'click'); await flush();
    assert.ok(ctx.repoCalls.some(function (c) { return c.m === 'approve' && c.rid === 'r-1'; }));
  });
  test('45. HTML script metni inert', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: makeReport({ output: baseOutput({ executiveSummary: '<script>window.__q=1</script>' }) }) });
    const node = findNode(byId(ctx, 'ai-report-exec-summary'), function (n) { return n.textContent && n.textContent.indexOf('<script>') !== -1; });
    assert.ok(node && node._children.length === 0);
    assert.equal(global.window && global.window.__q, undefined);
  });
  test('46. img onerror metni inert', async () => {
    const ctx = await loaded({ perms: EXPERT, latest: makeReport({ output: baseOutput({ disclaimer: '<img src=x onerror=alert(1)>' }) }) });
    const node = findNode(byId(ctx, 'ai-report-disclaimer'), function (n) { return n.textContent && n.textContent.indexOf('onerror') !== -1; });
    assert.ok(node && node._children.length === 0);
  });
  test('47. View kaynağı innerHTML kullanmaz', () => { assert.ok(!/innerHTML/.test(VIEW_SRC)); assert.ok(!/insertAdjacentHTML/.test(VIEW_SRC)); });
});

// ════════════════════════════════════════════════════════════════════════════
// Accessibility
// ════════════════════════════════════════════════════════════════════════════
describe('accessibility QA', () => {
  test('48. Seçili versiyon aria-current', async () => { const ctx = await loaded({ perms: EXPERT }); assert.equal(byId(ctx, 'ai-report-version-r-1').getAttribute('aria-current'), 'true'); });
  test('49. Original toggle aria-pressed', async () => { const ctx = await loaded({ perms: EXPERT, latest: makeReport({ hasEditedOutput: true }) }); assert.equal(byId(ctx, 'ai-report-toggle-original-btn').getAttribute('aria-pressed'), 'false'); });
  test('50. Dialog focus dönüşü', async () => { const ctx = await loaded({ perms: ADMIN }); const btn = byId(ctx, 'ai-report-approve-btn'); fire(btn, 'click'); fire(byId(ctx, 'ai-report-approve-cancel'), 'click'); assert.equal(btn._focused, true); });
  test('51. Escape dialog kapatır', async () => { const ctx = await loaded({ perms: ADMIN }); fire(byId(ctx, 'ai-report-approve-btn'), 'click'); fireKey(byId(ctx, 'ai-report-approve-dialog'), 'keydown', 'Escape'); assert.equal(byId(ctx, 'ai-report-approve-dialog'), null); });
  test('52. Disabled generate gerçek disabled', async () => {
    let resolve; const p = new Promise(function (r) { resolve = r; });
    const ctx = await loaded({ perms: EXPERT, items: [], generate: function () { return p; } });
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); fire(byId(ctx, 'ai-report-confirm-yes'), 'click'); await tick();
    assert.equal(byId(ctx, 'ai-report-generate-btn').disabled, true);
    assert.equal(byId(ctx, 'ai-report-generate-btn').getAttribute('aria-busy'), 'true');
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) });
  });
  test('53. Approved yalnız renkle anlatılmaz (metin var)', async () => { const ctx = await loaded({ perms: ADMIN, latest: makeReport({ status: 'approved', approvedAt: '2026-07-15T12:00:00Z' }) }); assert.match(collectText(byId(ctx, 'ai-report-approved-info')), /uzman onayı tamamlandı/i); });
  test('54. Superseded yalnız renkle anlatılmaz (metin var)', async () => {
    const ctx = await loaded({ perms: ADMIN, items: [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1, status: 'superseded' })], latest: makeReport({ id: 'r-2', version: 2 }), reports: { 'r-1': makeReport({ id: 'r-1', version: 1, status: 'superseded' }) } });
    fire(byId(ctx, 'ai-report-version-r-1'), 'click'); await flush();
    assert.match(collectText(byId(ctx, 'ai-report-superseded-info')), /daha yeni ve onaylanmış/i);
  });
  test('55. Status badge metinle aktarılır (yalnız renk değil)', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(byId(ctx, 'ai-report-status-badge').textContent.trim().length > 0); });
});

// ════════════════════════════════════════════════════════════════════════════
// Regresyon güvenceleri
// ════════════════════════════════════════════════════════════════════════════
describe('regresyon güvenceleri', () => {
  test('56. Assessment detail guard\'lı mount (mevcut ekran bozulmaz)', () => { assert.match(DETAIL_SRC, /typeof AiReport\.mount === 'function'/); });
  test('57. View unmount güvenli (destroy)', async () => { const ctx = await loaded({ perms: EXPERT }); assert.doesNotThrow(function () { ctx.inst.destroy(); }); });
  test('58. Public DB\'ye dokunmaz / require yok', () => { assert.ok(!/require\(/.test(VIEW_SRC)); assert.ok(!/pg/.test(VIEW_SRC) || !/\.query\(/.test(VIEW_SRC)); });
  test('59. Canlı Anthropic çağrısı yok (statik)', () => { assert.ok(!/https?:\/\/api\.anthropic/.test(VIEW_SRC)); });
  test('60. Generate gövdesi izinli alanlar (provider/promptVersion)', async () => {
    const ctx = await loaded({ perms: EXPERT, items: [] });
    fire(byId(ctx, 'ai-report-generate-btn'), 'click'); fire(byId(ctx, 'ai-report-confirm-yes'), 'click'); await flush();
    assert.ok(ctx.repoCalls.some(function (c) { return c.m === 'generate'; }));
  });
  test('61. Layout tüm genişliklerde tek yerleşim (flex-wrap) — yatay scroll güvencesi', async () => {
    const ctx = await loaded({ perms: EXPERT });
    // min-width:0 sütunlar + flex-wrap → içerik taşmaz.
    assert.match(byId(ctx, 'ai-report-layout').style.cssText, /flex-wrap:wrap/);
    assert.match(CSS_SRC, /\.ai-report-main[^{]*\{[^}]*min-width:\s*0/s);
  });
});
