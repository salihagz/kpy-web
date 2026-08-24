'use strict';

/**
 * portal.service.js — Firma portalı veri servisi (Faz D).
 *
 * VERİ İZOLASYONU (kritik): Bu servis YALNIZ actor.companyId'ye ait veriyi döndürür.
 * Dışarıdan company_id parametresi ALMAZ; hangi firmanın verisinin görüneceği tamamen
 * oturumdaki firma bağına (users.company_id → req.user.companyId) sabitlenir. Böylece
 * bir firma kullanıcısı başka firmanın verisine erişemez.
 *
 * Kapsam (karar): özet (skor + olgunluk + boyut skorları) + YALNIZ ONAYLI (approved)
 * AI rapor çıktısı. Taslak/incelemedeki (review) raporlar firmaya GÖSTERİLMEZ.
 * Salt-okunur; yan etki/audit YOK.
 */

const { buildComparison } = require('./assessment-comparison.service');

function _numOrNull(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function getMyPortalOverview(actor, deps = {}) {
  const pool = deps.pool || deps;
  if (!pool || typeof pool.query !== 'function') {
    return { ok: false, status: 500, error: 'Veritabanı bağlantısı yok.', code: 'PORTAL_NO_POOL' };
  }
  const companyId = actor && actor.companyId;
  if (!companyId) {
    return { ok: false, status: 403, error: 'Firma portalı için firma bağı gereklidir.', code: 'PORTAL_NO_COMPANY' };
  }

  const coRes = await pool.query(
    'SELECT id, company_code, company_name, sector FROM companies WHERE id = $1',
    [companyId]
  );
  if (coRes.rows.length === 0) {
    return { ok: false, status: 404, error: 'Firma bulunamadı.', code: 'PORTAL_COMPANY_NOT_FOUND' };
  }
  const co = coRes.rows[0];

  // En son aktif değerlendirme (yalnız kendi firması).
  const aRes = await pool.query(
    `SELECT id, assessment_status, completed_at
       FROM assessments
      WHERE company_id = $1 AND archived_at IS NULL
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [companyId]
  );
  const assessment = aRes.rows[0] || null;

  let summary = null;
  let dimensions = [];
  let report = null;
  let comparison = { peerSampleCount: 0, overallPeerAverage: null };

  if (assessment) {
    // Genel (overall) özet.
    const ov = await pool.query(
      `SELECT overall_score, maturity_level, calculated_at
         FROM assessment_summary
        WHERE assessment_id = $1 AND dimension_id IS NULL`,
      [assessment.id]
    );
    if (ov.rows.length > 0) {
      const o = ov.rows[0];
      summary = {
        overallScore: _numOrNull(o.overall_score),
        maturityLevel: o.maturity_level || null,
        calculatedAt: o.calculated_at || null,
      };
      // Boyut skorları (radar için).
      const dr = await pool.query(
        `SELECT d.dimension_code AS code, d.dimension_name AS name, s.dimension_score AS score
           FROM assessment_summary s
           JOIN assessment_dimensions d ON d.id = s.dimension_id
          WHERE s.assessment_id = $1 AND s.dimension_id IS NOT NULL
          ORDER BY d.display_order ASC`,
        [assessment.id]
      );
      dimensions = dr.rows.map((r) => ({ code: r.code, name: r.name, score: _numOrNull(r.score) }));

      // Emsal (peer) kıyaslaması — aynı şablondaki DİĞER firmaların ortalamaları.
      // Başarısızsa boyutlar peer'siz gösterilir (portal bloklanmaz).
      try {
        const cmp = await buildComparison(assessment.id, { pool });
        comparison = {
          peerSampleCount: cmp.sampleCount || 0,
          overallPeerAverage: cmp.overall ? _numOrNull(cmp.overall.peerAverage) : null,
        };
        const byCode = {};
        (cmp.dimensions || []).forEach((d) => { byCode[d.code] = d; });
        dimensions = dimensions.map((d) => {
          const c = byCode[d.code];
          return Object.assign({}, d, {
            peerAverage: c ? _numOrNull(c.peerAverage) : null,
            difference: c ? _numOrNull(c.difference) : null,
          });
        });
      } catch (e) { /* peer verisi opsiyonel */ }
    }

    // YALNIZ onaylanmış (approved) rapor; düzenlenmiş varsa o gösterilir.
    const rr = await pool.query(
      `SELECT version, approved_at, COALESCE(edited_output_json, output_json) AS output
         FROM ai_assessment_reports
        WHERE assessment_id = $1 AND status = 'approved'
        ORDER BY version DESC
        LIMIT 1`,
      [assessment.id]
    );
    if (rr.rows.length > 0 && rr.rows[0].output) {
      report = {
        version: rr.rows[0].version,
        approvedAt: rr.rows[0].approved_at || null,
        output: rr.rows[0].output,
      };
    }
  }

  return {
    ok: true,
    company: { id: co.id, code: co.company_code, name: co.company_name, sector: co.sector || null },
    assessment: assessment
      ? { id: assessment.id, status: assessment.assessment_status, completedAt: assessment.completed_at || null }
      : null,
    summary,
    dimensions,
    report,
    comparison,
  };
}

module.exports = { getMyPortalOverview };
