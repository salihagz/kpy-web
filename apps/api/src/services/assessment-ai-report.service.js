'use strict';

/**
 * assessment-ai-report.service.js — AI değerlendirme raporu yaşam döngüsü servisi (WEB-10A4).
 *
 * Uçtan uca backend akışı:
 *   1) input snapshot + kıyaslama hazırla (assessment-report-input.service)
 *   2) versiyonu GÜVENLİ ayır ve status=generating kaydı oluştur (kısa transaction)
 *   3) provider ile yapılandırılmış rapor üret (UZUN DB transaction DIŞINDA)
 *   4) çıktıyı sanitize + validate et (ai-report-validation.service)
 *   5) başarılıysa status=review, başarısızsa status=failed olarak GÜVENLİ kaydet
 *   6) listeleme / detay / latest / düzenleme / onaylama
 *
 * Bu servis mevcut proje desenine uyar:
 *   * İmza: (args..., actor, pool/options). Hata sonucu { ok:false, status, error, code }.
 *   * Transaction: pool.connect() + BEGIN/COMMIT/ROLLBACK; audit transaction içinde yazılır.
 *   * İzin: hasPermission(actor.role, ...) ile SERVİS katmanında da ikinci savunma.
 *
 * Güvenlik ilkeleri:
 *   * Provider'a giden input snapshot GÜVENLİ (input servisi zaten temizler).
 *   * Ham provider cevabı / stack trace / API key / secret DB'ye YAZILMAZ.
 *   * input_snapshot ve comparison_snapshot API cevabına DÖNMEZ (yalnız output döner).
 *   * error_message ≤ 8000 karakter, yalnız güvenli domain kodu taşır.
 */

const crypto = require('node:crypto');

const { buildReportInput } = require('./assessment-report-input.service');
const { createAiProvider } = require('./ai-provider.service');
const { researchSector } = require('./sector-research.service');
const { sanitizeReportOutput } = require('./ai-report-validation.service');
const {
  validateExpertReportOutput,
  buildEditedExpertReport,
  EXPERT_REPORT_SCHEMA_VERSION,
} = require('./ai-expert-report-validation.service');

