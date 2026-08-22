'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-ai-report-print.view.js'), 'utf8');
const DETAIL_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-ai-report.view.js'), 'utf8');
const MAIN_SRC = readFileSync(path.resolve(__dirname, '../public/assets/js/main.js'), 'utf8');

// ── Mock DOM ────────────────────────────────────────────────────────────────
function buildMockDocument() {
  const ids = {};
  function register(n) { if (!n) return; if (n.id) ids[n.id] = n; (n._children || []).forEach(register); }
  function unregister(n) { if (!n) return; if (n.id && ids[n.id] === n) delete ids[n.id]; (n._children || []).forEach(unregister); }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(), _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '', type: '', disabled: false, _focused: false,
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
  const doc = { createElement: function (t) { return makeEl(t); }, getElementById: function (id) { return ids[id] || null; }, body: makeEl('body'), _ids: ids };
  const app = makeEl('div'); app.id = 'app'; doc.body.appendChild(app);
  return doc;
}
function fire(el, type) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: '' }); }); }
function collectText(n) { if (!n) return ''; let t = n.textContent || ''; (n._children || []).forEach(function (c) { t += ' ' + collectText(c); }); return t; }
function findNode(n, pred) { if (!n) return null; if (pred(n)) return n; const k = n._children || []; for (let i = 0; i < k.length; i++) { const r = findNode(k[i], pred); if (r) return r; } return null; }
function countTag(n, tag) { let c = 0; (function walk(x) { if (!x) return; if (x.tagName === tag) c++; (x._children || []).forEach(walk); })(n); return c; }
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 16); i++) await tick(); }

function baseOutput(over) {
  return Object.assign({
    schemaVersion: '1.0', executiveSummary: 'Yönetici özeti metni.',
    strengths: [{ title: 'Güçlü alan', dimensionCode: 'STRATEGY', score: 78.456, evidence: 'Kanıt.' }],
    developmentAreas: [{ title: 'Gelişim alanı', dimensionCode: 'DATA', score: 55, evidence: 'Kanıt2.' }],
    risks: [{ title: 'Risk başlığı', severity: 'high', evidence: 'Risk kanıtı.' }],
    priorityActions: [
      { priority: 2, title: 'İkinci aksiyon', timeframe: 'medium', rationale: 'Gerekçe2.', relatedDimensionCodes: ['PEOPLE'] },
      { priority: 1, title: 'Birinci aksiyon', timeframe: 'short', rationale: 'Gerekçe1.', relatedDimensionCodes: ['DATA'] },
    ],
    comparisonCommentary: 'Kıyaslama yorumu.', shortTermRoadmap: [{ order: 1, action: 'Kısa madde.' }],
    mediumTermRoadmap: [{ order: 1, action: 'Orta madde.' }], dataQualityWarnings: [{ code: 'LIMITED_COMPARISON_DATA', message: 'Uyarı mesajı.' }],
    confidenceLevel: 'medium', disclaimer: 'Karar desteği; uzman onayı gerekir.',
  }, over || {});
}
function makeReport(over) {
  var o = (over && over.output) || baseOutput();
  return Object.assign({ id: 'r-1', assessmentId: 'a-1', version: 2, status: 'review', provider: 'anthropic', modelName: 'claude-sonnet-5', promptVersion: 'kpy-report-v1', confidenceLevel: 'medium', output: o, originalOutput: o, hasEditedOutput: false, errorMessage: null, generatedAt: '2026-07-15T10:00:00Z', approvedAt: null, generatedBy: '11111111-1111-4111-8111-111111111111', approvedBy: null, createdAt: '2026-07-15T10:00:00Z', updatedAt: '2026-07-15T10:00:00Z' }, over || {});
}
const COMPANY = { companyName: 'Sentetik A.Ş.', companyCode: 'DEMO-KPY-001', sector: 'Üretim', subSector: 'Otomasyon', city: 'İstanbul' };
const ASSESSMENT = { id: 'a-1', companyId: 'c-1', templateId: 't-1', assessmentStatus: 'completed', startedAt: '2026-07-09T09:00:00Z', completedAt: '2026-07-10T09:00:00Z', isArchived: false };
const SUMMARY = {
  calculated: true,
  overall: { overallScore: 68.456, maturityLevel: 'managed', completionRatio: 0.85, scoredDimensionsCount: 8, totalDimensionsCount: 8 },
  dimensions: [
    { dimensionId: 'd1', dimensionCode: 'STRATEGY', dimensionName: 'Strateji', dimensionScore: 78.4, completionRatio: 1 },
    { dimensionId: 'd2', dimensionCode: 'DATA', dimensionName: 'Veri Yönetimi', dimensionScore: null, completionRatio: 0.5 },
  ],
  calculatedAt: '2026-07-10T12:00:00Z',
};
function respond(opt, def, args) { if (opt === undefined) return Promise.resolve(def); if (typeof opt === 'function') { const r = opt.apply(null, args); return (r && typeof r.then === 'function') ? r : Promise.resolve(r); } if (opt && typeof opt.then === 'function') return opt; return Promise.resolve(opt); }

