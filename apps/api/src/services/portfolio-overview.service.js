'use strict';

/**
 * portfolio-overview.service.js — Yönetici (T-ERA) portföy kokpiti verisi (Faz C).
 *
 * AMAÇ: Tek çağrıda, tüm portföyü yöneticinin karar vereceği biçimde özetler:
 *   - totals: firma/değerlendirme/özet sayıları + ortalama skor + onay bekleyen rapor sayısı
 *   - maturityDistribution: firma bazında (her firmanın EN SON aktif değerlendirmesi) olgunluk dağılımı
 *   - portfolio: firma başına bir satır (en son aktif değerlendirme + özet + rapor durumu + uyarılar)
 *   - pendingApprovals: onay bekleyen (status='review') AI raporları
 *   - alerts: portföy genel uyarıları (düşük skor, hesaplanmamış özet, değerlendirme yok, onay bekliyor)
 *
 * TASARIM: Frontend'deki N×getSummary (N+1) deseninin yerini alır — tek servis, birkaç
 * toplu sorgu. Salt-okunur; audit/yan etki YOK. pool DI edilebilir (testte izole şema).
 * Yalnız aktif (archived_at IS NULL) firma/değerlendirme dikkate alınır.
 */

// Olgunluk seviyeleri (assessment_summary CHECK ile aynı) — dağılım anahtar sırası.
const MATURITY_LEVELS = ['initial', 'developing', 'managed', 'optimized', 'leading'];

// Uyarı eşiği: genel skoru bunun altında olan firma "düşük olgunluk" uyarısı üretir.
const LOW_SCORE_THRESHOLD = 40;

