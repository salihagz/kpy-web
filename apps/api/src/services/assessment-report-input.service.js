'use strict';

/**
 * assessment-report-input.service.js — AI raporunun kullanacağı GÜVENLİ ve DEĞİŞMEZ
 * input snapshot'ını üretir (WEB-10A2).
 *
 * Bu servis yalnızca OKUR; hiçbir tabloya YAZMAZ (ai_assessment_reports'a da yazmaz),
 * AI/dış model çağrısı YAPMAZ. Sonuç sade (JSON-serileştirilebilir), DB'den kopuk bir
 * snapshot'tır: oluşturulduktan sonra kaynak veri değişse bile bu kopya sabittir.
 *
 * Güvenlik: Yalnız whitelist alanlar seçilir. Parola/hash/salt, session, CSRF/token,
 * apiKey, DATABASE_URL, SESSION_SECRET, kullanıcı PII, audit içeriği ve ham DB hata
 * mesajı snapshot'a GİRMEZ. Son adımda recursive anahtar guard'ı çalıştırılır.
 *
 * Önkoşullar (domain error ile bloke):
 *   * Hiç skor yoksa       → ASSESSMENT_SCORES_REQUIRED
 *   * Summary hesaplı değil → ASSESSMENT_SUMMARY_REQUIRED
 * Eksik visit / eksik firma profil alanı raporu ENGELLEMEZ; yalnız uyarı üretir.
 */

const { normalizeScore } = require('./assessment-calculation.service');
const { buildComparison } = require('./assessment-comparison.service');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Firma profil tamlığı için beklenen (opsiyonel) alanlar. Eksikse info uyarısı.
const COMPANY_PROFILE_FIELDS = ['subSector', 'employeeCount', 'city', 'website'];

// Snapshot'ta HİÇBİR seviyede bulunmaması gereken anahtar parçaları (küçük harf,
// substring; büyük/küçük harf duyarsız). Savunma amaçlı son kontrol.
const FORBIDDEN_KEY_SUBSTRINGS = Object.freeze([
  'password', 'passwordhash', 'salt', 'session', 'csrf',
  'token', 'apikey', 'api_key', 'database_url', 'session_secret',
]);

