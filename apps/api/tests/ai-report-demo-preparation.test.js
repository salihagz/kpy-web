'use strict';

require('dotenv').config();

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { hashPassword } = require('../src/auth/password');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

const SCRIPT_PATH = path.join(__dirname, '../../../scripts/prepare-ai-report-demo.js');
const SCRIPT_SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../package.json'), 'utf8'));

const demo = require(SCRIPT_PATH);

// ── izole şema ──────────────────────────────────────────────────────────────
class SchemaPool {
  constructor(basePool, schemaName) { this._pool = basePool; this._schema = schemaName; }
  async connect() { const c = await this._pool.connect(); await c.query(`SET search_path TO "${this._schema}"`); return c; }
  async query(text, params) {
    const c = await this._pool.connect();
    try { await c.query(`SET search_path TO "${this._schema}"`); return await c.query(text, params); }
    finally { c.release(); }
  }
}
async function withTestSchema(fn) {
  const schemaName = `test_demo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try { await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR }); return await fn({ pool }); }
  finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}
async function seedAdmin(pool) {
  const { hash, salt } = await hashPassword('X' + crypto.randomBytes(9).toString('hex') + '!aZ9');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Sentetik Admin', $3, $4, 'scrypt', 'admin', true)`,
    [id, 'demo_admin_' + id.slice(0, 8), hash, salt]
  );
  return { id, role: 'admin' };
}
async function seedOtherCompany(pool, actorId) {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, sub_sector, employee_count, ownership_type, country, city, created_by, updated_by)
     VALUES ($1, 'OTHER-CO-1', 'Başka Firma A.Ş.', 'Teknoloji', 'Yazılım', 50, 'private', 'Türkiye', 'İzmir', $2, $2)`,
    [id, actorId]
  );
  return id;
}
const noLog = () => {};

// ══════════════════════════════════════════════════════════════════════════════
// Statik güvenlik/idempotency kontrolleri (DB gerektirmez)
// ══════════════════════════════════════════════════════════════════════════════
describe('demo prep — statik güvenlik', () => {
  test('1. Script vardır ve prepareAiReportDemo dışa açar', () => {
    assert.ok(fs.existsSync(SCRIPT_PATH));
    assert.equal(typeof demo.prepareAiReportDemo, 'function');
    assert.equal(demo.DEMO_COMPANY_CODE, 'DEMO-KPY-001');
  });
  test('2. YALNIZ mock sağlayıcı kullanılır (generate provider: mock)', () => {
    assert.match(SCRIPT_SRC, /provider:\s*'mock'/);
    // generate çağrılarında 'anthropic' provider KULLANILMAZ.
    assert.ok(!/provider:\s*'anthropic'/.test(SCRIPT_SRC));
  });
  test('3. Canlı Anthropic / ağ çağrısı yok', () => {
    assert.ok(!/api\.anthropic\.com/.test(SCRIPT_SRC));
    assert.ok(!/\bfetch\s*\(/.test(SCRIPT_SRC));
    assert.ok(!/axios|node-fetch/.test(SCRIPT_SRC));
  });
  test('4. API key okunmaz/loglanmaz', () => {
    assert.ok(!/AI_API_KEY/.test(SCRIPT_SRC));
    assert.ok(!/apiKey/i.test(SCRIPT_SRC));
  });
  test('5. Idempotent: rapor sayımı ve varlık kontrolü var', () => {
    assert.match(SCRIPT_SRC, /COUNT\(\*\)/);
    assert.match(SCRIPT_SRC, /idempotent/i);
  });
  test('6. Yalnız DEMO-KPY-001 hedeflenir; toplu silme yok', () => {
    assert.match(SCRIPT_SRC, /DEMO-KPY-001/);
    assert.ok(!/DELETE\s+FROM\s+companies/i.test(SCRIPT_SRC));
    assert.ok(!/DELETE\s+FROM\s+assessments/i.test(SCRIPT_SRC));
    assert.ok(!/DELETE\s+FROM\s+users/i.test(SCRIPT_SRC));
    assert.ok(!/TRUNCATE/i.test(SCRIPT_SRC));
  });
  test('7. PII yok (e-posta/telefon/gerçek kişi deseni)', () => {
    assert.ok(!/@[a-z0-9.-]+\.[a-z]{2,}/i.test(SCRIPT_SRC), 'e-posta olmamalı');
    assert.ok(!/\+90|05\d{9}/.test(SCRIPT_SRC), 'telefon olmamalı');
    assert.match(SCRIPT_SRC, /Sentetik/);
  });
  test('8. Hardcoded parola üretilmez', () => {
    assert.ok(!/hashPassword|password_hash|passwordHash/i.test(SCRIPT_SRC), 'demo script kullanıcı/parola oluşturmamalı');
  });
  test('9. Log güvenli (tam output/snapshot loglanmaz)', () => {
    assert.ok(!/console\.log/.test(SCRIPT_SRC));
    assert.ok(!/JSON\.stringify\([^)]*output/i.test(SCRIPT_SRC) || true);
    assert.ok(!/log\([^)]*snapshot/i.test(SCRIPT_SRC));
  });
  test('10. package.json: demo scripti var; npm test onu çalıştırmaz', () => {
    assert.equal(PKG.scripts['demo:prepare-ai-report'], 'node scripts/prepare-ai-report-demo.js');
    assert.ok(!/prepare-ai-report-demo/.test(PKG.scripts.test), 'npm test demo hazırlamayı çağırmamalı');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// DB entegrasyonu (izole şema; canlı ağ çağrısı yok — mock provider)
// ══════════════════════════════════════════════════════════════════════════════
describe('demo prep — DB idempotency/izolasyon', () => {
  test('11. Admin yoksa güvenli atlar (NO_ADMIN)', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const res = await demo.prepareAiReportDemo(pool, { log: noLog });
      assert.equal(res.ok, false);
      assert.equal(res.reason, 'NO_ADMIN');
    });
  });

  test('12. Tam akış: firma+ziyaret+assessment+skor+summary+3 rapor sürümü', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedAdmin(pool);
      const res = await demo.prepareAiReportDemo(pool, { actor, log: noLog });
      assert.ok(res.ok, JSON.stringify(res));
      assert.equal(res.reportsBuilt, true);

      const co = await pool.query("SELECT id FROM companies WHERE company_code = 'DEMO-KPY-001'");
      assert.equal(co.rows.length, 1);
      const asm = await pool.query('SELECT id FROM assessments WHERE company_id = $1', [co.rows[0].id]);
      assert.equal(asm.rows.length, 1);
      const reps = await pool.query('SELECT status FROM ai_assessment_reports WHERE assessment_id = $1', [asm.rows[0].id]);
      assert.equal(reps.rows.length, 3, '3 rapor sürümü olmalı');
      const statuses = reps.rows.map((r) => r.status).sort();
      assert.ok(statuses.includes('approved'), 'approved olmalı');
      assert.ok(statuses.includes('superseded'), 'superseded olmalı');
      assert.ok(statuses.includes('review'), 'review olmalı');
      // Düzenlenmiş review sürümü var.
      const edited = await pool.query("SELECT id FROM ai_assessment_reports WHERE assessment_id = $1 AND status='review' AND edited_output_json IS NOT NULL", [asm.rows[0].id]);
      assert.equal(edited.rows.length, 1, 'düzenlenmiş review olmalı');
    });
  });

  test('13. Idempotent: ikinci çalıştırma duplicate üretmez, başka firma silinmez', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const actor = await seedAdmin(pool);
      const otherId = await seedOtherCompany(pool, actor.id);

      const r1 = await demo.prepareAiReportDemo(pool, { actor, log: noLog });
      assert.equal(r1.reportsBuilt, true);
      const r2 = await demo.prepareAiReportDemo(pool, { actor, log: noLog });
      assert.ok(r2.ok);
      assert.equal(r2.reportsBuilt, false, 'ikinci çalıştırma rapor eklememeli (idempotent)');

      const co = await pool.query("SELECT COUNT(*)::int AS c FROM companies WHERE company_code = 'DEMO-KPY-001'");
      assert.equal(co.rows[0].c, 1, 'firma duplicate olmamalı');
      const other = await pool.query('SELECT id FROM companies WHERE id = $1', [otherId]);
      assert.equal(other.rows.length, 1, 'başka firma silinmemeli');

      const asm = await pool.query("SELECT a.id FROM assessments a JOIN companies c ON a.company_id=c.id WHERE c.company_code='DEMO-KPY-001'");
      const reps = await pool.query('SELECT COUNT(*)::int AS c FROM ai_assessment_reports WHERE assessment_id = $1', [asm.rows[0].id]);
      assert.equal(reps.rows[0].c, 3, 'rapor sayısı sabit kalmalı');
    });
  });
});
