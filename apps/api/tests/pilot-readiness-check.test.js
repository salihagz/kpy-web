'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../../');
const SCRIPT_PATH = path.join(ROOT, 'scripts/pilot-readiness-check.js');
const SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const { runChecks, classify } = require(SCRIPT_PATH);

// Mock pool: her SQL için kontrollü satır döndürür (gerçek DB yok).
function mockPool(opts) {
  opts = opts || {};
  return {
    query: async function (sql) {
      if (opts.throwAll) throw new Error('db down');
      if (/SELECT 1 AS ok/.test(sql)) return { rows: [{ ok: 1 }] };
      if (/MAX\(version\)/.test(sql)) return { rows: [{ v: opts.version !== undefined ? opts.version : 7 }] };
      if (/KPY_DEFAULT/.test(sql)) return { rows: opts.template === false ? [] : [{}] };
      if (/DEMO-KPY-001/.test(sql)) return { rows: opts.demo === false ? [] : [{}] };
      return { rows: [] };
    },
  };
}
const GOOD_ENV = { DATABASE_URL: 'postgresql://x', SESSION_SECRET: 's'.repeat(40), AI_PROVIDER: 'mock' };
function base(over) { return Object.assign({ env: GOOD_ENV, nodeVersion: '20.5.0', pool: mockPool() }, over || {}); }

