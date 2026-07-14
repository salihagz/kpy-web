'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const {
  validateCreateVisit,
  validateUpdateVisit,
  validateVisitFilters,
  validateVisitId,
} = require('../src/validation/visits.validation');
const {
  listVisits,
  getVisit,
  createVisit,
  updateVisit,
  archiveVisit,
  restoreVisit,
} = require('../src/services/visit.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// ── SchemaPool (izole test şeması — public kirlenmez) ─────────────────────────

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
  const schemaName = `test_vs_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

async function seedUser(pool, role = 'admin') {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', $5, true)`,
    [id, 'u_' + id.slice(0, 8), hash, salt, role]
  );
  return { id, role };
}

async function seedCompany(pool, actorId) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO companies (id, company_code, company_name, sector, is_archived, created_by, updated_by)
     VALUES ($1, $2, 'Test Firma', 'Teknoloji', false, $3, $3)`,
    [id, 'VS' + suffix, actorId]
  );
  return id;
}

// ═══ Validation birim testleri (DB'siz) ══════════════════════════════════════

test('1. validateCreateVisit geçerli girdiyi kabul eder', () => {
  const errors = validateCreateVisit({
    companyId: crypto.randomUUID(),
    visitDate: '2026-03-15',
    visitType: 'onsite',
    visitStatus: 'planned',
  });
  assert.equal(errors.length, 0);
});

test('2. validateCreateVisit firma kimliği zorunlu', () => {
  const errors = validateCreateVisit({ visitDate: '2026-03-15' });
  assert.ok(errors.some((e) => e.field === 'companyId'));
});

test('3. validateCreateVisit geçersiz tarihi reddeder', () => {
  const errors = validateCreateVisit({ companyId: crypto.randomUUID(), visitDate: '2026-02-30' });
  assert.ok(errors.some((e) => e.field === 'visitDate'));
});

test('4. validateCreateVisit biçimsel olarak bozuk tarihi reddeder', () => {
  const errors = validateCreateVisit({ companyId: crypto.randomUUID(), visitDate: '15-03-2026' });
  assert.ok(errors.some((e) => e.field === 'visitDate'));
});

test('5. validateCreateVisit geçersiz visit_type reddeder', () => {
  const errors = validateCreateVisit({ companyId: crypto.randomUUID(), visitDate: '2026-03-15', visitType: 'phone' });
  assert.ok(errors.some((e) => e.field === 'visitType'));
});

test('6. validateCreateVisit visit_type/status varsayılanları kabul eder', () => {
  const errors = validateCreateVisit({ companyId: crypto.randomUUID(), visitDate: '2026-03-15' });
  assert.equal(errors.length, 0);
});

test('7. validateCreateVisit 4000+ karakter notu reddeder', () => {
  const errors = validateCreateVisit({ companyId: crypto.randomUUID(), visitDate: '2026-03-15', notes: 'x'.repeat(4001) });
  assert.ok(errors.some((e) => e.field === 'notes'));
});

test('8. validateUpdateVisit boş girdi hata döndürmez (alan yok)', () => {
  const errors = validateUpdateVisit({});
  assert.equal(errors.length, 0);
});

test('9. validateUpdateVisit geçersiz durumu reddeder', () => {
  const errors = validateUpdateVisit({ visitStatus: 'archived' });
  assert.ok(errors.some((e) => e.field === 'visitStatus'));
});

test('10. validateVisitFilters geçersiz limit reddeder', () => {
  const { errors } = validateVisitFilters({ limit: '-3' });
  assert.ok(errors.some((e) => e.field === 'limit'));
});

test('11. validateVisitFilters limit üst sınırı uygular', () => {
  const { filters } = validateVisitFilters({ limit: '9999' });
  assert.equal(filters.limit, 200);
});

test('12. validateVisitId geçersiz uuid reddeder', () => {
  assert.ok(validateVisitId('not-a-uuid'));
  assert.equal(validateVisitId(crypto.randomUUID()), null);
});

// ═══ Servis testleri (DB) ════════════════════════════════════════════════════

test('13. createVisit admin için başarılı ve audit yazar', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const res = await createVisit({ companyId, visitDate: '2026-03-15', visitType: 'onsite' }, admin, pool);
    assert.equal(res.ok, true);
    assert.ok(res.id);

    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'VISIT_CREATED' AND entity_id = $1`, [res.id]);
    assert.equal(audit.rows.length, 1);
  });
});

test('14. createVisit viewer için 403', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const res = await createVisit({ companyId, visitDate: '2026-03-15' }, viewer, pool);
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });
});

