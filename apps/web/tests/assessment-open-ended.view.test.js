'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');
const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');
const VIEW_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-open-ended.view.js'), 'utf8');
const REPO_SRC = readFileSync(path.join(REPO_DIR, 'open-ended.repository.js'), 'utf8');
const DETAIL_SRC = readFileSync(path.join(VIEWS_DIR, 'assessment-detail.view.js'), 'utf8');

// ── Mock DOM ────────────────────────────────────────────────────────────────
function buildMockDocument() {
  const ids = {};
  function register(n) { if (!n) return; if (n.id) ids[n.id] = n; (n._children || []).forEach(register); }
  function unregister(n) { if (!n) return; if (n.id && ids[n.id] === n) delete ids[n.id]; (n._children || []).forEach(unregister); }
  function makeEl(tag) {
    const el = {
      tagName: (tag || 'div').toUpperCase(), _children: [], _listeners: {}, _attrs: {}, style: {},
      id: '', className: '', textContent: '', value: '', type: '', disabled: false, htmlFor: '', _focused: false,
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
function fire(el, type) { if (!el || !el._listeners[type]) return; el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault: function () {}, target: el }); }); }
function collectText(n) { if (!n) return ''; let t = n.textContent || ''; (n._children || []).forEach(function (c) { t += ' ' + collectText(c); }); return t; }
function findNode(n, pred) { if (!n) return null; if (pred(n)) return n; const k = n._children || []; for (let i = 0; i < k.length; i++) { const r = findNode(k[i], pred); if (r) return r; } return null; }
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 8); i++) await tick(); }

const VIEWER = ['assessments.view'];
const EXPERT = ['assessments.view', 'assessments.edit'];

function questions() {
  return [
    { id: 'q-gen1', questionCode: 'GEN1', dimensionCode: null, dimensionName: null, questionText: 'Genel soru bir?', helpText: 'Yardım.', required: true, maxLength: 2000, displayOrder: 0, answerText: null, answered: false, updatedAt: null },
    { id: 'q-a1', questionCode: 'A_Q1', dimensionCode: 'A', dimensionName: 'Strateji', questionText: 'A boyut soru?', helpText: null, required: false, maxLength: 2000, displayOrder: 1, answerText: 'Önceki yanıt', answered: true, updatedAt: '2026-07-15T10:00:00Z' },
  ];
}
function respond(opt, def) { if (opt === undefined) return Promise.resolve(def); if (typeof opt === 'function') { const r = opt(); return (r && typeof r.then === 'function') ? r : Promise.resolve(r); } if (opt && typeof opt.then === 'function') return opt; return Promise.resolve(opt); }

function build(opts) {
  opts = opts || {};
  const doc = buildMockDocument(); global.document = doc;
  const calls = [];
  const repo = {
    list: function (id) { calls.push({ m: 'list', id }); return respond(opts.list, { ok: true, questions: opts.questions || questions(), completion: { total: 2, answered: 1, required: 1, requiredAnswered: 0, percentage: 50, requiredPercentage: 0 } }); },
    save: function (id, answers) { calls.push({ m: 'save', id, answers }); return respond(opts.save, { ok: true, questions: opts.questions || questions(), completion: { total: 2, answered: 2, required: 1, requiredAnswered: 1, percentage: 100, requiredPercentage: 100 } }); },
  };
  const win = { KPYApp: { State: { _s: { permissions: opts.perms || EXPERT }, get: function (k) { return this._s[k]; } }, OpenEndedRepository: repo, views: {} } };
  new Function('window', VIEW_SRC)(win);
  const container = doc.createElement('div'); container.id = 'oe-host';
  const inst = win.KPYApp.views.AssessmentOpenEnded.mount(container, opts.assessment || { id: 'a-1', isArchived: false });
  return { doc, repo, calls, container, inst };
}
function byId(ctx, id) { return ctx.doc.getElementById(id); }
async function loaded(opts) { const ctx = build(opts); await flush(); return ctx; }

