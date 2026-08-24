(function () {
  'use strict';

  // Sektör araştırması metni biçimlendirme yardımcıları (portal, yazdırma, yönetici
  // raporu ortak kullanır). Ham web özeti markdown işaretleri (#, **, -) içerebilir;
  // bunlar temizlenip sade, okunur satırlara dönüştürülür.

  var MAX_LINES = 24;      // gösterilecek azami satır
  var MAX_LINE_LEN = 400;  // tek satır azami uzunluk

  // Markdown-benzeri metni sade satırlara böler.
  // Dönüş: [{ text, heading }] — heading=true ise alt başlık gibi gösterilir.
  function summaryLines(summary) {
    if (typeof summary !== 'string' || !summary.trim()) return [];
    var out = [];
    var raw = summary.replace(/\r\n?/g, '\n').split('\n');
    for (var i = 0; i < raw.length && out.length < MAX_LINES; i++) {
      var line = raw[i].trim();
      if (!line) continue;
      var heading = /^#{1,6}\s+/.test(line);
      // Başlık işaretlerini, bold yıldızlarını ve madde işaretlerini temizle.
      line = line
        .replace(/^#{1,6}\s+/, '')       // ## Başlık → Başlık
        .replace(/^\s*[-*]\s+/, '')        // - madde / * madde → madde
        .replace(/\*\*/g, '')              // **kalın** → kalın
        .replace(/`/g, '')                 // kod işareti
        .trim();
      if (!line) continue;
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
