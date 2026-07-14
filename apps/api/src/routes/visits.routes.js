'use strict';

/**
 * visits.routes.js — Ziyaret modülü HTTP yönlendirmeleri.
 * companies.routes.js deseniyle birebir tutarlı.
 */

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const {
  listVisits,
  getVisit,
  createVisit,
  updateVisit,
  archiveVisit,
  restoreVisit,
} = require('../services/visit.service');
const { validateVisitFilters } = require('../validation/visits.validation');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createVisitsRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/visits
  router.get(
    '/',
    requireAuth, requirePasswordChanged, requirePermission('visits.view'),
    async (req, res, next) => {
      try {
        const { errors, filters } = validateVisitFilters(req.query);
        if (errors.length > 0) {
          return res.status(400).json({ ok: false, error: errors[0].error });
        }
        const result = await listVisits(filters, req.user, pool);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/visits/:id
  router.get(
    '/:id',
    requireAuth, requirePasswordChanged, requirePermission('visits.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz ziyaret kimliği formatı.' });
        }
        const result = await getVisit(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, visit: result.visit });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/visits
  router.post(
    '/',
    requireAuth, requirePasswordChanged, requirePermission('visits.manage'),
    async (req, res, next) => {
      try {
        const result = await createVisit(req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.status(201).json({ ok: true, id: result.id });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/v1/visits/:id
  router.put(
    '/:id',
    requireAuth, requirePasswordChanged, requirePermission('visits.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz ziyaret kimliği formatı.' });
        }
        const result = await updateVisit(req.params.id, req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/visits/:id/archive
  router.post(
    '/:id/archive',
    requireAuth, requirePasswordChanged, requirePermission('visits.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz ziyaret kimliği formatı.' });
        }
        const result = await archiveVisit(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/visits/:id/restore
  router.post(
    '/:id/restore',
    requireAuth, requirePasswordChanged, requirePermission('visits.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz ziyaret kimliği formatı.' });
        }
        const result = await restoreVisit(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

module.exports = createVisitsRouter;
