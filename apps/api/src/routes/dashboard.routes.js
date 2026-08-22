'use strict';

/**
 * dashboard.routes.js — Yönetici portföy kokpiti uçları (Faz C).
 *
 * GET /api/v1/dashboard/portfolio
 *   Tüm portföyün tek çağrılık özeti (totals, olgunluk dağılımı, firma bazlı portföy,
 *   onay bekleyen raporlar, uyarılar). Salt-okunur. Yetki: 'assessments.view'
 *   (tüm roller okuyabilir; içerik firma/değerlendirme görünürlüğüyle sınırlıdır).
 */

const { Router } = require('express');
const { createRequireAuth } = require('../middleware/requireAuth');
const requirePasswordChanged = require('../middleware/requirePasswordChanged');
const requirePermission = require('../middleware/requirePermission');
const { getPortfolioOverview } = require('../services/portfolio-overview.service');

function createDashboardRouter(pool) {
  const router = Router();
  const requireAuth = createRequireAuth(pool);

  router.get(
    '/portfolio',
    requireAuth, requirePasswordChanged, requirePermission('assessments.view'),
    async (req, res, next) => {
      try {
        const result = await getPortfolioOverview(
          { id: req.user.id, role: req.user.role },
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

module.exports = createDashboardRouter;
