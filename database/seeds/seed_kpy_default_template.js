'use strict';

/**
 * seed_kpy_default_template.js — Varsayılan "KPY Varsayılan Değerlendirme Şablonu"nu
 * (KPY_DEFAULT v1) veritabanına idempotent olarak ekler.
 *
 * Tasarım (WEB-08C):
 *   * MIGRATION DEĞİL: şema (006) zaten mevcut; bu yalnız iş verisi tohumlamasıdır.
 *   * Transaction içinde çalışır (BEGIN/COMMIT, hata → ROLLBACK).
 *   * IDEMPOTENT: üç unique constraint üzerinde ON CONFLICT DO NOTHING ile aynı
 *     kaydı ikinci kez eklemez; eksik boyut/kriter varsa tamamlar; mevcut kayıtları
 *     (ör. admin'in is_active toggle'larını) EZMEZ.
 *   * İzole test şemasıyla test edilebilsin diye ana mantık `seedKpyDefaultTemplate(pool)`
 *     fonksiyonundadır; doğrudan çalıştırıldığında env pool'unu kullanır.
 *   * Console'a asla secret / DATABASE_URL yazmaz.
 *
 * Kullanım (gerçek DB):  npm run seed:kpy-template
 */

const crypto = require('node:crypto');
const DATA = require('./kpy-default-template.data');

/**
 * @param {{connect: Function}} pool  pg Pool veya uyumlu SchemaPool (connect() döndürür)
 * @param {{actorUserId?: string|null}} [options]
 * @returns {Promise<{templateId: string, inserted: {template: number, dimensions: number, criteria: number}, alreadyPresent: boolean}>}
 */
async function seedKpyDefaultTemplate(pool, options = {}) {
  const actorUserId = options.actorUserId || null;
  const inserted = { template: 0, dimensions: 0, criteria: 0 };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Template — (template_code, version) tekildir.
    const t = DATA.template;
    const templateId = crypto.randomUUID();
    const tRes = await client.query(
      `INSERT INTO assessment_templates (id, template_code, template_name, version, description, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (template_code, version) DO NOTHING
       RETURNING id`,
      [templateId, t.template_code, t.template_name, t.version, t.description, t.is_active]
    );
    let realTemplateId;
    if (tRes.rows.length > 0) {
      realTemplateId = tRes.rows[0].id;
      inserted.template = 1;
    } else {
      const existing = await client.query(
        'SELECT id FROM assessment_templates WHERE template_code = $1 AND version = $2',
        [t.template_code, t.version]
      );
      realTemplateId = existing.rows[0].id;
    }

    // 2. Dimensions — (template_id, dimension_code) tekildir.
    const dimIdByCode = {};
    for (const d of DATA.dimensions) {
      const dimId = crypto.randomUUID();
      const dRes = await client.query(
        `INSERT INTO assessment_dimensions
           (id, template_id, dimension_code, dimension_name, description, display_order, weight, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)
         ON CONFLICT (template_id, dimension_code) DO NOTHING
         RETURNING id`,
        [dimId, realTemplateId, d.dimension_code, d.dimension_name, d.description, d.display_order, d.weight]
      );
      if (dRes.rows.length > 0) {
        dimIdByCode[d.dimension_code] = dRes.rows[0].id;
        inserted.dimensions += 1;
      } else {
        const ex = await client.query(
          'SELECT id FROM assessment_dimensions WHERE template_id = $1 AND dimension_code = $2',
          [realTemplateId, d.dimension_code]
        );
        dimIdByCode[d.dimension_code] = ex.rows[0].id;
      }
    }

    // 3. Criteria — (dimension_id, criterion_code) tekildir.
    for (const c of DATA.criteria) {
      const dimensionId = dimIdByCode[c.dimension_code];
      const critId = crypto.randomUUID();
      const cRes = await client.query(
        `INSERT INTO assessment_criteria
           (id, dimension_id, criterion_code, criterion_name, description, question_text,
            score_type, min_score, max_score, weight, display_order, is_required, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true)
         ON CONFLICT (dimension_id, criterion_code) DO NOTHING
         RETURNING id`,
        [
          critId, dimensionId, c.criterion_code, c.criterion_name, c.description, c.question_text,
          c.score_type, c.min_score, c.max_score, c.weight, c.display_order, c.is_required,
        ]
      );
      if (cRes.rows.length > 0) inserted.criteria += 1;
    }

    // 4. Audit — yalnız gerçekten bir şey eklendiyse (idempotent re-run gürültü yapmasın).
    const anyInserted = inserted.template + inserted.dimensions + inserted.criteria > 0;
    if (anyInserted) {
      await client.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details_json)
         VALUES ($1, $2, 'KPY_TEMPLATE_SEEDED', 'assessment_template', $3, $4::jsonb)`,
        [
          crypto.randomUUID(),
          actorUserId,
          realTemplateId,
          JSON.stringify({
            templateCode: t.template_code,
            version: t.version,
            inserted,
            source: 'seed:kpy-template',
          }),
        ]
      );
    }

    await client.query('COMMIT');
    return {
      templateId: realTemplateId,
      inserted,
      alreadyPresent: !anyInserted,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { seedKpyDefaultTemplate };

// ── CLI: doğrudan çalıştırıldığında env pool ile tohumla ──────────────────────
if (require.main === module) {
  require('dotenv').config();
  const pool = require('../../apps/api/src/database/pool');

  (async () => {
    if (!process.env.DATABASE_URL) {
      console.error('[seed] DATABASE_URL tanımlı değil. .env dosyanızı kontrol edin.');
      process.exit(1);
    }
    try {
      const result = await seedKpyDefaultTemplate(pool);
      // Secret / DATABASE_URL yazmadan yalnız özet.
      if (result.alreadyPresent) {
        console.log(`[seed] KPY_DEFAULT v${DATA.template.version} zaten mevcut — değişiklik yok (idempotent).`);
      } else {
        const i = result.inserted;
        console.log(
          `[seed] KPY_DEFAULT tohumlandı → template: ${i.template}, boyut: ${i.dimensions}, kriter: ${i.criteria} eklendi.`
        );
      }
      console.log(`[seed] Template ID: ${result.templateId}`);
    } catch (err) {
      console.error('[seed] Hata:', err.message);
      process.exitCode = 1;
    } finally {
      await pool.closePool().catch(() => {});
    }
  })();
}
