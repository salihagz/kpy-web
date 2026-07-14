'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const path = require('node:path');

const createApp = require('../../api/src/app.js');

const mockPool = { healthCheck: async () => true };

let request;

before(async () => {
  const app = createApp(mockPool);
  request = supertest(app);
});

// Test 411
describe('Static serving — index', () => {
  test('GET / returns 200 and HTML', async (t) => {
    const res = await request.get('/');
    assert.equal(res.status, 200);
    assert.ok(
      (res.headers['content-type'] || '').includes('text/html'),
      'Content-Type should be text/html'
    );
  });

  // Test 412
  test('index.html contains #app element', async (t) => {
    const res = await request.get('/');
    assert.ok(res.text.includes('id="app"'), 'index.html must contain id="app"');
  });

  // Test 413
  test('T-ERA logo asset is accessible', async (t) => {
    const res = await request.get('/assets/images/t-era-logo.jpg');
    assert.equal(res.status, 200);
    assert.ok(
      (res.headers['content-type'] || '').includes('image/'),
      'Logo should be served as image'
    );
  });

  // Test 414
  test('CSS asset is accessible', async (t) => {
    const res = await request.get('/assets/css/variables.css');
    assert.equal(res.status, 200);
    assert.ok(
      (res.headers['content-type'] || '').includes('css') ||
      (res.headers['content-type'] || '').includes('text/'),
      'CSS should be served with text/css content-type'
    );
  });

  // Test 415
  test('JS asset is accessible', async (t) => {
    const res = await request.get('/assets/js/main.js');
    assert.equal(res.status, 200);
    assert.ok(
      (res.headers['content-type'] || '').includes('javascript') ||
      (res.headers['content-type'] || '').includes('text/'),
      'JS should be served'
    );
  });
});

// Test 416
describe('SPA fallback', () => {
  test('Unknown frontend route returns SPA HTML', async (t) => {
    const res = await request
      .get('/some/unknown/frontend/path')
      .set('Accept', 'text/html');
    assert.equal(res.status, 200);
    assert.ok(
      (res.headers['content-type'] || '').includes('text/html'),
      'SPA fallback should return HTML'
    );
    assert.ok(res.text.includes('id="app"'), 'SPA HTML should contain #app');
  });

  // Test 417
  test('Unknown API route returns JSON 404', async (t) => {
    const res = await request.get('/api/v1/nonexistent-endpoint');
    assert.equal(res.status, 404);
    assert.ok(
      (res.headers['content-type'] || '').includes('application/json'),
      'API 404 should be JSON'
    );
    assert.equal(res.body.ok, false);
  });

  // Test 418
  test('API route does not return frontend HTML', async (t) => {
    const res = await request.get('/api/v1/nonexistent-endpoint');
    assert.ok(
      !(res.headers['content-type'] || '').includes('text/html'),
      'API endpoints must not return HTML'
    );
  });

  // Test 419
  test('Directory traversal request is blocked', async (t) => {
    const res = await request.get('/assets/../../package.json');
    assert.notEqual(res.status, 200, 'Directory traversal should not return 200');
  });

  // Test 420
  test('Health endpoint continues to work', async (t) => {
    const res = await request.get('/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });
});