// Kayıtlı çıktının uzman raporu ('2.0') olup olmadığını güvenle belirler.
function _isExpertReport(outputJson) {
  return isPlainObjectLike(outputJson) && outputJson.schemaVersion === EXPERT_REPORT_SCHEMA_VERSION;
}
function isPlainObjectLike(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');
const {
  AI_REPORT_DEFAULT_PROVIDER,
  AI_REPORT_PROMPT_VERSION,
  AI_REPORT_AUDIT_ACTIONS,
} = require('../models/ai-report.constants');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTITY_TYPE = 'ai_assessment_report';
const ERROR_MESSAGE_MAX = 8000;
const LIST_DEFAULT_LIMIT = 20;
const LIST_MAX_LIMIT = 100;
const VERSION_RESERVE_MAX_RETRY = 3;

// Domain hata kodları (WEB-10A4 §5). Servis tüketicileri/testler için dışa açılır.
const ERROR_CODES = Object.freeze({
  ASSESSMENT_ARCHIVED: 'AI_REPORT_ASSESSMENT_ARCHIVED',
  GENERATION_FAILED: 'AI_REPORT_GENERATION_FAILED',
  NOT_FOUND: 'AI_REPORT_NOT_FOUND',
  EDIT_NOT_ALLOWED: 'AI_REPORT_EDIT_NOT_ALLOWED',
  APPROVAL_NOT_ALLOWED: 'AI_REPORT_APPROVAL_NOT_ALLOWED',
  ALREADY_APPROVED: 'AI_REPORT_ALREADY_APPROVED',
  VERSION_CONFLICT: 'AI_REPORT_VERSION_CONFLICT',
  INVALID_ID: 'INVALID_ASSESSMENT_ID',
  PROVIDER_UNAVAILABLE: 'AI_REPORT_PROVIDER_UNAVAILABLE',
});

// ── küçük yardımcılar ───────────────────────────────────────────────────────────

function _iso(d) {
  if (d === null || d === undefined) return null;
  if (d instanceof Date) return d.toISOString();
  const p = new Date(d);
  return Number.isNaN(p.getTime()) ? null : p.toISOString();
}

function _fail(status, code, error) {
  return { ok: false, status, code, error };
}

function _isUuid(v) {
  return typeof v === 'string' && UUID_RE.test(v);
}

function _idErr(assessmentId) {
  if (!_isUuid(assessmentId)) {
    return _fail(400, ERROR_CODES.INVALID_ID, 'Geçersiz değerlendirme kimliği formatı.');
  }
  return null;
}

function _forbidden() {
  return _fail(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok.');
}

// Provider/validation başarısızlığında DB'ye ve kullanıcıya dönecek GÜVENLİ mesaj.
// Ham provider cevabı, stack trace veya secret ASLA kullanılmaz; yalnız kendi
// domain kodumuz taşınır.
function _safeGenerationError(err) {
  const code = err && typeof err.code === 'string' ? err.code : null;
  let message;
  if (code && code.startsWith('AI_REPORT_OUTPUT_')) {
    message = `Üretilen rapor doğrulama/temizleme aşamasını geçemedi (${code}).`;
  } else if (code) {
    message = `AI rapor üretimi başarısız (${code}).`;
  } else {
    message = 'AI rapor üretimi sırasında beklenmeyen bir hata oluştu.';
  }
  return message.slice(0, ERROR_MESSAGE_MAX);
}

// ── satır → response eşlemeleri ─────────────────────────────────────────────────

// Detay/latest/generate response sözleşmesi. input_snapshot ve comparison_snapshot
// KESİNLİKLE dönmez.
function mapDetail(row) {
  const edited = row.edited_output_json || null;
  const original = row.output_json || null;
  return {
    id: row.id,
    assessmentId: row.assessment_id,
    version: row.version,
    status: row.status,
    provider: row.provider,
    modelName: row.model_name,
    promptVersion: row.prompt_version,
    confidenceLevel: row.confidence_level,
    output: edited !== null ? edited : original,
    originalOutput: original,
    hasEditedOutput: edited !== null,
    errorMessage: row.error_message || null,
    generatedAt: _iso(row.generated_at),
    approvedAt: _iso(row.approved_at),
    generatedBy: row.generated_by,
    approvedBy: row.approved_by,
    createdAt: _iso(row.created_at),
    updatedAt: _iso(row.updated_at),
  };
}

// Liste response sözleşmesi. output/originalOutput/snapshot ASLA yer almaz.
function mapListItem(row) {
  return {
    id: row.id,
    assessmentId: row.assessment_id,
    version: row.version,
    status: row.status,
    provider: row.provider,
    modelName: row.model_name,
    promptVersion: row.prompt_version,
    confidenceLevel: row.confidence_level,
    generatedAt: _iso(row.generated_at),
    approvedAt: _iso(row.approved_at),
    generatedBy: row.generated_by,
    approvedBy: row.approved_by,
    createdAt: _iso(row.created_at),
    updatedAt: _iso(row.updated_at),
    hasEditedOutput: row.has_edited === true,
  };
}

/**
 * Doğrulama context'i: hem generate'te (taze snapshot) hem edit/approve'da (kayıtlı
 * snapshot) AYNI şekilde kurulur; böylece grounding stabildir.
 *   dimensionCodes  — snapshot.dimensions[].code (aktif boyut kodları)
 *   dimensionScores — comparison.dimensions[].currentScore (provider'ın kullandığı
 *                     KAYNAK skorla birebir; grounding epsilon'una takılmaz)
 */
function buildValidationContext(inputSnapshot) {
  const snap = inputSnapshot && typeof inputSnapshot === 'object' ? inputSnapshot : {};
  const dims = Array.isArray(snap.dimensions) ? snap.dimensions : [];
  const dimensionCodes = dims
    .map((d) => (d && typeof d.code === 'string' ? d.code : null))
    .filter((c) => c !== null);

  const comp = snap.comparison && typeof snap.comparison === 'object' ? snap.comparison : {};
  const compDims = Array.isArray(comp.dimensions) ? comp.dimensions : [];
  const dimensionScores = {};
  for (const d of compDims) {
    if (d && typeof d.code === 'string' && typeof d.currentScore === 'number' && Number.isFinite(d.currentScore)) {
      dimensionScores[d.code] = d.currentScore;
    }
  }
  return { dimensionCodes, dimensionScores, inputSnapshot: snap };
}

// Canlı sağlayıcı çıktısındaki grounding'e tabi sayısal alanları KAYNAK veriden enforce eder:
// strengths/developmentAreas skorları context'ten enjekte edilir, kaynak skoru olmayan/uygun
// olmayan (güçlü<40, gelişim≥80) veya bilinmeyen kod içeren öğeler elenir; bir boyut hem güçlü
// hem gelişim olamaz; priorityActions ilişkili kodları bilinenlere filtrelenir. Böylece LLM
// skoru birebir üretemese bile downstream grounding daima geçer (rakamlar gerçek veriden gelir).
const REPORT_STRENGTH_MIN = 40;   // ai-report-validation ile senkron
const REPORT_DEVELOPMENT_MAX = 80;
function _enforceReportGrounding(raw, context) {
  if (!raw || typeof raw !== 'object') return raw;
  const scores = (context && context.dimensionScores) || {};
  const codes = new Set(Array.isArray(context && context.dimensionCodes) ? context.dimensionCodes : []);
  const has = (c) => Object.prototype.hasOwnProperty.call(scores, c) && Number.isFinite(scores[c]);
  const strengthCodes = new Set();
  const strengths = (Array.isArray(raw.strengths) ? raw.strengths : [])
    .filter((it) => it && has(it.dimensionCode) && scores[it.dimensionCode] >= REPORT_STRENGTH_MIN)
    .map((it) => { strengthCodes.add(it.dimensionCode); return Object.assign({}, it, { score: scores[it.dimensionCode] }); });
  const developmentAreas = (Array.isArray(raw.developmentAreas) ? raw.developmentAreas : [])
    .filter((it) => it && has(it.dimensionCode) && scores[it.dimensionCode] < REPORT_DEVELOPMENT_MAX && !strengthCodes.has(it.dimensionCode))
    .map((it) => Object.assign({}, it, { score: scores[it.dimensionCode] }));
  const priorityActions = (Array.isArray(raw.priorityActions) ? raw.priorityActions : [])
    .map((a) => (a && Array.isArray(a.relatedDimensionCodes)
      ? Object.assign({}, a, { relatedDimensionCodes: a.relatedDimensionCodes.filter((c) => codes.has(c)) })
      : a));
  return Object.assign({}, raw, { strengths, developmentAreas, priorityActions });
}

// buildReportInput domain hatalarını HTTP sonucuna çevirir (üretim ÖNKOŞULU aşaması;
// henüz kayıt oluşturulmadığı için 'failed' rapor YAZILMAZ).
function _mapSnapshotError(e) {
  const code = e && e.code;
  if (code === 'ASSESSMENT_NOT_FOUND') return _fail(404, ERROR_CODES.NOT_FOUND, 'Değerlendirme bulunamadı.');
  if (code === 'INVALID_ASSESSMENT_ID') return _fail(400, ERROR_CODES.INVALID_ID, e.message);
  if (code === 'ASSESSMENT_SCORES_REQUIRED' || code === 'ASSESSMENT_SUMMARY_REQUIRED') {
    return _fail(409, code, e.message);
  }
  // Diğer veri bütünlüğü kodları (VISIT_COMPANY_MISMATCH / COMPANY_NOT_FOUND /
  // TEMPLATE_NOT_FOUND / SNAPSHOT_SECURITY_VIOLATION) — mesajlar güvenlidir.
  if (code) return _fail(409, code, e.message);
  throw e; // beklenmeyen → merkezi error handler'a bırak
}

// Assessment görünürlüğü (okuma). Arşivli assessment'ı yalnız edit yetkisi olan görür.
async function _assertAssessmentVisible(pool, assessmentId, actor) {
  const r = await pool.query('SELECT id, archived_at FROM assessments WHERE id = $1', [assessmentId]);
  if (r.rows.length === 0) {
    return _fail(404, ERROR_CODES.NOT_FOUND, 'Değerlendirme bulunamadı.');
  }
  if (r.rows[0].archived_at && !hasPermission(actor.role, 'assessments.edit')) {
    return _fail(404, ERROR_CODES.NOT_FOUND, 'Değerlendirme bulunamadı.');
  }
  return { ok: true };
}

// ── generate: versiyon ayırma + generating kaydı (kısa transaction) ──────────────

async function _reserveVersionAndInsert(pool, args) {
  const { assessmentId, actor, provider, modelName, promptVersion, inputSnapshot, comparisonSnapshot } = args;
  let lastErr = null;

  for (let attempt = 0; attempt < VERSION_RESERVE_MAX_RETRY; attempt++) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Assessment satırını KİLİTLE — eş zamanlı generate isteklerini serileştirir,
      // aynı version'ın iki kez ayrılmasını önler.
      const aRes = await client.query(
        'SELECT id, archived_at FROM assessments WHERE id = $1 FOR UPDATE',
        [assessmentId]
      );
      if (aRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return _fail(404, ERROR_CODES.NOT_FOUND, 'Değerlendirme bulunamadı.');
      }
      if (aRes.rows[0].archived_at) {
        await client.query('ROLLBACK');
        return _fail(409, ERROR_CODES.ASSESSMENT_ARCHIVED, 'Arşivlenmiş değerlendirme için AI raporu üretilemez.');
      }

      const vRes = await client.query(
        'SELECT COALESCE(MAX(version), 0) + 1 AS next FROM ai_assessment_reports WHERE assessment_id = $1',
        [assessmentId]
      );
      const version = vRes.rows[0].next;
      const id = crypto.randomUUID();

      try {
        await client.query(
          `INSERT INTO ai_assessment_reports
             (id, assessment_id, version, status, provider, model_name, prompt_version,
              input_snapshot, comparison_snapshot, generated_by, generated_at)
           VALUES ($1, $2, $3, 'generating', $4, $5, $6, $7::jsonb, $8::jsonb, $9, CURRENT_TIMESTAMP)`,
          [
            id, assessmentId, version, provider, modelName, promptVersion,
            JSON.stringify(inputSnapshot),
            comparisonSnapshot ? JSON.stringify(comparisonSnapshot) : null,
            actor.id,
          ]
        );
      } catch (err) {
        await client.query('ROLLBACK');
        // uq_ai_reports_assessment_version son savunma: yarış varsa yeniden dene.
        if (err.code === '23505') { lastErr = err; continue; }
        throw err;
      }

      await client.query('COMMIT');
      return { ok: true, id, version };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const conflict = _fail(409, ERROR_CODES.VERSION_CONFLICT, 'Rapor sürümü ayrılamadı; lütfen tekrar deneyin.');
  conflict._cause = lastErr;
  return conflict;
}

// Başarılı üretim: generating → review + eski review'ları supersede + audit.
async function _markReview(pool, args) {
  const { reportId, assessmentId, actor, provider, version, output } = args;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const upd = await client.query(
      `UPDATE ai_assessment_reports
          SET status = 'review',
              output_json = $1::jsonb,
              edited_output_json = NULL,
              confidence_level = $2,
              error_message = NULL,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $3 AND status = 'generating'
        RETURNING *`,
      [JSON.stringify(output), output.confidenceLevel, reportId]
    );

    // §12: yeni rapor review'a geçince aynı assessment'ın eski review raporları
    // supersede olur (approved raporlara DOKUNULMAZ; failed geçmişte kalır).
    await client.query(
      `UPDATE ai_assessment_reports
          SET status = 'superseded', updated_at = CURRENT_TIMESTAMP
        WHERE assessment_id = $1 AND status = 'review' AND id <> $2`,
      [assessmentId, reportId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action: AI_REPORT_AUDIT_ACTIONS.GENERATED,
      entityType: ENTITY_TYPE,
      entityId: reportId,
      details: { assessmentId, reportId, version, provider, status: 'review' },
    });

    await client.query('COMMIT');
    return mapDetail(upd.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Başarısız üretim: generating → failed + GÜVENLİ error_message + audit.
// Yalnız bu satıra dokunur → önceki review/approved rapor BOZULMAZ.
async function _markFailed(pool, args) {
  const { reportId, assessmentId, actor, provider, version, err } = args;
  const message = _safeGenerationError(err);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE ai_assessment_reports
          SET status = 'failed', error_message = $1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $2 AND status = 'generating'`,
      [message, reportId]
    );
    await writeAuditLog(client, {
      actorUserId: actor.id,
      action: AI_REPORT_AUDIT_ACTIONS.FAILED,
      entityType: ENTITY_TYPE,
      entityId: reportId,
      details: { assessmentId, reportId, version, provider, status: 'failed' },
    });
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Opsiyonel sektör araştırması (web_search) — inputSnapshot'ı grounded dış veriyle
// zenginleştirir. YALNIZ yapılandırılmışsa (AI_SECTOR_RESEARCH=true veya options) ve sektör
// biliniyorsa çalışır. Ağ/hata durumu raporu ENGELLEMEZ (zenginleştirmedir); log-güvenli.
// Kaynak (grounded) yoksa summary "yetkili değil" kabul edilmelidir → prompt uydurma üretmez.
async function _maybeAttachSectorResearch(inputSnapshot, providerName, options) {
  const enabled = options.sectorResearch === true
    || (options.sectorResearch !== false
        && String(process.env.AI_SECTOR_RESEARCH || '').toLowerCase() === 'true');
  if (!enabled) return;
  const sector = inputSnapshot && inputSnapshot.company && inputSnapshot.company.sector;
  if (typeof sector !== 'string' || sector.trim().length < 2) return;

  const research = options.researchSector || researchSector;
  const sectorProvider = options.sectorResearchProvider
    || (providerName === 'anthropic' ? 'anthropic' : 'mock');
  try {
    const res = await research(sector, {
      provider: sectorProvider,
      apiKey: process.env.AI_API_KEY,
      modelName: process.env.AI_MODEL,
    });
    if (res && res.ok) {
      inputSnapshot.sectorResearch = {
        sector: res.sector,
        summary: typeof res.summary === 'string' ? res.summary : '',
        sources: Array.isArray(res.sources) ? res.sources.slice(0, 12) : [],
        grounded: res.grounded === true,
        provider: res.provider,
      };
    }
  } catch (_e) {
    // Sektör araştırması opsiyoneldir: hata raporu engellemez ve loglanmaz (secret sızmasın).
  }
}

// ── public: generateReport ───────────────────────────────────────────────────────

/**
 * generateReport(assessmentId, actor, options)
 *   options.pool           — pg-uyumlu pool (zorunlu, DI).
 *   options.provider       — üretici adı (varsayılan AI_REPORT_DEFAULT_PROVIDER).
 *   options.promptVersion  — prompt sürümü (varsayılan AI_REPORT_PROMPT_VERSION).
 *   options.createProvider — provider factory (DI/test; varsayılan createAiProvider).
 */
async function generateReport(assessmentId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('generateReport: pool gereklidir (options.pool).');
  if (!actor || !hasPermission(actor.role, 'assessments.edit')) return _forbidden();

  const idErr = _idErr(assessmentId);
  if (idErr) return idErr;

  const providerName = (options.provider && String(options.provider)) || AI_REPORT_DEFAULT_PROVIDER;
  const promptVersion = (options.promptVersion && String(options.promptVersion)) || AI_REPORT_PROMPT_VERSION;

  // Provider'ı ÖNCE oluştur: desteklenmeyen/yapılandırılmamış sağlayıcı, hiç kayıt
  // oluşturmadan reddedilir (failed rapor kirliliği olmaz).
  const factory = options.createProvider || createAiProvider;
  let providerObj;
  try {
    providerObj = factory({ provider: providerName, promptVersion });
  } catch (e) {
    return _fail(400, e.code || ERROR_CODES.PROVIDER_UNAVAILABLE, 'Seçilen AI sağlayıcısı kullanılamıyor.');
  }

  // Önkoşul kontrolleri (kilitsiz, hızlı): assessment var mı / arşivli mi.
  const aChk = await pool.query('SELECT id, archived_at FROM assessments WHERE id = $1', [assessmentId]);
  if (aChk.rows.length === 0) return _fail(404, ERROR_CODES.NOT_FOUND, 'Değerlendirme bulunamadı.');
  if (aChk.rows[0].archived_at) {
    return _fail(409, ERROR_CODES.ASSESSMENT_ARCHIVED, 'Arşivlenmiş değerlendirme için AI raporu üretilemez.');
  }

  // Input snapshot (skor/summary önkoşullarını da zorlar).
  let inputSnapshot;
  try {
    inputSnapshot = await buildReportInput(assessmentId, { pool });
  } catch (e) {
    return _mapSnapshotError(e);
  }
  const comparisonSnapshot = (inputSnapshot.comparison && typeof inputSnapshot.comparison === 'object')
    ? inputSnapshot.comparison
    : null;

  // Opsiyonel: web arama ile sektör kıyaslaması (grounded). Ağ hatası raporu engellemez.
  await _maybeAttachSectorResearch(inputSnapshot, providerObj.name, options);

  // Versiyonu ayır + generating kaydı oluştur (kilitli kısa transaction).
  const reserved = await _reserveVersionAndInsert(pool, {
    assessmentId, actor,
    provider: providerObj.name,
    modelName: providerObj.modelName,
    promptVersion, inputSnapshot, comparisonSnapshot,
  });
  if (!reserved.ok) return reserved;
  const { id: reportId, version } = reserved;

  // Provider çağrısı + sanitize/validate — UZUN DB TRANSACTION DIŞINDA.
  const context = buildValidationContext(inputSnapshot);
  let cleanOutput;
  try {
    const raw = await providerObj.generateStructuredReport(inputSnapshot, { promptVersion });
    const grounded = _enforceReportGrounding(raw, context); // sayısal alanları kaynaktan enforce et
    // Grounded sektör araştırması (web_search) çıktıya SİSTEMCE enjekte edilir → tıklanabilir
    // kaynaklar Claude'un metnine bırakılmadan güvenilir biçimde saklanır/gösterilir.
    if (inputSnapshot && inputSnapshot.sectorResearch && inputSnapshot.sectorResearch.grounded) {
      grounded.sectorResearch = inputSnapshot.sectorResearch;
    }
    cleanOutput = sanitizeReportOutput(grounded, context); // sanitize + validate (+ grounding)
  } catch (err) {
    await _markFailed(pool, { reportId, assessmentId, actor, provider: providerObj.name, version, err });
    return {
      ...(_fail(502, ERROR_CODES.GENERATION_FAILED, 'AI raporu üretilemedi. Lütfen daha sonra tekrar deneyin.')),
      reportId, version,
    };
  }

  const report = await _markReview(pool, {
    reportId, assessmentId, actor, provider: providerObj.name, version, output: cleanOutput,
  });
  return { ok: true, status: 201, report };
}

// ── public: listReports ──────────────────────────────────────────────────────────

async function listReports(assessmentId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('listReports: pool gereklidir (options.pool).');
  if (!actor || !hasPermission(actor.role, 'assessments.view')) return _forbidden();

  const idErr = _idErr(assessmentId);
  if (idErr) return idErr;

  const visible = await _assertAssessmentVisible(pool, assessmentId, actor);
  if (!visible.ok) return visible;

  let limit = Number.isInteger(options.limit) ? options.limit : LIST_DEFAULT_LIMIT;
  if (limit < 1) limit = 1;
  if (limit > LIST_MAX_LIMIT) limit = LIST_MAX_LIMIT;
  let offset = Number.isInteger(options.offset) && options.offset > 0 ? options.offset : 0;

  const totalRes = await pool.query(
    'SELECT COUNT(*)::int AS c FROM ai_assessment_reports WHERE assessment_id = $1',
    [assessmentId]
  );
  const total = totalRes.rows[0].c;

  const rows = await pool.query(
    `SELECT id, assessment_id, version, status, provider, model_name, prompt_version,
            confidence_level, generated_at, approved_at, generated_by, approved_by,
            created_at, updated_at, (edited_output_json IS NOT NULL) AS has_edited
       FROM ai_assessment_reports
      WHERE assessment_id = $1
      ORDER BY version DESC
      LIMIT $2 OFFSET $3`,
    [assessmentId, limit, offset]
  );

  return { ok: true, items: rows.rows.map(mapListItem), total, limit, offset };
}

// ── public: getLatestReport ──────────────────────────────────────────────────────

async function getLatestReport(assessmentId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('getLatestReport: pool gereklidir (options.pool).');
  if (!actor || !hasPermission(actor.role, 'assessments.view')) return _forbidden();

  const idErr = _idErr(assessmentId);
  if (idErr) return idErr;

  const visible = await _assertAssessmentVisible(pool, assessmentId, actor);
  if (!visible.ok) return visible;

  const rows = await pool.query(
    'SELECT * FROM ai_assessment_reports WHERE assessment_id = $1 ORDER BY version DESC LIMIT 1',
    [assessmentId]
  );
  if (rows.rows.length === 0) {
    return _fail(404, ERROR_CODES.NOT_FOUND, 'Bu değerlendirme için rapor bulunamadı.');
  }
  return { ok: true, report: mapDetail(rows.rows[0]) };
}

// ── public: getReportById ────────────────────────────────────────────────────────

async function getReportById(assessmentId, reportId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('getReportById: pool gereklidir (options.pool).');
  if (!actor || !hasPermission(actor.role, 'assessments.view')) return _forbidden();

  const idErr = _idErr(assessmentId);
  if (idErr) return idErr;
  if (!_isUuid(reportId)) return _fail(400, 'INVALID_REPORT_ID', 'Geçersiz rapor kimliği formatı.');

  const visible = await _assertAssessmentVisible(pool, assessmentId, actor);
  if (!visible.ok) return visible;

  const rows = await pool.query('SELECT * FROM ai_assessment_reports WHERE id = $1', [reportId]);
  if (rows.rows.length === 0 || rows.rows[0].assessment_id !== assessmentId) {
    // Başka assessment'a ait rapor erişilemez → 404 (varlık sızdırılmaz).
    return _fail(404, ERROR_CODES.NOT_FOUND, 'Rapor bulunamadı.');
  }
  return { ok: true, report: mapDetail(rows.rows[0]) };
}

// ── public: updateReportContent ──────────────────────────────────────────────────

/**
 * Yalnız status=review düzenlenebilir. output_json korunur; düzenleme
 * edited_output_json'a yazılır. sanitize + validate + grounding yeniden çalışır.
 */
async function updateReportContent(assessmentId, reportId, output, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('updateReportContent: pool gereklidir (options.pool).');
  if (!actor || !hasPermission(actor.role, 'assessments.edit')) return _forbidden();

  const idErr = _idErr(assessmentId);
  if (idErr) return idErr;
  if (!_isUuid(reportId)) return _fail(400, 'INVALID_REPORT_ID', 'Geçersiz rapor kimliği formatı.');
  if (output === null || typeof output !== 'object' || Array.isArray(output)) {
    return _fail(422, 'AI_REPORT_OUTPUT_INVALID', 'Düzenleme gövdesi output nesnesi içermelidir.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const rowRes = await client.query('SELECT * FROM ai_assessment_reports WHERE id = $1 FOR UPDATE', [reportId]);
    if (rowRes.rows.length === 0 || rowRes.rows[0].assessment_id !== assessmentId) {
      await client.query('ROLLBACK');
      return _fail(404, ERROR_CODES.NOT_FOUND, 'Rapor bulunamadı.');
    }
    const row = rowRes.rows[0];
    if (row.status !== 'review') {
      await client.query('ROLLBACK');
      return _fail(409, ERROR_CODES.EDIT_NOT_ALLOWED, 'Yalnızca inceleme (review) aşamasındaki rapor düzenlenebilir.');
    }

    let clean;
    let confidence;
    if (_isExpertReport(row.output_json)) {
      // 25 bölümlü uzman raporu ('2.0'): skor/yapı/uyarı/disclaimer korunur, metinler düzenlenir.
      try {
        clean = buildEditedExpertReport(output, row.edited_output_json || row.output_json);
      } catch (e) {
        await client.query('ROLLBACK');
        return _fail(422, e.code || 'EXPERT_REPORT_OUTPUT_INVALID', e.message);
      }
      confidence = clean.overallAssessment && clean.overallAssessment.confidenceLevel ? clean.overallAssessment.confidenceLevel : row.confidence_level;
    } else {
      const context = buildValidationContext(row.input_snapshot);
      try {
        clean = sanitizeReportOutput(output, context);
      } catch (e) {
        await client.query('ROLLBACK');
        return _fail(422, e.code || 'AI_REPORT_OUTPUT_INVALID', e.message);
      }
      confidence = clean.confidenceLevel;
    }

    const upd = await client.query(
      `UPDATE ai_assessment_reports
          SET edited_output_json = $1::jsonb,
              confidence_level = $2,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $3 AND status = 'review'
        RETURNING *`,
      [JSON.stringify(clean), confidence, reportId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action: AI_REPORT_AUDIT_ACTIONS.EDITED,
      entityType: ENTITY_TYPE,
      entityId: reportId,
      details: { assessmentId, reportId, version: row.version, status: 'review' },
    });

    await client.query('COMMIT');
    return { ok: true, report: mapDetail(upd.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ── public: approveReport ────────────────────────────────────────────────────────

/**
 * Yalnız status=review onaylanabilir. Effective output (edited varsa o) yeniden
 * validate edilir. Onay transaction içinde; önceki approved raporlar superseded olur
 * (eski onay metadata'sı KORUNUR).
 */
async function approveReport(assessmentId, reportId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('approveReport: pool gereklidir (options.pool).');
  if (!actor || !hasPermission(actor.role, 'assessments.manage')) return _forbidden();

  const idErr = _idErr(assessmentId);
  if (idErr) return idErr;
  if (!_isUuid(reportId)) return _fail(400, 'INVALID_REPORT_ID', 'Geçersiz rapor kimliği formatı.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const rowRes = await client.query('SELECT * FROM ai_assessment_reports WHERE id = $1 FOR UPDATE', [reportId]);
    if (rowRes.rows.length === 0 || rowRes.rows[0].assessment_id !== assessmentId) {
      await client.query('ROLLBACK');
      return _fail(404, ERROR_CODES.NOT_FOUND, 'Rapor bulunamadı.');
    }
    const row = rowRes.rows[0];

    if (row.status === 'approved') {
      await client.query('ROLLBACK');
      return _fail(409, ERROR_CODES.ALREADY_APPROVED, 'Rapor zaten onaylanmış.');
    }
    if (row.status !== 'review') {
      await client.query('ROLLBACK');
      return _fail(409, ERROR_CODES.APPROVAL_NOT_ALLOWED, 'Yalnızca inceleme (review) aşamasındaki rapor onaylanabilir.');
    }

    // Effective output'u yeniden doğrula (edited varsa o esas alınır).
    const effective = row.edited_output_json || row.output_json;
    try {
      if (_isExpertReport(effective)) {
        validateExpertReportOutput(effective);
      } else {
        sanitizeReportOutput(effective, buildValidationContext(row.input_snapshot));
      }
    } catch (e) {
      await client.query('ROLLBACK');
      return _fail(422, e.code || 'AI_REPORT_OUTPUT_INVALID', e.message);
    }

    // Önceki approved raporları supersede et (onay metadata'sı korunur).
    await client.query(
      `UPDATE ai_assessment_reports
          SET status = 'superseded', updated_at = CURRENT_TIMESTAMP
        WHERE assessment_id = $1 AND status = 'approved' AND id <> $2`,
      [assessmentId, reportId]
    );

    const upd = await client.query(
      `UPDATE ai_assessment_reports
          SET status = 'approved',
              approved_by = $1,
              approved_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $2 AND status = 'review'
        RETURNING *`,
      [actor.id, reportId]
    );

    await writeAuditLog(client, {
      actorUserId: actor.id,
      action: AI_REPORT_AUDIT_ACTIONS.APPROVED,
      entityType: ENTITY_TYPE,
      entityId: reportId,
      details: { assessmentId, reportId, version: row.version, provider: row.provider, status: 'approved' },
    });

    await client.query('COMMIT');
    return { ok: true, report: mapDetail(upd.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  generateReport,
  listReports,
  getLatestReport,
  getReportById,
  updateReportContent,
  approveReport,
  ERROR_CODES,
};