function _num(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function _round(v, digits) {
  const n = _num(v);
  if (n === null) return null;
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

function _iso(d) {
  if (d === null || d === undefined) return null;
  if (d instanceof Date) return d.toISOString();
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

// pg DATE → yerel bileşenlerden YYYY-MM-DD (UTC kaymasını önler; visit.service ile aynı).
function _dateOnly(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function _plain(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function _domainError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function _pushWarning(list, code, severity, message) {
  if (list.some((w) => w.code === code)) return;
  list.push({ code, severity, message });
}

function _assertNoSensitiveKeys(node) {
  if (Array.isArray(node)) {
    for (const item of node) _assertNoSensitiveKeys(item);
    return;
  }
  if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      const kl = key.toLowerCase();
      if (FORBIDDEN_KEY_SUBSTRINGS.some((f) => kl.includes(f))) {
        throw _domainError('SNAPSHOT_SECURITY_VIOLATION', 'Snapshot güvenlik ihlali: yasak alan.');
      }
      _assertNoSensitiveKeys(node[key]);
    }
  }
}

/**
 * Aktif boyut + aktif kriter + (varsa) skor verisini toplayıp dimensions snapshot'ı,
 * flat scores listesi ve coverage metadata'sı ile canlı overall skoru üretir.
 */
async function _gatherDimensions(pool, assessmentId, templateId) {
  const res = await pool.query(
    `SELECT d.id             AS dim_id,
            d.dimension_code AS dim_code,
            d.dimension_name AS dim_name,
            d.description     AS dim_desc,
            d.display_order   AS dim_order,
            d.weight          AS dim_weight,
            c.id             AS crit_id,
            c.criterion_code AS crit_code,
            c.criterion_name AS crit_name,
            c.description     AS crit_desc,
            c.weight          AS crit_weight,
            c.min_score       AS min_score,
            c.max_score       AS max_score,
            c.display_order   AS crit_order,
            s.numeric_score   AS numeric_score,
            s.comment         AS score_comment
       FROM assessment_dimensions d
       LEFT JOIN assessment_criteria c
         ON c.dimension_id = d.id AND c.is_active = true
       LEFT JOIN assessment_scores s
         ON s.criterion_id = c.id AND s.assessment_id = $1
      WHERE d.template_id = $2 AND d.is_active = true
      ORDER BY d.display_order ASC, d.dimension_code ASC,
               c.display_order ASC NULLS LAST, c.criterion_code ASC NULLS LAST`,
    [assessmentId, templateId]
  );

  const byId = new Map();
  const order = [];
  const scores = [];

  for (const row of res.rows) {
    let dim = byId.get(row.dim_id);
    if (!dim) {
      dim = {
        id: row.dim_id,
        code: row.dim_code,
        name: row.dim_name,
        description: row.dim_desc === undefined ? null : row.dim_desc,
        weight: _num(row.dim_weight) ?? 0,
        criteria: [],
        scoredCriteriaCount: 0,
        totalCriteriaCount: 0,
        _weightedSum: 0,
        _weightTotal: 0,
      };
      byId.set(row.dim_id, dim);
      order.push(dim);
    }
    if (!row.crit_id) continue; // aktif kriteri olmayan boyut (LEFT JOIN null satırı)

    dim.totalCriteriaCount += 1;
    const numericScore = _num(row.numeric_score);
    const normalized = numericScore !== null
      ? normalizeScore(row.numeric_score, row.min_score, row.max_score)
      : null;
    if (numericScore !== null && normalized !== null) {
      const w = _num(row.crit_weight);
      const cw = w !== null && w > 0 ? w : 0;
      dim.scoredCriteriaCount += 1;
      dim._weightedSum += normalized * cw;
      dim._weightTotal += cw;
    }

    dim.criteria.push({
      id: row.crit_id,
      code: row.crit_code,
      name: row.crit_name,
      description: row.crit_desc === undefined ? null : row.crit_desc,
      weight: _num(row.crit_weight) ?? 0,
      minScore: _num(row.min_score),
      maxScore: _num(row.max_score),
      numericScore,
      normalizedScore: normalized !== null ? _round(normalized, 2) : null,
      notes: row.score_comment === undefined ? null : row.score_comment,
    });

    if (numericScore !== null) {
      scores.push({
        dimensionId: row.dim_id,
        dimensionCode: row.dim_code,
        criterionId: row.crit_id,
        criterionCode: row.crit_code,
        numericScore,
        normalizedScore: normalized !== null ? _round(normalized, 2) : null,
      });
    }
  }

  return { dims: order, scores };
}

function _computeCoverage(dims) {
  let scoredCriteriaCount = 0;
  let totalCriteriaCount = 0;
  let scoredDimensionsCount = 0;
  let overallWeightedSum = 0;
  let overallWeightTotal = 0;

  for (const d of dims) {
    scoredCriteriaCount += d.scoredCriteriaCount;
    totalCriteriaCount += d.totalCriteriaCount;
    d._scoreRaw = (d.scoredCriteriaCount > 0 && d._weightTotal > 0)
      ? d._weightedSum / d._weightTotal
      : null;
    if (d._scoreRaw !== null) {
      scoredDimensionsCount += 1;
      const w = d.weight > 0 ? d.weight : 0;
      overallWeightedSum += d._scoreRaw * w;
      overallWeightTotal += w;
    }
  }

  const totalDimensionsCount = dims.length;
  const overallLive = (scoredDimensionsCount > 0 && overallWeightTotal > 0)
    ? overallWeightedSum / overallWeightTotal
    : null;

  const coverage = {
    scoredCriteriaCount,
    totalCriteriaCount,
    scoredDimensionsCount,
    totalDimensionsCount,
    criteriaCompletionRatio: totalCriteriaCount > 0
      ? _round(scoredCriteriaCount / totalCriteriaCount, 4) : 0,
    dimensionCompletionRatio: totalDimensionsCount > 0
      ? _round(scoredDimensionsCount / totalDimensionsCount, 4) : 0,
    isComplete: totalCriteriaCount > 0
      && scoredCriteriaCount === totalCriteriaCount
      && scoredDimensionsCount === totalDimensionsCount,
  };

  return { coverage, overallLive };
}

/**
 * buildReportInput(assessmentId, options)
 *   options.pool             — pg-uyumlu pool (zorunlu, DI).
 *   options.includeComparison — varsayılan true; false ise comparison boş {} olur.
 *
 * Başarılıysa sade snapshot nesnesi döner; önkoşul yoksa domain error fırlatır.
 */
async function buildReportInput(assessmentId, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('buildReportInput: pool gereklidir (options.pool).');
  const includeComparison = options.includeComparison !== false;

  if (typeof assessmentId !== 'string' || !UUID_RE.test(assessmentId)) {
    throw _domainError('INVALID_ASSESSMENT_ID', 'Geçersiz değerlendirme kimliği formatı.');
  }

  // 1) Assessment.
  const aRes = await pool.query(
    `SELECT id, company_id, visit_id, template_id, assessment_status, notes,
            started_at, completed_at, created_at, updated_at
       FROM assessments WHERE id = $1`,
    [assessmentId]
  );
  if (aRes.rows.length === 0) {
    throw _domainError('ASSESSMENT_NOT_FOUND', 'Değerlendirme bulunamadı.');
  }
  const a = aRes.rows[0];

  // 2) Skor önkoşulu (hiç skor yoksa rapor input'u üretilmez).
  const scoreCountRes = await pool.query(
    'SELECT COUNT(*)::int AS c FROM assessment_scores WHERE assessment_id = $1',
    [assessmentId]
  );
  if (scoreCountRes.rows[0].c === 0) {
    throw _domainError('ASSESSMENT_SCORES_REQUIRED',
      'Bu değerlendirme için hiç skor girilmemiş; AI raporu üretimine uygun değil.');
  }

  // 3) Summary önkoşulu (overall satırı = hesaplanmış özet).
  const sumRes = await pool.query(
    `SELECT overall_score, maturity_level, calculated_at
       FROM assessment_summary WHERE assessment_id = $1 AND dimension_id IS NULL`,
    [assessmentId]
  );
  if (sumRes.rows.length === 0) {
    throw _domainError('ASSESSMENT_SUMMARY_REQUIRED',
      'Bu değerlendirmenin özeti hesaplanmamış; AI raporu üretimine uygun değil.');
  }
  const storedSummary = sumRes.rows[0];

  // 4) Firma (yalnız güvenli profil alanları).
  const cRes = await pool.query(
    `SELECT id, company_code, company_name, sector, sub_sector, employee_count,
            ownership_type, country, city, website
       FROM companies WHERE id = $1`,
    [a.company_id]
  );
  if (cRes.rows.length === 0) {
    throw _domainError('COMPANY_NOT_FOUND', 'Değerlendirmeye bağlı firma bulunamadı.');
  }
  const cr = cRes.rows[0];
  const company = {
    id: cr.id,
    companyCode: cr.company_code,
    name: cr.company_name,
    sector: cr.sector,
    subSector: cr.sub_sector === undefined ? null : cr.sub_sector,
    employeeCount: _num(cr.employee_count),
    ownershipType: cr.ownership_type,
    country: cr.country,
    city: cr.city === undefined ? null : cr.city,
    website: cr.website === undefined ? null : cr.website,
  };

  // 5) Visit (opsiyonel; farklı firmaya aitse veri bütünlüğü hatası).
  let visit = null;
  if (a.visit_id) {
    const vRes = await pool.query(
      `SELECT id, company_id, visit_date, visit_type, visit_status, notes
         FROM visits WHERE id = $1`,
      [a.visit_id]
    );
    if (vRes.rows.length > 0) {
      const vr = vRes.rows[0];
      if (vr.company_id !== a.company_id) {
        throw _domainError('VISIT_COMPANY_MISMATCH',
          'Değerlendirmeye bağlı ziyaret başka bir firmaya ait (veri bütünlüğü hatası).');
      }
      visit = {
        id: vr.id,
        visitDate: _dateOnly(vr.visit_date),
        visitType: vr.visit_type,
        status: vr.visit_status,
        notes: vr.notes === undefined ? null : vr.notes,
      };
    }
  }

  // 6) Template.
  const tRes = await pool.query(
    `SELECT id, template_code, template_name, version, description
       FROM assessment_templates WHERE id = $1`,
    [a.template_id]
  );
  if (tRes.rows.length === 0) {
    throw _domainError('TEMPLATE_NOT_FOUND', 'Değerlendirmeye bağlı şablon bulunamadı.');
  }
  const tr = tRes.rows[0];
  const template = {
    id: tr.id,
    code: tr.template_code,
    name: tr.template_name,
    version: _num(tr.version),
    description: tr.description === undefined ? null : tr.description,
  };

  // 7) Boyut/kriter/skor + coverage.
  const { dims, scores } = await _gatherDimensions(pool, assessmentId, a.template_id);
  const { coverage, overallLive } = _computeCoverage(dims);

  const dimensions = dims.map((d) => ({
    id: d.id,
    code: d.code,
    name: d.name,
    description: d.description,
    weight: d.weight,
    score: d._scoreRaw !== null ? _round(d._scoreRaw, 2) : null,
    scoredCriteriaCount: d.scoredCriteriaCount,
    totalCriteriaCount: d.totalCriteriaCount,
    completionRatio: d.totalCriteriaCount > 0
      ? _round(d.scoredCriteriaCount / d.totalCriteriaCount, 4) : 0,
    criteria: d.criteria,
  }));

  // 8) Summary snapshot (skor/olgunluk KAYITLI özetten; coverage canlı).
  const storedOverall = _num(storedSummary.overall_score);
  const summary = {
    overallScore: storedOverall !== null ? _round(storedOverall, 2) : null,
    maturityLevel: storedSummary.maturity_level,
    calculatedAt: _iso(storedSummary.calculated_at),
    scoredDimensionsCount: coverage.scoredDimensionsCount,
    totalDimensionsCount: coverage.totalDimensionsCount,
    completionRatio: coverage.dimensionCompletionRatio,
  };

  // 9) Assessment snapshot.
  const assessment = {
    id: a.id,
    companyId: a.company_id,
    visitId: a.visit_id === undefined ? null : a.visit_id,
    templateId: a.template_id,
    status: a.assessment_status,
    notes: a.notes === undefined ? null : a.notes,
    startedAt: _iso(a.started_at),
    completedAt: _iso(a.completed_at),
    createdAt: _iso(a.created_at),
    updatedAt: _iso(a.updated_at),
  };

  // 10) Kıyaslama (opsiyonel gömme).
  let comparison = {};
  if (includeComparison) {
    comparison = await buildComparison(assessmentId, { pool });
  }

  // 11) Veri kalitesi uyarıları (yapılandırılmış, dedup).
  const dataQualityWarnings = [];
  if (coverage.totalCriteriaCount > 0 && coverage.scoredCriteriaCount < coverage.totalCriteriaCount) {
    _pushWarning(dataQualityWarnings, 'PARTIAL_CRITERIA_COVERAGE', 'warning',
      `Kriterlerin bir kısmı puanlanmamış (${coverage.scoredCriteriaCount}/${coverage.totalCriteriaCount}).`);
  }
  if (coverage.totalDimensionsCount > 0 && coverage.scoredDimensionsCount < coverage.totalDimensionsCount) {
    _pushWarning(dataQualityWarnings, 'PARTIAL_DIMENSION_COVERAGE', 'warning',
      `Boyutların bir kısmı puanlanmamış (${coverage.scoredDimensionsCount}/${coverage.totalDimensionsCount}).`);
  }
  if (visit === null) {
    _pushWarning(dataQualityWarnings, 'NO_VISIT_LINKED', 'info',
      'Değerlendirmeye bağlı bir ziyaret yok.');
  }
  if (COMPANY_PROFILE_FIELDS.some((f) => company[f] === null || company[f] === '')) {
    _pushWarning(dataQualityWarnings, 'MISSING_COMPANY_PROFILE_FIELD', 'info',
      'Firma profilinde eksik alan(lar) var; rapor bağlamı sınırlı olabilir.');
  }
  // Kayıtlı özet ile canlı hesap farklıysa (skorlar özet sonrası değişmiş).
  const liveOverallRounded = overallLive !== null ? _round(overallLive, 2) : null;
  const mismatch = (storedOverall === null) !== (liveOverallRounded === null)
    || (storedOverall !== null && liveOverallRounded !== null
        && Math.abs(storedOverall - liveOverallRounded) > 0.01);
  if (mismatch) {
    _pushWarning(dataQualityWarnings, 'SUMMARY_SCORE_MISMATCH', 'warning',
      'Kayıtlı özet skoru güncel skorlarla uyuşmuyor; özet yeniden hesaplanmalı.');
  }
  // Kıyaslama uyarılarını (LIMITED_COMPARISON_DATA / NO_PREVIOUS_ASSESSMENT) yansıt.
  if (includeComparison && Array.isArray(comparison.warnings)) {
    for (const w of comparison.warnings) {
      _pushWarning(dataQualityWarnings, w.code, w.severity, w.message);
    }
  }

  const snapshot = {
    company,
    visit,
    assessment,
    template,
    summary,
    dimensions,
    scores,
    coverage,
    comparison,
    dataQualityWarnings,
  };

  const safe = _plain(snapshot);
  _assertNoSensitiveKeys(safe);
  return safe;
}

module.exports = {
  buildReportInput,
  COMPANY_PROFILE_FIELDS,
};
