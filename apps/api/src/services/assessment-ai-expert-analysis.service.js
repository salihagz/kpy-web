'use strict';

/**
 * assessment-ai-expert-analysis.service.js — Çok-ajanlı YZ uzman analizi yaşam döngüsü (§4,§6,§7).
 *
 * Akış:
 *   1) İzin + gövde doğrula (assessments.edit; analysisType + güvenli userInstruction).
 *   2) Assessment'ı yükle (arşivli → hata). MİNİMİZE snapshot üret (skor + boyut + açık uçlu
 *      sinyal + kıyaslama; e-posta/session/answeredBy/secret İÇERMEZ).
 *   3) run(running) + 6 ajan adımı(queued) kısa transaction'da oluştur.
 *   4) Provider'ı DB transaction DIŞINDA çalıştır (mock offline). Maliyet politikası:
 *      quick=1 çağrı, detailed≤3. Çıktı sanitize+validate+grounding.
 *   5) Başarı → run(completed)+adımlar(completed)+output; hata → run(failed)+safe_error_code.
 *   6) list / detail / createReportFromRun (rapor katmanı ayrı serviste).
 *
 * GÜVENLİK: tam prompt/apiKey/ham provider cevabı SAKLANMAZ. userInstruction tam metni audit'e
 * YAZILMAZ (yalnız uzunluk/var-yok). input_snapshot ve provider hataları güvenli koda çevrilir.
 */

const crypto = require('node:crypto');

const { hasPermission } = require('../auth/permissions');
const { writeAuditLog } = require('./audit.service');
const { getAssessmentSummary } = require('./assessment-calculation.service');
const { mapScoreToTurkishMaturity } = require('./assessment-dual-score.service');
const { createExpertProvider } = require('./ai-expert-provider.service');
const { sanitizeExpertOutput } = require('./ai-expert-analysis-validation.service');
const { parseCreateRunBody } = require('../validation/ai-expert-analysis.validation');
const {
  EXPERT_ANALYSIS_PROMPT_VERSION,
  EXPERT_ANALYSIS_DEFAULT_PROVIDER,
  ANALYSIS_TYPE_TIER,
  AGENT_CODES,
  EXPERT_ERROR_CODES,
  EXPERT_AUDIT_ACTIONS,
} = require('../models/ai-expert-analysis.constants');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTITY_TYPE = 'ai_expert_analysis_run';
const PROBLEM_SIGNAL_MIN_LEN = 40;   // açık uçlu "sorun" yanıtı sinyal eşiği (karakter)
const TIER_MAX_CALLS = Object.freeze({ quick: 1, detailed: 3 });

function _fail(status, code, error) { return { ok: false, status, code, error }; }
function _isUuid(v) { return typeof v === 'string' && UUID_RE.test(v); }
function _iso(d) { if (!d) return null; const p = new Date(d); return Number.isNaN(p.getTime()) ? null : p.toISOString(); }
function _round1(v) { return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null; }

function _safeError(err) {
  const code = err && typeof err.code === 'string' ? err.code : null;
  if (code && code.startsWith('EXPERT_ANALYSIS_OUTPUT_')) return code;
  if (code && code.startsWith('EXPERT_PROVIDER_')) return code;
  if (code) return code.slice(0, 80);
  return EXPERT_ERROR_CODES.GENERATION_FAILED;
}