describe('pilot readiness — statik güvenlik', () => {
  test('1. Script vardır ve runChecks dışa açar', () => { assert.ok(fs.existsSync(SCRIPT_PATH)); assert.equal(typeof runChecks, 'function'); });
  test('2. DB\'ye yazmaz (yalnız SELECT)', () => { assert.ok(!/\b(INSERT|UPDATE|DELETE|CREATE|DROP|TRUNCATE|ALTER)\b/i.test(SRC)); });
  test('3. Migration çalıştırmaz', () => { assert.ok(!/runMigrations|migration-runner|require\([^)]*migrate/i.test(SRC)); });
  test('4. Demo seed çalıştırmaz', () => { assert.ok(!/prepare-ai-report|seedKpy|seed_kpy|require\([^)]*seed/i.test(SRC)); });
  test('5. Canlı Anthropic çağrısı yok', () => { assert.ok(!/generateStructuredReport|api\.anthropic\.com|anthropic-provider/i.test(SRC)); assert.ok(!/\bfetch\s*\(/.test(SRC)); });
  test('6. Secret değeri yazdırılmaz (output yalnız durum alanları)', async () => {
    const r = await runChecks(base());
    assert.deepEqual(Object.keys(r).sort(), ['aiProvider', 'database', 'demoData', 'environment', 'frontendFiles', 'migrations', 'node', 'overall', 'printFiles', 'templateSeed'].sort());
    const s = JSON.stringify(r);
    assert.ok(!/postgresql:|s{40}|sk-ant/i.test(s), 'çıktı secret içermemeli');
  });
});

describe('pilot readiness — denetim mantığı', () => {
  test('7. Node PASS (>=20) / FAIL (<20)', async () => {
    assert.equal((await runChecks(base({ nodeVersion: '20.0.0' }))).node, 'PASS');
    assert.equal((await runChecks(base({ nodeVersion: '18.19.0' }))).node, 'FAIL');
  });
  test('8. Environment boolean (PASS/WARNING/FAIL, değer yok)', async () => {
    assert.equal((await runChecks(base())).environment, 'PASS');
    assert.equal((await runChecks(base({ env: { DATABASE_URL: 'x', SESSION_SECRET: 'short' } }))).environment, 'WARNING');
    assert.equal((await runChecks(base({ env: { SESSION_SECRET: 's'.repeat(40) }, pool: null }))).environment, 'FAIL');
  });
  test('9. DB health: mock PASS; hata → FAIL', async () => {
    assert.equal((await runChecks(base())).database, 'PASS');
    assert.equal((await runChecks(base({ pool: mockPool({ throwAll: true }) }))).database, 'FAIL');
  });
  test('10. Migration version >=7 PASS; <7 FAIL', async () => {
    assert.equal((await runChecks(base({ pool: mockPool({ version: 7 }) }))).migrations, 'PASS');
    assert.equal((await runChecks(base({ pool: mockPool({ version: 5 }) }))).migrations, 'FAIL');
  });
  test('11. KPY seed PASS/WARNING', async () => {
    assert.equal((await runChecks(base())).templateSeed, 'PASS');
    assert.equal((await runChecks(base({ pool: mockPool({ template: false }) }))).templateSeed, 'WARNING');
  });
  test('12. Demo data PASS/WARNING', async () => {
    assert.equal((await runChecks(base())).demoData, 'PASS');
    assert.equal((await runChecks(base({ pool: mockPool({ demo: false }) }))).demoData, 'WARNING');
  });
  test('13. AI provider boolean (mock PASS / anthropic+key PASS / anthropic-key WARNING)', async () => {
    assert.equal((await runChecks(base({ env: Object.assign({}, GOOD_ENV, { AI_PROVIDER: 'mock' }) }))).aiProvider, 'PASS');
    assert.equal((await runChecks(base({ env: Object.assign({}, GOOD_ENV, { AI_PROVIDER: 'anthropic', AI_API_KEY: 'x', AI_MODEL: 'm' }) }))).aiProvider, 'PASS');
    assert.equal((await runChecks(base({ env: Object.assign({}, GOOD_ENV, { AI_PROVIDER: 'anthropic' }) }))).aiProvider, 'WARNING');
  });
  test('14. Frontend dosyaları PASS (gerçek fs); mock eksik → FAIL', async () => {
    assert.equal((await runChecks(base())).frontendFiles, 'PASS');
    assert.equal((await runChecks(base({ fs: { existsSync: function () { return false; } } }))).frontendFiles, 'FAIL');
  });
  test('15. Print dosyaları PASS (gerçek fs); mock eksik → FAIL', async () => {
    assert.equal((await runChecks(base())).printFiles, 'PASS');
    assert.equal((await runChecks(base({ fs: { existsSync: function () { return false; } } }))).printFiles, 'FAIL');
  });
  test('16. READY: tüm denetimler yeşil', async () => {
    const r = await runChecks(base({ env: Object.assign({}, GOOD_ENV) }));
    assert.equal(r.overall, 'READY');
  });
  test('17. CONDITIONAL_READY: soft WARNING (demo hazır değil)', async () => {
    const r = await runChecks(base({ pool: mockPool({ demo: false }) }));
    assert.equal(r.overall, 'CONDITIONAL_READY');
  });
  test('18. NOT_READY: hard FAIL (DB yok)', async () => {
    const r = await runChecks(base({ pool: null, env: { SESSION_SECRET: 's'.repeat(40) } }));
    assert.equal(r.overall, 'NOT_READY');
  });
  test('19. JSON serialize edilebilir', async () => { const r = await runChecks(base()); assert.deepEqual(JSON.parse(JSON.stringify(r)), r); });
  test('20. Hata güvenli: pool tümü throw → NOT_READY, throw etmez', async () => {
    let r;
    await assert.doesNotReject(async () => { r = await runChecks(base({ pool: mockPool({ throwAll: true }) })); });
    assert.equal(r.overall, 'NOT_READY');
  });
  test('21. classify saf fonksiyon', () => {
    assert.equal(classify({ node: 'PASS', environment: 'PASS', database: 'PASS', migrations: 'PASS', frontendFiles: 'PASS', printFiles: 'PASS', templateSeed: 'PASS', demoData: 'PASS', aiProvider: 'PASS' }), 'READY');
    assert.equal(classify({ node: 'FAIL', environment: 'PASS', database: 'PASS', migrations: 'PASS', frontendFiles: 'PASS', printFiles: 'PASS', templateSeed: 'PASS', demoData: 'PASS', aiProvider: 'PASS' }), 'NOT_READY');
  });
});
