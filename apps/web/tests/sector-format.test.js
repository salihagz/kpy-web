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

  test('uzun tek satır cümlelere bölünür', () => {
    const long = 'Sektörde OEE ortalaması %55-65 aralığındadır. Dünya standardı eşik %85 üzeridir. '
      + 'Türkiye imalatında dijitalleşme hızla artmaktadır. Verimlilik yatırımları öncelikli hale gelmiştir.';
    const lines = F.summaryLines(long);
    assert.ok(lines.length >= 3, 'birden çok cümleye bölünmeli');
    assert.equal(lines[0].text, 'Sektörde OEE ortalaması %55-65 aralığındadır.');
    // Ondalık/yüzde bölünmemeli
    assert.ok(lines.some((l) => l.text.indexOf('%55-65') !== -1));
  });

  test('kısa satır bölünmez', () => {
    const lines = F.summaryLines('Kısa bir cümle. İkinci.');
    assert.equal(lines.length, 1, 'SENTENCE_SPLIT_MIN altındaki satır bölünmez');
  });

  test('domain www. atar ve hostname döner', () => {
    assert.equal(F.domain('https://www.godlan.com/oee-benchmark-industry/'), 'godlan.com');
    assert.equal(F.domain('http://kpmg.com/tr/rapor'), 'kpmg.com');
    assert.equal(F.domain('değil-url'), '');
  });
});
