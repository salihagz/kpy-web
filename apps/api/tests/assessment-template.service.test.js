'use strict';

require('dotenv').config();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const { runMigrations } = require('../src/database/migration-runner');
const { seedKpyDefaultTemplate } = require('../../../database/seeds/seed_kpy_default_template');
const svc = require('../src/services/assessment-template.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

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

async function withSeededSchema(fn) {
  const schemaName = `test_ats_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const basePool = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new SchemaPool(basePool, schemaName);
  try {
    await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
    const { templateId } = await seedKpyDefaultTemplate(pool);
    // Audit FK'si için actor kullanıcılarını sabit ID'lerle oluştur.
    await seedUserWithId(pool, admin.id, 'admin');
    await seedUserWithId(pool, viewer.id, 'viewer');
    await seedUserWithId(pool, field.id, 'field_expert');
    return await fn({ pool, templateId });
  } finally {
    await basePool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

async function seedUserWithId(pool, id, role = 'admin') {
  const { hashPassword } = require('../src/auth/password');
  const { hash, salt } = await hashPassword('TestParola123!');
  await pool.query(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_algorithm, role, is_active)
     VALUES ($1, $2, 'Test User', $3, $4, 'scrypt', $5, true)`,
    [id, 'u_' + id.slice(0, 8), hash, salt, role]
  );
  return { id, role };
}

async function firstDimensionId(pool, code = '1') {
  const r = await pool.query(`SELECT id FROM assessment_dimensions WHERE dimension_code = $1`, [code]);
  return r.rows[0].id;
}
async function firstCriterionId(pool, code = '1.1') {
  const r = await pool.query(`SELECT id FROM assessment_criteria WHERE criterion_code = $1`, [code]);
  return r.rows[0].id;
}

const admin = { id: crypto.randomUUID(), role: 'admin' };
const viewer = { id: crypto.randomUUID(), role: 'viewer' };
const field = { id: crypto.randomUUID(), role: 'field_expert' };

// ═══ Template service ════════════════════════════════════════════════════════

test('1. listTemplates KPY_DEFAULT döner + dimension/criteria sayısı', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.listTemplates({}, viewer, pool);
    assert.equal(res.ok, true);
    const t = res.items.find((x) => x.templateCode === 'KPY_DEFAULT');
    assert.ok(t);
    assert.equal(t.dimensionCount, 6);
    assert.equal(t.criteriaCount, 30);
  });
});

test('2. listTemplates pasif template varsayılan gizler', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    await svc.setTemplateActive(templateId, false, admin, pool);
    const viewerList = await svc.listTemplates({}, viewer, pool);
    assert.equal(viewerList.items.find((x) => x.id === templateId), undefined);
  });
});

test('3. includeInactive yalnız yetkili (admin) için çalışır', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    await svc.setTemplateActive(templateId, false, admin, pool);
    // viewer includeInactive istese bile göremez.
    const viewerList = await svc.listTemplates({ includeInactive: true }, viewer, pool);
    assert.equal(viewerList.items.find((x) => x.id === templateId), undefined);
    // admin görebilir.
    const adminList = await svc.listTemplates({ includeInactive: true }, admin, pool);
    assert.ok(adminList.items.find((x) => x.id === templateId));
  });
});

test('4. getTemplateById detay + dimensions içerir', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const res = await svc.getTemplateById(templateId, viewer, pool);
    assert.equal(res.ok, true);
    assert.equal(res.template.templateCode, 'KPY_DEFAULT');
    assert.equal(res.template.dimensions.length, 6);
    assert.equal(res.template.dimensions[0].dimensionCode, '1');
  });
});

test('5. getTemplateById geçersiz UUID 400', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.getTemplateById('not-a-uuid', viewer, pool);
    assert.equal(res.status, 400);
  });
});

test('6. getTemplateById yok 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.getTemplateById(crypto.randomUUID(), viewer, pool);
    assert.equal(res.status, 404);
  });
});

