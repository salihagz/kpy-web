(function () {
  'use strict';

  var TYPE_OPTIONS = [
    { value: 'onsite', label: 'Yerinde' },
    { value: 'remote', label: 'Uzaktan' },
    { value: 'hybrid', label: 'Hibrit' },
    { value: 'follow_up', label: 'Takip' },
  ];
  var STATUS_OPTIONS = [
    { value: 'planned', label: 'Planlandı' },
    { value: 'in_progress', label: 'Devam Ediyor' },
    { value: 'completed', label: 'Tamamlandı' },
    { value: 'cancelled', label: 'İptal' },
  ];

  function open(visitId, onSave) {
    var isEdit = Boolean(visitId);
    var overlay = buildOverlay();
    var modal = buildModal(isEdit);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    loadCompanies();

    if (isEdit) {
      var submitBtn = document.getElementById('visit-form-submit');
      if (submitBtn) submitBtn.disabled = true;
      window.KPYApp.VisitsRepository.get(visitId).then(function (res) {
        if (res && res.ok && res.visit) {
          fillForm(res.visit);
          if (submitBtn) submitBtn.disabled = false;
        } else {
          closeModal(overlay);
        }
      }).catch(function () { closeModal(overlay); });
    }

    var form = document.getElementById('visit-form-fields');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        handleSubmit(visitId, overlay, onSave);
      });
    }

    var cancelBtn = document.getElementById('visit-form-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', function () { closeModal(overlay); });

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeModal(overlay);
    });
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(overlay); }
    });

    var firstField = document.getElementById('visit-form-company');
    if (firstField && typeof firstField.focus === 'function') firstField.focus();
  }

  function loadCompanies() {
    if (!window.KPYApp.CompaniesRepository) return;
    window.KPYApp.CompaniesRepository.list({ limit: 200 }).then(function (res) {
      var sel = document.getElementById('visit-form-company');
      if (!sel) return;
      var companies = (res && res.ok && Array.isArray(res.items || res.companies)) ? (res.items || res.companies) : [];
      if (!companies.length) {
        showFormError('Önce bir firma oluşturmanız gerekiyor.');
        var submitBtn = document.getElementById('visit-form-submit');
        if (submitBtn) submitBtn.disabled = true;
        return;
      }
      companies.forEach(function (c) {
        var o = document.createElement('option');
        o.value = c.id;
        o.textContent = (c.companyName || c.companyCode || c.id);
        sel.appendChild(o);
      });
    }).catch(function () { /* firma listesi yüklenemedi; kullanıcı UUID giremez, boş kalır */ });
  }

  function buildOverlay() {
    var overlay = document.createElement('div');
    overlay.id = 'visit-form-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'visit-form-title');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:8000;display:flex;align-items:center;justify-content:center;padding:20px;';
    return overlay;
  }

  function buildModal(isEdit) {
    var modal = document.createElement('div');
    modal.id = 'visit-form-modal';
    modal.style.cssText = 'background:#fff;border-radius:8px;width:100%;max-width:560px;max-height:90vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.3);';

    var modalHeader = document.createElement('div');
    modalHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:20px 24px 16px;border-bottom:1px solid var(--gray-200);';

    var title = document.createElement('h2');
    title.id = 'visit-form-title';
    title.style.cssText = 'font-size:18px;font-weight:700;color:var(--navy);margin:0;';
    title.textContent = isEdit ? 'Ziyareti Düzenle' : 'Yeni Ziyaret';
    modalHeader.appendChild(title);

    var closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.id = 'visit-form-close-x';
    closeX.style.cssText = 'background:none;border:none;font-size:20px;cursor:pointer;color:var(--gray-500);line-height:1;padding:4px;';
    closeX.textContent = '×';
    closeX.setAttribute('aria-label', 'Kapat');
    modalHeader.appendChild(closeX);
    modal.appendChild(modalHeader);

    var form = document.createElement('form');
    form.id = 'visit-form-fields';
    form.style.padding = '24px';

    form.appendChild(buildSelectField('Firma *', 'visit-form-company', [{ value: '', label: 'Firma seçin…' }]));
    form.appendChild(buildInputField('Ziyaret Tarihi *', 'visit-form-date', 'date'));
    form.appendChild(buildSelectField('Ziyaret Türü', 'visit-form-type', TYPE_OPTIONS));
    form.appendChild(buildSelectField('Durum', 'visit-form-status', STATUS_OPTIONS));
    form.appendChild(buildInputField('Sorumlu Kullanıcı Kimliği (opsiyonel)', 'visit-form-lead', 'text'));
    form.appendChild(buildTextareaField('Notlar', 'visit-form-notes'));

    var errEl = document.createElement('div');
    errEl.id = 'visit-form-error';
    errEl.className = 'alert alert-danger hidden';
    errEl.setAttribute('role', 'alert');
    form.appendChild(errEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:20px;padding-top:16px;border-top:1px solid var(--gray-200);';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'visit-form-cancel';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'İptal';
    actions.appendChild(cancelBtn);

    var submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.id = 'visit-form-submit';
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = isEdit ? 'Kaydet' : 'Oluştur';
    actions.appendChild(submitBtn);

    form.appendChild(actions);
    modal.appendChild(form);

    closeX.addEventListener('click', function () {
      var ov = document.getElementById('visit-form-overlay');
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

  function fillForm(visit) {
    var setVal = function (id, val) {
      var el = document.getElementById(id);
      if (el) el.value = val !== null && val !== undefined ? String(val) : '';
    };
    setVal('visit-form-company', visit.companyId);
    setVal('visit-form-date', visit.visitDate);
    setVal('visit-form-type', visit.visitType || 'onsite');
    setVal('visit-form-status', visit.visitStatus || 'planned');
    setVal('visit-form-lead', visit.leadUserId);
    setVal('visit-form-notes', visit.notes);
  }

  function getFormValues() {
    var getVal = function (id) {
      var el = document.getElementById(id);
      return el ? String(el.value).trim() : '';
    };
    return {
      companyId: getVal('visit-form-company'),
      visitDate: getVal('visit-form-date'),
      visitType: getVal('visit-form-type') || undefined,
      visitStatus: getVal('visit-form-status') || undefined,
      leadUserId: getVal('visit-form-lead') || undefined,
      notes: getVal('visit-form-notes') || undefined,
    };
  }

  function showFormError(msg) {
    var el = document.getElementById('visit-form-error');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function hideFormError() {
    var el = document.getElementById('visit-form-error');
    if (el) el.classList.add('hidden');
  }

  function handleSubmit(visitId, overlay, onSave) {
    hideFormError();
    var submitBtn = document.getElementById('visit-form-submit');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Kaydediliyor…'; }

    var data = getFormValues();
    var call = visitId
      ? window.KPYApp.VisitsRepository.update(visitId, data)
      : window.KPYApp.VisitsRepository.create(data);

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
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = visitId ? 'Kaydet' : 'Oluştur'; }
      }
    }).catch(function () {
      showFormError('Sunucuya ulaşılamadı.');
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = visitId ? 'Kaydet' : 'Oluştur'; }
    });
  }

  function closeModal(overlay) {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.VisitForm = { open: open };
})();
