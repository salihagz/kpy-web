'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const REPO_DIR = path.resolve(__dirname, '../public/assets/js/repositories');

function makeApiSpy() {
  const calls = [];
  const ApiClient = {
    calls,
    get: function (url) { calls.push({ method: 'GET', url }); return Promise.resolve({ ok: true }); },
    post: function (url, body) { calls.push({ method: 'POST', url, body }); return Promise.resolve({ ok: true }); },
    put: function (url, body) { calls.push({ method: 'PUT', url, body }); return Promise.resolve({ ok: true }); },
    patch: function (url, body) { calls.push({ method: 'PATCH', url, body }); return Promise.resolve({ ok: true }); },
    del: function (url) { calls.push({ method: 'DELETE', url }); return Promise.resolve({ ok: true }); },
  };
  return ApiClient;
}

function loadRepo(filename, apiSpy) {
  const mockWindow = { KPYApp: { ApiClient: apiSpy } };
  const code = readFileSync(path.join(REPO_DIR, filename), 'utf8');
  new Function('window', code)(mockWindow);
  return mockWindow.KPYApp;
}

// ══════════════════════════════════════════════
// VisitsRepository
// ══════════════════════════════════════════════

describe('VisitsRepository', () => {
  test('is an IIFE with use strict', () => {
    const code = readFileSync(path.join(REPO_DIR, 'visits.repository.js'), 'utf8');
    assert.ok(code.startsWith('(function'), 'Must be an IIFE');
    assert.ok(code.includes("'use strict'"), 'Must use strict mode');
  });

  test('exposes all methods', () => {
    const { VisitsRepository } = loadRepo('visits.repository.js', makeApiSpy());
    ['list', 'get', 'create', 'update', 'archive', 'restore'].forEach((m) => {
      assert.equal(typeof VisitsRepository[m], 'function', m + ' must be a function');
    });
  });

  test('list() calls GET /visits with query string', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.list({ visitStatus: 'planned', limit: 50 });
    assert.equal(spy.calls[0].method, 'GET');
    assert.ok(spy.calls[0].url.startsWith('/visits?'), 'Must GET /visits with qs');
    assert.ok(spy.calls[0].url.includes('visitStatus=planned'));
  });

  test('list() with no filters calls GET /visits', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.list();
    assert.equal(spy.calls[0].url, '/visits');
  });

  test('get() calls GET /visits/:id', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.get('v-1');
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/visits/v-1');
  });

  test('create() calls POST /visits with body', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.create({ companyId: 'c-1', visitDate: '2026-07-10' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/visits');
    assert.equal(spy.calls[0].body.companyId, 'c-1');
  });

  test('update() calls PUT /visits/:id with body', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.update('v-1', { visitStatus: 'completed' });
    assert.equal(spy.calls[0].method, 'PUT');
    assert.equal(spy.calls[0].url, '/visits/v-1');
  });

  test('archive() calls POST /visits/:id/archive', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.archive('v-1');
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/visits/v-1/archive');
  });

  test('restore() calls POST /visits/:id/restore', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.restore('v-1');
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/visits/v-1/restore');
  });

  test('encodes id in path', async () => {
    const spy = makeApiSpy();
    const { VisitsRepository } = loadRepo('visits.repository.js', spy);
    await VisitsRepository.get('a b/c');
    assert.ok(spy.calls[0].url.includes('a%20b%2Fc'), 'Must encodeURIComponent id');
  });
});

// ══════════════════════════════════════════════
// AssessmentsRepository
// ══════════════════════════════════════════════

