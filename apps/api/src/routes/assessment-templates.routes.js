'use strict';

/**
 * assessment-templates.routes.js — Şablon / boyut / kriter HTTP yönlendirmeleri.
 *
 * Üç kaynak (templates / dimensions / criteria) için ayrı Router üretir; app.js
 * bunları kendi taban yollarına bağlar:
 *   /api/v1/assessment-templates
 *   /api/v1/assessment-dimensions
 *   /api/v1/assessment-criteria
 *
 * Okuma: assessments.view · Aktif/pasif: assessments.manage (admin).
 */

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const svc = require('../services/assessment-template.service');
const { validateListFilters, validateSetActiveBody } = require('../validation/assessment-template.validation');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function _sendResult(res, result, key) {
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  const payload = { ok: true };
  if (key && result[key] !== undefined) payload[key] = result[key];
  if (result.items !== undefined) payload.items = result.items;
  if (result.changed !== undefined) payload.changed = result.changed;
  if (result.isActive !== undefined) payload.isActive = result.isActive;
  res.json(payload);
}

function createAssessmentTemplatesRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/assessment-templates
  router.get('/', requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        const { errors, filters } = validateListFilters(req.query);
        if (errors.length > 0) return res.status(400).json({ ok: false, error: errors[0].error });
        _sendResult(res, await svc.listTemplates(filters, req.user, pool));
      } catch (err) { next(err); }
    });

  // GET /api/v1/assessment-templates/:id
  router.get('/:id', requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz şablon kimliği formatı.' });
        }
        _sendResult(res, await svc.getTemplateById(req.params.id, req.user, pool), 'template');
      } catch (err) { next(err); }
    });

  // GET /api/v1/assessment-templates/:templateId/dimensions
  router.get('/:templateId/dimensions', requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.templateId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz şablon kimliği formatı.' });
        }
        const { errors, filters } = validateListFilters(req.query);
        if (errors.length > 0) return res.status(400).json({ ok: false, error: errors[0].error });
        _sendResult(res, await svc.listDimensions(req.params.templateId, filters, req.user, pool));
      } catch (err) { next(err); }
    });

  // PATCH /api/v1/assessment-templates/:id/active
  router.patch('/:id/active', requireAuth, requirePasswordChanged, requirePermission('assessments.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz şablon kimliği formatı.' });
        }
        const body = validateSetActiveBody(req.body);
        if (!body.ok) return res.status(400).json({ ok: false, error: body.error });
        _sendResult(res, await svc.setTemplateActive(req.params.id, body.value, req.user, pool));
      } catch (err) { next(err); }
    });

  return router;
}

function createAssessmentDimensionsRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/assessment-dimensions/:id
  router.get('/:id', requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz boyut kimliği formatı.' });
        }
        _sendResult(res, await svc.getDimensionById(req.params.id, req.user, pool), 'dimension');
      } catch (err) { next(err); }
    });

  // GET /api/v1/assessment-dimensions/:dimensionId/criteria
  router.get('/:dimensionId/criteria', requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.dimensionId)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz boyut kimliği formatı.' });
        }
        const { errors, filters } = validateListFilters(req.query);
        if (errors.length > 0) return res.status(400).json({ ok: false, error: errors[0].error });
        _sendResult(res, await svc.listCriteria(req.params.dimensionId, filters, req.user, pool));
      } catch (err) { next(err); }
    });

  // PATCH /api/v1/assessment-dimensions/:id/active
  router.patch('/:id/active', requireAuth, requirePasswordChanged, requirePermission('assessments.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz boyut kimliği formatı.' });
        }
        const body = validateSetActiveBody(req.body);
        if (!body.ok) return res.status(400).json({ ok: false, error: body.error });
        _sendResult(res, await svc.setDimensionActive(req.params.id, body.value, req.user, pool));
      } catch (err) { next(err); }
    });

  return router;
}

function createAssessmentCriteriaRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/assessment-criteria/:id
  router.get('/:id', requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz kriter kimliği formatı.' });
        }
        _sendResult(res, await svc.getCriterionById(req.params.id, req.user, pool), 'criterion');
      } catch (err) { next(err); }
    });

  // PATCH /api/v1/assessment-criteria/:id/active
  router.patch('/:id/active', requireAuth, requirePasswordChanged, requirePermission('assessments.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz kriter kimliği formatı.' });
        }
        const body = validateSetActiveBody(req.body);
        if (!body.ok) return res.status(400).json({ ok: false, error: body.error });
        _sendResult(res, await svc.setCriterionActive(req.params.id, body.value, req.user, pool));
      } catch (err) { next(err); }
    });

  return router;
}

module.exports = {
  createAssessmentTemplatesRouter,
  createAssessmentDimensionsRouter,
  createAssessmentCriteriaRouter,
};
