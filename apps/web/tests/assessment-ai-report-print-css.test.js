'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const CSS = readFileSync(path.resolve(__dirname, '../public/assets/css/ai-report-print.css'), 'utf8');
const INDEX_HTML = readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');

// Print bloğunu kabaca ayır (@media print { ... }).
function printBlock() {
  const m = CSS.match(/@media\s+print\s*\{([\s\S]*)\}\s*\/\*[^]*?\*\/\s*@media\s+screen/);
  // Basit: @media print başından bir sonraki @media screen'e kadar.
  const i = CSS.indexOf('@media print');
  const j = CSS.indexOf('@media screen', i);
  return i >= 0 ? CSS.slice(i, j > i ? j : CSS.length) : '';
}
const PRINT = printBlock();

describe('print CSS', () => {
  test('1. @media print vardır', () => { assert.match(CSS, /@media\s+print/); assert.ok(PRINT.length > 0); });
  test('2. @page A4 vardır', () => { assert.match(PRINT, /@page\s*\{[^}]*size:\s*A4/); });
  test('3. Print toolbar gizlenir', () => { assert.match(PRINT, /\.ai-print-toolbar[^{]*\{[^}]*display:\s*none/s); });
  test('4. Shell/nav/sidebar gizlenir', () => { assert.match(PRINT, /\.app-shell|\.app-sidebar|\.app-header|\.app-nav|\.nav-link/); assert.match(PRINT, /display:\s*none/); });
  test('5. Button/form/dialog gizlenir', () => { assert.match(PRINT, /button[^{]*\{[^}]*display:\s*none/s); assert.match(PRINT, /form/); assert.match(PRINT, /\[role="dialog"\]/); });
  test('6. break-inside avoid (kart/satır)', () => { assert.match(PRINT, /\.ai-print-card[^{]*\{[^}]*break-inside:\s*avoid/s); assert.match(PRINT, /tr\s*\{[^}]*break-inside:\s*avoid/s); });
  test('7. thead table-header-group', () => { assert.match(PRINT, /thead\s*\{[^}]*display:\s*table-header-group/s); });
  test('8. tr break-inside avoid', () => { assert.match(PRINT, /tr\s*\{[^}]*break-inside:\s*avoid/s); });
  test('9. Uzun metin wrap', () => { assert.match(CSS, /\.ai-print-longtext[^{]*\{[^}]*overflow-wrap:\s*anywhere/s); assert.match(CSS, /\.ai-print-longtext[^{]*\{[^}]*word-break:\s*break-word/s); });
  test('10. Metin siyah/okunabilir print\'te', () => { assert.match(PRINT, /color:\s*#000/); });
  test('11. Sabit-genişlik taşma yok (doc/table %100 + overflow visible)', () => { assert.match(PRINT, /\.ai-print-doc[^{]*\{[^}]*width:\s*100%/s); assert.match(PRINT, /overflow:\s*visible/); });
  test('12. Arka plana bağlı anlam yok (notice kenarlık+transparent print)', () => { assert.match(PRINT, /\.ai-print-notice[^{]*\{[^}]*border:[^;]*#333/s); assert.match(PRINT, /background:\s*transparent/); });
  test('13. Ekran responsive kuralları', () => { assert.match(CSS, /@media\s+screen\s+and\s*\(max-width:\s*768px\)/); assert.match(CSS, /@media\s+screen\s+and\s*\(max-width:\s*420px\)/); });
  test('14. Yeni renk sistemi tanımlanmaz (:root yok)', () => { assert.ok(!/:root\s*\{/.test(CSS), 'print CSS yeni renk değişkeni tanımlamamalı'); });
  test('15. index.html print CSS\'i bağlar', () => { assert.match(INDEX_HTML, /assets\/css\/ai-report-print\.css/); });
  test('16. Ekran belge zemini beyaz ve ortalanmış', () => { assert.match(CSS, /\.ai-print-doc[^{]*\{[^}]*background:\s*#fff/s); assert.match(CSS, /\.ai-print-root[^{]*\{[^}]*margin:\s*0 auto/s); });
});
