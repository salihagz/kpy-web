'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  buildAnthropicReportSchema,
  ANTHROPIC_REPORT_SCHEMA_VERSION,
} = require('../src/models/ai-report-anthropic-schema');
const {
  AI_REPORT_OUTPUT_SCHEMA_VERSION,
  AI_REPORT_RISK_SEVERITIES,
  AI_REPORT_ACTION_TIMEFRAMES,
  AI_REPORT_CONFIDENCE_LEVELS,
  AI_REPORT_LIMITS,
} = require('../src/models/ai-report-output.constants');

const SCHEMA_SRC_PATH = path.join(__dirname, '../src/models/ai-report-anthropic-schema.js');

const FORBIDDEN_KEYS = ['password', 'hash', 'salt', 'session', 'csrf', 'token', 'apikey', 'databaseurl', 'sessionsecret', 'authorization', 'cookie', 'secret'];

const UNSUPPORTED_KEYWORDS = ['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern'];

// Şemayı gezerek her object node ve tüm anahtarları toplar.
function walkNodes(node, visit, keyPath = '$') {
  visit(node, keyPath);
  if (Array.isArray(node)) {
    node.forEach((n, i) => walkNodes(n, visit, `${keyPath}[${i}]`));
  } else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) walkNodes(node[k], visit, `${keyPath}.${k}`);
  }
}

// JSON Schema "object" tipli node'ları toplar.
function collectObjectSchemas(schema) {
  const out = [];
  walkNodes(schema, (node) => {
    if (node && typeof node === 'object' && !Array.isArray(node) && node.type === 'object') out.push(node);
  });
  return out;
}

// ══════════════════════════════════════════════════════════════════════════════

test('1. Şema dosyası vardır', () => assert.ok(fs.existsSync(SCHEMA_SRC_PATH)));

test('2. Top-level object tiptir', () => {
  const s = buildAnthropicReportSchema();
  assert.equal(s.type, 'object');
});

test('3. Top-level additionalProperties=false', () => {
  const s = buildAnthropicReportSchema();
  assert.equal(s.additionalProperties, false);
});

test('4. Tüm zorunlu üst düzey alanlar required içindedir', () => {
  const s = buildAnthropicReportSchema();
  const expected = [
    'schemaVersion', 'executiveSummary', 'strengths', 'developmentAreas', 'risks',
    'priorityActions', 'comparisonCommentary', 'shortTermRoadmap', 'mediumTermRoadmap',
    'dataQualityWarnings', 'confidenceLevel', 'disclaimer',
  ];
  for (const f of expected) {
    assert.ok(s.required.includes(f), `required eksik: ${f}`);
    assert.ok(Object.prototype.hasOwnProperty.call(s.properties, f), `property eksik: ${f}`);
  }
});

test('5. Nested tüm object node additionalProperties=false', () => {
  const s = buildAnthropicReportSchema();
  const objects = collectObjectSchemas(s);
  assert.ok(objects.length >= 6); // top + strengths/dev/risk/action/roadmap/warning item
  for (const o of objects) assert.equal(o.additionalProperties, false, 'additionalProperties false değil');
});

test('6. schemaVersion sabittir (const) ve doğru değerdedir', () => {
  const s = buildAnthropicReportSchema();
  assert.equal(s.properties.schemaVersion.const, AI_REPORT_OUTPUT_SCHEMA_VERSION);
  assert.equal(ANTHROPIC_REPORT_SCHEMA_VERSION, AI_REPORT_OUTPUT_SCHEMA_VERSION);
  assert.equal(s.properties.schemaVersion.const, '1.0');
});

test('7. Confidence enum constants ile uyumludur', () => {
  const s = buildAnthropicReportSchema();
  assert.deepEqual(s.properties.confidenceLevel.enum, [...AI_REPORT_CONFIDENCE_LEVELS]);
});

test('8. Risk severity enum uyumludur', () => {
  const s = buildAnthropicReportSchema();
  assert.deepEqual(s.properties.risks.items.properties.severity.enum, [...AI_REPORT_RISK_SEVERITIES]);
});

test('9. Action timeframe enum uyumludur', () => {
  const s = buildAnthropicReportSchema();
  assert.deepEqual(s.properties.priorityActions.items.properties.timeframe.enum, [...AI_REPORT_ACTION_TIMEFRAMES]);
});

test('10. JSON serialize edilebilir (deepEqual round-trip)', () => {
  const s = buildAnthropicReportSchema();
  const round = JSON.parse(JSON.stringify(s));
  assert.deepEqual(round, s);
});

test('11. Şema secret alan içermez', () => {
  const s = buildAnthropicReportSchema();
  walkNodes(s, (node, p) => {
    if (typeof node === 'string') {
      const nk = node.toLowerCase().replace(/[^a-z0-9]/g, '');
      // property adları ve enum değerleri güvenli olmalı
      for (const f of FORBIDDEN_KEYS) {
        assert.ok(!nk.includes(f) || node === 'json_schema', `yasak içerik: ${p}=${node}`);
      }
    }
  });
  // property anahtarları da güvenli
  const objects = collectObjectSchemas(s);
  for (const o of objects) {
    for (const key of Object.keys(o.properties || {})) {
      const nk = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      assert.ok(!FORBIDDEN_KEYS.some((f) => nk.includes(f)), `yasak property: ${key}`);
    }
  }
});

