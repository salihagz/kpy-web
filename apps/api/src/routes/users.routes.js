'use strict';

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const { listUsers, createUser, updateUserRole, setUserActive, adminResetPassword } = require('../services/users.service');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createUsersRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  router.use(requireAuth, requirePasswordChanged, requirePermission('users.manage'));

  // GET /api/v1/users
  router.get('/', async (req, res, next) => {
    try {
      const users = await listUsers(pool);
      res.json({ ok: true, users });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/v1/users
  router.post('/', async (req, res, next) => {
    try {
      const result = await createUser(req.body || {}, req.user.id, pool);
      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/v1/users/:id/role
  router.patch('/:id/role', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz kullanıcı kimliği formatı.' });
      }
      const { role } = req.body || {};
      const result = await updateUserRole(id, role, req.user.id, pool);
      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/v1/users/:id/active
  router.patch('/:id/active', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz kullanıcı kimliği formatı.' });
      }
      const { isActive } = req.body || {};
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({ ok: false, error: 'isActive alanı boolean olmalıdır.' });
      }
      const result = await setUserActive(id, isActive, req.user.id, pool);
      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/v1/users/:id/reset-password
  router.post('/:id/reset-password', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz kullanıcı kimliği formatı.' });
      }
      const result = await adminResetPassword(id, req.body || {}, req.user.id, pool);
      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createUsersRouter;
