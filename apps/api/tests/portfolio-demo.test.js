'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { preparePortfolioDemo, FIRMS } = require('../src/services/portfolio-demo.service');
const { getPortfolioOverview } = require('../src/services/portfolio-overview.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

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
  const schemaName = `test_pfdemo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function seedAdmin(pool) {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Admin', $3, $4, 'scrypt', 'admin', true)`,
    [id, 'u_' + id.slice(0, 8), hash, salt]
  );
  return { id, role: 'admin' };
}

test('1. NO_ADMIN: admin yoksa güvenli reddeder', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await preparePortfolioDemo(pool, {});
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'NO_ADMIN');
  });
});

test('2. Tüm sentetik firmaları oluşturur', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedAdmin(pool);
    const res = await preparePortfolioDemo(pool, { actor });
    assert.equal(res.ok, true);
    assert.equal(res.summary.firms, FIRMS.length);
    assert.equal(res.summary.firmsCreated, FIRMS.length);
    const c = await pool.query("SELECT COUNT(*)::int AS c FROM companies WHERE company_code LIKE 'DEMO-PF-%'");
    assert.equal(c.rows[0].c, FIRMS.length);
  });
});

test('3. Idempotent: ikinci çalıştırma duplicate üretmez', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedAdmin(pool);
    await preparePortfolioDemo(pool, { actor });
    const res2 = await preparePortfolioDemo(pool, { actor });
    assert.equal(res2.ok, true);
    assert.equal(res2.summary.firmsCreated, 0, 'ikinci turda yeni firma oluşmamalı');
    const c = await pool.query("SELECT COUNT(*)::int AS c FROM companies WHERE company_code LIKE 'DEMO-PF-%'");
    assert.equal(c.rows[0].c, FIRMS.length);
    // Değerlendirme/rapor da katlanmamalı.
    const a = await pool.query("SELECT COUNT(*)::int AS c FROM assessments a JOIN companies co ON co.id=a.company_id WHERE co.company_code LIKE 'DEMO-PF-%'");
    assert.equal(a.rows[0].c, FIRMS.filter((f) => f.profile !== 'no-assessment').length);
  });
});

test('4. Profiller beklenen olgunluk kovalarına düşer', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedAdmin(pool);
    await preparePortfolioDemo(pool, { actor });
    const overview = await getPortfolioOverview(actor, { pool });
    const byName = {};
    overview.portfolio.forEach((r) => { byName[r.companyCode] = r; });
    assert.equal(byName['DEMO-PF-001'].maturityLevel, 'leading');
    assert.equal(byName['DEMO-PF-002'].maturityLevel, 'optimized');
    assert.equal(byName['DEMO-PF-003'].maturityLevel, 'managed');
    assert.equal(byName['DEMO-PF-004'].maturityLevel, 'developing');
    assert.equal(byName['DEMO-PF-005'].maturityLevel, 'initial');
    // no-summary: değerlendirme var, skor yok.
    assert.equal(byName['DEMO-PF-006'].assessmentId !== null, true);
    assert.equal(byName['DEMO-PF-006'].overallScore, null);
    // no-assessment: değerlendirme yok.
    assert.equal(byName['DEMO-PF-007'].assessmentId, null);
  });
});

test('5. Rapor durumları: PF-001 approved, PF-002 review (pending)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedAdmin(pool);
    await preparePortfolioDemo(pool, { actor });
    const overview = await getPortfolioOverview(actor, { pool });
    const byCode = {};
    overview.portfolio.forEach((r) => { byCode[r.companyCode] = r; });
    assert.equal(byCode['DEMO-PF-001'].reportStatus, 'approved');
    assert.equal(byCode['DEMO-PF-002'].reportStatus, 'review');
    assert.ok(overview.pendingApprovals.some((p) => p.companyId === byCode['DEMO-PF-002'].companyId));
  });
});

test('6. Uyarı tiplerinin tümünü üretir', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const actor = await seedAdmin(pool);
    await preparePortfolioDemo(pool, { actor });
    const overview = await getPortfolioOverview(actor, { pool });
    const types = new Set(overview.alerts.map((a) => a.type));
    ['low-score', 'no-summary', 'no-assessment', 'pending-approval'].forEach((t) => {
      assert.ok(types.has(t), 'beklenen uyarı tipi eksik: ' + t);
    });
  });
});
