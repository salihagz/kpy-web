(function () {
  'use strict';

  var ROLE_LABELS = { admin: 'Yönetici', field_expert: 'Saha Uzmanı', viewer: 'Görüntüleyici' };
  var A_STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };
  var V_STATUS_LABELS = { planned: 'Planlandı', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', cancelled: 'İptal' };
  var MATURITY_LABELS = { initial: 'Başlangıç', developing: 'Gelişen', managed: 'Yönetilen', optimized: 'Optimize', leading: 'Lider' };

  var COMPLETED_A_STATUSES = ['completed', 'approved'];
  var RECENT_LIMIT = 5;
  var LIST_LIMIT = 100;      // KPI hesabı için çekilen sayfa boyutu
  var SUMMARY_SCAN = 50;     // özet taraması üst sınırı (N×getSummary maliyeti sınırlanır)

  // ── Saf yardımcılar (test edilebilir) ──────────────────────────────────────
  function maturityLabel(level) {
    if (!level) return 'Henüz belirlenmedi';
    return MATURITY_LABELS[level] || level;
  }

  function fmtRatio(v) {
    if (v === null || v === undefined) return '—';
    return '%' + Math.round(Number(v) * 100);
  }

  function fmtScore(v) {
    if (v === null || v === undefined) return '—';
    // Demo/okunabilirlik: skoru en fazla 1 ondalık göster.
    return String(Math.round(Number(v) * 10) / 10);
  }

  function countByStatus(items, field, values) {
    var set = {};
    values.forEach(function (v) { set[v] = true; });
    return (items || []).filter(function (it) { return set[it[field]]; }).length;
  }

  function computeSummaryStats(summaries) {
    var calculatedCount = 0;
    var scoreSum = 0;
    var scoreN = 0;
    var maturityCounts = {};
    (summaries || []).forEach(function (data) {
      if (!data || !data.calculated) return;
      calculatedCount += 1;
      var overall = data.overall || {};
      if (overall.overallScore !== null && overall.overallScore !== undefined && isFinite(overall.overallScore)) {
        scoreSum += Number(overall.overallScore);
        scoreN += 1;
      }
      if (overall.maturityLevel) {
        maturityCounts[overall.maturityLevel] = (maturityCounts[overall.maturityLevel] || 0) + 1;
      }
    });
    var avgOverall = scoreN > 0 ? Math.round((scoreSum / scoreN) * 100) / 100 : null;
    var commonMaturity = null;
    var best = -1;
    Object.keys(maturityCounts).forEach(function (k) {
      if (maturityCounts[k] > best) { best = maturityCounts[k]; commonMaturity = k; }
    });
    return { calculatedCount: calculatedCount, avgOverall: avgOverall, commonMaturity: commonMaturity };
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
      h1.textContent = 'KPY Intelligence Web';
      header.appendChild(h1);
      var subtitle = document.createElement('p');
      subtitle.textContent = 'Kurumsal Performans Kıyaslama ve Karar Destek Sistemi';
      header.appendChild(subtitle);
      content.appendChild(header);

      if (user) {
        var welcomeCard = document.createElement('div');
        welcomeCard.className = 'card';
        welcomeCard.style.marginBottom = '24px';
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

      // KPI kartları
      var kpiGrid = document.createElement('div');
      kpiGrid.className = 'grid-auto';
      kpiGrid.id = 'dashboard-kpi-grid';
      kpiGrid.style.marginBottom = '28px';

      if (hasPerm(permissions, 'companies.view')) {
        kpiGrid.appendChild(buildKpiCard('kpi-companies-total', 'Toplam Firma', 'teal', 'Kayıtlı firmalar', 'building'));
        kpiGrid.appendChild(buildKpiCard('kpi-companies-active', 'Aktif Firma', 'teal', 'Arşivlenmemiş', 'building'));
      }
      if (hasPerm(permissions, 'visits.view')) {
        kpiGrid.appendChild(buildKpiCard('kpi-visits-total', 'Toplam Ziyaret', 'navy', 'Aktif ziyaretler', 'calendar'));
        kpiGrid.appendChild(buildKpiCard('kpi-visits-planned', 'Planlanan Ziyaret', 'navy', 'planned', 'calendar'));
        kpiGrid.appendChild(buildKpiCard('kpi-visits-completed', 'Tamamlanan Ziyaret', 'navy', 'completed', 'check'));
      }
      if (hasPerm(permissions, 'assessments.view')) {
        kpiGrid.appendChild(buildKpiCard('kpi-assessments-total', 'Toplam Değerlendirme', 'teal', 'Aktif değerlendirmeler', 'check'));
        kpiGrid.appendChild(buildKpiCard('kpi-assessments-completed', 'Tamamlanan Değerlendirme', 'teal', 'completed + approved', 'check'));
        kpiGrid.appendChild(buildKpiCard('kpi-summaries-count', 'Hesaplanmış Özet', 'navy', 'İlk ' + SUMMARY_SCAN + ' taranır', 'layers'));
        kpiGrid.appendChild(buildKpiCard('kpi-avg-score', 'Ortalama Skor', 'navy', '0–100', 'chart'));
        kpiGrid.appendChild(buildKpiCard('kpi-common-maturity', 'En Yaygın Olgunluk', 'navy', 'Taranan özetler', 'award'));
      }
      content.appendChild(kpiGrid);

      if (hasPerm(permissions, 'assessments.view')) {
        content.appendChild(buildOverviewSection());
      }
      if (hasPerm(permissions, 'visits.view')) {
        content.appendChild(buildRecentVisitsSection());
      }

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      loadData(permissions);
    });
  }

  function loadData(permissions) {
    var companiesDone = hasPerm(permissions, 'companies.view')
      ? loadCompanies(permissions)
      : Promise.resolve({});
    companiesDone.then(function (ctx) {
      var companyMap = (ctx && ctx.companyMap) || {};
      if (hasPerm(permissions, 'visits.view')) loadVisits(companyMap);
      if (hasPerm(permissions, 'assessments.view')) loadAssessments(companyMap);
    });
  }

  // ── Companies ────────────────────────────────────────────────────────────────
  function loadCompanies(permissions) {
    var opts = { limit: 500 };
    var hasArchive = hasPerm(permissions, 'companies.archive');
    if (hasArchive) opts.includeArchived = 'true';
    return window.KPYApp.CompaniesRepository.list(opts).then(function (res) {
      var items = (res && res.ok && (res.items || res.companies)) || [];
      var companyMap = {};
      items.forEach(function (c) { companyMap[c.id] = c.companyName || c.companyCode || c.id; });
      var total = (res && typeof res.total === 'number') ? res.total : items.length;
      var active = hasArchive
        ? items.filter(function (c) { return !c.isArchived; }).length
        : total;
      setText('kpi-companies-total', (res && res.ok) ? String(total) : 'N/A');
      setText('kpi-companies-active', (res && res.ok) ? String(active) : 'N/A');
      return { companyMap: companyMap };
    }).catch(function () {
      setText('kpi-companies-total', 'N/A');
      setText('kpi-companies-active', 'N/A');
      return { companyMap: {} };
    });
  }

  // ── Visits ───────────────────────────────────────────────────────────────────
  function loadVisits(companyMap) {
    return window.KPYApp.VisitsRepository.list({ limit: LIST_LIMIT }).then(function (res) {
      if (!res || !res.ok) {
        setText('kpi-visits-total', 'N/A');
        renderListError('recent-visits-body', (res && res.error) || 'Ziyaretler yüklenemedi.');
        return;
      }
      var items = res.items || [];
      var total = typeof res.total === 'number' ? res.total : items.length;
      setText('kpi-visits-total', String(total));
      setText('kpi-visits-planned', String(countByStatus(items, 'visitStatus', ['planned'])));
      setText('kpi-visits-completed', String(countByStatus(items, 'visitStatus', ['completed'])));
      renderRecentVisits(items.slice(0, RECENT_LIMIT), companyMap);
    }).catch(function () {
      setText('kpi-visits-total', 'N/A');
      renderListError('recent-visits-body', 'Sunucuya ulaşılamadı.');
    });
  }

  // ── Assessments + Summaries ──────────────────────────────────────────────────
  function loadAssessments(companyMap) {
    return window.KPYApp.AssessmentsRepository.list({ limit: LIST_LIMIT }).then(function (res) {
      if (!res || !res.ok) {
        setText('kpi-assessments-total', 'N/A');
        renderListError('assessment-overview-body', (res && res.error) || 'Değerlendirmeler yüklenemedi.');
        return;
      }
      var items = res.items || [];
      var total = typeof res.total === 'number' ? res.total : items.length;
      setText('kpi-assessments-total', String(total));
      setText('kpi-assessments-completed', String(countByStatus(items, 'assessmentStatus', COMPLETED_A_STATUSES)));

      var scan = items.slice(0, SUMMARY_SCAN);
      var repo = window.KPYApp.AssessmentsRepository;
      var promises = scan.map(function (a) {
        return repo.getSummary(a.id).then(function (sRes) {
          return (sRes && (sRes.ok || sRes.success) && sRes.data) ? sRes.data : null;
        }).catch(function () { return null; });
      });

      return Promise.all(promises).then(function (summaries) {
        var byId = {};
        scan.forEach(function (a, i) { byId[a.id] = summaries[i]; });
        var stats = computeSummaryStats(summaries);
        setText('kpi-summaries-count', String(stats.calculatedCount));
        setText('kpi-avg-score', stats.avgOverall === null ? '—' : fmtScore(stats.avgOverall));
        setText('kpi-common-maturity', stats.commonMaturity ? maturityLabel(stats.commonMaturity) : 'Henüz belirlenmedi');
        renderOverview(items.slice(0, RECENT_LIMIT), byId, companyMap, stats.calculatedCount);
      });
    }).catch(function () {
      setText('kpi-assessments-total', 'N/A');
      renderListError('assessment-overview-body', 'Sunucuya ulaşılamadı.');
    });
  }

  // ── Overview section ─────────────────────────────────────────────────────────
  function buildOverviewSection() {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'assessment-overview';
    card.style.marginBottom = '20px';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = 'Değerlendirme Özeti';
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'assessment-overview-body';
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function renderOverview(items, summaryById, companyMap, calculatedCount) {
    var body = document.getElementById('assessment-overview-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    if (!items.length) {
      appendEmpty(body, 'assessment-overview-empty', 'Henüz değerlendirme kaydı yok.');
      return;
    }

    // Değerlendirme var ama hiçbiri hesaplanmamışsa kullanıcıyı yönlendir.
    if (calculatedCount === 0) {
      var note = document.createElement('p');
      note.id = 'dashboard-no-summary-note';
      note.setAttribute('role', 'status');
      note.style.cssText = 'color:var(--gray-500);margin:0 0 12px;font-size:13px;';
      note.textContent = 'Henüz hesaplanmış değerlendirme özeti yok.';
      body.appendChild(note);
    }

    var wrap = document.createElement('div');
    wrap.style.overflowX = 'auto';
    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'assessment-overview-table';
    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Firma', 'Durum', 'Skor', 'Olgunluk', 'Tamamlanma', ''].forEach(function (c) {
      var th = document.createElement('th');
      th.textContent = c;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');

    items.forEach(function (a) {
      var data = summaryById ? summaryById[a.id] : null;
      var overall = (data && data.overall) || {};
      var calculated = data && data.calculated;
      var tr = document.createElement('tr');
      tr.setAttribute('data-assessment-id', String(a.id));

      appendCell(tr, companyMap[a.companyId] || a.companyId || '—');
      appendCell(tr, A_STATUS_LABELS[a.assessmentStatus] || a.assessmentStatus || '—');
      appendCell(tr, calculated ? fmtScore(overall.overallScore) : 'Henüz hesaplanmadı');
      appendCell(tr, calculated ? maturityLabel(overall.maturityLevel) : '—');
      appendCell(tr, calculated ? fmtRatio(overall.completionRatio) : '—');

      var actCell = document.createElement('td');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline btn-sm';
      btn.setAttribute('data-action', 'view-assessment');
      btn.textContent = 'Detaya git';
      btn.addEventListener('click', function () {
        window.KPYApp.Router.navigate('assessments/' + a.id);
      });
      actCell.appendChild(btn);
      tr.appendChild(actCell);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    body.appendChild(wrap);
  }

  // ── Recent visits section ─────────────────────────────────────────────────────
  function buildRecentVisitsSection() {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'recent-visits';
    var h = document.createElement('div');
    h.className = 'card-header';
    var t = document.createElement('h3');
    t.textContent = 'Son Ziyaretler';
    h.appendChild(t);
    card.appendChild(h);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'recent-visits-body';
    body.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.textContent = 'Yükleniyor…';
    body.appendChild(p);
    card.appendChild(body);
    return card;
  }

  function renderRecentVisits(items, companyMap) {
    var body = document.getElementById('recent-visits-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    if (!items.length) {
      appendEmpty(body, 'recent-visits-empty', 'Henüz ziyaret kaydı yok.');
      return;
    }

    var wrap = document.createElement('div');
    wrap.style.overflowX = 'auto';
    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'recent-visits-table';
    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Firma', 'Tarih', 'Durum', ''].forEach(function (c) {
      var th = document.createElement('th');
      th.textContent = c;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');

    items.forEach(function (v) {
      var tr = document.createElement('tr');
      tr.setAttribute('data-visit-id', String(v.id));
      appendCell(tr, companyMap[v.companyId] || v.companyId || '—');
      appendCell(tr, v.visitDate || '—');
      appendCell(tr, V_STATUS_LABELS[v.visitStatus] || v.visitStatus || '—');
      var actCell = document.createElement('td');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline btn-sm';
      btn.setAttribute('data-action', 'view-visit');
      btn.textContent = 'Detay';
      btn.addEventListener('click', function () {
        window.KPYApp.Router.navigate('visits/' + v.id);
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
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/></svg>',
    award: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="6"/><path d="M8.2 13.9 7 22l5-3 5 3-1.2-8.1"/></svg>'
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
    fmtRatio: fmtRatio,
    fmtScore: fmtScore,
    countByStatus: countByStatus,
    computeSummaryStats: computeSummaryStats,
  };
})();
