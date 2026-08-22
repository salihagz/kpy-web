(function () {
  'use strict';

  // ── Çift Skor Gösterimi (§1) ─────────────────────────────────────────────────
  // 5 ve 100 üzerinden genel skor, olgunluk, kriter/boyut/açık uçlu tamamlanma, en güçlü/
  // gelişime açık 3 boyut, önceki dönem değişimi ve güvenli kıyaslama özeti.
  // GÜVENLİK: sunucu metni yalnız textContent ile işlenir; ham HTML atama YOK.

  var MOD = { active: null };

  function repo() { return window.KPYApp.DualScoreRepository; }
  function clearNode(n) { if (!n) return; while (n.firstChild) { n.removeChild(n.firstChild); } }
  function el(tag, opts) {
    var node = document.createElement(tag); opts = opts || {};
    if (opts.id) node.id = opts.id; if (opts.className) node.className = opts.className;
    if (opts.text !== undefined && opts.text !== null) node.textContent = String(opts.text);
    if (opts.css) node.style.cssText = opts.css;
    if (opts.attrs) { Object.keys(opts.attrs).forEach(function (k) { node.setAttribute(k, opts.attrs[k]); }); }
    return node;
  }
  function byId(id) { return document.getElementById(id); }
  function isLive(inst) { return inst && inst.active && inst === MOD.active; }
  function n2(v) { return (typeof v === 'number' && isFinite(v)) ? v : 'Veri Yok'; }
  function pctText(v) { return (typeof v === 'number' && isFinite(v)) ? ('%' + v) : 'Veri Yok'; }

  function mount(container, assessment) {
    if (!container || !assessment) return { destroy: function () {} };
    var inst = { active: true, assessmentId: assessment.id, root: container };
    MOD.active = inst;
    buildSkeleton(inst);
    load(inst);
    return { destroy: function () { inst.active = false; if (MOD.active === inst) MOD.active = null; } };
  }

  function buildSkeleton(inst) {
    clearNode(inst.root);
    var card = el('section', { id: 'dual-score-section', className: 'card' });
    card.style.marginTop = '20px';
    var header = el('div', { className: 'card-header' });
    header.appendChild(el('h2', { id: 'dual-score-heading', css: 'font-size:18px;margin:0;', text: 'Kurumsal Performans Derecesi' }));
    card.appendChild(header);
    var body = el('div', { className: 'card-body', id: 'dual-score-body' });
    body.appendChild(el('div', { id: 'dual-score-loading', css: 'font-size:13px;color:var(--gray-500);', text: 'Skor yükleniyor…', attrs: { 'aria-live': 'polite' } }));
    body.appendChild(el('div', { id: 'dual-score-content' }));
    card.appendChild(body);
    inst.root.appendChild(card);
  }

  function load(inst) {
    repo().get(inst.assessmentId).then(function (res) {
      if (!isLive(inst)) return;
      var loading = byId('dual-score-loading'); if (loading) loading.style.display = 'none';
      if (!res || !res.ok || !res.data) { render(inst, null); return; }
      render(inst, res.data);
    }).catch(function () { if (isLive(inst)) { var l = byId('dual-score-loading'); if (l) l.textContent = 'Skor yüklenemedi.'; } });
  }

  function render(inst, d) {
    var host = byId('dual-score-content'); if (!host) return; clearNode(host);
    if (!d) { host.appendChild(el('p', { css: 'font-size:13px;color:var(--gray-500);', text: 'Skor verisi bulunamadı.' })); return; }

    var grid = el('div', { className: 'dual-hero' });
    grid.appendChild(metric('dual-score-100', 'Genel Skor · 100', n2(d.scoreOutOf100), false));
    grid.appendChild(metric('dual-score-5', 'Genel Skor · 5', n2(d.scoreOutOf5), false));
    grid.appendChild(metric('dual-score-maturity', 'Olgunluk Seviyesi', d.maturityLevel || 'Veri Yok', true));
    host.appendChild(grid);

    var comp = el('ul', { id: 'dual-score-completion', css: 'list-style:none;padding:0;margin:12px 0 0;font-size:13px;color:var(--gray-600);display:flex;flex-direction:column;gap:2px;' });
    comp.appendChild(el('li', { text: 'Kriter tamamlanma: ' + pctText(d.criteriaCompletion && d.criteriaCompletion.percentage) }));
    comp.appendChild(el('li', { text: 'Boyut tamamlanma: ' + pctText(d.dimensionCompletion && d.dimensionCompletion.percentage) }));
    if (d.openEndedCompletion) {
      comp.appendChild(el('li', { text: 'Açık uçlu tamamlanma: ' + pctText(d.openEndedCompletion.percentage) }));
      comp.appendChild(el('li', { text: 'Zorunlu soru tamamlanma: ' + pctText(d.openEndedCompletion.requiredPercentage) }));
    }
    host.appendChild(comp);

    host.appendChild(dimBlock('dual-score-strengths', 'En Güçlü 3 Boyut', d.topStrengths));
    host.appendChild(dimBlock('dual-score-development', 'Gelişime En Açık 3 Boyut', d.topDevelopmentAreas));

    // Önceki dönem değişimi.
    var prevWrap = el('div', { id: 'dual-score-previous', css: 'margin-top:12px;font-size:13px;' });
    if (d.previousComparison) {
      var pc = d.previousComparison;
      var dir = pc.direction === 'up' ? '▲' : (pc.direction === 'down' ? '▼' : '■');
      prevWrap.textContent = 'Önceki döneme göre değişim: ' + dir + ' ' + n2(pc.deltaOutOf100) + ' puan (önceki: ' + n2(pc.previousScoreOutOf100) + '/100).';
    } else {
      prevWrap.textContent = 'Önceki dönem karşılaştırması: veri yok.';
    }
    host.appendChild(prevWrap);

    // Güvenli kıyaslama özeti.
    var bench = el('p', { id: 'dual-score-benchmark', css: 'margin-top:8px;font-size:12px;color:var(--gray-500);', text: (d.benchmarkSummary && d.benchmarkSummary.note) || '' });
    host.appendChild(bench);

    // Eksik veri uyarıları.
    if (d.warnings && d.warnings.length) {
      var warn = el('ul', { id: 'dual-score-warnings', css: 'margin:8px 0 0;padding-left:18px;font-size:12px;color:var(--warning-700,#92400e);' });
      d.warnings.forEach(function (w) { warn.appendChild(el('li', { text: w.message || w.code })); });
      host.appendChild(warn);
    }
  }

  function metric(id, label, value, isText) {
    var box = el('div', { className: 'dual-hero-metric' });
    box.appendChild(el('div', { id: id, className: 'dual-hero-num' + (isText ? ' is-text' : ''), text: String(value) }));
    box.appendChild(el('div', { className: 'dual-hero-lbl', text: label }));
    return box;
  }
  function dimBlock(id, title, dims) {
    var wrap = el('div', { id: id, css: 'margin-top:12px;' });
    wrap.appendChild(el('h3', { css: 'font-size:14px;margin:0 0 4px;', text: title }));
    var ul = el('ul', { css: 'margin:0;padding-left:18px;font-size:13px;' });
    (dims || []).forEach(function (dm) { ul.appendChild(el('li', { text: (dm.dimensionName || dm.dimensionCode) + ': ' + n2(dm.dimensionScore) })); });
    if (!(dims || []).length) ul.appendChild(el('li', { text: 'Veri Yok' }));
    wrap.appendChild(ul);
    return wrap;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentDualScore = { mount: mount };
})();
