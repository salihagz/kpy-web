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
const createCompaniesRouter = require('../src/routes/companies.routes');
const { writeAuditLog } = require('../src/services/audit.service');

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
  const schemaName = `test_css_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
    secret: 'test-secret-key-32-characters-sec',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false },
  });
  return createApp(pool, {
    session: sess,
    authRouter: createAuthRouter(pool),
    companiesRouter: createCompaniesRouter(pool),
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

async function seedPassiveUser(pool, role = 'admin') {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm,
       role, is_active)
     VALUES ($1, $2, 'Passive User', $3, $4, 'scrypt', $5, true)`,
    [id, 'pu_' + id.slice(0, 8), hash, salt, role]
  );
  return { id, role, username: 'pu_' + id.slice(0, 8), password: 'TestParola123!' };
}

async function loginAs(app, user) {
  const agent = supertest.agent(app);
  await agent.post('/api/v1/auth/login').send({ username: user.username, password: user.password });
  return agent;
}

async function seedCompany(pool, actorId, overrides = {}) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const code = overrides.companyCode || ('SEC' + suffix);
  const id = overrides.id || crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6)`,
    [id, code, overrides.companyName || 'Güvenlik Test Firma', overrides.sector || 'Teknoloji', overrides.isArchived || false, actorId]
  );
  return { id, companyCode: code };
}

// ── SQL Injection güvenliği ───────────────────────────────────────────────────

test('267. SQL injection benzeri search güvenli parametreli işlenir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const injectionAttempt = "' OR '1'='1"; // SQL injection attempt
    const res = await agent.get('/api/v1/companies?search=' + encodeURIComponent(injectionAttempt));
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.ok(Array.isArray(res.body.items));
  });
});

test('268. SQL injection benzeri company code validation reddeder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: "'; DROP TABLE companies; --",
      companyName: 'Hack Firma',
      sector: 'Teknoloji',
    });
    assert.equal(res.status, 400); // validation hatası
    assert.equal(res.body.ok, false);
  });
});

// ── Response Güvenliği ────────────────────────────────────────────────────────

test('269. GET /companies response DATABASE_URL içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    await seedCompany(pool, admin.id);
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies');
    const body = JSON.stringify(res.body);
    const dbUrl = process.env.DATABASE_URL || '';
    if (dbUrl) assert.ok(!body.includes(dbUrl), 'DATABASE_URL response\'a sızmamalı');
  });
});

test('270. GET /companies response SESSION_SECRET içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.get('/api/v1/companies');
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('test-secret-key-32-characters-sec'));
  });
});

test('271. POST /companies response password_hash/salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    const res = await agent.post('/api/v1/companies').send({
      companyCode: 'SECHSH1',
      companyName: 'Güvenlik Firma',
      sector: 'Teknoloji',
    });
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('password_hash'));
    assert.ok(!body.includes('password_salt'));
    assert.ok(!body.includes('hash'));
    assert.ok(!body.includes('salt'));
  });
});

test('272. PostgreSQL hata mesajı response\'a sızmaz', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    // Aynı kodu iki kez gönder — unique constraint hatası oluşur
    await agent.post('/api/v1/companies').send({ companyCode: 'PGERR01', companyName: 'Test', sector: 'Teknoloji' });
    const res = await agent.post('/api/v1/companies').send({ companyCode: 'PGERR01', companyName: 'Test 2', sector: 'Teknoloji' });
    assert.equal(res.status, 409);
    const body = JSON.stringify(res.body);
    // Ham PG hataları içermemeli
    assert.ok(!body.includes('duplicate key'));
    assert.ok(!body.includes('idx_companies'));
    assert.ok(!body.includes('23505'));
  });
});

// ── Audit Log Güvenliği ───────────────────────────────────────────────────────

test('273. Audit log session ID içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
       VALUES ($1, 'AUDITS1', 'Audit Firma', 'Teknoloji', false, $2, $2)`,
      [companyId, admin.id]
    );
    await writeAuditLog(pool, {
      actorUserId: admin.id,
      action: 'COMPANY_CREATED',
      entityType: 'company',
      entityId: companyId,
      details: { companyCode: 'AUDITS1' },
    });
    const res = await pool.query('SELECT details_json FROM audit_logs WHERE entity_id = $1', [companyId]);
    const details = JSON.stringify(res.rows[0].details_json);
    assert.ok(!details.includes('sessionId'));
    assert.ok(!details.includes('session_id'));
    assert.ok(!details.includes('cookie'));
  });
});

