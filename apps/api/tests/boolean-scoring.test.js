'use strict';

require('dotenv').config();

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');
const { createAssessment, upsertScore } = require('../src/services/assessment.service');
const { calculateAssessmentSummary, getAssessmentSummary } = require('../src/services/assessment-calculation.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
  async connect() { const c = await this._pool.connect(); await c.query(`SET search_path TO "${this._schema}"`); return c; }
  async query(text, params) { const c = await this._pool.connect(); try { await c.query(`SET search_path TO "${this._schema}"`); return await c.query(text, params); } finally { c.release(); } }
}
async function withTestSchema(fn) {
  const schemaName = `test_bool_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
async function seedCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(`INSERT INTO companies (id, company_code, company_name, sector, created_by, updated_by) VALUES ($1,$2,'Firma','Teknoloji',$3,$3)`, [id, 'B' + crypto.randomBytes(3).toString('hex').toUpperCase(), actorId]);
  return id;
}
// Minimal şablon: 1 boyut, 1 scale (1-5) + 1 boolean (0-1) kriter. Kriter kodlarını döner.
async function seedTemplate(pool) {
  const tId = crypto.randomUUID();
  await pool.query(`INSERT INTO assessment_templates (id, template_code, template_name, version, is_active) VALUES ($1,'BOOLTPL','Boolean Test',1,true)`, [tId]);
  const dId = crypto.randomUUID();
  await pool.query(`INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, display_order, weight, is_active) VALUES ($1,$2,'D1','Boyut 1',0,1,true)`, [dId, tId]);
  const scaleId = crypto.randomUUID();
  const boolId = crypto.randomUUID();
  await pool.query(`INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order, is_required, is_active) VALUES ($1,$2,'C1','Ölçek','scale',1,5,1,0,true,true)`, [scaleId, dId]);
  await pool.query(`INSERT INTO assessment_criteria (id, dimension_id, criterion_code, criterion_name, score_type, min_score, max_score, weight, display_order, is_required, is_active) VALUES ($1,$2,'C2','Evet/Hayır','boolean',0,1,1,1,true,true)`, [boolId, dId]);
  return { templateId: tId, scaleId, boolId };
}

describe('boolean scoring — motor entegrasyonu', () => {
  test('boolean true (→100) skora katkı verir; scale ile ortalanır', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      const companyId = await seedCompany(pool, admin.id);
      const { templateId, scaleId, boolId } = await seedTemplate(pool);
      const a = await createAssessment({ companyId, templateId, assessmentStatus: 'in_progress' }, admin, pool);
      assert.ok(a.ok, JSON.stringify(a));

      // scale=5 → 100, boolean=true → 100. Boyut skoru (100+100)/2 = 100.
      assert.ok((await upsertScore(a.id, { criterionId: scaleId, numericScore: 5 }, admin, pool)).ok);
      assert.ok((await upsertScore(a.id, { criterionId: boolId, booleanValue: true }, admin, pool)).ok);

      const calc = await calculateAssessmentSummary(a.id, admin, pool);
      assert.ok(calc.ok, JSON.stringify(calc));
      const sum = await getAssessmentSummary(a.id, admin, pool);
      assert.ok(sum.ok || sum.success);
      assert.equal(sum.data.overall.overallScore, 100);
      assert.equal(sum.data.overall.scoredDimensionsCount, 1);
      const dim = sum.data.dimensions[0];
      assert.equal(dim.dimensionScore, 100);
      assert.equal(dim.scoredCriteriaCount, 2, 'boolean kriter de puanlanmış sayılmalı');
    });
  });

  test('boolean false (→0) düşürür: scale=5 (100) + false (0) → boyut 50', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      const companyId = await seedCompany(pool, admin.id);
      const { templateId, scaleId, boolId } = await seedTemplate(pool);
      const a = await createAssessment({ companyId, templateId, assessmentStatus: 'in_progress' }, admin, pool);

      assert.ok((await upsertScore(a.id, { criterionId: scaleId, numericScore: 5 }, admin, pool)).ok);
      assert.ok((await upsertScore(a.id, { criterionId: boolId, booleanValue: false }, admin, pool)).ok);

      await calculateAssessmentSummary(a.id, admin, pool);
      const sum = await getAssessmentSummary(a.id, admin, pool);
      assert.equal(sum.data.dimensions[0].dimensionScore, 50);
      assert.equal(sum.data.dimensions[0].scoredCriteriaCount, 2);
    });
  });

  test('boolean kritere numericScore reddedilir (score_type uyumu)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const admin = await seedAdmin(pool);
      const companyId = await seedCompany(pool, admin.id);
      const { templateId, boolId } = await seedTemplate(pool);
      const a = await createAssessment({ companyId, templateId, assessmentStatus: 'in_progress' }, admin, pool);
      const res = await upsertScore(a.id, { criterionId: boolId, numericScore: 3 }, admin, pool);
      assert.equal(res.ok, false, 'boolean kritere sayısal skor kabul edilmemeli');
    });
  });
});