// ── snapshot (MİNİMİZE, PII/secret YOK) ─────────────────────────────────────────
async function _buildSnapshot(pool, assessmentId, analysisType, userInstructionProvided, actor) {
  const summary = await getAssessmentSummary(assessmentId, actor, pool);
  if (!summary.ok) return { error: summary };
  const data = summary.data;

  // Açık uçlu sorun sinyalleri (boyut bazında) — YALNIZ boolean/sayı, metin DEĞİL.
  const oe = await _openEndedSignals(pool, assessmentId, data.assessmentId ? data : { assessmentId });
  const problemDims = oe.problemDimensionCodes;

  const dimensions = (data.dimensions || []).map((d) => ({
    code: d.dimensionCode,
    name: d.dimensionName,
    score: _round1(d.dimensionScore),
    hasProblemSignal: problemDims.has(d.dimensionCode),
  }));

  const overallScore = _round1(data.overall.overallScore);
  const scoreOutOf5 = overallScore === null ? null : Math.round((overallScore / 20) * 100) / 100;
  const criteriaPct = _criteriaPct(data.dimensions);
  const dimensionPct = data.overall.completionRatio != null ? Math.round(data.overall.completionRatio * 100) : 0;

  const previous = await _previousScore(pool, assessmentId);

  return {
    snapshot: {
      analysisType,
      overall: {
        scoreOutOf100: overallScore,
        scoreOutOf5,
        maturityLevel: mapScoreToTurkishMaturity(overallScore),
        criteriaCompletionPct: criteriaPct,
        dimensionCompletionPct: dimensionPct,
      },
      dimensions,
      openEnded: {
        total: oe.total, answered: oe.answered, required: oe.required,
        requiredAnswered: oe.requiredAnswered, percentage: oe.percentage,
        requiredPercentage: oe.requiredPercentage, problemSignalCount: problemDims.size,
      },
      previous: previous ? { scoreOutOf100: _round1(previous) } : null,
      dataQualityWarnings: [],
      userInstructionProvided: Boolean(userInstructionProvided),
    },
    context: {
      dimensionCodes: dimensions.map((d) => d.code),
      dimensionScores: dimensions.reduce((m, d) => { if (d.score !== null) m[d.code] = d.score; return m; }, {}),
      overallScore,
      maturityLevel: mapScoreToTurkishMaturity(overallScore),
    },
  };
}

function _criteriaPct(dims) {
  let s = 0; let t = 0;
  for (const d of (dims || [])) { s += d.scoredCriteriaCount || 0; t += d.totalCriteriaCount || 0; }
  return t > 0 ? Math.round((s / t) * 100) : 0;
}

async function _openEndedSignals(pool, assessmentId) {
  const empty = { total: 0, answered: 0, required: 0, requiredAnswered: 0, percentage: 0, requiredPercentage: 0, problemDimensionCodes: new Set() };
  try {
    const aRes = await pool.query('SELECT template_id FROM assessments WHERE id = $1', [assessmentId]);
    if (aRes.rows.length === 0) return empty;
    const templateId = aRes.rows[0].template_id;
    const res = await pool.query(
      `SELECT q.id, q.dimension_code, q.question_code, q.is_required,
              a.answer_text
         FROM open_ended_questions q
         LEFT JOIN assessment_open_ended_answers a
           ON a.question_id = q.id AND a.assessment_id = $1
        WHERE q.template_id = $2 AND q.is_active = true`,
      [assessmentId, templateId]
    );
    let total = 0; let answered = 0; let required = 0; let requiredAnswered = 0;
    const problem = new Set();
    for (const r of res.rows) {
      total += 1;
      const text = typeof r.answer_text === 'string' ? r.answer_text.trim() : '';
      const isAnswered = text.length > 0;
      if (isAnswered) answered += 1;
      if (r.is_required) { required += 1; if (isAnswered) requiredAnswered += 1; }
      // "Sorun / kök-neden" sorusu (boyutun ".2" sorusu) yeterince uzun yanıtlıysa → sinyal.
      // (Benchmarking modelinde kodlar '1.2'..'6.2'.) Metin SAKLANMAZ.
      if (r.dimension_code && /\.2$/.test(String(r.question_code || '')) && text.length >= PROBLEM_SIGNAL_MIN_LEN) {
        problem.add(r.dimension_code);
      }
    }
    const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : 0);
    return {
      total, answered, required, requiredAnswered,
      percentage: pct(answered, total), requiredPercentage: pct(requiredAnswered, required),
      problemDimensionCodes: problem,
    };
  } catch {
    return empty;
  }
}

async function _previousScore(pool, assessmentId) {
  try {
    const res = await pool.query(
      `SELECT s.overall_score
         FROM assessment_summary s
         JOIN assessments a  ON a.id = s.assessment_id
         JOIN assessments cur ON cur.id = $1
        WHERE s.dimension_id IS NULL AND s.overall_score IS NOT NULL
          AND a.company_id = cur.company_id AND a.id <> $1 AND a.created_at < cur.created_at
        ORDER BY a.created_at DESC LIMIT 1`,
      [assessmentId]
    );
    return res.rows.length ? res.rows[0].overall_score : null;
  } catch { return null; }
}

