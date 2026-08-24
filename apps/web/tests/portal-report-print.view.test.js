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
    _children: [], _listeners: {}, style: {}, id: '', className: '', textContent: '', type: '', _innerHTML: '',
    firstChild: null,
    setAttribute(k, v) { this['_a_' + k] = v; },
    getAttribute(k) { return this['_a_' + k] || null; },
    appendChild(c) { this._children.push(c); this.firstChild = this._children[0]; return c; },
    removeChild(c) { const i = this._children.indexOf(c); if (i >= 0) this._children.splice(i, 1); this.firstChild = this._children[0] || null; return c; },
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    remove() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this._children = []; this.firstChild = null; },
  };
  return el;
}

function buildMockDocument() {
  const ids = {};
  function tracked(tag) {
    const el = makeMockEl(tag);
    const a = el.appendChild.bind(el);
    el.appendChild = function (c) { if (c && c.id) ids[c.id] = c; return a(c); };
    return el;
  }
  const doc = {
    createElement: (t) => tracked(t),
    createTextNode: (t) => ({ nodeValue: t, textContent: t }),
    getElementById: (id) => ids[id] || null,
    querySelectorAll: () => [],
    _ids: ids,
  };
  const app = tracked('div'); app.id = 'app'; ids['app'] = app;
  doc.body = app;
  return doc;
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
function findByText(el, text) { return findDeep(el, (n) => n.textContent === text); }

const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 12); i++) await tick(); }

const PAYLOAD = {
  ok: true,
  company: { id: 'c-1', code: 'CO1', name: 'Benim Firmam A.Ş.', sector: 'Üretim' },
  assessment: { id: 'a-1', status: 'completed', completedAt: '2026-07-10' },
  summary: { overallScore: 80, maturityLevel: 'leading', calculatedAt: '2026-07-11' },
  dimensions: [
    { code: '1', name: 'Boyut Bir', score: 90, peerAverage: 50, difference: 40 },
    { code: '2', name: 'Boyut İki', score: 70, peerAverage: 60, difference: 10 },
  ],
  comparison: { peerSampleCount: 4, overallPeerAverage: 55 },
  report: {
    version: 2, approvedAt: '2026-07-12T00:00:00Z',
    output: {
      executiveSummary: 'Yönetici özeti metni.',
      strengths: [{ dimensionCode: '1', score: 90, title: 'Güçlü yön', evidence: 'kanıt' }],
      developmentAreas: [{ dimensionCode: '2', score: 70, title: 'Gelişim alanı', evidence: 'kanıt2' }],
      risks: [{ severity: 'high', title: 'Kritik risk', evidence: 'risk kanıtı' }],
      priorityActions: [{ priority: 1, timeframe: 'short', title: 'Aksiyon', rationale: 'gerekçe' }],
      shortTermRoadmap: [{ order: 1, action: 'Adım 1' }],
      comparisonCommentary: 'Emsallere göre üstte.',
      confidenceLevel: 'medium', disclaimer: 'Uyarı.',
    },
  },
};

function buildWin(opts) {
  opts = opts || {};
  const printCalls = { count: 0 };
  const navCalls = [];
  const win = {
    print: function () { printCalls.count += 1; },
    KPYApp: {
      views: {},
      Router: { navigate: (h) => navCalls.push(h) },
      PortalRepository: {
        getOverview: function () {
          if (opts.ok === false) return Promise.resolve({ ok: false, error: 'boom' });
          return Promise.resolve(opts.payload !== undefined ? opts.payload : PAYLOAD);
        },
      },
    },
    _printCalls: printCalls, _navCalls: navCalls,
  };
  return win;
}

function renderPrint(win) {
  const doc = buildMockDocument();
  global.document = doc;
  new Function('window', readView('portal-report-print.view.js'))(win);
  win.KPYApp.views.PortalReportPrint.render();
  return doc;
}

describe('portal report print view', () => {
  test('renders print doc with company name', async () => {
    const win = buildWin({});
    const doc = renderPrint(win);
    await flush();
    const root = doc.getElementById('app');
    assert.ok(findByText(root, 'Benim Firmam A.Ş.'), 'firma adı başlıkta olmalı');
    assert.ok(doc.getElementById('portal-print-doc'));
  });

  test('toolbar has print + back buttons', async () => {
    const win = buildWin({});
    const doc = renderPrint(win);
    await flush();
    assert.ok(doc.getElementById('portal-print-do'));
    assert.ok(doc.getElementById('portal-print-back'));
  });

  test('print button calls window.print', async () => {
    const win = buildWin({});
    const doc = renderPrint(win);
    await flush();
    const btn = doc.getElementById('portal-print-do');
    btn._listeners.click[0].call(btn, {});
    assert.equal(win._printCalls.count, 1);
  });

  test('back button navigates to portal', async () => {
    const win = buildWin({});
    const doc = renderPrint(win);
    await flush();
    const btn = doc.getElementById('portal-print-back');
    btn._listeners.click[0].call(btn, {});
    assert.ok(win._navCalls.indexOf('portal') !== -1);
  });

  test('dimension table + report sections rendered', async () => {
    const win = buildWin({});
    const doc = renderPrint(win);
    await flush();
    const root = doc.getElementById('app');
    assert.ok(findByText(root, 'Boyut Skorları'));
    assert.ok(findByText(root, 'Yönetici Özeti'));
    assert.ok(findByText(root, 'Riskler'));
    assert.ok(findByText(root, 'Kıyaslama Yorumu'));
    // Emsal sütunu değeri (fark +40 → signed)
    assert.ok(findByText(root, '+40'));
  });

  test('no approved report → notice shown', async () => {
    const payload = Object.assign({}, PAYLOAD, { report: null });
    const win = buildWin({ payload });
    const doc = renderPrint(win);
    await flush();
    const root = doc.getElementById('app');
    assert.ok(findByText(root, 'Onaylı uzman raporu henüz yayınlanmadı.'));
  });

  test('error → error alert', async () => {
    const win = buildWin({ ok: false });
    const doc = renderPrint(win);
    await flush();
    assert.ok(doc.getElementById('portal-print-error'));
  });
});
