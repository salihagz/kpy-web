'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');
const session = require('express-session');
const supertest = require('supertest');

const { runMigrations } = require('../src/database/migration-runner');
const createApp = require('../src/app');
const createAuthRouter = require('../src/routes/auth.routes');
const createAssessmentsRouter = require('../src/routes/assessments.routes');
const { createAssessment, upsertScore, archiveAssessment } = require('../src/services/assessment.service');
const { calculateAssessmentSummary } = require('../src/services/assessment-calculation.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// Ortamda (.env) canlı AI kimlik bilgisi bulunsa bile, gerçek factory'yi kullanan API
// testleri AĞ ÇAĞRISI YAPMAMALIDIR. AI env değişkenlerini geçici temizler → anthropic
// yapılandırması eksik kalır ve rota güvenli 400 döner. --test-concurrency=1 ile güvenli.
async function withoutAiCredentials(fn) {
  const saved = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODEL: process.env.AI_MODEL,
  };
  delete process.env.AI_PROVIDER;
  delete process.env.AI_API_KEY;
  delete process.env.AI_MODEL;
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

// ── izole test şeması ──────────────────────────────────────────────────────────
class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
  async connect() {
    const client = await this._pool.connect();
    await client.query(`SET search_path TO "${this._schema}"`);
    return client;
  }
  async query(text, params) {
    const client = await this._pool.connect();
    try {
      await client.query(`SET search_path TO "${this._schema}"`);
      return await client.query(text, params);
    } finally { client.release(); }
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_aira_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    return await fn({ pool, schemaName });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

function createTestApp(pool, opts = {}) {
  const sess = session({
    secret: 'test-secret-key-32-characters-min',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false },
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    assessmentsRouter: createAssessmentsRouter(pool),
    csrf: opts.csrf === true,
    csrfTokenBytes: 32,
  });
}

async function seedUser(pool, role = 'admin') {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm,
       role, is_active, must_change_password)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', $5, true, false)`,
    [id, 'u_' + id.slice(0, 8), hash, salt, role]
  );
  return { id, role, username: 'u_' + id.slice(0, 8), password: 'TestParola123!' };
}

async function loginAs(app, user) {
  const agent = supertest.agent(app);
  await agent.post('/api/v1/auth/login').send({ username: user.username, password: user.password });
  return agent;
}

async function getToken(agent) {
  const res = await agent.get('/api/v1/security/csrf-token');
  return res.body && res.body.data && res.body.data.csrfToken;
}

// CSRF'li app için: token al → login (header) → rotate sonrası taze token al.
async function loginSecure(app, user) {
  const agent = supertest.agent(app);
  const t1 = await getToken(agent);
  await agent.post('/api/v1/auth/login').set('X-CSRF-Token', t1).send({ username: user.username, password: user.password });
  const token = await getToken(agent);
  return { agent, token };
}

