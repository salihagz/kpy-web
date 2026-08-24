'use strict';

require('dotenv').config();

const http = require('node:http');
const env = require('./config/env');
const pool = require('./database/pool');
const createApp = require('./app');
const { createSessionMiddleware, createSessionStore } = require('./auth/session');
const { createRateLimiters } = require('./middleware/rate-limit');
const createAuthRouter = require('./routes/auth.routes');
const createUsersRouter = require('./routes/users.routes');
const createCompaniesRouter = require('./routes/companies.routes');
const createVisitsRouter = require('./routes/visits.routes');
const createAssessmentsRouter = require('./routes/assessments.routes');
const {
  createAssessmentTemplatesRouter,
  createAssessmentDimensionsRouter,
  createAssessmentCriteriaRouter,
} = require('./routes/assessment-templates.routes');
const createAdminRouter = require('./routes/admin.routes');
const createDashboardRouter = require('./routes/dashboard.routes');
const createPortalRouter = require('./routes/portal.routes');

async function start() {
  env.validateEnv();

  console.log('[server] Checking PostgreSQL connection...');
  try {
    await pool.healthCheck();
    console.log('[server] PostgreSQL connected.');
  } catch (err) {
    console.error('[server] Cannot connect to PostgreSQL:', err.message);
    process.exit(1);
  }

  const sessionStore = createSessionStore({
    storeType: env.SESSION_STORE,
    pgPool: env.SESSION_STORE === 'postgres' ? pool.getPool() : null,
    ttlMinutes: env.SESSION_TTL_MINUTES,
  });

  const sessionMiddleware = createSessionMiddleware({
    store: sessionStore,
    secret: env.SESSION_SECRET,
    cookieName: env.SESSION_COOKIE_NAME,
    ttlMinutes: env.SESSION_TTL_MINUTES,
    isProduction: env.isProduction(),
  });

  const rateLimiters = createRateLimiters({
    windowMinutes: env.RATE_LIMIT_WINDOW_MINUTES,
    generalMax: env.RATE_LIMIT_GENERAL_MAX,
    authMax: env.RATE_LIMIT_AUTH_MAX,
    mutationMax: env.RATE_LIMIT_MUTATION_MAX,
  });

  const authRouter = createAuthRouter(pool, { cookieName: env.SESSION_COOKIE_NAME });
  const usersRouter = createUsersRouter(pool);
  const companiesRouter = createCompaniesRouter(pool);
  const visitsRouter = createVisitsRouter(pool);
  const assessmentsRouter = createAssessmentsRouter(pool);
  const assessmentTemplatesRouter = createAssessmentTemplatesRouter(pool);
  const assessmentDimensionsRouter = createAssessmentDimensionsRouter(pool);
  const assessmentCriteriaRouter = createAssessmentCriteriaRouter(pool);
  const adminRouter = createAdminRouter(pool);
  const dashboardRouter = createDashboardRouter(pool);
  const portalRouter = createPortalRouter(pool);

  const app = createApp(pool, {
    session: sessionMiddleware,
    authRouter,
    usersRouter,
    companiesRouter,
    visitsRouter,
    assessmentsRouter,
    assessmentTemplatesRouter,
    assessmentDimensionsRouter,
    assessmentCriteriaRouter,
    adminRouter,
    dashboardRouter,
    portalRouter,
    rateLimiters,
    csrf: true,
    csrfTokenBytes: env.CSRF_TOKEN_BYTES,
    trustProxy: env.TRUST_PROXY,
  });

  console.log(
    `[server] Security: CSRF on, rate limiting on, session store = ${env.SESSION_STORE}, trust proxy = ${env.TRUST_PROXY}`,
  );
  const server = http.createServer(app);

  server.listen(env.PORT, () => {
    console.log(`[server] Listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  function shutdown(signal) {
    console.log(`\n[server] ${signal} received. Shutting down...`);
    server.close(async () => {
      console.log('[server] HTTP server closed.');
      await pool.closePool();
      console.log('[server] PostgreSQL pool closed.');
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] Fatal error during startup:', err.message);
  process.exit(1);
});
