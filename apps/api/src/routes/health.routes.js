'use strict';

const { Router } = require('express');

function createHealthRouter(pool) {
  const router = Router();

  router.get('/', async (req, res) => {
    try {
      await pool.healthCheck();
      res.json({
        ok: true,
        service: 'kpy-api',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        ok: false,
        service: 'kpy-api',
        database: 'disconnected',
      });
    }
  });

  return router;
}

module.exports = createHealthRouter;
