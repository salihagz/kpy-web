'use strict';

require('dotenv').config();

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');

const createApp = require('../src/app');

const connectedPool = {
  healthCheck: async () => true,
};

const disconnectedPool = {
  healthCheck: async () => {
    throw new Error('Connection refused');
  },
};

const connectedApp = createApp(connectedPool);
const disconnectedApp = createApp(disconnectedPool);

describe('GET /api/v1/health', () => {
  test('1. Route exists (not 404)', async () => {
    const res = await supertest(connectedApp).get('/api/v1/health');
    assert.notEqual(res.status, 404, 'Route should exist');
  });

  test('2. Returns 200 when database is connected', async () => {
    const res = await supertest(connectedApp).get('/api/v1/health');
    assert.equal(res.status, 200);
  });

  test('3. ok is true', async () => {
    const res = await supertest(connectedApp).get('/api/v1/health');
    assert.equal(res.body.ok, true);
  });

  test('4. database field is "connected"', async () => {
    const res = await supertest(connectedApp).get('/api/v1/health');
    assert.equal(res.body.database, 'connected');
  });

  test('5. timestamp is valid ISO-8601', async () => {
    const res = await supertest(connectedApp).get('/api/v1/health');
    assert.equal(typeof res.body.timestamp, 'string', 'timestamp must be a string');
    const parsed = new Date(res.body.timestamp);
    assert.ok(!Number.isNaN(parsed.getTime()), 'timestamp must be a valid date');
    assert.ok(
      res.body.timestamp === parsed.toISOString(),
      'timestamp must be ISO-8601 format',
    );
  });

  test('6. Response does not expose connection credentials', async () => {
    const res = await supertest(connectedApp).get('/api/v1/health');
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('DATABASE_URL'), 'must not expose DATABASE_URL');
    assert.ok(!body.includes('postgresql://'), 'must not expose connection string');
    assert.ok(!body.toLowerCase().includes('password'), 'must not expose password keyword');
  });

  test('7. Unknown endpoint returns 404 with ok:false', async () => {
    const res = await supertest(connectedApp).get('/api/v1/unknown-route');
    assert.equal(res.status, 404);
    assert.equal(res.body.ok, false);
  });

  test('8. Returns 503 when database is disconnected', async () => {
    const res = await supertest(disconnectedApp).get('/api/v1/health');
    assert.equal(res.status, 503);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.database, 'disconnected');
  });
});
