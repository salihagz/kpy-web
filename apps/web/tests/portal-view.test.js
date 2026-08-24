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
    _children: [], _listeners: {}, style: {}, id: '', className: '', textContent: '', _innerHTML: '',
    setAttribute: function (k, v) { this['_a_' + k] = v; },
    getAttribute: function (k) { return this['_a_' + k] || null; },
    appendChild: function (c) { this._children.push(c); return c; },
    insertBefore: function (n, r) { const i = this._children.indexOf(r); if (i >= 0) this._children.splice(i, 0, n); else this._children.push(n); return n; },
    addEventListener: function (t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    querySelector: function (sel) { if (sel === '.app-footer') return makeMockEl('div'); return null; },
    querySelectorAll: function () { return []; },
    classList: { _c: [], add() {}, remove() {}, toggle() {}, contains() { return false; } },
    remove() {}, focus() {},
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
    createElement: (t) => tracked(t),
    createTextNode: (t) => ({ nodeValue: t, textContent: t }),
    getElementById: (id) => ids[id] || null,
    querySelectorAll: () => [],
    body: tracked('body'), _ids: ids,
  };
}

function findDeep(el, pred) {
  if (!el || !el._children) return null;
  for (const c of el._children) {
    if (pred(c)) return c;
    const r = findDeep(c, pred);
    if (r) return r;
  }
  return null;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 12); i++) await tick(); }

const PORTAL = {
  ok: true,
  company: { id: 'c-1', code: 'CO1', name: 'Benim Firmam A.Ş.', sector: 'Üretim' },
  assessment: { id: 'a-1', status: 'completed', completedAt: '2026-07-10' },
  summary: { overallScore: 72, maturityLevel: 'optimized', calculatedAt: '2026-07-11' },
  dimensions: [
    { code: '1', name: 'Boyut Bir', score: 80, peerAverage: 50, difference: 30 },
    { code: '2', name: 'Boyut İki', score: 64, peerAverage: 70, difference: -6 },
  ],
  comparison: { peerSampleCount: 3, overallPeerAverage: 60 },
  report: {
    version: 2,
    approvedAt: '2026-07-12T00:00:00Z',
    output: {
      executiveSummary: 'Yönetici özeti metni.',
      strengths: [{ dimensionCode: '1', score: 80, title: 'Güçlü yön', evidence: 'kanıt' }],
      developmentAreas: [{ dimensionCode: '2', score: 64, title: 'Gelişim alanı', evidence: 'kanıt2' }],
      priorityActions: [{ priority: 1, timeframe: 'short', title: 'Aksiyon', rationale: 'gerekçe' }],
      risks: [{ severity: 'high', title: 'Kritik risk', evidence: 'risk kanıtı' }],
      shortTermRoadmap: [{ order: 1, action: 'Kısa vade adım 1' }, { order: 2, action: 'Kısa vade adım 2' }],
      mediumTermRoadmap: [{ order: 1, action: 'Orta vade adım 1' }],
      comparisonCommentary: 'Emsallere göre üstte konumlanıyor.',
      sectorResearch: {
        sector: 'Üretim',
        summary: 'Sektörde OEE ortalaması %55-65 aralığındadır.',
        sources: [
          { url: 'https://godlan.com/oee-benchmark-industry/', title: 'OEE Benchmarks by Industry' },
          { url: 'https://kpmg.com/tr/rapor', title: 'KPMG Üretim 2025' },
        ],
        grounded: true,
        provider: 'anthropic',
      },
      confidenceLevel: 'medium',
      disclaimer: 'Uyarı metni.',
    },
  },
};

function fire(el, type) {
  if (!el || !el._listeners || !el._listeners[type]) return;
  el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault() {}, target: el }); });
}
function findByText(el, text) {
  return findDeep(el, function (n) { return n.textContent === text; });
}

function buildApp(opts) {
  opts = opts || {};
  const payload = opts.payload !== undefined ? opts.payload : PORTAL;
  const mockMain = makeMockEl('main');
  return {
    State: {
      _s: { permissions: ['portal.view'], currentUser: { fullName: 'Firma Kullanıcısı', role: 'company_user' }, currentRoute: 'portal' },
      get(k) { return this._s[k]; }, set(k, v) { this._s[k] = v; },
    },
    Router: { navigate() {} },
    PortalRepository: {
      getOverview() {
        if (opts.reject) return Promise.reject(new Error('net'));
        if (opts.ok === false) return Promise.resolve({ ok: false, error: 'boom' });
        return Promise.resolve(payload);
      },
    },
    views: { Shell: { render(fn) { fn(mockMain); }, highlightNav() {} } },
  };
}

