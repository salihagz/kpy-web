'use strict';

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const {
  listCompanies,
  getCompany,
  createCompany,
  updateCompany,
  archiveCompany,
  restoreCompany,
} = require('../services/company.service');
const { validateCompanyFilters } = require('../validation/companies.validation');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createCompaniesRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/companies
  router.get(
    '/',
    requireAuth, requirePasswordChanged, requirePermission('companies.view'),
    async (req, res, next) => {
      try {
        const { errors, filters } = validateCompanyFilters(req.query);
        if (errors.length > 0) {
          return res.status(400).json({ ok: false, error: errors[0].error });
        }
        const result = await listCompanies(filters, req.user, pool);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/v1/companies/:id
  router.get(
    '/:id',
    requireAuth, requirePasswordChanged, requirePermission('companies.view'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz firma kimliği formatı.' });
        }
        const result = await getCompany(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true, company: result.company });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/companies
  router.post(
    '/',
    requireAuth, requirePasswordChanged, requirePermission('companies.manage'),
    async (req, res, next) => {
      try {
        const result = await createCompany(req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.status(201).json({ ok: true, id: result.id });
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/v1/companies/:id
  router.put(
    '/:id',
    requireAuth, requirePasswordChanged, requirePermission('companies.manage'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz firma kimliği formatı.' });
        }
        const result = await updateCompany(req.params.id, req.body || {}, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/companies/:id/archive
  router.post(
    '/:id/archive',
    requireAuth, requirePasswordChanged, requirePermission('companies.archive'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz firma kimliği formatı.' });
        }
        const result = await archiveCompany(req.params.id, req.user, pool);
        if (!result.ok) {
          return res.status(result.status).json({ ok: false, error: result.error });
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/v1/companies/:id/restore
  router.post(
    '/:id/restore',
    requireAuth, requirePasswordChanged, requirePermission('companies.archive'),
    async (req, res, next) => {
      try {
        if (!UUID_RE.test(req.params.id)) {
          return res.status(400).json({ ok: false, error: 'Geçersiz firma kimliği formatı.' });
        }
        const result = await restoreCompany(req.params.id, req.user, pool);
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

module.exports = createCompaniesRouter;
