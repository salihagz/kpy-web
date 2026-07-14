'use strict';

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const authService = require('../services/auth.service');
const { getPermissionsForRole } = require('../auth/permissions');
const { rotateToken } = require('../middleware/csrf');

function createAuthRouter(pool, { cookieName = 'kpy.sid' } = {}) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  // GET /api/v1/auth/bootstrap
  router.get('/bootstrap', async (req, res, next) => {
    try {
      const status = await authService.getBootstrapStatus(pool);
      const authenticated = !!(req.session && req.session.userId);
      res.json({ ok: true, requiresFirstAdmin: status.requiresFirstAdmin, authenticated });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/v1/auth/bootstrap
  router.post('/bootstrap', async (req, res, next) => {
    try {
      const { username, fullName, password, passwordConfirmation } = req.body || {};
      const result = await authService.createFirstAdmin(
        { username, fullName, password, passwordConfirmation },
        pool
      );

      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }

      await new Promise((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
      });
      req.session.userId = result.user.id;
      rotateToken(req);

      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/v1/auth/login
  router.post('/login', async (req, res, next) => {
    try {
      const { username, password } = req.body || {};
      const result = await authService.login({ username, password }, pool);

      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }

      await new Promise((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
      });
      req.session.userId = result.user.id;
      rotateToken(req);

      res.json({
        ok: true,
        requiresPasswordChange: result.requiresPasswordChange,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/v1/auth/logout
  router.post('/logout', requireAuth, async (req, res, next) => {
    try {
      const userId = req.session.userId;
      await authService.logout(userId, pool);

      req.session.destroy(() => {
        res.clearCookie(cookieName, { path: '/' });
        res.json({ ok: true });
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/v1/auth/me
  router.get('/me', requireAuth, (req, res) => {
    const user = req.user;
    const permissions = getPermissionsForRole(user.role);
    res.json({
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isActive: user.isActive,
        mustChangePassword: user.mustChangePassword,
        lastLoginAt: user.lastLoginAt,
        permissions,
      },
    });
  });

  // GET /api/v1/auth/permission/:perm
  router.get('/permission/:perm', requireAuth, requirePasswordChanged, (req, res) => {
    const { perm } = req.params;
    const perms = getPermissionsForRole(req.user.role);
    res.json({ ok: true, allowed: perms.includes(perm) });
  });

  // POST /api/v1/auth/change-password
  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      const { currentPassword, newPassword, newPasswordConfirmation } = req.body || {};
      const result = await authService.changePassword(
        req.session.userId,
        { currentPassword, newPassword, newPasswordConfirmation },
        pool
      );

      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }

      const userId = req.session.userId;
      await new Promise((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
      });
      req.session.userId = userId;
      rotateToken(req);

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createAuthRouter;