test('15. createVisit var olmayan firma için 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const res = await createVisit({ companyId: crypto.randomUUID(), visitDate: '2026-03-15' }, admin, pool);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.match(res.error, /firma/i);
  });
});

test('16. createVisit var olmayan lead_user için 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const res = await createVisit(
      { companyId, visitDate: '2026-03-15', leadUserId: crypto.randomUUID() },
      admin, pool
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  });
});

test('17. getVisit tarih alanını YYYY-MM-DD döndürür', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { id } = await createVisit({ companyId, visitDate: '2026-03-15' }, admin, pool);
    const res = await getVisit(id, admin, pool);
    assert.equal(res.ok, true);
    assert.equal(res.visit.visitDate, '2026-03-15');
    assert.equal(res.visit.isArchived, false);
  });
});

test('18. getVisit var olmayan kimlik için 404', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const res = await getVisit(crypto.randomUUID(), admin, pool);
    assert.equal(res.status, 404);
  });
});

test('19. updateVisit alanları değiştirir ve audit yazar', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { id } = await createVisit({ companyId, visitDate: '2026-03-15' }, admin, pool);
    const res = await updateVisit(id, { visitStatus: 'completed', notes: 'Tamamlandı' }, admin, pool);
    assert.equal(res.ok, true);
    const got = await getVisit(id, admin, pool);
    assert.equal(got.visit.visitStatus, 'completed');
    assert.equal(got.visit.notes, 'Tamamlandı');
  });
});

test('20. updateVisit güncellenecek alan yoksa 400', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const companyId = await seedCompany(pool, admin.id);
    const { id } = await createVisit({ companyId, visitDate: '2026-03-15' }, admin, pool);
    const res = await updateVisit(id, {}, admin, pool);
    assert.equal(res.status, 400);
  });
});

test('21. archiveVisit + restoreVisit ve arşiv görünürlüğü', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const { id } = await createVisit({ companyId, visitDate: '2026-03-15' }, admin, pool);

    const arch = await archiveVisit(id, admin, pool);
    assert.equal(arch.ok, true);

    // viewer arşivli ziyareti göremez (404).
    const viewerGet = await getVisit(id, viewer, pool);
    assert.equal(viewerGet.status, 404);
    // admin görebilir.
    const adminGet = await getVisit(id, admin, pool);
    assert.equal(adminGet.ok, true);
    assert.equal(adminGet.visit.isArchived, true);

    // tekrar arşiv → alreadyArchived
    const again = await archiveVisit(id, admin, pool);
    assert.equal(again.alreadyArchived, true);

    const rest = await restoreVisit(id, admin, pool);
    assert.equal(rest.ok, true);
    const after = await getVisit(id, viewer, pool);
    assert.equal(after.ok, true);
  });
});

test('22. listVisits filtreler ve arşivi gizler', { skip: SKIP_NO_DB }, async () => {
  await withTestSchema(async ({ pool }) => {
    const admin = await seedUser(pool, 'admin');
    const viewer = await seedUser(pool, 'viewer');
    const companyId = await seedCompany(pool, admin.id);
    const v1 = await createVisit({ companyId, visitDate: '2026-03-15', visitStatus: 'planned' }, admin, pool);
    const v2 = await createVisit({ companyId, visitDate: '2026-04-20', visitStatus: 'completed' }, admin, pool);
    await archiveVisit(v2.id, admin, pool);

    // viewer yalnız aktif olanı görür.
    const viewerList = await listVisits({ companyId }, viewer, pool);
    assert.equal(viewerList.total, 1);
    assert.equal(viewerList.items[0].id, v1.id);

    // admin includeArchived ile ikisini de görür.
    const adminList = await listVisits({ companyId, includeArchived: true }, admin, pool);
    assert.equal(adminList.total, 2);

    // durum filtresi
    const byStatus = await listVisits({ companyId, visitStatus: 'planned', includeArchived: true }, admin, pool);
    assert.equal(byStatus.total, 1);
  });
});

test('23. createVisit public.visits satır sayısını değiştirmez (izolasyon)', { skip: SKIP_NO_DB }, async () => {
  const check = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const before = parseInt((await check.query('SELECT COUNT(*) AS c FROM public.visits')).rows[0].c, 10);
    await withTestSchema(async ({ pool }) => {
      const admin = await seedUser(pool, 'admin');
      const companyId = await seedCompany(pool, admin.id);
      await createVisit({ companyId, visitDate: '2026-03-15' }, admin, pool);
    });
    const after = parseInt((await check.query('SELECT COUNT(*) AS c FROM public.visits')).rows[0].c, 10);
    assert.equal(after, before, 'public.visits test çalışmasından etkilenmemeli');
  } finally {
    await check.end().catch(() => {});
  }
});