function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument(); global.document = doc;
  const calls = [];
  let printed = 0;
  const win = { KPYApp: {
    State: { _s: { permissions: opts.perms || ['assessments.view'] }, get: function (k) { return this._s[k]; } },
    Router: { navigate: function (h) { calls.push({ m: 'nav', h }); } },
    AssessmentsRepository: {
      get: function (id) { calls.push({ m: 'assessment.get', id }); return respond(opts.assessment, { ok: true, assessment: ASSESSMENT }, [id]); },
      getSummary: function (id) { calls.push({ m: 'summary.get', id }); return respond(opts.summary, { ok: true, success: true, data: SUMMARY }, [id]); },
    },
    CompaniesRepository: { get: function (id) { calls.push({ m: 'company.get', id }); return respond(opts.company, { ok: true, company: COMPANY }, [id]); } },
    AiReportRepository: { getById: function (aid, rid) { calls.push({ m: 'report.getById', aid, rid }); return respond(opts.report, { ok: true, report: makeReport(opts.reportOver) }, [aid, rid]); } },
    views: {},
  } };
  win.print = function () { printed += 1; };
  new Function('window', VIEW_SRC)(win);
  const inst = win.KPYApp.views.AssessmentAiReportPrint.render(opts.aid || 'a-1', opts.rid || 'r-1');
  return { doc, win, calls, inst, app: doc.getElementById('app'), printed: function () { return printed; } };
}
function byId(ctx, id) { return ctx.doc.getElementById(id); }
async function loaded(opts) { const ctx = build(opts); await flush(); return ctx; }

// ════════════════════════════════════════════════════════════════════════════
// Route / veri yükleme
// ════════════════════════════════════════════════════════════════════════════
describe('print — route / veri yükleme', () => {
  test('R1. main.js print alt yolunu tanır', () => { assert.match(MAIN_SRC, /ai-reports.*print|AssessmentAiReportPrint\.render/s); assert.match(MAIN_SRC, /parts\[2\] === 'ai-reports'/); assert.match(MAIN_SRC, /parts\[4\] === 'print'/); });
  test('R2. render assessment.get çağırır (doğru id)', async () => { const ctx = await loaded({ aid: 'a-9' }); assert.ok(ctx.calls.some((c) => c.m === 'assessment.get' && c.id === 'a-9')); });
  test('R3. render report.getById çağırır (aid+rid)', async () => { const ctx = await loaded({ aid: 'a-9', rid: 'r-9' }); assert.ok(ctx.calls.some((c) => c.m === 'report.getById' && c.aid === 'a-9' && c.rid === 'r-9')); });
  test('R4. company.get ve summary.get çağrılır', async () => { const ctx = await loaded({}); assert.ok(ctx.calls.some((c) => c.m === 'company.get')); assert.ok(ctx.calls.some((c) => c.m === 'summary.get')); });
  test('R5. Rapor mismatch/404 → güvenli hata', async () => { const ctx = await loaded({ report: { ok: false, code: 'AI_REPORT_NOT_FOUND' } }); assert.ok(byId(ctx, 'ai-report-print-error')); assert.match(collectText(byId(ctx, 'ai-report-print-error')), /rapor bulunamadı/i); });
  test('R6. Assessment yüklenemezse güvenli hata', async () => { const ctx = await loaded({ assessment: { ok: false } }); assert.ok(byId(ctx, 'ai-report-print-error')); });
  test('R7. Snapshot istemez (kaynak taraması)', () => { assert.ok(!/inputSnapshot/i.test(VIEW_SRC)); assert.ok(!/comparisonSnapshot/i.test(VIEW_SRC)); assert.ok(!/getReportInput|report-input/i.test(VIEW_SRC)); });
  test('R8. Doğrudan Anthropic isteği yok', () => { assert.ok(!/api\.anthropic\.com/.test(VIEW_SRC)); assert.ok(!/\bfetch\s*\(/.test(VIEW_SRC)); });
  test('R9. API key kaynakta yok', () => { assert.ok(!/apiKey/i.test(VIEW_SRC)); });
  test('R10. Geç yanıt unmount sonrası DOM yazmaz', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = build({ assessment: function () { return p; } });
    ctx.inst.destroy();
    resolve({ ok: true, assessment: ASSESSMENT }); await flush();
    assert.equal(byId(ctx, 'ai-report-print-doc'), null);
  });
  test('R11. Retry butonu yeniden yükler', async () => {
    const ctx = await loaded({ assessment: { ok: false } });
    const before = ctx.calls.filter((c) => c.m === 'assessment.get').length;
    fire(byId(ctx, 'ai-report-print-retry'), 'click'); await flush();
    assert.ok(ctx.calls.filter((c) => c.m === 'assessment.get').length > before);
  });
  test('R12. Assessment\'a dön Router.navigate çağırır', async () => { const ctx = await loaded({}); fire(byId(ctx, 'ai-report-print-back'), 'click'); assert.ok(ctx.calls.some((c) => c.m === 'nav' && /assessments\/a-1/.test(c.h))); });
});

