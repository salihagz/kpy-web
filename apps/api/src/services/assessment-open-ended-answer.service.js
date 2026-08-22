'use strict';

/**
 * assessment-open-ended-answer.service.js — Açık uçlu soru/yanıt servisi (WEB pilot final).
 *
 * Public: listQuestionsAndAnswers, saveAnswers, getCompletionSummary.
 * İzin: view=assessments.view, save=assessments.edit (backend ikinci savunma).
 * Güvenlik: parameterized SQL + transaction; audit metadata'ya TAM yanıt yazılmaz.
 */

const crypto = require('node:crypto');
const { writeAuditLog } = require('./audit.service');
const { hasPermission } = require('../auth/permissions');
const { parseSaveAnswers, UUID_RE } = require('../validation/open-ended.validation');
const { OPEN_ENDED_ERROR_CODES: CODES } = require('../models/open-ended.constants');

function _fail(status, code, error) { return { ok: false, status, code, error }; }
function _forbidden() { return _fail(403, CODES.FORBIDDEN, 'Bu işlem için yetkiniz yok.'); }
function _isUuid(v) { return typeof v === 'string' && UUID_RE.test(v); }
function _iso(d) { if (!d) return null; const p = new Date(d); return isNaN(p.getTime()) ? null : p.toISOString(); }

async function _loadAssessment(pool, assessmentId) {
  const r = await pool.query(
    `SELECT a.id, a.template_id, a.archived_at
       FROM assessments a WHERE a.id = $1`,
    [assessmentId]
  );
  return r.rows[0] || null;
}

// Şablonun aktif açık uçlu soruları + değerlendirmenin yanıtları (LEFT JOIN).
async function _loadQuestionsWithAnswers(pool, templateId, assessmentId) {
  const r = await pool.query(
    `SELECT q.id, q.question_code, q.dimension_code, q.question_text, q.help_text,
            q.is_required, q.display_order, q.max_length,
            d.dimension_name,
            ans.answer_text, ans.updated_at AS answer_updated_at
       FROM open_ended_questions q
       LEFT JOIN assessment_dimensions d
         ON d.template_id = q.template_id AND d.dimension_code = q.dimension_code
       LEFT JOIN assessment_open_ended_answers ans
         ON ans.question_id = q.id AND ans.assessment_id = $2
      WHERE q.template_id = $1 AND q.is_active = true
      ORDER BY q.display_order ASC, q.question_code ASC`,
    [templateId, assessmentId]
  );
  return r.rows;
}

function _mapQuestion(row) {
  const answerText = row.answer_text || null;
  return {
    id: row.id,
    questionCode: row.question_code,
    dimensionCode: row.dimension_code || null,
    dimensionName: row.dimension_name || null,
    questionText: row.question_text,
    helpText: row.help_text || null,
    required: row.is_required === true,
    maxLength: row.max_length,
    displayOrder: row.display_order,
    answerText: answerText,
    answered: typeof answerText === 'string' && answerText.trim().length > 0,
    updatedAt: _iso(row.answer_updated_at),
  };
}

function _completion(questions) {
  const total = questions.length;
  const answered = questions.filter((q) => q.answered).length;
  const requiredQs = questions.filter((q) => q.required);
  const required = requiredQs.length;
  const requiredAnswered = requiredQs.filter((q) => q.answered).length;
  const pct = (num, den) => (den > 0 ? Math.round((num / den) * 100) : 0);
  return {
    total, answered, required, requiredAnswered,
    percentage: pct(answered, total),
    requiredPercentage: pct(requiredAnswered, required),
  };
}

