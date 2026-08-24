'use strict';

/**
 * portal.routes.js — Firma portalı uçları (Faz D).
 *
 * GET /api/v1/portal/overview
 *   Oturumdaki firma kullanıcısının KENDİ firmasının özeti + onaylı AI raporu.
 *   Yetki: 'portal.view' (yalnız company_user rolünde). Veri izolasyonu portal
 *   servisinde actor.companyId ile sağlanır; istek gövdesi/parametresi firma seçemez.
 */

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const { getMyPortalOverview } = require('../services/portal.service');

function createPortalRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  router.get(
    '/overview',
    requireAuth, requirePasswordChanged, requirePermission('portal.view'),
    async (req, res, next) => {
      try {
        const result = await getMyPortalOverview(
          { id: req.user.id, role: req.user.role, companyId: req.user.companyId },
          { pool }
        );
        if (!result.ok) {
          return res.status(result.status || 500).json({ ok: false, error: result.error, code: result.code });
        }
        res.json(result);
      } catch (err) { next(err); }
    }
  );

  return router;
}

module.exports = createPortalRouter;
