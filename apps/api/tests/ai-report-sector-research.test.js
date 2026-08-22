'use strict';

require('dotenv').config();

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');
const { seedKpyDefaultTemplate } = require('../../../database/seeds/seed_kpy_default_template');
const { seedKpyOpenEndedQuestions } = require('../../../database/seeds/seed_kpy_open_ended_questions');
const { createAssessment, upsertScore } = require('../src/services/assessment.service');
const { calculateAssessmentSummary } = require('../src/services/assessment-calculation.service');
const svc = require('../src/services/assessment-ai-report.service');
const { buildAnthropicReportInput } = require('../src/prompts/kpy-corporate-performance.prompt');

// Bu dosya OFFLINE: sektör araştırması DI ile enjekte edilir (gerçek web_search YOK).
delete process.env.AI_PROVIDER; delete process.env.AI_API_KEY; delete process.env.AI_MODEL;
delete process.env.AI_SECTOR_RESEARCH;

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// ── Saf prompt testleri (DB'siz) ──────────────────────────────────────────────
describe('sector research — prompt entegrasyonu (saf)', () => {
  const base = {
    company: { name: 'X', sector: 'Petrokimya' },
    overall: {}, dimensions: [], coverage: {}, comparison: {}, dataQualityWarnings: [],
  };

  test('grounded sektör araştırması prompt input\'una eklenir (kaynaklı)', () => {
    const min = buildAnthropicReportInput({
      ...base,
      sectorResearch: { sector: 'Petrokimya', summary: 'Sektör tipik skoru 60-75.', grounded: true,
        sources: [{ url: 'https://tuik.gov.tr/x', title: 'TÜİK' }] },
    });
    assert.ok(min.sectorResearch, 'sectorResearch eklenmeli');
    assert.equal(min.sectorResearch.sources.length, 1);
    assert.equal(min.sectorResearch.sources[0].url, 'https://tuik.gov.tr/x');
  });

  test('grounded olmayan (kaynaksız) sektör araştırması EKLENMEZ', () => {
    const min = buildAnthropicReportInput({
      ...base,
      sectorResearch: { sector: 'Petrokimya', summary: 'mock', grounded: false, sources: [] },
    });
    assert.equal(min.sectorResearch, undefined, 'kaynaksız araştırma prompt\'a girmemeli');
  });

  test('sectorResearch yoksa prompt input\'ta alan olmaz', () => {
    const min = buildAnthropicReportInput(base);
    assert.equal(min.sectorResearch, undefined);
  });
});

// ── DB entegrasyon testleri ───────────────────────────────────────────────────
class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
  async connect() { const c = await this._pool.connect(); await c.query(`SET search_path TO "${this._schema}"`); return c; }
  async query(text, params) { const c = await this._pool.connect(); try { await c.query(`SET search_path TO "${this._schema}"`); return await c.query(text, params); } finally { c.release(); } }
}
async function withTestSchema(fn) {
  const schemaName = `test_sr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try { await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }); return await fn({ pool }); }
  finally { await basePool.end().catch(() => {}); await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {}); await adminPool.end().catch(() => {}); }
}
async function seedUser(pool) {
  const { hash, salt } = await hashPassword('X' + crypto.randomBytes(8).toString('hex') + '!aZ9');
  const id = crypto.randomUUID();
  await pool.query(`INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active) VALUES ($1,$2,'T',$3,$4,'scrypt','admin',true)`, [id, 'u_' + id.slice(0, 8), hash, salt]);
  return { id, role: 'admin' };
}
async function setupScored(pool, actor) {
  await seedKpyDefaultTemplate(pool);
  await seedKpyOpenEndedQuestions(pool);
  const t = await pool.query("SELECT id FROM assessment_templates WHERE template_code='KPY_DEFAULT' ORDER BY version DESC LIMIT 1");
  const templateId = t.rows[0].id;
  const cId = crypto.randomUUID();
  await pool.query(`INSERT INTO companies (id, company_code, company_name, sector, created_by, updated_by) VALUES ($1,$2,'Firma','Petrokimya',$3,$3)`, [cId, 'C' + crypto.randomBytes(3).toString('hex').toUpperCase(), actor.id]);
  const a = await createAssessment({ companyId: cId, templateId, assessmentStatus: 'in_progress' }, actor, pool);
  const crit = await pool.query(`SELECT c.id, c.score_type FROM assessment_criteria c JOIN assessment_dimensions d ON d.id=c.dimension_id WHERE d.template_id=$1 AND c.is_active=true`, [templateId]);
  for (const c of crit.rows) {
    if (c.score_type === 'boolean') await upsertScore(a.id, { criterionId: c.id, booleanValue: true }, actor, pool);
    else if (c.score_type !== 'text') await upsertScore(a.id, { criterionId: c.id, numericScore: 4 }, actor, pool);
  }
  await calculateAssessmentSummary(a.id, actor, pool);
  return a.id;
}
const groundedResearch = async () => ({ ok: true, sector: 'Petrokimya', summary: 'Sektör kıyaslama özeti.', sources: [{ url: 'https://example.gov.tr/r', title: 'Kaynak' }], grounded: true, provider: 'mock' });

async function storedSnapshot(pool, assessmentId) {
  const r = await pool.query('SELECT input_snapshot FROM ai_assessment_reports WHERE assessment_id=$1 ORDER BY version DESC LIMIT 1', [assessmentId]);
  return r.rows[0].input_snapshot;
}

describe('sector research — generateReport entegrasyonu (DB)', () => {
  test('etkinse: grounded sektör araştırması input_snapshot\'a yazılır', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool);
      const id = await setupScored(pool, actor);
      const res = await svc.generateReport(id, actor, { pool, provider: 'mock', sectorResearch: true, researchSector: groundedResearch });
      assert.ok(res.ok, JSON.stringify(res));
      const snap = await storedSnapshot(pool, id);
      assert.ok(snap.sectorResearch, 'sectorResearch snapshot\'ta olmalı');
      assert.equal(snap.sectorResearch.grounded, true);
      assert.equal(snap.sectorResearch.sources.length, 1);
    });
  });

  test('varsayılan (kapalı): sektör araştırması çalışmaz', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool);
      const id = await setupScored(pool, actor);
      let called = false;
      const res = await svc.generateReport(id, actor, { pool, provider: 'mock', researchSector: async () => { called = true; return groundedResearch(); } });
      assert.ok(res.ok);
      assert.equal(called, false, 'kapalıyken araştırma çağrılmamalı');
      const snap = await storedSnapshot(pool, id);
      assert.equal(snap.sectorResearch, undefined);
    });
  });

  test('araştırma hata verse bile rapor üretimi başarılı olur (opsiyonel zenginleştirme)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedUser(pool);
      const id = await setupScored(pool, actor);
      const res = await svc.generateReport(id, actor, { pool, provider: 'mock', sectorResearch: true, researchSector: async () => { throw new Error('network'); } });
      assert.ok(res.ok, 'araştırma hatası raporu engellememeli');
      const snap = await storedSnapshot(pool, id);
      assert.equal(snap.sectorResearch, undefined);
    });
  });
});
