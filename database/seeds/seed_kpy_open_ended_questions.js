'use strict';

/**
 * seed_kpy_open_ended_questions.js — KPY_DEFAULT açık uçlu soru setini idempotent seed eder.
 *
 * Kurallar: mevcut şablon/kriterlere DOKUNMAZ; yalnız open_ended_questions'a ekler.
 * ON CONFLICT (template_id, question_code) DO NOTHING → tekrar çalıştırınca duplicate üretmez.
 * Secret/PII yazmaz; yalnız güvenli özet döndürür.
 */

require('dotenv').config();

const crypto = require('node:crypto');
const { templateCode, questions } = require('./kpy-open-ended-questions.data');

async function seedKpyOpenEndedQuestions(pool, options = {}) {
  const log = options.log || function () {};
  const t = await pool.query('SELECT id FROM assessment_templates WHERE template_code = $1 ORDER BY version DESC LIMIT 1', [templateCode]);
  if (t.rows.length === 0) {
    log('atlandı: KPY_DEFAULT şablonu yok (önce seed:kpy-template).');
    return { ok: false, reason: 'TEMPLATE_MISSING', inserted: 0 };
  }
  const templateId = t.rows[0].id;

  let inserted = 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const q of questions) {
      const res = await client.query(
        `INSERT INTO open_ended_questions
           (id, template_id, dimension_code, question_code, question_text, help_text, is_required, display_order, max_length, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
         ON CONFLICT (template_id, question_code) DO NOTHING`,
        [crypto.randomUUID(), templateId, q.dimension_code, q.question_code, q.question_text, q.help_text, q.is_required, q.display_order, q.max_length]
      );
      if (res.rowCount > 0) inserted += 1;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  const total = await pool.query('SELECT COUNT(*)::int AS c FROM open_ended_questions WHERE template_id = $1', [templateId]);
  log('open-ended sorular: eklenen=' + inserted + ' toplam=' + total.rows[0].c);
  return { ok: true, inserted: inserted, total: total.rows[0].c };
}

async function main() {
  // eslint-disable-next-line global-require
  const { Pool } = require('pg');
  if (!process.env.DATABASE_URL) { process.stdout.write('[seed:open-ended] atlandı: DATABASE_URL yok.\n'); return 0; }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const r = await seedKpyOpenEndedQuestions(pool, { log: function (m) { process.stdout.write('[seed:open-ended] ' + m + '\n'); } });
    return r.ok ? 0 : 0;
  } finally { await pool.end().catch(function () {}); }
}

if (require.main === module) {
  main().then(function (c) { process.exit(c); }).catch(function () { process.stdout.write('[seed:open-ended] beklenmeyen hata.\n'); process.exit(1); });
}

module.exports = { seedKpyOpenEndedQuestions };