async function seedCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies
       (id, company_code, company_name, sector, sub_sector, employee_count,
        ownership_type, country, city, website, created_by, updated_by)
     VALUES ($1, $2, 'Firma A.Ş.', 'Teknoloji', 'Yazılım', 100, 'private', 'Türkiye', 'İstanbul', 'https://ornek.com', $3, $3)`,
    [id, 'CO' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]
  );
  return id;
}

const TWO_DIMS = [
  { code: 'A', weight: 0.5, criteria: ['A1', 'A2'] },
  { code: 'B', weight: 0.5, criteria: ['B1', 'B2'] },
];

async function seedTemplate(pool) {
  const templateId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'KPY Özel', 1, true)`,
    [templateId, 'CT' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  const critIdByCode = {};
  let dOrder = 0;
  for (const d of TWO_DIMS) {
    const dimId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight, display_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, true)`,
      [dimId, templateId, d.code, 'Boyut ' + d.code, d.weight, dOrder++]
    );
    let cOrder = 0;
    for (const c of d.criteria) {
      const critId = crypto.randomUUID();
      critIdByCode[c] = critId;
      await pool.query(
        `INSERT INTO assessment_criteria
           (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order, is_active)
         VALUES ($1, $2, $3, $4, 'scale', 1, 5, 1, $5, true)`,
        [critId, dimId, c, 'Kriter ' + c, cOrder++]
      );
    }
  }
  return { templateId, critIdByCode };
}

async function setupScored(pool, actor, opts = {}) {
  const companyId = await seedCompany(pool, actor.id);
  const tpl = await seedTemplate(pool);
  const created = await createAssessment(
    { companyId, templateId: tpl.templateId, assessmentStatus: 'in_progress' }, actor, pool
  );
  const assessmentId = created.id;
  if (opts.noScore) return { assessmentId, tpl };
  const scores = { A1: 5, A2: 5, B1: 2, B2: 2 };
  for (const [code, val] of Object.entries(scores)) {
    await upsertScore(assessmentId, { criterionId: tpl.critIdByCode[code], numericScore: val }, actor, pool);
  }
  if (!opts.noSummary) await calculateAssessmentSummary(assessmentId, actor, pool);
  return { assessmentId, tpl };
}

const BASE = '/api/v1/assessments';

// Response gövdesinde asla bulunmaması gereken hassas izler.
function assertNoSecrets(res) {
  const s = JSON.stringify(res.body || {});
  const low = s.toLowerCase();
  for (const bad of ['sk-', 'session_secret', 'database_url', 'password_hash', '"apikey"', 'api_key']) {
    assert.ok(!low.includes(bad.toLowerCase()), `hassas iz sızdı: ${bad}`);
  }
  // stack trace izi (dosya:satır) olmamalı
  assert.ok(!/\.js:\d+:\d+/.test(s), 'stack izi sızdı');
}

// ══════════════════════════════════════════════════════════════════════════════

test('67. Generate 201 (admin) + default provider/prompt', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(res.status, 201);
    assert.equal(res.body.report.status, 'review');
    assert.equal(res.body.report.provider, 'mock');            // 68
    assert.equal(res.body.report.promptVersion, 'kpy-report-v1'); // 69
    assert.equal(res.body.report.version, 1);
  });
});

test('70. Request apiKey → 400 reddi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({ apiKey: 'sk-secret' });
    assert.equal(res.status, 400);
    const cnt = await pool.query('SELECT COUNT(*)::int AS c FROM ai_assessment_reports WHERE assessment_id=$1', [assessmentId]);
    assert.equal(cnt.rows[0].c, 0, 'reddedilen istek kayıt oluşturmamalı');
  });
});

test('71. Request modelName → 400 reddi', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({ modelName: 'gpt-4' });
    assert.equal(res.status, 400);
  });
});

test('72-75. List/Latest/Detail 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const reportId = gen.body.report.id;

    const list = await agent.get(`${BASE}/${assessmentId}/ai-reports`);
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 1);

    const latest = await agent.get(`${BASE}/${assessmentId}/ai-reports/latest`);
    assert.equal(latest.status, 200);
    assert.equal(latest.body.report.id, reportId);

    const detail = await agent.get(`${BASE}/${assessmentId}/ai-reports/${reportId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.report.id, reportId);
  });
});

test('74b. Latest yoksa 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.get(`${BASE}/${assessmentId}/ai-reports/latest`);
    assert.equal(res.status, 404);
  });
});

test('76-77. Edit 200 + Approve 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const report = gen.body.report;

    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Düzenlenmiş özet.';
    const put = await agent.put(`${BASE}/${assessmentId}/ai-reports/${report.id}`).send({ output: edited });
    assert.equal(put.status, 200);
    assert.equal(put.body.report.output.executiveSummary, 'Düzenlenmiş özet.');

    const approve = await agent.post(`${BASE}/${assessmentId}/ai-reports/${report.id}/approve`).send({});
    assert.equal(approve.status, 200);
    assert.equal(approve.body.report.status, 'approved');
  });
});

test('78. Invalid assessment UUID → 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get(`${BASE}/not-a-uuid/ai-reports`);
    assert.equal(res.status, 400);
  });
});

