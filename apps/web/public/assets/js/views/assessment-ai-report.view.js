(function () {
  'use strict';

  // ── AI Destekli Kurumsal Performans Raporu bölümü (WEB-10C1) ─────────────────
  // Assessment detay ekranına gömülen, salt görüntüleme + oluşturma + versiyon
  // geçmişi arayüzü. Düzenleme/onay (edit/approve) WEB-10C2'de eklenecek.
  //
  // GÜVENLİK: Tüm AI çıktısı GÜVENİLMEYEN metin kabul edilir; DOM'a YALNIZ textContent
  // ile eklenir. Ham HTML enjeksiyonu (iç-HTML atama, bitişik-HTML ekleme, HTML şablon
  // dizgisi, markdown çevirici) YAPILMAZ; alt ağaç temizliği firstChild/removeChild ile yapılır.
  // Sağlayıcıya ait gizli bilgi (anahtar/model/prompt/snapshot) frontend'e girmez.

  var STATUS_LABELS = {
    draft: 'Taslak',
    generating: 'Oluşturuluyor',
    review: 'Uzman İncelemesi Bekliyor',
    approved: 'Onaylandı',
    failed: 'Oluşturma Başarısız',
    superseded: 'Eski Sürüm',
  };
  var STATUS_BADGE = {
    draft: 'badge-gray',
    generating: 'badge-yellow',
    review: 'badge-warning',
    approved: 'badge-green',
    failed: 'badge-red',
    superseded: 'badge-gray',
  };
  var CONFIDENCE_LABELS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
  var CONFIDENCE_BADGE = { low: 'badge-red', medium: 'badge-yellow', high: 'badge-green' };
  var PROVIDER_LABELS = { anthropic: 'Claude', mock: 'Demo Motoru' };
  var SEVERITY_LABELS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
  var SEVERITY_BADGE = { low: 'badge-gray', medium: 'badge-yellow', high: 'badge-red' };
  var TIMEFRAME_LABELS = { short: 'Kısa Vadeli', medium: 'Orta Vadeli' };

  // Backend domain kodları → kullanıcı dostu, GÜVENLİ Türkçe mesajlar.
  // Ham sağlayıcı mesajı / SQL / stack / request id ASLA gösterilmez.
  var ERROR_MESSAGES = {
    ASSESSMENT_SCORES_REQUIRED: 'AI raporu oluşturmak için en az bir kriter puanı gereklidir.',
    ASSESSMENT_SUMMARY_REQUIRED: 'AI raporu oluşturmadan önce değerlendirme özeti hesaplanmalıdır.',
    AI_REPORT_ASSESSMENT_ARCHIVED: 'Arşivlenmiş değerlendirme için yeni rapor oluşturulamaz.',
    AI_PROVIDER_CONFIGURATION_REQUIRED: 'Claude bağlantısı henüz yapılandırılmamış.',
    AI_PROVIDER_AUTHENTICATION_FAILED: 'Claude bağlantısı doğrulanamadı. Sistem yöneticisiyle iletişime geçin.',
    AI_PROVIDER_RATE_LIMITED: 'Claude hizmeti şu anda yoğun. Daha sonra tekrar deneyin.',
    AI_PROVIDER_TIMEOUT: 'Claude yanıtı zaman aşımına uğradı.',
    AI_PROVIDER_RESPONSE_TRUNCATED: 'Claude raporu tamamlayamadı. Yeni bir sürüm oluşturmayı deneyin.',
    AI_PROVIDER_RESPONSE_INVALID: 'Claude geçerli rapor biçimi döndürmedi.',
    AI_REPORT_GENERATION_FAILED: 'AI raporu oluşturulamadı.',
    FORBIDDEN: 'Bu işlem için yetkiniz bulunmuyor.',
    // Düzenleme/onay (WEB-10C2) hata kodları.
    AI_REPORT_ALREADY_APPROVED: 'Bu rapor daha önce onaylanmış.',
    AI_REPORT_APPROVAL_NOT_ALLOWED: 'Bu rapor mevcut durumunda onaylanamaz.',
    AI_REPORT_EDIT_NOT_ALLOWED: 'Bu rapor mevcut durumunda düzenlenemez.',
    AI_REPORT_OUTPUT_INVALID: 'Rapor içeriği geçerli yapıya uymuyor.',
    AI_REPORT_OUTPUT_LIMIT_EXCEEDED: 'Rapor içeriğindeki alanlardan biri izin verilen uzunluğu aşıyor.',
    AI_REPORT_OUTPUT_SECURITY_VIOLATION: 'Rapor içeriğinde güvenli olmayan bir metin bulundu.',
    AI_REPORT_OUTPUT_GROUNDING_MISMATCH: 'Düzenlenen rapordaki skor veya boyut bilgileri değerlendirme verileriyle uyuşmuyor.',
    AI_REPORT_NOT_FOUND: 'Rapor bulunamadı veya artık erişilemiyor.',
    AI_REPORT_VERSION_CONFLICT: 'Raporun durumu başka bir işlem nedeniyle değişmiş olabilir. Sayfayı yenileyin.',
  };
  var DEFAULT_ERROR = 'AI raporu yüklenirken beklenmeyen bir sorun oluştu.';
  var NOT_FOUND_CODE = 'AI_REPORT_NOT_FOUND';

  // Düzenlenebilir çıktı şeması sürümü ve alan uzunluk limitleri (backend constants ile uyumlu).
  var SCHEMA_VERSION = '1.0';
  var OUTPUT_LIMITS = {
    executiveSummary: 2000,
    comparisonCommentary: 1500,
    title: 200,
    evidence: 800,
    rationale: 1000,
    roadmapAction: 500,
  };
  var RISK_SEVERITIES = ['low', 'medium', 'high'];
  var ACTION_TIMEFRAMES = ['short', 'medium'];

  function deepClone(obj) {
    try { return JSON.parse(JSON.stringify(obj)); } catch (_e) { return null; }
  }
  function asArray(v) { return Array.isArray(v) ? v : []; }
  function asStr(v) { return v === null || v === undefined ? '' : String(v); }
  function byId(id) { return document.getElementById(id); }

  function friendlyError(res) {
    var code = res && typeof res.code === 'string' ? res.code : null;
    if (code && Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code)) return ERROR_MESSAGES[code];
    return DEFAULT_ERROR;
  }

  // ── Yardımcılar ──────────────────────────────────────────────────────────────
  function repo() { return window.KPYApp.AiReportRepository; }

  function hasPermission(perm) {
    var perms = (window.KPYApp.State && window.KPYApp.State.get('permissions')) || [];
    return perms.indexOf(perm) !== -1;
  }

  // Alt ağacı ham-HTML atamadan, düğüm düğüm temizler (güvenli).
  function clearNode(n) {
    if (!n) return;
    while (n.firstChild) { n.removeChild(n.firstChild); }
  }

  function el(tag, opts) {
    var node = document.createElement(tag);
    opts = opts || {};
    if (opts.id) node.id = opts.id;
    if (opts.className) node.className = opts.className;
    if (opts.text !== undefined && opts.text !== null) node.textContent = String(opts.text);
    if (opts.css) node.style.cssText = opts.css;
    if (opts.attrs) {
      Object.keys(opts.attrs).forEach(function (k) { node.setAttribute(k, opts.attrs[k]); });
    }
    return node;
  }

  function fmtScore(v) {
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return String(Math.round(n * 10) / 10);
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    return String(iso).slice(0, 10);
  }

  function badge(text, cls) {
    return el('span', { className: 'badge ' + (cls || 'badge-gray'), text: text });
  }

  // Etiketli bilgi kutusu (küçük başlık + değer).
  function metaItem(label, value, valueId) {
    var wrap = el('div');
    wrap.appendChild(el('div', {
      css: 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;',
      text: label,
    }));
    var val = el('div', { css: 'font-size:14px;color:var(--gray-800);font-weight:500;' });
    if (valueId) val.id = valueId;
    // DOM düğümü (ör. badge) ise ekle; aksi halde metin olarak yaz.
    if (value && typeof value === 'object' && typeof value.appendChild === 'function') {
      val.appendChild(value);
    } else {
      val.textContent = (value === null || value === undefined || value === '') ? '—' : String(value);
    }
    wrap.appendChild(val);
    return wrap;
  }

  // ── Modül düzeyi aktif örnek (unmount / yeniden mount yarışını yönetir) ──────
  var MOD = { active: null };

  function isLive(inst) { return inst && inst.active && inst === MOD.active; }

  // ── mount ────────────────────────────────────────────────────────────────────
  function mount(container, assessment) {
    if (!container || !assessment) return { destroy: function () {} };

    var inst = {
      active: true,
      assessmentId: assessment.id,
      assessment: assessment,
      reports: [],
      selectedReport: null,
      latestReportId: null,
      viewingOld: false,
      loadingList: false,
      loadingDetail: false,
      generating: false,
      detailToken: 0,
      // WEB-10C2 düzenleme/onay durumu.
      editing: false,
      editDraft: null,
      dirty: false,
      saving: false,
      showingOriginal: false,
      approveConfirmOpen: false,
      approving: false,
      successMessage: null,
      actionToken: 0,
      root: container,
    };
    MOD.active = inst;

    buildSkeleton(inst);
    loadReports(inst);

    return {
      destroy: function () { inst.active = false; if (MOD.active === inst) MOD.active = null; },
    };
  }

  // ── İskelet ─────────────────────────────────────────────────────────────────
  function buildSkeleton(inst) {
    clearNode(inst.root);

    var card = el('section', { id: 'ai-report-section', className: 'card' });
    card.style.marginTop = '20px';

    var header = el('div', { className: 'card-header' });
    var h2 = el('h2', { id: 'ai-report-heading', text: 'AI Destekli Kurumsal Performans Raporu' });
    // Başarılı üretim sonrası odak buraya taşınabilsin.
    h2.setAttribute('tabindex', '-1');
    h2.style.cssText = 'font-size:18px;margin:0;';
    header.appendChild(h2);
    var sub = el('p', {
      id: 'ai-report-subtitle',
      css: 'margin:6px 0 0;font-size:13px;color:var(--gray-500);',
      text: 'Değerlendirme skorları ve mevcut kıyaslama verileri kullanılarak Claude tarafından oluşturulan, uzman incelemesine açık karar destek raporu. Rapor karar desteği amacı taşır ve yetkili uzman incelemesi gerektirir; nihai karar verici değildir.',
    });
    header.appendChild(sub);
    card.appendChild(header);

    var body = el('div', { className: 'card-body' });

    // Üst hata alanı (role=alert).
    var errSlot = el('div', { id: 'ai-report-error' });
    errSlot.setAttribute('role', 'alert');
    errSlot.style.display = 'none';
    body.appendChild(errSlot);

    // Oluşturma alanı (buton + onay + durum).
    body.appendChild(el('div', { id: 'ai-report-generate-area', css: 'margin-bottom:16px;' }));

    // Responsive yerleşim: geniş ekranda içerik solda, geçmiş sağda; dar ekranda
    // flex-wrap ile tek sütun (yatay taşma olmaz).
    var layout = el('div', {
      id: 'ai-report-layout',
      className: 'ai-report-layout',
      css: 'display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start;',
    });

    var mainCol = el('div', {
      className: 'ai-report-main',
      css: 'flex:1 1 320px;min-width:0;',
    });
    mainCol.appendChild(el('div', { id: 'ai-report-status-card' }));
    mainCol.appendChild(el('div', { id: 'ai-report-content' }));
    layout.appendChild(mainCol);

    var histCol = el('aside', {
      className: 'ai-report-history-panel',
      css: 'flex:1 1 240px;min-width:0;',
    });
    histCol.appendChild(el('h3', { css: 'font-size:14px;margin:0 0 10px;color:var(--navy);', text: 'Rapor Geçmişi' }));
    var listLoading = el('div', { id: 'ai-report-list-loading', css: 'font-size:13px;color:var(--gray-500);', text: 'Yükleniyor…' });
    listLoading.setAttribute('aria-live', 'polite');
    histCol.appendChild(listLoading);
    histCol.appendChild(el('div', { id: 'ai-report-history' }));
    layout.appendChild(histCol);

    body.appendChild(layout);
    card.appendChild(body);
    inst.root.appendChild(card);

    renderGenerateArea(inst);
  }

  function canGenerate(inst) {
    return hasPermission('assessments.edit') && !inst.assessment.isArchived;
  }

  // ── Oluşturma alanı ───────────────────────────────────────────────────────────
  function renderGenerateArea(inst) {
    var area = document.getElementById('ai-report-generate-area');
    if (!area) return;
    clearNode(area);

    // Viewer / arşivli: buton yok (asıl savunma backend 403). Düzenleme sırasında da gizlenir
    // ki eş zamanlı yeni üretim düzenlemeyi ezmesin.
    if (!canGenerate(inst) || inst.editing) return;

    var btn = el('button', {
      id: 'ai-report-generate-btn',
      className: 'btn btn-primary',
      text: inst.reports.length ? 'Yeni Rapor Sürümü Oluştur' : 'Claude ile AI Raporu Oluştur',
    });
    btn.type = 'button';
    if (inst.generating) {
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
    }
    btn.addEventListener('click', function () { showGenerateConfirm(inst); });
    area.appendChild(btn);

    area.appendChild(el('div', { id: 'ai-report-confirm' }));

    var status = el('div', { id: 'ai-report-generate-status', css: 'margin-top:8px;font-size:13px;color:var(--gray-600);' });
    status.setAttribute('aria-live', 'polite');
    area.appendChild(status);

    if (inst.generating) {
      status.textContent = 'Claude değerlendirme verilerini analiz ediyor. Bu işlem birkaç dakika sürebilir.';
    }
  }

  function showGenerateConfirm(inst) {
    if (inst.generating) return;
    var slot = document.getElementById('ai-report-confirm');
    if (!slot) return;
    clearNode(slot);

    var box = el('div', { className: 'alert alert-info', css: 'margin-top:10px;' });
    box.setAttribute('role', 'status');
    box.appendChild(el('p', { css: 'margin:0 0 8px;', text: 'Mevcut değerlendirme skorları kullanılarak yeni bir AI raporu oluşturulacaktır. Devam edilsin mi?' }));

    var actions = el('div', { css: 'display:flex;gap:8px;' });
    var yes = el('button', { id: 'ai-report-confirm-yes', className: 'btn btn-primary btn-sm', text: 'Evet, Oluştur' });
    yes.type = 'button';
    yes.addEventListener('click', function () { clearNode(slot); runGenerate(inst); });
    actions.appendChild(yes);

    var no = el('button', { id: 'ai-report-confirm-no', className: 'btn btn-outline btn-sm', text: 'İptal' });
    no.type = 'button';
    no.addEventListener('click', function () { clearNode(slot); });
    actions.appendChild(no);

    box.appendChild(actions);
    slot.appendChild(box);
  }

  function runGenerate(inst) {
    if (inst.generating) return; // Çift gönderim koruması.
    inst.generating = true;
    clearTopError();
    renderGenerateArea(inst); // butonu disabled + "oluşturuluyor…" mesajı

    repo().generate(inst.assessmentId).then(function (res) {
      if (!isLive(inst)) return;
      inst.generating = false;
      if (res && res.ok && res.report) {
        // Yeni sürüm seçili gelir; liste yeniden yüklenir.
        inst.selectedReport = res.report;
        inst.latestReportId = res.report.id;
        inst.viewingOld = false;
        resetEditState(inst);
        renderStatusCard(inst);
        renderReportContent(inst);
        reloadListKeepSelection(inst);
        renderGenerateArea(inst);
        var status = document.getElementById('ai-report-generate-status');
        if (status) status.textContent = 'Yeni AI rapor sürümü oluşturuldu.';
        var heading = document.getElementById('ai-report-heading');
        if (heading && heading.focus) heading.focus();
      } else {
        renderGenerateArea(inst);
        showTopError(friendlyError(res));
      }
    }).catch(function () {
      if (!isLive(inst)) return;
      inst.generating = false;
      renderGenerateArea(inst);
      showTopError(DEFAULT_ERROR);
    });
  }

  // ── Üst hata ─────────────────────────────────────────────────────────────────
  function showTopError(message) {
    var slot = document.getElementById('ai-report-error');
    if (!slot) return;
    clearNode(slot);
    slot.className = 'alert alert-danger';
    slot.style.display = '';
    slot.appendChild(el('span', { text: message }));
  }
  function clearTopError() {
    var slot = document.getElementById('ai-report-error');
    if (!slot) return;
    clearNode(slot);
    slot.className = '';
    slot.style.display = 'none';
  }

  // ── Liste / versiyon geçmişi ─────────────────────────────────────────────────
  function loadReports(inst) {
    inst.loadingList = true;
    var loading = document.getElementById('ai-report-list-loading');
    if (loading) loading.style.display = '';

    repo().list(inst.assessmentId, { limit: 50, offset: 0 }).then(function (res) {
      if (!isLive(inst)) return;
      inst.loadingList = false;
      if (loading) loading.style.display = 'none';

      if (!res || !res.ok) {
        showTopError(friendlyError(res));
        renderRetry(inst);
        return;
      }
      inst.reports = Array.isArray(res.items) ? res.items : [];
      renderHistory(inst);
      renderGenerateArea(inst);

      if (inst.reports.length === 0) {
        inst.selectedReport = null;
        inst.latestReportId = null;
        renderEmptyState(inst);
        return;
      }
      inst.latestReportId = inst.reports[0].id;
      loadLatest(inst);
    }).catch(function () {
      if (!isLive(inst)) return;
      inst.loadingList = false;
      if (loading) loading.style.display = 'none';
      showTopError(DEFAULT_ERROR);
      renderRetry(inst);
    });
  }

  // Üretim sonrası: geçmişi yeniden yükle ama seçili raporu koru.
  function reloadListKeepSelection(inst) {
    repo().list(inst.assessmentId, { limit: 50, offset: 0 }).then(function (res) {
      if (!isLive(inst)) return;
      if (res && res.ok && Array.isArray(res.items)) {
        inst.reports = res.items;
        inst.latestReportId = res.items.length ? res.items[0].id : inst.latestReportId;
        renderHistory(inst);
      }
    }).catch(function () { /* sessiz: seçili rapor korunur */ });
  }

  function renderHistory(inst) {
    var list = document.getElementById('ai-report-history');
    if (!list) return;
    clearNode(list);

    if (!inst.reports.length) {
      list.appendChild(el('p', { css: 'font-size:13px;color:var(--gray-400);margin:0;', text: 'Kayıt yok.' }));
      return;
    }

    var ul = el('ul', { css: 'list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;' });
    // Backend zaten version DESC döndürür (en yeni üstte); yine de garanti altına al.
    var items = inst.reports.slice().sort(function (a, b) { return (b.version || 0) - (a.version || 0); });
    items.forEach(function (r) {
      var li = el('li');
      var btn = el('button', { id: 'ai-report-version-' + r.id, className: 'btn btn-outline btn-sm ai-report-version-item' });
      btn.type = 'button';
      btn.style.cssText = 'width:100%;text-align:left;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;';
      btn.setAttribute('data-report-id', String(r.id));

      var left = el('span', { css: 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;' });
      left.appendChild(el('strong', { text: 'v' + r.version }));
      left.appendChild(badge(STATUS_LABELS[r.status] || r.status || '—', STATUS_BADGE[r.status] || 'badge-gray'));
      if (r.confidenceLevel) {
        left.appendChild(badge(CONFIDENCE_LABELS[r.confidenceLevel] || r.confidenceLevel, CONFIDENCE_BADGE[r.confidenceLevel] || 'badge-gray'));
      }
      if (r.hasEditedOutput) {
        left.appendChild(badge('Düzenlendi', 'badge-teal'));
      }
      btn.appendChild(left);

      var meta = el('span', { css: 'font-size:11px;color:var(--gray-500);' });
      meta.textContent = fmtDate(r.generatedAt) + (r.approvedAt ? ' · Onay ' + fmtDate(r.approvedAt) : '');
      btn.appendChild(meta);

      if (inst.selectedReport && inst.selectedReport.id === r.id) {
        btn.setAttribute('aria-current', 'true');
        btn.className = 'btn btn-primary btn-sm ai-report-version-item is-selected';
      }
      btn.addEventListener('click', function () { onSelectVersion(inst, r.id); });
      li.appendChild(btn);
      ul.appendChild(li);
    });
    list.appendChild(ul);
  }

  function markSelectedVersion(inst) {
    if (!inst.reports.length) return;
    renderHistory(inst); // seçili işaretini yeniden hesaplar
  }

  function onSelectVersion(inst, reportId) {
    // Kaydedilmemiş düzenleme varsa (kaydetme/onay sürmüyorsa) onay iste. Kaydetme/onay
    // sürerken sürüm değişimine izin verilir; bekleyen yanıt actionToken ile yok sayılır.
    if (inst.editing && inst.dirty && !inst.saving) {
      var trigger = byId('ai-report-version-' + reportId);
      openConfirmModal(inst, {
        idPrefix: 'ai-report-unsaved',
        title: 'Kaydedilmemiş Değişiklikler',
        message: 'Kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?',
        confirmLabel: 'Evet, Vazgeç',
        cancelLabel: 'Düzenlemeye Dön',
        trigger: trigger,
        onConfirm: function () { resetEditState(inst); doSelectVersion(inst, reportId); },
      });
      return;
    }
    resetEditState(inst);
    doSelectVersion(inst, reportId);
  }

  function doSelectVersion(inst, reportId) {
    if (reportId === inst.latestReportId) {
      loadLatest(inst);
    } else {
      loadVersion(inst, reportId);
    }
  }

  function resetEditState(inst) {
    inst.editing = false;
    inst.dirty = false;
    inst.editDraft = null;
    inst.showingOriginal = false;
  }

  // ── Detay yükleme ────────────────────────────────────────────────────────────
  function beginDetailLoad(inst) {
    inst.loadingDetail = true;
    inst.detailToken += 1;
    inst.actionToken += 1; // bekleyen kaydet/onay yanıtlarını geçersiz kıl
    // Yeni sürüm yüklenirken devredeki kaydet/onay UI durumu bırakılır (yanıtı yok sayılacak).
    inst.saving = false;
    inst.approving = false;
    var token = inst.detailToken;
    var content = document.getElementById('ai-report-content');
    if (content) {
      clearNode(content);
      var loading = el('div', { id: 'ai-report-detail-loading', css: 'font-size:13px;color:var(--gray-500);', text: 'Rapor içeriği yükleniyor…' });
      loading.setAttribute('aria-live', 'polite');
      content.appendChild(loading);
    }
    return token;
  }

  function loadLatest(inst) {
    var token = beginDetailLoad(inst);
    repo().getLatest(inst.assessmentId).then(function (res) {
      if (!isLive(inst) || token !== inst.detailToken) return; // eski/yarış yanıtı yok say
      inst.loadingDetail = false;
      if (res && res.ok && res.report) {
        inst.selectedReport = res.report;
        inst.latestReportId = res.report.id;
        inst.viewingOld = false;
        resetEditState(inst);
        renderStatusCard(inst);
        renderReportContent(inst);
        markSelectedVersion(inst);
      } else if (res && res.code === NOT_FOUND_CODE) {
        // Latest 404 → boş durum (teknik hata olarak gösterme).
        inst.selectedReport = null;
        renderEmptyState(inst);
      } else {
        renderDetailError(inst);
      }
    }).catch(function () {
      if (!isLive(inst) || token !== inst.detailToken) return;
      inst.loadingDetail = false;
      renderDetailError(inst);
    });
  }

  function loadVersion(inst, reportId) {
    var token = beginDetailLoad(inst);
    repo().getById(inst.assessmentId, reportId).then(function (res) {
      if (!isLive(inst) || token !== inst.detailToken) return; // geç gelen yanıt yanlış raporu ezmez
      inst.loadingDetail = false;
      if (res && res.ok && res.report) {
        inst.selectedReport = res.report;
        inst.viewingOld = reportId !== inst.latestReportId;
        resetEditState(inst);
        renderStatusCard(inst);
        renderReportContent(inst);
        markSelectedVersion(inst);
      } else {
        renderDetailError(inst); // mevcut seçili rapor korunur (selectedReport değişmedi)
      }
    }).catch(function () {
      if (!isLive(inst) || token !== inst.detailToken) return;
      inst.loadingDetail = false;
      renderDetailError(inst);
    });
  }

  function renderDetailError(inst) {
    var content = document.getElementById('ai-report-content');
    if (!content) return;
    clearNode(content);
    var err = el('div', { className: 'alert alert-danger', text: 'Rapor içeriği yüklenemedi.' });
    err.setAttribute('role', 'alert');
    content.appendChild(err);
    var retry = el('button', { className: 'btn btn-outline btn-sm', id: 'ai-report-detail-retry', text: 'Tekrar Dene', css: 'margin-top:8px;' });
    retry.type = 'button';
    retry.addEventListener('click', function () {
      if (inst.selectedReport) { onSelectVersion(inst, inst.selectedReport.id); }
      else { loadReports(inst); }
    });
    content.appendChild(retry);
  }

  function renderRetry(inst) {
    var content = document.getElementById('ai-report-content');
    if (!content) return;
    clearNode(content);
    var retry = el('button', { className: 'btn btn-outline btn-sm', id: 'ai-report-list-retry', text: 'Tekrar Dene' });
    retry.type = 'button';
    retry.addEventListener('click', function () { clearTopError(); loadReports(inst); });
    content.appendChild(retry);
  }

  // ── Boş durum ────────────────────────────────────────────────────────────────
  function renderEmptyState(inst) {
    var status = document.getElementById('ai-report-status-card');
    if (status) clearNode(status);
    var content = document.getElementById('ai-report-content');
    if (!content) return;
    clearNode(content);

    var box = el('div', { id: 'ai-report-empty', css: 'padding:8px 0;' });
    box.appendChild(el('h3', { id: 'ai-report-empty-title', css: 'font-size:16px;color:var(--gray-700);margin:0 0 6px;', text: 'Henüz AI raporu oluşturulmamış' }));
    box.appendChild(el('p', {
      css: 'font-size:13px;color:var(--gray-500);margin:0;',
      text: 'Değerlendirme skorlarını ve karşılaştırma verilerini kullanarak ilk kurumsal performans raporunu oluşturabilirsiniz.',
    }));
    if (!canGenerate(inst)) {
      box.appendChild(el('p', {
        css: 'font-size:13px;color:var(--gray-500);margin:8px 0 0;',
        text: 'Rapor oluşturma yetkiniz bulunmuyor. Oluşturulmuş raporları burada görüntüleyebilirsiniz.',
      }));
    }
    content.appendChild(box);
  }

  // ── Durum kartı ──────────────────────────────────────────────────────────────
  function renderStatusCard(inst) {
    var host = document.getElementById('ai-report-status-card');
    if (!host) return;
    clearNode(host);
    var r = inst.selectedReport;
    if (!r) return;

    var card = el('div', { className: 'card', css: 'margin-bottom:16px;background:var(--gray-50,#f8fafc);' });
    var body = el('div', { className: 'card-body' });

    var grid = el('div', { css: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;' });

    grid.appendChild(metaItem('Sürüm', 'v' + r.version));

    var statusBadge = badge(STATUS_LABELS[r.status] || r.status || '—', STATUS_BADGE[r.status] || 'badge-gray');
    statusBadge.id = 'ai-report-status-badge';
    grid.appendChild(metaItem('Durum', statusBadge));

    var confVal;
    if (r.confidenceLevel) {
      confVal = badge(CONFIDENCE_LABELS[r.confidenceLevel] || r.confidenceLevel, CONFIDENCE_BADGE[r.confidenceLevel] || 'badge-gray');
      confVal.id = 'ai-report-confidence-badge';
    } else {
      confVal = '—';
    }
    grid.appendChild(metaItem('Güven Seviyesi', confVal));

    grid.appendChild(metaItem('Sağlayıcı', PROVIDER_LABELS[r.provider] || r.provider || '—'));
    grid.appendChild(metaItem('Oluşturulma', fmtDate(r.generatedAt)));
    grid.appendChild(metaItem('Onay Tarihi', fmtDate(r.approvedAt)));

    var editedVal;
    if (r.hasEditedOutput) {
      editedVal = badge('Var', 'badge-teal');
      editedVal.id = 'ai-report-edited-badge';
    } else {
      editedVal = 'Yok';
    }
    grid.appendChild(metaItem('Düzenlenmiş İçerik', editedVal));

    body.appendChild(grid);

    // Model adı: teknik kod; küçük ikincil bilgi olarak.
    if (r.modelName) {
      body.appendChild(el('p', {
        id: 'ai-report-model-name',
        css: 'margin:12px 0 0;font-size:11px;color:var(--gray-400);',
        text: 'Model: ' + r.modelName,
      }));
    }
    card.appendChild(body);
    host.appendChild(card);
  }

  // ── Rapor içeriği ────────────────────────────────────────────────────────────
  function renderReportContent(inst) {
    var content = document.getElementById('ai-report-content');
    if (!content) return;
    clearNode(content);
    var r = inst.selectedReport;
    if (!r) { renderEmptyState(inst); return; }

    // Eski sürüm bilgi notu / güncele dön.
    if (inst.viewingOld) {
      var note = el('div', { id: 'ai-report-old-version-note', className: 'alert alert-info', css: 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;' });
      note.setAttribute('role', 'status');
      note.appendChild(el('span', { text: 'Geçmiş bir rapor sürümünü görüntülüyorsunuz.' }));
      var backBtn = el('button', { id: 'ai-report-back-to-latest', className: 'btn btn-outline btn-sm', text: 'En Güncel Sürüme Dön' });
      backBtn.type = 'button';
      backBtn.addEventListener('click', function () { onSelectVersion(inst, inst.latestReportId); });
      note.appendChild(backBtn);
      content.appendChild(note);
    }

    // failed / generating durumları: tam içerik beklenmez.
    if (r.status === 'failed') {
      content.appendChild(renderFailedBox(inst));
      return;
    }
    if (r.status === 'generating') {
      content.appendChild(renderGeneratingBox(inst));
      return;
    }

    // ── Düzenleme modu ────────────────────────────────────────────────────────
    if (inst.editing) {
      content.appendChild(renderEditForm(inst));
      return;
    }

    // ── Orijinal Claude çıktısı (salt görüntüleme) ────────────────────────────
    if (inst.showingOriginal) {
      renderOriginalView(inst, content);
      return;
    }

    // ── Normal (effective) görünüm ────────────────────────────────────────────
    // Onay/eski-sürüm bilgi kutuları.
    if (r.status === 'approved') content.appendChild(approvedInfoBox(r));
    if (r.status === 'superseded') content.appendChild(supersededInfoBox(r));

    // İşlem durum/başarı mesajı (aria-live).
    var statusText = inst.approving ? 'Rapor onaylanıyor…' : (inst.successMessage || '');
    if (statusText) {
      var st = el('div', { id: 'ai-report-action-status', className: inst.approving ? 'alert alert-info' : 'alert alert-success', css: 'margin:0 0 12px;', text: statusText });
      st.setAttribute('role', 'status');
      st.setAttribute('aria-live', 'polite');
      content.appendChild(st);
    }

    // Aksiyon çubuğu (düzenle / onayla / orijinali gör).
    content.appendChild(renderActionsBar(inst));

    var output = r.output && typeof r.output === 'object' ? r.output : null;
    if (!output) {
      content.appendChild(el('div', { className: 'alert alert-info', text: 'Bu sürüm için görüntülenecek rapor içeriği bulunamadı.' }));
      return;
    }
    appendViewSections(content, output);
  }

  // Effective/original ortak salt-görüntüleme bölümleri.
  function appendViewSections(content, output) {
    content.appendChild(sectionExecSummary(output));
    content.appendChild(sectionStrengths(output));
    content.appendChild(sectionDevelopments(output));
    content.appendChild(sectionRisks(output));
    content.appendChild(sectionActions(output));
    content.appendChild(sectionComparison(output));
    var secSector = sectionSector(output);
    if (secSector) content.appendChild(secSector);
    content.appendChild(sectionRoadmap('ai-report-short-roadmap', 'Kısa Vadeli Yol Haritası', output.shortTermRoadmap));
    content.appendChild(sectionRoadmap('ai-report-medium-roadmap', 'Orta Vadeli Yol Haritası', output.mediumTermRoadmap));
    content.appendChild(sectionWarnings(output));
    content.appendChild(sectionDisclaimer(output));
  }

  // ── İzin / aksiyon çubuğu ─────────────────────────────────────────────────────
  function canEdit(inst) {
    var r = inst.selectedReport;
    return !!r && r.status === 'review' && !inst.viewingOld && !inst.showingOriginal &&
      hasPermission('assessments.edit') && !inst.assessment.isArchived;
  }
  function canApprove(inst) {
    var r = inst.selectedReport;
    return !!r && r.status === 'review' && !inst.viewingOld && !inst.showingOriginal && !inst.editing &&
      hasPermission('assessments.manage') && !inst.assessment.isArchived;
  }

  function approvedInfoBox(r) {
    var box = el('div', { id: 'ai-report-approved-info', className: 'alert alert-success', css: 'margin:0 0 12px;' });
    box.setAttribute('role', 'status');
    var msg = 'Yetkili uzman onayı tamamlandı.';
    if (r.approvedAt) msg += ' Onay tarihi: ' + fmtDate(r.approvedAt) + '.';
    box.appendChild(el('span', { text: msg }));
    return box;
  }

  function supersededInfoBox(r) {
    var box = el('div', { id: 'ai-report-superseded-info', className: 'alert alert-info', css: 'margin:0 0 12px;' });
    box.setAttribute('role', 'status');
    var msg = 'Bu raporun yerine daha yeni ve onaylanmış bir sürüm bulunmaktadır.';
    if (r.approvedAt) msg += ' Bu sürümün onay tarihi: ' + fmtDate(r.approvedAt) + '.';
    box.appendChild(el('span', { text: msg }));
    return box;
  }

  function renderActionsBar(inst) {
    var bar = el('div', { id: 'ai-report-actions-bar', className: 'ai-report-actions', css: 'margin:0 0 4px;' });
    var r = inst.selectedReport;

    if (canEdit(inst)) {
      var editBtn = el('button', { id: 'ai-report-edit-btn', className: 'btn btn-teal btn-sm', text: 'Raporu Düzenle' });
      editBtn.type = 'button';
      editBtn.addEventListener('click', function () { startEdit(inst); });
      bar.appendChild(editBtn);
    }

    if (canApprove(inst)) {
      var approveBtn = el('button', { id: 'ai-report-approve-btn', className: 'btn btn-primary btn-sm', text: 'Raporu Onayla' });
      approveBtn.type = 'button';
      if (inst.approving) { approveBtn.disabled = true; approveBtn.setAttribute('aria-busy', 'true'); }
      approveBtn.addEventListener('click', function () { openApproveDialog(inst, approveBtn); });
      bar.appendChild(approveBtn);
    }

    if (r && r.hasEditedOutput) {
      var toggleBtn = el('button', { id: 'ai-report-toggle-original-btn', className: 'btn btn-outline btn-sm', text: 'Orijinal Claude Çıktısını Gör' });
      toggleBtn.type = 'button';
      toggleBtn.setAttribute('aria-pressed', 'false');
      toggleBtn.addEventListener('click', function () { toggleOriginal(inst, true); });
      bar.appendChild(toggleBtn);
    }

    // Yazdır / PDF — seçili sürümü (effective) yazdırır; failed/generating hariç.
    if (r && (r.status === 'review' || r.status === 'approved' || r.status === 'superseded') && hasPermission('assessments.view')) {
      var printBtn = el('button', { id: 'ai-report-print-btn', className: 'btn btn-outline btn-sm', text: 'Raporu Yazdır / PDF' });
      printBtn.type = 'button';
      printBtn.addEventListener('click', function () {
        window.KPYApp.Router.navigate('assessments/' + inst.assessmentId + '/ai-reports/' + r.id + '/print');
      });
      bar.appendChild(printBtn);
    }
    return bar;
  }

  function renderFailedBox(inst) {
    var box = el('div', { id: 'ai-report-failed' });
    var alert = el('div', { className: 'alert alert-danger', text: 'Bu rapor sürümü oluşturulamadı. Lütfen yeni bir sürüm oluşturmayı deneyin.' });
    alert.setAttribute('role', 'alert');
    box.appendChild(alert);
    // Ham errorMessage (teknik) GÖSTERİLMEZ; yalnız güvenli genel mesaj.
    return box;
  }

  function renderGeneratingBox(inst) {
    var box = el('div', { id: 'ai-report-generating' });
    var info = el('div', { className: 'alert alert-info', text: 'Rapor oluşturma işlemi devam ediyor. Tamamlandığında yenileyebilirsiniz.' });
    info.setAttribute('role', 'status');
    box.appendChild(info);
    var refresh = el('button', { id: 'ai-report-refresh', className: 'btn btn-outline btn-sm', text: 'Yenile', css: 'margin-top:8px;' });
    refresh.type = 'button';
    refresh.addEventListener('click', function () { loadReports(inst); });
    box.appendChild(refresh);
    return box;
  }

  // ── İçerik bölümleri (tümü textContent) ──────────────────────────────────────
  function sectionShell(id, title) {
    var sec = el('div', { id: id, css: 'margin-top:18px;' });
    sec.appendChild(el('h3', { css: 'font-size:15px;color:var(--navy);margin:0 0 8px;', text: title }));
    return sec;
  }

  function sectionExecSummary(o) {
    var sec = sectionShell('ai-report-exec-summary', 'Yönetici Özeti');
    sec.appendChild(el('p', { className: 'ai-report-longtext', css: 'font-size:14px;color:var(--gray-700);margin:0;', text: o.executiveSummary || '—' }));
    return sec;
  }

  function scoredItemCard(item, accentCss) {
    var card = el('div', { css: 'border:1px solid var(--gray-100,#eef2f7);border-left:3px solid ' + accentCss + ';border-radius:6px;padding:10px 12px;margin-bottom:8px;' });
    var head = el('div', { css: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;' });
    head.appendChild(el('strong', { className: 'ai-report-longtext', css: 'font-size:14px;color:var(--gray-800);', text: item.title || '—' }));
    var meta = el('span', { className: 'ai-report-code', css: 'font-size:12px;color:var(--gray-500);' });
    var dim = item.dimensionCode ? String(item.dimensionCode) : '';
    meta.textContent = (dim ? dim + ' · ' : '') + 'Skor ' + fmtScore(item.score);
    head.appendChild(meta);
    card.appendChild(head);
    if (item.evidence) {
      card.appendChild(el('p', { className: 'ai-report-longtext', css: 'font-size:13px;color:var(--gray-600);margin:6px 0 0;', text: item.evidence }));
    }
    return card;
  }

  function sectionStrengths(o) {
    var sec = sectionShell('ai-report-strengths', 'Güçlü Alanlar');
    var arr = Array.isArray(o.strengths) ? o.strengths : [];
    if (!arr.length) { sec.appendChild(emptyLine('Belirtilmiş güçlü alan yok.')); return sec; }
    arr.forEach(function (s) { sec.appendChild(scoredItemCard(s, 'var(--green-500,#16a34a)')); });
    return sec;
  }

  function sectionDevelopments(o) {
    var sec = sectionShell('ai-report-developments', 'Gelişim Alanları');
    var arr = Array.isArray(o.developmentAreas) ? o.developmentAreas : [];
    if (!arr.length) { sec.appendChild(emptyLine('Belirtilmiş gelişim alanı yok.')); return sec; }
    // Güçlü alanlardan görsel olarak ayrışsın (farklı accent + arka plan).
    arr.forEach(function (d) {
      var card = scoredItemCard(d, 'var(--yellow-500,#d97706)');
      card.style.cssText += 'background:var(--yellow-50,#fffbeb);';
      sec.appendChild(card);
    });
    return sec;
  }

  function sectionRisks(o) {
    var sec = sectionShell('ai-report-risks', 'Riskler');
    var arr = Array.isArray(o.risks) ? o.risks : [];
    if (!arr.length) { sec.appendChild(emptyLine('Belirtilmiş risk yok.')); return sec; }
    arr.forEach(function (rk) {
      var card = el('div', { css: 'border:1px solid var(--gray-100,#eef2f7);border-radius:6px;padding:10px 12px;margin-bottom:8px;' });
      var head = el('div', { css: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;' });
      head.appendChild(el('strong', { className: 'ai-report-longtext', css: 'font-size:14px;color:var(--gray-800);', text: rk.title || '—' }));
      head.appendChild(badge(SEVERITY_LABELS[rk.severity] || rk.severity || '—', SEVERITY_BADGE[rk.severity] || 'badge-gray'));
      card.appendChild(head);
      if (rk.evidence) card.appendChild(el('p', { className: 'ai-report-longtext', css: 'font-size:13px;color:var(--gray-600);margin:6px 0 0;', text: rk.evidence }));
      sec.appendChild(card);
    });
    return sec;
  }

  function sectionActions(o) {
    var sec = sectionShell('ai-report-actions', 'Öncelikli Aksiyonlar');
    var arr = Array.isArray(o.priorityActions) ? o.priorityActions.slice() : [];
    if (!arr.length) { sec.appendChild(emptyLine('Belirtilmiş aksiyon yok.')); return sec; }
    arr.sort(function (a, b) { return (a.priority || 0) - (b.priority || 0); });
    arr.forEach(function (ac) {
      var card = el('div', { css: 'border:1px solid var(--gray-100,#eef2f7);border-radius:6px;padding:10px 12px;margin-bottom:8px;' });
      var head = el('div', { css: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;' });
      var titleWrap = el('span', { css: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;' });
      titleWrap.appendChild(badge('#' + (ac.priority !== undefined && ac.priority !== null ? ac.priority : '—'), 'badge-navy'));
      titleWrap.appendChild(el('strong', { css: 'font-size:14px;color:var(--gray-800);', text: ac.title || '—' }));
      head.appendChild(titleWrap);
      head.appendChild(badge(TIMEFRAME_LABELS[ac.timeframe] || ac.timeframe || '—', 'badge-gray'));
      card.appendChild(head);
      if (ac.rationale) card.appendChild(el('p', { className: 'ai-report-longtext', css: 'font-size:13px;color:var(--gray-600);margin:6px 0 0;', text: ac.rationale }));
      var rel = Array.isArray(ac.relatedDimensionCodes) ? ac.relatedDimensionCodes : [];
      if (rel.length) {
        var relWrap = el('div', { css: 'margin-top:6px;display:flex;gap:4px;flex-wrap:wrap;' });
        rel.forEach(function (code) { relWrap.appendChild(badge(String(code), 'badge-gray')); });
        card.appendChild(relWrap);
      }
      sec.appendChild(card);
    });
    return sec;
  }

  function sectionComparison(o) {
    var sec = sectionShell('ai-report-comparison', 'Kıyaslama Yorumu');
    sec.appendChild(el('p', { className: 'ai-report-longtext', css: 'font-size:14px;color:var(--gray-700);margin:0;', text: o.comparisonCommentary || '—' }));
    return sec;
  }

  // Sektör Araştırması (grounded web kaynağı) — yalnız varsa; sade callout + tıklanabilir kaynaklar.
  function sectionSector(o) {
    var sr = o && o.sectorResearch;
    if (!sr || sr.grounded !== true) return null;
    var F = window.KPYApp.SectorFormat;
    var lines = F ? F.summaryLines(sr.summary) : [];
    var sources = (Array.isArray(sr.sources) ? sr.sources : []).filter(function (s) { return s && s.url; });
    if (!lines.length && !sources.length) return null;

    var sec = sectionShell('ai-report-sector', 'Sektör Araştırması' + (sr.sector ? ' — ' + sr.sector : ''));
    sec.appendChild(el('p', { css: 'font-size:12px;color:var(--muted);margin:0 0 12px;', text: 'Web kaynaklarından derlenen güncel sektör bağlamı. Firma skorlarıyla doğrudan kıyaslanmaz; genel değerlendirme içindir.' }));
    if (lines.length) {
      var box = el('div', { className: 'sector-callout' });
      lines.forEach(function (ln) {
        box.appendChild(el(ln.heading ? 'div' : 'p', { className: ln.heading ? 'sector-callout-h' : 'sector-callout-p', text: ln.text }));
      });
      sec.appendChild(box);
    }
    if (sources.length) {
      sec.appendChild(el('div', { className: 'sector-sources-h', text: 'Kaynaklar (' + sources.length + ')' }));
      var ul = el('ul', { className: 'sector-sources' });
      sources.forEach(function (s) {
        var li = el('li');
        var a = el('a', { text: s.title || (F ? F.domain(s.url) : s.url) });
        a.setAttribute('href', s.url);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        li.appendChild(a);
        if (F && F.domain(s.url)) li.appendChild(el('span', { className: 'sector-source-domain', text: ' · ' + F.domain(s.url) }));
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }
    return sec;
  }

  function sectionRoadmap(id, title, arr) {
    var sec = sectionShell(id, title);
    var items = Array.isArray(arr) ? arr.slice() : [];
    if (!items.length) { sec.appendChild(emptyLine('Bu vade için madde yok.')); return sec; }
    items.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var ol = el('ol', { css: 'margin:0;padding-left:20px;color:var(--gray-700);font-size:14px;' });
    items.forEach(function (it) {
      ol.appendChild(el('li', { className: 'ai-report-longtext', css: 'margin-bottom:4px;', text: it.action || '—' }));
    });
    sec.appendChild(ol);
    return sec;
  }

  function sectionWarnings(o) {
    var sec = sectionShell('ai-report-warnings', 'Veri Kalitesi Uyarıları');
    var arr = Array.isArray(o.dataQualityWarnings) ? o.dataQualityWarnings : [];
    if (!arr.length) { sec.appendChild(emptyLine('Veri kalitesi uyarısı yok.')); return sec; }
    arr.forEach(function (w) {
      var row = el('div', { className: 'alert alert-warning', css: 'display:flex;gap:8px;align-items:flex-start;margin-bottom:6px;' });
      if (w.code) row.appendChild(badge(String(w.code), 'badge-yellow'));
      row.appendChild(el('span', { className: 'ai-report-longtext', css: 'font-size:13px;', text: w.message || '' }));
      sec.appendChild(row);
    });
    return sec;
  }

  function sectionDisclaimer(o) {
    var sec = sectionShell('ai-report-disclaimer', 'AI ve İnsan Onayı Açıklaması');
    var box = el('div', { className: 'alert alert-info', css: 'margin:0;' });
    box.appendChild(el('span', { className: 'ai-report-longtext', text: o.disclaimer || 'Bu rapor karar desteği amacı taşır ve yetkili uzman incelemesi gerektirir.' }));
    sec.appendChild(box);
    return sec;
  }

  function emptyLine(text) {
    return el('p', { css: 'font-size:13px;color:var(--gray-400);margin:0;', text: text });
  }

  // ── Orijinal Claude çıktısı görünümü ─────────────────────────────────────────
  function toggleOriginal(inst, show) {
    if (inst.editing) return;
    inst.showingOriginal = !!show;
    renderReportContent(inst);
  }

  function renderOriginalView(inst, content) {
    var r = inst.selectedReport;
    var info = el('div', { id: 'ai-report-original-info', className: 'alert alert-info', css: 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin:0 0 12px;' });
    info.setAttribute('role', 'status');
    info.appendChild(el('span', { text: 'Claude tarafından ilk oluşturulan, düzenlenmemiş raporu görüntülüyorsunuz.' }));
    var backBtn = el('button', { id: 'ai-report-back-to-edited', className: 'btn btn-outline btn-sm', text: 'Düzenlenmiş Rapora Dön' });
    backBtn.type = 'button';
    backBtn.setAttribute('aria-pressed', 'true');
    backBtn.addEventListener('click', function () { toggleOriginal(inst, false); });
    info.appendChild(backBtn);
    content.appendChild(info);

    var original = r && r.originalOutput && typeof r.originalOutput === 'object' ? r.originalOutput : (r ? r.output : null);
    var wrap = el('div', { id: 'ai-report-original' });
    if (!original) {
      wrap.appendChild(el('div', { className: 'alert alert-info', text: 'Orijinal çıktı bulunamadı.' }));
    } else {
      appendViewSections(wrap, original);
    }
    content.appendChild(wrap);
  }

  // ── Düzenleme formu ──────────────────────────────────────────────────────────
  function startEdit(inst) {
    if (!canEdit(inst)) return;
    inst.editDraft = deepClone(inst.selectedReport.output) || {};
    inst.editing = true;
    inst.dirty = false;
    inst.showingOriginal = false;
    inst.successMessage = null;
    clearTopError();
    renderGenerateArea(inst); // üretim butonunu gizle
    renderReportContent(inst);
    var f = byId('ai-report-edit-exec-summary');
    if (f && f.focus) f.focus();
  }

  function markDirty(inst) { inst.dirty = true; }

  // Etiketli textarea (düz metin).
  function editTextarea(inst, id, labelText, value, maxLen, onInput) {
    var group = el('div', { css: 'margin-bottom:14px;' });
    var lbl = el('label', { css: 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;', text: labelText });
    lbl.htmlFor = id; lbl.setAttribute('for', id);
    group.appendChild(lbl);
    var ta = el('textarea', { id: id, className: 'form-input ai-report-field' });
    ta.value = asStr(value);
    ta.style.cssText = 'width:100%;min-height:70px;box-sizing:border-box;';
    if (maxLen) ta.setAttribute('maxlength', String(maxLen));
    ta.addEventListener('input', function () { onInput(ta.value); markDirty(inst); });
    ta.addEventListener('change', function () { onInput(ta.value); });
    group.appendChild(ta);
    return group;
  }

  function editInput(inst, id, labelText, value, maxLen, onInput) {
    var group = el('div', { css: 'margin-bottom:10px;' });
    var lbl = el('label', { css: 'display:block;font-size:12px;font-weight:600;color:var(--gray-600);margin-bottom:4px;', text: labelText });
    lbl.htmlFor = id; lbl.setAttribute('for', id);
    group.appendChild(lbl);
    var inp = el('input', { id: id, className: 'form-input ai-report-field' });
    inp.type = 'text';
    inp.value = asStr(value);
    inp.style.cssText = 'width:100%;box-sizing:border-box;';
    if (maxLen) inp.setAttribute('maxlength', String(maxLen));
    inp.addEventListener('input', function () { onInput(inp.value); markDirty(inst); });
    inp.addEventListener('change', function () { onInput(inp.value); });
    group.appendChild(inp);
    return group;
  }

  function editSelect(inst, id, labelText, value, options, labels, onInput) {
    var group = el('div', { css: 'margin-bottom:10px;' });
    var lbl = el('label', { css: 'display:block;font-size:12px;font-weight:600;color:var(--gray-600);margin-bottom:4px;', text: labelText });
    lbl.htmlFor = id; lbl.setAttribute('for', id);
    group.appendChild(lbl);
    var sel = el('select', { id: id, className: 'form-select' });
    sel.style.cssText = 'width:auto;min-width:140px;';
    options.forEach(function (opt) {
      var o = el('option', { text: labels[opt] || opt });
      o.value = opt;
      if (opt === value) o.selected = true;
      sel.appendChild(o);
    });
    sel.value = asStr(value);
    sel.addEventListener('change', function () { onInput(sel.value); markDirty(inst); });
    group.appendChild(sel);
    return group;
  }

  // Salt-okunur alan (dimensionCode/score/priority/order/relatedDimensionCodes vb.).
  function readonlyField(id, labelText, value) {
    var group = el('div', { css: 'margin-bottom:10px;' });
    var lbl = el('label', { css: 'display:block;font-size:12px;font-weight:600;color:var(--gray-500);margin-bottom:4px;', text: labelText + ' (salt okunur)' });
    lbl.htmlFor = id; lbl.setAttribute('for', id);
    group.appendChild(lbl);
    var inp = el('input', { id: id, className: 'form-input ai-report-field ai-report-code' });
    inp.type = 'text';
    inp.value = asStr(value);
    inp.readOnly = true;
    inp.disabled = true;
    inp.setAttribute('readonly', 'readonly');
    inp.setAttribute('aria-readonly', 'true');
    inp.style.cssText = 'width:100%;box-sizing:border-box;background:var(--gray-50,#f8fafc);color:var(--gray-500);';
    group.appendChild(inp);
    return group;
  }

  function editSubCard(title) {
    var card = el('div', { css: 'border:1px solid var(--gray-100,#eef2f7);border-radius:6px;padding:10px 12px;margin-bottom:10px;' });
    if (title) card.appendChild(el('div', { css: 'font-size:12px;font-weight:700;color:var(--navy);margin-bottom:8px;', text: title }));
    return card;
  }

  function renderEditForm(inst) {
    var d = inst.editDraft || {};
    var form = el('div', { id: 'ai-report-edit-form' });

    // Doğrulama özeti (role=alert) + kaydetme durumu (aria-live).
    var valBox = el('div', { id: 'ai-report-edit-validation', css: 'display:none;margin-bottom:12px;' });
    valBox.setAttribute('role', 'alert');
    form.appendChild(valBox);
    var statusBox = el('div', { id: 'ai-report-edit-status', css: 'margin-bottom:12px;font-size:13px;color:var(--gray-600);' });
    statusBox.setAttribute('aria-live', 'polite');
    form.appendChild(statusBox);

    // Yönetici özeti.
    var s1 = sectionShell('ai-report-edit-section-summary', 'Yönetici Özeti');
    s1.appendChild(editTextarea(inst, 'ai-report-edit-exec-summary', 'Yönetici özeti', d.executiveSummary, OUTPUT_LIMITS.executiveSummary, function (v) { d.executiveSummary = v; }));
    form.appendChild(s1);

    // Güçlü alanlar.
    var s2 = sectionShell('ai-report-edit-section-strengths', 'Güçlü Alanlar');
    asArray(d.strengths).forEach(function (item, i) {
      var card = editSubCard('Güçlü Alan #' + (i + 1));
      card.appendChild(readonlyField('ai-report-edit-strength-' + i + '-dimension', 'Boyut Kodu', item.dimensionCode));
      card.appendChild(readonlyField('ai-report-edit-strength-' + i + '-score', 'Skor', fmtScore(item.score)));
      card.appendChild(editInput(inst, 'ai-report-edit-strength-' + i + '-title', 'Başlık', item.title, OUTPUT_LIMITS.title, function (v) { item.title = v; }));
      card.appendChild(editTextarea(inst, 'ai-report-edit-strength-' + i + '-evidence', 'Kanıt', item.evidence, OUTPUT_LIMITS.evidence, function (v) { item.evidence = v; }));
      s2.appendChild(card);
    });
    form.appendChild(s2);

    // Gelişim alanları.
    var s3 = sectionShell('ai-report-edit-section-developments', 'Gelişim Alanları');
    asArray(d.developmentAreas).forEach(function (item, i) {
      var card = editSubCard('Gelişim Alanı #' + (i + 1));
      card.appendChild(readonlyField('ai-report-edit-development-' + i + '-dimension', 'Boyut Kodu', item.dimensionCode));
      card.appendChild(readonlyField('ai-report-edit-development-' + i + '-score', 'Skor', fmtScore(item.score)));
      card.appendChild(editInput(inst, 'ai-report-edit-development-' + i + '-title', 'Başlık', item.title, OUTPUT_LIMITS.title, function (v) { item.title = v; }));
      card.appendChild(editTextarea(inst, 'ai-report-edit-development-' + i + '-evidence', 'Kanıt', item.evidence, OUTPUT_LIMITS.evidence, function (v) { item.evidence = v; }));
      s3.appendChild(card);
    });
    form.appendChild(s3);

    // Riskler.
    var s4 = sectionShell('ai-report-edit-section-risks', 'Riskler');
    asArray(d.risks).forEach(function (item, i) {
      var card = editSubCard('Risk #' + (i + 1));
      card.appendChild(editInput(inst, 'ai-report-edit-risk-' + i + '-title', 'Başlık', item.title, OUTPUT_LIMITS.title, function (v) { item.title = v; }));
      card.appendChild(editSelect(inst, 'ai-report-edit-risk-' + i + '-severity', 'Önem Düzeyi', item.severity, RISK_SEVERITIES, SEVERITY_LABELS, function (v) { item.severity = v; }));
      card.appendChild(editTextarea(inst, 'ai-report-edit-risk-' + i + '-evidence', 'Kanıt', item.evidence, OUTPUT_LIMITS.evidence, function (v) { item.evidence = v; }));
      s4.appendChild(card);
    });
    form.appendChild(s4);

    // Öncelikli aksiyonlar.
    var s5 = sectionShell('ai-report-edit-section-actions', 'Öncelikli Aksiyonlar');
    asArray(d.priorityActions).forEach(function (item, i) {
      var card = editSubCard('Aksiyon #' + (i + 1));
      card.appendChild(readonlyField('ai-report-edit-action-' + i + '-priority', 'Öncelik Sırası', item.priority));
      card.appendChild(editInput(inst, 'ai-report-edit-action-' + i + '-title', 'Başlık', item.title, OUTPUT_LIMITS.title, function (v) { item.title = v; }));
      card.appendChild(editSelect(inst, 'ai-report-edit-action-' + i + '-timeframe', 'Vade', item.timeframe, ACTION_TIMEFRAMES, TIMEFRAME_LABELS, function (v) { item.timeframe = v; }));
      card.appendChild(editTextarea(inst, 'ai-report-edit-action-' + i + '-rationale', 'Gerekçe', item.rationale, OUTPUT_LIMITS.rationale, function (v) { item.rationale = v; }));
      card.appendChild(readonlyField('ai-report-edit-action-' + i + '-related', 'İlgili Boyut Kodları', asArray(item.relatedDimensionCodes).join(', ')));
      s5.appendChild(card);
    });
    form.appendChild(s5);

    // Kıyaslama yorumu.
    var s6 = sectionShell('ai-report-edit-section-comparison', 'Kıyaslama Yorumu');
    s6.appendChild(editTextarea(inst, 'ai-report-edit-comparison', 'Kıyaslama yorumu', d.comparisonCommentary, OUTPUT_LIMITS.comparisonCommentary, function (v) { d.comparisonCommentary = v; }));
    form.appendChild(s6);

    // Kısa vadeli yol haritası.
    var s7 = sectionShell('ai-report-edit-section-short', 'Kısa Vadeli Yol Haritası');
    asArray(d.shortTermRoadmap).forEach(function (item, i) {
      var card = editSubCard('Madde #' + (item.order !== undefined ? item.order : i + 1));
      card.appendChild(editInput(inst, 'ai-report-edit-short-' + i, 'Aksiyon', item.action, OUTPUT_LIMITS.roadmapAction, function (v) { item.action = v; }));
      s7.appendChild(card);
    });
    form.appendChild(s7);

    // Orta vadeli yol haritası.
    var s8 = sectionShell('ai-report-edit-section-medium', 'Orta Vadeli Yol Haritası');
    asArray(d.mediumTermRoadmap).forEach(function (item, i) {
      var card = editSubCard('Madde #' + (item.order !== undefined ? item.order : i + 1));
      card.appendChild(editInput(inst, 'ai-report-edit-medium-' + i, 'Aksiyon', item.action, OUTPUT_LIMITS.roadmapAction, function (v) { item.action = v; }));
      s8.appendChild(card);
    });
    form.appendChild(s8);

    // Salt-okunur bilgiler (değiştirilemez).
    var ro = sectionShell('ai-report-edit-section-readonly', 'Değiştirilemez Bilgiler');
    ro.appendChild(readonlyField('ai-report-edit-confidence', 'Güven Seviyesi', CONFIDENCE_LABELS[d.confidenceLevel] || d.confidenceLevel || '—'));
    var warnWrap = el('div', { id: 'ai-report-edit-warnings-readonly', css: 'margin-bottom:10px;' });
    warnWrap.appendChild(el('div', { css: 'font-size:12px;font-weight:600;color:var(--gray-500);margin-bottom:4px;', text: 'Veri Kalitesi Uyarıları (salt okunur)' }));
    asArray(d.dataQualityWarnings).forEach(function (w) {
      var row = el('div', { className: 'alert alert-warning', css: 'display:flex;gap:8px;align-items:flex-start;margin-bottom:6px;' });
      if (w.code) row.appendChild(badge(String(w.code), 'badge-yellow'));
      row.appendChild(el('span', { css: 'font-size:13px;', text: asStr(w.message) }));
      warnWrap.appendChild(row);
    });
    ro.appendChild(warnWrap);
    var disc = el('div', { css: 'margin-top:6px;' });
    disc.appendChild(el('div', { css: 'font-size:12px;font-weight:600;color:var(--gray-500);margin-bottom:4px;', text: 'AI ve İnsan Onayı Açıklaması (salt okunur)' }));
    var discBox = el('div', { id: 'ai-report-edit-disclaimer', className: 'alert alert-info', css: 'margin:0;' });
    discBox.setAttribute('aria-readonly', 'true');
    discBox.appendChild(el('span', { text: asStr(d.disclaimer) }));
    disc.appendChild(discBox);
    ro.appendChild(disc);
    form.appendChild(ro);

    // Buton grubu.
    var actions = el('div', { css: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;' });
    var saveBtn = el('button', { id: 'ai-report-edit-save', className: 'btn btn-primary', text: 'Değişiklikleri Kaydet' });
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', function () { runSave(inst); });
    actions.appendChild(saveBtn);
    var cancelBtn = el('button', { id: 'ai-report-edit-cancel', className: 'btn btn-outline', text: 'İptal' });
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', function () { cancelEdit(inst, cancelBtn); });
    actions.appendChild(cancelBtn);
    form.appendChild(actions);

    return form;
  }

  // DOM'daki güncel değerleri editDraft'a topla (WYSIWYG güvence).
  function collectDraftFromDom(inst) {
    var d = inst.editDraft;
    if (!d) return;
    function val(id) { var e = byId(id); return e ? asStr(e.value) : undefined; }
    var v;
    if ((v = val('ai-report-edit-exec-summary')) !== undefined) d.executiveSummary = v;
    if ((v = val('ai-report-edit-comparison')) !== undefined) d.comparisonCommentary = v;
    asArray(d.strengths).forEach(function (it, i) {
      if ((v = val('ai-report-edit-strength-' + i + '-title')) !== undefined) it.title = v;
      if ((v = val('ai-report-edit-strength-' + i + '-evidence')) !== undefined) it.evidence = v;
    });
    asArray(d.developmentAreas).forEach(function (it, i) {
      if ((v = val('ai-report-edit-development-' + i + '-title')) !== undefined) it.title = v;
      if ((v = val('ai-report-edit-development-' + i + '-evidence')) !== undefined) it.evidence = v;
    });
    asArray(d.risks).forEach(function (it, i) {
      if ((v = val('ai-report-edit-risk-' + i + '-title')) !== undefined) it.title = v;
      if ((v = val('ai-report-edit-risk-' + i + '-severity')) !== undefined) it.severity = v;
      if ((v = val('ai-report-edit-risk-' + i + '-evidence')) !== undefined) it.evidence = v;
    });
    asArray(d.priorityActions).forEach(function (it, i) {
      if ((v = val('ai-report-edit-action-' + i + '-title')) !== undefined) it.title = v;
      if ((v = val('ai-report-edit-action-' + i + '-timeframe')) !== undefined) it.timeframe = v;
      if ((v = val('ai-report-edit-action-' + i + '-rationale')) !== undefined) it.rationale = v;
    });
    asArray(d.shortTermRoadmap).forEach(function (it, i) {
      if ((v = val('ai-report-edit-short-' + i)) !== undefined) it.action = v;
    });
    asArray(d.mediumTermRoadmap).forEach(function (it, i) {
      if ((v = val('ai-report-edit-medium-' + i)) !== undefined) it.action = v;
    });
  }

  function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }

  function validateDraft(d) {
    var errors = [];
    function req(val, label, fieldId) { if (isBlank(val)) errors.push({ id: fieldId, message: label }); }
    req(d.executiveSummary, 'Yönetici özeti boş bırakılamaz.', 'ai-report-edit-exec-summary');
    asArray(d.strengths).forEach(function (s, i) {
      req(s.title, 'Güçlü alan #' + (i + 1) + ' başlığı boş bırakılamaz.', 'ai-report-edit-strength-' + i + '-title');
      req(s.evidence, 'Güçlü alan #' + (i + 1) + ' kanıtı boş bırakılamaz.', 'ai-report-edit-strength-' + i + '-evidence');
    });
    asArray(d.developmentAreas).forEach(function (s, i) {
      req(s.title, 'Gelişim alanı #' + (i + 1) + ' başlığı boş bırakılamaz.', 'ai-report-edit-development-' + i + '-title');
      req(s.evidence, 'Gelişim alanı #' + (i + 1) + ' kanıtı boş bırakılamaz.', 'ai-report-edit-development-' + i + '-evidence');
    });
    asArray(d.risks).forEach(function (r, i) {
      req(r.title, 'Risk #' + (i + 1) + ' başlığı boş bırakılamaz.', 'ai-report-edit-risk-' + i + '-title');
      if (RISK_SEVERITIES.indexOf(r.severity) === -1) errors.push({ id: 'ai-report-edit-risk-' + i + '-severity', message: 'Risk #' + (i + 1) + ' önem düzeyi geçersiz.' });
      req(r.evidence, 'Risk #' + (i + 1) + ' kanıtı boş bırakılamaz.', 'ai-report-edit-risk-' + i + '-evidence');
    });
    asArray(d.priorityActions).forEach(function (a, i) {
      req(a.title, 'Aksiyon #' + (i + 1) + ' başlığı boş bırakılamaz.', 'ai-report-edit-action-' + i + '-title');
      if (ACTION_TIMEFRAMES.indexOf(a.timeframe) === -1) errors.push({ id: 'ai-report-edit-action-' + i + '-timeframe', message: 'Aksiyon #' + (i + 1) + ' vadesi geçersiz.' });
      req(a.rationale, 'Aksiyon #' + (i + 1) + ' gerekçesi boş bırakılamaz.', 'ai-report-edit-action-' + i + '-rationale');
    });
    asArray(d.shortTermRoadmap).forEach(function (it, i) {
      req(it.action, 'Kısa vadeli madde #' + (i + 1) + ' boş bırakılamaz.', 'ai-report-edit-short-' + i);
    });
    asArray(d.mediumTermRoadmap).forEach(function (it, i) {
      req(it.action, 'Orta vadeli madde #' + (i + 1) + ' boş bırakılamaz.', 'ai-report-edit-medium-' + i);
    });
    return errors;
  }

  // YALNIZ beklenen output şeması alanları üretilir (bilinmeyen/undefined/NaN/DOM/function elenir).
  function buildOutputPayload(d) {
    function n(v) { var x = Number(v); return isFinite(x) ? x : 0; }
    function i(v) { var x = parseInt(v, 10); return isFinite(x) ? x : 1; }
    return {
      schemaVersion: (d && d.schemaVersion === SCHEMA_VERSION) ? d.schemaVersion : SCHEMA_VERSION,
      executiveSummary: asStr(d.executiveSummary),
      strengths: asArray(d.strengths).map(function (s) {
        return { title: asStr(s.title), evidence: asStr(s.evidence), dimensionCode: asStr(s.dimensionCode), score: n(s.score) };
      }),
      developmentAreas: asArray(d.developmentAreas).map(function (s) {
        return { title: asStr(s.title), evidence: asStr(s.evidence), dimensionCode: asStr(s.dimensionCode), score: n(s.score) };
      }),
      risks: asArray(d.risks).map(function (r) {
        return { title: asStr(r.title), severity: r.severity, evidence: asStr(r.evidence) };
      }),
      priorityActions: asArray(d.priorityActions).map(function (a) {
        return { title: asStr(a.title), priority: i(a.priority), timeframe: a.timeframe, rationale: asStr(a.rationale), relatedDimensionCodes: asArray(a.relatedDimensionCodes).map(String) };
      }),
      comparisonCommentary: asStr(d.comparisonCommentary),
      shortTermRoadmap: asArray(d.shortTermRoadmap).map(function (it) { return { order: i(it.order), action: asStr(it.action) }; }),
      mediumTermRoadmap: asArray(d.mediumTermRoadmap).map(function (it) { return { order: i(it.order), action: asStr(it.action) }; }),
      dataQualityWarnings: asArray(d.dataQualityWarnings).map(function (w) { return { code: asStr(w.code), message: asStr(w.message) }; }),
      confidenceLevel: d.confidenceLevel,
      disclaimer: asStr(d.disclaimer),
    };
  }

  function showEditValidation(errors) {
    var box = byId('ai-report-edit-validation');
    if (!box) return;
    clearNode(box);
    box.className = 'alert alert-danger';
    box.style.display = '';
    box.appendChild(el('strong', { text: 'Lütfen aşağıdaki alanları düzeltin:' }));
    var ul = el('ul', { css: 'margin:6px 0 0;padding-left:20px;' });
    errors.forEach(function (e) {
      ul.appendChild(el('li', { text: e.message }));
      var f = byId(e.id);
      if (f) { f.setAttribute('aria-invalid', 'true'); f.setAttribute('aria-describedby', 'ai-report-edit-validation'); }
    });
    box.appendChild(ul);
  }
  function clearEditValidation() {
    var box = byId('ai-report-edit-validation');
    if (box) { clearNode(box); box.className = ''; box.style.display = 'none'; }
  }
  function setEditStatus(text) {
    var s = byId('ai-report-edit-status');
    if (s) s.textContent = text || '';
  }

  function runSave(inst) {
    if (inst.saving) return; // çift kaydetme koruması
    collectDraftFromDom(inst);
    var errors = validateDraft(inst.editDraft);
    if (errors.length) { showEditValidation(errors); return; }
    clearEditValidation();

    inst.saving = true;
    var myTok = (inst.actionToken += 1);
    var saveBtn = byId('ai-report-edit-save');
    var cancelBtn = byId('ai-report-edit-cancel');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.setAttribute('aria-busy', 'true'); }
    if (cancelBtn) cancelBtn.disabled = true;
    setEditStatus('Değişiklikler kaydediliyor…');

    var payload = buildOutputPayload(inst.editDraft);
    repo().update(inst.assessmentId, inst.selectedReport.id, payload).then(function (res) {
      if (!isLive(inst) || myTok !== inst.actionToken) return; // geç/yanlış yanıt yok say
      inst.saving = false;
      if (res && res.ok && res.report) {
        inst.selectedReport = res.report; // backend response ESAS
        resetEditState(inst);
        inst.successMessage = 'Rapor değişiklikleri kaydedildi.';
        renderStatusCard(inst);
        renderReportContent(inst);
        renderGenerateArea(inst);
        reloadListKeepSelection(inst);
        var h = byId('ai-report-heading'); if (h && h.focus) h.focus();
      } else {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.setAttribute('aria-busy', 'false'); }
        if (cancelBtn) cancelBtn.disabled = false;
        setEditStatus('');
        showEditValidation([{ id: 'ai-report-edit-exec-summary', message: friendlyError(res) }]);
      }
    }).catch(function () {
      if (!isLive(inst) || myTok !== inst.actionToken) return;
      inst.saving = false;
      if (saveBtn) { saveBtn.disabled = false; saveBtn.setAttribute('aria-busy', 'false'); }
      if (cancelBtn) cancelBtn.disabled = false;
      setEditStatus('');
      showEditValidation([{ id: 'ai-report-edit-exec-summary', message: DEFAULT_ERROR }]);
    });
  }

  function cancelEdit(inst, trigger) {
    if (inst.saving) return;
    collectDraftFromDom(inst);
    if (inst.dirty) {
      openConfirmModal(inst, {
        idPrefix: 'ai-report-unsaved',
        title: 'Kaydedilmemiş Değişiklikler',
        message: 'Kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?',
        confirmLabel: 'Evet, Vazgeç',
        cancelLabel: 'Düzenlemeye Dön',
        trigger: trigger,
        onConfirm: function () { exitEdit(inst); },
      });
    } else {
      exitEdit(inst);
    }
  }

  function exitEdit(inst) {
    resetEditState(inst);
    clearTopError();
    renderReportContent(inst);
    renderGenerateArea(inst);
  }

  // ── Onay akışı ───────────────────────────────────────────────────────────────
  function openApproveDialog(inst, trigger) {
    if (inst.editing) { showTopError('Önce düzenlemeyi kaydedin veya iptal edin.'); return; }
    if (!canApprove(inst)) return;
    inst.approveConfirmOpen = true;
    openConfirmModal(inst, {
      idPrefix: 'ai-report-approve',
      title: 'AI Raporunu Onayla',
      message: 'Bu işlem raporu yetkili insan uzman tarafından onaylanmış olarak işaretleyecek ve rapor sonradan düzenlenemeyecektir. Devam edilsin mi?',
      confirmLabel: 'Onayla ve Kilitle',
      cancelLabel: 'Vazgeç',
      trigger: trigger,
      onCancel: function () { inst.approveConfirmOpen = false; },
      onConfirm: function () { inst.approveConfirmOpen = false; runApprove(inst); },
    });
  }

  function runApprove(inst) {
    if (inst.approving || inst.saving) return; // çift onay / eşzamanlı işlem koruması
    inst.approving = true;
    inst.successMessage = null;
    var myTok = (inst.actionToken += 1);
    clearTopError();
    renderReportContent(inst); // approve butonu disabled + "onaylanıyor…" (aria-live)

    repo().approve(inst.assessmentId, inst.selectedReport.id).then(function (res) {
      if (!isLive(inst) || myTok !== inst.actionToken) return; // geç/yanlış yanıt yok say
      inst.approving = false;
      if (res && res.ok && res.report) {
        inst.selectedReport = res.report; // backend response ESAS
        resetEditState(inst);
        inst.successMessage = 'Rapor yetkili uzman tarafından onaylandı.';
        renderStatusCard(inst);
        renderReportContent(inst);
        renderGenerateArea(inst);
        reloadListKeepSelection(inst);
        var h = byId('ai-report-heading'); if (h && h.focus) h.focus();
      } else {
        renderReportContent(inst); // selectedReport korunur
        showTopError(friendlyError(res));
      }
    }).catch(function () {
      if (!isLive(inst) || myTok !== inst.actionToken) return;
      inst.approving = false;
      renderReportContent(inst);
      showTopError(DEFAULT_ERROR);
    });
  }

  // ── Onay/uyarı diyaloğu (role=dialog, aria-modal, Escape, odak yönetimi) ──────
  function openConfirmModal(inst, opts) {
    var overlay = el('div', { id: opts.idPrefix + '-dialog' });
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', opts.idPrefix + '-dialog-title');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:8000;display:flex;align-items:center;justify-content:center;padding:20px;';

    var modal = el('div', { className: 'card ai-report-dialog', css: 'background:#fff;padding:20px;border-radius:8px;box-shadow:0 20px 60px rgba(0,0,0,0.3);' });
    modal.appendChild(el('h2', { id: opts.idPrefix + '-dialog-title', css: 'font-size:16px;color:var(--navy);margin:0 0 12px;', text: opts.title }));
    modal.appendChild(el('p', { css: 'font-size:14px;color:var(--gray-700);margin:0 0 16px;', text: opts.message }));

    var closed = false;
    function close() {
      if (closed) return; closed = true;
      var parent = (overlay.parentNode && overlay.parentNode.removeChild) ? overlay.parentNode : inst.root;
      if (parent && parent.removeChild) parent.removeChild(overlay);
      if (opts.trigger && opts.trigger.focus) opts.trigger.focus();
    }

    var actions = el('div', { css: 'display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;' });
    var cancel = el('button', { id: opts.idPrefix + '-cancel', className: 'btn btn-outline', text: opts.cancelLabel || 'Vazgeç' });
    cancel.type = 'button';
    cancel.addEventListener('click', function () { close(); if (opts.onCancel) opts.onCancel(); });
    var confirm = el('button', { id: opts.idPrefix + '-confirm', className: 'btn ' + (opts.confirmClass || 'btn-primary'), text: opts.confirmLabel || 'Onayla' });
    confirm.type = 'button';
    confirm.addEventListener('click', function () { close(); opts.onConfirm(); });
    actions.appendChild(cancel);
    actions.appendChild(confirm);
    modal.appendChild(actions);
    overlay.appendChild(modal);

    overlay.addEventListener('keydown', function (e) { if (e.key === 'Escape') { close(); if (opts.onCancel) opts.onCancel(); } });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) { close(); if (opts.onCancel) opts.onCancel(); } });

    inst.root.appendChild(overlay);
    // İlk odak güvenli (İptal/Vazgeç) butonda.
    if (cancel.focus) cancel.focus();
    return overlay;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentAiReport = { mount: mount };
})();
