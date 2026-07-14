(function () {
  'use strict';

  var OWNERSHIP_LABELS = {
    private: 'Özel',
    public: 'Kamu',
    mixed: 'Karma',
    ngo: 'STK/Vakıf',
    other: 'Diğer',
  };

  var OWNERSHIP_OPTIONS = [
    { value: '', label: 'Tüm Türler' },
    { value: 'private', label: 'Özel' },
    { value: 'public', label: 'Kamu' },
    { value: 'mixed', label: 'Karma' },
    { value: 'ngo', label: 'STK/Vakıf' },
    { value: 'other', label: 'Diğer' },
  ];

  var state = {
    companies: [],
    total: 0,
    page: 1,
    limit: 25,
    search: '',
    sector: '',
    ownershipType: '',
    includeArchived: false,
    loading: false,
    error: null,
  };

  var debounceTimer = null;

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function render() {
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'companies-content';

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      buildPage(content);
      loadCompanies(content);
    });
  }

  function buildPage(content) {
    content.innerHTML = '';

    var header = document.createElement('div');
    header.className = 'page-header';

    var h1 = document.createElement('h1');
    h1.textContent = 'Firmalar';
    header.appendChild(h1);

    if (hasPermission('companies.manage')) {
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-primary';
      addBtn.id = 'btn-add-company';
      addBtn.textContent = 'Firma Ekle';
      addBtn.addEventListener('click', function () {
        window.KPYApp.views.CompanyForm.open(null, function () {
          state.page = 1;
          loadCompanies(content);
        });
      });
      header.appendChild(addBtn);
    }

    content.appendChild(header);
    content.appendChild(buildFilters(content));

    var resultsArea = document.createElement('div');
    resultsArea.id = 'companies-results';
    content.appendChild(resultsArea);
  }

  function buildFilters(content) {
    var card = document.createElement('div');
    card.className = 'card';
    card.style.marginBottom = '16px';

    var body = document.createElement('div');
    body.className = 'card-body';
    body.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;';

    var searchGroup = buildInputGroup('Ara', 'companies-search', 'text', 'Firma kodu veya adı…', state.search, function (val) {
      state.search = val;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        state.page = 1;
        loadCompanies(content);
      }, 300);
    });
    searchGroup.style.flex = '1';
    searchGroup.style.minWidth = '180px';
    body.appendChild(searchGroup);

    var sectorGroup = buildInputGroup('Sektör', 'companies-sector', 'text', 'Sektör filtresi…', state.sector, function (val) {
      state.sector = val;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        state.page = 1;
        loadCompanies(content);
      }, 300);
    });
    sectorGroup.style.minWidth = '150px';
    body.appendChild(sectorGroup);

    body.appendChild(buildSelectGroup('Mülkiyet Türü', 'companies-ownership', OWNERSHIP_OPTIONS, state.ownershipType, function (val) {
      state.ownershipType = val;
      state.page = 1;
      loadCompanies(content);
    }));

    if (hasPermission('companies.archive')) {
      var archGroup = document.createElement('div');
      archGroup.style.cssText = 'display:flex;align-items:center;gap:6px;padding-bottom:3px;';

      var archCheck = document.createElement('input');
      archCheck.type = 'checkbox';
      archCheck.id = 'companies-include-archived';
      archCheck.checked = state.includeArchived;
      archCheck.addEventListener('change', function () {
        state.includeArchived = this.checked;
        state.page = 1;
        loadCompanies(content);
      });

      var archLabel = document.createElement('label');
      archLabel.htmlFor = 'companies-include-archived';
      archLabel.textContent = 'Arşivlenenleri Göster';
      archLabel.style.cssText = 'font-size:13px;color:var(--gray-600);cursor:pointer;white-space:nowrap;';

      archGroup.appendChild(archCheck);
      archGroup.appendChild(archLabel);
      body.appendChild(archGroup);
    }

    card.appendChild(body);
    return card;
  }

  function buildInputGroup(label, id, type, placeholder, value, onChange) {
    var group = document.createElement('div');
    var lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.htmlFor = id;
    lbl.setAttribute('for', id);
    lbl.style.cssText = 'display:block;font-size:12px;color:var(--gray-500);margin-bottom:4px;';
    group.appendChild(lbl);

    var input = document.createElement('input');
    input.type = type;
    input.className = 'form-input';
    input.id = id;
    input.placeholder = placeholder;
    input.value = value;
    input.addEventListener('input', function () { onChange(this.value); });
    group.appendChild(input);
    return group;
  }

  function buildSelectGroup(label, id, options, currentValue, onChange) {
    var group = document.createElement('div');
    var lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.htmlFor = id;
    lbl.setAttribute('for', id);
    lbl.style.cssText = 'display:block;font-size:12px;color:var(--gray-500);margin-bottom:4px;';
    group.appendChild(lbl);

    var sel = document.createElement('select');
    sel.className = 'form-select';
    sel.id = id;

    options.forEach(function (opt) {
      var o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === currentValue) o.selected = true;
      sel.appendChild(o);
    });

    sel.addEventListener('change', function () { onChange(this.value); });
    group.appendChild(sel);
    return group;
  }

  function loadCompanies(content) {
    state.loading = true;
    state.error = null;
    renderResults(content);

    var offset = (state.page - 1) * state.limit;
    var filters = { limit: state.limit, offset: offset };
    if (state.search) filters.search = state.search;
    if (state.sector) filters.sector = state.sector;
    if (state.ownershipType) filters.ownershipType = state.ownershipType;
    if (state.includeArchived) filters.includeArchived = 'true';

    window.KPYApp.CompaniesRepository.list(filters).then(function (res) {
      if (res && res.ok) {
        state.companies = res.items || res.companies || [];
        state.total = typeof res.total === 'number' ? res.total : state.companies.length;
        state.error = null;
      } else {
        state.companies = [];
        state.error = (res && res.error) || 'Firmalar yüklenemedi.';
      }
      state.loading = false;
      renderResults(content);
    }).catch(function () {
      state.companies = [];
      state.error = 'Sunucuya ulaşılamadı.';
      state.loading = false;
      renderResults(content);
    });
  }

  function renderResults(content) {
    var area = document.getElementById('companies-results');
    if (!area) return;
    area.innerHTML = '';
    area.setAttribute('aria-busy', state.loading ? 'true' : 'false');

    if (state.loading) {
      var spinner = document.createElement('div');
      spinner.className = 'spinner';
      spinner.id = 'companies-spinner';
      area.appendChild(spinner);
      return;
    }

    if (state.error) {
      var errEl = document.createElement('div');
      errEl.className = 'alert alert-danger';
      errEl.id = 'companies-error';
      errEl.setAttribute('role', 'alert');
      errEl.textContent = state.error;
      area.appendChild(errEl);
      return;
    }

    if (!state.companies.length) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.id = 'companies-empty';
      var emptyP = document.createElement('p');
      emptyP.textContent = 'Firma bulunamadı.';
      empty.appendChild(emptyP);
      area.appendChild(empty);
      return;
    }

    var metaRow = document.createElement('div');
    metaRow.className = 'section-header';
    metaRow.style.marginBottom = '12px';
    var metaText = document.createElement('span');
    metaText.id = 'companies-meta';
    metaText.textContent = state.total + ' firma';
    metaRow.appendChild(metaText);
    area.appendChild(metaRow);

    var tableCard = document.createElement('div');
    tableCard.className = 'card';

    var tableWrap = document.createElement('div');
    tableWrap.style.overflowX = 'auto';

    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'companies-table';

    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Kod', 'Firma Adı', 'Sektör', 'Mülkiyet', 'Durum', 'İşlemler'].forEach(function (col) {
      var th = document.createElement('th');
      th.textContent = col;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    state.companies.forEach(function (company) {
      tbody.appendChild(buildRow(company, content));
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    tableCard.appendChild(tableWrap);
    area.appendChild(tableCard);

    if (state.total > state.limit) {
      area.appendChild(buildPagination(content));
    }
  }

  function buildRow(company, content) {
    var tr = document.createElement('tr');
    tr.setAttribute('data-company-id', String(company.id));
    if (company.isArchived) tr.className = 'row-inactive';

    var codeCell = document.createElement('td');
    var codeLink = document.createElement('a');
    codeLink.href = '#/companies/' + company.id;
    codeLink.textContent = company.companyCode || '';
    codeLink.style.fontWeight = '600';
    codeLink.addEventListener('click', function (e) {
      e.preventDefault();
      window.KPYApp.Router.navigate('companies/' + company.id);
    });
    codeCell.appendChild(codeLink);
    tr.appendChild(codeCell);

    var nameCell = document.createElement('td');
    nameCell.textContent = company.companyName || '';
    tr.appendChild(nameCell);

    var sectorCell = document.createElement('td');
    sectorCell.textContent = company.sector || '';
    tr.appendChild(sectorCell);

    var ownerCell = document.createElement('td');
    ownerCell.textContent = OWNERSHIP_LABELS[company.ownershipType] || company.ownershipType || '';
    tr.appendChild(ownerCell);

    var statusCell = document.createElement('td');
    var badge = document.createElement('span');
    badge.className = 'badge ' + (company.isArchived ? 'badge-gray' : 'badge-green');
    badge.textContent = company.isArchived ? 'Arşivlendi' : 'Aktif';
    statusCell.appendChild(badge);
    tr.appendChild(statusCell);

    var actCell = document.createElement('td');
    actCell.style.whiteSpace = 'nowrap';

    var viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn btn-outline btn-sm';
    viewBtn.setAttribute('data-action', 'view');
    viewBtn.textContent = 'Detay';
    viewBtn.addEventListener('click', function () {
      window.KPYApp.Router.navigate('companies/' + company.id);
    });
    actCell.appendChild(viewBtn);

    if (hasPermission('companies.manage') && !company.isArchived) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-teal btn-sm';
      editBtn.style.marginLeft = '6px';
      editBtn.setAttribute('data-action', 'edit');
      editBtn.textContent = 'Düzenle';
      editBtn.addEventListener('click', function () {
        window.KPYApp.views.CompanyForm.open(company.id, function () {
          loadCompanies(content);
        });
      });
      actCell.appendChild(editBtn);
    }

    if (hasPermission('companies.archive')) {
      var archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.className = 'btn ' + (company.isArchived ? 'btn-outline' : 'btn-danger') + ' btn-sm';
      archBtn.style.marginLeft = '6px';
      archBtn.setAttribute('data-action', company.isArchived ? 'restore' : 'archive');
      archBtn.textContent = company.isArchived ? 'Geri Al' : 'Arşivle';
      archBtn.addEventListener('click', function () {
        doArchiveToggle(company.id, company.isArchived, content);
      });
      actCell.appendChild(archBtn);
    }

    tr.appendChild(actCell);
    return tr;
  }

  function doArchiveToggle(id, isArchived, content) {
    var repo = window.KPYApp.CompaniesRepository;
    var call = isArchived ? repo.restore(id) : repo.archive(id);
    call.then(function (res) {
      if (res && res.ok) {
        loadCompanies(content);
      } else {
        showToast((res && res.error) || 'İşlem başarısız.', 'danger');
      }
    }).catch(function () {
      showToast('Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function buildPagination(content) {
    var totalPages = Math.ceil(state.total / state.limit);
    var nav = document.createElement('div');
    nav.className = 'pagination';
    nav.style.cssText = 'display:flex;gap:6px;justify-content:center;margin-top:16px;';
    nav.id = 'companies-pagination';

    for (var p = 1; p <= totalPages; p++) {
      (function (pg) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm ' + (pg === state.page ? 'btn-primary' : 'btn-outline');
        btn.setAttribute('data-page', String(pg));
        btn.textContent = String(pg);
        btn.addEventListener('click', function () {
          if (state.page !== pg) {
            state.page = pg;
            loadCompanies(content);
          }
        });
        nav.appendChild(btn);
      }(p));
    }

    return nav;
  }

  function showToast(message, type) {
    var old = document.getElementById('companies-toast');
    if (old) old.remove();
    var toast = document.createElement('div');
    toast.id = 'companies-toast';
    toast.className = 'alert alert-' + (type || 'info');
    toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    toast.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9000;max-width:360px;';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(function () { if (toast.parentNode) toast.remove(); }, 3000);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Companies = { render: render };
})();
