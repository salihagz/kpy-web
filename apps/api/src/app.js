'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const createHealthRouter = require('./routes/health.routes');
const errorHandler = require('./middleware/errorHandler');
const { createCsrfProtection, ensureToken } = require('./middleware/csrf');

const WEB_PUBLIC = path.resolve(__dirname, '..', '..', 'web', 'public');
const INDEX_HTML = path.join(WEB_PUBLIC, 'index.html');
const NOT_FOUND_HTML = path.join(WEB_PUBLIC, '404.html');
const webPublicExists = fs.existsSync(WEB_PUBLIC);

function createApp(pool, options = {}) {
  const { session, authRouter, extraRoutes } = options;
  const app = express();

  // 0. Trust proxy — reverse proxy arkasında secure cookie ve doğru istemci IP'si için.
  if (options.trustProxy !== undefined) {
    app.set('trust proxy', options.trustProxy);
  }

  // 1. Request ID
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });

  // 2. Security headers
  app.use(helmet());

  // 3. CORS
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
  );

  // 4. Body parser
  app.use(express.json({ limit: '1mb' }));

  // 5. Session (optional — skip in unit/health tests)
  if (session) {
    app.use(session);
  }

  // 5a. Rate limiting (opt-in — server enables; unit tests omit to stay deterministic)
  if (options.rateLimiters) {
    const rl = options.rateLimiters;
    if (rl.general) app.use('/api/v1', rl.general);
    if (rl.auth) {
      app.use(
        ['/api/v1/auth/login', '/api/v1/auth/bootstrap', '/api/v1/auth/change-password'],
        rl.auth,
      );
    }
    if (rl.mutation) {
      app.use(
        [
          '/api/v1/users', '/api/v1/companies', '/api/v1/visits', '/api/v1/assessments',
          '/api/v1/assessment-templates', '/api/v1/assessment-dimensions', '/api/v1/assessment-criteria',
          '/api/v1/admin',
        ],
        rl.mutation,
      );
    }
  }

  // 5b. CSRF protection (opt-in). Token endpoint is a safe GET and is bypassed by the
  //     middleware; unsafe methods must carry a matching X-CSRF-Token header.
  if (options.csrf) {
    const tokenBytes = options.csrfTokenBytes || 32;

    app.get('/api/v1/security/csrf-token', (req, res) => {
      const token = ensureToken(req, tokenBytes);
      if (!token) {
        return res.status(500).json({
          success: false,
          error: { code: 'SESSION_UNAVAILABLE', message: 'Oturum başlatılamadı.' },
        });
      }
      res.json({ success: true, data: { csrfToken: token } });
    });

    app.use(
      createCsrfProtection({
        bypassPrefixes: ['/api/v1/health', '/api/v1/security/csrf-token'],
      }),
    );
  }

  // 6. Routes
  app.use('/api/v1/health', createHealthRouter(pool));

  if (authRouter) {
    app.use('/api/v1/auth', authRouter);
  }

  if (options.usersRouter) {
    app.use('/api/v1/users', options.usersRouter);
  }

  if (options.companiesRouter) {
    app.use('/api/v1/companies', options.companiesRouter);
  }

  if (options.visitsRouter) {
    app.use('/api/v1/visits', options.visitsRouter);
  }

  if (options.assessmentsRouter) {
    app.use('/api/v1/assessments', options.assessmentsRouter);
  }

  if (options.assessmentTemplatesRouter) {
    app.use('/api/v1/assessment-templates', options.assessmentTemplatesRouter);
  }

  if (options.assessmentDimensionsRouter) {
    app.use('/api/v1/assessment-dimensions', options.assessmentDimensionsRouter);
  }

  if (options.assessmentCriteriaRouter) {
    app.use('/api/v1/assessment-criteria', options.assessmentCriteriaRouter);
  }

  if (options.adminRouter) {
    app.use('/api/v1/admin', options.adminRouter);
  }

  if (options.dashboardRouter) {
    app.use('/api/v1/dashboard', options.dashboardRouter);
  }

  if (options.portalRouter) {
    app.use('/api/v1/portal', options.portalRouter);
  }

  // 7. Test-only extra routes (injected in integration tests)
  if (extraRoutes) {
    extraRoutes(app);
  }

  // 8. Static frontend serving (after all API routes)
  if (webPublicExists && !options.skipStatic) {
    app.use(express.static(WEB_PUBLIC, { index: false }));

    // SPA fallback — GET requests not under /api/, skip only if Accept explicitly excludes HTML
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      if (req.path.startsWith('/api/')) return next();
      const accept = req.headers.accept || '';
      if (accept && !accept.includes('text/html') && !accept.includes('*/*')) return next();
      const ext = path.extname(req.path);
      if (ext && ext !== '.html') return next();
      if (fs.existsSync(INDEX_HTML)) return res.sendFile(INDEX_HTML);
      next();
    });
  }

  // 9. 404 — JSON for API, HTML for others
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    if (webPublicExists && fs.existsSync(NOT_FOUND_HTML)) {
      return res.status(404).sendFile(NOT_FOUND_HTML);
    }
    res.status(404).json({ ok: false, error: 'Not found' });
  });

  // 10. Central error handler
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