// ── orchestrator: ajan adımlarına böl (çıktı dilimleri) ─────────────────────────
function _agentStepOutput(agentCode, output) {
  switch (agentCode) {
    case 'data_quality':
      return { dataQualityWarnings: output.dataQualityWarnings, dataCompleteness: output.overallAssessment.dataCompleteness, confidenceLevel: output.overallAssessment.confidenceLevel };
    case 'performance':
      return { overallAssessment: output.overallAssessment, strengths: output.strengths, developmentAreas: output.developmentAreas, keyFindings: output.keyFindings };
    case 'root_cause':
      return { rootCauses: output.rootCauses, contradictions: output.contradictions };
    case 'risk_priority':
      return { risks: output.risks, priorityActions: output.priorityActions, quickWins: output.quickWins };
    case 'improvement_roadmap':
      return { roadmap: output.roadmap, recommendedKpis: output.recommendedKpis, supportNeeds: output.supportNeeds };
    case 'report_synthesis':
      return { executiveSummary: output.executiveSummary, questionsForManagement: output.questionsForManagement, limitations: output.limitations };
    default:
      return {};
  }
}

/**
 * Provider'ı maliyet politikasına göre çalıştırır. Mock offline; provider tek sentez çağrısı
 * yapar (quick=1). detailed'de politika tavanı ≤3'tür (mock yine 1 kullanır). providerCallCount
 * asla tavanı aşmaz. Otomatik retry YOK.
 */
async function _runOrchestration(provider, snapshot, tier) {
  const maxCalls = TIER_MAX_CALLS[tier] || 1;
  let providerCallCount = 0;
  providerCallCount += 1; // tek sentez çağrısı
  if (providerCallCount > maxCalls) throw Object.assign(new Error('cost policy exceeded'), { code: EXPERT_ERROR_CODES.GENERATION_FAILED });
  const rawOutput = await provider.generateExpertAnalysis(snapshot, { tier });
  return { rawOutput, providerCallCount };
}

