(function () {
  'use strict';

  // ── Açık Uçlu Değerlendirme bölümü (WEB pilot final) ─────────────────────────
  // Assessment detay ekranına gömülü; sayısal kriterlere ek serbest metin yanıtları.
  // GÜVENLİK: kullanıcı/sunucu metni yalnız textContent / element.value ile işlenir;
  // Ham HTML atama / şablon-HTML / markdown YOK. Alt ağaç temizliği firstChild/removeChild.

  var MOD = { active: null };

  function repo() { return window.KPYApp.OpenEndedRepository; }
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
  function fmtDate(iso) { return iso ? String(iso).slice(0, 10) : '—'; }

  var ERROR_MESSAGES = {
    OPEN_ENDED_ANSWER_TOO_LONG: 'Bir yanıt izin verilen uzunluğu aşıyor.',
    OPEN_ENDED_ANSWER_INVALID: 'Yanıtlar geçerli biçimde değil.',
    OPEN_ENDED_QUESTION_NOT_FOUND: 'Soru bulunamadı; sayfayı yenileyin.',
    OPEN_ENDED_QUESTION_TEMPLATE_MISMATCH: 'Soru bu değerlendirmeye ait değil.',
    ASSESSMENT_ARCHIVED: 'Arşivlenmiş değerlendirme düzenlenemez.',
    ASSESSMENT_NOT_FOUND: 'Değerlendirme bulunamadı.',
    FORBIDDEN: 'Bu işlem için yetkiniz bulunmuyor.',
  };
  var DEFAULT_ERROR = 'Açık uçlu yanıtlar yüklenirken beklenmeyen bir sorun oluştu.';
  function friendly(res) { var c = res && res.code; return (c && ERROR_MESSAGES[c]) || DEFAULT_ERROR; }

  function mount(container, assessment) {
    if (!container || !assessment) return { destroy: function () {} };
    var inst = { active: true, assessmentId: assessment.id, assessment: assessment, root: container, questions: [], drafts: {}, dirty: false, saving: false, actionToken: 0 };
    MOD.active = inst;
    buildSkeleton(inst);
    load(inst);
    return { destroy: function () { inst.active = false; if (MOD.active === inst) MOD.active = null; } };
  }

  function canEdit(inst) { return hasPermission('assessments.edit') && !inst.assessment.isArchived; }

  function buildSkeleton(inst) {
    clearNode(inst.root);
    var card = el('section', { id: 'open-ended-section', className: 'card' });
    card.style.marginTop = '20px';
    var header = el('div', { className: 'card-header' });
    header.appendChild(el('h2', { id: 'open-ended-heading', css: 'font-size:18px;margin:0;', text: 'Açık Uçlu Değerlendirme' }));
    header.appendChild(el('p', { id: 'open-ended-subtitle', css: 'margin:6px 0 0;font-size:13px;color:var(--gray-500);', text: 'Sayısal kriterlere ek olarak kurumun mevcut durumunu, temel sorunlarını, darboğazlarını ve iyileştirme ihtiyaçlarını açıklayın.' }));
    card.appendChild(header);
    var body = el('div', { className: 'card-body', id: 'open-ended-body' });
    var err = el('div', { id: 'open-ended-error' }); err.setAttribute('role', 'alert'); err.style.display = 'none';
    body.appendChild(err);
    body.appendChild(el('div', { id: 'open-ended-completion', css: 'margin-bottom:12px;font-size:13px;color:var(--gray-600);' }));
    var loading = el('div', { id: 'open-ended-loading', css: 'font-size:13px;color:var(--gray-500);', text: 'Sorular yükleniyor…' }); loading.setAttribute('aria-live', 'polite');
    body.appendChild(loading);
    body.appendChild(el('div', { id: 'open-ended-questions' }));
    body.appendChild(el('div', { id: 'open-ended-actions', className: 'ai-report-actions', css: 'margin-top:12px;' }));
    var status = el('div', { id: 'open-ended-status', css: 'margin-top:8px;font-size:13px;color:var(--gray-600);' }); status.setAttribute('aria-live', 'polite');
    body.appendChild(status);
    card.appendChild(body);
    inst.root.appendChild(card);
  }

  function load(inst) {
    repo().list(inst.assessmentId).then(function (res) {
      if (!isLive(inst)) return;
      var loading = byId('open-ended-loading'); if (loading) loading.style.display = 'none';
      if (!res || !res.ok) { showError(friendly(res)); return; }
      inst.questions = Array.isArray(res.questions) ? res.questions : [];
      inst.drafts = {};
      inst.questions.forEach(function (q) { inst.drafts[q.id] = q.answerText || ''; });
      inst.dirty = false;
      renderCompletion(res.completion);
      renderQuestions(inst);
      renderActions(inst);
    }).catch(function () { if (isLive(inst)) showError(DEFAULT_ERROR); });
  }

  function renderCompletion(c) {
    var host = byId('open-ended-completion'); if (!host) return; clearNode(host);
    c = c || {};
    host.appendChild(el('span', { id: 'open-ended-completion-text', text: 'Cevaplanan: ' + (c.answered || 0) + ' / ' + (c.total || 0) + ' (%' + (c.percentage || 0) + ') · Zorunlu: %' + (c.requiredPercentage || 0) }));
  }

  function renderQuestions(inst) {
    var host = byId('open-ended-questions'); if (!host) return; clearNode(host);
    var editable = canEdit(inst);
    if (!inst.questions.length) { host.appendChild(el('p', { css: 'color:var(--gray-500);', text: 'Bu şablon için açık uçlu soru bulunmuyor.' })); return; }

    // Gruplama: genel (dimensionCode null) + boyutlara göre.
    var general = inst.questions.filter(function (q) { return !q.dimensionCode; });
    var dims = {};
    inst.questions.forEach(function (q) { if (q.dimensionCode) { (dims[q.dimensionCode] = dims[q.dimensionCode] || { name: q.dimensionName, items: [] }).items.push(q); } });

    if (general.length) host.appendChild(group('open-ended-group-general', 'Genel Sorular', general, inst, editable));
    Object.keys(dims).forEach(function (code) {
      host.appendChild(group('open-ended-group-' + code, (code + ' — ' + (dims[code].name || '')).trim(), dims[code].items, inst, editable));
    });
  }

  function group(id, title, items, inst, editable) {
    var sec = el('div', { id: id, css: 'margin-top:16px;' });
    sec.appendChild(el('h3', { css: 'font-size:14px;color:var(--navy);margin:0 0 8px;', text: title }));
    items.forEach(function (q) { sec.appendChild(questionBlock(q, inst, editable)); });
    return sec;
  }

  function questionBlock(q, inst, editable) {
    var wrap = el('div', { css: 'margin-bottom:14px;border:1px solid var(--gray-100,#eef2f7);border-radius:6px;padding:10px 12px;' });
    wrap.setAttribute('data-question-id', String(q.id));
    var labelId = 'open-ended-label-' + q.id;
    var lbl = el('label', { id: labelId, css: 'display:block;font-size:13px;font-weight:600;color:var(--gray-800);margin-bottom:4px;' });
    lbl.htmlFor = 'open-ended-input-' + q.id; lbl.setAttribute('for', 'open-ended-input-' + q.id);
    lbl.appendChild(el('span', { className: 'ai-report-longtext', text: q.questionText + (q.required ? ' *' : '') }));
    wrap.appendChild(lbl);
    if (q.helpText) wrap.appendChild(el('p', { className: 'ai-report-longtext', css: 'font-size:12px;color:var(--gray-500);margin:0 0 6px;', text: q.helpText }));

    var ta = el('textarea', { id: 'open-ended-input-' + q.id, className: 'form-input ai-report-field' });
    ta.value = inst.drafts[q.id] || '';
    ta.style.cssText = 'width:100%;min-height:64px;box-sizing:border-box;';
    ta.setAttribute('maxlength', String(q.maxLength));
    if (!editable) ta.disabled = true;
    var counter = el('div', { id: 'open-ended-counter-' + q.id, css: 'font-size:11px;color:var(--gray-400);text-align:right;margin-top:2px;', text: (ta.value.length) + ' / ' + q.maxLength });
    ta.addEventListener('input', function () { inst.drafts[q.id] = ta.value; inst.dirty = true; counter.textContent = ta.value.length + ' / ' + q.maxLength; });
    wrap.appendChild(ta);
    wrap.appendChild(counter);
    if (q.updatedAt) wrap.appendChild(el('div', { css: 'font-size:11px;color:var(--gray-400);margin-top:2px;', text: 'Son güncelleme: ' + fmtDate(q.updatedAt) }));
    return wrap;
  }

  function renderActions(inst) {
    var host = byId('open-ended-actions'); if (!host) return; clearNode(host);
    if (!canEdit(inst)) {
      host.appendChild(el('p', { css: 'font-size:13px;color:var(--gray-500);margin:0;', text: 'Yanıtları yalnızca görüntüleyebilirsiniz.' }));
      return;
    }
    var btn = el('button', { id: 'open-ended-save', className: 'btn btn-primary', text: 'Cevapları Kaydet' });
    btn.type = 'button';
    if (inst.saving) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    btn.addEventListener('click', function () { runSave(inst); });
    host.appendChild(btn);
  }

  function setStatus(t) { var s = byId('open-ended-status'); if (s) s.textContent = t || ''; }
  function showError(msg) { var e = byId('open-ended-error'); if (!e) return; clearNode(e); e.className = 'alert alert-danger'; e.style.display = ''; e.appendChild(el('span', { text: msg })); }
  function clearError() { var e = byId('open-ended-error'); if (!e) return; clearNode(e); e.className = ''; e.style.display = 'none'; }

  function runSave(inst) {
    if (inst.saving) return; // çift kaydetme koruması
    inst.saving = true;
    var tok = (inst.actionToken += 1);
    clearError();
    var btn = byId('open-ended-save'); if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    setStatus('Cevaplar kaydediliyor…');

    // YALNIZ dolu/değişmiş taslaklar → whitelist {questionId, answerText}.
    var answers = inst.questions.map(function (q) { return { questionId: q.id, answerText: inst.drafts[q.id] !== undefined ? String(inst.drafts[q.id]) : '' }; });
    repo().save(inst.assessmentId, answers).then(function (res) {
      if (!isLive(inst) || tok !== inst.actionToken) return; // geç/yanlış yanıt yok say
      inst.saving = false;
      if (res && res.ok) {
        inst.questions = Array.isArray(res.questions) ? res.questions : inst.questions;
        inst.drafts = {}; inst.questions.forEach(function (q) { inst.drafts[q.id] = q.answerText || ''; });
        inst.dirty = false;
        renderCompletion(res.completion);
        renderQuestions(inst);
        renderActions(inst);
        setStatus('Cevaplar kaydedildi.');
        var h = byId('open-ended-heading'); if (h && h.focus) { h.setAttribute('tabindex', '-1'); h.focus(); }
      } else {
        if (btn) { btn.disabled = false; btn.setAttribute('aria-busy', 'false'); }
        setStatus('');
        showError(friendly(res)); // form değerleri korunur (yeniden render edilmez)
      }
    }).catch(function () {
      if (!isLive(inst) || tok !== inst.actionToken) return;
      inst.saving = false; if (btn) { btn.disabled = false; btn.setAttribute('aria-busy', 'false'); }
      setStatus(''); showError(DEFAULT_ERROR);
    });
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentOpenEnded = { mount: mount };
})();
