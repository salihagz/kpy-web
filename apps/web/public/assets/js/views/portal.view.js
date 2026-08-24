(function () {
  'use strict';

  // Firma portalı görünümü (Faz D + zenginleştirme). Firma kullanıcısı YALNIZ kendi
  // firmasının özetini + onaylı AI raporunu görür (veri izolasyonu backend'de sağlanır).
  // Sekmeli, interaktif: Genel Bakış · Boyut Analizi (radar) · Uzman Raporu.

  var MATURITY_LABELS = { initial: 'Başlangıç', developing: 'Gelişen', managed: 'Yönetilen', optimized: 'Optimize', leading: 'Lider' };
  var A_STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };
  var SEVERITY_CLASS = { high: 'badge-red', medium: 'badge-warning', low: 'badge-blue', info: 'badge-blue' };
  var SEVERITY_LABEL = { high: 'Yüksek', medium: 'Orta', low: 'Düşük', info: 'Bilgi' };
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
  function severityLabel(s) { return SEVERITY_LABEL[s] || s || ''; }
  function scoreColor(score) {
    var n = Number(score);
    if (!isFinite(n)) return 'var(--teal)';
    return n >= 60 ? 'var(--teal)' : (n >= 40 ? '#d9a520' : '#e05252');
  }

  // ── Radar grafiği (yalnız gerçek tarayıcı; mock DOM'da null döner) ──────────
  function buildRadarChart(dims) {
    if (!dims || !dims.length) return null;
    if (typeof document.createElementNS !== 'function') return null;
    var NS = 'http://www.w3.org/2000/svg';
    var W = 340, H = 320, cx = 170, cy = 160, R = 116, N = dims.length;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', '100%');
    svg.setAttribute('class', 'radar-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Boyut skorları radar grafiği');
    function pt(i, r) {
      var ang = -Math.PI / 2 + i * 2 * Math.PI / N;
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    }
    [0.25, 0.5, 0.75, 1].forEach(function (f) {
      var pts = dims.map(function (_, i) { return pt(i, R * f).join(','); }).join(' ');
      var poly = document.createElementNS(NS, 'polygon');
      poly.setAttribute('points', pts);
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', 'var(--border)');
      poly.setAttribute('stroke-width', '1');
      svg.appendChild(poly);
    });
    dims.forEach(function (_, i) {
      var p = pt(i, R);
      var ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', cx); ln.setAttribute('y1', cy);
      ln.setAttribute('x2', p[0]); ln.setAttribute('y2', p[1]);
      ln.setAttribute('stroke', 'var(--border)'); ln.setAttribute('stroke-width', '1');
      svg.appendChild(ln);
    });
    function clamp(v) { var n = Number(v); if (!isFinite(n)) return 0; return Math.max(0, Math.min(100, n)); }
    var dpts = dims.map(function (d, i) { return pt(i, R * clamp(d.score) / 100).join(','); }).join(' ');
    var area = document.createElementNS(NS, 'polygon');
    area.setAttribute('points', dpts);
    area.setAttribute('fill', 'color-mix(in srgb, var(--teal) 24%, transparent)');
    area.setAttribute('stroke', 'var(--teal)');
    area.setAttribute('stroke-width', '2.5');
    area.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(area);
    dims.forEach(function (d, i) {
      var p = pt(i, R * clamp(d.score) / 100);
      var c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', p[0]); c.setAttribute('cy', p[1]); c.setAttribute('r', '3.5');
      c.setAttribute('fill', 'var(--teal-dark)');
      c.setAttribute('stroke', 'var(--surface)'); c.setAttribute('stroke-width', '1.5');
      svg.appendChild(c);
      var lp = pt(i, R + 16);
      var tx = document.createElementNS(NS, 'text');
      tx.setAttribute('x', lp[0]); tx.setAttribute('y', lp[1]);
      tx.setAttribute('text-anchor', 'middle');
      tx.setAttribute('dominant-baseline', 'middle');
      tx.setAttribute('font-size', '9');
      tx.setAttribute('fill', 'var(--muted)');
      tx.textContent = d.code || '';
      svg.appendChild(tx);
    });
    return svg;
  }

  var TABS = [
    { id: 'overview', label: 'Genel Bakış' },
    { id: 'dimensions', label: 'Boyut Analizi' },
    { id: 'report', label: 'Uzman Raporu' },
  ];

  // ── Render ──────────────────────────────────────────────────────────────────
  function render() {
    window.KPYApp.views.Shell.render(function (main) {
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

      // Firma bilgi kartı
      var welcome = document.createElement('div');
      welcome.className = 'card';
      welcome.style.marginBottom = '20px';
      var wb = document.createElement('div');
      wb.className = 'card-body';
      var wt = document.createElement('p');
      wt.style.cssText = 'font-size:15px;color:var(--gray-700);margin:0;';
      var strong = document.createElement('strong');
      strong.id = 'portal-company-name';
      strong.textContent = '—';
      wt.appendChild(document.createTextNode('Hoş geldiniz — '));
      wt.appendChild(strong);
      var sectorSpan = document.createElement('span');
      sectorSpan.id = 'portal-company-sector';
      sectorSpan.style.color = 'var(--gray-500)';
      wt.appendChild(sectorSpan);
      wb.appendChild(wt);
      welcome.appendChild(wb);
      content.appendChild(welcome);

      // Sekme çubuğu
      var tabBar = document.createElement('div');
      tabBar.className = 'portal-tabs';
      tabBar.id = 'portal-tabs';
      TABS.forEach(function (t) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'portal-tab';
        btn.id = 'portal-tab-' + t.id;
        btn.setAttribute('data-tab', t.id);
        btn.textContent = t.label;
        btn.addEventListener('click', function () { activateTab(t.id); });
        tabBar.appendChild(btn);
      });
      content.appendChild(tabBar);

      // Panel: Genel Bakış
      var pOverview = panel('overview');
      var kpiGrid = document.createElement('div');
      kpiGrid.className = 'grid-auto';
      kpiGrid.style.marginBottom = '20px';
      kpiGrid.appendChild(buildStatCard('portal-kpi-score', 'Genel Skor', 'teal', '0–100'));
      kpiGrid.appendChild(buildStatCard('portal-kpi-maturity', 'Olgunluk Seviyesi', 'navy', 'Değerlendirme sonucu'));
      kpiGrid.appendChild(buildStatCard('portal-kpi-status', 'Değerlendirme Durumu', 'navy', 'Son değerlendirme'));
      pOverview.appendChild(kpiGrid);
      pOverview.appendChild(buildCard('portal-gauge', 'Olgunluk Göstergesi', 'portal-gauge-body'));
      pOverview.appendChild(buildCard('portal-highlights', 'Öne Çıkanlar', 'portal-highlights-body'));
      content.appendChild(pOverview);

      // Panel: Boyut Analizi
      var pDims = panel('dimensions');
      pDims.appendChild(buildCard('portal-dimensions', 'Boyut Skorları', 'portal-dimensions-body'));
      content.appendChild(pDims);

      // Panel: Uzman Raporu
      var pReport = panel('report');
      pReport.appendChild(buildCard('portal-report', 'Uzman Değerlendirme Raporu', 'portal-report-body'));
      content.appendChild(pReport);

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      activateTab('overview');
      loadData();
    });
  }

  function panel(id) {
    var p = document.createElement('div');
    p.className = 'portal-tab-panel';
    p.id = 'portal-panel-' + id;
    return p;
  }

  function activateTab(id) {
    TABS.forEach(function (t) {
      var btn = document.getElementById('portal-tab-' + t.id);
      var pnl = document.getElementById('portal-panel-' + t.id);
      var active = t.id === id;
      if (btn) btn.className = 'portal-tab' + (active ? ' active' : '');
      if (pnl) pnl.style.display = active ? 'block' : 'none';
    });
  }

  function loadData() {
    window.KPYApp.PortalRepository.getOverview().then(function (res) {
      if (!res || !res.ok) {
        setText('portal-kpi-score', 'N/A');
        setText('portal-kpi-maturity', 'N/A');
        setText('portal-kpi-status', 'N/A');
        renderListError('portal-gauge-body', (res && res.error) || 'Veriler yüklenemedi.');
        renderListError('portal-highlights-body', (res && res.error) || 'Veriler yüklenemedi.');
        renderListError('portal-dimensions-body', (res && res.error) || 'Veriler yüklenemedi.');
        renderListError('portal-report-body', (res && res.error) || 'Rapor yüklenemedi.');
        return;
      }

      if (res.company) {
        setText('portal-company-name', res.company.name || res.company.code || '—');
        var sec = document.getElementById('portal-company-sector');
        if (sec && res.company.sector) sec.textContent = ' · ' + res.company.sector;
      }

      var summary = res.summary;
      setText('portal-kpi-score', summary ? fmtScore(summary.overallScore) : '—');
      setText('portal-kpi-maturity', summary ? maturityLabel(summary.maturityLevel) : 'Henüz belirlenmedi');
      setText('portal-kpi-status', res.assessment ? assessmentStatusLabel(res.assessment.status) : 'Değerlendirme yok');

      renderGauge(summary);
      renderHighlights(res.report, res.dimensions || []);
      renderDimensions(res.dimensions || [], res.comparison || null);
      renderReport(res.report);
    }).catch(function () {
      setText('portal-kpi-score', 'N/A');
      setText('portal-kpi-maturity', 'N/A');
      setText('portal-kpi-status', 'N/A');
      renderListError('portal-gauge-body', 'Sunucuya ulaşılamadı.');
      renderListError('portal-highlights-body', 'Sunucuya ulaşılamadı.');
      renderListError('portal-dimensions-body', 'Sunucuya ulaşılamadı.');
      renderListError('portal-report-body', 'Sunucuya ulaşılamadı.');
    });
  }

  // ── Olgunluk göstergesi (skor barı + seviye bantları) ──────────────────────
  function renderGauge(summary) {
    var body = document.getElementById('portal-gauge-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    if (!summary || summary.overallScore === null || summary.overallScore === undefined) {
      appendEmpty(body, 'portal-gauge-empty', 'Henüz hesaplanmış genel skor yok.');
      return;
    }
    var score = Math.max(0, Math.min(100, Number(summary.overallScore)));
    var wrap = document.createElement('div');
    wrap.id = 'portal-gauge-bar';

    var scoreLine = document.createElement('div');
    scoreLine.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;';
    var big = document.createElement('span');
    big.style.cssText = 'font-size:32px;font-weight:800;color:' + scoreColor(score) + ';';
    big.textContent = fmtScore(score);
    var lvl = document.createElement('span');
    lvl.className = 'badge badge-navy';
    lvl.textContent = maturityLabel(summary.maturityLevel);
    scoreLine.appendChild(big);
    scoreLine.appendChild(lvl);
    wrap.appendChild(scoreLine);

    var track = document.createElement('div');
    track.className = 'maturity-track';
    track.style.height = '18px';
    var fill = document.createElement('div');
    fill.className = 'maturity-fill';
    fill.style.width = score + '%';
    fill.style.background = scoreColor(score);
    track.appendChild(fill);
    wrap.appendChild(track);

    // Seviye bantları etiketleri
    var bands = document.createElement('div');
    bands.style.cssText = 'display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:6px;';
    ['Başlangıç', 'Gelişen', 'Yönetilen', 'Optimize', 'Lider'].forEach(function (b) {
      var s = document.createElement('span');
      s.textContent = b;
      bands.appendChild(s);
    });
    wrap.appendChild(bands);
    body.appendChild(wrap);
  }

  // ── Öne çıkanlar (en güçlü + en zayıf boyut) ────────────────────────────────
  function renderHighlights(report, dims) {
    var body = document.getElementById('portal-highlights-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    var scored = (dims || []).filter(function (d) { return d.score !== null && d.score !== undefined; });
    if (!scored.length) {
      appendEmpty(body, 'portal-highlights-empty', 'Öne çıkan bulgular için henüz yeterli veri yok.');
      return;
    }
    var sorted = scored.slice().sort(function (a, b) { return Number(b.score) - Number(a.score); });
    var best = sorted[0];
    var worst = sorted[sorted.length - 1];

    var grid = document.createElement('div');
    grid.className = 'grid-2';
    grid.appendChild(highlightCard('En Güçlü Alan', best.name || best.code, fmtScore(best.score), 'badge-green'));
    grid.appendChild(highlightCard('En Çok Gelişim Gereken', worst.name || worst.code, fmtScore(worst.score), 'badge-warning'));
    body.appendChild(grid);
  }

  function highlightCard(label, name, score, badgeClass) {
    var card = document.createElement('div');
    card.style.cssText = 'border:1px solid var(--border);border-radius:var(--border-radius);padding:14px;background:var(--surface-2);';
    var l = document.createElement('div');
    l.style.cssText = 'font-size:12px;color:var(--muted);margin-bottom:6px;';
    l.textContent = label;
    card.appendChild(l);
    var n = document.createElement('div');
    n.style.cssText = 'font-size:15px;font-weight:700;color:var(--gray-800);margin-bottom:8px;';
    n.textContent = name;
    card.appendChild(n);
    var b = document.createElement('span');
    b.className = 'badge ' + badgeClass;
    b.textContent = score;
    card.appendChild(b);
    return card;
  }

  // ── Boyut skorları (radar + emsal kıyaslama çubukları) ─────────────────────
  function renderDimensions(dims, comparison) {
    var body = document.getElementById('portal-dimensions-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    if (!dims.length) {
      appendEmpty(body, 'portal-dimensions-empty', 'Henüz hesaplanmış boyut skoru yok.');
      return;
    }

    var peerCount = comparison ? (comparison.peerSampleCount || 0) : 0;
    var hasPeer = peerCount > 0;

    // Radar (varsa) + çubuklar yan yana.
    var layout = document.createElement('div');
    layout.className = 'grid-2';
    layout.style.alignItems = 'start';

    var radar = buildRadarChart(dims);
    if (radar) {
      var radarWrap = document.createElement('div');
      radarWrap.id = 'portal-dimensions-radar';
      radarWrap.style.cssText = 'display:flex;justify-content:center;';
      radarWrap.appendChild(radar);
      layout.appendChild(radarWrap);
    }

    var barsWrap = document.createElement('div');

    // Emsal açıklaması + gösterge (legend).
    var cap = document.createElement('div');
    cap.id = 'portal-peer-caption';
    cap.style.cssText = 'font-size:12px;color:var(--muted);margin-bottom:12px;';
    if (hasPeer) {
      cap.innerHTML = '<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--teal);vertical-align:middle;margin-right:4px;"></span>Firmanız' +
        '<span style="display:inline-block;width:2px;height:12px;background:var(--navy);vertical-align:middle;margin:0 4px 0 14px;"></span>Emsal ortalaması' +
        ' · ' + peerCount + ' benzer firma';
    } else {
      cap.textContent = 'Emsal karşılaştırması için yeterli benzer firma verisi yok.';
    }
    barsWrap.appendChild(cap);

    var bars = document.createElement('div');
    bars.className = 'maturity-bars';
    bars.id = 'portal-dimensions-bars';
    dims.forEach(function (d) {
      var score = (d.score === null || d.score === undefined) ? 0 : Number(d.score);
      var peer = (d.peerAverage === null || d.peerAverage === undefined) ? null : Number(d.peerAverage);
      var row = document.createElement('div');
      row.className = 'maturity-row';

      var lbl = document.createElement('span');
      lbl.className = 'maturity-label';
      lbl.style.width = '160px';
      lbl.textContent = d.name || d.code;
      row.appendChild(lbl);

      var track = document.createElement('div');
      track.className = 'maturity-track';
      track.style.position = 'relative';
      var fill = document.createElement('div');
      fill.className = 'maturity-fill';
      fill.style.width = Math.max(0, Math.min(100, score)) + '%';
      fill.style.background = scoreColor(score);
      track.appendChild(fill);
      // Emsal ortalaması işaretçisi (dikey çizgi).
      if (peer !== null) {
        var marker = document.createElement('div');
        marker.className = 'peer-marker';
        marker.style.cssText = 'position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--navy);left:' + Math.max(0, Math.min(100, peer)) + '%;';
        marker.title = 'Emsal ortalaması: ' + fmtScore(peer);
        track.appendChild(marker);
      }
      row.appendChild(track);

      var cnt = document.createElement('span');
      cnt.className = 'maturity-count';
      cnt.textContent = fmtScore(d.score);
      row.appendChild(cnt);

      // Fark rozeti (firmanız − emsal).
      if (d.difference !== null && d.difference !== undefined) {
        var diff = Number(d.difference);
        var badge = document.createElement('span');
        badge.className = 'badge ' + (diff >= 0 ? 'badge-green' : 'badge-red');
        badge.style.marginLeft = '8px';
        badge.textContent = (diff >= 0 ? '+' : '') + fmtScore(diff);
        badge.title = 'Emsal ortalamasına göre fark';
        row.appendChild(badge);
      }

      bars.appendChild(row);
    });
    barsWrap.appendChild(bars);
    layout.appendChild(barsWrap);

    body.appendChild(layout);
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

    var headRow = document.createElement('div');
    headRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px;';
    var meta = document.createElement('p');
    meta.className = 'portal-report-meta';
    meta.style.cssText = 'color:var(--gray-500);font-size:13px;margin:0;';
    meta.textContent = 'Sürüm v' + (report.version != null ? report.version : '—') +
      (report.approvedAt ? ' · Onaylandı: ' + String(report.approvedAt).slice(0, 10) : '');
    headRow.appendChild(meta);
    var printBtn = document.createElement('button');
    printBtn.type = 'button';
    printBtn.id = 'portal-report-print-btn';
    printBtn.className = 'btn btn-outline btn-sm';
    printBtn.textContent = 'Raporu Yazdır / PDF';
    printBtn.addEventListener('click', function () { window.KPYApp.Router.navigate('portal-report-print'); });
    headRow.appendChild(printBtn);
    body.appendChild(headRow);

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
    appendItemList(body, 'Riskler', o.risks, function (r) {
      return { title: r.title, meta: severityLabel(r.severity), detail: r.evidence, badge: SEVERITY_CLASS[r.severity] || 'badge-blue' };
    });
    appendActionList(body, 'Öncelikli Aksiyonlar', o.priorityActions);
    appendRoadmap(body, 'Kısa Vadeli Yol Haritası', o.shortTermRoadmap);
    appendRoadmap(body, 'Orta Vadeli Yol Haritası', o.mediumTermRoadmap);

    if (o.comparisonCommentary) {
      body.appendChild(section('Kıyaslama Yorumu'));
      var cc = document.createElement('p');
      cc.className = 'portal-prose';
      cc.textContent = o.comparisonCommentary;
      body.appendChild(cc);
    }

    appendSectorResearch(body, o.sectorResearch);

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

  function sectorSummaryLines(s) { var F = window.KPYApp.SectorFormat; return F ? F.summaryLines(s) : []; }
  function sourceDomain(u) { var F = window.KPYApp.SectorFormat; return F ? F.domain(u) : ''; }

  // Sektör Araştırması — grounded web kaynağı + TIKLANABİLİR linkler (yalnız http(s)).
  // Ham web metnindeki markdown işaretleri (#, **, -) temizlenip sade gösterilir.
  function appendSectorResearch(body, sr) {
    if (!sr || sr.grounded !== true) return;
    var lines = sectorSummaryLines(sr.summary);
    var sources = (Array.isArray(sr.sources) ? sr.sources : []).filter(function (s) { return s && s.url; });
    if (!lines.length && !sources.length) return;

    body.appendChild(section('Sektör Araştırması' + (sr.sector ? ' — ' + sr.sector : '')));

    var intro = document.createElement('p');
    intro.className = 'panel-item-meta';
    intro.style.cssText = 'margin:0 0 12px;';
    intro.textContent = 'Web kaynaklarından derlenen güncel sektör bağlamı. Firmanızın skorlarıyla doğrudan kıyaslanmaz; genel değerlendirme içindir.';
    body.appendChild(intro);

    if (lines.length) {
      var box = document.createElement('div');
      box.className = 'sector-callout';
      lines.forEach(function (ln) {
        var elp = document.createElement(ln.heading ? 'div' : 'p');
        elp.className = ln.heading ? 'sector-callout-h' : 'sector-callout-p';
        elp.textContent = ln.text;
        box.appendChild(elp);
      });
      body.appendChild(box);
    }

    if (sources.length) {
      var h = document.createElement('div');
      h.className = 'sector-sources-h';
      h.textContent = 'Kaynaklar (' + sources.length + ')';
      body.appendChild(h);
      var ul = document.createElement('ul');
      ul.className = 'sector-sources';
      sources.forEach(function (s) {
        var li = document.createElement('li');
        var a = document.createElement('a');
        a.setAttribute('href', s.url);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        a.textContent = s.title || sourceDomain(s.url);
        var dom = document.createElement('span');
        dom.className = 'sector-source-domain';
        dom.textContent = ' · ' + sourceDomain(s.url);
        li.appendChild(a);
        li.appendChild(dom);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }
  }

  function appendRoadmap(body, title, steps) {
    if (!Array.isArray(steps) || !steps.length) return;
    body.appendChild(section(title));
    var ol = document.createElement('ol');
    ol.className = 'portal-roadmap';
    ol.style.cssText = 'margin:0;padding-left:20px;color:var(--gray-700);font-size:14px;line-height:1.7;';
    steps.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function (s) {
      var li = document.createElement('li');
      li.textContent = s.action || s.title || '';
      ol.appendChild(li);
    });
    body.appendChild(ol);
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
    severityLabel: severityLabel,
    scoreColor: scoreColor,
  };
})();
