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
const createUsersRouter = require('../src/routes/users.routes');
const createCompaniesRouter = require('../src/routes/companies.routes');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// ── SchemaPool ───────────────────────────────────────────────────────────────

class SchemaPool {
  constructor(basePool, schemaName) {
    this._pool = basePool;
    this._schema = schemaName;
  }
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
    } finally {
      client.release();
    }
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_cap_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

function createTestApp(pool) {
  const sess = session({
    secret: 'test-secret-key-32-characters-min',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false },
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    usersRouter: createUsersRouter(pool),
    companiesRouter: createCompaniesRouter(pool),
  });
}

async function seedUser(pool, role = 'admin', mustChangePassword = false) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm,
       role, is_active, must_change_password)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', $5, true, $6)`,
    [id, 'u_' + id.slice(0, 8), hash, salt, role, mustChangePassword]
  );
  return { id, role, username: 'u_' + id.slice(0, 8), password: 'TestParola123!' };
}

async function loginAs(app, user) {
  const agent = supertest.agent(app);
  await agent.post('/api/v1/auth/login').send({ username: user.username, password: user.password });
  return agent;
}

async function seedCompany(pool, actorId, overrides = {}) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const code = overrides.companyCode || ('API' + suffix);
  const id = overrides.id || crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6)`,
    [id, code, overrides.companyName || 'API Test Firma', overrides.sector || 'Teknoloji', overrides.isArchived || false, actorId]
  );
  return { id, companyCode: code };
}

// ── GET /api/v1/companies ────────────────────────────────────────────────────

test('230. GET /companies oturumsuz 401 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const res = await supertest(app).get('/api/v1/companies');
    assert.equal(res.status, 401);
    assert.equal(res.body.ok, false);
  });
});

test('231. GET /companies viewer erişebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const viewer = await seedUser(pool, 'viewer');
    const agent = await loginAs(app, viewer);
    const res = await agent.get('/api/v1/companies');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.ok(Array.isArray(res.body.items));
  });
});

test('232. GET /companies admin erişebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('233. GET /companies arşivli firma varsayılan listede görünmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies');
    assert.equal(res.status, 200);
    const found = res.body.items.find(c => c.id === comp.id);
    assert.equal(found, undefined);
  });
});

test('234. GET /companies includeArchived=true admin için çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies?includeArchived=true');
    assert.equal(res.status, 200);
    const found = res.body.items.find(c => c.id === comp.id);
    assert.ok(found);
  });
});

test('235. GET /companies search parametresi ILIKE ile çalışır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    await seedCompany(pool, admin.id, { companyName: 'Benzersiz Arama Firması', companyCode: 'SRCTEST' });
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies?search=SRCTEST');
    assert.equal(res.status, 200);
    assert.ok(res.body.items.some(c => c.companyCode === 'SRCTEST'));
  });
});

test('236. GET /companies geçersiz filtre 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies?includeArchived=evet');
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
  });
});

test('237. GET /companies mustChangePassword kullanıcı 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin', true);
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies');
    assert.equal(res.status, 403);
  });
});

// ── GET /api/v1/companies/:id ────────────────────────────────────────────────

test('238. GET /companies/:id viewer aktif firma görebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, viewer);
    const res = await agent.get('/api/v1/companies/' + comp.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.company.id, comp.id);
  });
});

test('239. GET /companies/:id olmayan firma 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies/' + crypto.randomUUID());
    assert.equal(res.status, 404);
    assert.equal(res.body.ok, false);
  });
});

test('240. GET /companies/:id geçersiz UUID 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies/not-a-uuid');
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
  });
});

test('241. GET /companies/:id arşivli firma viewer için 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    const agentViewer = await loginAs(app, viewer);
    const res = await agentViewer.get('/api/v1/companies/' + comp.id);
    assert.equal(res.status, 404);
  });
});

test('242. GET /companies/:id response DB teknik alanı içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies/' + comp.id);
    assert.equal(res.status, 200);
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'));
    assert.ok(!body.includes('password_salt'));
    assert.ok(res.body.company.companyCode);
  });
});

// ── POST /api/v1/companies ───────────────────────────────────────────────────

test('243. POST /companies admin firma oluşturabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'NEWCO1',
      companyName: 'Yeni Firma A.Ş.',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.ok, true);
    assert.ok(res.body.id);
  });
});

test('244. POST /companies field_expert firma oluşturabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const expert = await seedUser(pool, 'field_expert');
    const agent = await loginAs(app, expert);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'EXCO01',
      companyName: 'Expert Firma',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.ok, true);
  });
});

test('245. POST /companies viewer 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const viewer = await seedUser(pool, 'viewer');
    const agent = await loginAs(app, viewer);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'VWCO01',
      companyName: 'Viewer Firma',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
  });
});

test('246. POST /companies code normalize edilerek saklanır', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'norm-01',
      companyName: 'Normalize Firma',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 201);
    const dbRes = await pool.query('SELECT company_code FROM companies WHERE id = $1', [res.body.id]);
    assert.equal(dbRes.rows[0].company_code, 'NORM-01');
  });
});

test('247. POST /companies duplicate code (farklı case) 409 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    await agent.post('/api/v1/companies').send({ companyCode: 'DUPCO1', companyName: 'Firma 1', sector: 'Teknoloji' });
    const res = await agent.post('/api/v1/companies').send({ companyCode: 'dupco1', companyName: 'Firma 2', sector: 'Teknoloji' });
    assert.equal(res.status, 409);
    assert.equal(res.body.ok, false);
  });
});

test('248. POST /companies geçersiz data 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'A',  // çok kısa
      companyName: 'Test',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
  });
});

test('249. POST /companies is_archived false olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'NEWCO2',
      companyName: 'Yeni Firma 2',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 201);
    const dbRes = await pool.query('SELECT is_archived FROM companies WHERE id = $1', [res.body.id]);
    assert.equal(dbRes.rows[0].is_archived, false);
  });
});

test('250. POST /companies audit COMPANY_CREATED oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'AUDIT1',
      companyName: 'Audit Firma',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 201);
    const audit = await pool.query(
      "SELECT * FROM audit_logs WHERE entity_id = $1 AND action = 'COMPANY_CREATED'",
      [res.body.id]
    );
    assert.equal(audit.rows.length, 1);
  });
});

// ── PUT /api/v1/companies/:id ─────────────────────────────────────────────────

test('251. PUT /companies/:id admin güncelleyebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.put('/api/v1/companies/' + comp.id).send({ companyName: 'Yeni Ad' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('252. PUT /companies/:id field_expert güncelleyebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const expert = await seedUser(pool, 'field_expert');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, expert);
    const res = await agent.put('/api/v1/companies/' + comp.id).send({ sector: 'Finans' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});

test('253. PUT /companies/:id viewer 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, viewer);
    const res = await agent.put('/api/v1/companies/' + comp.id).send({ sector: 'Finans' });
    assert.equal(res.status, 403);
  });
});

test('254. PUT /companies/:id olmayan firma 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.put('/api/v1/companies/' + crypto.randomUUID()).send({ sector: 'Finans' });
    assert.equal(res.status, 404);
  });
});

test('255. PUT /companies/:id geçersiz UUID 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.put('/api/v1/companies/not-a-uuid').send({ sector: 'Finans' });
    assert.equal(res.status, 400);
  });
});

test('256. PUT /companies/:id boş update 400 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.put('/api/v1/companies/' + comp.id).send({});
    assert.equal(res.status, 400);
  });
});

test('257. PUT /companies/:id audit COMPANY_UPDATED oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    await agent.put('/api/v1/companies/' + comp.id).send({ sector: 'Sağlık' });
    const audit = await pool.query(
      "SELECT * FROM audit_logs WHERE entity_id = $1 AND action = 'COMPANY_UPDATED'",
      [comp.id]
    );
    assert.equal(audit.rows.length, 1);
  });
});

// ── POST /api/v1/companies/:id/archive ───────────────────────────────────────

test('258. POST /companies/:id/archive admin arşivleyebilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies/' + comp.id + '/archive');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    const dbRes = await pool.query('SELECT is_archived FROM companies WHERE id = $1', [comp.id]);
    assert.equal(dbRes.rows[0].is_archived, true);
  });
});

test('259. POST /companies/:id/archive field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const expert = await seedUser(pool, 'field_expert');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, expert);
    const res = await agent.post('/api/v1/companies/' + comp.id + '/archive');
    assert.equal(res.status, 403);
  });
});

test('260. POST /companies/:id/archive viewer 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, viewer);
    const res = await agent.post('/api/v1/companies/' + comp.id + '/archive');
    assert.equal(res.status, 403);
  });
});

test('261. POST /companies/:id/archive olmayan firma 404 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies/' + crypto.randomUUID() + '/archive');
    assert.equal(res.status, 404);
  });
});

test('262. POST /companies/:id/archive audit COMPANY_ARCHIVED oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    await agent.post('/api/v1/companies/' + comp.id + '/archive');
    const audit = await pool.query(
      "SELECT * FROM audit_logs WHERE entity_id = $1 AND action = 'COMPANY_ARCHIVED'",
      [comp.id]
    );
    assert.equal(audit.rows.length, 1);
  });
});

// ── POST /api/v1/companies/:id/restore ───────────────────────────────────────

test('263. POST /companies/:id/restore admin geri alabilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies/' + comp.id + '/restore');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    const dbRes = await pool.query('SELECT is_archived FROM companies WHERE id = $1', [comp.id]);
    assert.equal(dbRes.rows[0].is_archived, false);
  });
});

test('264. POST /companies/:id/restore field_expert 403 döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const expert = await seedUser(pool, 'field_expert');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    const agent = await loginAs(app, expert);
    const res = await agent.post('/api/v1/companies/' + comp.id + '/restore');
    assert.equal(res.status, 403);
  });
});

test('265. POST /companies/:id/restore audit COMPANY_RESTORED oluşur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    const agent = await loginAs(app, admin);
    await agent.post('/api/v1/companies/' + comp.id + '/restore');
    const audit = await pool.query(
      "SELECT * FROM audit_logs WHERE entity_id = $1 AND action = 'COMPANY_RESTORED'",
      [comp.id]
    );
    assert.equal(audit.rows.length, 1);
  });
});

test('266. POST /companies/:id/restore archived_by NULL olur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id, { isArchived: true });
    await pool.query('UPDATE companies SET archived_by = $1 WHERE id = $2', [admin.id, comp.id]);
    const agent = await loginAs(app, admin);
    await agent.post('/api/v1/companies/' + comp.id + '/restore');
    const dbRes = await pool.query('SELECT archived_by, archived_at FROM companies WHERE id = $1', [comp.id]);
    assert.equal(dbRes.rows[0].archived_by, null);
    assert.equal(dbRes.rows[0].archived_at, null);
  });
});
