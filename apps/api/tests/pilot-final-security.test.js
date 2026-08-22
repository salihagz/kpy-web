'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../../');
function abs(rel) { return path.join(ROOT, rel); }
function read(rel) { return fs.readFileSync(abs(rel), 'utf8'); }
function exists(rel) { return fs.existsSync(abs(rel)); }
function walk(rel, ext) {
  const dir = abs(rel);
  const out = [];
  (function rec(d) {
    if (!fs.existsSync(d)) return;
    fs.readdirSync(d).forEach(function (f) {
      const full = path.join(d, f);
      if (fs.statSync(full).isDirectory()) rec(full);
      else if (!ext || f.endsWith(ext)) out.push(full);
    });
  })(dir);
  return out;
}
function readAll(files) { return files.map(function (f) { return fs.readFileSync(f, 'utf8'); }).join('\n'); }

const FRONTEND_JS = walk('apps/web/public/assets/js', '.js');
const FRONTEND_SRC = readAll(FRONTEND_JS);
const API_SRC = readAll(walk('apps/api/src', '.js'));
const SCRIPTS_SRC = readAll(walk('scripts', '.js'));
const PROD_SRC = FRONTEND_SRC + '\n' + API_SRC + '\n' + SCRIPTS_SRC;

const AI_VIEWS = [
  'apps/web/public/assets/js/views/assessment-ai-report.view.js',
  'apps/web/public/assets/js/views/assessment-ai-report-print.view.js',
  'apps/web/public/assets/js/repositories/ai-report.repository.js',
];
const AI_VIEW_SRC = AI_VIEWS.map(read).join('\n');
const PKG = JSON.parse(read('package.json'));

