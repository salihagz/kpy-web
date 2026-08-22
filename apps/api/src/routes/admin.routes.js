'use strict';

/**
 * admin.routes.js — Admin ops uçları (§3).
 *
 * POST /api/v1/admin/demo/prepare-kpy-pilot
 *   Sentetik pilot demo verisini (DEMO-KPY-001) hazırlar. child_process/shell YOK;
 *   doğrudan demo-pilot.service kullanılır. Admin yetkisi + CSRF (global) + rate limit (global
 *   /api/v1) + idempotent (çift-tık güvenli). Response yalnız GÜVENLİ özet.
 *
 * Yetki: 'backups.manage' yalnız admin rolüne aittir (ops nitelikli). Ek olarak handler
 * içinde rol=admin doğrudan kontrol edilir (ikinci savunma).
 */

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const { preparePilotDemo } = require('../services/demo-pilot.service');

function createAdminRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  router.post(
    '/demo/prepare-kpy-pilot',
    requireAuth, requirePasswordChanged, requirePermission('backups.manage'),
    async (req, res, next) => {
      try {
        // İkinci savunma: yalnız admin.
        if (!req.user || req.user.role !== 'admin') {
          return res.status(403).json({ ok: false, error: 'Bu işlem için yetkiniz yok.' });
        }
        // Gövde kabul edilmez (yan etki yalnız sunucu tarafında belirlenir).
        const result = await preparePilotDemo(pool, { actor: { id: req.user.id, role: req.user.role } });
        if (!result.ok) {
          const code = result.reason || 'DEMO_PREPARE_FAILED';
          const msg = code === 'NO_ADMIN' ? 'Demo için aktif admin bulunamadı.' : 'Demo verisi hazırlanamadı.';
          return res.status(409).json({ ok: false, error: msg, code });
        }
        res.status(200).json({ ok: true, summary: result.summary });
      } catch (err) { next(err); }
    }
  );

  return router;
}

module.exports = createAdminRouter;