test('7. setTemplateActive false→true çalışır ve changed döner', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const off = await svc.setTemplateActive(templateId, false, admin, pool);
    assert.equal(off.ok, true);
    assert.equal(off.changed, true);
    const noop = await svc.setTemplateActive(templateId, false, admin, pool);
    assert.equal(noop.changed, false);
    const on = await svc.setTemplateActive(templateId, true, admin, pool);
    assert.equal(on.changed, true);
  });
});

test('8. setTemplateActive viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const res = await svc.setTemplateActive(templateId, false, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('9. setTemplateActive field_expert 403 (manage yok)', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const res = await svc.setTemplateActive(templateId, false, field, pool);
    assert.equal(res.status, 403);
  });
});

test('10. setTemplateActive audit yazar', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    await svc.setTemplateActive(templateId, false, admin, pool);
    const r = await pool.query(`SELECT * FROM audit_logs WHERE action = 'TEMPLATE_DEACTIVATED' AND entity_id = $1`, [templateId]);
    assert.equal(r.rows.length, 1);
    await svc.setTemplateActive(templateId, true, admin, pool);
    const r2 = await pool.query(`SELECT * FROM audit_logs WHERE action = 'TEMPLATE_ACTIVATED' AND entity_id = $1`, [templateId]);
    assert.equal(r2.rows.length, 1);
  });
});

test('11. setTemplateActive yok 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.setTemplateActive(crypto.randomUUID(), false, admin, pool);
    assert.equal(res.status, 404);
  });
});

// ═══ Dimension service ═══════════════════════════════════════════════════════

test('12. listDimensions 8 boyut display_order sırasıyla', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const res = await svc.listDimensions(templateId, {}, viewer, pool);
    assert.equal(res.items.length, 6);
    assert.deepEqual(res.items.map((d) => d.dimensionCode), ['1', '2', '3', '4', '5', '6']);
    assert.equal(res.items[0].criteriaCount, 7);
  });
});

test('13. listDimensions field_expert okuyabilir', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const res = await svc.listDimensions(templateId, {}, field, pool);
    assert.equal(res.ok, true);
    assert.equal(res.items.length, 6);
  });
});

test('14. listDimensions pasif boyut varsayılan gizlenir', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool, templateId }) => {
    const dimId = await firstDimensionId(pool, '1');
    await svc.setDimensionActive(dimId, false, admin, pool);
    const viewerList = await svc.listDimensions(templateId, {}, viewer, pool);
    assert.equal(viewerList.items.length, 5);
    const adminList = await svc.listDimensions(templateId, { includeInactive: true }, admin, pool);
    assert.equal(adminList.items.length, 6);
  });
});

test('15. listDimensions yok template 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.listDimensions(crypto.randomUUID(), {}, viewer, pool);
    assert.equal(res.status, 404);
  });
});

test('16. getDimensionById detay + criteriaCount', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '1');
    const res = await svc.getDimensionById(dimId, viewer, pool);
    assert.equal(res.ok, true);
    assert.equal(res.dimension.dimensionCode, '1');
    assert.equal(res.dimension.criteriaCount, 7);
    assert.equal(res.dimension.weight, 1);
  });
});

test('17. getDimensionById yok 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.getDimensionById(crypto.randomUUID(), viewer, pool);
    assert.equal(res.status, 404);
  });
});

