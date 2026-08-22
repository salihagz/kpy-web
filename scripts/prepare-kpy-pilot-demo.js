'use strict';

/**
 * prepare-kpy-pilot-demo.js — CLI sarmalayıcı (§3). Admin endpoint ile AYNI servisi
 * (demo-pilot.service) kullanır. child_process/shell YOK. YALNIZ mock; canlı çağrı YOK.
 */

require('dotenv').config();

const { preparePilotDemo, DEMO_COMPANY_CODE } = require('../apps/api/src/services/demo-pilot.service');

function log(msg) { process.stdout.write('[pilot-demo] ' + msg + '\n'); }

async function main() {
  if (!process.env.DATABASE_URL) { log('atlandı: DATABASE_URL tanımlı değil.'); return 0; }
  // eslint-disable-next-line global-require
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await preparePilotDemo(pool, { log });
    if (!res.ok) { log('atlandı (' + res.reason + ')'); return 0; }
    log('hazır: ' + DEMO_COMPANY_CODE
      + ' | assessments=' + res.summary.assessments
      + ' | openEnded=' + res.summary.openEndedAnswered
      + ' | expertRuns=' + res.summary.expertAnalysisRuns
      + ' | aiReports=' + res.summary.aiReports
      + ' | provider=' + res.summary.provider);
    return 0;
  } finally {
    await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  main().then((c) => process.exit(c)).catch(() => { log('beklenmeyen hata.'); process.exit(1); });
}

module.exports = { main };
