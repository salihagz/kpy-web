'use strict';

/**
 * assessments.routes.js — Değerlendirme oturumu + kriter skoru HTTP yönlendirmeleri.
 */

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const {
  listAssessments,
  getAssessment,
  createAssessment,
  updateAssessment,
  archiveAssessment,
  restoreAssessment,
  listScores,
  upsertScore,
  deleteScore,
} = require('../services/assessment.service');
const { validateAssessmentFilters } = require('../validation/assessments.validation');
const {
  calculateAssessmentSummary,
  getAssessmentSummary,
} = require('../services/assessment-calculation.service');
const {
  generateReport,
  listReports,
  getLatestReport,
  getReportById,
  updateReportContent,
  approveReport,
} = require('../services/assessment-ai-report.service');
const {
  listQuestionsAndAnswers,
  saveAnswers,
} = require('../services/assessment-open-ended-answer.service');
const { getDualScore } = require('../services/assessment-dual-score.service');
const {
  generateExpertAnalysis,
  listRuns: listExpertRuns,
  getRun: getExpertRun,
} = require('../services/assessment-ai-expert-analysis.service');
const { createReportFromRun } = require('../services/assessment-expert-report.service');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// AI rapor uçları istemciden ASLA kabul etmemeli (güvenlik): API anahtarı, model adı,
// snapshot'lar, durum/versiyon ve onay/üretim çıpaları backend'de belirlenir.
const AI_REPORT_FORBIDDEN_BODY_FIELDS = Object.freeze([
  'apiKey', 'api_key', 'anthropicApiKey', 'anthropic_api_key', 'token', 'authorization',
  'modelName', 'model_name', 'timeout', 'maxTokens', 'max_tokens',
  'systemPrompt', 'system_prompt', 'prompt',
  'inputSnapshot', 'input_snapshot', 'comparisonSnapshot', 'comparison_snapshot',
  'status', 'version', 'approvedBy', 'approved_by', 'generatedBy', 'generated_by',
]);

function _rejectForbiddenBody(body) {
  if (!body || typeof body !== 'object') return null;
  for (const f of AI_REPORT_FORBIDDEN_BODY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, f)) {
      return `Kabul edilmeyen alan gönderildi: ${f}`;
    }
  }
  return null;
}

function createAssessmentsRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/assessments
  router.get(
    '/',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        const { errors, filters } = validateAssessmentFilters(req.query);
        if (errors.length > 0) {
          return res.status(400).json({ ok: false, error: errors[0].error });
        }
        const result = await listAssessments(filters, req.user, pool);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id
  router.get(
    '/:id',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await getAssessment(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, assessment: result.assessment });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/assessments
  router.post(
    '/',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        const result = await createAssessment(req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.status(201).json({ ok: true, id: result.id });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/v1/assessments/:id
  router.put(
    '/:id',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await updateAssessment(req.params.id, req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/assessments/:id/archive
  router.post(
    '/:id/archive',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await archiveAssessment(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/assessments/:id/restore
  router.post(
    '/:id/restore',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await restoreAssessment(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id/scores
  router.get(
    '/:id/scores',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await listScores(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, items: result.items });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/v1/assessments/:id/scores  (kriter skoru upsert)
  router.put(
    '/:id/scores',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await upsertScore(req.params.id, req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.status(result.created ? 201 : 200).json({ ok: true, id: result.id, created: result.created });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/assessments/:id/calculate-summary  (skor hesapla + summary üret)
  router.post(
    '/:id/calculate-summary',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await calculateAssessmentSummary(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, success: true, data: result.data });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id/summary  (hesaplanmış özet + canlı coverage)
  router.get(
    '/:id/summary',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await getAssessmentSummary(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, success: true, data: result.data });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id/dual-score  (5+100 skor, olgunluk, tamamlanma, kıyaslama)
  router.get(
    '/:id/dual-score',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await getDualScore(req.params.id, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, success: true, data: result.data });
      } catch (err) {
        next(err);
      }
    }
  );

  // DELETE /api/v1/assessments/:id/scores/:criterionId
  router.delete(
    '/:id/scores/:criterionId',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        if (!UUID_RE.test(req.params.criterionId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz kriter kimliği formatı.' });
        }
        const result = await deleteScore(req.params.id, req.params.criterionId, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // ── AI raporları ───────────────────────────────────────────────────────────
  // NOT: '/latest' dinamik ':reportId' route'undan ÖNCE tanımlanmalıdır.

  // POST /api/v1/assessments/:id/ai-reports  (üret)
  router.post(
    '/:id/ai-reports',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const body = req.body || {};
        const forbidden = _rejectForbiddenBody(body);
        if (forbidden) return res.status(400).json({ ok: false, error: forbidden });

        const provider = typeof body.provider === 'string' ? body.provider : undefined;
        const promptVersion = typeof body.promptVersion === 'string' ? body.promptVersion : undefined;
        const result = await generateReport(req.params.id, req.user, { provider, promptVersion, pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.status(201).json({ ok: true, report: result.report });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id/ai-reports  (listele)
  router.get(
    '/:id/ai-reports',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const limit = req.query.limit !== undefined ? Number.parseInt(req.query.limit, 10) : undefined;
        const offset = req.query.offset !== undefined ? Number.parseInt(req.query.offset, 10) : undefined;
        const result = await listReports(req.params.id, req.user, {
          pool,
          limit: Number.isFinite(limit) ? limit : undefined,
          offset: Number.isFinite(offset) ? offset : undefined,
        });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, items: result.items, total: result.total, limit: result.limit, offset: result.offset });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id/ai-reports/latest  (en son versiyon)
  router.get(
    '/:id/ai-reports/latest',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await getLatestReport(req.params.id, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, report: result.report });
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/assessments/:id/ai-reports/:reportId  (detay)
  router.get(
    '/:id/ai-reports/:reportId',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        if (!UUID_RE.test(req.params.reportId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz rapor kimliği formatı.' });
        }
        const result = await getReportById(req.params.id, req.params.reportId, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, report: result.report });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/v1/assessments/:id/ai-reports/:reportId  (düzenle)
  router.put(
    '/:id/ai-reports/:reportId',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        if (!UUID_RE.test(req.params.reportId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz rapor kimliği formatı.' });
        }
        const body = req.body || {};
        const forbidden = _rejectForbiddenBody(body);
        if (forbidden) return res.status(400).json({ ok: false, error: forbidden });

        const result = await updateReportContent(req.params.id, req.params.reportId, body.output, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, report: result.report });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/assessments/:id/ai-reports/:reportId/approve  (onayla)
  router.post(
    '/:id/ai-reports/:reportId/approve',
    requireAuth, requirePasswordChanged, requirePermission('assessments.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        if (!UUID_RE.test(req.params.reportId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz rapor kimliği formatı.' });
        }
        const result = await approveReport(req.params.id, req.params.reportId, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, report: result.report });
      } catch (err) {
        next(err);
      }
    }
  );

  // ── AI Uzman Analizleri (§7) ──────────────────────────────────────────────
  // POST /api/v1/assessments/:id/expert-analyses  (yeni uzman analizi çalıştır)
  router.post(
    '/:id/expert-analyses',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await generateExpertAnalysis(req.params.id, req.body || {}, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.status(result.status || 201).json({ ok: true, run: result.run });
      } catch (err) { next(err); }
    }
  );

  // GET /api/v1/assessments/:id/expert-analyses  (geçmiş analizler)
  router.get(
    '/:id/expert-analyses',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await listExpertRuns(req.params.id, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, items: result.items, total: result.total });
      } catch (err) { next(err); }
    }
  );

  // GET /api/v1/assessments/:id/expert-analyses/:runId  (analiz detayı)
  router.get(
    '/:id/expert-analyses/:runId',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id) || !UUID_RE.test(req.params.runId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz kimlik formatı.' });
        }
        const result = await getExpertRun(req.params.id, req.params.runId, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.json({ ok: true, run: result.run });
      } catch (err) { next(err); }
    }
  );

  // POST /api/v1/assessments/:id/expert-analyses/:runId/create-report  (analizden 25 bölümlü rapor)
  router.post(
    '/:id/expert-analyses/:runId/create-report',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id) || !UUID_RE.test(req.params.runId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz kimlik formatı.' });
        }
        const result = await createReportFromRun(req.params.id, req.params.runId, req.user, { pool });
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        }
        res.status(result.status || 201).json({ ok: true, report: result.report });
      } catch (err) { next(err); }
    }
  );

  // GET /api/v1/assessments/:id/open-ended-answers
  router.get(
    '/:id/open-ended-answers',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await listQuestionsAndAnswers(req.params.id, req.user, { pool });
        if (!result.ok) return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        res.json({ ok: true, assessmentId: result.assessmentId, templateId: result.templateId, questions: result.questions, completion: result.completion });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/v1/assessments/:id/open-ended-answers
  router.put(
    '/:id/open-ended-answers',
    requireAuth, requirePasswordChanged, requirePermission('assessments.edit'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz değerlendirme kimliği formatı.' });
        }
        const result = await saveAnswers(req.params.id, req.body || {}, req.user, { pool });
        if (!result.ok) return res.status(result.status).json({ ok: false, error: result.error, code: result.code });
        res.json({ ok: true, assessmentId: result.assessmentId, templateId: result.templateId, questions: result.questions, completion: result.completion });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

module.exports = createAssessmentsRouter;