// ── public: generate ────────────────────────────────────────────────────────────
async function generateExpertAnalysis(assessmentId, body, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('generateExpertAnalysis: pool gereklidir.');
  if (!actor || !hasPermission(actor.role, 'assessments.edit')) return _forbidden();
  if (!_isUuid(assessmentId)) return _fail(400, EXPERT_ERROR_CODES.INVALID_ID, 'Geçersiz değerlendirme kimliği.');

  const parsed = parseCreateRunBody(body);
  if (!parsed.ok) return _fail(400, parsed.code, parsed.error);

  // Snapshot (önkoşul aşaması; henüz kayıt yok).
  const built = await _buildSnapshot(pool, assessmentId, parsed.analysisType, Boolean(parsed.userInstruction), actor);
  if (built.error) {
    const s = built.error;
    return _fail(s.status || 409, s.code || EXPERT_ERROR_CODES.GENERATION_FAILED, s.error || 'Analiz girdisi hazırlanamadı.');
  }
  // Assessment görünürlüğü/arşiv kontrolü.
  const aRes = await pool.query('SELECT id, archived_at FROM assessments WHERE id = $1', [assessmentId]);
  if (aRes.rows.length === 0) return _fail(404, EXPERT_ERROR_CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  if (aRes.rows[0].archived_at) return _fail(409, EXPERT_ERROR_CODES.ASSESSMENT_ARCHIVED, 'Arşivlenmiş değerlendirme için analiz üretilemez.');

  const providerName = options.providerName || process.env.AI_PROVIDER || EXPERT_ANALYSIS_DEFAULT_PROVIDER;
  const tier = ANALYSIS_TYPE_TIER[parsed.analysisType] || 'quick';

  // Provider'ı ÖNCE oluştur (yapılandırma hatası varsa kayıt oluşturmadan dön).
  let provider;
  try {
    provider = createExpertProvider({ ...(options.providerOptions || {}), providerName, provider: options.provider });
  } catch (err) {
    const code = err && err.code === 'EXPERT_PROVIDER_CONFIGURATION_REQUIRED'
      ? EXPERT_ERROR_CODES.CONFIGURATION_REQUIRED : EXPERT_ERROR_CODES.PROVIDER_UNAVAILABLE;
    return _fail(422, code, 'Uzman analizi sağlayıcısı yapılandırılmadı.');
  }

  // run + adım kayıtlarını oluştur (kısa transaction).
  const runId = crypto.randomUUID();
  const modelName = provider.modelName || null;
  const stepIds = new Map();
  {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO ai_expert_analysis_runs
           (id, assessment_id, analysis_type, provider, model_name, prompt_version, status,
            user_instruction, input_snapshot, requested_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,'running',$7,$8::jsonb,$9,CURRENT_TIMESTAMP)`,
        [runId, assessmentId, parsed.analysisType, provider.name || providerName, modelName,
         EXPERT_ANALYSIS_PROMPT_VERSION, parsed.userInstruction, JSON.stringify(built.snapshot), actor.id]
      );
      for (let i = 0; i < AGENT_CODES.length; i++) {
        const sid = crypto.randomUUID();
        stepIds.set(AGENT_CODES[i], sid);
        await client.query(
          `INSERT INTO ai_expert_analysis_steps (id, run_id, agent_code, status, display_order, created_at)
           VALUES ($1,$2,$3,'queued',$4,CURRENT_TIMESTAMP)`,
          [sid, runId, AGENT_CODES[i], i]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
      throw err;
    }
    client.release();
  }

  // Provider'ı transaction DIŞINDA çalıştır + doğrula.
  let cleanOutput; let providerCallCount = 0;
  try {
    const orch = await _runOrchestration(provider, built.snapshot, tier);
    providerCallCount = orch.providerCallCount;
    cleanOutput = sanitizeExpertOutput(orch.rawOutput, built.context);
  } catch (err) {
    const safeCode = _safeError(err);
    await _finalizeFailed(pool, runId, safeCode, actor, assessmentId, parsed.analysisType);
    return _fail(422, EXPERT_ERROR_CODES.GENERATION_FAILED, `Uzman analizi üretilemedi (${safeCode}).`);
  }

  // Başarı: run + adımları tamamla (transaction).
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE ai_expert_analysis_runs SET status='completed', output=$2::jsonb, safe_error_code=NULL, completed_at=CURRENT_TIMESTAMP WHERE id=$1`,
      [runId, JSON.stringify(cleanOutput)]
    );
    for (const agentCode of AGENT_CODES) {
      await client.query(
        `UPDATE ai_expert_analysis_steps SET status='completed', output=$3::jsonb, completed_at=CURRENT_TIMESTAMP WHERE id=$1 AND run_id=$2`,
        [stepIds.get(agentCode), runId, JSON.stringify(_agentStepOutput(agentCode, cleanOutput))]
      );
    }
    await writeAuditLog(client, {
      actorUserId: actor.id,
      action: EXPERT_AUDIT_ACTIONS.RUN_COMPLETED,
      entityType: ENTITY_TYPE,
      entityId: runId,
      details: {
        assessmentId, analysisType: parsed.analysisType, provider: provider.name || providerName,
        agentCount: AGENT_CODES.length, providerCallCount,
        userInstructionProvided: Boolean(parsed.userInstruction),
        userInstructionLength: parsed.userInstruction ? parsed.userInstruction.length : 0,
        contradictionsCount: Array.isArray(cleanOutput.contradictions) ? cleanOutput.contradictions.length : 0,
      },
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    throw err;
  }
  client.release();

  const detail = await getRun(assessmentId, runId, actor, { pool });
  return detail.ok ? { ok: true, status: 201, run: detail.run } : detail;
}

async function _finalizeFailed(pool, runId, safeCode, actor, assessmentId, analysisType) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE ai_expert_analysis_runs SET status='failed', safe_error_code=$2, completed_at=CURRENT_TIMESTAMP WHERE id=$1`,
      [runId, safeCode.slice(0, 80)]
    );
    await client.query(
      `UPDATE ai_expert_analysis_steps SET status='failed', safe_error_code=$2 WHERE run_id=$1 AND status <> 'completed'`,
      [runId, safeCode.slice(0, 80)]
    );
    await writeAuditLog(client, {
      actorUserId: actor.id, action: EXPERT_AUDIT_ACTIONS.RUN_FAILED, entityType: ENTITY_TYPE, entityId: runId,
      details: { assessmentId, analysisType, safeErrorCode: safeCode.slice(0, 80) },
    });
    await client.query('COMMIT');
  } catch { await client.query('ROLLBACK').catch(() => {}); }
  finally { client.release(); }
}

function _forbidden() { return _fail(403, EXPERT_ERROR_CODES.FORBIDDEN, 'Bu işlem için yetkiniz yok.'); }

// ── public: list ────────────────────────────────────────────────────────────────
async function listRuns(assessmentId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('listRuns: pool gereklidir.');
  if (!actor || !hasPermission(actor.role, 'assessments.view')) return _forbidden();
  if (!_isUuid(assessmentId)) return _fail(400, EXPERT_ERROR_CODES.INVALID_ID, 'Geçersiz değerlendirme kimliği.');
  const vis = await _assertVisible(pool, assessmentId, actor);
  if (!vis.ok) return vis;

  const res = await pool.query(
    `SELECT id, assessment_id, analysis_type, provider, model_name, prompt_version, status,
            safe_error_code, requested_by, created_at, completed_at
       FROM ai_expert_analysis_runs WHERE assessment_id = $1 ORDER BY created_at DESC`,
    [assessmentId]
  );
  return { ok: true, items: res.rows.map(_mapRunListItem), total: res.rows.length };
}

// ── public: detail ──────────────────────────────────────────────────────────────
async function getRun(assessmentId, runId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('getRun: pool gereklidir.');
  if (!actor || !hasPermission(actor.role, 'assessments.view')) return _forbidden();
  if (!_isUuid(assessmentId) || !_isUuid(runId)) return _fail(400, EXPERT_ERROR_CODES.INVALID_ID, 'Geçersiz kimlik.');
  const vis = await _assertVisible(pool, assessmentId, actor);
  if (!vis.ok) return vis;

  const res = await pool.query(
    `SELECT id, assessment_id, analysis_type, provider, model_name, prompt_version, status,
            output, safe_error_code, requested_by, created_at, completed_at
       FROM ai_expert_analysis_runs WHERE id = $1 AND assessment_id = $2`,
    [runId, assessmentId]
  );
  if (res.rows.length === 0) return _fail(404, EXPERT_ERROR_CODES.NOT_FOUND, 'Uzman analizi bulunamadı.');
  const stepsRes = await pool.query(
    `SELECT agent_code, status, output, safe_error_code, display_order, completed_at
       FROM ai_expert_analysis_steps WHERE run_id = $1 ORDER BY display_order ASC`,
    [runId]
  );
  return { ok: true, run: _mapRunDetail(res.rows[0], stepsRes.rows) };
}

async function _assertVisible(pool, assessmentId, actor) {
  const r = await pool.query('SELECT id, archived_at FROM assessments WHERE id = $1', [assessmentId]);
  if (r.rows.length === 0) return _fail(404, EXPERT_ERROR_CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  if (r.rows[0].archived_at && !hasPermission(actor.role, 'assessments.edit')) {
    return _fail(404, EXPERT_ERROR_CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  }
  return { ok: true };
}

// input_snapshot ASLA dönmez; user_instruction tam metni dönmez (yalnız var-yok).
function _mapRunListItem(row) {
  return {
    id: row.id, assessmentId: row.assessment_id, analysisType: row.analysis_type,
    provider: row.provider, modelName: row.model_name, promptVersion: row.prompt_version,
    status: row.status, safeErrorCode: row.safe_error_code || null,
    createdAt: _iso(row.created_at), completedAt: _iso(row.completed_at),
  };
}
function _mapRunDetail(row, stepRows) {
  return {
    ..._mapRunListItem(row),
    output: row.output || null,
    steps: (stepRows || []).map((s) => ({
      agentCode: s.agent_code, status: s.status, output: s.output || null,
      safeErrorCode: s.safe_error_code || null, displayOrder: s.display_order, completedAt: _iso(s.completed_at),
    })),
  };
}

module.exports = {
  generateExpertAnalysis,
  listRuns,
  getRun,
  _buildSnapshot,        // test için
  _agentStepOutput,      // test için
  EXPERT_ERROR_CODES,
};