function withPortal(kpyApp, cb) {
  const mockDocument = buildMockDocument();
  global.document = mockDocument;
  new Function('window', readView('portal.view.js'))({ KPYApp: kpyApp });
  return cb({ views: kpyApp.views, mockDocument });
}

function loadHelpers() {
  const app = { KPYApp: { views: {}, State: { get() { return []; }, set() {} } } };
  new Function('window', readView('portal.view.js'))(app);
  return app.KPYApp.views.Portal.helpers;
}

// ── Pure helpers ─────────────────────────────────────────────────────────────
describe('portal helpers', () => {
  const H = loadHelpers();
  test('maturityLabel maps + null', () => {
    assert.equal(H.maturityLabel('optimized'), 'Optimize');
    assert.equal(H.maturityLabel('leading'), 'Lider');
    assert.equal(H.maturityLabel(null), 'Henüz belirlenmedi');
  });
  test('fmtScore', () => {
    assert.equal(H.fmtScore(72.55), '72.6');
    assert.equal(H.fmtScore(null), '—');
  });
  test('assessmentStatusLabel', () => {
    assert.equal(H.assessmentStatusLabel('completed'), 'Tamamlandı');
    assert.equal(H.assessmentStatusLabel(null), '—');
  });
  test('timeframeLabel', () => {
    assert.equal(H.timeframeLabel('short'), 'Kısa vade');
    assert.equal(H.timeframeLabel('immediate'), 'Acil');
  });
});

