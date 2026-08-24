(function () {
  'use strict';

  // Firma portalı yazdırılabilir raporu (Faz D). Ayrı route: #/portal-report-print
  // #app'e DOĞRUDAN render edilir (shell/nav yok → temiz A4). Tarayıcı "Yazdır → PDF
  // olarak kaydet" akışı için tasarlandı. YALNIZ portal verisi kullanılır (izolasyon).
  //
  // GÜVENLİK: Tüm AI/kullanıcı metni GÜVENİLMEZ; DOM'a YALNIZ textContent ile eklenir.

  var MATURITY_LABELS = { initial: 'Başlangıç', developing: 'Gelişen', managed: 'Yönetilen', optimized: 'Optimize', leading: 'Lider' };
  var CONFIDENCE_LABELS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
  var SEVERITY_LABELS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek', info: 'Bilgi' };
  var TIMEFRAME_LABELS = { immediate: 'Acil', short: 'Kısa Vadeli', medium: 'Orta Vadeli', long: 'Uzun Vadeli' };

  function el(tag, opts) {
    var node = document.createElement(tag);
    opts = opts || {};
    if (opts.id) node.id = opts.id;
    if (opts.className) node.className = opts.className;
    if (opts.text !== undefined && opts.text !== null) node.textContent = String(opts.text);
    if (opts.css) node.style.cssText = opts.css;
    if (opts.attrs) { Object.keys(opts.attrs).forEach(function (k) { node.setAttribute(k, opts.attrs[k]); }); }
    return node;
  }
  function clearNode(n) { if (!n) return; while (n.firstChild) n.removeChild(n.firstChild); }
  function fmtScore(v) {
    if (v === null || v === undefined || v === '') return 'Veri Yok';
    var n = Number(v);
    if (!isFinite(n)) return 'Veri Yok';
    return String(Math.round(n * 10) / 10);
  }
  function maturityLabel(l) { return l ? (MATURITY_LABELS[l] || l) : 'Henüz belirlenmedi'; }
  function signed(v) { var n = Number(v); if (!isFinite(n)) return '—'; return (n >= 0 ? '+' : '') + fmtScore(n); }

  function render() {
    var app = document.getElementById('app');
    if (!app) return;
    clearNode(app);

    var root = el('div', { id: 'portal-print-root', className: 'ai-print-root' });

    // Toolbar (ekranda görünür, yazdırmada gizli).
    var bar = el('div', { id: 'portal-print-toolbar', className: 'ai-print-toolbar' });
    var back = el('button', { id: 'portal-print-back', className: 'btn btn-outline btn-sm', text: '← Portala Dön' });
    back.type = 'button';
    back.addEventListener('click', function () { window.KPYApp.Router.navigate('portal'); });
    bar.appendChild(back);
    var printBtn = el('button', { id: 'portal-print-do', className: 'btn btn-primary btn-sm', text: 'Yazdır / PDF Olarak Kaydet' });
    printBtn.type = 'button';
    printBtn.addEventListener('click', function () { if (typeof window.print === 'function') window.print(); });
    bar.appendChild(printBtn);
    root.appendChild(bar);

    var body = el('div', { id: 'portal-print-body', className: 'ai-print-body' });
    body.appendChild(el('div', { id: 'portal-print-loading', className: 'ai-print-loading', text: 'Rapor hazırlanıyor…' }));
    root.appendChild(body);
    app.appendChild(root);

    window.KPYApp.PortalRepository.getOverview().then(function (res) {
      if (!res || !res.ok) {
        renderError(body, (res && res.error) || 'Rapor yüklenemedi.');
        return;
      }
      renderDoc(body, res);
    }).catch(function () {
      renderError(body, 'Sunucuya ulaşılamadı.');
    });
  }

  function renderError(body, message) {
    clearNode(body);
    body.appendChild(el('div', { id: 'portal-print-error', className: 'alert alert-danger', text: message }));
  }

  function section(title, node) {
    var s = el('div', { className: 'ai-print-section' });
    s.appendChild(el('h2', { className: 'ai-print-h2', text: title }));
    if (node) s.appendChild(node);
    return s;
  }
  function para(text) {
    return el('p', { className: 'ai-print-longtext', css: 'font-size:13px;line-height:1.6;color:#111;margin:0;', text: text || '—' });
  }

  function renderDoc(body, res) {
    clearNode(body);
    var doc = el('main', { id: 'portal-print-doc', className: 'ai-print-doc' });
    var company = res.company || {};
    var summary = res.summary || null;
    var report = res.report || null;
    var output = report ? report.output : null;

    // Başlık
    var header = el('div', { className: 'ai-print-header' });
    header.appendChild(el('h1', { className: 'ai-print-brand', text: company.name || company.code || 'Firma' }));
    header.appendChild(el('p', { className: 'ai-print-subtitle', text: 'Kurumsal Performans Yönetimi — Olgunluk Değerlendirme Raporu' }));
    var meta = el('div', { className: 'ai-print-meta' });
    metaItem(meta, 'Sektör', company.sector || '—');
    metaItem(meta, 'Genel Skor', summary ? fmtScore(summary.overallScore) : 'Veri Yok');
    metaItem(meta, 'Olgunluk', summary ? maturityLabel(summary.maturityLevel) : '—');
    if (report) {
      metaItem(meta, 'Rapor Sürümü', 'v' + (report.version != null ? report.version : '—'));
      if (report.approvedAt) metaItem(meta, 'Onay Tarihi', String(report.approvedAt).slice(0, 10));
    }
    if (res.comparison && res.comparison.peerSampleCount) {
      metaItem(meta, 'Emsal Sayısı', String(res.comparison.peerSampleCount));
    }
    header.appendChild(meta);
    doc.appendChild(header);

    // Boyut skorları tablosu (emsal kıyaslamalı)
    if (Array.isArray(res.dimensions) && res.dimensions.length) {
      doc.appendChild(section('Boyut Skorları', dimensionTable(res.dimensions)));
    }

    // Rapor içeriği
    if (!output) {
      var notice = el('div', { className: 'ai-print-notice ai-print-notice-review', css: 'margin-top:16px;' });
      notice.appendChild(el('p', { css: 'margin:0;font-size:13px;', text: 'Onaylı uzman raporu henüz yayınlanmadı.' }));
      doc.appendChild(notice);
    } else {
      if (output.executiveSummary) doc.appendChild(section('Yönetici Özeti', para(output.executiveSummary)));
      scoredSection(doc, 'Güçlü Yönler', output.strengths);
      scoredSection(doc, 'Gelişim Alanları', output.developmentAreas);
      riskSection(doc, 'Riskler', output.risks);
      actionSection(doc, 'Öncelikli Aksiyonlar', output.priorityActions);
      roadmapSection(doc, 'Kısa Vadeli Yol Haritası', output.shortTermRoadmap);
      roadmapSection(doc, 'Orta Vadeli Yol Haritası', output.mediumTermRoadmap);
      if (output.comparisonCommentary) doc.appendChild(section('Kıyaslama Yorumu', para(output.comparisonCommentary)));
      sectorSection(doc, output.sectorResearch);

      if (output.confidenceLevel || output.disclaimer) {
        var note = el('p', { className: 'ai-print-note', css: 'margin-top:16px;' });
        note.textContent = (output.confidenceLevel ? 'Güven düzeyi: ' + (CONFIDENCE_LABELS[output.confidenceLevel] || output.confidenceLevel) + '. ' : '') + (output.disclaimer || '');
        doc.appendChild(note);
      }
    }

    body.appendChild(doc);
  }

  function metaItem(container, label, value) {
    var it = el('div', { className: 'ai-print-meta-item' });
    it.appendChild(el('span', { className: 'ai-print-meta-label', text: label }));
    it.appendChild(el('span', { className: 'ai-print-meta-value', text: value }));
    container.appendChild(it);
  }

  function dimensionTable(dims) {
    var wrap = el('div', { className: 'ai-print-table-wrap' });
    var table = el('table', { className: 'ai-print-table' });
    var thead = el('thead');
    var hr = el('tr');
    ['Boyut', 'Firma Skoru', 'Emsal Ort.', 'Fark'].forEach(function (c) { hr.appendChild(el('th', { text: c })); });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el('tbody');
    dims.forEach(function (d) {
      var tr = el('tr');
      tr.appendChild(el('td', { text: d.name || d.code }));
      tr.appendChild(el('td', { text: fmtScore(d.score) }));
      tr.appendChild(el('td', { text: (d.peerAverage === null || d.peerAverage === undefined) ? '—' : fmtScore(d.peerAverage) }));
      tr.appendChild(el('td', { text: (d.difference === null || d.difference === undefined) ? '—' : signed(d.difference) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function scoredSection(doc, title, items) {
    if (!Array.isArray(items) || !items.length) return;
    var container = el('div');
    items.forEach(function (it) {
      var card = el('div', { className: 'ai-print-card' });
      var head = el('div', { className: 'ai-print-card-head' });
      head.appendChild(el('strong', { text: it.title || '—' }));
      if (it.score !== null && it.score !== undefined) head.appendChild(el('span', { css: 'font-size:13px;color:#333;', text: 'Skor: ' + fmtScore(it.score) }));
      card.appendChild(head);
      if (it.evidence) card.appendChild(el('p', { className: 'ai-print-longtext', css: 'margin:6px 0 0;font-size:12px;color:#333;', text: it.evidence }));
      container.appendChild(card);
    });
    doc.appendChild(section(title, container));
  }

  function riskSection(doc, title, items) {
    if (!Array.isArray(items) || !items.length) return;
    var container = el('div');
    items.forEach(function (r) {
      var card = el('div', { className: 'ai-print-card' });
      var head = el('div', { className: 'ai-print-card-head' });
      head.appendChild(el('strong', { text: r.title || '—' }));
      head.appendChild(el('span', { css: 'font-size:12px;color:#333;', text: 'Önem: ' + (SEVERITY_LABELS[r.severity] || r.severity || '—') }));
      card.appendChild(head);
      if (r.evidence) card.appendChild(el('p', { className: 'ai-print-longtext', css: 'margin:6px 0 0;font-size:12px;color:#333;', text: r.evidence }));
      container.appendChild(card);
    });
    doc.appendChild(section(title, container));
  }

  function actionSection(doc, title, items) {
    if (!Array.isArray(items) || !items.length) return;
    var container = el('div');
    items.forEach(function (a) {
      var card = el('div', { className: 'ai-print-card' });
      var head = el('div', { className: 'ai-print-card-head' });
      head.appendChild(el('strong', { text: (a.priority != null ? '#' + a.priority + ' ' : '') + (a.title || '—') }));
      if (a.timeframe) head.appendChild(el('span', { css: 'font-size:12px;color:#333;', text: TIMEFRAME_LABELS[a.timeframe] || a.timeframe }));
      card.appendChild(head);
      if (a.rationale) card.appendChild(el('p', { className: 'ai-print-longtext', css: 'margin:6px 0 0;font-size:12px;color:#333;', text: a.rationale }));
      container.appendChild(card);
    });
    doc.appendChild(section(title, container));
  }

  function sectorSection(doc, sr) {
    if (!sr || sr.grounded !== true) return;
    var F = window.KPYApp.SectorFormat;
    var lines = F ? F.summaryLines(sr.summary) : [];
    var sources = (Array.isArray(sr.sources) ? sr.sources : []).filter(function (s) { return s && s.url; });
    if (!lines.length && !sources.length) return;

    var wrap = el('div');
    wrap.appendChild(el('p', { css: 'font-size:11px;color:#555;margin:0 0 8px;', text: 'Web kaynaklarından derlenen sektör bağlamı — firmanın skorlarıyla doğrudan kıyaslanmaz.' }));
    if (lines.length) {
      var box = el('div', { css: 'border:1px solid #ccc;border-left:3px solid #00a19a;padding:8px 10px;margin:0 0 10px;' });
      lines.forEach(function (ln) {
        box.appendChild(el(ln.heading ? 'div' : 'p', {
          css: ln.heading ? 'font-size:12px;font-weight:700;color:#111;margin:6px 0 2px;' : 'font-size:12px;line-height:1.5;color:#333;margin:0 0 4px;',
          text: ln.text,
        }));
      });
      wrap.appendChild(box);
    }
    if (sources.length) {
      wrap.appendChild(el('div', { css: 'font-size:12px;font-weight:700;color:#111;margin:8px 0 4px;', text: 'Kaynaklar (' + sources.length + ')' }));
      var ul = el('ul', { css: 'margin:0;padding-left:18px;font-size:12px;line-height:1.6;' });
      sources.forEach(function (s) {
        var li = el('li');
        var a = el('a', { text: s.title || (F ? F.domain(s.url) : s.url) });
        a.setAttribute('href', s.url);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        li.appendChild(a);
        if (F && F.domain(s.url)) li.appendChild(el('span', { css: 'color:#777;', text: ' · ' + F.domain(s.url) }));
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }
    doc.appendChild(section('Sektör Araştırması' + (sr.sector ? ' — ' + sr.sector : ''), wrap));
  }

  function roadmapSection(doc, title, steps) {
    if (!Array.isArray(steps) || !steps.length) return;
    var ol = el('ol', { css: 'margin:0;padding-left:20px;font-size:13px;line-height:1.7;color:#111;' });
    steps.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function (s) {
      ol.appendChild(el('li', { className: 'ai-print-longtext', text: s.action || s.title || '' }));
    });
    doc.appendChild(section(title, ol));
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.PortalReportPrint = { render: render };
})();
