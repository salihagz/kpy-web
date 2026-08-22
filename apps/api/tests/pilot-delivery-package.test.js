'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../../');
const PILOT_DIR = path.join(ROOT, 'docs/pilot-v1');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function exists(rel) { return fs.existsSync(path.join(ROOT, rel)); }

const DOCS = {
  overview: 'docs/pilot-v1/PILOT_V1_OVERVIEW.md',
  setup: 'docs/pilot-v1/PILOT_V1_SETUP.md',
  demo: 'docs/pilot-v1/PILOT_V1_DEMO_SCRIPT.md',
  security: 'docs/pilot-v1/PILOT_V1_SECURITY.md',
  limits: 'docs/pilot-v1/PILOT_V1_KNOWN_LIMITATIONS.md',
  acceptance: 'docs/pilot-v1/PILOT_V1_ACCEPTANCE.md',
  manualQa: 'docs/pilot-v1/PILOT_V1_MANUAL_BROWSER_QA.md',
};
// Dokümanlarda gerçek secret sızmamalı (placeholder'lar hariç).
function assertNoSecrets(text, label) {
  assert.ok(!/sk-ant-[A-Za-z0-9]{20,}/.test(text), label + ': gerçek Anthropic anahtarı olmamalı');
  // gerçek DATABASE_URL parolası (placeholder CHANGE_ME/<...>/user:pass hariç)
  const dbMatch = text.match(/postgres(?:ql)?:\/\/[^\s`)]+/g) || [];
  dbMatch.forEach(function (u) {
    assert.ok(/CHANGE_ME|<|user|pass|:password@|localhost/i.test(u), label + ': DB URL placeholder olmalı → ' + u.slice(0, 20));
  });
  assert.ok(!/SESSION_SECRET\s*[:=]\s*['"]?[A-Za-z0-9]{16,}/.test(text) || /change-me|placeholder|en az 32/i.test(text), label + ': gerçek SESSION_SECRET olmamalı');
}

describe('pilot delivery — dosyalar', () => {
  test('21. docs/pilot-v1 klasörü vardır', () => { assert.ok(fs.existsSync(PILOT_DIR)); assert.ok(fs.statSync(PILOT_DIR).isDirectory()); });
  test('22. Overview vardır', () => { assert.ok(exists(DOCS.overview)); assert.match(read(DOCS.overview), /Ürün amacı/); });
  test('23. Setup vardır', () => { assert.ok(exists(DOCS.setup)); assert.match(read(DOCS.setup), /npm run migrate/); });
  test('24. Demo script vardır', () => { assert.ok(exists(DOCS.demo)); });
  test('25. Security vardır', () => { assert.ok(exists(DOCS.security)); assert.match(read(DOCS.security), /API anahtarı yalnız backend/i); });
  test('26. Known limitations vardır', () => { assert.ok(exists(DOCS.limits)); });
  test('27. Acceptance vardır', () => { assert.ok(exists(DOCS.acceptance)); });
  test('28. Manual QA vardır', () => { assert.ok(exists(DOCS.manualQa)); });
});

describe('pilot delivery — PILOT_VERSION.json', () => {
  const raw = read('PILOT_VERSION.json');
  const ver = JSON.parse(raw);
  test('29. PILOT_VERSION.json vardır', () => { assert.ok(exists('PILOT_VERSION.json')); });
  test('30. Geçerli JSON', () => { assert.doesNotThrow(() => JSON.parse(raw)); });
  test('31. version 0.3.0-pilot', () => { assert.equal(ver.version, '0.3.0-pilot'); });
  test('32. schemaVersion 9', () => { assert.equal(ver.schemaVersion, 9); });
  test('33. ai schema 1.0', () => { assert.equal(ver.aiReportSchemaVersion, '1.0'); });
  test('34. prompt kpy-report-v1', () => { assert.equal(ver.promptVersion, 'kpy-report-v1'); });
  test('35. providers mock+anthropic', () => { assert.deepEqual(ver.supportedProviders.slice().sort(), ['anthropic', 'mock']); });
  test('35b. generatedAt geçerli ISO', () => { assert.ok(!isNaN(new Date(ver.generatedAt).getTime())); });
  test('35c. Model zorunlu sabitlenmez', () => { assert.ok(!Object.prototype.hasOwnProperty.call(ver, 'model'), 'model alanı sabitlenmemeli'); });
});

describe('pilot delivery — güvenlik / içerik', () => {
  test('36-39. Dokümanlarda gerçek secret/parola/DB URL yok', () => {
    Object.keys(DOCS).forEach(function (k) { assertNoSecrets(read(DOCS[k]), k); });
    assertNoSecrets(read('PILOT_VERSION.json'), 'version');
  });
  test('40. Demo dokümanında 5–7 dk akışı (numaralı adımlar)', () => {
    const t = read(DOCS.demo);
    assert.match(t, /5[–-]7 dak/i);
    assert.match(t, /1\./); assert.match(t, /12\./);
    assert.match(t, /PDF/);
  });
  test('41. Known limitations dürüst (benchmark/percentile/RAG/server-side PDF)', () => {
    const t = read(DOCS.limits);
    assert.match(t, /benchmark/i); assert.match(t, /[Pp]ercentile/); assert.match(t, /RAG/); assert.match(t, /Server-side PDF/i);
    assert.match(t, /UV_HANDLE_CLOSING/);
  });
  test('42. Acceptance manuel kontrolü ayırır (otomatik ≠ manuel)', () => {
    const t = read(DOCS.acceptance);
    assert.match(t, /Manuel kontrol/i);
    assert.match(t, /NOT TESTED/);
    assert.match(t, /otomatik test/i);
  });
  test('43. Setup güvenli placeholder kullanır', () => {
    const t = read(DOCS.setup);
    assert.match(t, /placeholder/i);
    assert.match(t, /\.env/);
    assert.ok(!/sk-ant-[A-Za-z0-9]{20,}/.test(t));
  });
  test('44. PDF adımı vardır (setup veya demo)', () => { assert.ok(/PDF/.test(read(DOCS.demo)) || /PDF/.test(read(DOCS.overview))); });
  test('45. İnsan onayı açıklaması vardır', () => { assert.match(read(DOCS.overview), /İnsan uzman/i); assert.match(read(DOCS.security), /insan|onay/i); });
  test('45b. PILOT_DEMO_GUIDE PDF adımı içerir', () => { assert.match(read('PILOT_DEMO_GUIDE.md'), /PDF/); });
});
