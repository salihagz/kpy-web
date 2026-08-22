(function () {
  'use strict';

  // ── AI Uzman Analizi bölümü (§9) ─────────────────────────────────────────────
  // Sayısal skorlar + açık uçlu yanıtlar + kıyaslama üzerinde çok-ajanlı YZ uzman analizi.
  // GÜVENLİK: AI/sunucu metni yalnız textContent/element.value ile işlenir; ham HTML atama /
  // bitişik-HTML ekleme / şablon-HTML YOK. Ham provider hata mesajı, API anahtarı veya prompt
  // arayüze GİRMEZ. Tek tıklama tek çağrı; unmount ve bayat-yanıt (stale) koruması vardır.

  var MOD = { active: null };

  var ANALYSIS_TYPES = [
    { value: 'quick_executive', label: 'Hızlı Yönetici Özeti' },
    { value: 'detailed_performance', label: 'Detaylı Performans' },
    { value: 'root_cause', label: 'Kök Neden' },
    { value: 'risk', label: 'Risk' },
    { value: 'improvement_roadmap', label: 'İyileştirme Yol Haritası' },
    { value: 'management_decision', label: 'Yönetim Kararı' },
  ];
  var AGENT_LABELS = {
    data_quality: 'Veri Kalitesi', performance: 'Performans Analizi', root_cause: 'Kök Neden',
    risk_priority: 'Risk ve Öncelik', improvement_roadmap: 'İyileştirme ve Yol Haritası', report_synthesis: 'Rapor Sentezi',
  };
  var STATUS_TR = { queued: 'Sırada', running: 'Çalışıyor', completed: 'Tamamlandı', failed: 'Başarısız' };
  var SEVERITY_TR = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
  var TIMEFRAME_TR = { immediate: 'Acil', short: 'Kısa vade', medium: 'Orta vade', long: 'Uzun vade' };
  var LOADING_TEXT = 'Claude kurumsal performans skorlarını, açık uçlu yanıtları ve karşılaştırma sonuçlarını analiz ediyor. Bu işlem birkaç dakika sürebilir.';

  var ERROR_MESSAGES = {
    EXPERT_ANALYSIS_INVALID_TYPE: 'Geçersiz analiz türü seçildi.',
    EXPERT_ANALYSIS_INSTRUCTION_TOO_LONG: 'Ek talimat çok uzun.',
    EXPERT_ANALYSIS_ASSESSMENT_ARCHIVED: 'Arşivlenmiş değerlendirme için analiz üretilemez.',
    EXPERT_ANALYSIS_ASSESSMENT_NOT_FOUND: 'Değerlendirme bulunamadı.',
    EXPERT_ANALYSIS_FORBIDDEN: 'Bu işlem için yetkiniz bulunmuyor.',
    EXPERT_ANALYSIS_GENERATION_FAILED: 'Uzman analizi üretilemedi; lütfen tekrar deneyin.',
    EXPERT_ANALYSIS_CONFIGURATION_REQUIRED: 'Uzman analizi sağlayıcısı yapılandırılmadı.',
    EXPERT_ANALYSIS_RUN_NOT_FOUND: 'Analiz bulunamadı.',
  };
  var DEFAULT_ERROR = 'Uzman analizi işlemi sırasında beklenmeyen bir sorun oluştu.';
  function friendly(res) { var c = res && res.code; return (c && ERROR_MESSAGES[c]) || DEFAULT_ERROR; }

  function repo() { return window.KPYApp.ExpertAnalysisRepository; }
  function hasPermission(p) { var perms = (window.KPYApp.State && window.KPYApp.State.get('permissions')) || []; return perms.indexOf(p) !== -1; }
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
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : (d === undefined ? '—' : d); }

  function mount(container, assessment) {
    if (!container || !assessment) return { destroy: function () {} };
    var inst = { active: true, assessmentId: assessment.id, assessment: assessment, root: container, runs: [], selectedRunId: null, busy: false, actionToken: 0 };
    MOD.active = inst;
    buildSkeleton(inst);
    loadHistory(inst);
    return { destroy: function () { inst.active = false; if (MOD.active === inst) MOD.active = null; } };
  }

  function canRun(inst) { return hasPermission('assessments.edit') && !inst.assessment.isArchived; }

  function buildSkeleton(inst) {
    clearNode(inst.root);
    var card = el('section', { id: 'expert-section', className: 'card' });
    card.style.marginTop = '20px';
    var header = el('div', { className: 'card-header' });
    header.appendChild(el('h2', { id: 'expert-heading', css: 'font-size:18px;margin:0;', text: 'AI Uzman Analizi' }));
    header.appendChild(el('p', { id: 'expert-subtitle', css: 'margin:6px 0 0;font-size:13px;color:var(--gray-500);', text: 'Sayısal skorları, açık uçlu yanıtları ve önceki dönem karşılaştırmasını birlikte değerlendiren çok-ajanlı uzman analizi.' }));
    card.appendChild(header);

    var body = el('div', { className: 'card-body', id: 'expert-body' });
    var err = el('div', { id: 'expert-error' }); err.setAttribute('role', 'alert'); err.style.display = 'none';
    body.appendChild(err);

    if (canRun(inst)) body.appendChild(buildControls(inst));

    var status = el('div', { id: 'expert-status', css: 'margin-top:8px;font-size:13px;color:var(--gray-600);' }); status.setAttribute('aria-live', 'polite');
    body.appendChild(status);
    body.appendChild(el('div', { id: 'expert-steps', css: 'margin-top:10px;' }));
    body.appendChild(el('div', { id: 'expert-result', css: 'margin-top:14px;' }));

    var histWrap = el('div', { id: 'expert-history-wrap', css: 'margin-top:18px;' });
    histWrap.appendChild(el('h3', { css: 'font-size:15px;margin:0 0 8px;', text: 'Geçmiş Analizler' }));
    histWrap.appendChild(el('div', { id: 'expert-history' }));
    body.appendChild(histWrap);

    card.appendChild(body);
    inst.root.appendChild(card);
  }

  function buildControls(inst) {
    var wrap = el('div', { id: 'expert-controls', css: 'display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:8px;' });

    var typeField = el('div', { css: 'display:flex;flex-direction:column;gap:4px;' });
    var typeLabel = el('label', { text: 'Analiz Türü', css: 'font-size:13px;color:var(--gray-600);' });
    typeLabel.setAttribute('for', 'expert-analysis-type');
    var sel = el('select', { id: 'expert-analysis-type' });
    ANALYSIS_TYPES.forEach(function (t) { var o = el('option', { text: t.label }); o.value = t.value; sel.appendChild(o); });
    typeField.appendChild(typeLabel); typeField.appendChild(sel);

    var instrField = el('div', { css: 'display:flex;flex-direction:column;gap:4px;flex:1;min-width:220px;' });
    var instrLabel = el('label', { text: 'Ek Talimat (opsiyonel)', css: 'font-size:13px;color:var(--gray-600);' });
    instrLabel.setAttribute('for', 'expert-instruction');
    var ta = el('textarea', { id: 'expert-instruction', attrs: { maxlength: '2000', rows: '2', placeholder: 'Örn. riskleri önceliklendir.' } });
    instrField.appendChild(instrLabel); instrField.appendChild(ta);

    var providerNote = el('div', { id: 'expert-provider-note', css: 'font-size:12px;color:var(--gray-500);', text: 'Sağlayıcı: ' + providerLabel() });

    var btn = el('button', { id: 'expert-run-btn', className: 'btn btn-primary', text: 'Uzman Analizini Başlat' });
    btn.setAttribute('type', 'button');
    btn.addEventListener('click', function () { runAnalysis(inst); });

    wrap.appendChild(typeField); wrap.appendChild(instrField);
    var right = el('div', { css: 'display:flex;flex-direction:column;gap:6px;' });
    right.appendChild(providerNote); right.appendChild(btn);
    wrap.appendChild(right);
    return wrap;
  }

  function providerLabel() {
    // API anahtarı frontend'e verilmez; yalnız sunucunun yapılandırdığı görünen ad.
    var cfg = (window.KPYApp.State && window.KPYApp.State.get('aiProvider')) || 'mock';
    return cfg === 'anthropic' ? 'Claude' : 'Demo Motoru';
  }

  function setStatus(inst, msg) { var n = byId('expert-status'); if (n) n.textContent = msg || ''; }
  function showError(inst, msg) { var n = byId('expert-error'); if (!n) return; if (msg) { n.textContent = msg; n.style.display = ''; } else { n.textContent = ''; n.style.display = 'none'; } }

  function runAnalysis(inst) {
    if (!isLive(inst) || inst.busy || !canRun(inst)) return;
    var sel = byId('expert-analysis-type'); var ta = byId('expert-instruction');
    var analysisType = sel ? sel.value : 'quick_executive';
    var instruction = ta ? ta.value : '';
    inst.busy = true;
    var token = ++inst.actionToken;
    var btn = byId('expert-run-btn'); if (btn) btn.disabled = true;
    showError(inst, null);
    setStatus(inst, LOADING_TEXT);
    renderSteps(inst, null); // placeholder queued steps
    repo().create(inst.assessmentId, analysisType, instruction).then(function (res) {
      if (!isLive(inst) || token !== inst.actionToken) return;
      inst.busy = false; if (btn) btn.disabled = false;
      if (!res || !res.ok) { setStatus(inst, ''); showError(inst, friendly(res)); return; }
      setStatus(inst, 'Analiz tamamlandı.');
      inst.selectedRunId = res.run.id;
      renderRun(inst, res.run);
      loadHistory(inst);
    }).catch(function () {
      if (!isLive(inst) || token !== inst.actionToken) return;
      inst.busy = false; if (btn) btn.disabled = false;
      setStatus(inst, ''); showError(inst, DEFAULT_ERROR);
    });
  }

  function loadHistory(inst) {
    repo().list(inst.assessmentId).then(function (res) {
      if (!isLive(inst)) return;
      if (!res || !res.ok) { return; }
      inst.runs = res.items || [];
      renderHistory(inst);
    }).catch(function () {});
  }

  function renderHistory(inst) {
    var host = byId('expert-history'); if (!host) return; clearNode(host);
    if (inst.runs.length === 0) { host.appendChild(el('p', { css: 'font-size:13px;color:var(--gray-500);', text: 'Henüz analiz yok.' })); return; }
    var list = el('ul', { css: 'list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px;' });
    inst.runs.forEach(function (r) {
      var li = el('li', { id: 'expert-history-item-' + r.id, css: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px;' });
      var label = typeLabel(r.analysisType) + ' · ' + (STATUS_TR[r.status] || r.status) + ' · ' + fmt(r.createdAt);
      var open = el('button', { className: 'btn btn-link', text: label, attrs: { type: 'button' } });
      if (r.id === inst.selectedRunId) open.setAttribute('aria-current', 'true');
      open.addEventListener('click', function () { selectRun(inst, r.id); });
      li.appendChild(open);
      list.appendChild(li);
    });
    host.appendChild(list);
  }

  function typeLabel(v) { for (var i = 0; i < ANALYSIS_TYPES.length; i++) if (ANALYSIS_TYPES[i].value === v) return ANALYSIS_TYPES[i].label; return v; }
  function fmt(iso) { return iso ? String(iso).slice(0, 16).replace('T', ' ') : '—'; }

  function selectRun(inst, runId) {
    var token = ++inst.actionToken;
    inst.selectedRunId = runId;
    setStatus(inst, 'Analiz yükleniyor…');
    repo().get(inst.assessmentId, runId).then(function (res) {
      if (!isLive(inst) || token !== inst.actionToken) return;
      if (!res || !res.ok) { setStatus(inst, ''); showError(inst, friendly(res)); return; }
      setStatus(inst, '');
      renderRun(inst, res.run);
      renderHistory(inst);
    }).catch(function () { if (isLive(inst) && token === inst.actionToken) { setStatus(inst, ''); showError(inst, DEFAULT_ERROR); } });
  }

  function renderSteps(inst, run) {
    var host = byId('expert-steps'); if (!host) return; clearNode(host);
    var steps = (run && run.steps) || [
      { agentCode: 'data_quality', status: 'running' }, { agentCode: 'performance', status: 'queued' },
      { agentCode: 'root_cause', status: 'queued' }, { agentCode: 'risk_priority', status: 'queued' },
      { agentCode: 'improvement_roadmap', status: 'queued' }, { agentCode: 'report_synthesis', status: 'queued' },
    ];
    var ul = el('ul', { css: 'list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:8px;' });
    steps.forEach(function (s) {
      var li = el('li', { css: 'font-size:12px;padding:4px 8px;border:1px solid var(--gray-200);border-radius:6px;', text: (AGENT_LABELS[s.agentCode] || s.agentCode) + ': ' + (STATUS_TR[s.status] || s.status) });
      ul.appendChild(li);
    });
    host.appendChild(ul);
  }

  function renderRun(inst, run) {
    renderSteps(inst, run);
    var host = byId('expert-result'); if (!host) return; clearNode(host);
    if (!run || run.status !== 'completed' || !run.output) {
      host.appendChild(el('p', { css: 'font-size:13px;color:var(--gray-500);', text: run && run.status === 'failed' ? 'Analiz başarısız oldu.' : 'Analiz sonucu yok.' }));
      return;
    }
    var o = run.output;
    var wrap = el('div', { id: 'expert-output', css: 'display:flex;flex-direction:column;gap:14px;' });

    // Yönetici özeti + skorlar
    wrap.appendChild(section('Yönetici Özeti', textBlock(o.executiveSummary)));
    var oa = o.overallAssessment || {};
    var scoreLine = 'Genel Skor: ' + num(oa.scoreOutOf100) + '/100 (' + num(oa.scoreOutOf5) + '/5) · Olgunluk: ' + (oa.maturityLevel || '—') + ' · Güven: ' + (oa.confidenceLevel || '—');
    wrap.appendChild(section('Genel Değerlendirme', el('p', { id: 'expert-score-line', css: 'font-size:14px;margin:0;', text: scoreLine })));

    wrap.appendChild(section('Öne Çıkan Bulgular', bulletList(o.keyFindings)));
    wrap.appendChild(section('Güçlü Alanlar', detailList(o.strengths)));
    wrap.appendChild(section('Gelişim Alanları', detailList(o.developmentAreas)));
    if ((o.contradictions || []).length) wrap.appendChild(section('Sayısal ve Nitel Çelişkiler', detailList(o.contradictions, 'expert-contradictions')));
    wrap.appendChild(section('Kök Nedenler', detailList(o.rootCauses)));
    wrap.appendChild(section('Riskler', riskList(o.risks)));
    wrap.appendChild(section('Hızlı Kazanımlar', detailList(o.quickWins)));
    wrap.appendChild(section('Öncelikli Aksiyonlar', actionList(o.priorityActions)));
    wrap.appendChild(section('Yol Haritası', roadmapBlock(o.roadmap)));
    wrap.appendChild(section('KPI Önerileri', kpiList(o.recommendedKpis)));
    wrap.appendChild(section('Yönetim Soruları', bulletList(o.questionsForManagement)));
    wrap.appendChild(section('Veri Kalitesi Uyarıları', warningList(o.dataQualityWarnings)));
    wrap.appendChild(section('Sınırlılıklar', bulletList(o.limitations)));
    wrap.appendChild(el('p', { css: 'font-size:12px;color:var(--gray-500);font-style:italic;margin:0;', text: o.disclaimer || '' }));

    // Aksiyonlar: yeniden çalıştır + rapor oluştur
    if (canRun(inst)) {
      var actions = el('div', { id: 'expert-run-actions', css: 'display:flex;gap:10px;margin-top:6px;' });
      var rerun = el('button', { id: 'expert-rerun-btn', className: 'btn btn-secondary', text: 'Yeniden Çalıştır', attrs: { type: 'button' } });
      rerun.addEventListener('click', function () { runAnalysis(inst); });
      var mkReport = el('button', { id: 'expert-create-report-btn', className: 'btn btn-primary', text: 'Bu Analizden Rapor Oluştur', attrs: { type: 'button' } });
      mkReport.addEventListener('click', function () { createReport(inst, run.id); });
      actions.appendChild(rerun); actions.appendChild(mkReport);
      wrap.appendChild(actions);
    }
    host.appendChild(wrap);
  }

  function createReport(inst, runId) {
    if (!isLive(inst) || inst.busy) return;
    inst.busy = true; var token = ++inst.actionToken;
    var btn = byId('expert-create-report-btn'); if (btn) btn.disabled = true;
    setStatus(inst, 'Rapor oluşturuluyor…'); showError(inst, null);
    repo().createReport(inst.assessmentId, runId).then(function (res) {
      if (!isLive(inst) || token !== inst.actionToken) return;
      inst.busy = false; if (btn) btn.disabled = false;
      if (!res || !res.ok) { setStatus(inst, ''); showError(inst, friendly(res)); return; }
      setStatus(inst, 'Rapor oluşturuldu (taslak, uzman onayı bekliyor).');
    }).catch(function () { if (isLive(inst) && token === inst.actionToken) { inst.busy = false; if (btn) btn.disabled = false; setStatus(inst, ''); showError(inst, DEFAULT_ERROR); } });
  }

  // ── küçük render yardımcıları (hepsi textContent) ─────────────────────────────
  function section(title, contentNode) {
    var s = el('div', { className: 'expert-block' });
    s.appendChild(el('h3', { css: 'font-size:15px;margin:0 0 6px;', text: title }));
    if (contentNode) s.appendChild(contentNode);
    return s;
  }
  function textBlock(t) { return el('p', { css: 'font-size:14px;margin:0;white-space:pre-wrap;', text: t || '—' }); }
  function bulletList(items) {
    var ul = el('ul', { css: 'margin:0;padding-left:18px;font-size:13px;' });
    (items || []).forEach(function (t) { ul.appendChild(el('li', { text: typeof t === 'string' ? t : (t && t.text) || '' })); });
    if (!(items || []).length) ul.appendChild(el('li', { text: '—' }));
    return ul;
  }
  function detailList(items, id) {
    var ul = el('ul', { id: id, css: 'margin:0;padding-left:18px;font-size:13px;display:flex;flex-direction:column;gap:4px;' });
    (items || []).forEach(function (it) {
      var li = el('li');
      li.appendChild(el('strong', { text: (it.title || '') + (it.dimensionCode ? ' [' + it.dimensionCode + ']' : '') }));
      if (it.detail) li.appendChild(el('div', { css: 'color:var(--gray-600);', text: it.detail }));
      ul.appendChild(li);
    });
    if (!(items || []).length) ul.appendChild(el('li', { text: '—' }));
    return ul;
  }
  function riskList(items) {
    var ul = el('ul', { css: 'margin:0;padding-left:18px;font-size:13px;' });
    (items || []).forEach(function (r) { ul.appendChild(el('li', { text: (r.title || '') + ' — ' + (SEVERITY_TR[r.severity] || r.severity) + (r.detail ? ': ' + r.detail : '') })); });
    if (!(items || []).length) ul.appendChild(el('li', { text: '—' }));
    return ul;
  }
  function actionList(items) {
    var ol = el('ol', { css: 'margin:0;padding-left:18px;font-size:13px;display:flex;flex-direction:column;gap:4px;' });
    (items || []).forEach(function (a) {
      var li = el('li');
      li.appendChild(el('strong', { text: a.title || '' }));
      var meta = [];
      if (a.responsibleRole) meta.push('Sorumlu: ' + a.responsibleRole);
      if (a.timeframe) meta.push(TIMEFRAME_TR[a.timeframe] || a.timeframe);
      if (a.kpi) meta.push('KPI: ' + a.kpi);
      if (a.expectedBenefit) meta.push('Fayda: ' + a.expectedBenefit);
      if (meta.length) li.appendChild(el('div', { css: 'color:var(--gray-600);', text: meta.join(' · ') }));
      ol.appendChild(li);
    });
    if (!(items || []).length) ol.appendChild(el('li', { text: '—' }));
    return ol;
  }
  function roadmapBlock(rm) {
    rm = rm || {};
    var wrap = el('div', { css: 'font-size:13px;display:flex;flex-direction:column;gap:6px;' });
    [['thirtyDays', '30 Gün'], ['ninetyDays', '90 Gün'], ['sixMonths', '6 Ay'], ['twelveMonths', '12 Ay']].forEach(function (p) {
      var d = el('div');
      d.appendChild(el('strong', { text: p[1] + ': ' }));
      var items = rm[p[0]] || [];
      d.appendChild(el('span', { text: items.length ? items.map(function (i) { return i.action; }).join('; ') : '—' }));
      wrap.appendChild(d);
    });
    return wrap;
  }
  function kpiList(items) {
    var ul = el('ul', { css: 'margin:0;padding-left:18px;font-size:13px;' });
    (items || []).forEach(function (k) { ul.appendChild(el('li', { text: (k.name || '') + (k.target ? ' → ' + k.target : '') })); });
    if (!(items || []).length) ul.appendChild(el('li', { text: '—' }));
    return ul;
  }
  function warningList(items) {
    var ul = el('ul', { css: 'margin:0;padding-left:18px;font-size:13px;color:var(--warning-700,#92400e);' });
    (items || []).forEach(function (w) { ul.appendChild(el('li', { text: (w.code || '') + ': ' + (w.message || '') })); });
    if (!(items || []).length) ul.appendChild(el('li', { text: '—' }));
    return ul;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentExpertAnalysis = { mount: mount };
})();
