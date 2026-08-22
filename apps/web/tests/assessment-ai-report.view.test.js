'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-ai-report.view.js'), 'utf8');

// ── Mock DOM (innerHTML kullanmayan clearNode için firstChild/removeChild destekli) ──
function buildMockDocument() {
  const ids = {};
  function register(node) {
    if (!node) return;
    if (node.id) ids[node.id] = node;
    (node._children || []).forEach(register);
  }
  function unregister(node) {
    if (!node) return;
    if (node.id && ids[node.id] === node) delete ids[node.id];
    (node._children || []).forEach(unregister);
  }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(),
      _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '', type: '', disabled: false, _focused: false,
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      appendChild: function (c) { this._children.push(c); register(c); return c; },
      insertBefore: function (n, ref) { const i = this._children.indexOf(ref); if (i >= 0) this._children.splice(i, 0, n); else this._children.push(n); register(n); return n; },
      removeChild: function (c) { const i = this._children.indexOf(c); if (i >= 0) { this._children.splice(i, 1); unregister(c); } return c; },
      addEventListener: function (t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      remove: function () {}, focus: function () { this._focused = true; },
    };
    Object.defineProperty(el, 'firstChild', { get: function () { return this._children[0] || null; } });
    return el;
  }
  return {
    createElement: function (t) { return makeEl(t); },
    getElementById: function (id) { return ids[id] || null; },
    body: makeEl('body'), _ids: ids,
  };
}

function fire(el, type) {
  if (!el || !el._listeners[type]) return;
  el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el, key: '' }); });
}

// DOM ağacında metin/düğüm arama.
function collectText(node) {
  if (!node) return '';
  let t = node.textContent || '';
  (node._children || []).forEach(function (c) { t += ' ' + collectText(c); });
  return t;
}
function findNode(node, pred) {
  if (!node) return null;
  if (pred(node)) return node;
  const kids = node._children || [];
  for (let i = 0; i < kids.length; i++) { const r = findNode(kids[i], pred); if (r) return r; }
  return null;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 10); i++) await tick(); }

const VIEWER = ['assessments.view'];
const EXPERT = ['assessments.view', 'assessments.edit'];
const ADMIN = ['assessments.view', 'assessments.edit', 'assessments.manage'];

const OUTPUT = {
  executiveSummary: 'Firma genel olarak yönetilen olgunluk seviyesindedir.',
  strengths: [{ title: 'Strateji güçlü', dimensionCode: 'STRATEGY', score: 78.456, evidence: 'STRATEGY boyutunda yüksek puan.' }],
  developmentAreas: [{ title: 'Veri yönetimi zayıf', dimensionCode: 'DATA', score: 55, evidence: 'DATA boyutunda düşük puan.' }],
  risks: [{ title: 'Veri yönetişimi riski', severity: 'high', evidence: 'Düşük veri skoru risk yaratır.' }],
  priorityActions: [
    { priority: 2, title: 'Yetenek programı başlat', timeframe: 'medium', rationale: 'PEOPLE boyutu düşük.', relatedDimensionCodes: ['PEOPLE'] },
    { priority: 1, title: 'Veri stratejisi oluştur', timeframe: 'short', rationale: 'DATA boyutu düşük.', relatedDimensionCodes: ['DATA'] },
  ],
  comparisonCommentary: 'Akran ortalamasının üzerinde konumlanmaktadır.',
  shortTermRoadmap: [{ order: 1, action: 'Veri envanteri çıkar.' }],
  mediumTermRoadmap: [{ order: 1, action: 'Yönetişim çerçevesi kur.' }],
  dataQualityWarnings: [{ code: 'LIMITED_COMPARISON_DATA', message: 'Karşılaştırma örneklemi sınırlıdır.' }],
  confidenceLevel: 'medium',
  disclaimer: 'Bu rapor karar desteği amaçlıdır ve yetkili uzman incelemesi gerektirir.',
};

