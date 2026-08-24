'use strict';

/**
 * prepare-portfolio-demo.js — Çok-firmalı portföy demo CLI'si (Faz C görselleştirme).
 *
 * Yönetici portföy kokpitinin olgunluk dağılımı / onay-bekleyen / uyarı panelleri anlamlı
 * görünsün diye birkaç SENTETİK firma (DEMO-PF-00x) hazırlar. Mevcut DEMO-KPY-001'e dokunmaz.
 * YALNIZ mock AI sağlayıcı; CANLI ağ çağrısı YOK. Idempotent. Log yalnız güvenli metadata.
 *
 * Normal `npm test` bu scripti ÇALIŞTIRMAZ (açık ops adımı).
 */

require('dotenv').config();

const { preparePortfolioDemo } = require('../apps/api/src/services/portfolio-demo.service');

function log(msg) { process.stdout.write('[portfolio-demo] ' + msg + '\n'); }

async function main() {
  if (!process.env.DATABASE_URL) {
    log('atlandı: DATABASE_URL tanımlı değil.');
    return 0;
  }
  // eslint-disable-next-line global-require
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await preparePortfolioDemo(pool, { log });
    if (!res.ok) { log('atlandı (' + res.reason + ')'); return 0; }
    log('hazır: ' + res.summary.firms + ' firma | oluşturulan=' + res.summary.firmsCreated + ' | provider=' + res.summary.provider);
    return 0;
  } finally {
    await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => { log('beklenmeyen hata: ' + err.message); process.exit(1); });
}

module.exports = { main };