test('79. Invalid report UUID → 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.get(`${BASE}/${assessmentId}/ai-reports/not-a-uuid`);
    assert.equal(res.status, 400);
  });
});

test('80-81. Viewer list/detail 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    const adminAgent = await loginAs(app, admin);
    const gen = await adminAgent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const reportId = gen.body.report.id;

    const viewerAgent = await loginAs(app, viewer);
    assert.equal((await viewerAgent.get(`${BASE}/${assessmentId}/ai-reports`)).status, 200);
    assert.equal((await viewerAgent.get(`${BASE}/${assessmentId}/ai-reports/${reportId}`)).status, 200);
  });
});

test('82-84. Viewer generate/edit/approve → 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    const adminAgent = await loginAs(app, admin);
    const gen = await adminAgent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const reportId = gen.body.report.id;

    const viewerAgent = await loginAs(app, viewer);
    assert.equal((await viewerAgent.post(`${BASE}/${assessmentId}/ai-reports`).send({})).status, 403);
    assert.equal((await viewerAgent.put(`${BASE}/${assessmentId}/ai-reports/${reportId}`).send({ output: gen.body.report.output })).status, 403);
    assert.equal((await viewerAgent.post(`${BASE}/${assessmentId}/ai-reports/${reportId}/approve`).send({})).status, 403);
  });
});

test('85-87. Field expert generate/edit OK, approve 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const fe = await seedUser(pool, 'field_expert');
    const { assessmentId } = await setupScored(pool, fe);
    const agent = await loginAs(app, fe);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(gen.status, 201);
    const report = gen.body.report;

    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'FE düzenlemesi.';
    assert.equal((await agent.put(`${BASE}/${assessmentId}/ai-reports/${report.id}`).send({ output: edited })).status, 200);
    assert.equal((await agent.post(`${BASE}/${assessmentId}/ai-reports/${report.id}/approve`).send({})).status, 403);
  });
});

test('91. Archived generate → 409', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    await archiveAssessment(assessmentId, admin, pool);
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(res.status, 409);
  });
});

test('92. Summary yok generate → 409', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin, { noSummary: true });
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(res.status, 409);
  });
});

test('93. Score yok generate → 409', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin, { noScore: true });
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(res.status, 409);
  });
});

test('94. Provider kullanılamıyor → güvenli 400 (stack/secret yok)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    // Yapılandırması eksik anthropic sağlayıcısı → AĞ ÇAĞRISI YAPILMADAN güvenli 400.
    const res = await withoutAiCredentials(() =>
      agent.post(`${BASE}/${assessmentId}/ai-reports`).send({ provider: 'anthropic' }));
    assert.equal(res.status, 400);
    assertNoSecrets(res);
  });
});

test('95. Validation error güvenli (edit bad output → 422)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const res = await agent.put(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}`).send({ output: { schemaVersion: 'x' } });
    assert.equal(res.status, 422);
    assertNoSecrets(res);
  });
});

test('96-101. Detail response snapshot/secret sızdırmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const detail = await agent.get(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}`);
    assertNoSecrets(detail);
    const r = detail.body.report;
    assert.ok(!('inputSnapshot' in r) && !('input_snapshot' in r), 'input snapshot sızmamalı'); // 100
    assert.ok(!('comparisonSnapshot' in r) && !('comparison_snapshot' in r), 'comparison snapshot sızmamalı'); // 101
    const s = JSON.stringify(detail.body);
    assert.ok(!s.includes('DATABASE_URL'), 'DATABASE_URL yok'); // 97
    assert.ok(!s.includes('SESSION_SECRET') && !s.includes('session_secret'), 'SESSION_SECRET yok'); // 98
  });
});

test('102. latest route sırası doğru (reportId olarak yorumlanmaz)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const res = await agent.get(`${BASE}/${assessmentId}/ai-reports/latest`);
    assert.equal(res.status, 200); // 'latest' UUID değil ama 400 değil → doğru route eşleşti
    assert.ok(res.body.report);
  });
});

