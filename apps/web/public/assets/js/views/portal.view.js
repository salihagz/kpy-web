(function () {
  'use strict';

  // Firma portalı görünümü (Faz D). Firma kullanıcısı YALNIZ kendi firmasının
  // özetini + onaylı AI raporunu görür (veri izolasyonu backend'de sağlanır).

  var MATURITY_LABELS = { initial: 'Başlangıç', developing: 'Gelişen', managed: 'Yönetilen', optimized: 'Optimize', leading: 'Lider' };
  var A_STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };
  var SEVERITY_CLASS = { high: 'badge-red', medium: 'badge-warning', low: 'badge-blue', info: 'badge-blue' };
  var TIMEFRAME_LABELS = { immediate: 'Acil', short: 'Kısa vade', medium: 'Orta vade', long: 'Uzun vade' };

  // ── Saf yardımcılar (test edilebilir) ──────────────────────────────────────
  function maturityLabel(level) {
    if (!level) return 'Henüz belirlenmedi';
    return MATURITY_LABELS[level] || level;
  }
  function fmtScore(v) {
    if (v === null || v === undefined) return '—';
    return String(Math.round(Number(v) * 10) / 10);
  }
  function assessmentStatusLabel(s) { return A_STATUS_LABELS[s] || s || '—'; }
  function timeframeLabel(t) { return TIMEFRAME_LABELS[t] || t || ''; }

  // ── Render ──────────────────────────────────────────────────────────────────
  function render() {
    window.KPYApp.views.Shell.render(function (main) {
      var user = window.KPYApp.State.get('currentUser');

      var content = document.createElement('div');
      content.id = 'portal-content';

      var header = document.createElement('div');
      header.className = 'page-header';
      var h1 = document.createElement('h1');
      h1.textContent = 'Firma Portalı';
      header.appendChild(h1);
      var subtitle = document.createElement('p');
      subtitle.textContent = 'Kurumsal performans olgunluk sonuçlarınız ve uzman raporunuz';
      header.appendChild(subtitle);
      content.appendChild(header);

      if (user) {
        var welcome = document.createElement('div');
        welcome.className = 'card';
        welcome.style.marginBottom = '20px';
        var wb = document.createElement('div');
        wb.className = 'card-body';
        var wt = document.createElement('p');
        wt.style.cssText = 'font-size:15px;color:var(--gray-700);margin:0;';
        var strong = document.createElement('strong');
        strong.id = 'portal-company-name';
        strong.textContent = user.fullName || user.username;
        wt.appendChild(document.createTextNode('Hoş geldiniz — '));
        wt.appendChild(strong);
        var sectorSpan = document.createElement('span');
        sectorSpan.id = 'portal-company-sector';
        sectorSpan.style.color = 'var(--gray-500)';
        wt.appendChild(sectorSpan);
        wb.appendChild(wt);
        welcome.appendChild(wb);
        content.appendChild(welcome);
      }

      // KPI kartları
      var kpiGrid = document.createElement('div');
      kpiGrid.className = 'grid-auto';
      kpiGrid.style.marginBottom = '24px';
      kpiGrid.appendChild(buildStatCard('portal-kpi-score', 'Genel Skor', 'teal', '0–100'));
      kpiGrid.appendChild(buildStatCard('portal-kpi-maturity', 'Olgunluk Seviyesi', 'navy', 'Değerlendirme sonucu'));
      kpiGrid.appendChild(buildStatCard('portal-kpi-status', 'Değerlendirme Durumu', 'navy', 'Son değerlendirme'));
      content.appendChild(kpiGrid);

      // Boyut skorları
      content.appendChild(buildCard('portal-dimensions', 'Boyut Skorları', 'portal-dimensions-body'));

      // AI rapor
      content.appendChild(buildCard('portal-report', 'Uzman Değerlendirme Raporu', 'portal-report-body'));

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      loadData();
    });
  }

  function loadData() {
    window.KPYApp.PortalRepository.getOverview().then(function (res) {
      if (!res || !res.ok) {
        setText('portal-kpi-score', 'N/A');
        setText('portal-kpi-maturity', 'N/A');
        setText('portal-kpi-status', 'N/A');
        renderListError('portal-dimensions-body', (res && res.error) || 'Veriler yüklenemedi.');
        renderListError('portal-report-body', (res && res.error) || 'Rapor yüklenemedi.');
        return;
      }

      // Firma bilgisi
      if (res.company) {
        setText('portal-company-name', res.company.name || res.company.code || '—');
        var sec = document.getElementById('portal-company-sector');
        if (sec && res.company.sector) sec.textContent = ' · ' + res.company.sector;
      }

      // KPI
      var summary = res.summary;
      setText('portal-kpi-score', summary ? fmtScore(summary.overallScore) : '—');
      setText('portal-kpi-maturity', summary ? maturityLabel(summary.maturityLevel) : 'Henüz belirlenmedi');
      setText('portal-kpi-status', res.assessment ? assessmentStatusLabel(res.assessment.status) : 'Değerlendirme yok');

      renderDimensions(res.dimensions || []);
      renderReport(res.report);
    }).catch(function () {
      setText('portal-kpi-score', 'N/A');
      setText('portal-kpi-maturity', 'N/A');
      setText('portal-kpi-status', 'N/A');
      renderListError('portal-dimensions-body', 'Sunucuya ulaşılamadı.');
      renderListError('portal-report-body', 'Sunucuya ulaşılamadı.');
    });
  }

  // ── Boyut skorları (çubuklar) ──────────────────────────────────────────────
  function renderDimensions(dims) {
    var body = document.getElementById('portal-dimensions-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    if (!dims.length) {
      appendEmpty(body, 'portal-dimensions-empty', 'Henüz hesaplanmış boyut skoru yok.');
      return;
    }
    var wrap = document.createElement('div');
    wrap.className = 'maturity-bars';
    wrap.id = 'portal-dimensions-bars';
    dims.forEach(function (d) {
      var score = (d.score === null || d.score === undefined) ? 0 : Number(d.score);
      var row = document.createElement('div');
      row.className = 'maturity-row';
      var lbl = document.createElement('span');
      lbl.className = 'maturity-label';
      lbl.style.width = '160px';
      lbl.textContent = d.name || d.code;
      row.appendChild(lbl);
      var track = document.createElement('div');
      track.className = 'maturity-track';
      var fill = document.createElement('div');
      fill.className = 'maturity-fill';
      fill.style.width = Math.max(0, Math.min(100, score)) + '%';
      fill.style.background = score >= 60 ? 'var(--teal)' : (score >= 40 ? '#d9a520' : '#e05252');
      track.appendChild(fill);
      row.appendChild(track);
      var cnt = document.createElement('span');
      cnt.className = 'maturity-count';
      cnt.textContent = fmtScore(d.score);
      row.appendChild(cnt);
      wrap.appendChild(row);
    });
    body.appendChild(wrap);
  }

  // ── AI rapor (yalnız onaylı) ────────────────────────────────────────────────
  function renderReport(report) {
    var body = document.getElementById('portal-report-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    if (!report || !report.output) {
      appendEmpty(body, 'portal-report-empty', 'Onaylı uzman raporu henüz yayınlanmadı. Rapor yönetici onayından sonra burada görünecektir.');
      return;
    }
    var o = report.output;

    var meta = document.createElement('p');
    meta.className = 'portal-report-meta';
    meta.style.cssText = 'color:var(--gray-500);font-size:13px;margin:0 0 16px;';
    meta.textContent = 'Sürüm v' + (report.version != null ? report.version : '—') +
      (report.approvedAt ? ' · Onaylandı: ' + String(report.approvedAt).slice(0, 10) : '');
    body.appendChild(meta);

    if (o.executiveSummary) {
      body.appendChild(section('Yönetici Özeti'));
      var p = document.createElement('p');
      p.className = 'portal-prose';
      p.textContent = o.executiveSummary;
      body.appendChild(p);
    }

    appendItemList(body, 'Güçlü Yönler', o.strengths, function (s) {
      return { title: s.title, meta: fmtScore(s.score), detail: s.evidence, badge: 'badge-green' };
    });
    appendItemList(body, 'Gelişim Alanları', o.developmentAreas, function (d) {
      return { title: d.title, meta: fmtScore(d.score), detail: d.evidence, badge: 'badge-warning' };
    });
    appendActionList(body, 'Öncelikli Aksiyonlar', o.priorityActions);

    if (o.confidenceLevel || o.disclaimer) {
      var note = document.createElement('p');
      note.className = 'portal-disclaimer';
      note.style.cssText = 'color:var(--gray-500);font-size:12px;margin-top:16px;border-top:1px solid var(--border);padding-top:12px;';
      note.textContent = (o.confidenceLevel ? 'Güven düzeyi: ' + o.confidenceLevel + '. ' : '') + (o.disclaimer || '');
      body.appendChild(note);
    }
  }

  function appendItemList(body, title, items, mapper) {
    if (!Array.isArray(items) || !items.length) return;
    body.appendChild(section(title));
    var ul = document.createElement('ul');
    ul.className = 'panel-list';
    items.forEach(function (it) {
      var m = mapper(it);
      var li = document.createElement('li');
      li.className = 'panel-list-item';
      li.style.alignItems = 'flex-start';
      var info = document.createElement('div');
      var t = document.createElement('div');
      t.className = 'panel-item-title';
      t.textContent = m.title || '—';
      info.appendChild(t);
      if (m.detail) {
        var dd = document.createElement('div');
        dd.className = 'panel-item-meta';
        dd.textContent = m.detail;
        info.appendChild(dd);
      }
      li.appendChild(info);
      if (m.meta) {
        var badge = document.createElement('span');
        badge.className = 'badge ' + (m.badge || 'badge-gray');
        badge.textContent = m.meta;
        li.appendChild(badge);
      }
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  function appendActionList(body, title, actions) {
    if (!Array.isArray(actions) || !actions.length) return;
    body.appendChild(section(title));
    var ul = document.createElement('ul');
    ul.className = 'panel-list';
    actions.forEach(function (a) {
      var li = document.createElement('li');
      li.className = 'panel-list-item';
      li.style.alignItems = 'flex-start';
      var info = document.createElement('div');
      var t = document.createElement('div');
      t.className = 'panel-item-title';
      t.textContent = (a.priority != null ? '#' + a.priority + ' ' : '') + (a.title || '—');
      info.appendChild(t);
      if (a.rationale) {
        var r = document.createElement('div');
        r.className = 'panel-item-meta';
        r.textContent = a.rationale;
        info.appendChild(r);
      }
      li.appendChild(info);
      if (a.timeframe) {
        var badge = document.createElement('span');
        badge.className = 'badge badge-navy';
        badge.textContent = timeframeLabel(a.timeframe);
        li.appendChild(badge);
      }
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  // ── Yapı yardımcıları ────────────────────────────────────────────────────────
  function section(title) {
    var h = document.createElement('h4');
    h.className = 'portal-section-title';
    h.style.cssText = 'margin:18px 0 10px;font-size:15px;color:var(--gray-800);';
    h.textContent = title;
    return h;
  }

  function buildCard(cardId, title, bodyId) {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = cardId;
    card.style.marginBottom = '20px';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = title;
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = bodyId;
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function buildStatCard(id, label, color, sub) {
    var card = document.createElement('div');
    card.className = 'stat-card ' + (color || '');
    var lbl = document.createElement('div');
    lbl.className = 'stat-label';
    lbl.textContent = label;
    card.appendChild(lbl);
    var value = document.createElement('div');
    value.className = 'stat-value ' + (color || '');
    value.id = id;
    value.textContent = '…';
    card.appendChild(value);
    if (sub) {
      var subEl = document.createElement('div');
      subEl.className = 'stat-sub';
      subEl.textContent = sub;
      card.appendChild(subEl);
    }
    return card;
  }

  // ── DOM helpers ───────────────────────────────────────────────────────────────
  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }
  function appendEmpty(body, id, text) {
    var empty = document.createElement('p');
    empty.id = id;
    empty.className = 'empty-state';
    empty.setAttribute('role', 'status');
    empty.style.cssText = 'color:var(--gray-500);margin:0;';
    empty.textContent = text;
    body.appendChild(empty);
  }
  function renderListError(bodyId, message) {
    var body = document.getElementById(bodyId);
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    var err = document.createElement('div');
    err.className = 'alert alert-danger';
    err.setAttribute('role', 'alert');
    err.textContent = message;
    body.appendChild(err);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Portal = { render: render };
  window.KPYApp.views.Portal.helpers = {
    maturityLabel: maturityLabel,
    fmtScore: fmtScore,
    assessmentStatusLabel: assessmentStatusLabel,
    timeframeLabel: timeframeLabel,
  };
})();