test('18. setDimensionActive çalışır + audit', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '3');
    const res = await svc.setDimensionActive(dimId, false, admin, pool);
    assert.equal(res.ok, true);
    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'DIMENSION_DEACTIVATED' AND entity_id = $1`, [dimId]);
    assert.equal(audit.rows.length, 1);
  });
});

test('19. setDimensionActive viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '1');
    const res = await svc.setDimensionActive(dimId, false, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('20. pasif boyut viewer detayında 404, admin görebilir', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '1');
    await svc.setDimensionActive(dimId, false, admin, pool);
    assert.equal((await svc.getDimensionById(dimId, viewer, pool)).status, 404);
    assert.equal((await svc.getDimensionById(dimId, admin, pool)).ok, true);
  });
});

// ═══ Criteria service ════════════════════════════════════════════════════════

test('21. listCriteria dimension için 5 kriter display_order sırasıyla', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '1');
    const res = await svc.listCriteria(dimId, {}, viewer, pool);
    assert.equal(res.items.length, 7);
    assert.deepEqual(res.items.map((c) => c.criterionCode), ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7']);
  });
});

test('22. listCriteria score_type/min/max/required döner', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '1');
    const res = await svc.listCriteria(dimId, {}, viewer, pool);
    const c = res.items[0];
    assert.equal(c.scoreType, 'scale');
    assert.equal(c.minScore, 1);
    assert.equal(c.maxScore, 5);
    assert.equal(c.isRequired, true);
  });
});

test('23. listCriteria pasif kriter varsayılan gizlenir', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const dimId = await firstDimensionId(pool, '1');
    const critId = await firstCriterionId(pool, '1.1');
    await svc.setCriterionActive(critId, false, admin, pool);
    assert.equal((await svc.listCriteria(dimId, {}, viewer, pool)).items.length, 6);
    assert.equal((await svc.listCriteria(dimId, { includeInactive: true }, admin, pool)).items.length, 7);
  });
});

test('24. listCriteria yok dimension 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.listCriteria(crypto.randomUUID(), {}, viewer, pool);
    assert.equal(res.status, 404);
  });
});

test('25. getCriterionById detay + rubrik description', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const critId = await firstCriterionId(pool, '1.1');
    const res = await svc.getCriterionById(critId, viewer, pool);
    assert.equal(res.ok, true);
    assert.equal(res.criterion.criterionCode, '1.1');
    assert.equal(res.criterion.criterionName, 'Kurumsal hedef belirleme');
    assert.match(res.criterion.description, /1:/);
  });
});

test('26. getCriterionById yok 404', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const res = await svc.getCriterionById(crypto.randomUUID(), viewer, pool);
    assert.equal(res.status, 404);
  });
});

test('27. setCriterionActive çalışır + audit', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const critId = await firstCriterionId(pool, '1.2');
    const res = await svc.setCriterionActive(critId, false, admin, pool);
    assert.equal(res.ok, true);
    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'CRITERION_DEACTIVATED' AND entity_id = $1`, [critId]);
    assert.equal(audit.rows.length, 1);
  });
});

test('28. setCriterionActive viewer 403', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const critId = await firstCriterionId(pool, '1.1');
    const res = await svc.setCriterionActive(critId, false, viewer, pool);
    assert.equal(res.status, 403);
  });
});

test('29. setCriterionActive field_expert 403', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const critId = await firstCriterionId(pool, '1.1');
    const res = await svc.setCriterionActive(critId, false, field, pool);
    assert.equal(res.status, 403);
  });
});

test('30. pasif kriter viewer detayında 404, admin görebilir', { skip: SKIP_NO_DB }, async () => {
  await withSeededSchema(async ({ pool }) => {
    const critId = await firstCriterionId(pool, '1.1');
    await svc.setCriterionActive(critId, false, admin, pool);
    assert.equal((await svc.getCriterionById(critId, viewer, pool)).status, 404);
    assert.equal((await svc.getCriterionById(critId, admin, pool)).ok, true);
  });
});

test('31. public.assessment_dimensions izolasyon (değişmez)', { skip: SKIP_NO_DB }, async () => {
  const check = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const before = parseInt((await check.query('SELECT COUNT(*) c FROM public.assessment_dimensions')).rows[0].c, 10);
    await withSeededSchema(async ({ pool }) => { await svc.listTemplates({}, admin, pool); });
    const after = parseInt((await check.query('SELECT COUNT(*) c FROM public.assessment_dimensions')).rows[0].c, 10);
    assert.equal(after, before);
  } finally {
    await check.end().catch(() => {});
  }
});
