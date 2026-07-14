(function () {
  'use strict';

  var OWNERSHIP_OPTIONS = [
    { value: 'private', label: 'Özel' },
    { value: 'public', label: 'Kamu' },
    { value: 'mixed', label: 'Karma' },
    { value: 'ngo', label: 'STK/Vakıf' },
    { value: 'other', label: 'Diğer' },
  ];

  function open(companyId, onSave) {
    var isEdit = Boolean(companyId);
    var overlay = buildOverlay();
    var modal = buildModal(isEdit);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    if (isEdit) {
      var submitBtn = document.getElementById('company-form-submit');
      if (submitBtn) submitBtn.disabled = true;

      window.KPYApp.CompaniesRepository.get(companyId).then(function (res) {
        if (res && res.ok && res.company) {
          fillForm(res.company);
          if (submitBtn) submitBtn.disabled = false;
        } else {
          closeModal(overlay);
          alert('Firma bilgileri yüklenemedi.');
        }
      }).catch(function () {
        closeModal(overlay);
        alert('Sunucuya ulaşılamadı.');
      });
    }

    var form = document.getElementById('company-form-fields');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        handleSubmit(companyId, overlay, onSave);
      });
    }

    var cancelBtn = document.getElementById('company-form-cancel');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function () { closeModal(overlay); });
    }

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeModal(overlay);
    });

    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(overlay); }
    });

    // Move focus into the dialog for keyboard users.
    var firstField = document.getElementById('company-form-code');
    if (firstField && typeof firstField.focus === 'function') firstField.focus();
  }

  function buildOverlay() {
    var overlay = document.createElement('div');
    overlay.id = 'company-form-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'company-form-title');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:8000;display:flex;align-items:center;justify-content:center;padding:20px;';
    return overlay;
  }

  function buildModal(isEdit) {
    var modal = document.createElement('div');
    modal.id = 'company-form-modal';
    modal.style.cssText = 'background:#fff;border-radius:8px;width:100%;max-width:600px;max-height:90vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.3);';

    var modalHeader = document.createElement('div');
    modalHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:20px 24px 16px;border-bottom:1px solid var(--gray-200);';

    var title = document.createElement('h2');
    title.id = 'company-form-title';
    title.style.cssText = 'font-size:18px;font-weight:700;color:var(--navy);margin:0;';
    title.textContent = isEdit ? 'Firmayı Düzenle' : 'Yeni Firma Ekle';
    modalHeader.appendChild(title);

    var closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.id = 'company-form-close-x';
    closeX.style.cssText = 'background:none;border:none;font-size:20px;cursor:pointer;color:var(--gray-500);line-height:1;padding:4px;';
    closeX.textContent = '×';
    closeX.setAttribute('aria-label', 'Kapat');
    modalHeader.appendChild(closeX);
    modal.appendChild(modalHeader);

    var form = document.createElement('form');
    form.id = 'company-form-fields';
    form.style.padding = '24px';

    form.appendChild(buildFieldGroup('Firma Kodu *', 'company-form-code', 'text', isEdit));
    form.appendChild(buildFieldGroup('Firma Adı *', 'company-form-name', 'text', false));
    form.appendChild(buildFieldGroup('Sektör *', 'company-form-sector', 'text', false));
    form.appendChild(buildFieldGroup('Alt Sektör', 'company-form-subsector', 'text', false));

    var ownerGroup = document.createElement('div');
    ownerGroup.style.marginBottom = '16px';
    var ownerLbl = document.createElement('label');
    ownerLbl.textContent = 'Mülkiyet Türü';
    ownerLbl.htmlFor = 'company-form-ownership';
    ownerLbl.setAttribute('for', 'company-form-ownership');
    ownerLbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    ownerGroup.appendChild(ownerLbl);
    var ownerSel = document.createElement('select');
    ownerSel.className = 'form-select';
    ownerSel.id = 'company-form-ownership';
    OWNERSHIP_OPTIONS.forEach(function (opt) {
      var o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      ownerSel.appendChild(o);
    });
    ownerGroup.appendChild(ownerSel);
    form.appendChild(ownerGroup);

    form.appendChild(buildFieldGroup('Çalışan Sayısı', 'company-form-employees', 'number', false));
    form.appendChild(buildFieldGroup('Ülke', 'company-form-country', 'text', false));
    form.appendChild(buildFieldGroup('Şehir', 'company-form-city', 'text', false));
    form.appendChild(buildFieldGroup('Web Sitesi', 'company-form-website', 'url', false));

    var notesGroup = document.createElement('div');
    notesGroup.style.marginBottom = '16px';
    var notesLbl = document.createElement('label');
    notesLbl.textContent = 'Notlar';
    notesLbl.htmlFor = 'company-form-notes';
    notesLbl.setAttribute('for', 'company-form-notes');
    notesLbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    notesGroup.appendChild(notesLbl);
    var notesTA = document.createElement('textarea');
    notesTA.className = 'form-input';
    notesTA.id = 'company-form-notes';
    notesTA.rows = 3;
    notesTA.style.resize = 'vertical';
    notesGroup.appendChild(notesTA);
    form.appendChild(notesGroup);

    var errEl = document.createElement('div');
    errEl.id = 'company-form-error';
    errEl.className = 'alert alert-danger hidden';
    errEl.setAttribute('role', 'alert');
    form.appendChild(errEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:20px;padding-top:16px;border-top:1px solid var(--gray-200);';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'company-form-cancel';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'İptal';
    actions.appendChild(cancelBtn);

    var submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.id = 'company-form-submit';
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = isEdit ? 'Kaydet' : 'Oluştur';
    actions.appendChild(submitBtn);

    form.appendChild(actions);
    modal.appendChild(form);

    closeX.addEventListener('click', function () {
      var ov = document.getElementById('company-form-overlay');
      if (ov) closeModal(ov);
    });

    return modal;
  }

  function buildFieldGroup(label, id, type, disabled) {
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
    if (disabled) {
      input.disabled = true;
      input.style.background = 'var(--gray-100)';
    }
    group.appendChild(input);
    return group;
  }

  function fillForm(company) {
    var setVal = function (id, val) {
      var el = document.getElementById(id);
      if (el) el.value = val !== null && val !== undefined ? String(val) : '';
    };
    setVal('company-form-code', company.companyCode);
    setVal('company-form-name', company.companyName);
    setVal('company-form-sector', company.sector);
    setVal('company-form-subsector', company.subSector);
    setVal('company-form-ownership', company.ownershipType || 'private');
    setVal('company-form-employees', company.employeeCount !== null && company.employeeCount !== undefined ? company.employeeCount : '');
    setVal('company-form-country', company.country);
    setVal('company-form-city', company.city);
    setVal('company-form-website', company.website);
    setVal('company-form-notes', company.notes);
  }

  function getFormValues() {
    var getVal = function (id) {
      var el = document.getElementById(id);
      return el ? el.value.trim() : '';
    };
    var employees = getVal('company-form-employees');
    return {
      companyCode: getVal('company-form-code'),
      companyName: getVal('company-form-name'),
      sector: getVal('company-form-sector'),
      subSector: getVal('company-form-subsector') || undefined,
      ownershipType: getVal('company-form-ownership'),
      employeeCount: employees ? parseInt(employees, 10) : undefined,
      country: getVal('company-form-country') || undefined,
      city: getVal('company-form-city') || undefined,
      website: getVal('company-form-website') || undefined,
      notes: getVal('company-form-notes') || undefined,
    };
  }

  function showFormError(msg) {
    var el = document.getElementById('company-form-error');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function hideFormError() {
    var el = document.getElementById('company-form-error');
    if (el) el.classList.add('hidden');
  }

  function handleSubmit(companyId, overlay, onSave) {
    hideFormError();
    var submitBtn = document.getElementById('company-form-submit');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Kaydediliyor…'; }

    var data = getFormValues();
    var call;

    if (companyId) {
      call = window.KPYApp.CompaniesRepository.update(companyId, data);
    } else {
      call = window.KPYApp.CompaniesRepository.create(data);
    }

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
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = companyId ? 'Kaydet' : 'Oluştur';
        }
      }
    }).catch(function () {
      showFormError('Sunucuya ulaşılamadı.');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = companyId ? 'Kaydet' : 'Oluştur';
      }
    });
  }

  function closeModal(overlay) {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.CompanyForm = { open: open };
})();
