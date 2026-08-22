(function () {
  'use strict';

  // Yönetici (T-ERA) portföy kokpiti (Faz C).
  // Tek çağrı: DashboardRepository.getPortfolio() → totals, olgunluk dağılımı,
  // firma bazlı portföy, onay bekleyen raporlar, uyarılar. (Eski N+1 getSummary deseni kaldırıldı.)

  var ROLE_LABELS = { admin: 'Yönetici', field_expert: 'Saha Uzmanı', viewer: 'Görüntüleyici' };
  var A_STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };
  var MATURITY_LABELS = { initial: 'Başlangıç', developing: 'Gelişen', managed: 'Yönetilen', optimized: 'Optimize', leading: 'Lider' };
  var MATURITY_ORDER = ['initial', 'developing', 'managed', 'optimized', 'leading'];
  var MATURITY_COLOR = { initial: '#e05252', developing: '#e0952d', managed: '#d9c520', optimized: '#4aa3df', leading: '#00a19a' };
  var REPORT_STATUS_LABELS = { draft: 'Taslak', generating: 'Üretiliyor', review: 'Onay bekliyor', approved: 'Onaylandı', failed: 'Başarısız', superseded: 'Eski sürüm' };
  var ALERT_LABELS = {
    'no-assessment': 'Değerlendirme yok',
    'no-summary': 'Özet hesaplanmadı',
    'low-score': 'Düşük olgunluk',
    'pending-approval': 'Onay bekliyor',
  };
  var SEVERITY_CLASS = { high: 'badge-red', medium: 'badge-warning', info: 'badge-blue' };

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
  function reportStatusLabel(s) { return s ? (REPORT_STATUS_LABELS[s] || s) : 'Rapor yok'; }
  function alertLabel(type) { return ALERT_LABELS[type] || type; }

  // Olgunluk dağılımını çubuk verisine dönüştürür (yüzde = en yüksek sayıya göre).
  function maturityBarData(dist) {
    dist = dist || {};
    var max = 0;
    MATURITY_ORDER.forEach(function (k) { if ((dist[k] || 0) > max) max = dist[k] || 0; });
    return MATURITY_ORDER.map(function (k) {
      var count = dist[k] || 0;
      return {
        level: k,
        label: MATURITY_LABELS[k],
        count: count,
        pct: max > 0 ? Math.round((count / max) * 100) : 0,
        color: MATURITY_COLOR[k],
      };
    });
  }

  // totals payload'ından KPI değerlerini hazırlar (güvenli varsayılanlar).
  function computeKpis(totals) {
    totals = totals || {};
    return {
      companies: totals.companies != null ? String(totals.companies) : '—',
      avgScore: totals.avgScore != null ? fmtScore(totals.avgScore) : '—',
      pendingReports: totals.pendingReports != null ? String(totals.pendingReports) : '—',
      completedAssessments: totals.completedAssessments != null ? String(totals.completedAssessments) : '—',
      calculatedSummaries: totals.calculatedSummaries != null ? String(totals.calculatedSummaries) : '—',
    };
  }

  function hasPerm(perms, p) { return (perms || []).indexOf(p) !== -1; }

  // ── Render ──────────────────────────────────────────────────────────────────
  function render() {
    window.KPYApp.views.Shell.render(function (main) {
      var user = window.KPYApp.State.get('currentUser');
      var permissions = window.KPYApp.State.get('permissions') || [];

      var content = document.createElement('div');
      content.id = 'dashboard-content';

      var header = document.createElement('div');
      header.className = 'page-header';
      var h1 = document.createElement('h1');
      h1.textContent = 'Portföy Kokpiti';
      header.appendChild(h1);
      var subtitle = document.createElement('p');
      subtitle.textContent = 'Kurumsal Performans Kıyaslama ve Karar Destek Sistemi';
      header.appendChild(subtitle);
      content.appendChild(header);

      if (user) {
        var welcomeCard = document.createElement('div');
        welcomeCard.className = 'card';
        welcomeCard.style.marginBottom = '20px';
        var welcomeBody = document.createElement('div');
        welcomeBody.className = 'card-body';
        var welcomeText = document.createElement('p');
        welcomeText.style.cssText = 'font-size:15px;color:var(--gray-700);margin:0;';
        var nameSpan = document.createElement('strong');
        nameSpan.textContent = user.fullName || user.username;
        welcomeText.appendChild(document.createTextNode('Hoş geldiniz, '));
        welcomeText.appendChild(nameSpan);
        welcomeText.appendChild(document.createTextNode(' — '));
        welcomeText.appendChild(document.createTextNode(ROLE_LABELS[user.role] || user.role));
        welcomeBody.appendChild(welcomeText);
        welcomeCard.appendChild(welcomeBody);
        content.appendChild(welcomeCard);
      }

      // Sistem durumu
      var statusGrid = document.createElement('div');
      statusGrid.className = 'grid-auto';
      statusGrid.style.marginBottom = '20px';
      statusGrid.appendChild(buildSystemStatusCard());
      content.appendChild(statusGrid);

      if (!hasPerm(permissions, 'assessments.view')) {
        // Portföyü göremeyen roller için yalnız sistem durumu gösterilir.
        var footerNoPerm = main.querySelector('.app-footer');
        main.insertBefore(content, footerNoPerm);
        return;
      }

      // KPI kartları
      var kpiGrid = document.createElement('div');
      kpiGrid.className = 'grid-auto';
      kpiGrid.id = 'dashboard-kpi-grid';
      kpiGrid.style.marginBottom = '24px';
      kpiGrid.appendChild(buildKpiCard('kpi-companies-total', 'Portföydeki Firma', 'teal', 'Aktif firmalar', 'building'));
      kpiGrid.appendChild(buildKpiCard('kpi-avg-score', 'Ortalama Skor', 'navy', '0–100', 'chart'));
      kpiGrid.appendChild(buildKpiCard('kpi-completed-assessments', 'Tamamlanan Değerlendirme', 'teal', 'completed + approved', 'check'));
      kpiGrid.appendChild(buildKpiCard('kpi-pending-reports', 'Onay Bekleyen Rapor', 'navy', 'İncelemede', 'clock'));
      kpiGrid.appendChild(buildKpiCard('kpi-calculated', 'Hesaplanmış Özet', 'navy', 'Skorlanmış firmalar', 'layers'));
      content.appendChild(kpiGrid);

      // Olgunluk dağılımı + onay/uyarı panelleri
      content.appendChild(buildMaturitySection());

      var panels = document.createElement('div');
      panels.className = 'grid-2';
      panels.style.marginBottom = '20px';
      panels.appendChild(buildPendingSection());
      panels.appendChild(buildAlertsSection());
      content.appendChild(panels);

      // Portföy tablosu
      content.appendChild(buildPortfolioSection());

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      loadPortfolio();
    });
  }

  // ── Veri yükleme (tek çağrı) ────────────────────────────────────────────────
  function loadPortfolio() {
    window.KPYApp.DashboardRepository.getPortfolio().then(function (res) {
      if (!res || !res.ok) {
        setText('kpi-companies-total', 'N/A');
        setText('kpi-avg-score', 'N/A');
        setText('kpi-completed-assessments', 'N/A');
        setText('kpi-pending-reports', 'N/A');
        setText('kpi-calculated', 'N/A');
        renderListError('portfolio-body', (res && res.error) || 'Portföy verisi yüklenemedi.');
        renderListError('pending-body', 'Yüklenemedi.');
        renderListError('alerts-body', 'Yüklenemedi.');
        renderMaturityError();
        return;
      }
      var kpis = computeKpis(res.totals);
      setText('kpi-companies-total', kpis.companies);
      setText('kpi-avg-score', kpis.avgScore);
      setText('kpi-completed-assessments', kpis.completedAssessments);
      setText('kpi-pending-reports', kpis.pendingReports);
      setText('kpi-calculated', kpis.calculatedSummaries);

      renderMaturity(res.maturityDistribution);
      renderPending(res.pendingApprovals || []);
      renderAlerts(res.alerts || []);
      renderPortfolio(res.portfolio || []);
    }).catch(function () {
      setText('kpi-companies-total', 'N/A');
      setText('kpi-avg-score', 'N/A');
      renderListError('portfolio-body', 'Sunucuya ulaşılamadı.');
      renderListError('pending-body', 'Sunucuya ulaşılamadı.');
      renderListError('alerts-body', 'Sunucuya ulaşılamadı.');
      renderMaturityError();
    });
  }

  // ── Olgunluk dağılımı ────────────────────────────────────────────────────────
  function buildMaturitySection() {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'maturity-section';
    card.style.marginBottom = '20px';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = 'Olgunluk Dağılımı';
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'maturity-body';
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function renderMaturity(dist) {
    var body = document.getElementById('maturity-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    var bars = maturityBarData(dist);
    var total = bars.reduce(function (s, b) { return s + b.count; }, 0);
    if (total === 0) {
      appendEmpty(body, 'maturity-empty', 'Henüz hesaplanmış olgunluk verisi yok.');
      return;
    }
    var wrap = document.createElement('div');
    wrap.className = 'maturity-bars';
    wrap.id = 'maturity-bars';
    bars.forEach(function (b) {
      var row = document.createElement('div');
      row.className = 'maturity-row';

      var lbl = document.createElement('span');
      lbl.className = 'maturity-label';
      lbl.textContent = b.label;
      row.appendChild(lbl);

      var track = document.createElement('div');
      track.className = 'maturity-track';
      var fill = document.createElement('div');
      fill.className = 'maturity-fill';
      fill.style.width = b.pct + '%';
      fill.style.background = b.color;
      track.appendChild(fill);
      row.appendChild(track);

      var cnt = document.createElement('span');
      cnt.className = 'maturity-count';
      cnt.textContent = String(b.count);
      row.appendChild(cnt);

      wrap.appendChild(row);
    });
    body.appendChild(wrap);
  }

  function renderMaturityError() {
    var body = document.getElementById('maturity-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    appendEmpty(body, 'maturity-empty', 'Olgunluk verisi yüklenemedi.');
  }

  // ── Onay bekleyen raporlar ─────────────────────────────────────────────────
  function buildPendingSection() {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'pending-section';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = 'Onay Bekleyen Raporlar';
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'pending-body';
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function renderPending(items) {
    var body = document.getElementById('pending-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    if (!items.length) {
      appendEmpty(body, 'pending-empty', 'Onay bekleyen rapor yok.');
      return;
    }
    var list = document.createElement('ul');
    list.className = 'panel-list';
    list.id = 'pending-list';
    items.forEach(function (it) {
      var li = document.createElement('li');
      li.className = 'panel-list-item';

      var info = document.createElement('div');
      var name = document.createElement('div');
      name.className = 'panel-item-title';
      name.textContent = it.companyName || it.companyId || '—';
      info.appendChild(name);
      var meta = document.createElement('div');
      meta.className = 'panel-item-meta';
      meta.textContent = 'Sürüm v' + (it.version != null ? it.version : '—');
      info.appendChild(meta);
      li.appendChild(info);

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline btn-sm';
      btn.textContent = 'İncele';
      btn.addEventListener('click', function () {
        window.KPYApp.Router.navigate('assessments/' + it.assessmentId);
      });
      li.appendChild(btn);

      list.appendChild(li);
    });
    body.appendChild(list);
  }

  // ── Uyarılar ─────────────────────────────────────────────────────────────────
  function buildAlertsSection() {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'alerts-section';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = 'Uyarılar';
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'alerts-body';
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function renderAlerts(items) {
    var body = document.getElementById('alerts-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    if (!items.length) {
      appendEmpty(body, 'alerts-empty', 'Aktif uyarı yok. Portföy sağlıklı görünüyor.');
      return;
    }
    var list = document.createElement('ul');
    list.className = 'panel-list';
    list.id = 'alerts-list';
    items.forEach(function (a) {
      var li = document.createElement('li');
      li.className = 'panel-list-item';

      var info = document.createElement('div');
      var name = document.createElement('div');
      name.className = 'panel-item-title';
      name.textContent = a.companyName || a.companyId || '—';
      info.appendChild(name);
      var badge = document.createElement('span');
      badge.className = 'badge ' + (SEVERITY_CLASS[a.severity] || 'badge-info');
      badge.textContent = alertLabel(a.type);
      info.appendChild(badge);
      li.appendChild(info);

      if (a.assessmentId) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline btn-sm';
        btn.textContent = 'Git';
        btn.addEventListener('click', function () {
          window.KPYApp.Router.navigate('assessments/' + a.assessmentId);
        });
        li.appendChild(btn);
      }

      list.appendChild(li);
    });
    body.appendChild(list);
  }

  // ── Portföy tablosu ──────────────────────────────────────────────────────────
  function buildPortfolioSection() {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'portfolio-section';
    card.style.marginBottom = '20px';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = 'Firma Portföyü';
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'portfolio-body';
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function renderPortfolio(items) {
    var body = document.getElementById('portfolio-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    if (!items.length) {
      appendEmpty(body, 'portfolio-empty', 'Portföyde firma yok.');
      return;
    }
    var wrap = document.createElement('div');
    wrap.style.overflowX = 'auto';
    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'portfolio-table';
    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Firma', 'Sektör', 'Durum', 'Skor', 'Olgunluk', 'Rapor', 'Uyarı', ''].forEach(function (c) {
      var th = document.createElement('th');
      th.textContent = c;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');

    items.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.setAttribute('data-company-id', String(row.companyId));

      appendCell(tr, row.companyName || row.companyCode || '—');
      appendCell(tr, row.sector || '—');
      appendCell(tr, row.assessmentId ? assessmentStatusLabel(row.assessmentStatus) : 'Değerlendirme yok');
      appendCell(tr, row.overallScore != null ? fmtScore(row.overallScore) : '—');
      appendCell(tr, row.maturityLevel ? maturityLabel(row.maturityLevel) : '—');
      appendCell(tr, reportStatusLabel(row.reportStatus));

      // Uyarı rozetleri
      var alertCell = document.createElement('td');
      (row.alerts || []).forEach(function (a) {
        var badge = document.createElement('span');
        badge.className = 'badge ' + (SEVERITY_CLASS[a.severity] || 'badge-blue');
        badge.style.marginRight = '4px';
        badge.textContent = alertLabel(a.type);
        alertCell.appendChild(badge);
      });
      if (!(row.alerts || []).length) alertCell.textContent = '—';
      tr.appendChild(alertCell);

      var actCell = document.createElement('td');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline btn-sm';
      btn.textContent = row.assessmentId ? 'Detaya git' : 'Firma';
      btn.addEventListener('click', function () {
        if (row.assessmentId) window.KPYApp.Router.navigate('assessments/' + row.assessmentId);
        else window.KPYApp.Router.navigate('companies/' + row.companyId);
      });
      actCell.appendChild(btn);
      tr.appendChild(actCell);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    body.appendChild(wrap);
  }

  // ── DOM helpers ───────────────────────────────────────────────────────────────
  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  function appendCell(tr, text) {
    var td = document.createElement('td');
    td.textContent = text;
    tr.appendChild(td);
    return td;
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

  // Statik ikon seti (veri içermez — güvenli innerHTML).
  var KPI_ICONS = {
    building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
  };

  function buildKpiCard(id, label, color, sub, iconKey) {
    var card = document.createElement('div');
    card.className = 'stat-card ' + (color || '');
    if (iconKey && KPI_ICONS[iconKey]) {
      var ico = document.createElement('div');
      ico.className = 'stat-ico ' + (color || '');
      ico.innerHTML = KPI_ICONS[iconKey];
      card.appendChild(ico);
    }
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

  function buildSystemStatusCard() {
    var card = document.createElement('div');
    card.className = 'stat-card navy';
    var label = document.createElement('div');
    label.className = 'stat-label';
    label.textContent = 'Sistem Durumu';
    card.appendChild(label);
    var rows = document.createElement('div');
    rows.id = 'system-status-rows';
    rows.appendChild(buildStatusRow('API Bağlantısı', '…', 'gray', 'api-status-dot', 'api-status-val'));
    rows.appendChild(buildStatusRow('Veritabanı', '…', 'gray', 'db-status-dot', 'db-status-val'));
    card.appendChild(rows);

    window.KPYApp.ApiClient.get('/health').then(function (res) {
      var apiDot = document.getElementById('api-status-dot');
      var apiVal = document.getElementById('api-status-val');
      var dbDot = document.getElementById('db-status-dot');
      var dbVal = document.getElementById('db-status-val');
      if (res && res.ok) {
        if (apiDot) apiDot.className = 'status-dot green';
        if (apiVal) apiVal.textContent = 'Bağlı';
        var dbStatus = res.database === 'connected' ? 'green' : 'red';
        if (dbDot) dbDot.className = 'status-dot ' + dbStatus;
        if (dbVal) dbVal.textContent = res.database === 'connected' ? 'Bağlı' : 'Bağlantı Yok';
      } else {
        if (apiDot) apiDot.className = 'status-dot red';
        if (apiVal) apiVal.textContent = 'Hata';
        if (dbDot) dbDot.className = 'status-dot red';
        if (dbVal) dbVal.textContent = 'Bilinmiyor';
      }
    }).catch(function () {
      var apiDot = document.getElementById('api-status-dot');
      var apiVal = document.getElementById('api-status-val');
      if (apiDot) apiDot.className = 'status-dot red';
      if (apiVal) apiVal.textContent = 'Ulaşılamıyor';
    });

    return card;
  }

  function buildStatusRow(label, value, dotColor, dotId, valId) {
    var row = document.createElement('div');
    row.className = 'status-row';
    var dot = document.createElement('span');
    dot.className = 'status-dot ' + dotColor;
    if (dotId) dot.id = dotId;
    var labelEl = document.createElement('span');
    labelEl.className = 'status-row-label';
    labelEl.textContent = label;
    var valEl = document.createElement('span');
    valEl.className = 'status-row-value';
    if (valId) valEl.id = valId;
    valEl.textContent = value;
    row.appendChild(dot);
    row.appendChild(labelEl);
    row.appendChild(valEl);
    return row;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Dashboard = { render: render };
  // Test edilebilir saf yardımcılar.
  window.KPYApp.views.Dashboard.helpers = {
    maturityLabel: maturityLabel,
    fmtScore: fmtScore,
    assessmentStatusLabel: assessmentStatusLabel,
    reportStatusLabel: reportStatusLabel,
    alertLabel: alertLabel,
    maturityBarData: maturityBarData,
    computeKpis: computeKpis,
  };
})();