function _num(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function _round2(v) {
  return v === null ? null : Math.round(v * 100) / 100;
}

// Bir portföy satırı için uyarı listesi üretir (saf; test edilebilir).
function _rowAlerts(row) {
  const alerts = [];
  if (!row.assessmentId) {
    alerts.push({ type: 'no-assessment', severity: 'medium' });
    return alerts;
  }
  if (row.overallScore === null || row.overallScore === undefined) {
    alerts.push({ type: 'no-summary', severity: 'medium' });
  } else if (row.overallScore < LOW_SCORE_THRESHOLD) {
    alerts.push({ type: 'low-score', severity: 'high' });
  }
  if (row.reportStatus === 'review') {
    alerts.push({ type: 'pending-approval', severity: 'info' });
  }
  return alerts;
}

async function getPortfolioOverview(actor, deps = {}) {
  const pool = deps.pool || deps;
  if (!pool || typeof pool.query !== 'function') {
    return { ok: false, status: 500, error: 'Veritabanı bağlantısı yok.', code: 'PORTFOLIO_NO_POOL' };
  }

  // 1) Aktif firmalar (portföyün iskeleti — değerlendirmesi olmayanlar da görünür).
  const companiesRes = await pool.query(
    `SELECT id, company_code, company_name, sector
       FROM companies
      WHERE archived_at IS NULL
      ORDER BY company_name ASC`
  );
  const companies = companiesRes.rows;

  // 2) Firma başına EN SON aktif değerlendirme + genel (overall) özet.
  const latestRes = await pool.query(
    `SELECT DISTINCT ON (a.company_id)
            a.company_id,
            a.id            AS assessment_id,
            a.assessment_status,
            a.completed_at,
            a.created_at,
            s.overall_score,
            s.maturity_level,
            s.calculated_at
       FROM assessments a
       LEFT JOIN assessment_summary s
              ON s.assessment_id = a.id AND s.dimension_id IS NULL
      WHERE a.archived_at IS NULL
      ORDER BY a.company_id, a.created_at DESC, a.id DESC`
  );
  const latestByCompany = {};
  latestRes.rows.forEach((r) => { latestByCompany[r.company_id] = r; });

  // 3) İlgili değerlendirmelerin EN SON rapor sürümü (durum + versiyon).
  const assessmentIds = latestRes.rows.map((r) => r.assessment_id);
  const reportByAssessment = {};
  if (assessmentIds.length > 0) {
    const reportsRes = await pool.query(
      `SELECT DISTINCT ON (assessment_id)
              assessment_id, id AS report_id, version, status
         FROM ai_assessment_reports
        WHERE assessment_id = ANY($1::uuid[])
        ORDER BY assessment_id, version DESC`,
      [assessmentIds]
    );
    reportsRes.rows.forEach((r) => { reportByAssessment[r.assessment_id] = r; });
  }

  // 4) Portföy satırlarını birleştir + uyarı üret.
  const maturityDistribution = { unknown: 0 };
  MATURITY_LEVELS.forEach((m) => { maturityDistribution[m] = 0; });

  let scoreSum = 0;
  let scoreN = 0;
  let calculatedCount = 0;
  let pendingReports = 0;
  const alerts = [];
  const pendingApprovals = [];

  const portfolio = companies.map((c) => {
    const latest = latestByCompany[c.id] || null;
    const report = latest ? (reportByAssessment[latest.assessment_id] || null) : null;
    const overallScore = latest ? _num(latest.overall_score) : null;
    const maturityLevel = latest ? (latest.maturity_level || null) : null;

    const row = {
      companyId: c.id,
      companyCode: c.company_code,
      companyName: c.company_name,
      sector: c.sector || null,
      assessmentId: latest ? latest.assessment_id : null,
      assessmentStatus: latest ? latest.assessment_status : null,
      overallScore: overallScore === null ? null : _round2(overallScore),
      maturityLevel: maturityLevel,
      calculatedAt: latest && latest.calculated_at ? latest.calculated_at : null,
      completedAt: latest && latest.completed_at ? latest.completed_at : null,
      reportId: report ? report.report_id : null,
      reportStatus: report ? report.status : null,
      reportVersion: report ? report.version : null,
    };
    row.alerts = _rowAlerts(row);

    // Dağılım + ortalama (yalnız hesaplanmış özeti olan firmalar).
    if (overallScore !== null) {
      scoreSum += overallScore;
      scoreN += 1;
      calculatedCount += 1;
    }
    if (maturityLevel && Object.prototype.hasOwnProperty.call(maturityDistribution, maturityLevel)) {
      maturityDistribution[maturityLevel] += 1;
    } else if (latest) {
      maturityDistribution.unknown += 1;
    }

    // Onay bekleyen rapor.
    if (report && report.status === 'review') {
      pendingReports += 1;
      pendingApprovals.push({
        companyId: c.id,
        companyName: c.company_name,
        assessmentId: latest.assessment_id,
        reportId: report.report_id,
        version: report.version,
      });
    }

    // Portföy uyarılarını topla (firma bağlamıyla).
    row.alerts.forEach((a) => {
      alerts.push({
        type: a.type,
        severity: a.severity,
        companyId: c.id,
        companyName: c.company_name,
        assessmentId: row.assessmentId,
      });
    });

    return row;
  });

  // 5) Genel sayımlar (aktif değerlendirmeler).
  const aCountRes = await pool.query(
    `SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE assessment_status IN ('completed', 'approved'))::int AS completed
       FROM assessments
      WHERE archived_at IS NULL`
  );
  const aCounts = aCountRes.rows[0] || { total: 0, completed: 0 };

  const totals = {
    companies: companies.length,
    activeCompanies: companies.length,
    assessments: aCounts.total,
    completedAssessments: aCounts.completed,
    calculatedSummaries: calculatedCount,
    avgScore: scoreN > 0 ? _round2(scoreSum / scoreN) : null,
    pendingReports: pendingReports,
  };

  // Uyarıları önem sırasına göre sırala (high > medium > info).
  const sevRank = { high: 0, medium: 1, info: 2 };
  alerts.sort((x, y) => (sevRank[x.severity] ?? 9) - (sevRank[y.severity] ?? 9));

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    totals,
    maturityDistribution,
    portfolio,
    pendingApprovals,
    alerts,
  };
}

module.exports = {
  getPortfolioOverview,
  MATURITY_LEVELS,
  LOW_SCORE_THRESHOLD,
  _rowAlerts,
};