// ── Render ───────────────────────────────────────────────────────────────────
describe('portal — render', () => {
  test('render calls Shell.render', () => {
    let rendered = false;
    const app = buildApp({});
    app.views.Shell.render = (fn) => { rendered = true; fn(makeMockEl('main')); };
    withPortal(app, ({ views }) => { views.Portal.render(); });
    assert.ok(rendered);
  });

  test('KPI cards present', () => {
    withPortal(buildApp({}), ({ views, mockDocument }) => {
      views.Portal.render();
      assert.ok(mockDocument.getElementById('portal-kpi-score'));
      assert.ok(mockDocument.getElementById('portal-kpi-maturity'));
      assert.ok(mockDocument.getElementById('portal-kpi-status'));
    });
  });

  test('KPIs populated from payload', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.equal(doc.getElementById('portal-kpi-score').textContent, '72');
    assert.equal(doc.getElementById('portal-kpi-maturity').textContent, 'Optimize');
    assert.equal(doc.getElementById('portal-kpi-status').textContent, 'Tamamlandı');
  });

  test('company name + sector filled', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.equal(doc.getElementById('portal-company-name').textContent, 'Benim Firmam A.Ş.');
    assert.ok(doc.getElementById('portal-company-sector').textContent.indexOf('Üretim') !== -1);
  });

  test('dimension bars rendered', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.ok(doc.getElementById('portal-dimensions-bars'));
  });

  test('report sections rendered (exec summary text present)', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const body = doc.getElementById('portal-report-body');
    const prose = findDeep(body, (n) => n.className === 'portal-prose');
    assert.ok(prose);
    assert.equal(prose.textContent, 'Yönetici özeti metni.');
  });

  test('no approved report → empty note', async () => {
    let doc;
    const payload = Object.assign({}, PORTAL, { report: null });
    withPortal(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.ok(doc.getElementById('portal-report-empty'));
  });

  test('no assessment → status "Değerlendirme yok"', async () => {
    let doc;
    const payload = { ok: true, company: PORTAL.company, assessment: null, summary: null, dimensions: [], report: null };
    withPortal(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.equal(doc.getElementById('portal-kpi-status').textContent, 'Değerlendirme yok');
    assert.ok(doc.getElementById('portal-dimensions-empty'));
  });

  test('error → KPI N/A + error alert', async () => {
    let doc;
    withPortal(buildApp({ ok: false }), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.equal(doc.getElementById('portal-kpi-score').textContent, 'N/A');
    const body = doc.getElementById('portal-report-body');
    const alert = findDeep(body, (n) => n.getAttribute && n.getAttribute('role') === 'alert');
    assert.ok(alert);
  });
});

// ── Sekmeler + zenginleştirme ────────────────────────────────────────────────
describe('portal — sekmeler & zenginleştirme', () => {
  test('üç sekme render edilir', () => {
    withPortal(buildApp({}), ({ views, mockDocument }) => {
      views.Portal.render();
      assert.ok(mockDocument.getElementById('portal-tab-overview'));
      assert.ok(mockDocument.getElementById('portal-tab-dimensions'));
      assert.ok(mockDocument.getElementById('portal-tab-report'));
    });
  });

  test('başlangıçta Genel Bakış paneli görünür, diğerleri gizli', () => {
    withPortal(buildApp({}), ({ views, mockDocument }) => {
      views.Portal.render();
      assert.equal(mockDocument.getElementById('portal-panel-overview').style.display, 'block');
      assert.equal(mockDocument.getElementById('portal-panel-dimensions').style.display, 'none');
      assert.equal(mockDocument.getElementById('portal-panel-report').style.display, 'none');
    });
  });

  test('sekmeye tıklayınca panel değişir', () => {
    withPortal(buildApp({}), ({ views, mockDocument }) => {
      views.Portal.render();
      fire(mockDocument.getElementById('portal-tab-dimensions'), 'click');
      assert.equal(mockDocument.getElementById('portal-panel-dimensions').style.display, 'block');
      assert.equal(mockDocument.getElementById('portal-panel-overview').style.display, 'none');
    });
  });

  test('olgunluk göstergesi (gauge) render edilir', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    assert.ok(doc.getElementById('portal-gauge-bar'));
  });

  test('öne çıkanlar en güçlü ve en zayıf boyutu gösterir', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const body = doc.getElementById('portal-highlights-body');
    assert.ok(!doc.getElementById('portal-highlights-empty'));
    assert.ok(findByText(body, 'En Güçlü Alan'));
    assert.ok(findByText(body, 'En Çok Gelişim Gereken'));
  });

  test('rapor riskler ve yol haritası bölümlerini içerir', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const body = doc.getElementById('portal-report-body');
    assert.ok(findByText(body, 'Riskler'));
    assert.ok(findByText(body, 'Kısa Vadeli Yol Haritası'));
    assert.ok(findByText(body, 'Kıyaslama Yorumu'));
  });

  test('sektör araştırması bölümü tıklanabilir kaynak linkleri gösterir', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const body = doc.getElementById('portal-report-body');
    assert.ok(findByText(body, 'Sektör Araştırması — Üretim'), 'sektör başlığı');
    const link = findDeep(body, (n) => n.tagName === 'A' && n.getAttribute('href') === 'https://godlan.com/oee-benchmark-industry/');
    assert.ok(link, 'kaynak linki <a href> olmalı');
    assert.equal(link.getAttribute('target'), '_blank');
    assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
  });

  test('grounded olmayan sektör verisi gösterilmez', async () => {
    let doc;
    const payload = JSON.parse(JSON.stringify(PORTAL));
    payload.report.output.sectorResearch.grounded = false;
    withPortal(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const body = doc.getElementById('portal-report-body');
    assert.ok(!findByText(body, 'Sektör Araştırması — Üretim'));
  });

  test('helpers: severityLabel + scoreColor', () => {
    const H = loadHelpers();
    assert.equal(H.severityLabel('high'), 'Yüksek');
    assert.equal(H.scoreColor(80), 'var(--teal)');
    assert.equal(H.scoreColor(30), '#e05252');
  });

  test('emsal kıyaslama: peer marker + fark rozeti render edilir', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const bars = doc.getElementById('portal-dimensions-bars');
    // Her boyut satırında peer işaretçisi (.peer-marker) olmalı.
    const marker = findDeep(bars, (n) => n.className === 'peer-marker');
    assert.ok(marker, 'peer-marker bulunmalı');
    // Fark rozetleri: +30 ve -6.
    assert.ok(findByText(bars, '+30'), '+30 fark rozeti');
    assert.ok(findByText(bars, '-6'), '-6 fark rozeti');
  });

  test('emsal açıklaması firma sayısını gösterir', async () => {
    let doc;
    withPortal(buildApp({}), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const cap = doc.getElementById('portal-peer-caption');
    assert.ok(cap);
    assert.ok((cap.innerHTML || cap.textContent).indexOf('3 benzer firma') !== -1);
  });

  test('rapor sekmesinde Yazdır/PDF butonu portal-report-print\'e yönlendirir', async () => {
    let doc; const navs = [];
    const app = buildApp({});
    app.Router.navigate = function (h) { navs.push(h); };
    withPortal(app, ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const btn = doc.getElementById('portal-report-print-btn');
    assert.ok(btn, 'yazdır butonu olmalı');
    fire(btn, 'click');
    assert.ok(navs.indexOf('portal-report-print') !== -1);
  });

  test('emsal verisi yoksa açıklama uyarısı gösterilir', async () => {
    let doc;
    const payload = Object.assign({}, PORTAL, {
      dimensions: [{ code: '1', name: 'Boyut Bir', score: 80 }],
      comparison: { peerSampleCount: 0, overallPeerAverage: null },
    });
    withPortal(buildApp({ payload }), ({ views, mockDocument }) => { doc = mockDocument; views.Portal.render(); });
    await flush();
    const cap = doc.getElementById('portal-peer-caption');
    assert.ok((cap.textContent || '').indexOf('yeterli') !== -1);
  });
});