test('103. Assessment/report mismatch → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const s1 = await setupScored(pool, admin);
    const s2 = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${s1.assessmentId}/ai-reports`).send({});
    const res = await agent.get(`${BASE}/${s2.assessmentId}/ai-reports/${gen.body.report.id}`);
    assert.equal(res.status, 404);
  });
});

test('104. Generate CSRF token olmadan 403, token ile 201', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, { csrf: true });
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const { agent, token } = await loginSecure(app, admin);
    const noToken = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(noToken.status, 403);
    const withToken = await agent.post(`${BASE}/${assessmentId}/ai-reports`).set('X-CSRF-Token', token).send({});
    assert.equal(withToken.status, 201);
  });
});

test('105. Edit CSRF gerekir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, { csrf: true });
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const { agent, token } = await loginSecure(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).set('X-CSRF-Token', token).send({});
    const report = gen.body.report;
    const noToken = await agent.put(`${BASE}/${assessmentId}/ai-reports/${report.id}`).send({ output: report.output });
    assert.equal(noToken.status, 403);
  });
});

test('106. Approve CSRF gerekir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, { csrf: true });
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const { agent, token } = await loginSecure(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).set('X-CSRF-Token', token).send({});
    const noToken = await agent.post(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}/approve`).send({});
    assert.equal(noToken.status, 403);
  });
});

test('107. GET CSRF istemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, { csrf: true });
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const { agent } = await loginSecure(app, admin);
    const res = await agent.get(`${BASE}/${assessmentId}/ai-reports`);
    assert.equal(res.status, 200);
  });
});

test('108-110. Generate/Edit/Approve audit yazılır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const report = gen.body.report;
    const edited = JSON.parse(JSON.stringify(report.output));
    edited.executiveSummary = 'Audit özet.';
    await agent.put(`${BASE}/${assessmentId}/ai-reports/${report.id}`).send({ output: edited });
    await agent.post(`${BASE}/${assessmentId}/ai-reports/${report.id}/approve`).send({});

    const actions = await pool.query(
      "SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY action", [report.id]
    );
    const set = new Set(actions.rows.map((r) => r.action));
    assert.ok(set.has('AI_REPORT_GENERATED'));
    assert.ok(set.has('AI_REPORT_EDITED'));
    assert.ok(set.has('AI_REPORT_APPROVED'));
  });
});

test('111. Oturumsuz erişim 401', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const res = await supertest(app).get(`${BASE}/${assessmentId}/ai-reports`);
    assert.equal(res.status, 401);
  });
});

test('112. KPY_DEFAULT seed AI-rapor akışından etkilenmez (tekil ve değişmez)', { skip: SKIP_NO_DB }, async () => {
  const { seedKpyDefaultTemplate } = require('../../../database/seeds/seed_kpy_default_template');
  await withTestSchema(async ({ pool }) => {
    // İzole şemaya resmi KPY şablonunu tohumla.
    await seedKpyDefaultTemplate(pool);
    const before = await pool.query(
      "SELECT id, template_code, version, updated_at FROM assessment_templates WHERE template_code = 'KPY_DEFAULT'"
    );
    assert.equal(before.rows.length, 1, 'KPY_DEFAULT tekil olmalı');

    // AI-rapor akışı AYRI bir özel şablon/assessment üzerinde çalışır.
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(gen.status, 201);
    await agent.post(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}/approve`).send({});

    // Resmi seed satırı DEĞİŞMEDEN durmalı (silinme/değişme/yeniden tohumlama yok).
    const after = await pool.query(
      "SELECT id, template_code, version, updated_at FROM assessment_templates WHERE template_code = 'KPY_DEFAULT'"
    );
    assert.equal(after.rows.length, 1, 'KPY_DEFAULT hâlâ tekil olmalı');
    assert.equal(after.rows[0].id, before.rows[0].id);
    assert.deepEqual(after.rows[0].updated_at, before.rows[0].updated_at, 'seed satırı değişmemeli');
  });
});

// ── ek API kenar durumları ─────────────────────────────────────────────────────

test('113. List boş → 200 total 0', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.get(`${BASE}/${assessmentId}/ai-reports`);
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 0);
    assert.deepEqual(res.body.items, []);
  });
});

test('114. Detail var olmayan rapor → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.get(`${BASE}/${assessmentId}/ai-reports/${crypto.randomUUID()}`);
    assert.equal(res.status, 404);
  });
});

test('115. Edit var olmayan rapor → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.put(`${BASE}/${assessmentId}/ai-reports/${crypto.randomUUID()}`).send({ output: { a: 1 } });
    assert.equal(res.status, 404);
  });
});

test('116. Approve var olmayan rapor → 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports/${crypto.randomUUID()}/approve`).send({});
    assert.equal(res.status, 404);
  });
});

