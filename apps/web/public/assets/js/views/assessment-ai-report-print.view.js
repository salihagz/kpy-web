(function () {
  'use strict';

  // ── Yazdırılabilir Kurumsal Performans Raporu (WEB-10D1) ────────────────────
  // Ayrı SPA route: #/assessments/:assessmentId/ai-reports/:reportId/print
  // #app'e DOĞRUDAN render edilir (shell/nav DOM'da yok → temiz A4 print). Tarayıcı
  // "Dosya → Yazdır → PDF olarak kaydet" akışı için tasarlanmıştır.
  //
  // GÜVENLİK: Tüm AI/kullanıcı metni GÜVENİLMEYEN kabul edilir; DOM'a YALNIZ textContent
  // ile eklenir (ham HTML enjeksiyonu / şablon-HTML / markdown YOK). API anahtarı, prompt,
  // input/comparison snapshot, ham sağlayıcı çıktısı belge DOM'una GİRMEZ.

  var STATUS_LABELS = { draft: 'Taslak', generating: 'Oluşturuluyor', review: 'Uzman İncelemesi Bekliyor', approved: 'Onaylandı', failed: 'Oluşturma Başarısız', superseded: 'Eski Sürüm' };
  var CONFIDENCE_LABELS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
  var PROVIDER_LABELS = { anthropic: 'Claude', mock: 'Demo Motoru' };
  var SEVERITY_LABELS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
  var TIMEFRAME_LABELS = { short: 'Kısa Vadeli', medium: 'Orta Vadeli' };
  var MATURITY_LABELS = { initial: 'Başlangıç', developing: 'Gelişen', managed: 'Yönetilen', optimized: 'Optimize', leading: 'Lider' };

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // Yazdırılabilir durumlar.
  var PRINTABLE = { review: true, approved: true, superseded: true };

  var MOD = { active: null };

  function repoAi() { return window.KPYApp.AiReportRepository; }
  function repoAssessments() { return window.KPYApp.AssessmentsRepository; }
  function repoCompanies() { return window.KPYApp.CompaniesRepository; }
  function router() { return window.KPYApp.Router; }

  function hasPermission(perm) {
    var perms = (window.KPYApp.State && window.KPYApp.State.get('permissions')) || [];
    return perms.indexOf(perm) !== -1;
  }

  function clearNode(n) { if (!n) return; while (n.firstChild) { n.removeChild(n.firstChild); } }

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

  function fmtScore(v) {
    if (v === null || v === undefined || v === '') return 'Veri Yok';
    var n = Number(v);
    if (!isFinite(n)) return 'Veri Yok';
    return String(Math.round(n * 10) / 10);
  }
  function fmtRatio(v) {
    if (v === null || v === undefined || v === '') return 'Veri Yok';
    var n = Number(v);
    if (!isFinite(n)) return 'Veri Yok';
    return '%' + Math.round(n * 100);
  }
  function fmtDate(iso) { if (!iso) return '—'; return String(iso).slice(0, 10); }
  // Kişi bilgisi: yalnız isim varsa göster; salt UUID ise belgeye BASMA.
  function personOrNull(v) { if (!v || typeof v !== 'string') return null; if (UUID_RE.test(v.trim())) return null; return v; }

  function isLive(inst) { return inst && inst.active && inst === MOD.active; }

  // ── render ────────────────────────────────────────────────────────────────
  function render(assessmentId, reportId) {
    var app = document.getElementById('app');
    if (!app) return;
    var inst = { active: true, assessmentId: assessmentId, reportId: reportId, app: app };
    MOD.active = inst;
    clearNode(app);

    var root = el('div', { id: 'ai-report-print-root', className: 'ai-print-root' });
    app.appendChild(root);
    renderToolbar(inst, root);

    var body = el('div', { id: 'ai-report-print-body', className: 'ai-print-body' });
    root.appendChild(body);
    renderLoading(body);

    load(inst, body);
    return { destroy: function () { inst.active = false; if (MOD.active === inst) MOD.active = null; } };
  }

  function renderToolbar(inst, root) {
    var bar = el('div', { id: 'ai-report-print-toolbar', className: 'ai-print-toolbar' });
    var back = el('button', { id: 'ai-report-print-back', className: 'btn btn-outline btn-sm', text: '← Assessment\'a Dön' });
    back.type = 'button';
    back.addEventListener('click', function () { router().navigate('assessments/' + inst.assessmentId); });
    bar.appendChild(back);

    var printBtn = el('button', { id: 'ai-report-print-do', className: 'btn btn-primary btn-sm', text: 'Yazdır / PDF Olarak Kaydet' });
    printBtn.type = 'button';
    printBtn.addEventListener('click', function () { if (typeof window.print === 'function') window.print(); });
    bar.appendChild(printBtn);
    root.appendChild(bar);
  }

  function renderLoading(body) {
    clearNode(body);
    var box = el('div', { id: 'ai-report-print-loading', className: 'ai-print-loading', text: 'Rapor yazdırma görünümü hazırlanıyor…' });
    box.setAttribute('aria-live', 'polite');
    body.appendChild(box);
  }

  function renderError(inst, body, message) {
    clearNode(body);
    var err = el('div', { id: 'ai-report-print-error', className: 'alert alert-danger', text: message });
    err.setAttribute('role', 'alert');
    body.appendChild(err);
    var retry = el('button', { id: 'ai-report-print-retry', className: 'btn btn-outline btn-sm', text: 'Tekrar Dene', css: 'margin-top:8px;' });
    retry.type = 'button';
    retry.addEventListener('click', function () { renderLoading(body); load(inst, body); });
    body.appendChild(retry);
    var back = el('a', { id: 'ai-report-print-error-back', className: 'ai-print-backlink', text: 'Assessment\'a dön' });
    back.setAttribute('href', '#/assessments/' + inst.assessmentId);
    body.appendChild(back);
  }

  function load(inst, body) {
    // 1) assessment + report paralel.
    Promise.all([
      repoAssessments().get(inst.assessmentId),
      repoAi().getById(inst.assessmentId, inst.reportId),
    ]).then(function (results) {
      if (!isLive(inst)) return;
      var aRes = results[0];
      var rRes = results[1];
      if (!rRes || !rRes.ok || !rRes.report) { renderError(inst, body, 'Yazdırılacak rapor bulunamadı.'); return; }
      if (!aRes || !aRes.ok || !aRes.assessment) { renderError(inst, body, 'Değerlendirme bilgisi yüklenemedi.'); return; }
      var report = rRes.report;
      if (report.status === 'failed' || report.status === 'generating') {
        renderError(inst, body, 'Bu rapor mevcut durumunda yazdırılamaz.');
        return;
      }
      var assessment = aRes.assessment;
      // 2) firma + özet paralel.
      Promise.all([
        assessment.companyId ? repoCompanies().get(assessment.companyId) : Promise.resolve({ ok: false }),
        repoAssessments().getSummary(inst.assessmentId),
      ]).then(function (r2) {
        if (!isLive(inst)) return;
        var company = (r2[0] && r2[0].ok) ? (r2[0].company || r2[0].data || null) : null;
        var sRes = r2[1];
        var summary = (sRes && (sRes.ok || sRes.success) && sRes.data) ? sRes.data : null;
        renderDocument(inst, body, { assessment: assessment, company: company, summary: summary, report: report });
      }).catch(function () { if (isLive(inst)) renderError(inst, body, 'Rapor yazdırma görünümü hazırlanamadı.'); });
    }).catch(function () { if (isLive(inst)) renderError(inst, body, 'Rapor yazdırma görünümü hazırlanamadı.'); });
  }

  // ── belge ───────────────────────────────────────────────────────────────────
  function renderDocument(inst, body, data) {
    clearNode(body);
    var report = data.report;
    var output = report.output && typeof report.output === 'object' ? report.output : null;

    var doc = el('main', { id: 'ai-report-print-doc', className: 'ai-print-doc' });
    doc.setAttribute('role', 'document');

    doc.appendChild(buildHeader(data));
    doc.appendChild(buildStatusNotice(report));
    doc.appendChild(buildScoreSummary(data));
    doc.appendChild(buildDimensionTable(data.summary));
    if (output) {
      doc.appendChild(section('ai-report-print-exec', 'Yönetici Özeti', para(output.executiveSummary)));
      doc.appendChild(scoredSection('ai-report-print-strengths', 'Güçlü Alanlar', output.strengths, 'Belirtilmiş güçlü alan yok.'));
      doc.appendChild(scoredSection('ai-report-print-developments', 'Gelişim Alanları', output.developmentAreas, 'Belirtilmiş gelişim alanı yok.'));
      doc.appendChild(riskSection(output.risks));
      doc.appendChild(actionSection(output.priorityActions));
      doc.appendChild(section('ai-report-print-comparison', 'Kıyaslama Yorumu', para(output.comparisonCommentary)));
      doc.appendChild(roadmapSection('ai-report-print-short', 'Kısa Vadeli Yol Haritası', output.shortTermRoadmap));
      doc.appendChild(roadmapSection('ai-report-print-medium', 'Orta Vadeli Yol Haritası', output.mediumTermRoadmap));
      doc.appendChild(warningSection(output.dataQualityWarnings));
      doc.appendChild(disclaimerSection(output.disclaimer));
    } else {
      doc.appendChild(el('div', { className: 'alert alert-info', text: 'Bu sürüm için görüntülenecek rapor içeriği bulunamadı.' }));
    }

    doc.appendChild(buildFooter(report));
    body.appendChild(doc);

    // Odak belge başlığına taşınabilsin.
    var h1 = document.getElementById('ai-report-print-title');
    if (h1 && h1.focus) h1.focus();
  }

  function buildHeader(data) {
    var report = data.report;
    var c = data.company || {};
    var a = data.assessment || {};
    var header = el('header', { className: 'ai-print-header' });

    var h1 = el('h1', { id: 'ai-report-print-title', className: 'ai-print-brand', text: 'KPY Intelligence' });
    h1.setAttribute('tabindex', '-1');
    header.appendChild(h1);
    header.appendChild(el('p', { id: 'ai-report-print-subtitle', className: 'ai-print-subtitle', text: 'AI Destekli Kurumsal Performans Değerlendirme Raporu' }));

    var grid = el('div', { id: 'ai-report-print-meta', className: 'ai-print-meta' });
    var assessmentDate = a.completedAt || a.startedAt || a.createdAt || null;
    var rows = [
      { label: 'Firma', value: c.companyName || '—', id: 'ai-report-print-company-name' },
      { label: 'Firma Kodu', value: c.companyCode || '—', id: 'ai-report-print-company-code' },
      { label: 'Sektör', value: c.sector || '—', id: 'ai-report-print-sector' },
      { label: 'Alt Sektör', value: c.subSector || '—', id: 'ai-report-print-subsector' },
      { label: 'Şehir', value: c.city || '—', id: 'ai-report-print-city' },
      { label: 'Değerlendirme Tarihi', value: fmtDate(assessmentDate), id: 'ai-report-print-assessment-date' },
      { label: 'Rapor Sürümü', value: 'v' + report.version, id: 'ai-report-print-version' },
      { label: 'Durum', value: STATUS_LABELS[report.status] || report.status || '—', id: 'ai-report-print-status' },
      { label: 'Güven Seviyesi', value: CONFIDENCE_LABELS[report.confidenceLevel] || report.confidenceLevel || '—', id: 'ai-report-print-confidence' },
      { label: 'Sağlayıcı', value: PROVIDER_LABELS[report.provider] || report.provider || '—', id: 'ai-report-print-provider' },
      { label: 'Oluşturulma', value: fmtDate(report.generatedAt), id: 'ai-report-print-generated' },
      { label: 'Onay Tarihi', value: fmtDate(report.approvedAt), id: 'ai-report-print-approved' },
      { label: 'Uzman Düzenlemesi', value: report.hasEditedOutput ? 'Var' : 'Yok', id: 'ai-report-print-edited' },
    ];
    var genBy = personOrNull(report.generatedBy);
    if (genBy) rows.push({ label: 'Oluşturan', value: genBy, id: 'ai-report-print-generated-by' });
    var appBy = personOrNull(report.approvedBy);
    if (appBy) rows.push({ label: 'Onaylayan', value: appBy, id: 'ai-report-print-approved-by' });

    rows.forEach(function (r) {
      var item = el('div', { className: 'ai-print-meta-item' });
      item.appendChild(el('span', { className: 'ai-print-meta-label', text: r.label }));
      var val = el('span', { className: 'ai-print-meta-value ai-print-longtext', text: r.value });
      if (r.id) val.id = r.id;
      item.appendChild(val);
      grid.appendChild(item);
    });
    header.appendChild(grid);
    return header;
  }

  function buildStatusNotice(report) {
    var box = el('div', { id: 'ai-report-print-status-notice', className: 'ai-print-notice' });
    box.setAttribute('role', 'status');
    var msg;
    if (report.status === 'approved') { msg = 'Bu rapor yetkili uzman tarafından onaylanmıştır.'; box.className += ' ai-print-notice-approved'; }
    else if (report.status === 'superseded') { msg = 'Bu rapor geçmiş bir sürümdür. Yerine daha yeni bir onaylı rapor bulunmaktadır.'; box.className += ' ai-print-notice-superseded'; }
    else { msg = 'Bu rapor henüz yetkili uzman tarafından onaylanmamıştır.'; box.className += ' ai-print-notice-review'; }
    box.appendChild(el('strong', { text: msg }));
    return box;
  }

  function buildScoreSummary(data) {
    var sec = section('ai-report-print-summary', 'Skor Özeti', null);
    var summary = data.summary;
    var overall = (summary && summary.overall) ? summary.overall : {};
    var grid = el('div', { className: 'ai-print-summary-grid' });
    var items = [
      { label: 'Genel Skor', value: fmtScore(overall.overallScore), id: 'ai-report-print-overall-score' },
      { label: 'Olgunluk Seviyesi', value: overall.maturityLevel ? (MATURITY_LABELS[overall.maturityLevel] || overall.maturityLevel) : 'Veri Yok', id: 'ai-report-print-maturity' },
      { label: 'Kriter Tamamlanma', value: fmtRatio(overall.completionRatio), id: 'ai-report-print-criteria-completion' },
      { label: 'Boyut Tamamlanma', value: (overall.scoredDimensionsCount !== undefined && overall.totalDimensionsCount) ? (fmtScore(overall.scoredDimensionsCount) + ' / ' + fmtScore(overall.totalDimensionsCount)) : 'Veri Yok', id: 'ai-report-print-dimension-completion' },
    ];
    items.forEach(function (it) {
      var box = el('div', { className: 'ai-print-summary-item' });
      box.appendChild(el('span', { className: 'ai-print-meta-label', text: it.label }));
      box.appendChild(el('span', { id: it.id, className: 'ai-print-summary-value', text: it.value }));
      grid.appendChild(box);
    });
    sec.appendChild(grid);
    // Kıyaslama örnek sayısı istemcide güvenli değil (snapshot açılmaz) → bilinen sınır.
    sec.appendChild(el('p', { className: 'ai-print-note', text: 'Not: Kıyaslama örnek sayısı bu belgede yer almaz (veri gizliliği).' }));
    return sec;
  }

  function buildDimensionTable(summary) {
    var sec = section('ai-report-print-dimensions', 'Boyut Skorları', null);
    var dims = (summary && Array.isArray(summary.dimensions)) ? summary.dimensions : [];
    if (!dims.length) { sec.appendChild(el('p', { className: 'ai-print-note', text: 'Boyut skoru bulunamadı.' })); return sec; }
    var wrap = el('div', { className: 'ai-print-table-wrap' });
    var table = el('table', { id: 'ai-report-print-dim-table', className: 'ai-print-table' });
    var cap = el('caption', { className: 'ai-print-caption', text: 'Boyut bazında skorlar ve tamamlanma oranları' });
    table.appendChild(cap);
    var thead = el('thead');
    var hrow = el('tr');
    ['Boyut', 'Kod', 'Skor', 'Tamamlanma'].forEach(function (h) { hrow.appendChild(el('th', { text: h, attrs: { scope: 'col' } })); });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = el('tbody');
    dims.forEach(function (d) {
      var tr = el('tr');
      tr.appendChild(el('td', { className: 'ai-print-longtext', text: d.dimensionName || '—' }));
      tr.appendChild(el('td', { className: 'ai-print-longtext', text: d.dimensionCode || '—' }));
      tr.appendChild(el('td', { text: fmtScore(d.dimensionScore) }));
      tr.appendChild(el('td', { text: fmtRatio(d.completionRatio) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    sec.appendChild(wrap);
    return sec;
  }

  // ── içerik bölümleri (textContent) ──────────────────────────────────────────
  function section(id, title, child) {
    var sec = el('section', { id: id, className: 'ai-print-section' });
    sec.appendChild(el('h2', { className: 'ai-print-h2', text: title }));
    if (child) sec.appendChild(child);
    return sec;
  }
  function para(text) { return el('p', { className: 'ai-print-longtext', text: (text === null || text === undefined || text === '') ? '—' : String(text) }); }

  function scoredSection(id, title, arr, emptyText) {
    var sec = section(id, title, null);
    var items = Array.isArray(arr) ? arr : [];
    if (!items.length) { sec.appendChild(el('p', { className: 'ai-print-note', text: emptyText })); return sec; }
    items.forEach(function (it) {
      var card = el('div', { className: 'ai-print-card' });
      var head = el('div', { className: 'ai-print-card-head' });
      head.appendChild(el('strong', { className: 'ai-print-longtext', text: it.title || '—' }));
      var meta = el('span', { className: 'ai-print-longtext', text: (it.dimensionCode ? it.dimensionCode + ' · ' : '') + 'Skor ' + fmtScore(it.score) });
      head.appendChild(meta);
      card.appendChild(head);
      if (it.evidence) card.appendChild(el('p', { className: 'ai-print-longtext', text: it.evidence }));
      sec.appendChild(card);
    });
    return sec;
  }

  function riskSection(arr) {
    var sec = section('ai-report-print-risks', 'Riskler', null);
    var items = Array.isArray(arr) ? arr : [];
    if (!items.length) { sec.appendChild(el('p', { className: 'ai-print-note', text: 'Belirtilmiş risk yok.' })); return sec; }
    items.forEach(function (r) {
      var card = el('div', { className: 'ai-print-card' });
      var head = el('div', { className: 'ai-print-card-head' });
      head.appendChild(el('strong', { className: 'ai-print-longtext', text: r.title || '—' }));
      head.appendChild(el('span', { text: 'Önem: ' + (SEVERITY_LABELS[r.severity] || r.severity || '—') }));
      card.appendChild(head);
      if (r.evidence) card.appendChild(el('p', { className: 'ai-print-longtext', text: r.evidence }));
      sec.appendChild(card);
    });
    return sec;
  }

  function actionSection(arr) {
    var sec = section('ai-report-print-actions', 'Öncelikli Aksiyonlar', null);
    var items = Array.isArray(arr) ? arr.slice() : [];
    if (!items.length) { sec.appendChild(el('p', { className: 'ai-print-note', text: 'Belirtilmiş aksiyon yok.' })); return sec; }
    items.sort(function (a, b) { return (a.priority || 0) - (b.priority || 0); });
    items.forEach(function (ac) {
      var card = el('div', { className: 'ai-print-card' });
      var head = el('div', { className: 'ai-print-card-head' });
      head.appendChild(el('strong', { className: 'ai-print-longtext', text: '#' + (ac.priority !== undefined && ac.priority !== null ? ac.priority : '—') + ' — ' + (ac.title || '—') }));
      head.appendChild(el('span', { text: TIMEFRAME_LABELS[ac.timeframe] || ac.timeframe || '—' }));
      card.appendChild(head);
      if (ac.rationale) card.appendChild(el('p', { className: 'ai-print-longtext', text: ac.rationale }));
      var rel = Array.isArray(ac.relatedDimensionCodes) ? ac.relatedDimensionCodes : [];
      if (rel.length) card.appendChild(el('p', { className: 'ai-print-longtext ai-print-note', text: 'İlgili boyutlar: ' + rel.map(String).join(', ') }));
      sec.appendChild(card);
    });
    return sec;
  }

  function roadmapSection(id, title, arr) {
    var sec = section(id, title, null);
    var items = Array.isArray(arr) ? arr.slice() : [];
    if (!items.length) { sec.appendChild(el('p', { className: 'ai-print-note', text: 'Bu vade için madde yok.' })); return sec; }
    items.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var ol = el('ol', { className: 'ai-print-list' });
    items.forEach(function (it) { ol.appendChild(el('li', { className: 'ai-print-longtext', text: it.action || '—' })); });
    sec.appendChild(ol);
    return sec;
  }

  function warningSection(arr) {
    var sec = section('ai-report-print-warnings', 'Veri Kalitesi Uyarıları', null);
    var items = Array.isArray(arr) ? arr : [];
    if (!items.length) { sec.appendChild(el('p', { className: 'ai-print-note', text: 'Veri kalitesi uyarısı yok.' })); return sec; }
    items.forEach(function (w) {
      var row = el('div', { className: 'ai-print-warning' });
      if (w.code) row.appendChild(el('span', { className: 'ai-print-code', text: String(w.code) }));
      row.appendChild(el('span', { className: 'ai-print-longtext', text: w.message || '' }));
      sec.appendChild(row);
    });
    return sec;
  }

  function disclaimerSection(text) {
    var sec = section('ai-report-print-disclaimer', 'AI ve İnsan Onayı Açıklaması', null);
    sec.appendChild(el('p', { className: 'ai-print-longtext ai-print-disclaimer', text: text || 'Bu rapor karar desteği amacı taşır ve yetkili uzman incelemesi gerektirir.' }));
    return sec;
  }

  function buildFooter(report) {
    var footer = el('footer', { id: 'ai-report-print-footer', className: 'ai-print-footer' });
    var printedAt = new Date();
    var pad = function (x) { return (x < 10 ? '0' : '') + x; };
    var dateStr = printedAt.getFullYear() + '-' + pad(printedAt.getMonth() + 1) + '-' + pad(printedAt.getDate());
    footer.appendChild(el('span', { text: 'KPY Intelligence' }));
    footer.appendChild(el('span', { text: 'Rapor v' + report.version }));
    footer.appendChild(el('span', { id: 'ai-report-print-printed-at', text: 'Yazdırma: ' + dateStr }));
    footer.appendChild(el('span', { className: 'ai-print-longtext', text: 'AI destekli karar desteği, yetkili uzman değerlendirmesi gerektirir.' }));
    return footer;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentAiReportPrint = { render: render };
})();
