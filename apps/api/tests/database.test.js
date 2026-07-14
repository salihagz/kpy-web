'use strict';

require('dotenv').config();

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SKIP_NO_DB = !HAS_DB && 'DATABASE_URL not set — create .env from .env.example to run live tests';

const dbPool = require('../src/database/pool');

describe('Database pool', () => {
  test('1. Pool module exports expected functions', () => {
    assert.equal(typeof dbPool.query, 'function', 'query should be a function');
    assert.equal(typeof dbPool.connect, 'function', 'connect should be a function — production sözleşmesi');
    assert.equal(typeof dbPool.healthCheck, 'function', 'healthCheck should be a function');
    assert.equal(typeof dbPool.closePool, 'function', 'closePool should be a function');
  });

  test('2. SELECT 1 returns a result row', { skip: SKIP_NO_DB }, async () => {
    const res = await dbPool.query('SELECT 1 AS ok');
    assert.equal(res.rows.length, 1, 'should return exactly one row');
  });

  test('3. healthCheck() returns true when connected', { skip: SKIP_NO_DB }, async () => {
    const result = await dbPool.healthCheck();
    assert.equal(result, true, 'healthCheck should return true');
  });

  test('4. Invalid connection string produces an Error (not a crash)', async () => {
    const bad = new Pool({
      connectionString: 'postgresql://nobody:none@127.0.0.1:9999/ghost',
      connectionTimeoutMillis: 500,
    });
    let caught = null;
    try {
      await bad.query('SELECT 1');
    } catch (err) {
      caught = err;
    } finally {
      await bad.end().catch(() => {});
    }
    assert.ok(caught instanceof Error, 'should throw an Error instance');
  });

  test('5. Error message does not expose the password', async () => {
    const MARKER = 'MY_SECRET_MARKER_PWD';
    const bad = new Pool({
      connectionString: `postgresql://user:${MARKER}@127.0.0.1:9999/db`,
      connectionTimeoutMillis: 500,
    });
    let errMessage = '';
    try {
      await bad.query('SELECT 1');
    } catch (err) {
      errMessage = err.message;
    } finally {
      await bad.end().catch(() => {});
    }
    assert.ok(
      !errMessage.includes(MARKER),
      `Error message must not contain password: "${errMessage}"`,
    );
  });

  test('6. Pool closes safely without error', { skip: SKIP_NO_DB }, async () => {
    const tmp = new Pool({ connectionString: process.env.DATABASE_URL });
    await tmp.query('SELECT 1');
    await assert.doesNotReject(async () => {
      await tmp.end();
    }, 'pool.end() should resolve without error');
  });
});
