'use strict';

/**
 * pilot-readiness-check.js — Pilot v1 hazırlık denetimi (WEB-10D2).
 *
 * Salt-OKUR bir sağlık denetimidir. DB'ye YAZMAZ, migration ÇALIŞTIRMAZ, demo seed
 * ÇALIŞTIRMAZ, canlı Claude çağrısı YAPMAZ. Yalnız boolean/durum özeti üretir; hiçbir
 * secret değeri (API key / SESSION_SECRET / DATABASE_URL / parola) YAZDIRILMAZ.
 *
 * Çıktı alanları: node, environment, database, migrations, templateSeed, demoData,
 * aiProvider, frontendFiles, printFiles, overall (READY|CONDITIONAL_READY|NOT_READY).
 *
 * Test edilebilirlik: runChecks(options) ile env/nodeVersion/fs/pool enjekte edilebilir;
 * böylece gerçek DB/dosya sistemi olmadan (mock) doğrulanır.
 */

require('dotenv').config();

const path = require('node:path');
const REAL_FS = require('node:fs');
const ROOT = path.join(__dirname, '..');

// Denetlenecek zorunlu frontend / print dosyaları (kaynağa göre relatif).
var FRONTEND_FILES = [
  'apps/web/public/index.html',
  'apps/web/public/assets/js/main.js',
  'apps/web/public/assets/js/core/api-client.js',
  'apps/web/public/assets/js/repositories/ai-report.repository.js',
  'apps/web/public/assets/js/views/assessment-detail.view.js',
  'apps/web/public/assets/js/views/assessment-ai-report.view.js',
];
var PRINT_FILES = [
  'apps/web/public/assets/js/views/assessment-ai-report-print.view.js',
  'apps/web/public/assets/css/ai-report-print.css',
  'apps/web/public/assets/css/ai-report.css',
];

var MIN_NODE_MAJOR = 20;
var MIN_SCHEMA_VERSION = 7;
var MIN_SESSION_SECRET_LEN = 32;

function nodeMajor(v) {
  var m = String(v || '').replace(/^v/, '').split('.')[0];
  var n = parseInt(m, 10);
  return isFinite(n) ? n : 0;
}
function filesExist(fsmod, list) {
  return list.every(function (rel) { try { return fsmod.existsSync(path.join(ROOT, rel)); } catch (_e) { return false; } });
}

// DB'den tek satır güvenli oku (yalnız SELECT); hata → null.
async function safeQuery(pool, sql, params) {
  try { var r = await pool.query(sql, params || []); return r && r.rows ? r.rows : []; }
  catch (_e) { return null; }
}

async function runChecks(options) {
  options = options || {};
  var env = options.env || process.env;
  var nodeVersion = options.nodeVersion || process.versions.node;
  var fsmod = options.fs || REAL_FS;

  var out = {
    node: 'FAIL', environment: 'FAIL', database: 'FAIL', migrations: 'FAIL',
    templateSeed: 'WARNING', demoData: 'WARNING', aiProvider: 'WARNING',
    frontendFiles: 'FAIL', printFiles: 'FAIL', overall: 'NOT_READY',
  };

  // 1) Node.
  out.node = nodeMajor(nodeVersion) >= MIN_NODE_MAJOR ? 'PASS' : 'FAIL';

  // 2) Environment (yalnız tanımlılık; DEĞER YAZDIRILMAZ).
  var hasDbUrl = typeof env.DATABASE_URL === 'string' && env.DATABASE_URL.length > 0;
  var secret = typeof env.SESSION_SECRET === 'string' ? env.SESSION_SECRET : '';
  if (!hasDbUrl) out.environment = 'FAIL';
  else if (secret.length < MIN_SESSION_SECRET_LEN) out.environment = 'WARNING';
  else out.environment = 'PASS';

  // 3) AI provider (boolean; değer yazdırılmaz).
  var provider = String(env.AI_PROVIDER || 'mock').toLowerCase();
  if (provider === 'mock') out.aiProvider = 'PASS';
  else if (provider === 'anthropic') out.aiProvider = (env.AI_API_KEY && env.AI_MODEL) ? 'PASS' : 'WARNING';
  else out.aiProvider = 'WARNING';

  // 4) Frontend / print dosyaları.
  out.frontendFiles = filesExist(fsmod, FRONTEND_FILES) ? 'PASS' : 'FAIL';
  out.printFiles = filesExist(fsmod, PRINT_FILES) ? 'PASS' : 'FAIL';

  // 5) DB'ye bağlı denetimler (salt-okur). pool enjekte edilebilir; yoksa DATABASE_URL ile pg.
  var pool = options.pool || null;
  var ownPool = false;
  if (!pool && hasDbUrl && options.pool !== null) {
    try {
      // eslint-disable-next-line global-require
      var pg = require('pg');
      pool = new pg.Pool({ connectionString: env.DATABASE_URL });
      ownPool = true;
    } catch (_e) { pool = null; }
  }

  if (pool) {
    var ping = await safeQuery(pool, 'SELECT 1 AS ok');
    out.database = ping === null ? 'FAIL' : 'PASS';

    if (out.database === 'PASS') {
      var ver = await safeQuery(pool, 'SELECT MAX(version) AS v FROM schema_migrations');
      var v = ver && ver[0] ? Number(ver[0].v) : 0;
      out.migrations = (isFinite(v) && v >= MIN_SCHEMA_VERSION) ? 'PASS' : 'FAIL';

      var tpl = await safeQuery(pool, "SELECT 1 FROM assessment_templates WHERE template_code = 'KPY_DEFAULT' LIMIT 1");
      out.templateSeed = (tpl && tpl.length > 0) ? 'PASS' : 'WARNING';

      var demo = await safeQuery(pool, "SELECT 1 FROM companies WHERE company_code = 'DEMO-KPY-001' LIMIT 1");
      out.demoData = (demo && demo.length > 0) ? 'PASS' : 'WARNING';
    }
  } else {
    out.database = 'FAIL';
  }

  if (ownPool && pool && typeof pool.end === 'function') { try { await pool.end(); } catch (_e) { /* yoksay */ } }

  out.overall = classify(out);
  return out;
}

function classify(out) {
  var hard = [out.node, out.environment, out.database, out.migrations, out.frontendFiles, out.printFiles];
  if (hard.indexOf('FAIL') !== -1) return 'NOT_READY';
  var soft = [out.templateSeed, out.demoData, out.aiProvider, out.environment];
  if (soft.indexOf('WARNING') !== -1) return 'CONDITIONAL_READY';
  return 'READY';
}

async function main() {
  var res = await runChecks({});
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  return res.overall === 'NOT_READY' ? 2 : 0;
}

if (require.main === module) {
  main()
    .then(function (code) { process.exit(code); })
    .catch(function () { process.stdout.write(JSON.stringify({ overall: 'NOT_READY', error: 'unexpected' }) + '\n'); process.exit(2); });
}

module.exports = { runChecks, classify, FRONTEND_FILES: FRONTEND_FILES, PRINT_FILES: PRINT_FILES };