// ════════════════════════════════════════════════════════════════════════════
// Belge üst bilgisi
// ════════════════════════════════════════════════════════════════════════════
describe('print — belge üst bilgisi', () => {
  test('13. Tek h1 vardır', async () => { const ctx = await loaded({}); assert.equal(countTag(byId(ctx, 'ai-report-print-doc'), 'H1'), 1); });
  test('14. KPY Intelligence başlığı', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-title').textContent, /KPY Intelligence/); });
  test('15. Rapor alt başlığı', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-subtitle').textContent, /AI Destekli Kurumsal Performans/); });
  test('16. Firma adı', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-company-name').textContent, /Sentetik A\.Ş\./); });
  test('17. Firma kodu', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-company-code').textContent, /DEMO-KPY-001/); });
  test('18. Sektör', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-sector').textContent, /Üretim/); });
  test('19. Alt sektör', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-subsector').textContent, /Otomasyon/); });
  test('20. Şehir', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-city').textContent, /İstanbul/); });
  test('21. Assessment tarihi', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-assessment-date').textContent, /2026-07-10/); });
  test('22. Rapor versiyonu', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-version').textContent, /v2/); });
  test('23. Status Türkçe', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-status').textContent, /Uzman İncelemesi Bekliyor/); });
  test('24. Confidence Türkçe', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-confidence').textContent, /Orta/); });
  test('25. Provider Türkçe (Claude)', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-provider').textContent, /Claude/); });
  test('26. Generated date', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-generated').textContent, /2026-07-15/); });
  test('27. Approved date (yok → —)', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'ai-report-print-approved').textContent, '—'); });
  test('27b. Approved date (varsa gösterilir)', async () => { const ctx = await loaded({ reportOver: { status: 'approved', approvedAt: '2026-07-16T09:00:00Z' } }); assert.match(byId(ctx, 'ai-report-print-approved').textContent, /2026-07-16/); });
  test('28. Edited badge bilgisi', async () => { const ctx = await loaded({ reportOver: { hasEditedOutput: true } }); assert.match(byId(ctx, 'ai-report-print-edited').textContent, /Var/); });
  test('28b. Teknik UUID (generatedBy) basılmaz', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'ai-report-print-generated-by'), null, 'salt UUID ise oluşturan satırı olmamalı'); assert.ok(!/11111111-1111/.test(collectText(byId(ctx, 'ai-report-print-doc')))); });
  test('28c. İsim varsa oluşturan gösterilir', async () => { const ctx = await loaded({ reportOver: { generatedBy: 'Ayşe Uzman' } }); assert.match(byId(ctx, 'ai-report-print-generated-by').textContent, /Ayşe Uzman/); });
});

// ════════════════════════════════════════════════════════════════════════════
// Onay / superseded işaretleri
// ════════════════════════════════════════════════════════════════════════════
describe('print — onay durumu', () => {
  test('29. Review onaysız uyarısı', async () => { const ctx = await loaded({ reportOver: { status: 'review' } }); assert.match(collectText(byId(ctx, 'ai-report-print-status-notice')), /henüz.*onaylanmamıştır/i); });
  test('30. Approved onay metni', async () => { const ctx = await loaded({ reportOver: { status: 'approved', approvedAt: '2026-07-16T09:00:00Z' } }); assert.match(collectText(byId(ctx, 'ai-report-print-status-notice')), /onaylanmıştır/i); });
  test('31. Superseded geçmiş sürüm metni', async () => { const ctx = await loaded({ reportOver: { status: 'superseded', approvedAt: '2026-07-14T09:00:00Z' } }); assert.match(collectText(byId(ctx, 'ai-report-print-status-notice')), /geçmiş bir sürümdür/i); });
});

// ════════════════════════════════════════════════════════════════════════════
// Skor + boyut özeti
// ════════════════════════════════════════════════════════════════════════════
describe('print — skor ve boyutlar', () => {
  test('32. Genel skor (1 ondalık)', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'ai-report-print-overall-score').textContent, '68.5'); });
  test('33. Maturity Türkçe', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-maturity').textContent, /Yönetilen/); });
  test('34. Criteria completion (%)', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'ai-report-print-criteria-completion').textContent, '%85'); });
  test('35. Dimension completion', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'ai-report-print-dimension-completion').textContent, /8 \/ 8/); });
  test('36. Null score → Veri Yok', async () => { const ctx = await loaded({}); const t = collectText(byId(ctx, 'ai-report-print-dim-table')); assert.match(t, /Veri Yok/); });
  test('37. NaN gösterilmez', async () => { const ctx = await loaded({ summary: { ok: true, success: true, data: Object.assign({}, SUMMARY, { overall: Object.assign({}, SUMMARY.overall, { overallScore: NaN }) }) } }); assert.match(byId(ctx, 'ai-report-print-overall-score').textContent, /Veri Yok/); assert.ok(!/NaN/.test(byId(ctx, 'ai-report-print-overall-score').textContent)); });
  test('38. Infinity gösterilmez', async () => { const ctx = await loaded({ summary: { ok: true, success: true, data: Object.assign({}, SUMMARY, { overall: Object.assign({}, SUMMARY.overall, { overallScore: Infinity }) }) } }); assert.match(byId(ctx, 'ai-report-print-overall-score').textContent, /Veri Yok/); });
  test('39. Boyut tablosu vardır', async () => { const ctx = await loaded({}); assert.ok(byId(ctx, 'ai-report-print-dim-table')); assert.equal(byId(ctx, 'ai-report-print-dim-table').tagName, 'TABLE'); });
  test('40. Boyut adı', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-dim-table')), /Strateji/); });
  test('41. Boyut kodu', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-dim-table')), /STRATEGY/); });
  test('42. Boyut skoru 1 ondalık', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-dim-table')), /78\.4/); });
  test('42b. Tablo caption/erişilebilir başlık', async () => { const ctx = await loaded({}); assert.ok(findNode(byId(ctx, 'ai-report-print-dim-table'), (n) => n.tagName === 'CAPTION')); });
});

// ════════════════════════════════════════════════════════════════════════════
// AI rapor bölümleri
// ════════════════════════════════════════════════════════════════════════════
describe('print — AI rapor bölümleri', () => {
  test('43. Yönetici özeti', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-exec')), /Yönetici özeti metni/); });
  test('44. Strengths', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-strengths')), /Güçlü alan/); });
  test('44b. Strength skoru 1 ondalık', async () => { const ctx = await loaded({}); const t = collectText(byId(ctx, 'ai-report-print-strengths')); assert.match(t, /78\.5/); assert.ok(!/78\.456/.test(t)); });
  test('45. Development', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-developments')), /Gelişim alanı/); });
  test('46. Risks', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-risks')), /Risk başlığı/); });
  test('47. Priority actions', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-actions')), /Birinci aksiyon/); });
  test('48. Comparison commentary', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-comparison')), /Kıyaslama yorumu/); });
  test('49. Short roadmap', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-short')), /Kısa madde/); });
  test('50. Medium roadmap', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-medium')), /Orta madde/); });
  test('51. Data quality warnings (gizlenmez)', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-warnings')), /Uyarı mesajı/); assert.match(collectText(byId(ctx, 'ai-report-print-warnings')), /LIMITED_COMPARISON_DATA/); });
  test('52. Disclaimer', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-disclaimer')), /karar desteği/i); });
  test('53. Severity Türkçe', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'ai-report-print-risks')), /Yüksek/); });
  test('54. Timeframe Türkçe', async () => { const ctx = await loaded({}); const t = collectText(byId(ctx, 'ai-report-print-actions')); assert.match(t, /Kısa Vadeli/); assert.match(t, /Orta Vadeli/); });
  test('55. Action priority sırası (1 önce)', async () => { const ctx = await loaded({}); const t = collectText(byId(ctx, 'ai-report-print-actions')); assert.ok(t.indexOf('Birinci aksiyon') < t.indexOf('İkinci aksiyon')); });
  test('56. Roadmap order sırası', async () => { const ctx = await loaded({ reportOver: { output: baseOutput({ shortTermRoadmap: [{ order: 2, action: 'İkinci' }, { order: 1, action: 'Birinci' }] }) } }); const t = collectText(byId(ctx, 'ai-report-print-short')); assert.ok(t.indexOf('Birinci') < t.indexOf('İkinci')); });
});

// ════════════════════════════════════════════════════════════════════════════
// Toolbar / print / durumlar
// ════════════════════════════════════════════════════════════════════════════
describe('print — toolbar ve durumlar', () => {
  test('57. Assessment\'a dön butonu', async () => { const ctx = await loaded({}); assert.ok(byId(ctx, 'ai-report-print-back')); assert.equal(byId(ctx, 'ai-report-print-back').tagName, 'BUTTON'); });
  test('58. Yazdır butonu (gerçek button)', async () => { const ctx = await loaded({}); assert.ok(byId(ctx, 'ai-report-print-do')); assert.equal(byId(ctx, 'ai-report-print-do').type, 'button'); });
  test('59. window.print çağrılır', async () => { const ctx = await loaded({}); fire(byId(ctx, 'ai-report-print-do'), 'click'); assert.equal(ctx.printed(), 1); });
  test('60. Otomatik print yok', async () => { const ctx = await loaded({}); assert.equal(ctx.printed(), 0); });
  test('61. Failed rapor yazdırılamaz', async () => { const ctx = await loaded({ reportOver: { status: 'failed', output: null } }); assert.match(collectText(byId(ctx, 'ai-report-print-error')), /yazdırılamaz/i); });
  test('62. Generating rapor yazdırılamaz', async () => { const ctx = await loaded({ reportOver: { status: 'generating', output: null } }); assert.match(collectText(byId(ctx, 'ai-report-print-error')), /yazdırılamaz/i); });
  test('63. Loading mesajı (ilk anda)', () => { const ctx = build({}); assert.ok(byId(ctx, 'ai-report-print-loading')); assert.equal(byId(ctx, 'ai-report-print-loading').getAttribute('aria-live'), 'polite'); });
  test('64. Error role=alert', async () => { const ctx = await loaded({ report: { ok: false, code: 'AI_REPORT_NOT_FOUND' } }); assert.equal(byId(ctx, 'ai-report-print-error').getAttribute('role'), 'alert'); });
  test('65. Retry butonu error\'da var', async () => { const ctx = await loaded({ report: { ok: false, code: 'AI_REPORT_NOT_FOUND' } }); assert.ok(byId(ctx, 'ai-report-print-retry')); });
});

// ════════════════════════════════════════════════════════════════════════════
// Güvenlik / XSS
// ════════════════════════════════════════════════════════════════════════════
describe('print — güvenlik', () => {
  test('66. innerHTML/insertAdjacentHTML kullanılmaz', () => { assert.ok(!/innerHTML/.test(VIEW_SRC)); assert.ok(!/insertAdjacentHTML/.test(VIEW_SRC)); assert.ok(!/document\.write/.test(VIEW_SRC)); });
  test('67. script metni inert', async () => { const ctx = await loaded({ reportOver: { output: baseOutput({ executiveSummary: '<script>window.__p=1</script>' }) } }); const node = findNode(byId(ctx, 'ai-report-print-exec'), (n) => n.textContent && n.textContent.indexOf('<script>') !== -1); assert.ok(node && node._children.length === 0); assert.equal(global.window && global.window.__p, undefined); });
  test('68. onerror inert', async () => { const ctx = await loaded({ reportOver: { output: baseOutput({ disclaimer: '<img src=x onerror=alert(1)>' }) } }); const node = findNode(byId(ctx, 'ai-report-print-disclaimer'), (n) => n.textContent && n.textContent.indexOf('onerror') !== -1); assert.ok(node && node._children.length === 0); });
  test('69. Snapshot DOM\'a girmez', async () => { const rep = makeReport(); rep.inputSnapshot = { s: 'ZZSNAP' }; rep.comparisonSnapshot = { s: 'ZZCOMP' }; const ctx = await loaded({ report: { ok: true, report: rep } }); const t = collectText(ctx.app); assert.ok(!/ZZSNAP/.test(t) && !/ZZCOMP/.test(t)); });
  test('70. API key DOM\'a girmez', async () => { const rep = makeReport(); rep.apiKey = 'sk-ant-LEAK'; const ctx = await loaded({ report: { ok: true, report: rep } }); assert.ok(!/sk-ant-LEAK/.test(collectText(ctx.app))); });
  test('71. Prompt DOM\'a girmez', async () => { const rep = makeReport(); rep.systemPrompt = 'ZZPROMPT'; const ctx = await loaded({ report: { ok: true, report: rep } }); assert.ok(!/ZZPROMPT/.test(collectText(ctx.app))); });
  test('72. Console log yok', () => { assert.ok(!/console\.log/.test(VIEW_SRC)); });
  test('73. require / pg yok (tarayıcı view)', () => { assert.ok(!/require\(/.test(VIEW_SRC)); });
});

// ════════════════════════════════════════════════════════════════════════════
// A11y / responsive / regresyon
// ════════════════════════════════════════════════════════════════════════════
describe('print — a11y / responsive / regresyon', () => {
  test('74. Belge main role=document ve h2 bölümleri', async () => { const ctx = await loaded({}); const doc = byId(ctx, 'ai-report-print-doc'); assert.equal(doc.tagName, 'MAIN'); assert.ok(countTag(doc, 'H2') >= 5); });
  test('75. Table caption erişilebilir', async () => { const ctx = await loaded({}); assert.ok(findNode(byId(ctx, 'ai-report-print-dim-table'), (n) => n.tagName === 'CAPTION')); });
  test('76. Status yalnız renk değil, metin var', async () => { const ctx = await loaded({}); assert.ok(byId(ctx, 'ai-report-print-status-notice').textContent.trim().length > 0 || collectText(byId(ctx, 'ai-report-print-status-notice')).trim().length > 0); });
  test('77. Skorlar metinle aktarılır (progress-only değil)', async () => { const ctx = await loaded({}); assert.ok(byId(ctx, 'ai-report-print-overall-score').textContent.trim().length > 0); });
  test('78. Uzun metin longtext sınıfı', async () => { const ctx = await loaded({}); assert.ok(findNode(byId(ctx, 'ai-report-print-exec'), (n) => typeof n.className === 'string' && n.className.indexOf('ai-print-longtext') !== -1)); });
  test('82. Mevcut AI report view print butonu ekler (guard\'sız kırmaz)', () => { assert.match(DETAIL_SRC, /ai-report-print-btn/); assert.match(DETAIL_SRC, /ai-reports\/' \+ r\.id \+ '\/print/); });
  test('83. Canlı Anthropic çağrısı yok (statik)', () => { assert.ok(!/https?:\/\/api\.anthropic/.test(VIEW_SRC)); });
  test('84. DB/secret yok', () => { assert.ok(!/DATABASE_URL/.test(VIEW_SRC)); assert.ok(!/SESSION_SECRET/.test(VIEW_SRC)); });
  test('85. Odak belge başlığına taşınabilir (tabindex -1)', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'ai-report-print-title').getAttribute('tabindex'), '-1'); });
});
