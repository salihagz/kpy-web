(function () {
  'use strict';

  var ROLE_OPTIONS = [
    { value: 'viewer', label: 'Görüntüleyici' },
    { value: 'field_expert', label: 'Saha Uzmanı' },
    { value: 'admin', label: 'Yönetici' },
    { value: 'company_user', label: 'Firma Kullanıcısı' },
  ];

  var ROLE_BADGE_CLASS = {
    admin: 'badge-navy',
    field_expert: 'badge-teal',
    viewer: 'badge-gray',
    company_user: 'badge-blue',
  };

  var state = {
    users: [],
    total: 0,
    loading: false,
    error: null,
  };

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function currentUserRole() {
    var user = window.KPYApp.State.get('currentUser');
    return user ? user.role : '';
  }

  function render() {
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'users-content';

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      buildPage(content);
      loadUsers(content);
    });
  }

  function buildPage(content) {
    content.innerHTML = '';

    var header = document.createElement('div');
    header.className = 'page-header';

    var h1 = document.createElement('h1');
    h1.textContent = 'Kullanıcı Yönetimi';
    header.appendChild(h1);

    if (hasPermission('users.manage')) {
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-primary';
      addBtn.id = 'btn-add-user';
      addBtn.textContent = 'Kullanıcı Ekle';
      addBtn.addEventListener('click', function () {
        openCreateModal(content);
      });
      header.appendChild(addBtn);
    }

    content.appendChild(header);

    var resultsArea = document.createElement('div');
    resultsArea.id = 'users-results';
    content.appendChild(resultsArea);
  }

  function loadUsers(content) {
    state.loading = true;
    state.error = null;
    renderResults(content);

    window.KPYApp.UsersRepository.list({}).then(function (res) {
      if (res && res.ok) {
        state.users = res.users || [];
        state.total = typeof res.total === 'number' ? res.total : state.users.length;
        state.error = null;
      } else {
        state.users = [];
        state.error = (res && res.error) || 'Kullanıcılar yüklenemedi.';
      }
      state.loading = false;
      renderResults(content);
    }).catch(function () {
      state.users = [];
      state.error = 'Sunucuya ulaşılamadı.';
      state.loading = false;
      renderResults(content);
    });
  }

  function renderResults(content) {
    var area = document.getElementById('users-results');
    if (!area) return;
    area.innerHTML = '';
    area.setAttribute('aria-busy', state.loading ? 'true' : 'false');

    if (state.loading) {
      var spinner = document.createElement('div');
      spinner.className = 'spinner';
      spinner.id = 'users-spinner';
      area.appendChild(spinner);
      return;
    }

    if (state.error) {
      var errEl = document.createElement('div');
      errEl.className = 'alert alert-danger';
      errEl.id = 'users-error';
      errEl.setAttribute('role', 'alert');
      errEl.textContent = state.error;
      area.appendChild(errEl);
      return;
    }

    if (!state.users.length) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.id = 'users-empty';
      var emptyP = document.createElement('p');
      emptyP.textContent = 'Kullanıcı bulunamadı.';
      empty.appendChild(emptyP);
      area.appendChild(empty);
      return;
    }

    var metaRow = document.createElement('div');
    metaRow.className = 'section-header';
    metaRow.style.marginBottom = '12px';
    var metaSpan = document.createElement('span');
    metaSpan.id = 'users-meta';
    metaSpan.textContent = state.total + ' kullanıcı';
    metaRow.appendChild(metaSpan);
    area.appendChild(metaRow);

    var tableCard = document.createElement('div');
    tableCard.className = 'card';

    var tableWrap = document.createElement('div');
    tableWrap.style.overflowX = 'auto';

    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'users-table';

    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Kullanıcı Adı', 'Ad Soyad', 'Rol', 'Durum', 'Son Giriş', 'Oluşturma', 'İşlemler'].forEach(function (col) {
      var th = document.createElement('th');
      th.textContent = col;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    state.users.forEach(function (user) {
      tbody.appendChild(buildUserRow(user, content));
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    tableCard.appendChild(tableWrap);
    area.appendChild(tableCard);
  }

  function buildUserRow(user, content) {
    var tr = document.createElement('tr');
    tr.setAttribute('data-user-id', String(user.id));
    if (!user.isActive) tr.className = 'row-inactive';

    var uname = document.createElement('td');
    var unameCode = document.createElement('code');
    unameCode.textContent = user.username || '';
    uname.appendChild(unameCode);
    tr.appendChild(uname);

    var fullname = document.createElement('td');
    fullname.textContent = user.fullName || '';
    tr.appendChild(fullname);

    var roleCell = document.createElement('td');
    var roleBadge = document.createElement('span');
    roleBadge.className = 'badge ' + (ROLE_BADGE_CLASS[user.role] || 'badge-gray');
    roleBadge.textContent = ROLE_OPTIONS.find(function (o) { return o.value === user.role; }) ?
      ROLE_OPTIONS.find(function (o) { return o.value === user.role; }).label : (user.role || '');
    roleCell.appendChild(roleBadge);
    tr.appendChild(roleCell);

    var statusCell = document.createElement('td');
    var statusBadge = document.createElement('span');
    statusBadge.className = 'badge ' + (user.isActive ? 'badge-green' : 'badge-red');
    statusBadge.textContent = user.isActive ? 'Aktif' : 'Pasif';
    statusCell.appendChild(statusBadge);
    if (user.mustChangePassword) {
      var pwBadge = document.createElement('span');
      pwBadge.className = 'badge badge-warning';
      pwBadge.setAttribute('data-badge', 'must-change-password');
      pwBadge.style.marginLeft = '6px';
      pwBadge.textContent = 'Parola Değişimi';
      pwBadge.title = 'Kullanıcı ilk girişte parolasını değiştirmelidir.';
      statusCell.appendChild(pwBadge);
    }
    tr.appendChild(statusCell);

    var lastLoginCell = document.createElement('td');
    lastLoginCell.style.cssText = 'font-size:13px;color:var(--gray-600);white-space:nowrap;';
    lastLoginCell.textContent = user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Hiç';
    tr.appendChild(lastLoginCell);

    var createdCell = document.createElement('td');
    createdCell.style.cssText = 'font-size:13px;color:var(--gray-600);white-space:nowrap;';
    createdCell.textContent = user.createdAt ? formatDate(user.createdAt) : '—';
    tr.appendChild(createdCell);

    var actCell = document.createElement('td');
    actCell.style.whiteSpace = 'nowrap';

    if (hasPermission('users.manage')) {
      var roleBtn = document.createElement('button');
      roleBtn.type = 'button';
      roleBtn.className = 'btn btn-outline btn-sm';
      roleBtn.setAttribute('data-action', 'change-role');
      roleBtn.textContent = 'Rol';
      roleBtn.addEventListener('click', function () {
        openRoleModal(user, content);
      });
      actCell.appendChild(roleBtn);

      var isCurrentUser = isCurrentLoggedInUser(user);

      if (!isCurrentUser) {
        var toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'btn ' + (user.isActive ? 'btn-danger' : 'btn-teal') + ' btn-sm';
        toggleBtn.style.marginLeft = '6px';
        toggleBtn.setAttribute('data-action', 'toggle-active');
        toggleBtn.textContent = user.isActive ? 'Devre Dışı Bırak' : 'Aktifleştir';
        toggleBtn.addEventListener('click', function () {
          doToggleActive(user, content);
        });
        actCell.appendChild(toggleBtn);

        if (currentUserRole() === 'admin') {
          var resetBtn = document.createElement('button');
          resetBtn.type = 'button';
          resetBtn.className = 'btn btn-outline btn-sm';
          resetBtn.style.marginLeft = '6px';
          resetBtn.setAttribute('data-action', 'reset-password');
          resetBtn.textContent = 'Şifre Sıfırla';
          resetBtn.addEventListener('click', function () {
            openResetPasswordModal(user, content);
          });
          actCell.appendChild(resetBtn);
        }
      }
    }

    tr.appendChild(actCell);
    return tr;
  }

  function formatDate(dateStr) {
    if (!dateStr) return '—';
    try {
      var d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('tr-TR', { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (_) {
      return dateStr;
    }
  }

  function isCurrentLoggedInUser(user) {
    var currentUser = window.KPYApp.State.get('currentUser');
    return currentUser && currentUser.id === user.id;
  }

  function doToggleActive(user, content) {
    var newState = !user.isActive;
    window.KPYApp.UsersRepository.setActive(user.id, newState).then(function (res) {
      if (res && res.ok) {
        loadUsers(content);
      } else {
        showResultMsg(content, (res && res.error) || 'İşlem başarısız.', 'danger');
      }
    }).catch(function () {
      showResultMsg(content, 'Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function openRoleModal(user, content) {
    var overlay = buildOverlay('user-role-overlay');
    var modal = document.createElement('div');
    modal.style.cssText = 'background:#fff;border-radius:8px;width:100%;max-width:400px;box-shadow:0 20px 60px rgba(0,0,0,0.3);padding:24px;';

    var title = document.createElement('h2');
    title.style.cssText = 'font-size:16px;font-weight:700;color:var(--navy);margin:0 0 16px;';
    title.textContent = 'Rol Değiştir';
    modal.appendChild(title);

    var userInfo = document.createElement('p');
    userInfo.style.cssText = 'font-size:13px;color:var(--gray-600);margin-bottom:16px;';
    var codeEl = document.createElement('code');
    codeEl.textContent = user.username || '';
    userInfo.appendChild(codeEl);
    modal.appendChild(userInfo);

    var sel = document.createElement('select');
    sel.className = 'form-select';
    sel.id = 'role-modal-select';
    sel.setAttribute('aria-label', 'Kullanıcı rolü');
    // Firma kullanıcısı rolü, firma bağıyla bütünleşik olduğundan rol-değiştirme akışıyla
    // atanamaz/kaldırılamaz (backend engeller); bu nedenle seçenek olarak sunulmaz.
    ROLE_OPTIONS.filter(function (opt) { return opt.value !== 'company_user'; }).forEach(function (opt) {
      var o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === user.role) o.selected = true;
      sel.appendChild(o);
    });
    modal.appendChild(sel);

    var errEl = document.createElement('div');
    errEl.id = 'role-modal-error';
    errEl.className = 'alert alert-danger hidden';
    errEl.setAttribute('role', 'alert');
    errEl.style.marginTop = '12px';
    modal.appendChild(errEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:20px;';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'İptal';
    cancelBtn.addEventListener('click', function () { closeOverlay(overlay); });
    actions.appendChild(cancelBtn);

    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.id = 'role-modal-save';
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = 'Kaydet';
    saveBtn.addEventListener('click', function () {
      saveBtn.disabled = true;
      var newRole = sel.value;
      window.KPYApp.UsersRepository.updateRole(user.id, newRole).then(function (res) {
        if (res && res.ok) {
          closeOverlay(overlay);
          loadUsers(content);
        } else {
          var msg = (res && res.error) || 'İşlem başarısız.';
          errEl.textContent = msg;
          errEl.classList.remove('hidden');
          saveBtn.disabled = false;
        }
      }).catch(function () {
        errEl.textContent = 'Sunucuya ulaşılamadı.';
        errEl.classList.remove('hidden');
        saveBtn.disabled = false;
      });
    });
    actions.appendChild(saveBtn);
    modal.appendChild(actions);

    overlay.appendChild(modal);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOverlay(overlay); });
    document.body.appendChild(overlay);
    focusFirstField(overlay);
  }

  function openResetPasswordModal(user, content) {
    var overlay = buildOverlay('reset-pwd-overlay');
    var modal = document.createElement('div');
    modal.style.cssText = 'background:#fff;border-radius:8px;width:100%;max-width:400px;box-shadow:0 20px 60px rgba(0,0,0,0.3);padding:24px;';

    var title = document.createElement('h2');
    title.style.cssText = 'font-size:16px;font-weight:700;color:var(--navy);margin:0 0 8px;';
    title.textContent = 'Şifre Sıfırla';
    modal.appendChild(title);

    var userInfo = document.createElement('p');
    userInfo.style.cssText = 'font-size:13px;color:var(--gray-600);margin-bottom:16px;';
    var codeEl = document.createElement('code');
    codeEl.textContent = user.username || '';
    userInfo.appendChild(codeEl);
    modal.appendChild(userInfo);

    modal.appendChild(buildPwdField('Geçici Şifre *', 'reset-pwd-temp'));
    modal.appendChild(buildPwdField('Geçici Şifre Tekrar *', 'reset-pwd-confirm'));

    var errEl = document.createElement('div');
    errEl.id = 'reset-pwd-error';
    errEl.className = 'alert alert-danger hidden';
    errEl.setAttribute('role', 'alert');
    errEl.style.marginTop = '12px';
    modal.appendChild(errEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:20px;';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'İptal';
    cancelBtn.addEventListener('click', function () { closeOverlay(overlay); });
    actions.appendChild(cancelBtn);

    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.id = 'reset-pwd-save';
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = 'Sıfırla';
    saveBtn.addEventListener('click', function () {
      var temp = document.getElementById('reset-pwd-temp');
      var confirm = document.getElementById('reset-pwd-confirm');
      var pw = temp ? temp.value : '';
      var pc = confirm ? confirm.value : '';

      if (!pw) {
        errEl.textContent = 'Geçici şifre boş bırakılamaz.';
        errEl.classList.remove('hidden');
        return;
      }
      if (pw !== pc) {
        errEl.textContent = 'Şifreler eşleşmiyor.';
        errEl.classList.remove('hidden');
        return;
      }

      saveBtn.disabled = true;
      window.KPYApp.UsersRepository.resetPassword(user.id, {
        temporaryPassword: pw,
        temporaryPasswordConfirmation: pc,
      }).then(function (res) {
        if (res && res.ok) {
          closeOverlay(overlay);
          showResultMsg(content, 'Şifre başarıyla sıfırlandı.', 'success');
        } else {
          var msg = (res && res.error) || 'İşlem başarısız.';
          errEl.textContent = msg;
          errEl.classList.remove('hidden');
          saveBtn.disabled = false;
        }
      }).catch(function () {
        errEl.textContent = 'Sunucuya ulaşılamadı.';
        errEl.classList.remove('hidden');
        saveBtn.disabled = false;
      });
    });
    actions.appendChild(saveBtn);
    modal.appendChild(actions);

    overlay.appendChild(modal);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOverlay(overlay); });
    document.body.appendChild(overlay);
    focusFirstField(overlay);
  }

  function buildPwdField(label, id) {
    var group = document.createElement('div');
    group.style.marginBottom = '14px';
    var lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.htmlFor = id;
    lbl.setAttribute('for', id);
    lbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    group.appendChild(lbl);
    var input = document.createElement('input');
    input.type = 'password';
    input.className = 'form-input';
    input.id = id;
    input.autocomplete = 'new-password';
    group.appendChild(input);
    return group;
  }

  function openCreateModal(content) {
    var overlay = buildOverlay('create-user-overlay');
    var modal = document.createElement('div');
    modal.style.cssText = 'background:#fff;border-radius:8px;width:100%;max-width:480px;max-height:90vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.3);padding:24px;';

    var title = document.createElement('h2');
    title.style.cssText = 'font-size:18px;font-weight:700;color:var(--navy);margin:0 0 20px;';
    title.textContent = 'Yeni Kullanıcı Ekle';
    modal.appendChild(title);

    modal.appendChild(buildTextField('Kullanıcı Adı *', 'create-user-username', 'text'));
    modal.appendChild(buildTextField('Ad Soyad *', 'create-user-fullname', 'text'));
    modal.appendChild(buildTextField('Şifre *', 'create-user-password', 'password'));
    modal.appendChild(buildTextField('Şifre Tekrar *', 'create-user-confirm', 'password'));

    var roleGroup = document.createElement('div');
    roleGroup.style.marginBottom = '16px';
    var roleLbl = document.createElement('label');
    roleLbl.textContent = 'Rol';
    roleLbl.htmlFor = 'create-user-role';
    roleLbl.setAttribute('for', 'create-user-role');
    roleLbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    roleGroup.appendChild(roleLbl);
    var roleSel = document.createElement('select');
    roleSel.className = 'form-select';
    roleSel.id = 'create-user-role';
    ROLE_OPTIONS.forEach(function (opt) {
      var o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      roleSel.appendChild(o);
    });
    roleGroup.appendChild(roleSel);
    modal.appendChild(roleGroup);

    // Firma seçici — yalnız rol "Firma Kullanıcısı" iken görünür (izolasyon için zorunlu).
    var companyGroup = document.createElement('div');
    companyGroup.id = 'create-user-company-group';
    companyGroup.style.cssText = 'margin-bottom:16px;display:none;';
    var companyLbl = document.createElement('label');
    companyLbl.textContent = 'Firma *';
    companyLbl.setAttribute('for', 'create-user-company');
    companyLbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--gray-700);margin-bottom:6px;';
    companyGroup.appendChild(companyLbl);
    var companySel = document.createElement('select');
    companySel.className = 'form-select';
    companySel.id = 'create-user-company';
    var loadingOpt = document.createElement('option');
    loadingOpt.value = '';
    loadingOpt.textContent = 'Firmalar yükleniyor…';
    companySel.appendChild(loadingOpt);
    companyGroup.appendChild(companySel);
    modal.appendChild(companyGroup);

    // Rol değişince firma seçiciyi göster/gizle.
    roleSel.addEventListener('change', function () {
      companyGroup.style.display = roleSel.value === 'company_user' ? 'block' : 'none';
    });

    // Firmaları yükle (yalnız arşivlenmemiş).
    window.KPYApp.CompaniesRepository.list({ limit: 500 }).then(function (res) {
      var items = (res && res.ok && (res.items || res.companies)) || [];
      companySel.innerHTML = '';
      var placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = items.length ? 'Firma seçiniz…' : 'Uygun firma yok';
      companySel.appendChild(placeholder);
      items.filter(function (c) { return !c.isArchived; }).forEach(function (c) {
        var o = document.createElement('option');
        o.value = c.id;
        o.textContent = c.companyName || c.companyCode || c.id;
        companySel.appendChild(o);
      });
    }).catch(function () {
      companySel.innerHTML = '';
      var o = document.createElement('option');
      o.value = '';
      o.textContent = 'Firmalar yüklenemedi';
      companySel.appendChild(o);
    });

    var errEl = document.createElement('div');
    errEl.id = 'create-user-error';
    errEl.className = 'alert alert-danger hidden';
    errEl.setAttribute('role', 'alert');
    modal.appendChild(errEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:20px;';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'İptal';
    cancelBtn.addEventListener('click', function () { closeOverlay(overlay); });
    actions.appendChild(cancelBtn);

    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.id = 'create-user-save';
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = 'Oluştur';
    saveBtn.addEventListener('click', function () {
      var username = document.getElementById('create-user-username');
      var fullname = document.getElementById('create-user-fullname');
      var password = document.getElementById('create-user-password');
      var confirm = document.getElementById('create-user-confirm');
      var role = document.getElementById('create-user-role');

      var un = username ? username.value.trim() : '';
      var fn = fullname ? fullname.value.trim() : '';
      var pw = password ? password.value : '';
      var pc = confirm ? confirm.value : '';
      var rl = role ? role.value : 'viewer';

      if (!un || !fn || !pw) {
        errEl.textContent = 'Kullanıcı adı, ad soyad ve şifre zorunludur.';
        errEl.classList.remove('hidden');
        return;
      }
      if (pw !== pc) {
        errEl.textContent = 'Şifreler eşleşmiyor.';
        errEl.classList.remove('hidden');
        return;
      }

      var payload = {
        username: un,
        fullName: fn,
        password: pw,
        passwordConfirmation: pc,
        role: rl,
      };

      if (rl === 'company_user') {
        var companyEl = document.getElementById('create-user-company');
        var companyId = companyEl ? companyEl.value : '';
        if (!companyId) {
          errEl.textContent = 'Firma kullanıcısı için bir firma seçilmelidir.';
          errEl.classList.remove('hidden');
          return;
        }
        payload.companyId = companyId;
      }

      saveBtn.disabled = true;
      window.KPYApp.UsersRepository.create(payload).then(function (res) {
        if (res && res.ok) {
          closeOverlay(overlay);
          loadUsers(content);
        } else {
          var msg = 'İşlem başarısız.';
          if (res && res.errors && res.errors.length) {
            msg = res.errors.map(function (e) { return e.error; }).join(' ');
          } else if (res && res.error) {
            msg = res.error;
          }
          errEl.textContent = msg;
          errEl.classList.remove('hidden');
          saveBtn.disabled = false;
        }
      }).catch(function () {
        errEl.textContent = 'Sunucuya ulaşılamadı.';
        errEl.classList.remove('hidden');
        saveBtn.disabled = false;
      });
    });
    actions.appendChild(saveBtn);
    modal.appendChild(actions);

    overlay.appendChild(modal);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOverlay(overlay); });
    document.body.appendChild(overlay);
    focusFirstField(overlay);
  }

  function buildTextField(label, id, type) {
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
    if (type === 'password') input.autocomplete = 'new-password';
    group.appendChild(input);
    return group;
  }

  function buildOverlay(id) {
    var overlay = document.createElement('div');
    if (id) overlay.id = id;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:8000;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeOverlay(overlay); }
    });
    return overlay;
  }

  function focusFirstField(overlay) {
    if (!overlay || typeof overlay.querySelector !== 'function') return;
    var el = overlay.querySelector('input, select, textarea, button');
    if (el && typeof el.focus === 'function') el.focus();
  }

  function closeOverlay(overlay) {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  function showResultMsg(content, message, type) {
    var existing = document.getElementById('users-result-msg');
    if (existing) existing.remove();
    var msg = document.createElement('div');
    msg.id = 'users-result-msg';
    msg.className = 'alert alert-' + (type || 'info');
    msg.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    msg.style.cssText = 'margin-bottom:16px;';
    msg.textContent = message;
    var area = document.getElementById('users-results');
    if (area) {
      area.insertBefore(msg, area.firstChild);
    }
    setTimeout(function () { if (msg.parentNode) msg.remove(); }, 4000);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Users = { render: render };
})();
