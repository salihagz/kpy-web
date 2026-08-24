'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

// sector-format.js'i yükle ve window.KPYApp.SectorFormat'ı al.
function loadFormat() {
  const code = readFileSync(path.resolve(__dirname, '../public/assets/js/core/sector-format.js'), 'utf8');
  const win = { KPYApp: {} };
  new Function('window', code)(win);
  return win.KPYApp.SectorFormat;
}

describe('sector-format util', () => {
  const F = loadFormat();

  test('summaryLines markdown işaretlerini temizler', () => {
    const lines = F.summaryLines('## Performans\n- Global ortalama: %55-65\n**Kalın** metin');
    assert.equal(lines[0].text, 'Performans');
    assert.equal(lines[0].heading, true);
    assert.equal(lines[1].text, 'Global ortalama: %55-65');
    assert.equal(lines[1].heading, false);
    assert.equal(lines[2].text, 'Kalın metin');
  });

  test('summaryLines boş/whitespace satırları atar', () => {
    const lines = F.summaryLines('Bir\n\n   \nİki');
    assert.deepEqual(lines.map((l) => l.text), ['Bir', 'İki']);
  });

  test('summaryLines boş girdi → []', () => {
    assert.deepEqual(F.summaryLines(''), []);
    assert.deepEqual(F.summaryLines(null), []);
  });

  test('domain www. atar ve hostname döner', () => {
    assert.equal(F.domain('https://www.godlan.com/oee-benchmark-industry/'), 'godlan.com');
    assert.equal(F.domain('http://kpmg.com/tr/rapor'), 'kpmg.com');
    assert.equal(F.domain('değil-url'), '');
  });
});