describe('final security — frontend sızıntı yok', () => {
  test('46. Frontend doğrudan Anthropic isteği yok', () => { assert.ok(!/api\.anthropic\.com/.test(FRONTEND_SRC)); assert.ok(!/https?:\/\/[^"'`]*anthropic/i.test(FRONTEND_SRC)); });
  test('47. Frontend AI_API_KEY yok', () => { assert.ok(!/AI_API_KEY/.test(FRONTEND_SRC)); assert.ok(!/apiKey/i.test(AI_VIEW_SRC)); });
  test('48. Production kaynakta hardcoded Anthropic key yok', () => { assert.ok(!/sk-ant-[A-Za-z0-9]{15,}/.test(PROD_SRC)); });
  test('49. Production kaynakta gömülü DB parolası yok (env\'den okunur)', () => { assert.ok(!/postgres(?:ql)?:\/\//i.test(API_SRC), 'src DB URL gömmemeli (env kullanır)'); });
  test('50. Production kaynakta gömülü SESSION_SECRET değeri yok', () => { assert.ok(!/SESSION_SECRET\s*=\s*['"][^'"]{8,}['"]/.test(PROD_SRC)); });
});

describe('final security — DOM / XSS', () => {
  test('51. AI output console.log yok', () => { assert.ok(!/console\.log\s*\([^)]*(output|report\.output|raw)/i.test(AI_VIEW_SRC)); });
  test('52. Snapshot console.log yok', () => { assert.ok(!/console\.[a-z]+\([^)]*snapshot/i.test(PROD_SRC)); });
  test('53. Print view snapshot okumaz', () => { const s = read('apps/web/public/assets/js/views/assessment-ai-report-print.view.js'); assert.ok(!/inputSnapshot|comparisonSnapshot/i.test(s)); });
  test('54. Prompt DOM\'a girmez (AI view prompt okumaz)', () => { assert.ok(!/systemPrompt|\.prompt\b/i.test(AI_VIEW_SRC)); });
  test('55. Yeni AI view\'larda innerHTML yok', () => { assert.ok(!/innerHTML/.test(AI_VIEW_SRC)); });
  test('56. document.write yok (AI view)', () => { assert.ok(!/document\.write/.test(AI_VIEW_SRC)); });
  test('57. insertAdjacentHTML yok (AI view)', () => { assert.ok(!/insertAdjacentHTML/.test(AI_VIEW_SRC)); });
  test('58. eval yok (production kaynak)', () => { assert.ok(!/\beval\s*\(/.test(PROD_SRC)); });
  test('59. new Function yok (frontend production)', () => { assert.ok(!/new Function\s*\(/.test(FRONTEND_SRC), 'frontend runtime new Function kullanmamalı'); });
});

describe('final security — test/izolasyon', () => {
  test('60. npm test canlı smoke / demo hazırlamayı çağırmaz', () => {
    assert.ok(!/smoke/.test(PKG.scripts.test), 'npm test smoke çalıştırmamalı');
    assert.ok(!/prepare-ai-report/.test(PKG.scripts.test), 'npm test demo hazırlamayı çağırmamalı');
  });
  test('61. Demo hazırlama scripti mock provider kullanır', () => { const s = read('scripts/prepare-ai-report-demo.js'); assert.match(s, /provider:\s*'mock'/); assert.ok(!/provider:\s*'anthropic'/.test(s)); });
  test('62. Canlı smoke ayrı script (npm test\'te değil)', () => { assert.equal(PKG.scripts['smoke:anthropic-report'], 'node scripts/anthropic-ai-report-smoke.js --live'); assert.ok(!/anthropic-ai-report-smoke\.js --live/.test(PKG.scripts.test)); });
  test('63. .env gitignore edilir', () => { const gi = read('.gitignore'); assert.match(gi, /^\.env$/m); assert.match(gi, /^\.env\.\*$/m); });
  test('64. .env.example yalnız placeholder (gerçek anahtar yok)', () => {
    const e = read('.env.example');
    assert.ok(!/sk-ant-[A-Za-z0-9]{15,}/.test(e));
    assert.match(e, /AI_PROVIDER=mock/);
    assert.match(e, /CHANGE_ME|change-me|<|placeholder/i);
  });
  test('65. PII demo verisinde yok (script + fixture)', () => {
    const s = read('scripts/prepare-ai-report-demo.js') + read('scripts/fixtures/anthropic-report-smoke-input.js');
    assert.ok(!/@[a-z0-9.-]+\.[a-z]{2,}/i.test(s), 'e-posta olmamalı');
    assert.ok(!/\+90\d|\b05\d{9}\b/.test(s), 'telefon olmamalı');
    assert.match(s, /Sentetik/);
  });
  test('66. Demo DB testi izole şema kullanır (public\'e yazmaz)', () => { const t = read('apps/api/tests/ai-report-demo-preparation.test.js'); assert.match(t, /SchemaPool|withTestSchema|CREATE SCHEMA/); });
  test('67. Public demo hazırlama testte çalışmaz (glob scripts\'i içermez)', () => { assert.match(PKG.scripts.test, /apps\/api\/tests\/\*\.test\.js/); assert.ok(!/scripts\//.test(PKG.scripts.test)); });
  test('68. Pilot docs gerçek firma verisi içermez (Sentetik/DEMO)', () => {
    const docs = read('docs/pilot-v1/PILOT_V1_DEMO_SCRIPT.md') + read('docs/pilot-v1/PILOT_V1_OVERVIEW.md');
    assert.match(docs, /Sentetik|DEMO-KPY-001/);
  });
  test('69. Kritik güvenlik TODO/FIXME/blocker yok', () => { assert.ok(!/(TODO|FIXME|XXX|HACK)[^\n]*(secret|api key|password|blocker|güvenlik açığı)/i.test(PROD_SRC)); });
  test('70. Test glob mevcut yapı korunur (api+web tests)', () => { assert.match(PKG.scripts.test, /apps\/api\/tests\/\*\.test\.js apps\/web\/tests\/\*\.test\.js/); });
});