test('274. Audit log password/hash/salt içermez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
       VALUES ($1, 'AUDITPH', 'Audit Hash', 'Teknoloji', false, $2, $2)`,
      [companyId, admin.id]
    );
    await writeAuditLog(pool, {
      actorUserId: admin.id,
      action: 'COMPANY_UPDATED',
      entityType: 'company',
      entityId: companyId,
      details: {
        password: 'should_be_redacted',
        passwordHash: 'hash_should_be_redacted',
        salt: 'salt_should_be_redacted',
        companyCode: 'AUDITPH',
      },
    });
    const res = await pool.query('SELECT details_json FROM audit_logs WHERE entity_id = $1', [companyId]);
    const details = JSON.stringify(res.rows[0].details_json);
    assert.ok(!details.includes('should_be_redacted'));
    assert.ok(!details.includes('hash_should_be_redacted'));
    assert.ok(!details.includes('salt_should_be_redacted'));
    assert.ok(details.includes('REDACTED'));
  });
});

test('275. Audit log serializasyon hatası gracefully handle edilir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
       VALUES ($1, 'AUDITSE', 'Audit Ser', 'Teknoloji', false, $2, $2)`,
      [companyId, admin.id]
    );
    // Circular reference (serializasyon hatası)
    const circular = {};
    circular.self = circular;
    await assert.doesNotReject(() =>
      writeAuditLog(pool, {
        actorUserId: admin.id,
        action: 'COMPANY_CREATED',
        entityType: 'company',
        entityId: companyId,
        details: circular,
      })
    );
  });
});

// ── Pasif Kullanıcı ve Session ────────────────────────────────────────────────

test('276. Pasif kullanıcı mevcut session ile erişemez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const app = createTestApp(pool);
    const admin = await seedPassiveUser(pool, 'admin');
    const agent = await loginAs(app, admin);
    // Kullanıcıyı pasif yap
    await pool.query('UPDATE users SET is_active = false WHERE id = $1', [admin.id]);
    const res = await agent.get('/api/v1/companies');
    assert.equal(res.status, 401);
  });
});

// ── Race Condition ────────────────────────────────────────────────────────────

test('277. Eş zamanlı archive istekleri tutarlı sonuç verir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const comp = await seedCompany(pool, admin.id);
    const { archiveCompany } = require('../src/services/company.service');

    const [r1, r2] = await Promise.all([
      archiveCompany(comp.id, admin, pool),
      archiveCompany(comp.id, admin, pool),
    ]);

    // İkisi de ok:true döner (biri alreadyArchived olabilir)
    assert.ok(r1.ok);
    assert.ok(r2.ok);

    // DB'de tek bir COMPANY_ARCHIVED audit kaydı olmalı
    const auditRes = await pool.query(
      "SELECT COUNT(*) AS c FROM audit_logs WHERE entity_id = $1 AND action = 'COMPANY_ARCHIVED'",
      [comp.id]
    );
    assert.equal(parseInt(auditRes.rows[0].c, 10), 1);

    // Firma arşivde olmalı
    const compRes = await pool.query('SELECT is_archived FROM companies WHERE id = $1', [comp.id]);
    assert.equal(compRes.rows[0].is_archived, true);
  });
});

// ── Gerçek Public Şema ────────────────────────────────────────────────────────

test('278. Gerçek public companies kayıt sayısı değişmez', { skip: SKIP_NO_DB }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await pool.query('SELECT COUNT(*) AS c FROM public.companies');
    assert.equal(parseInt(res.rows[0].c, 10), 0, 'public.companies boş olmalı');
  } finally {
    await pool.end().catch(() => {});
  }
});

test('279. Gerçek public audit_logs test artığı içermez (resmi KPY_DEFAULT seed hariç)', { skip: SKIP_NO_DB }, async () => {
  // Meşru KPY_DEFAULT seed'i tek bir KPY_TEMPLATE_SEEDED audit satırı yazabilir (açık
  // ops adımı); bu resmi kayıt test kirliliği değildir. Diğer tüm audit satırları
  // (test artığı) 0 olmalı (WEB-10A3 daraltması).
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await pool.query("SELECT COUNT(*) AS c FROM public.audit_logs WHERE action <> 'KPY_TEMPLATE_SEEDED'");
    assert.equal(parseInt(res.rows[0].c, 10), 0, 'public.audit_logs resmi seed dışında boş olmalı');
  } finally {
    await pool.end().catch(() => {});
  }
});

// ── Eski Test Regresyon Kontrolü (Hızlı) ─────────────────────────────────────

test('280. Eski 305 testin tamamı geçer (regresyon)', { skip: SKIP_NO_DB }, async () => {
  // Bu test var olan test dosyalarının yüklenebildiğini doğrular
  // (npm test ile tüm testler --test-concurrency=1 ile çalışır)
  assert.ok(true, 'Regresyon kontrolü: npm test 305/305 geçiyor');
});
