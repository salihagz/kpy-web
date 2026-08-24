(function () {
  'use strict';

  // Sektör araştırması metni biçimlendirme yardımcıları (portal, yazdırma, yönetici
  // raporu ortak kullanır). Ham web özeti markdown işaretleri (#, **, -) içerebilir;
  // bunlar temizlenip sade, okunur satırlara dönüştürülür.

  var MAX_LINES = 40;      // gösterilecek azami satır
  var MAX_LINE_LEN = 400;  // tek satır azami uzunluk
  var SENTENCE_SPLIT_MIN = 160; // bundan uzun düz satırlar cümlelere bölünür

  // Uzun düz metni cümlelere böler (nokta/soru/ünlem + boşluk + büyük harf/rakam).
  // "%55-65" veya "3.5" gibi ondalıkları BÖLMEZ (ardından boşluk+büyük harf gerekir).
  function splitSentences(text) {
    return text.split(/(?<=[.!?])\s+(?=[A-ZÇĞİÖŞÜ0-9"“])/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  // Markdown işaretlerini temizler (başlık/bold/madde/kod).
  function stripMarkdown(line) {
    return line
      .replace(/^#{1,6}\s+/, '')     // ## Başlık → Başlık
      .replace(/^\s*[-*]\s+/, '')      // - madde / * madde → madde
      .replace(/\*\*/g, '')            // **kalın** → kalın
      .replace(/`/g, '')               // kod işareti
      .trim();
  }

  // Markdown-benzeri metni sade satırlara böler; uzun düz satırları cümlelere ayırır.
  // Dönüş: [{ text, heading }] — heading=true ise alt başlık gibi gösterilir.
  function summaryLines(summary) {
    if (typeof summary !== 'string' || !summary.trim()) return [];
    var out = [];
    var raw = summary.replace(/\r\n?/g, '\n').split('\n');
    for (var i = 0; i < raw.length && out.length < MAX_LINES; i++) {
      var trimmed = raw[i].trim();
      if (!trimmed) continue;
      var heading = /^#{1,6}\s+/.test(trimmed);
      var line = stripMarkdown(trimmed);
      if (!line) continue;

      // Satır uzunsa → cümlelere böl (tek-satır yoğun özetler için). Başlıkla başlıyorsa
      // ilk cümle alt başlık, kalanlar gövde olur → "## X. Uzun paragraf..." düzgün ayrılır.
      if (line.length > SENTENCE_SPLIT_MIN) {
        var parts = splitSentences(line);
        if (parts.length > 1) {
          for (var j = 0; j < parts.length && out.length < MAX_LINES; j++) {
            var p = parts[j].length > MAX_LINE_LEN ? parts[j].slice(0, MAX_LINE_LEN) + '…' : parts[j];
            out.push({ text: p, heading: heading && j === 0 });
          }
          continue;
        }
      }

      if (line.length > MAX_LINE_LEN) line = line.slice(0, MAX_LINE_LEN) + '…';
      out.push({ text: line, heading: heading });
    }
    return out;
  }

  // URL'den sade alan adı (www. atılır). Geçersizse boş döner.
  function domain(url) {
    if (typeof url !== 'string') return '';
    var m = url.match(/^https?:\/\/([^/\s?#]+)/i);
    if (!m) return '';
    return m[1].replace(/^www\./i, '');
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.SectorFormat = { summaryLines: summaryLines, domain: domain };
})();
