(function () {
  'use strict';

  var STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };
  var MATURITY_LABELS = {
    initial: 'Başlangıç',
    developing: 'Gelişen',
    managed: 'Yönetilen',
    optimized: 'Optimize',
    leading: 'Lider',
  };

  // Sayfa durumu (tek değerlendirme detayı boyunca).
  var current = { assessment: null, scores: {}, dimensions: [] };

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function maturityLabel(level) {
    if (!level) return 'Henüz belirlenmedi';
    return MATURITY_LABELS[level] || level;
  }

  // Bir skor kaydı "puanlanmış" sayılır mı? scale/numeric → numericScore; boolean → booleanValue.
  function _isScored(s) {
    if (!s) return false;
    if (s.numericScore !== null && s.numericScore !== undefined) return true;
    if (s.booleanValue !== null && s.booleanValue !== undefined) return true;
    return false;
  }

  // Statik sekme ikonları (veri içermez — güvenli).
  var TAB_ICONS = {
    scores: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
    open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    expert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10"/><path d="M12 6v6l4 2"/></svg>',
    report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  };

  // Radar grafiği — yalnızca gerçek tarayıcıda (createElementNS) üretilir; testteki
  // mock DOM'da güvenle atlanır. innerHTML KULLANMAZ (setAttribute ile çizer).
  function buildRadarChart(dims) {
    if (!dims || !dims.length) return null;
    if (typeof document.createElementNS !== 'function') return null;
    var NS = 'http://www.w3.org/2000/svg';
    var W = 320, H = 300, cx = 160, cy = 150, R = 108, N = dims.length;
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
      poly.setAttribute('stroke', 'var(--line-2)');
      poly.setAttribute('stroke-width', '1');
      svg.appendChild(poly);
    });
    dims.forEach(function (_, i) {
      var p = pt(i, R);
      var ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', cx); ln.setAttribute('y1', cy);
      ln.setAttribute('x2', p[0]); ln.setAttribute('y2', p[1]);
      ln.setAttribute('stroke', 'var(--line-2)'); ln.setAttribute('stroke-width', '1');
      svg.appendChild(ln);
    });
    function clamp(v) { var n = Number(v); if (!isFinite(n)) return 0; return Math.max(0, Math.min(100, n)); }
    var dpts = dims.map(function (d, i) { return pt(i, R * clamp(d.dimensionScore) / 100).join(','); }).join(' ');
    var area = document.createElementNS(NS, 'polygon');
    area.setAttribute('points', dpts);
    area.setAttribute('fill', 'color-mix(in srgb, var(--teal) 24%, transparent)');
    area.setAttribute('stroke', 'var(--teal)');
    area.setAttribute('stroke-width', '2.5');
    area.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(area);
    dims.forEach(function (d, i) {
      var p = pt(i, R * clamp(d.dimensionScore) / 100);
      var c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', p[0]); c.setAttribute('cy', p[1]); c.setAttribute('r', '3.5');
      c.setAttribute('fill', 'var(--teal-dark)');
      c.setAttribute('stroke', 'var(--surface)'); c.setAttribute('stroke-width', '1.5');
      svg.appendChild(c);
      // Boyut kodu etiketi
      var lp = pt(i, R + 16);
      var tx = document.createElementNS(NS, 'text');
      tx.setAttribute('x', lp[0]); tx.setAttribute('y', lp[1]);
      tx.setAttribute('text-anchor', 'middle');
      tx.setAttribute('dominant-baseline', 'middle');
      tx.setAttribute('font-size', '9');
      tx.setAttribute('fill', 'var(--muted)');
      tx.textContent = d.dimensionCode || '';
      svg.appendChild(tx);
    });
    return svg;
  }

  function render(assessmentId) {
    current = { assessment: null, scores: {}, dimensions: [] };
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'assessment-detail-content';
      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);
      renderLoading(content);
      loadAssessment(assessmentId, content);
    });
  }

  function renderLoading(content) {
    content.innerHTML = '';
    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Değerlendirme Detayı';
    header.appendChild(h1);
    content.appendChild(header);
    content.setAttribute('aria-busy', 'true');
    var spinner = document.createElement('div');
    spinner.className = 'spinner';
    spinner.id = 'assessment-detail-spinner';
    content.appendChild(spinner);
  }

  function loadAssessment(assessmentId, content) {
    window.KPYApp.AssessmentsRepository.get(assessmentId).then(function (res) {
      if (res && res.ok && res.assessment) {
        current.assessment = res.assessment;
        renderDetail(res.assessment, content);
      } else {
        renderError(content, (res && res.error) || 'Değerlendirme bulunamadı.');
      }
    }).catch(function () {
      renderError(content, 'Sunucuya ulaşılamadı.');
    });
  }

  function renderError(content, message) {
    content.innerHTML = '';
    content.setAttribute('aria-busy', 'false');
    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Değerlendirme Detayı';
    header.appendChild(h1);
    content.appendChild(header);
    content.appendChild(buildBackButton());
    var errEl = document.createElement('div');
    errEl.className = 'alert alert-danger';
    errEl.id = 'assessment-detail-error';
    errEl.setAttribute('role', 'alert');
    errEl.textContent = message;
    content.appendChild(errEl);
  }

  function renderDetail(a, content) {
    content.innerHTML = '';
    content.setAttribute('aria-busy', 'false');

    var header = document.createElement('div');
    header.className = 'page-header';
    var titleWrap = document.createElement('div');
    var h1 = document.createElement('h1');
    h1.id = 'assessment-detail-title';
    h1.textContent = 'Değerlendirme';
    titleWrap.appendChild(h1);
    var statusLine = document.createElement('p');
    statusLine.style.cssText = 'margin:4px 0 0;font-size:14px;color:var(--gray-500);';
    var statusBadge = document.createElement('span');
    statusBadge.className = 'badge badge-blue';
    statusBadge.id = 'assessment-detail-status';
    statusBadge.textContent = STATUS_LABELS[a.assessmentStatus] || a.assessmentStatus || '';
    statusLine.appendChild(statusBadge);
    titleWrap.appendChild(statusLine);
    header.appendChild(titleWrap);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;';
    actions.appendChild(buildBackButton());
    if (hasPermission('assessments.edit') && !a.isArchived) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-teal';
      editBtn.id = 'btn-edit-assessment';
      editBtn.textContent = 'Düzenle';
      editBtn.addEventListener('click', function () {
        window.KPYApp.views.AssessmentForm.open(a.id, function () { loadAssessment(a.id, content); });
      });
      actions.appendChild(editBtn);
    }
    header.appendChild(actions);
    content.appendChild(header);

    if (a.isArchived) {
      var archBanner = document.createElement('div');
      archBanner.className = 'alert alert-warning';
      archBanner.textContent = 'Bu değerlendirme arşivlenmiştir; skor girişi devre dışıdır.';
      content.appendChild(archBanner);
    }

    // ── Sekme yapısı ──────────────────────────────────────────────────────────
    // Bölümler alt alta yerine sekmelere dağıtılır; tüm id'ler ve mount hedefleri
    // korunur (mevcut testler getElementById ile erişmeye devam eder).
    var TAB_DEFS = [
      { id: 'scores', label: 'Genel & Skorlar' },
      { id: 'open', label: 'Açık Uçlu' },
      { id: 'expert', label: 'YZ Uzman Analizi' },
      { id: 'report', label: 'AI Rapor' },
    ];
    var tabBar = document.createElement('div');
    tabBar.className = 'detail-tabs';
    tabBar.setAttribute('role', 'tablist');
    var tabButtons = [];
    var panesById = {};
    TAB_DEFS.forEach(function (t, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'detail-tab' + (i === 0 ? ' active' : '');
      btn.id = 'detail-tab-' + t.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-tab', t.id);
      btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
      var ico = document.createElement('span');
      ico.className = 'detail-tab-ico';
      ico.innerHTML = TAB_ICONS[t.id] || '';
      btn.appendChild(ico);
      var lbl = document.createElement('span');
      lbl.textContent = t.label;
      btn.appendChild(lbl);
      btn.addEventListener('click', function () { activateTab(t.id); });
      tabBar.appendChild(btn);
      tabButtons.push(btn);

      var pane = document.createElement('div');
      pane.className = 'detail-pane' + (i === 0 ? ' active' : '');
      pane.id = 'detail-pane-' + t.id;
      pane.setAttribute('role', 'tabpanel');
      panesById[t.id] = pane;
    });

    function activateTab(id) {
      tabButtons.forEach(function (b) {
        var on = b.getAttribute('data-tab') === id;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      TAB_DEFS.forEach(function (t) {
        if (panesById[t.id]) panesById[t.id].classList.toggle('active', t.id === id);
      });
    }

    content.appendChild(tabBar);

    // Sekme 1: Genel & Skorlar (+ özet + çift skor)
    panesById.scores.appendChild(buildGeneralCard(a));
    panesById.scores.appendChild(buildScoreSection(a));
    panesById.scores.appendChild(buildSummarySection(a));
    var dualHost = document.createElement('div');
    dualHost.id = 'assessment-dual-score-host';
    panesById.scores.appendChild(dualHost);

    // Sekme 2: Açık Uçlu
    var openEndedHost = document.createElement('div');
    openEndedHost.id = 'assessment-open-ended-host';
    panesById.open.appendChild(openEndedHost);

    // Sekme 3: YZ Uzman Analizi
    var expertHost = document.createElement('div');
    expertHost.id = 'assessment-expert-analysis-host';
    panesById.expert.appendChild(expertHost);

    // Sekme 4: AI Rapor
    var aiHost = document.createElement('div');
    aiHost.id = 'assessment-ai-report-host';
    panesById.report.appendChild(aiHost);

    TAB_DEFS.forEach(function (t) { content.appendChild(panesById[t.id]); });

    // Alt modülleri host'larına bağla (guard'lı — modül yoksa ekran bozulmaz).
    var AiReport = window.KPYApp.views && window.KPYApp.views.AssessmentAiReport;
    if (AiReport && typeof AiReport.mount === 'function') { AiReport.mount(aiHost, a); }
    var OpenEnded = window.KPYApp.views && window.KPYApp.views.AssessmentOpenEnded;
    if (OpenEnded && typeof OpenEnded.mount === 'function') { OpenEnded.mount(openEndedHost, a); }
    var DualScore = window.KPYApp.views && window.KPYApp.views.AssessmentDualScore;
    if (DualScore && typeof DualScore.mount === 'function') { DualScore.mount(dualHost, a); }
    var Expert = window.KPYApp.views && window.KPYApp.views.AssessmentExpertAnalysis;
    if (Expert && typeof Expert.mount === 'function') { Expert.mount(expertHost, a); }

    loadScoresAndCriteria(a);
    loadSummary(a);
  }

  // ── 1. Genel bilgiler ─────────────────────────────────────────────────────
  function buildGeneralCard(a) {
    var card = document.createElement('div');
    card.className = 'card';
    card.style.marginBottom = '20px';
    var cardHeader = document.createElement('div');
    cardHeader.className = 'card-header';
    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Genel Bilgiler';
    cardHeader.appendChild(cardTitle);
    card.appendChild(cardHeader);

    var body = document.createElement('div');
    body.className = 'card-body';
    var grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;';

    var fields = [
      { label: 'Firma Kimliği', value: a.companyId },
      { label: 'Ziyaret Kimliği', value: a.visitId },
      { label: 'Şablon Kimliği', value: a.templateId },
      { label: 'Durum', value: STATUS_LABELS[a.assessmentStatus] || a.assessmentStatus },
      { label: 'Başlangıç', value: a.startedAt ? String(a.startedAt).slice(0, 10) : null },
      { label: 'Bitiş', value: a.completedAt ? String(a.completedAt).slice(0, 10) : null },
      { label: 'Arşiv Durumu', value: a.isArchived ? 'Arşivlendi' : 'Aktif' },
    ];
    fields.forEach(function (f) {
      if (f.value === null || f.value === undefined || f.value === '') return;
      var item = document.createElement('div');
      var lbl = document.createElement('div');
      lbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      lbl.textContent = f.label;
      item.appendChild(lbl);
      var val = document.createElement('div');
      val.style.cssText = 'font-size:14px;color:var(--gray-800);font-weight:500;';
      val.textContent = f.value;
      item.appendChild(val);
      grid.appendChild(item);
    });
    body.appendChild(grid);

    if (a.notes) {
      var notesRow = document.createElement('div');
      notesRow.style.marginTop = '16px';
      var notesLbl = document.createElement('div');
      notesLbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      notesLbl.textContent = 'Notlar';
      notesRow.appendChild(notesLbl);
      var notesVal = document.createElement('p');
      notesVal.style.cssText = 'font-size:14px;color:var(--gray-700);white-space:pre-wrap;margin:0;';
      notesVal.textContent = a.notes;
      notesRow.appendChild(notesVal);
      body.appendChild(notesRow);
    }

    card.appendChild(body);
    return card;
  }

  // ── 2. Skor girişi ────────────────────────────────────────────────────────
  function buildScoreSection(a) {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'assessment-scores-card';
    card.style.marginBottom = '20px';
    var cardHeader = document.createElement('div');
    cardHeader.className = 'card-header';
    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Skor Girişi';
    cardHeader.appendChild(cardTitle);
    card.appendChild(cardHeader);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'assessment-scores-body';
    body.setAttribute('aria-busy', 'true');
    var loadingP = document.createElement('p');
    loadingP.textContent = 'Yükleniyor…';
    body.appendChild(loadingP);
    card.appendChild(body);
    return card;
  }

  function canEditScores(a) {
    return hasPermission('assessments.edit') && !a.isArchived;
  }

  function loadScoresAndCriteria(a) {
    var repo = window.KPYApp.AssessmentTemplatesRepository;
    var aRepo = window.KPYApp.AssessmentsRepository;
    if (!repo || !aRepo) { renderScores(a); return; }

    aRepo.listScores(a.id).then(function (sRes) {
      var scores = {};
      if (sRes && sRes.ok && Array.isArray(sRes.items)) {
        sRes.items.forEach(function (s) { scores[s.criterionId] = s; });
      }
      current.scores = scores;
      return repo.listDimensions(a.templateId, {});
    }).then(function (dRes) {
      var dims = (dRes && dRes.ok && Array.isArray(dRes.items)) ? dRes.items : [];
      // Her boyut için aktif kriterleri çek.
      var chain = Promise.resolve();
      dims.forEach(function (d) {
        chain = chain.then(function () {
          return repo.listCriteria(d.id, {}).then(function (cRes) {
            d.criteria = (cRes && cRes.ok && Array.isArray(cRes.items)) ? cRes.items : [];
          });
        });
      });
      return chain.then(function () { current.dimensions = dims; renderScores(a); });
    }).catch(function () {
      renderScoresError();
    });
  }

  function renderScoresError() {
    var body = document.getElementById('assessment-scores-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    var err = document.createElement('div');
    err.className = 'alert alert-danger';
    err.setAttribute('role', 'alert');
    err.textContent = 'Skor yapısı yüklenemedi.';
    body.appendChild(err);
  }

  function renderScores(a) {
    var body = document.getElementById('assessment-scores-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    var editable = canEditScores(a);
    if (!editable) {
      var note = document.createElement('p');
      note.id = 'assessment-scores-readonly-note';
      note.style.cssText = 'color:var(--gray-500);font-size:13px;margin:0 0 12px;';
      note.textContent = a.isArchived
        ? 'Arşivlenmiş değerlendirme; skorlar salt-okunur.'
        : 'Skorları yalnızca görüntüleyebilirsiniz.';
      body.appendChild(note);
    }

    if (!current.dimensions.length) {
      var empty = document.createElement('p');
      empty.id = 'assessment-scores-empty';
      empty.style.cssText = 'color:var(--gray-500);margin:0;';
      empty.textContent = 'Bu şablon için aktif boyut/kriter bulunamadı.';
      body.appendChild(empty);
      return;
    }

    current.dimensions.forEach(function (d) {
      var dimBlock = document.createElement('div');
      dimBlock.className = 'score-dimension';
      dimBlock.setAttribute('data-dimension-id', String(d.id));
      dimBlock.style.cssText = 'margin-bottom:18px;';

      var dimTitle = document.createElement('h4');
      dimTitle.style.cssText = 'font-size:14px;font-weight:700;color:var(--navy);margin:0 0 8px;display:flex;justify-content:space-between;gap:12px;align-items:baseline;';
      var dimName = document.createElement('span');
      dimName.textContent = (d.dimensionCode ? d.dimensionCode + ' — ' : '') + (d.dimensionName || '');
      dimTitle.appendChild(dimName);

      var critList = d.criteria || [];
      var scoredCount = critList.filter(function (c) {
        return _isScored(current.scores[c.id]);
      }).length;
      var progress = document.createElement('span');
      progress.className = 'dimension-progress';
      progress.id = 'dim-progress-' + d.id;
      progress.setAttribute('data-dimension-id', String(d.id));
      progress.style.cssText = 'font-size:12px;font-weight:500;color:var(--gray-500);';
      progress.textContent = scoredCount + '/' + critList.length + ' kriter puanlandı';
      dimTitle.appendChild(progress);
      dimBlock.appendChild(dimTitle);

      critList.forEach(function (c) {
        dimBlock.appendChild(buildCriterionRow(a, c, editable));
      });

      body.appendChild(dimBlock);
    });
  }

  function buildCriterionRow(a, c, editable) {
    var row = document.createElement('div');
    row.className = 'score-criterion';
    row.setAttribute('data-criterion-id', String(c.id));
    row.style.cssText = 'display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--gray-100);flex-wrap:wrap;';

    var labelWrap = document.createElement('div');
    labelWrap.style.cssText = 'flex:1;min-width:200px;';
    var cName = document.createElement('div');
    cName.style.cssText = 'font-size:13px;color:var(--gray-800);font-weight:500;';
    cName.textContent = (c.criterionCode ? c.criterionCode + ' — ' : '') + (c.criterionName || '');
    labelWrap.appendChild(cName);
    if (c.questionText) {
      var qText = document.createElement('div');
      qText.style.cssText = 'font-size:12px;color:var(--gray-500);margin-top:2px;';
      qText.textContent = c.questionText;
      labelWrap.appendChild(qText);
    }
    row.appendChild(labelWrap);

    var controls = document.createElement('div');
    controls.style.cssText = 'display:flex;gap:6px;align-items:center;';

    var inputId = 'score-input-' + c.id;
    var isBool = c.scoreType === 'boolean';
    var existing = current.scores[c.id];
    var critLabel = (c.criterionCode ? c.criterionCode + ' — ' : '') + (c.criterionName || 'Kriter');

    var select = document.createElement('select');
    select.className = 'form-select';
    select.id = inputId;
    select.style.cssText = 'width:auto;min-width:110px;';

    if (isBool) {
      // Evet/Hayır kriteri → boolean_value olarak kaydedilir.
      var lblB = document.createElement('label');
      lblB.htmlFor = inputId;
      lblB.setAttribute('for', inputId);
      lblB.textContent = 'Cevap';
      lblB.style.cssText = 'font-size:12px;color:var(--gray-500);';
      controls.appendChild(lblB);
      select.setAttribute('aria-label', critLabel + ' cevabı (Evet/Hayır)');
      [['', 'Seçiniz'], ['true', 'Evet'], ['false', 'Hayır']].forEach(function (opt) {
        var ob = document.createElement('option');
        ob.value = opt[0];
        ob.textContent = opt[1];
        select.appendChild(ob);
      });
      if (existing && existing.booleanValue === true) select.value = 'true';
      else if (existing && existing.booleanValue === false) select.value = 'false';
    } else {
      // Ölçek/sayısal kriter → numeric_score olarak kaydedilir (mevcut davranış).
      var min = (c.minScore !== null && c.minScore !== undefined) ? Number(c.minScore) : 1;
      var max = (c.maxScore !== null && c.maxScore !== undefined) ? Number(c.maxScore) : 5;
      var lbl = document.createElement('label');
      lbl.htmlFor = inputId;
      lbl.setAttribute('for', inputId);
      lbl.textContent = 'Skor (' + min + '–' + max + ')';
      lbl.style.cssText = 'font-size:12px;color:var(--gray-500);';
      controls.appendChild(lbl);
      select.setAttribute('aria-label', critLabel + ' puanı');
      var emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = 'Puan seç';
      select.appendChild(emptyOpt);
      for (var v = min; v <= max; v++) {
        var o = document.createElement('option');
        o.value = String(v);
        o.textContent = String(v);
        select.appendChild(o);
      }
      if (existing && existing.numericScore !== null && existing.numericScore !== undefined) {
        select.value = String(existing.numericScore);
      }
    }
    if (!editable) select.disabled = true;
    controls.appendChild(select);

    if (editable) {
      var saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.id = 'save-score-' + c.id;
      saveBtn.className = 'btn btn-primary btn-sm';
      saveBtn.setAttribute('data-action', 'save-score');
      saveBtn.textContent = 'Kaydet';
      saveBtn.addEventListener('click', function () {
        saveScore(a, c, select, row);
      });
      controls.appendChild(saveBtn);

      var clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.id = 'clear-score-' + c.id;
      clearBtn.className = 'btn btn-outline btn-sm';
      clearBtn.setAttribute('data-action', 'clear-score');
      clearBtn.textContent = 'Temizle';
      clearBtn.addEventListener('click', function () {
        clearScore(a, c, select, row);
      });
      controls.appendChild(clearBtn);
    }

    row.appendChild(controls);
    return row;
  }

  function rowMsg(row, message, type) {
    var existing = document.getElementById('score-msg-' + row.getAttribute('data-criterion-id'));
    if (existing && existing.remove) existing.remove();
    var msg = document.createElement('span');
    msg.id = 'score-msg-' + row.getAttribute('data-criterion-id');
    msg.className = 'score-msg';
    msg.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    msg.style.cssText = 'font-size:12px;margin-left:8px;color:' + (type === 'danger' ? 'var(--red-600,#dc2626)' : 'var(--gray-600)') + ';';
    msg.textContent = message;
    row.appendChild(msg);
  }

  function updateDimensionProgress() {
    current.dimensions.forEach(function (d) {
      var critList = d.criteria || [];
      var scoredCount = critList.filter(function (c) {
        return _isScored(current.scores[c.id]);
      }).length;
      var el = document.getElementById('dim-progress-' + d.id);
      if (el) el.textContent = scoredCount + '/' + critList.length + ' kriter puanlandı';
    });
  }

  function saveScore(a, c, select, row) {
    var val = String(select.value).trim();
    if (val === '') { rowMsg(row, 'Önce bir skor seçin.', 'danger'); return; }
    var payload = { criterionId: c.id };
    var stored;
    if (c.scoreType === 'boolean') {
      var bv = (val === 'true');
      payload.booleanValue = bv;
      stored = { criterionId: c.id, booleanValue: bv };
    } else {
      payload.numericScore = Number(val);
      stored = { criterionId: c.id, numericScore: Number(val) };
    }
    window.KPYApp.AssessmentsRepository.upsertScore(a.id, payload).then(function (res) {
      if (res && res.ok) {
        current.scores[c.id] = stored;
        rowMsg(row, 'Kaydedildi', 'status');
        updateDimensionProgress();
      } else {
        rowMsg(row, (res && res.error) || 'Kaydedilemedi.', 'danger');
      }
    }).catch(function () {
      rowMsg(row, 'Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function clearScore(a, c, select, row) {
    window.KPYApp.AssessmentsRepository.deleteScore(a.id, c.id).then(function (res) {
      if (res && res.ok) {
        delete current.scores[c.id];
        select.value = '';
        rowMsg(row, 'Temizlendi', 'status');
        updateDimensionProgress();
      } else {
        rowMsg(row, (res && res.error) || 'Silinemedi.', 'danger');
      }
    }).catch(function () {
      rowMsg(row, 'Sunucuya ulaşılamadı.', 'danger');
    });
  }

  // ── 3. Özet (summary) ─────────────────────────────────────────────────────
  function buildSummarySection(a) {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'assessment-summary-card';
    var cardHeader = document.createElement('div');
    cardHeader.className = 'card-header';
    cardHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;';
    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Özet ve Olgunluk';
    cardHeader.appendChild(cardTitle);

    if (hasPermission('assessments.edit') && !a.isArchived) {
      var calcBtn = document.createElement('button');
      calcBtn.type = 'button';
      calcBtn.className = 'btn btn-primary btn-sm';
      calcBtn.id = 'btn-calculate-summary';
      calcBtn.textContent = 'Özeti Hesapla';
      calcBtn.addEventListener('click', function () {
        calcBtn.disabled = true;
        calcBtn.setAttribute('aria-busy', 'true');
        calcBtn.textContent = 'Hesaplanıyor…';
        function done() {
          calcBtn.disabled = false;
          calcBtn.setAttribute('aria-busy', 'false');
          calcBtn.textContent = 'Özeti Hesapla';
        }
        window.KPYApp.AssessmentsRepository.calculateSummary(a.id).then(function (res) {
          done();
          if (res && res.ok) {
            loadSummary(a);
          } else {
            renderSummaryMessage((res && res.error) || 'Hesaplama başarısız.', 'danger');
          }
        }).catch(function () {
          done();
          renderSummaryMessage('Sunucuya ulaşılamadı.', 'danger');
        });
      });
      cardHeader.appendChild(calcBtn);
    }

    card.appendChild(cardHeader);
    var body = document.createElement('div');
    body.className = 'card-body';
    body.id = 'assessment-summary-body';
    body.setAttribute('aria-busy', 'true');
    var loadingP = document.createElement('p');
    loadingP.textContent = 'Yükleniyor…';
    body.appendChild(loadingP);
    card.appendChild(body);
    return card;
  }

  function renderSummaryMessage(message, type) {
    var body = document.getElementById('assessment-summary-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    var el = document.createElement('div');
    el.className = 'alert alert-' + (type === 'danger' ? 'danger' : 'info');
    el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    el.textContent = message;
    body.appendChild(el);
  }

  function loadSummary(a) {
    window.KPYApp.AssessmentsRepository.getSummary(a.id).then(function (res) {
      if (res && (res.ok || res.success) && res.data) {
        renderSummary(res.data);
      } else {
        renderSummaryMessage((res && res.error) || 'Özet alınamadı.', 'danger');
      }
    }).catch(function () {
      renderSummaryMessage('Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function fmtScore(v) {
    if (v === null || v === undefined) return '—';
    // Demo/okunabilirlik: skoru en fazla 1 ondalık göster.
    return String(Math.round(Number(v) * 10) / 10);
  }

  function fmtRatio(v) {
    if (v === null || v === undefined) return '—';
    return '%' + Math.round(Number(v) * 100);
  }

  function renderSummary(data) {
    var body = document.getElementById('assessment-summary-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    var overall = data.overall || {};
    if (!data.calculated) {
      var empty = document.createElement('p');
      empty.id = 'assessment-summary-empty';
      empty.style.cssText = 'color:var(--gray-500);margin:0;';
      empty.textContent = 'Henüz özet hesaplanmadı. Skorları girdikten sonra “Özeti Hesapla” butonunu kullanın.';
      body.appendChild(empty);
      return;
    }

    // Hesaplandı ama hiç boyut skorlanmadıysa genel skor null olur.
    if (overall.overallScore === null || overall.overallScore === undefined) {
      var insufficient = document.createElement('div');
      insufficient.id = 'assessment-summary-insufficient';
      insufficient.className = 'alert alert-info';
      insufficient.setAttribute('role', 'status');
      insufficient.textContent = 'Hesaplanacak yeterli skor yok.';
      body.appendChild(insufficient);
    }

    var overallBox = document.createElement('div');
    overallBox.id = 'assessment-summary-overall';
    overallBox.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:16px;margin-bottom:16px;';

    var overallFields = [
      { label: 'Genel Skor', id: 'summary-overall-score', value: fmtScore(overall.overallScore) },
      { label: 'Olgunluk', id: 'summary-maturity', value: maturityLabel(overall.maturityLevel) },
      { label: 'Skorlanan Boyut', value: fmtScore(overall.scoredDimensionsCount) + ' / ' + fmtScore(overall.totalDimensionsCount) },
      { label: 'Tamamlanma', id: 'summary-completion', value: fmtRatio(overall.completionRatio) },
      { label: 'Hesaplanma', value: data.calculatedAt ? String(data.calculatedAt).slice(0, 10) : '—' },
    ];
    overallFields.forEach(function (f) {
      var item = document.createElement('div');
      var lbl = document.createElement('div');
      lbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      lbl.textContent = f.label;
      item.appendChild(lbl);
      var val = document.createElement('div');
      if (f.id) val.id = f.id;
      val.style.cssText = 'font-size:18px;color:var(--navy);font-weight:700;';
      val.textContent = f.value;
      item.appendChild(val);
      overallBox.appendChild(item);
    });
    body.appendChild(overallBox);

    var dims = data.dimensions || [];

    // Radar grafiği (gerçek tarayıcıda; boyut skorlarını görselleştirir).
    var radarEl = buildRadarChart(dims);
    if (radarEl) {
      var radarWrap = document.createElement('div');
      radarWrap.className = 'summary-radar';
      var radarCap = document.createElement('div');
      radarCap.className = 'summary-radar-cap';
      radarCap.textContent = 'Boyut Radar Haritası';
      radarWrap.appendChild(radarCap);
      radarWrap.appendChild(radarEl);
      body.appendChild(radarWrap);
    }

    if (dims.length) {
      var tableWrap = document.createElement('div');
      tableWrap.style.overflowX = 'auto';
      var table = document.createElement('table');
      table.className = 'data-table';
      table.id = 'assessment-summary-table';
      var thead = document.createElement('thead');
      var hrow = document.createElement('tr');
      ['Boyut', 'Ad', 'Skor', 'Kriter', 'Tamamlanma'].forEach(function (col) {
        var th = document.createElement('th');
        th.textContent = col;
        hrow.appendChild(th);
      });
      thead.appendChild(hrow);
      table.appendChild(thead);
      var tbody = document.createElement('tbody');
      dims.forEach(function (d) {
        var tr = document.createElement('tr');
        tr.setAttribute('data-dimension-id', String(d.dimensionId));
        var codeCell = document.createElement('td');
        codeCell.textContent = d.dimensionCode || '';
        tr.appendChild(codeCell);
        var nameCell = document.createElement('td');
        nameCell.textContent = d.dimensionName || '';
        tr.appendChild(nameCell);
        var scoreCell = document.createElement('td');
        scoreCell.textContent = fmtScore(d.dimensionScore);
        tr.appendChild(scoreCell);
        var critCell = document.createElement('td');
        critCell.textContent = fmtScore(d.scoredCriteriaCount) + ' / ' + fmtScore(d.totalCriteriaCount);
        tr.appendChild(critCell);
        var ratioCell = document.createElement('td');
        ratioCell.textContent = fmtRatio(d.completionRatio);
        tr.appendChild(ratioCell);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tableWrap.appendChild(table);
      body.appendChild(tableWrap);
    }
  }

  function buildBackButton() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline';
    btn.id = 'btn-back-assessments';
    btn.textContent = '← Değerlendirmeler';
    btn.addEventListener('click', function () {
      window.KPYApp.Router.navigate('assessments');
    });
    return btn;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentDetail = { render: render };
})();