test('12. Desteklenmeyen minimum/maximum doğrudan gönderilmez', () => {
  const s = buildAnthropicReportSchema();
  walkNodes(s, (node) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      assert.ok(!('minimum' in node), 'minimum bulundu');
      assert.ok(!('maximum' in node), 'maximum bulundu');
      assert.ok(!('multipleOf' in node), 'multipleOf bulundu');
    }
  });
});

test('13. Desteklenmeyen minLength/maxLength (ve min/maxItems, pattern) doğrudan gönderilmez', () => {
  const s = buildAnthropicReportSchema();
  walkNodes(s, (node) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      for (const kw of ['minLength', 'maxLength', 'minItems', 'maxItems', 'pattern']) {
        assert.ok(!(kw in node), `${kw} bulundu`);
      }
    }
  });
});

test('13b. Kaynak dosyada desteklenmeyen JSON Schema anahtarları property olarak kullanılmaz', () => {
  const src = fs.readFileSync(SCHEMA_SRC_PATH, 'utf8');
  const built = buildAnthropicReportSchema();
  // Üretilen şemada hiçbir desteklenmeyen anahtar olmamalı (kaynak yorumları serbest).
  walkNodes(built, (node) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      for (const kw of UNSUPPORTED_KEYWORDS) assert.ok(!(kw in node));
    }
  });
  assert.ok(src.includes('additionalProperties'));
});

test('14. Backend full validation constants değişmemiştir', () => {
  // Şema üretimi limit/severity/timeframe/confidence sabitlerini MUTATE etmez.
  const limitsSnapshot = JSON.stringify(AI_REPORT_LIMITS);
  const sevSnapshot = JSON.stringify(AI_REPORT_RISK_SEVERITIES);
  const tfSnapshot = JSON.stringify(AI_REPORT_ACTION_TIMEFRAMES);
  const confSnapshot = JSON.stringify(AI_REPORT_CONFIDENCE_LEVELS);
  const s = buildAnthropicReportSchema();
  s.properties.confidenceLevel.enum.push('HACKED'); // döndürülen kopya değişse bile...
  assert.equal(JSON.stringify(AI_REPORT_LIMITS), limitsSnapshot);
  assert.equal(JSON.stringify(AI_REPORT_RISK_SEVERITIES), sevSnapshot);
  assert.equal(JSON.stringify(AI_REPORT_ACTION_TIMEFRAMES), tfSnapshot);
  assert.equal(JSON.stringify(AI_REPORT_CONFIDENCE_LEVELS), confSnapshot);
  // ...bir sonraki üretim temizdir.
  assert.deepEqual(buildAnthropicReportSchema().properties.confidenceLevel.enum, [...AI_REPORT_CONFIDENCE_LEVELS]);
});

test('15. Her çağrı bağımsız (taze) nesne döndürür; mutate izole', () => {
  const a = buildAnthropicReportSchema();
  const b = buildAnthropicReportSchema();
  assert.notEqual(a, b);
  assert.notEqual(a.properties, b.properties);
  a.properties.executiveSummary.type = 'integer';
  a.required.push('zzz');
  assert.equal(b.properties.executiveSummary.type, 'string');
  assert.ok(!b.required.includes('zzz'));
});

test('16. Scored item şeması title/evidence/dimensionCode/score içerir (score number)', () => {
  const s = buildAnthropicReportSchema();
  for (const field of ['strengths', 'developmentAreas']) {
    const it = s.properties[field].items;
    assert.equal(it.type, 'object');
    assert.deepEqual(it.required, ['title', 'evidence', 'dimensionCode', 'score']);
    assert.equal(it.properties.score.type, 'number');
    assert.equal(it.properties.title.type, 'string');
  }
});

test('17. priorityActions.priority integer, relatedDimensionCodes string dizisi', () => {
  const s = buildAnthropicReportSchema();
  const it = s.properties.priorityActions.items;
  assert.equal(it.properties.priority.type, 'integer');
  assert.equal(it.properties.relatedDimensionCodes.type, 'array');
  assert.equal(it.properties.relatedDimensionCodes.items.type, 'string');
});

test('18. roadmap item order integer + action string; warning code/message string', () => {
  const s = buildAnthropicReportSchema();
  for (const field of ['shortTermRoadmap', 'mediumTermRoadmap']) {
    const it = s.properties[field].items;
    assert.deepEqual(it.required, ['order', 'action']);
    assert.equal(it.properties.order.type, 'integer');
    assert.equal(it.properties.action.type, 'string');
  }
  const w = s.properties.dataQualityWarnings.items;
  assert.deepEqual(w.required, ['code', 'message']);
  assert.equal(w.properties.code.type, 'string');
  assert.equal(w.properties.message.type, 'string');
});