describe('AssessmentsRepository', () => {
  test('exposes all methods', () => {
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', makeApiSpy());
    ['list', 'get', 'create', 'update', 'archive', 'restore', 'listScores',
     'upsertScore', 'deleteScore', 'calculateSummary', 'getSummary'].forEach((m) => {
      assert.equal(typeof AssessmentsRepository[m], 'function', m + ' must be a function');
    });
  });

  test('list() calls GET /assessments with qs', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.list({ assessmentStatus: 'draft' });
    assert.equal(spy.calls[0].method, 'GET');
    assert.ok(spy.calls[0].url.includes('/assessments?'));
    assert.ok(spy.calls[0].url.includes('assessmentStatus=draft'));
  });

  test('get() calls GET /assessments/:id', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.get('a-1');
    assert.equal(spy.calls[0].url, '/assessments/a-1');
  });

  test('create() calls POST /assessments', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.create({ companyId: 'c', templateId: 't' });
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/assessments');
    assert.equal(spy.calls[0].body.templateId, 't');
  });

  test('update() calls PUT /assessments/:id', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.update('a-1', { notes: 'x' });
    assert.equal(spy.calls[0].method, 'PUT');
    assert.equal(spy.calls[0].url, '/assessments/a-1');
  });

  test('archive() calls POST /assessments/:id/archive', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.archive('a-1');
    assert.equal(spy.calls[0].url, '/assessments/a-1/archive');
  });

  test('restore() calls POST /assessments/:id/restore', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.restore('a-1');
    assert.equal(spy.calls[0].url, '/assessments/a-1/restore');
  });

  test('listScores() calls GET /assessments/:id/scores', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.listScores('a-1');
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/assessments/a-1/scores');
  });

  test('upsertScore() calls PUT /assessments/:id/scores with body', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.upsertScore('a-1', { criterionId: 'cr-1', numericScore: 4 });
    assert.equal(spy.calls[0].method, 'PUT');
    assert.equal(spy.calls[0].url, '/assessments/a-1/scores');
    assert.equal(spy.calls[0].body.numericScore, 4);
  });

  test('deleteScore() calls DELETE /assessments/:id/scores/:criterionId', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.deleteScore('a-1', 'cr-1');
    assert.equal(spy.calls[0].method, 'DELETE');
    assert.equal(spy.calls[0].url, '/assessments/a-1/scores/cr-1');
  });

  test('calculateSummary() calls POST /assessments/:id/calculate-summary', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.calculateSummary('a-1');
    assert.equal(spy.calls[0].method, 'POST');
    assert.equal(spy.calls[0].url, '/assessments/a-1/calculate-summary');
  });

  test('getSummary() calls GET /assessments/:id/summary', async () => {
    const spy = makeApiSpy();
    const { AssessmentsRepository } = loadRepo('assessments.repository.js', spy);
    await AssessmentsRepository.getSummary('a-1');
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/assessments/a-1/summary');
  });
});

// ══════════════════════════════════════════════
// AssessmentTemplatesRepository
// ══════════════════════════════════════════════

describe('AssessmentTemplatesRepository', () => {
  test('exposes all methods', () => {
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', makeApiSpy());
    ['list', 'get', 'listDimensions', 'getDimension', 'listCriteria', 'getCriterion'].forEach((m) => {
      assert.equal(typeof AssessmentTemplatesRepository[m], 'function', m + ' must be a function');
    });
  });

  test('list() calls GET /assessment-templates', async () => {
    const spy = makeApiSpy();
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', spy);
    await AssessmentTemplatesRepository.list({});
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/assessment-templates');
  });

  test('get() calls GET /assessment-templates/:id', async () => {
    const spy = makeApiSpy();
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', spy);
    await AssessmentTemplatesRepository.get('t-1');
    assert.equal(spy.calls[0].url, '/assessment-templates/t-1');
  });

  test('listDimensions() calls GET /assessment-templates/:tid/dimensions', async () => {
    const spy = makeApiSpy();
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', spy);
    await AssessmentTemplatesRepository.listDimensions('t-1', {});
    assert.equal(spy.calls[0].method, 'GET');
    assert.equal(spy.calls[0].url, '/assessment-templates/t-1/dimensions');
  });

  test('getDimension() calls GET /assessment-dimensions/:id', async () => {
    const spy = makeApiSpy();
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', spy);
    await AssessmentTemplatesRepository.getDimension('d-1');
    assert.equal(spy.calls[0].url, '/assessment-dimensions/d-1');
  });

  test('listCriteria() calls GET /assessment-dimensions/:did/criteria', async () => {
    const spy = makeApiSpy();
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', spy);
    await AssessmentTemplatesRepository.listCriteria('d-1', {});
    assert.equal(spy.calls[0].url, '/assessment-dimensions/d-1/criteria');
  });

  test('getCriterion() calls GET /assessment-criteria/:id', async () => {
    const spy = makeApiSpy();
    const { AssessmentTemplatesRepository } = loadRepo('assessment-templates.repository.js', spy);
    await AssessmentTemplatesRepository.getCriterion('cr-1');
    assert.equal(spy.calls[0].url, '/assessment-criteria/cr-1');
  });
});

// ══════════════════════════════════════════════
// CSRF centrality — repos delegate to ApiClient (no manual CSRF headers)
// ══════════════════════════════════════════════

describe('Repositories — CSRF centrality', () => {
  const files = ['visits.repository.js', 'assessments.repository.js', 'assessment-templates.repository.js'];

  files.forEach((f) => {
    test(f + ' delegates to ApiClient (no manual X-CSRF-Token)', () => {
      const code = readFileSync(path.join(REPO_DIR, f), 'utf8');
      assert.ok(!code.includes('X-CSRF-Token'), 'Repo must not set CSRF header manually');
      assert.ok(code.includes('ApiClient'), 'Repo must delegate to ApiClient');
    });

    test(f + ' does not use fetch directly', () => {
      const code = readFileSync(path.join(REPO_DIR, f), 'utf8');
      assert.ok(!/\bfetch\s*\(/.test(code), 'Repo must not call fetch directly');
    });
  });
});