function makeReport(over) {
  return Object.assign({
    id: 'r-1', assessmentId: 'a-1', version: 1, status: 'review', provider: 'anthropic',
    modelName: 'claude-sonnet-5', promptVersion: 'kpy-report-v1', confidenceLevel: 'medium',
    output: OUTPUT, originalOutput: OUTPUT, hasEditedOutput: false, errorMessage: null,
    generatedAt: '2026-07-14T10:00:00Z', approvedAt: null, generatedBy: 'u-1', approvedBy: null,
    createdAt: '2026-07-14T10:00:00Z', updatedAt: '2026-07-14T10:00:00Z',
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

// opts: { perms, assessment, items, latest, reports(map by id), generate, generateReport, listSeq, getById, getLatest, list }
function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument();
  global.document = doc;
  const repoCalls = [];
  const items = opts.items !== undefined ? opts.items : [];
  const reportsById = opts.reports || {};
  const defaultLatest = opts.latest !== undefined ? opts.latest : (items[0] ? (reportsById[items[0].id] || makeReport({ id: items[0].id, version: items[0].version })) : null);
  let listCall = 0;

  const repo = {
    generate: function (id) {
      repoCalls.push({ m: 'generate', id });
      return respond(opts.generate, { ok: true, report: opts.generateReport || makeReport({ id: 'r-new', version: 1 }) }, [id]);
    },
    list: function (id, o) {
      repoCalls.push({ m: 'list', id, o });
      if (Array.isArray(opts.listSeq)) {
        const v = opts.listSeq[Math.min(listCall, opts.listSeq.length - 1)];
        listCall += 1;
        return respond(v, v, [id, o]);
      }
      return respond(opts.list, { ok: true, items: items, total: items.length, limit: 50, offset: 0 }, [id, o]);
    },
    getLatest: function (id) {
      repoCalls.push({ m: 'getLatest', id });
      const def = defaultLatest ? { ok: true, report: defaultLatest } : { ok: false, error: 'yok', code: 'AI_REPORT_NOT_FOUND' };
      return respond(opts.getLatest, def, [id]);
    },
    getById: function (id, rid) {
      repoCalls.push({ m: 'getById', id, rid });
      const rep = reportsById[rid] || makeReport({ id: rid });
      return respond(opts.getById, { ok: true, report: rep }, [id, rid]);
    },
  };

  const win = { KPYApp: {
    State: { _s: { permissions: opts.perms || EXPERT }, get: function (k) { return this._s[k]; }, set: function (k, v) { this._s[k] = v; } },
    AiReportRepository: repo,
    views: {},
  } };
  new Function('window', VIEW_SRC)(win);

  const container = doc.createElement('div');
  container.id = 'ai-host';
  const inst = win.KPYApp.views.AssessmentAiReport.mount(container, opts.assessment || { id: 'a-1', isArchived: false });
  return { doc, repo, repoCalls, win, container, inst };
}

function byId(ctx, id) { return ctx.doc.getElementById(id); }

// ════════════════════════════════════════════════════════════════════════════
// Başlık / açıklama / boş durum / izin
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — başlık ve boş durum', () => {
  test('19. AI rapor başlığı görünür', async () => {
    const ctx = build({ items: [] }); await flush();
    const h = byId(ctx, 'ai-report-heading');
    assert.ok(h && /AI Destekli Kurumsal Performans Raporu/.test(h.textContent));
  });

  test('20. Karar desteği / uzman incelemesi açıklaması görünür', async () => {
    const ctx = build({ items: [] }); await flush();
    const sub = byId(ctx, 'ai-report-subtitle');
    assert.ok(sub);
    assert.match(sub.textContent, /karar desteği/i);
    assert.match(sub.textContent, /uzman/i);
    assert.match(sub.textContent, /nihai karar verici değildir/i);
  });

  test('21. Boş durum görünür (rapor yok)', async () => {
    const ctx = build({ items: [] }); await flush();
    assert.ok(byId(ctx, 'ai-report-empty'));
    assert.match(byId(ctx, 'ai-report-empty-title').textContent, /Henüz AI raporu oluşturulmamış/);
  });

  test('22. Viewer generate butonunu göremez', async () => {
    const ctx = build({ perms: VIEWER, items: [] }); await flush();
    assert.equal(byId(ctx, 'ai-report-generate-btn'), null);
  });

  test('22b. Viewer boş durumda yetki mesajı görür', async () => {
    const ctx = build({ perms: VIEWER, items: [] }); await flush();
    assert.match(collectText(byId(ctx, 'ai-report-empty')), /yetkiniz bulunmuyor/i);
  });

  test('23. Field expert generate butonunu görür', async () => {
    const ctx = build({ perms: EXPERT, items: [] }); await flush();
    assert.ok(byId(ctx, 'ai-report-generate-btn'));
  });

  test('24. Admin generate butonunu görür', async () => {
    const ctx = build({ perms: ADMIN, items: [] }); await flush();
    assert.ok(byId(ctx, 'ai-report-generate-btn'));
  });

  test('24b. Arşivli değerlendirmede generate butonu görünmez', async () => {
    const ctx = build({ perms: EXPERT, items: [], assessment: { id: 'a-1', isArchived: true } }); await flush();
    assert.equal(byId(ctx, 'ai-report-generate-btn'), null);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Generate akışı
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — generate akışı', () => {
  function openConfirmAndYes(ctx) {
    fire(byId(ctx, 'ai-report-generate-btn'), 'click');
    fire(byId(ctx, 'ai-report-confirm-yes'), 'click');
  }

  test('25. Generate doğru repository metodunu çağırır', async () => {
    const ctx = build({ perms: EXPERT, items: [], listSeq: [{ ok: true, items: [], total: 0, limit: 50, offset: 0 }, { ok: true, items: [listItem({ id: 'r-new' })], total: 1, limit: 50, offset: 0 }] });
    await flush();
    openConfirmAndYes(ctx);
    await flush();
    assert.ok(ctx.repoCalls.some((c) => c.m === 'generate'));
  });

  test('26. Çift tık (confirm-yes) tek generate isteği yapar', async () => {
    let resolve;
    const p = new Promise((r) => { resolve = r; });
    const ctx = build({ perms: EXPERT, items: [], generate: function () { return p; } });
    await flush();
    fire(byId(ctx, 'ai-report-generate-btn'), 'click');
    fire(byId(ctx, 'ai-report-confirm-yes'), 'click');
    fire(byId(ctx, 'ai-report-confirm-yes'), 'click');
    await tick();
    assert.equal(ctx.repoCalls.filter((c) => c.m === 'generate').length, 1);
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) });
  });

  test('27. Generate sırasında buton disabled + loading mesajı', async () => {
    let resolve;
    const p = new Promise((r) => { resolve = r; });
    const ctx = build({ perms: EXPERT, items: [], generate: function () { return p; } });
    await flush();
    fire(byId(ctx, 'ai-report-generate-btn'), 'click');
    fire(byId(ctx, 'ai-report-confirm-yes'), 'click');
    await tick();
    assert.equal(byId(ctx, 'ai-report-generate-btn').disabled, true);
    assert.match(byId(ctx, 'ai-report-generate-status').textContent, /analiz ediyor|birkaç dakika/i);
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) });
  });

  test('28. Loading mesajı aria-live taşır', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = build({ perms: EXPERT, items: [], generate: function () { return p; } });
    await flush();
    fire(byId(ctx, 'ai-report-generate-btn'), 'click');
    fire(byId(ctx, 'ai-report-confirm-yes'), 'click');
    await tick();
    assert.equal(byId(ctx, 'ai-report-generate-status').getAttribute('aria-live'), 'polite');
    resolve({ ok: true, report: makeReport({ id: 'r-new' }) });
  });

  test('29. Başarılı generate sonrası liste yeniden yüklenir', async () => {
    const ctx = build({ perms: EXPERT, items: [], listSeq: [{ ok: true, items: [], total: 0, limit: 50, offset: 0 }, { ok: true, items: [listItem({ id: 'r-new' })], total: 1, limit: 50, offset: 0 }] });
    await flush();
    openConfirmAndYes(ctx);
    await flush();
    assert.equal(ctx.repoCalls.filter((c) => c.m === 'list').length, 2);
  });

  test('30. Başarılı generate sonrası yeni rapor seçilir ve içerik render edilir', async () => {
    const ctx = build({ perms: EXPERT, items: [], generateReport: makeReport({ id: 'r-new', version: 1 }), listSeq: [{ ok: true, items: [], total: 0, limit: 50, offset: 0 }, { ok: true, items: [listItem({ id: 'r-new' })], total: 1, limit: 50, offset: 0 }] });
    await flush();
    openConfirmAndYes(ctx);
    await flush();
    assert.ok(byId(ctx, 'ai-report-exec-summary'), 'yeni rapor içeriği render edilmeli');
    const sel = byId(ctx, 'ai-report-version-r-new');
    assert.ok(sel && sel.getAttribute('aria-current') === 'true', 'yeni sürüm seçili işaretlenmeli');
    assert.match(byId(ctx, 'ai-report-generate-status').textContent, /oluşturuldu/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Generate hata mesajları
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — generate hata mesajları', () => {
  function genError(code) {
    const ctx = build({ perms: EXPERT, items: [], generate: { ok: false, error: 'ham teknik mesaj at line 5', code: code } });
    return ctx;
  }
  async function runGen(ctx) {
    await flush();
    fire(byId(ctx, 'ai-report-generate-btn'), 'click');
    fire(byId(ctx, 'ai-report-confirm-yes'), 'click');
    await flush();
    return byId(ctx, 'ai-report-error');
  }

  test('31. ASSESSMENT_SUMMARY_REQUIRED mesajı', async () => {
    const err = await runGen(genError('ASSESSMENT_SUMMARY_REQUIRED'));
    assert.match(collectText(err), /özeti hesaplanmalıdır/i);
  });
  test('32. ASSESSMENT_SCORES_REQUIRED mesajı', async () => {
    const err = await runGen(genError('ASSESSMENT_SCORES_REQUIRED'));
    assert.match(collectText(err), /kriter puanı gereklidir/i);
  });
  test('33. AI_PROVIDER_CONFIGURATION_REQUIRED mesajı', async () => {
    const err = await runGen(genError('AI_PROVIDER_CONFIGURATION_REQUIRED'));
    assert.match(collectText(err), /yapılandırılmamış/i);
  });
  test('34. AI_PROVIDER_AUTHENTICATION_FAILED mesajı', async () => {
    const err = await runGen(genError('AI_PROVIDER_AUTHENTICATION_FAILED'));
    assert.match(collectText(err), /doğrulanamadı/i);
  });
  test('35. AI_PROVIDER_RATE_LIMITED mesajı', async () => {
    const err = await runGen(genError('AI_PROVIDER_RATE_LIMITED'));
    assert.match(collectText(err), /yoğun/i);
  });
  test('36. AI_PROVIDER_TIMEOUT mesajı', async () => {
    const err = await runGen(genError('AI_PROVIDER_TIMEOUT'));
    assert.match(collectText(err), /zaman aşımına/i);
  });
  test('37. AI_PROVIDER_RESPONSE_TRUNCATED mesajı', async () => {
    const err = await runGen(genError('AI_PROVIDER_RESPONSE_TRUNCATED'));
    assert.match(collectText(err), /tamamlayamadı/i);
  });
  test('37b. AI_REPORT_ASSESSMENT_ARCHIVED mesajı', async () => {
    const err = await runGen(genError('AI_REPORT_ASSESSMENT_ARCHIVED'));
    assert.match(collectText(err), /arşivlenmiş/i);
  });
  test('37c. 403/FORBIDDEN mesajı', async () => {
    const err = await runGen(genError('FORBIDDEN'));
    assert.match(collectText(err), /yetkiniz bulunmuyor/i);
  });
  test('38. Bilinmeyen kod → güvenli genel mesaj', async () => {
    const err = await runGen(genError('SOME_UNKNOWN_CODE'));
    assert.match(collectText(err), /beklenmeyen bir sorun/i);
  });
  test('39. Hata mesajında stack/ham teknik metin sızmaz', async () => {
    const err = await runGen(genError('AI_REPORT_GENERATION_FAILED'));
    const t = collectText(err);
    assert.ok(!/at line/i.test(t), 'ham mesaj sızmamalı');
    assert.ok(!/\bat \w/.test(t), 'stack sızmamalı');
  });
  test('40. Hata mesajında API key / model gösterilmez', async () => {
    const ctx = build({ perms: EXPERT, items: [], generate: { ok: false, error: 'apiKey=sk-ant-SECRET model=claude-x', code: 'AI_REPORT_GENERATION_FAILED' } });
    const err = await runGen(ctx);
    const t = collectText(err);
    assert.ok(!/sk-ant/i.test(t), 'API key sızmamalı');
    assert.ok(!/apiKey/i.test(t), 'apiKey kelimesi görünmemeli');
  });
  test('40b. role=alert hata kutusu', async () => {
    const err = await runGen(genError('AI_REPORT_GENERATION_FAILED'));
    assert.equal(err.getAttribute('role'), 'alert');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Latest / versiyon geçmişi
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — latest ve versiyon geçmişi', () => {
  test('41. Latest rapor yüklenir ve içerik görünür', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1', version: 1 })], latest: makeReport({ id: 'r-1' }) });
    await flush();
    assert.ok(ctx.repoCalls.some((c) => c.m === 'getLatest'));
    assert.ok(byId(ctx, 'ai-report-exec-summary'));
  });

  test('42. Latest 404 → boş durum (teknik hata değil)', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], getLatest: { ok: false, error: 'yok', code: 'AI_REPORT_NOT_FOUND' } });
    await flush();
    assert.ok(byId(ctx, 'ai-report-empty'));
    const err = byId(ctx, 'ai-report-error');
    assert.ok(!err || err.style.display === 'none', '404 üst hata olarak gösterilmemeli');
  });

  test('42b. Liste boş → boş durum', async () => {
    const ctx = build({ perms: EXPERT, items: [] }); await flush();
    assert.ok(byId(ctx, 'ai-report-empty'));
  });

  test('43. Versiyon listesi yeni→eski sırada', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({ perms: EXPERT, items: items, reports: { 'r-2': makeReport({ id: 'r-2', version: 2 }), 'r-1': makeReport({ id: 'r-1', version: 1 }) }, latest: makeReport({ id: 'r-2', version: 2 }) });
    await flush();
    const hist = byId(ctx, 'ai-report-history');
    // İlk buton v2 olmalı (en yeni üstte).
    const firstBtn = findNode(hist, (n) => n.tagName === 'BUTTON');
    assert.ok(firstBtn && /v2/.test(collectText(firstBtn)));
  });

  test('44. Versiyon tıklaması getById çağırır', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({ perms: EXPERT, items: items, reports: { 'r-2': makeReport({ id: 'r-2', version: 2 }), 'r-1': makeReport({ id: 'r-1', version: 1 }) }, latest: makeReport({ id: 'r-2', version: 2 }) });
    await flush();
    fire(byId(ctx, 'ai-report-version-r-1'), 'click');
    await flush();
    assert.ok(ctx.repoCalls.some((c) => c.m === 'getById' && c.rid === 'r-1'));
  });

  test('45. Seçili versiyon aria-current ile işaretlenir', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({ perms: EXPERT, items: items, reports: { 'r-2': makeReport({ id: 'r-2', version: 2 }), 'r-1': makeReport({ id: 'r-1', version: 1 }) }, latest: makeReport({ id: 'r-2', version: 2 }) });
    await flush();
    assert.equal(byId(ctx, 'ai-report-version-r-2').getAttribute('aria-current'), 'true');
    fire(byId(ctx, 'ai-report-version-r-1'), 'click');
    await flush();
    assert.equal(byId(ctx, 'ai-report-version-r-1').getAttribute('aria-current'), 'true');
  });

  test('46. Eski sürüm seçilince uyarı notu görünür', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({ perms: EXPERT, items: items, reports: { 'r-2': makeReport({ id: 'r-2', version: 2 }), 'r-1': makeReport({ id: 'r-1', version: 1 }) }, latest: makeReport({ id: 'r-2', version: 2 }) });
    await flush();
    fire(byId(ctx, 'ai-report-version-r-1'), 'click');
    await flush();
    assert.ok(byId(ctx, 'ai-report-old-version-note'));
    assert.match(collectText(byId(ctx, 'ai-report-old-version-note')), /geçmiş bir rapor sürümü/i);
  });

  test('47. En güncel sürüme dön butonu latest yükler', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({ perms: EXPERT, items: items, reports: { 'r-2': makeReport({ id: 'r-2', version: 2 }), 'r-1': makeReport({ id: 'r-1', version: 1 }) }, latest: makeReport({ id: 'r-2', version: 2 }) });
    await flush();
    fire(byId(ctx, 'ai-report-version-r-1'), 'click');
    await flush();
    const back = byId(ctx, 'ai-report-back-to-latest');
    assert.ok(back);
    const before = ctx.repoCalls.filter((c) => c.m === 'getLatest').length;
    fire(back, 'click');
    await flush();
    assert.ok(ctx.repoCalls.filter((c) => c.m === 'getLatest').length > before);
    assert.equal(byId(ctx, 'ai-report-old-version-note'), null, 'latest\'e dönünce eski sürüm notu kalkmalı');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Rapor içerik bölümleri
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — içerik bölümleri', () => {
  function loaded() {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1' }) });
    return ctx;
  }
  test('48. Yönetici özeti render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-exec-summary')), /yönetilen olgunluk/i); });
  test('49. Güçlü alanlar render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-strengths')), /Strateji güçlü/); });
  test('50. Gelişim alanları render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-developments')), /Veri yönetimi zayıf/); });
  test('51. Riskler render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-risks')), /Veri yönetişimi riski/); });
  test('52. Öncelikli aksiyonlar render (priority sırasıyla)', async () => {
    const ctx = loaded(); await flush();
    const sec = byId(ctx, 'ai-report-actions');
    const txt = collectText(sec);
    assert.match(txt, /Veri stratejisi oluştur/);
    // priority 1 (Veri stratejisi) priority 2'den (Yetenek) önce gelmeli
    assert.ok(txt.indexOf('Veri stratejisi') < txt.indexOf('Yetenek programı'));
  });
  test('53. Kıyaslama yorumu render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-comparison')), /ortalamasının üzerinde/i); });
  test('54. Kısa vadeli yol haritası render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-short-roadmap')), /Veri envanteri/); });
  test('55. Orta vadeli yol haritası render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-medium-roadmap')), /Yönetişim çerçevesi/); });
  test('56. Veri kalitesi uyarıları render', async () => { const ctx = loaded(); await flush(); const t = collectText(byId(ctx, 'ai-report-warnings')); assert.match(t, /örneklemi sınırlıdır/i); assert.match(t, /LIMITED_COMPARISON_DATA/); });
  test('57. Disclaimer render', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-disclaimer')), /karar desteği/i); });

  test('58. Confidence Türkçe (medium → Orta)', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-confidence-badge')), /Orta/); });
  test('59. Status Türkçe (review → Uzman İncelemesi Bekliyor)', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Uzman İncelemesi Bekliyor/); });
  test('60. Severity Türkçe (high → Yüksek)', async () => { const ctx = loaded(); await flush(); assert.match(collectText(byId(ctx, 'ai-report-risks')), /Yüksek/); });
  test('61. Timeframe Türkçe (short → Kısa Vadeli / medium → Orta Vadeli)', async () => { const ctx = loaded(); await flush(); const t = collectText(byId(ctx, 'ai-report-actions')); assert.match(t, /Kısa Vadeli/); assert.match(t, /Orta Vadeli/); });
  test('62. Skor en fazla bir ondalık gösterilir (78.456 → 78.5)', async () => {
    const ctx = loaded(); await flush();
    const t = collectText(byId(ctx, 'ai-report-strengths'));
    assert.match(t, /78\.5/);
    assert.ok(!/78\.456/.test(t), 'ham çok ondalıklı skor gösterilmemeli');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Durum kartı / failed / generating / edited / snapshot
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — durum kartı ve özel durumlar', () => {
  test('63. Failed status güvenli görünür (ham errorMessage sızmaz)', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1', status: 'failed' })], latest: makeReport({ id: 'r-1', status: 'failed', output: null, errorMessage: 'SECRET_RAW_SQL at line 9' }) });
    await flush();
    assert.ok(byId(ctx, 'ai-report-failed'));
    const t = collectText(byId(ctx, 'ai-report-content'));
    assert.ok(!/SECRET_RAW_SQL/.test(t), 'ham errorMessage sızmamalı');
    assert.ok(!/at line/i.test(t));
  });

  test('63b. Failed durumda yetkiliye yeni sürüm butonu görünür', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1', status: 'failed' })], latest: makeReport({ id: 'r-1', status: 'failed', output: null }) });
    await flush();
    assert.ok(byId(ctx, 'ai-report-generate-btn'));
  });

  test('64. Generating status görünür + yenile butonu (polling yok)', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1', status: 'generating' })], latest: makeReport({ id: 'r-1', status: 'generating', output: null }) });
    await flush();
    assert.ok(byId(ctx, 'ai-report-generating'));
    assert.ok(byId(ctx, 'ai-report-refresh'));
    assert.ok(!/setInterval/.test(VIEW_SRC), 'polling (setInterval) olmamalı');
    assert.ok(!/setTimeout/.test(VIEW_SRC), 'polling (setTimeout) olmamalı');
  });

  test('65. Düzenlenmiş içerik rozeti görünür', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1', hasEditedOutput: true })], latest: makeReport({ id: 'r-1', hasEditedOutput: true }) });
    await flush();
    assert.ok(byId(ctx, 'ai-report-edited-badge'));
  });

  test('66. Onay tarihi durum kartında görünür', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1', status: 'approved', approvedAt: '2026-07-15T09:00:00Z' })], latest: makeReport({ id: 'r-1', status: 'approved', approvedAt: '2026-07-15T09:00:00Z' }) });
    await flush();
    assert.match(collectText(byId(ctx, 'ai-report-status-card')), /2026-07-15/);
    assert.match(collectText(byId(ctx, 'ai-report-status-badge')), /Onaylandı/);
  });

  test('66b. Provider Türkçeleştirilir (anthropic → Claude), model küçük ikincil bilgi', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1' }) });
    await flush();
    assert.match(collectText(byId(ctx, 'ai-report-status-card')), /Claude/);
    assert.match(collectText(byId(ctx, 'ai-report-model-name')), /claude-sonnet-5/);
  });

  test('67. input snapshot render edilmez', async () => {
    const rep = makeReport({ id: 'r-1' });
    rep.inputSnapshot = { secretMarker: 'ZZINPUTZZ' };
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: rep });
    await flush();
    assert.ok(!/ZZINPUTZZ/.test(collectText(ctx.container)), 'input snapshot sızmamalı');
  });

  test('68. comparison snapshot render edilmez', async () => {
    const rep = makeReport({ id: 'r-1' });
    rep.comparisonSnapshot = { secretMarker: 'ZZCOMPZZ' };
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: rep });
    await flush();
    assert.ok(!/ZZCOMPZZ/.test(collectText(ctx.container)), 'comparison snapshot sızmamalı');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// XSS / güvenlik
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — XSS ve güvenlik', () => {
  test('69. Kaynak innerHTML / insertAdjacentHTML kullanmaz', () => {
    assert.ok(!/innerHTML/.test(VIEW_SRC), 'innerHTML kullanılmamalı');
    assert.ok(!/insertAdjacentHTML/.test(VIEW_SRC), 'insertAdjacentHTML kullanılmamalı');
    assert.ok(!/document\.write/.test(VIEW_SRC), 'document.write kullanılmamalı');
  });

  test('70. AI script metni HTML olarak çalışmaz (textContent literal)', async () => {
    const out = Object.assign({}, OUTPUT, { strengths: [{ title: '<script>window.__x=1</script>', dimensionCode: 'A', score: 50, evidence: 'e' }] });
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1', output: out }) });
    await flush();
    const node = findNode(byId(ctx, 'ai-report-strengths'), (n) => n.textContent && n.textContent.indexOf('<script>') !== -1);
    assert.ok(node, 'zararlı metin literal textContent olarak bulunmalı');
    assert.equal(node._children.length, 0, 'metin DOM düğümüne parse edilmemeli');
    assert.equal(global.window && global.window.__x, undefined);
  });

  test('71. AI img onerror metni çalışmaz', async () => {
    const out = Object.assign({}, OUTPUT, { disclaimer: '<img src=x onerror=alert(1)>' });
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1', output: out }) });
    await flush();
    const node = findNode(byId(ctx, 'ai-report-disclaimer'), (n) => n.textContent && n.textContent.indexOf('onerror') !== -1);
    assert.ok(node && node._children.length === 0, 'onerror metni literal olmalı, düğüme dönüşmemeli');
  });

  test('72. Uyarı mesajı güvenilmez metni textContent ile koyar', async () => {
    const out = Object.assign({}, OUTPUT, { dataQualityWarnings: [{ code: '<b>C</b>', message: '<i>zararsız değil</i>' }] });
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1', output: out }) });
    await flush();
    const node = findNode(byId(ctx, 'ai-report-warnings'), (n) => n.textContent && n.textContent.indexOf('<i>zararsız değil</i>') !== -1);
    assert.ok(node && node._children.length === 0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Erişilebilirlik / responsive / durum yönetimi
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — a11y, responsive, state', () => {
  test('73. Yükleme göstergeleri aria-live taşır', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = build({ perms: EXPERT, list: p });
    // list askıda → list-loading görünür
    const loading = byId(ctx, 'ai-report-list-loading');
    assert.equal(loading.getAttribute('aria-live'), 'polite');
    resolve({ ok: true, items: [], total: 0, limit: 50, offset: 0 });
    await flush();
  });

  test('74. Liste hatası role=alert ile gösterilir + tekrar dene', async () => {
    const ctx = build({ perms: EXPERT, list: { ok: false, error: 'x', code: 'X' } });
    await flush();
    const err = byId(ctx, 'ai-report-error');
    assert.equal(err.getAttribute('role'), 'alert');
    assert.ok(byId(ctx, 'ai-report-list-retry'), 'tekrar dene butonu olmalı');
  });

  test('75. Butonlar gerçek button elementidir', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1' }) });
    await flush();
    assert.equal(byId(ctx, 'ai-report-generate-btn').tagName, 'BUTTON');
    assert.equal(byId(ctx, 'ai-report-version-r-1').tagName, 'BUTTON');
    assert.equal(byId(ctx, 'ai-report-generate-btn').type, 'button');
  });

  test('76. Durum yalnız renkle değil metinle de aktarılır (badge metni dolu)', async () => {
    const ctx = build({ perms: EXPERT, items: [listItem({ id: 'r-1' })], latest: makeReport({ id: 'r-1' }) });
    await flush();
    assert.ok(byId(ctx, 'ai-report-status-badge').textContent.trim().length > 0);
    assert.ok(byId(ctx, 'ai-report-confidence-badge').textContent.trim().length > 0);
  });

  test('77. Versiyon seçimi klavye erişilebilir (button, click ile getById)', async () => {
    const items = [listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({ perms: EXPERT, items: items, reports: { 'r-2': makeReport({ id: 'r-2', version: 2 }), 'r-1': makeReport({ id: 'r-1', version: 1 }) }, latest: makeReport({ id: 'r-2', version: 2 }) });
    await flush();
    const btn = byId(ctx, 'ai-report-version-r-1');
    assert.equal(btn.tagName, 'BUTTON', 'button klavye ile Enter/Space üzerinden çalışır');
    fire(btn, 'click');
    await flush();
    assert.ok(ctx.repoCalls.some((c) => c.m === 'getById' && c.rid === 'r-1'));
  });

  test('78. Geç gelen detay yanıtı yanlış raporu ezmez (yarış)', async () => {
    // r-1 yavaş, r-2 hızlı; kullanıcı r-1 sonra r-2 seçer; r-1 geç gelir.
    const d1 = (function () { let res; const p = new Promise((r) => { res = r; }); return { p, res }; })();
    const items = [listItem({ id: 'r-3', version: 3 }), listItem({ id: 'r-2', version: 2 }), listItem({ id: 'r-1', version: 1 })];
    const ctx = build({
      perms: EXPERT, items: items, latest: makeReport({ id: 'r-3', version: 3 }),
      getById: function (id, rid) {
        if (rid === 'r-1') return d1.p; // askıda
        return { ok: true, report: makeReport({ id: rid, version: rid === 'r-2' ? 2 : 1, output: Object.assign({}, OUTPUT, { executiveSummary: 'ÖZET-' + rid }) }) };
      },
    });
    await flush();
    fire(byId(ctx, 'ai-report-version-r-1'), 'click'); // askıda kalır
    await tick();
    fire(byId(ctx, 'ai-report-version-r-2'), 'click'); // hızlı çözülür
    await flush();
    // Şimdi r-1 geç gelir:
    d1.res({ ok: true, report: makeReport({ id: 'r-1', version: 1, output: Object.assign({}, OUTPUT, { executiveSummary: 'ÖZET-r-1' }) }) });
    await flush();
    const summary = collectText(byId(ctx, 'ai-report-exec-summary'));
    assert.match(summary, /ÖZET-r-2/, 'son seçilen r-2 içeriği kalmalı');
    assert.ok(!/ÖZET-r-1/.test(summary), 'geç gelen r-1 yanıtı ezmemeli');
  });

  test('79. Unmount (destroy) sonrası geç yanıt DOM güncellemez', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = build({ perms: EXPERT, list: p });
    ctx.inst.destroy();
    resolve({ ok: true, items: [listItem({ id: 'r-1' })], total: 1, limit: 50, offset: 0 });
    await flush();
    // destroy sonrası içerik/geçmiş yazılmamalı.
    assert.equal(byId(ctx, 'ai-report-version-r-1'), null);
    assert.ok(!ctx.repoCalls.some((c) => c.m === 'getLatest'), 'destroy sonrası detay yüklenmemeli');
  });

  test('80. Responsive layout sınıfı/stili vardır', async () => {
    const ctx = build({ perms: EXPERT, items: [] }); await flush();
    const layout = byId(ctx, 'ai-report-layout');
    assert.ok(layout);
    assert.ok(/ai-report-layout/.test(layout.className));
    assert.ok(/flex-wrap:wrap/.test(layout.style.cssText), 'dar ekranda tek sütun için flex-wrap olmalı');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Entegrasyon / regresyon güvenceleri
// ════════════════════════════════════════════════════════════════════════════
describe('AI report view — entegrasyon güvenceleri', () => {
  test('81. Assessment detail AI report modülü yoksa bozulmaz (guard)', () => {
    const detailSrc = readFileSync(path.join(VIEWS_DIR, 'assessment-detail.view.js'), 'utf8');
    assert.match(detailSrc, /AssessmentAiReport/);
    assert.match(detailSrc, /typeof AiReport\.mount === 'function'/, 'mount çağrısı guard\'lı olmalı');
  });

  test('82. mount eksik container/assessment ile güvenli döner', () => {
    const doc = buildMockDocument(); global.document = doc;
    const win = { KPYApp: { State: { get: () => EXPERT }, AiReportRepository: {}, views: {} } };
    new Function('window', VIEW_SRC)(win);
    assert.doesNotThrow(() => { const r = win.KPYApp.views.AssessmentAiReport.mount(null, null); r.destroy(); });
  });

  test('83. View kaynağı DB/secret/canlı çağrı içermez', () => {
    assert.ok(!/require\(/.test(VIEW_SRC), 'tarayıcı view require kullanmamalı');
    assert.ok(!/api\.anthropic\.com/.test(VIEW_SRC), 'doğrudan Anthropic çağrısı olmamalı');
    assert.ok(!/DATABASE_URL/.test(VIEW_SRC));
    assert.ok(!/apiKey/i.test(VIEW_SRC), 'view apiKey içermemeli');
  });

  test('84. View console ile ham çıktı loglamaz', () => {
    assert.ok(!/console\.log/.test(VIEW_SRC), 'view ham çıktı loglamamalı');
  });
});
