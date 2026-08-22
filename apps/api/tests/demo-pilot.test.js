'use strict';

require('dotenv').config();

// Demo YALNIZ mock ile çalışır; .env canlı AI kimliği bu süreçte kaldırılır (canlı çağrı YOK).
delete process.env.AI_PROVIDER;
delete process.env.AI_API_KEY;
delete process.env.AI_MODEL;

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');
const { preparePilotDemo, DEMO_COMPANY_CODE } = require('../src/services/demo-pilot.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
  async connect() { const c = await this._pool.connect(); await c.query(`SET search_path TO "${this._schema}"`); return c; }
  async query(text, params) { const c = await this._pool.connect(); try { await c.query(`SET search_path TO "${this._schema}"`); return await c.query(text, params); } finally { c.release(); } }
}
async function withTestSchema(fn) {
  const schemaName = `test_demo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try { await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }); return await fn({ pool }); }
  finally { await basePool.end().catch(() => {}); await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {}); await adminPool.end().catch(() => {}); }
}
async function seedAdmin(pool) {
  const { hash, salt } = await hashPassword('X' + crypto.randomBytes(8).toString('hex') + '!aZ9');
  const id = crypto.randomUUID();
  await pool.query(`INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active) VALUES ($1,$2,'Admin',$3,$4,'scrypt','admin',true)`, [id, 'a_' + id.slice(0, 8), hash, salt]);
  return { id, role: 'admin' };
}

describe('demo-pilot service', () => {
  test('1. NO_ADMIN when no admin exists', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const res = await preparePilotDemo(pool, {});
      assert.equal(res.ok, false);
      assert.equal(res.reason, 'NO_ADMIN');
    });
  });

  test('2. prepares full demo: company, ≥2 assessments, ≥16 open-ended, expert runs, reports', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      const res = await preparePilotDemo(pool, { actor: admin });
      assert.ok(res.ok, JSON.stringify(res));
      const s = res.summary;
      assert.equal(s.companyCode, DEMO_COMPANY_CODE);
      assert.ok(s.assessments >= 2, `assessments ${s.assessments}`);
      assert.ok(s.openEndedAnswered >= 16, `open-ended ${s.openEndedAnswered}`);
      assert.ok(s.expertAnalysisRuns >= 2, `expert runs ${s.expertAnalysisRuns}`);
      assert.ok(s.aiReports >= 3, `reports ${s.aiReports}`);
      assert.equal(s.provider, 'mock');
      assert.equal(s.liveApiCall, false);
    });
  });

  test('3. idempotent: second run does not duplicate', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      await preparePilotDemo(pool, { actor: admin });
      const before = await pool.query('SELECT (SELECT COUNT(*) FROM companies) c, (SELECT COUNT(*) FROM assessments) a, (SELECT COUNT(*) FROM ai_expert_analysis_runs) e, (SELECT COUNT(*) FROM ai_assessment_reports) r');
      await preparePilotDemo(pool, { actor: admin });
      const after = await pool.query('SELECT (SELECT COUNT(*) FROM companies) c, (SELECT COUNT(*) FROM assessments) a, (SELECT COUNT(*) FROM ai_expert_analysis_runs) e, (SELECT COUNT(*) FROM ai_assessment_reports) r');
      assert.deepEqual(after.rows[0], before.rows[0], 'counts must be stable on re-run');
    });
  });

  test('4. only touches DEMO-KPY-001 (other company untouched)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      // Pre-existing unrelated company.
      const otherId = crypto.randomUUID();
      await pool.query(`INSERT INTO companies (id, company_code, company_name, sector, created_by, updated_by) VALUES ($1,'OTHER-1','Başka A.Ş.','Teknoloji',$2,$2)`, [otherId, admin.id]);
      await preparePilotDemo(pool, { actor: admin });
      const other = await pool.query("SELECT company_name FROM companies WHERE company_code = 'OTHER-1'");
      assert.equal(other.rows[0].company_name, 'Başka A.Ş.');
      const assessmentsOther = await pool.query('SELECT COUNT(*)::int c FROM assessments WHERE company_id = $1', [otherId]);
      assert.equal(assessmentsOther.rows[0].c, 0);
    });
  });

  test('5. no PII/secret in expert snapshots after demo', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      await preparePilotDemo(pool, { actor: admin });
      const rows = await pool.query('SELECT input_snapshot FROM ai_expert_analysis_runs');
      const joined = JSON.stringify(rows.rows.map((r) => r.input_snapshot));
      for (const bad of ['password', 'apiKey', 'answeredBy', 'session', '@']) {
        assert.ok(!joined.includes(bad), `snapshot must not include ${bad}`);
      }
    });
  });

  test('6. previous-period comparison available on main assessment', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      await preparePilotDemo(pool, { actor: admin });
      const { getDualScore } = require('../src/services/assessment-dual-score.service');
      const main = await pool.query(
        `SELECT a.id FROM assessments a JOIN companies c ON c.id=a.company_id
          WHERE c.company_code=$1 ORDER BY a.created_at DESC LIMIT 1`, [DEMO_COMPANY_CODE]);
      const ds = await getDualScore(main.rows[0].id, admin, { pool });
      assert.ok(ds.ok);
      assert.ok(ds.data.previousComparison, 'previous comparison expected');
    });
  });
});