// ── public: listQuestionsAndAnswers ──────────────────────────────────────────
async function listQuestionsAndAnswers(assessmentId, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('listQuestionsAndAnswers: pool gereklidir.');
  if (!actor || !hasPermission(actor.role, 'assessments.view')) return _forbidden();
  if (!_isUuid(assessmentId)) return _fail(400, CODES.INVALID_ID, 'Geçersiz değerlendirme kimliği.');

  const a = await _loadAssessment(pool, assessmentId);
  if (!a) return _fail(404, CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  if (a.archived_at && !hasPermission(actor.role, 'assessments.edit')) {
    return _fail(404, CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  }

  const rows = await _loadQuestionsWithAnswers(pool, a.template_id, assessmentId);
  const questions = rows.map(_mapQuestion);
  return {
    ok: true,
    assessmentId,
    templateId: a.template_id,
    questions,
    completion: _completion(questions),
  };
}

// ── public: getCompletionSummary ─────────────────────────────────────────────
async function getCompletionSummary(assessmentId, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('getCompletionSummary: pool gereklidir.');
  if (!_isUuid(assessmentId)) return _fail(400, CODES.INVALID_ID, 'Geçersiz değerlendirme kimliği.');
  const a = await _loadAssessment(pool, assessmentId);
  if (!a) return _fail(404, CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  const rows = await _loadQuestionsWithAnswers(pool, a.template_id, assessmentId);
  return { ok: true, completion: _completion(rows.map(_mapQuestion)) };
}

// ── public: saveAnswers ──────────────────────────────────────────────────────
async function saveAnswers(assessmentId, body, actor, options = {}) {
  const pool = options.pool;
  if (!pool) throw new Error('saveAnswers: pool gereklidir.');
  if (!actor || !hasPermission(actor.role, 'assessments.edit')) return _forbidden();
  if (!_isUuid(assessmentId)) return _fail(400, CODES.INVALID_ID, 'Geçersiz değerlendirme kimliği.');

  const parsed = parseSaveAnswers(body);
  if (!parsed.ok) return _fail(400, parsed.code, parsed.error);

  const a = await _loadAssessment(pool, assessmentId);
  if (!a) return _fail(404, CODES.ASSESSMENT_NOT_FOUND, 'Değerlendirme bulunamadı.');
  if (a.archived_at) return _fail(409, CODES.ASSESSMENT_ARCHIVED, 'Arşivlenmiş değerlendirme düzenlenemez.');

  // Gönderilen soru kimliklerini DB'den doğrula (şablon eşleşmesi + varlık).
  const ids = parsed.answers.map((x) => x.questionId);
  const changedCodes = [];
  if (ids.length > 0) {
    const qRows = await pool.query(
      'SELECT id, template_id, question_code, max_length, is_active FROM open_ended_questions WHERE id = ANY($1)',
      [ids]
    );
    const byId = {};
    qRows.rows.forEach((q) => { byId[q.id] = q; });
    for (const ans of parsed.answers) {
      const q = byId[ans.questionId];
      if (!q || q.is_active !== true) return _fail(404, CODES.QUESTION_NOT_FOUND, 'Soru bulunamadı.');
      if (q.template_id !== a.template_id) return _fail(409, CODES.TEMPLATE_MISMATCH, 'Soru bu değerlendirmenin şablonuna ait değil.');
      if (ans.answerText.length > q.max_length) return _fail(422, CODES.ANSWER_TOO_LONG, 'Yanıt izin verilen uzunluğu aşıyor.');
      changedCodes.push(q.question_code);
    }
  }

  // Upsert (boş/whitespace → temizle = NULL).
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const ans of parsed.answers) {
      const trimmed = ans.answerText.trim();
      const value = trimmed.length > 0 ? ans.answerText : null;
      await client.query(
        `INSERT INTO assessment_open_ended_answers
           (id, assessment_id, question_id, answer_text, answered_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, now(), now())
         ON CONFLICT (assessment_id, question_id)
         DO UPDATE SET answer_text = EXCLUDED.answer_text, answered_by = EXCLUDED.answered_by, updated_at = now()`,
        [crypto.randomUUID(), assessmentId, ans.questionId, value, actor.id || null]
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    return _fail(500, CODES.ANSWER_INVALID, 'Yanıtlar kaydedilemedi.');
  } finally {
    client.release();
  }

  // Güncel liste + güvenli audit metadata (TAM yanıt YAZILMAZ).
  const rows = await _loadQuestionsWithAnswers(pool, a.template_id, assessmentId);
  const questions = rows.map(_mapQuestion);
  const completion = _completion(questions);
  await writeAuditLog(pool, {
    actorUserId: actor.id || null,
    action: 'open_ended_answers_updated',
    entityType: 'assessment',
    entityId: assessmentId,
    details: {
      assessmentId,
      changedQuestionCodes: changedCodes,
      answeredCount: completion.answered,
      requiredAnsweredCount: completion.requiredAnswered,
      completionPercentage: completion.percentage,
    },
  });

  return { ok: true, assessmentId, templateId: a.template_id, questions, completion };
}

module.exports = {
  listQuestionsAndAnswers,
  saveAnswers,
  getCompletionSummary,
  OPEN_ENDED_ERROR_CODES: CODES,
};