// ── Repository ────────────────────────────────────────────────────────────────
describe('open-ended repository', () => {
  function makeApiSpy() { const calls = []; return { calls, get: function (u) { calls.push({ method: 'GET', url: u }); return Promise.resolve({ ok: true }); }, put: function (u, b) { calls.push({ method: 'PUT', url: u, body: b }); return Promise.resolve({ ok: true }); } }; }
  function loadRepo(spy) { const w = { KPYApp: { ApiClient: spy } }; new Function('window', REPO_SRC)(w); return w.KPYApp.OpenEndedRepository; }
  test('1. list GET doğru URL', async () => { const s = makeApiSpy(); await loadRepo(s).list('a-1'); assert.equal(s.calls[0].method, 'GET'); assert.equal(s.calls[0].url, '/assessments/a-1/open-ended-answers'); });
  test('2. save PUT {answers}', async () => { const s = makeApiSpy(); await loadRepo(s).save('a-1', [{ questionId: 'q', answerText: 'x' }]); assert.equal(s.calls[0].method, 'PUT'); assert.equal(s.calls[0].url, '/assessments/a-1/open-ended-answers'); assert.deepEqual(Object.keys(s.calls[0].body), ['answers']); });
  test('3. encode + fetch yok', () => { assert.ok(!/\bfetch\s*\(/.test(REPO_SRC)); assert.match(REPO_SRC, /encodeURIComponent/); });
});

// ── View ──────────────────────────────────────────────────────────────────────
describe('open-ended view', () => {
  test('4. Başlık + açıklama', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'open-ended-heading').textContent, /Açık Uçlu Değerlendirme/); assert.match(byId(ctx, 'open-ended-subtitle').textContent, /temel sorunlar/i); });
  test('5. list çağrılır', async () => { const ctx = await loaded({}); assert.ok(ctx.calls.some((c) => c.m === 'list')); });
  test('6. Genel + boyut grupları', async () => { const ctx = await loaded({}); assert.ok(byId(ctx, 'open-ended-group-general')); assert.ok(byId(ctx, 'open-ended-group-A')); });
  test('7. Textarea + mevcut yanıt', async () => { const ctx = await loaded({}); const ta = byId(ctx, 'open-ended-input-q-a1'); assert.equal(ta.tagName, 'TEXTAREA'); assert.equal(ta.value, 'Önceki yanıt'); });
  test('8. maxlength uygulanır', async () => { const ctx = await loaded({}); assert.equal(byId(ctx, 'open-ended-input-q-gen1').getAttribute('maxlength'), '2000'); });
  test('9. Karakter sayacı', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'open-ended-counter-q-a1').textContent, /\/ 2000/); });
  test('10. Zorunlu soru işareti (*)', async () => { const ctx = await loaded({}); assert.match(collectText(byId(ctx, 'open-ended-group-general')), /\*/); });
  test('11. Completion metni', async () => { const ctx = await loaded({}); assert.match(byId(ctx, 'open-ended-completion-text').textContent, /1 \/ 2/); assert.match(byId(ctx, 'open-ended-completion-text').textContent, /%50/); });
  test('12. Expert kaydet butonu görür', async () => { const ctx = await loaded({ perms: EXPERT }); assert.ok(byId(ctx, 'open-ended-save')); });
  test('13. Viewer salt görüntüler (buton yok, textarea disabled)', async () => { const ctx = await loaded({ perms: VIEWER }); assert.equal(byId(ctx, 'open-ended-save'), null); assert.equal(byId(ctx, 'open-ended-input-q-gen1').disabled, true); });
  test('14. Arşivli → readonly', async () => { const ctx = await loaded({ perms: EXPERT, assessment: { id: 'a-1', isArchived: true } }); assert.equal(byId(ctx, 'open-ended-save'), null); });
  test('15. Save repo.save çağırır; body yalnız {questionId,answerText}', async () => {
    const ctx = await loaded({ perms: EXPERT });
    byId(ctx, 'open-ended-input-q-gen1').value = 'Yeni'; fire(byId(ctx, 'open-ended-input-q-gen1'), 'input');
    fire(byId(ctx, 'open-ended-save'), 'click'); await flush();
    const call = ctx.calls.find((c) => c.m === 'save');
    assert.ok(call);
    call.answers.forEach((a) => { assert.deepEqual(Object.keys(a).sort(), ['answerText', 'questionId']); });
  });
  test('16. Çift kaydet tek çağrı', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = await loaded({ perms: EXPERT, save: function () { return p; } });
    fire(byId(ctx, 'open-ended-save'), 'click'); fire(byId(ctx, 'open-ended-save'), 'click'); await tick();
    assert.equal(ctx.calls.filter((c) => c.m === 'save').length, 1);
    resolve({ ok: true, questions: questions(), completion: {} });
  });
  test('17. Save sırasında disabled + aria-live durum', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = await loaded({ perms: EXPERT, save: function () { return p; } });
    fire(byId(ctx, 'open-ended-save'), 'click'); await tick();
    assert.equal(byId(ctx, 'open-ended-save').disabled, true);
    assert.equal(byId(ctx, 'open-ended-status').getAttribute('aria-live'), 'polite');
    assert.match(byId(ctx, 'open-ended-status').textContent, /kaydediliyor/i);
    resolve({ ok: true, questions: questions(), completion: {} });
  });
  test('18. Başarı mesajı + completion güncellenir', async () => {
    const ctx = await loaded({ perms: EXPERT });
    fire(byId(ctx, 'open-ended-save'), 'click'); await flush();
    assert.match(byId(ctx, 'open-ended-status').textContent, /kaydedildi/i);
    assert.match(byId(ctx, 'open-ended-completion-text').textContent, /%100/);
  });
  test('19. Save hatası formu korur (değer + edit)', async () => {
    const ctx = await loaded({ perms: EXPERT, save: { ok: false, code: 'OPEN_ENDED_ANSWER_TOO_LONG' } });
    byId(ctx, 'open-ended-input-q-gen1').value = 'korunmalı'; fire(byId(ctx, 'open-ended-input-q-gen1'), 'input');
    fire(byId(ctx, 'open-ended-save'), 'click'); await flush();
    assert.equal(byId(ctx, 'open-ended-input-q-gen1').value, 'korunmalı');
    assert.match(collectText(byId(ctx, 'open-ended-error')), /uzunluğu aşıyor/i);
    assert.ok(byId(ctx, 'open-ended-save'), 'kaydet butonu kalır');
  });
  test('20. FORBIDDEN mesajı', async () => { const ctx = await loaded({ perms: EXPERT, save: { ok: false, code: 'FORBIDDEN' } }); fire(byId(ctx, 'open-ended-save'), 'click'); await flush(); assert.match(collectText(byId(ctx, 'open-ended-error')), /yetkiniz/i); });
  test('21. Liste hatası role=alert', async () => { const ctx = await loaded({ list: { ok: false, code: 'ASSESSMENT_NOT_FOUND' } }); assert.equal(byId(ctx, 'open-ended-error').getAttribute('role'), 'alert'); });
  test('22. XSS: script metni inert', async () => {
    const qs = questions(); qs[0].questionText = '<script>window.__oe=1</script>';
    const ctx = await loaded({ questions: qs });
    const node = findNode(byId(ctx, 'open-ended-group-general'), (n) => n.textContent && n.textContent.indexOf('<script>') !== -1);
    assert.ok(node && node._children.length === 0);
    assert.equal(global.window && global.window.__oe, undefined);
  });
  test('23. innerHTML/console yok (kaynak)', () => { assert.ok(!/innerHTML/.test(VIEW_SRC)); assert.ok(!/insertAdjacentHTML/.test(VIEW_SRC)); assert.ok(!/console\.log/.test(VIEW_SRC)); });
  test('24. Unmount sonrası geç yanıt DOM yazmaz', async () => {
    let resolve; const p = new Promise((r) => { resolve = r; });
    const ctx = build({ list: function () { return p; } });
    ctx.inst.destroy();
    resolve({ ok: true, questions: questions(), completion: {} }); await flush();
    assert.equal(byId(ctx, 'open-ended-group-general'), null);
  });
  test('25. assessment-detail guard\'lı mount', () => { assert.match(DETAIL_SRC, /AssessmentOpenEnded/); assert.match(DETAIL_SRC, /typeof OpenEnded\.mount === 'function'/); });
  test('26. Textarea value ile atanır (interpolation yok)', () => { assert.match(VIEW_SRC, /ta\.value =/); assert.ok(!/value\s*=\s*['"`][^'"`]*\+\s*q\./.test(VIEW_SRC)); });
});