test('117. Edit body output içermezse → 422', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const res = await agent.put(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}`).send({});
    assert.equal(res.status, 422);
  });
});

test('118. Generate ikinci istek → version 2 (API)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const r2 = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(r2.body.report.version, 2);
  });
});

test('119. Custom promptVersion body ile geçer', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({ promptVersion: 'kpy-report-vX' });
    assert.equal(res.status, 201);
    assert.equal(res.body.report.promptVersion, 'kpy-report-vX');
  });
});

test('120. Viewer latest 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const { assessmentId } = await setupScored(pool, admin);
    const adminAgent = await loginAs(app, admin);
    await adminAgent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const viewerAgent = await loginAs(app, viewer);
    assert.equal((await viewerAgent.get(`${BASE}/${assessmentId}/ai-reports/latest`)).status, 200);
  });
});

test('121. Field expert list/detail 200', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const fe = await seedUser(pool, 'field_expert');
    const { assessmentId } = await setupScored(pool, fe);
    const agent = await loginAs(app, fe);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal((await agent.get(`${BASE}/${assessmentId}/ai-reports`)).status, 200);
    assert.equal((await agent.get(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}`)).status, 200);
  });
});

test('122. Approve sonrası detail approved gösterir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    const gen = await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    await agent.post(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}/approve`).send({});
    const detail = await agent.get(`${BASE}/${assessmentId}/ai-reports/${gen.body.report.id}`);
    assert.equal(detail.body.report.status, 'approved');
    assert.ok(detail.body.report.approvedBy);
  });
});

test('123. Edit invalid report UUID → 400 (approve invalid assessment UUID → 400)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    assert.equal((await agent.put(`${BASE}/${assessmentId}/ai-reports/bad`).send({ output: {} })).status, 400);
    assert.equal((await agent.post(`${BASE}/not-a-uuid/ai-reports/${crypto.randomUUID()}/approve`).send({})).status, 400);
  });
});

test('124. CSRF yanlış token → 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool, { csrf: true });
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const { agent } = await loginSecure(app, admin);
    const res = await agent.post(`${BASE}/${assessmentId}/ai-reports`).set('X-CSRF-Token', 'yanlis').send({});
    assert.equal(res.status, 403);
  });
});

test('125. List item beklenen alanları taşır, tam output taşımaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const agent = await loginAs(app, admin);
    await agent.post(`${BASE}/${assessmentId}/ai-reports`).send({});
    const list = await agent.get(`${BASE}/${assessmentId}/ai-reports`);
    const item = list.body.items[0];
    for (const k of ['id', 'assessmentId', 'version', 'status', 'provider', 'modelName', 'promptVersion',
      'confidenceLevel', 'generatedAt', 'generatedBy', 'createdAt', 'updatedAt', 'hasEditedOutput']) {
      assert.ok(k in item, `${k} eksik`);
    }
    assert.ok(!('output' in item) && !('originalOutput' in item));
  });
});

test('126. Oturumsuz generate → 401', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const { assessmentId } = await setupScored(pool, admin);
    const res = await supertest(app).post(`${BASE}/${assessmentId}/ai-reports`).send({});
    assert.equal(res.status, 401);
  });
});
