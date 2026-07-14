'use strict';

require('dotenv').config();

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const crypto = require('node:crypto');
const path = require('node:path');

const dbPool = require('../src/database/pool');
const { runMigrations } = require('../src/database/migration-runner');
const { createFirstAdmin, login } = require('../src/services/auth.service');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set';
const MIGRATIONS_DIR = path.join(__dirname, '../../../database/migrations');

// Isolated schema helper — same pattern as auth.service.test.js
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
  const schemaName = `test_dba_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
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

// ══════════════════════════════════════════════
// 1. Statik adapter sözleşmesi
// ══════════════════════════════════════════════

describe('DB adapter sözleşmesi — statik', () => {
  test('1. Production adapter connect fonksiyonu export eder', () => {
    assert.equal(
      typeof dbPool.connect,
      'function',
      'pool.connect is not a function hatası oluşmaması için connect export edilmeli'
    );
  });

  test('2. Production adapter query fonksiyonu export eder', () => {
    assert.equal(typeof dbPool.query, 'function');
  });

  test('3. Production adapter healthCheck fonksiyonu export eder', () => {
    assert.equal(typeof dbPool.healthCheck, 'function');
  });

  test('4. Production adapter closePool fonksiyonu export eder', () => {
    assert.equal(typeof dbPool.closePool, 'function');
  });
});

// ══════════════════════════════════════════════
// 2. Canlı DB — adapter davranışı
// ══════════════════════════════════════════════

describe('DB adapter — canlı bağlantı', () => {
  test('5. connect() çağrılabilir ve PostgreSQL client döndürür', { skip: SKIP_NO_DB }, async () => {
    const client = await dbPool.connect();
    try {
      assert.equal(typeof client.query, 'function', 'client.query function olmalı');
      assert.equal(typeof client.release, 'function', 'client.release function olmalı');
      const res = await client.query('SELECT 1 AS ok');
      assert.equal(parseInt(res.rows[0].ok, 10), 1);
    } finally {
      client.release();
    }
  });

  test('6. connect() üzerinden BEGIN/COMMIT transaction çalışır', { skip: SKIP_NO_DB }, async () => {
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query('SELECT 2 + 2 AS result');
      assert.equal(parseInt(res.rows[0].result, 10), 4);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  test('7. Health check connect() kullanımından sonra çalışmaya devam eder', { skip: SKIP_NO_DB }, async () => {
    const client = await dbPool.connect();
    client.release();
    const result = await dbPool.healthCheck();
    assert.equal(result, true);
  });

  test('8. Hassas bağlantı bilgileri hata mesajına girmez', async () => {
    const MARKER = 'MY_SECRET_PASSWORD_MARKER_8X';
    const bad = new Pool({
      connectionString: `postgresql://user:${MARKER}@127.0.0.1:9999/db`,
      connectionTimeoutMillis: 500,
    });
    let errMsg = '';
    try {
      await bad.connect();
    } catch (err) {
      errMsg = err.message;
    } finally {
      await bad.end().catch(() => {});
    }
    assert.ok(!errMsg.includes(MARKER), 'Bağlantı parolası hata mesajına girmemeli');
  });
});

// ══════════════════════════════════════════════
// 3. Auth service — gerçek adapter regresyon
// ══════════════════════════════════════════════

describe('Auth service — production adapter ile regresyon testleri', () => {
  test('9. createFirstAdmin — pool.connect is not a function hatası oluşmaz', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      let thrown = null;
      try {
        await createFirstAdmin({
          username: 'regressadmin',
          fullName: 'Regression Admin',
          password: 'StrongPass123!',
          passwordConfirmation: 'StrongPass123!',
        }, pool);
      } catch (err) {
        thrown = err;
      }

      if (thrown) {
        assert.ok(
          !thrown.message.includes('pool.connect is not a function'),
          `Regresyon: pool.connect is not a function hatası yaşandı — pool.js connect() export etmeli. Hata: ${thrown.message}`
        );
        throw thrown;
      }
    });
  });

  test('10. createFirstAdmin gerçek adapter ile başarıyla tamamlanır', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      const result = await createFirstAdmin({
        username: 'firstadmin',
        fullName: 'First Admin',
        password: 'StrongPass123!',
        passwordConfirmation: 'StrongPass123!',
      }, pool);

      assert.equal(result.ok, true, 'İlk admin oluşturulmalı');
      assert.ok(result.user, 'User nesnesi dönmeli');
      assert.equal(result.user.username, 'firstadmin');
      assert.equal(result.user.role, 'admin');

      const serialized = JSON.stringify(result);
      assert.ok(!serialized.includes('hash'), 'hash response\'a girmemeli');
      assert.ok(!serialized.includes('salt'), 'salt response\'a girmemeli');
      assert.ok(!serialized.includes('password'), 'password response\'a girmemeli');
    });
  });

  test('11. login transaction gerçek adapter ile başarıyla tamamlanır', { skip: SKIP_NO_DB }, async () => {
    await withTestSchema(async ({ pool }) => {
      await createFirstAdmin({
        username: 'logintest',
        fullName: 'Login Test',
        password: 'StrongPass123!',
        passwordConfirmation: 'StrongPass123!',
      }, pool);

      const result = await login({ username: 'logintest', password: 'StrongPass123!' }, pool);

      assert.equal(result.ok, true, 'Giriş başarılı olmalı');
      assert.ok(result.user, 'User nesnesi dönmeli');
      assert.equal(result.user.username, 'logintest');

      const serialized = JSON.stringify(result);
      assert.ok(!serialized.includes('hash'), 'hash response\'a girmemeli');
      assert.ok(!serialized.includes('salt'), 'salt response\'a girmemeli');
    });
  });
});
