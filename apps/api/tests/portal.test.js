'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { getMyPortalOverview } = require('../src/services/portal.service');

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
  const schemaName = `test_portal_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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
    [id, 'admin_' + id.slice(0, 8), hash, salt]
  );
  return id;
}

async function seedCompany(pool, actorId, name) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, ownership_type, country, city, created_by, updated_by)
     VALUES ($1, $2, $3, 'Üretim', 'private', 'Türkiye', 'İstanbul', $4, $4)`,
    [id, 'PT' + crypto.randomBytes(3).toString('hex').toUpperCase(), name, actorId]
  );
  return id;
}

async function seedTemplateWithDims(pool) {
  const templateId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessment_templates (id, template_code, template_name, version, is_active)
     VALUES ($1, $2, 'KPY', 1, true)`,
    [templateId, 'PT' + crypto.randomBytes(3).toString('hex').toUpperCase()]
  );
  const dimIds = {};
  const dims = [{ code: '1', name: 'Boyut Bir' }, { code: '2', name: 'Boyut İki' }];
  let order = 0;
  for (const d of dims) {
    const dimId = crypto.randomUUID();
    dimIds[d.code] = dimId;
    await pool.query(
      `INSERT INTO assessment_dimensions (id, template_id, dimension_code, dimension_name, weight, display_order, is_active)
       VALUES ($1, $2, $3, $4, 1, $5, true)`,
      [dimId, templateId, d.code, d.name, order++]
    );
  }
  return { templateId, dimIds };
}

async function seedAssessment(pool, companyId, templateId, status) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO assessments (id, company_id, template_id, assessment_status, completed_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, companyId, templateId, status || 'completed', status === 'completed' ? new Date().toISOString() : null]
  );
  return id;
}

async function seedOverall(pool, assessmentId, score, maturity) {
  await pool.query(
    `INSERT INTO assessment_summary (id, assessment_id, dimension_id, overall_score, maturity_level)
     VALUES ($1, $2, NULL, $3, $4)`,
    [crypto.randomUUID(), assessmentId, score, maturity]
  );
}

async function seedDimSummary(pool, assessmentId, dimId, score) {
  await pool.query(
    `INSERT INTO assessment_summary (id, assessment_id, dimension_id, dimension_score)
     VALUES ($1, $2, $3, $4)`,
    [crypto.randomUUID(), assessmentId, dimId, score]
  );
}

async function seedReport(pool, assessmentId, version, status, output, approverId) {
  const approved = status === 'approved';
  await pool.query(
    `INSERT INTO ai_assessment_reports
       (id, assessment_id, version, status, prompt_version, input_snapshot, output_json,
        approved_by, approved_at, generated_at)
     VALUES ($1, $2, $3, $4, 'kpy-report-v1', '{}'::jsonb, $5::jsonb,
        $6, ${approved ? 'CURRENT_TIMESTAMP' : 'NULL'}, CURRENT_TIMESTAMP)`,
    [crypto.randomUUID(), assessmentId, version, status, JSON.stringify(output || {}), approved ? approverId : null]
  );
}

// ── Testler ──────────────────────────────────────────────────────────────────

test('1. Pool yoksa güvenli hata', async () => {
  const res = await getMyPortalOverview({ companyId: crypto.randomUUID() }, {});
  assert.equal(res.ok, false);
  assert.equal(res.code, 'PORTAL_NO_POOL');
});

test('2. Firma bağı yoksa 403 (PORTAL_NO_COMPANY)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const res = await getMyPortalOverview({ companyId: null }, { pool });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
    assert.equal(res.code, 'PORTAL_NO_COMPANY');
  });
});

test('3. Değerlendirmesi olmayan firma → company döner, assessment/summary null', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const companyId = await seedCompany(pool, admin, 'Yalnız Firma');
    const res = await getMyPortalOverview({ companyId }, { pool });
    assert.equal(res.ok, true);
    assert.equal(res.company.name, 'Yalnız Firma');
    assert.equal(res.assessment, null);
    assert.equal(res.summary, null);
    assert.deepEqual(res.dimensions, []);
    assert.equal(res.report, null);
  });
});

test('4. Skorlu değerlendirme → özet + boyut skorları döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const companyId = await seedCompany(pool, admin, 'Skorlu Firma');
    const { templateId, dimIds } = await seedTemplateWithDims(pool);
    const aid = await seedAssessment(pool, companyId, templateId, 'completed');
    await seedOverall(pool, aid, 72, 'optimized');
    await seedDimSummary(pool, aid, dimIds['1'], 80);
    await seedDimSummary(pool, aid, dimIds['2'], 64);
    const res = await getMyPortalOverview({ companyId }, { pool });
    assert.equal(res.summary.overallScore, 72);
    assert.equal(res.summary.maturityLevel, 'optimized');
    assert.equal(res.dimensions.length, 2);
    assert.equal(res.dimensions[0].code, '1');
    assert.equal(res.dimensions[0].score, 80);
  });
});

test('5. YALNIZ onaylı rapor gösterilir (review gizli)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const companyId = await seedCompany(pool, admin, 'Rapor Firma');
    const { templateId } = await seedTemplateWithDims(pool);
    const aid = await seedAssessment(pool, companyId, templateId, 'completed');
    await seedOverall(pool, aid, 60, 'managed');
    await seedReport(pool, aid, 1, 'approved', { executiveSummary: 'Onaylı özet' }, admin);
    await seedReport(pool, aid, 2, 'review', { executiveSummary: 'Taslak inceleme' });
    const res = await getMyPortalOverview({ companyId }, { pool });
    assert.ok(res.report, 'onaylı rapor dönmeli');
    assert.equal(res.report.version, 1);
    assert.equal(res.report.output.executiveSummary, 'Onaylı özet');
  });
});

test('6. review-only rapor → report null (firmaya gösterilmez)', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const companyId = await seedCompany(pool, admin, 'Sadece Review');
    const { templateId } = await seedTemplateWithDims(pool);
    const aid = await seedAssessment(pool, companyId, templateId, 'completed');
    await seedOverall(pool, aid, 55, 'managed');
    await seedReport(pool, aid, 1, 'review', { executiveSummary: 'Görünmemeli' });
    const res = await getMyPortalOverview({ companyId }, { pool });
    assert.equal(res.report, null);
  });
});

test('7b. Emsal kıyaslaması: peerAverage + peerSampleCount döner', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const { templateId, dimIds } = await seedTemplateWithDims(pool);
    // Kullanıcının firması.
    const mine = await seedCompany(pool, admin, 'Benim Firmam');
    const aMine = await seedAssessment(pool, mine, templateId, 'completed');
    await seedOverall(pool, aMine, 80, 'leading');
    await seedDimSummary(pool, aMine, dimIds['1'], 90);
    await seedDimSummary(pool, aMine, dimIds['2'], 70);
    // İki emsal firma (aynı şablon, completed, overall + boyut özeti).
    const p1 = await seedCompany(pool, admin, 'Emsal 1');
    const aP1 = await seedAssessment(pool, p1, templateId, 'completed');
    await seedOverall(pool, aP1, 50, 'managed');
    await seedDimSummary(pool, aP1, dimIds['1'], 40);
    await seedDimSummary(pool, aP1, dimIds['2'], 60);
    const p2 = await seedCompany(pool, admin, 'Emsal 2');
    const aP2 = await seedAssessment(pool, p2, templateId, 'completed');
    await seedOverall(pool, aP2, 60, 'optimized');
    await seedDimSummary(pool, aP2, dimIds['1'], 60);
    await seedDimSummary(pool, aP2, dimIds['2'], 80);

    const res = await getMyPortalOverview({ companyId: mine }, { pool });
    assert.equal(res.comparison.peerSampleCount, 2, '2 emsal firma sayılmalı');
    const dim1 = res.dimensions.find((d) => d.code === '1');
    assert.equal(dim1.peerAverage, 50, 'boyut 1 emsal ort = (40+60)/2');
    assert.equal(dim1.difference, 40, 'fark = 90 - 50');
    const dim2 = res.dimensions.find((d) => d.code === '2');
    assert.equal(dim2.peerAverage, 70, 'boyut 2 emsal ort = (60+80)/2');
    assert.equal(dim2.difference, 0, 'fark = 70 - 70');
  });
});

test('7c. Emsal yoksa peerSampleCount 0, peerAverage null', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const { templateId, dimIds } = await seedTemplateWithDims(pool);
    const mine = await seedCompany(pool, admin, 'Tek Firma');
    const aMine = await seedAssessment(pool, mine, templateId, 'completed');
    await seedOverall(pool, aMine, 80, 'leading');
    await seedDimSummary(pool, aMine, dimIds['1'], 90);
    const res = await getMyPortalOverview({ companyId: mine }, { pool });
    assert.equal(res.comparison.peerSampleCount, 0);
    const dim1 = res.dimensions.find((d) => d.code === '1');
    assert.equal(dim1.peerAverage, null);
  });
});

test('7. İZOLASYON: kullanıcı yalnız kendi firmasını görür', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedAdmin(pool);
    const { templateId } = await seedTemplateWithDims(pool);
    // Firma A (kullanıcının firması).
    const compA = await seedCompany(pool, admin, 'Firma A');
    const aA = await seedAssessment(pool, compA, templateId, 'completed');
    await seedOverall(pool, aA, 90, 'leading');
    // Firma B (BAŞKA firma — sızmamalı).
    const compB = await seedCompany(pool, admin, 'Firma B');
    const aB = await seedAssessment(pool, compB, templateId, 'completed');
    await seedOverall(pool, aB, 10, 'initial');
    await seedReport(pool, aB, 1, 'approved', { executiveSummary: 'B gizli raporu' }, admin);

    // actor.companyId = A → yalnız A görünmeli.
    const res = await getMyPortalOverview({ companyId: compA }, { pool });
    assert.equal(res.company.name, 'Firma A');
    assert.equal(res.summary.overallScore, 90);
    assert.equal(res.assessment.id, aA);
    // B'nin hiçbir verisi görünmemeli.
    assert.notEqual(res.assessment.id, aB);
    assert.equal(res.report, null); // A'nın onaylı raporu yok; B'ninki sızmamalı
  });
});
