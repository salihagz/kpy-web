(function () {
  'use strict';

  var STATUS_OPTIONS = [
    { value: 'draft', label: 'Taslak' },
    { value: 'in_progress', label: 'Devam Ediyor' },
    { value: 'completed', label: 'Tamamlandı' },
  ];

  function open(assessmentId, onSave) {
    var isEdit = Boolean(assessmentId);
    var overlay = buildOverlay();
    var modal = buildModal(isEdit);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    loadCompanies();
    loadTemplates();

    if (isEdit) {
      var submitBtn = document.getElementById('assessment-form-submit');
      if (submitBtn) submitBtn.disabled = true;
      window.KPYApp.AssessmentsRepository.get(assessmentId).then(function (res) {
        if (res && res.ok && res.assessment) {
          fillForm(res.assessment);
          if (submitBtn) submitBtn.disabled = false;
        } else {
          closeModal(overlay);
        }
      }).catch(function () { closeModal(overlay); });
    }

    var form = document.getElementById('assessment-form-fields');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        handleSubmit(assessmentId, overlay, onSave);
      });
    }

    var cancelBtn = document.getElementById('assessment-form-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', function () { closeModal(overlay); });

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeModal(overlay);
    });
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(overlay); }
    });

    var firstField = document.getElementById('assessment-form-company');
    if (firstField && typeof firstField.focus === 'function') firstField.focus();
  }

  function loadCompanies() {
    if (!window.KPYApp.CompaniesRepository) return;
    window.KPYApp.CompaniesRepository.list({ limit: 200 }).then(function (res) {
      var sel = document.getElementById('assessment-form-company');
      if (!sel) return;
      var companies = (res && res.ok && Array.isArray(res.items || res.companies)) ? (res.items || res.companies) : [];
      if (!companies.length) {
        showFormError('Değerlendirme oluşturmak için önce firma oluşturmanız gerekiyor.');
        disableSubmit();
        return;
      }
      companies.forEach(function (c) {
        var o = document.createElement('option');
        o.value = c.id;
        o.textContent = (c.companyName || c.companyCode || c.id);
        sel.appendChild(o);
      });
    }).catch(function () {});
  }

  function loadTemplates() {
    if (!window.KPYApp.AssessmentTemplatesRepository) return;
    window.KPYApp.AssessmentTemplatesRepository.list({}).then(function (res) {
      var sel = document.getElementById('assessment-form-template');
      if (!sel) return;
      var items = (res && res.ok && Array.isArray(res.items)) ? res.items : [];
      if (!items.length) {
        showFormError('Kullanılabilir değerlendirme şablonu bulunamadı. Yönetici seed işlemini çalıştırmalı: npm run seed:kpy-template');
        disableSubmit();
        return;
      }
      items.forEach(function (t) {
        var o = document.createElement('option');
        o.value = t.id;
        o.textContent = (t.templateName || t.templateCode || t.id) + (t.version ? ' v' + t.version : '');
        sel.appendChild(o);
      });
    }).catch(function () {});
  }

  function disableSubmit() {
    var submitBtn = document.getElementById('assessment-form-submit');
    if (submitBtn) submitBtn.disabled = true;
  }

  function buildOverlay() {
    var overlay = document.createElement('div');
    overlay.id = 'assessment-form-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'assessment-form-title');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:8000;display:flex;align-items:center;justify-content:center;padding:20px;';
    return overlay;
  }

  function buildModal(isEdit) {
    var modal = document.createElement('div');
    modal.id = 'assessment-form-modal';
    modal.style.cssText = 'background:#fff;border-radius:8px;width:100%;max-width:560px;max-height:90vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.3);';

    var modalHeader = document.createElement('div');
    modalHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:20px 24px 16px;border-bottom:1px solid var(--gray-200);';
    var title = document.createElement('h2');
    title.id = 'assessment-form-title';
    title.style.cssText = 'font-size:18px;font-weight:700;color:var(--navy);margin:0;';
    title.textContent = isEdit ? 'Değerlendirmeyi Düzenle' : 'Yeni Değerlendirme';
    modalHeader.appendChild(title);

    var closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.id = 'assessment-form-close-x';
    closeX.style.cssText = 'background:none;border:none;font-size:20px;cursor:pointer;color:var(--gray-500);line-height:1;padding:4px;';
    closeX.textContent = '×';
    closeX.setAttribute('aria-label', 'Kapat');
    modalHeader.appendChild(closeX);
    modal.appendChild(modalHeader);

    var form = document.createElement('form');
    form.id = 'assessment-form-fields';
    form.style.padding = '24px';

    // Düzenleme modunda firma/şablon fillForm içinde disable edilir (create-only alanlar).
    form.appendChild(buildSelectField('Firma *', 'assessment-form-company', [{ value: '', label: 'Firma seçin…' }]));
    form.appendChild(buildSelectField('Şablon *', 'assessment-form-template', [{ value: '', label: 'Şablon seçin…' }]));
    form.appendChild(buildInputField('Ziyaret Kimliği (opsiyonel)', 'assessment-form-visit', 'text'));
    form.appendChild(buildSelectField('Durum', 'assessment-form-status', STATUS_OPTIONS));
    form.appendChild(buildTextareaField('Notlar', 'assessment-form-notes'));

    var errEl = document.createElement('div');
    errEl.id = 'assessment-form-error';
    errEl.className = 'alert alert-danger hidden';
    errEl.setAttribute('role', 'alert');
    form.appendChild(errEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:20px;padding-top:16px;border-top:1px solid var(--gray-200);';
    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'assessment-form-cancel';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'İptal';
    actions.appendChild(cancelBtn);
    var submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.id = 'assessment-form-submit';
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = isEdit ? 'Kaydet' : 'Oluştur';
    actions.appendChild(submitBtn);
    form.appendChild(actions);

    modal.appendChild(form);

    closeX.addEventListener('click', function () {
      var ov = document.getElementById('assessment-form-overlay');
      if (ov) closeModal(ov);
    });

    return modal;
  }

  function buildInputField(label, id, type) {
    var group = document.createElement('div');
    group.style.marginBottom = '16px';
    var lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.htmlFor = id;
    lbl.setAttribute('for', id);
    lbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    group.appendChild(lbl);
    var input = document.createElement('input');
    input.type = type || 'text';
    input.className = 'form-input';
    input.id = id;
    group.appendChild(input);
    return group;
  }

  function buildSelectField(label, id, options) {
    var group = document.createElement('div');
    group.style.marginBottom = '16px';
    var lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.htmlFor = id;
    lbl.setAttribute('for', id);
    lbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    group.appendChild(lbl);
    var sel = document.createElement('select');
    sel.className = 'form-select';
    sel.id = id;
    options.forEach(function (opt) {
      var o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      sel.appendChild(o);
    });
    group.appendChild(sel);
    return group;
  }

  function buildTextareaField(label, id) {
    var group = document.createElement('div');
    group.style.marginBottom = '16px';
    var lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.htmlFor = id;
    lbl.setAttribute('for', id);
    lbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    group.appendChild(lbl);
    var ta = document.createElement('textarea');
    ta.className = 'form-input';
    ta.id = id;
    ta.rows = 3;
    ta.style.resize = 'vertical';
    group.appendChild(ta);
    return group;
  }

  function fillForm(a) {
    var setVal = function (id, val) {
      var el = document.getElementById(id);
      if (el) el.value = val !== null && val !== undefined ? String(val) : '';
    };
    setVal('assessment-form-company', a.companyId);
    setVal('assessment-form-template', a.templateId);
    setVal('assessment-form-visit', a.visitId);
    setVal('assessment-form-status', a.assessmentStatus || 'draft');
    setVal('assessment-form-notes', a.notes);
    // Firma ve şablon düzenlemede değiştirilemez (create-only alanlar).
    var cSel = document.getElementById('assessment-form-company');
    if (cSel) cSel.disabled = true;
    var tSel = document.getElementById('assessment-form-template');
    if (tSel) tSel.disabled = true;
  }

  function getFormValues(isEdit) {
    var getVal = function (id) {
      var el = document.getElementById(id);
      return el ? String(el.value).trim() : '';
    };
    if (isEdit) {
      // Güncellemede yalnız değiştirilebilir alanlar gönderilir.
      return {
        visitId: getVal('assessment-form-visit') || undefined,
        assessmentStatus: getVal('assessment-form-status') || undefined,
        notes: getVal('assessment-form-notes') || undefined,
      };
    }
    return {
      companyId: getVal('assessment-form-company'),
      templateId: getVal('assessment-form-template'),
      visitId: getVal('assessment-form-visit') || undefined,
      assessmentStatus: getVal('assessment-form-status') || undefined,
      notes: getVal('assessment-form-notes') || undefined,
    };
  }

  function showFormError(msg) {
    var el = document.getElementById('assessment-form-error');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function hideFormError() {
    var el = document.getElementById('assessment-form-error');
    if (el) el.classList.add('hidden');
  }

  function handleSubmit(assessmentId, overlay, onSave) {
    hideFormError();
    var submitBtn = document.getElementById('assessment-form-submit');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Kaydediliyor…'; }

    var data = getFormValues(Boolean(assessmentId));
    var call = assessmentId
      ? window.KPYApp.AssessmentsRepository.update(assessmentId, data)
      : window.KPYApp.AssessmentsRepository.create(data);

    call.then(function (res) {
      if (res && res.ok) {
        closeModal(overlay);
        if (onSave) onSave();
      } else {
        var msg = 'İşlem başarısız.';
        if (res && res.errors && res.errors.length) {
          msg = res.errors.map(function (e) { return e.error; }).join(' ');
        } else if (res && res.error) {
          msg = res.error;
        }
        showFormError(msg);
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = assessmentId ? 'Kaydet' : 'Oluştur'; }
      }
    }).catch(function () {
      showFormError('Sunucuya ulaşılamadı.');
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = assessmentId ? 'Kaydet' : 'Oluştur'; }
    });
  }

  function closeModal(overlay) {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.AssessmentForm = { open: open };
})();
