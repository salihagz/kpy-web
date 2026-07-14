(function () {
  'use strict';

  var TYPE_LABELS = { onsite: 'Yerinde', remote: 'Uzaktan', hybrid: 'Hibrit', follow_up: 'Takip' };
  var STATUS_LABELS = { planned: 'Planlandı', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', cancelled: 'İptal' };
  var STATUS_BADGE = { planned: 'badge-gray', in_progress: 'badge-blue', completed: 'badge-green', cancelled: 'badge-red' };

  var TYPE_OPTIONS = [
    { value: '', label: 'Tüm Türler' },
    { value: 'onsite', label: 'Yerinde' },
    { value: 'remote', label: 'Uzaktan' },
    { value: 'hybrid', label: 'Hibrit' },
    { value: 'follow_up', label: 'Takip' },
  ];
  var STATUS_OPTIONS = [
    { value: '', label: 'Tüm Durumlar' },
    { value: 'planned', label: 'Planlandı' },
    { value: 'in_progress', label: 'Devam Ediyor' },
    { value: 'completed', label: 'Tamamlandı' },
    { value: 'cancelled', label: 'İptal' },
  ];

  var state = {
    visits: [],
    total: 0,
    limit: 50,
    companyId: '',
    visitStatus: '',
    visitType: '',
    dateFrom: '',
    dateTo: '',
    includeArchived: false,
    loading: false,
    error: null,
    companyMap: {},
  };

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function render() {
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'visits-content';
      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);
      buildPage(content);
      loadCompaniesMap();
      loadVisits(content);
    });
  }

  function loadCompaniesMap() {
    if (!window.KPYApp.CompaniesRepository) return;
    window.KPYApp.CompaniesRepository.list({ limit: 200 }).then(function (res) {
      var list = res && res.ok ? (res.items || res.companies) : null;
      if (Array.isArray(list)) {
        var map = {};
        list.forEach(function (c) {
          map[c.id] = c.companyName || c.companyCode || c.id;
        });
        state.companyMap = map;
        var area = document.getElementById('visits-results');
        if (area && !state.loading) renderResults(document.getElementById('visits-content'));
      }
    }).catch(function () { /* firma adları best-effort; hata sessizce yutulur */ });
  }

  function buildPage(content) {
    content.innerHTML = '';

    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Ziyaretler';
    header.appendChild(h1);

    if (hasPermission('visits.manage')) {
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-primary';
      addBtn.id = 'btn-add-visit';
      addBtn.textContent = 'Yeni Ziyaret';
      addBtn.addEventListener('click', function () {
        window.KPYApp.views.VisitForm.open(null, function () { loadVisits(content); });
      });
      header.appendChild(addBtn);
    }

    content.appendChild(header);
    content.appendChild(buildFilters(content));

    var resultsArea = document.createElement('div');
    resultsArea.id = 'visits-results';
    content.appendChild(resultsArea);
  }

  function buildFilters(content) {
    var card = document.createElement('div');
    card.className = 'card';
    card.style.marginBottom = '16px';

    var body = document.createElement('div');
    body.className = 'card-body';
    body.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;';

    body.appendChild(buildSelectGroup('Durum', 'visits-status', STATUS_OPTIONS, state.visitStatus, function (val) {
      state.visitStatus = val; loadVisits(content);
    }));
    body.appendChild(buildSelectGroup('Tür', 'visits-type', TYPE_OPTIONS, state.visitType, function (val) {
      state.visitType = val; loadVisits(content);
    }));
    body.appendChild(buildInputGroup('Başlangıç', 'visits-date-from', 'date', '', state.dateFrom, function (val) {
      state.dateFrom = val; loadVisits(content);
    }));
    body.appendChild(buildInputGroup('Bitiş', 'visits-date-to', 'date', '', state.dateTo, function (val) {
      state.dateTo = val; loadVisits(content);
    }));

    if (hasPermission('visits.manage')) {
      var archGroup = document.createElement('div');
      archGroup.style.cssText = 'display:flex;align-items:center;gap:6px;padding-bottom:3px;';
      var archCheck = document.createElement('input');
      archCheck.type = 'checkbox';
      archCheck.id = 'visits-include-archived';
      archCheck.checked = state.includeArchived;
      archCheck.addEventListener('change', function () {
        state.includeArchived = this.checked; loadVisits(content);
      });
      var archLabel = document.createElement('label');
      archLabel.htmlFor = 'visits-include-archived';
      archLabel.setAttribute('for', 'visits-include-archived');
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
    input.addEventListener('change', function () { onChange(this.value); });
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

  function loadVisits(content) {
    state.loading = true;
    state.error = null;
    renderResults(content);

    var filters = { limit: state.limit };
    if (state.companyId) filters.companyId = state.companyId;
    if (state.visitStatus) filters.visitStatus = state.visitStatus;
    if (state.visitType) filters.visitType = state.visitType;
    if (state.dateFrom) filters.dateFrom = state.dateFrom;
    if (state.dateTo) filters.dateTo = state.dateTo;
    if (state.includeArchived) filters.includeArchived = 'true';

    window.KPYApp.VisitsRepository.list(filters).then(function (res) {
      if (res && res.ok) {
        state.visits = res.items || [];
        state.total = typeof res.total === 'number' ? res.total : state.visits.length;
        state.error = null;
      } else {
        state.visits = [];
        state.error = (res && res.error) || 'Ziyaretler yüklenemedi.';
      }
      state.loading = false;
      renderResults(content);
    }).catch(function () {
      state.visits = [];
      state.error = 'Sunucuya ulaşılamadı.';
      state.loading = false;
      renderResults(content);
    });
  }

  function companyLabel(id) {
    return state.companyMap[id] || id || '—';
  }

  function formatDate(d) {
    if (!d) return '—';
    return String(d);
  }

  function renderResults(content) {
    var area = document.getElementById('visits-results');
    if (!area) return;
    area.innerHTML = '';
    area.setAttribute('aria-busy', state.loading ? 'true' : 'false');

    if (state.loading) {
      var spinner = document.createElement('div');
      spinner.className = 'spinner';
      spinner.id = 'visits-spinner';
      area.appendChild(spinner);
      return;
    }

    if (state.error) {
      var errEl = document.createElement('div');
      errEl.className = 'alert alert-danger';
      errEl.id = 'visits-error';
      errEl.setAttribute('role', 'alert');
      errEl.textContent = state.error;
      area.appendChild(errEl);
      return;
    }

    if (!state.visits.length) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.id = 'visits-empty';
      var emptyP = document.createElement('p');
      emptyP.textContent = 'Ziyaret bulunamadı.';
      empty.appendChild(emptyP);
      area.appendChild(empty);
      return;
    }

    var metaRow = document.createElement('div');
    metaRow.className = 'section-header';
    metaRow.style.marginBottom = '12px';
    var metaText = document.createElement('span');
    metaText.id = 'visits-meta';
    metaText.textContent = state.total + ' ziyaret';
    metaRow.appendChild(metaText);
    area.appendChild(metaRow);

    var tableCard = document.createElement('div');
    tableCard.className = 'card';
    var tableWrap = document.createElement('div');
    tableWrap.style.overflowX = 'auto';

    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'visits-table';

    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Firma', 'Tarih', 'Tür', 'Durum', 'Arşiv', 'İşlemler'].forEach(function (col) {
      var th = document.createElement('th');
      th.textContent = col;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    state.visits.forEach(function (visit) {
      tbody.appendChild(buildRow(visit, content));
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    tableCard.appendChild(tableWrap);
    area.appendChild(tableCard);
  }

  function buildRow(visit, content) {
    var tr = document.createElement('tr');
    tr.setAttribute('data-visit-id', String(visit.id));
    if (visit.isArchived) tr.className = 'row-inactive';

    var companyCell = document.createElement('td');
    var companyLink = document.createElement('a');
    companyLink.href = '#/visits/' + visit.id;
    companyLink.textContent = companyLabel(visit.companyId);
    companyLink.style.fontWeight = '600';
    companyLink.addEventListener('click', function (e) {
      e.preventDefault();
      window.KPYApp.Router.navigate('visits/' + visit.id);
    });
    companyCell.appendChild(companyLink);
    tr.appendChild(companyCell);

    var dateCell = document.createElement('td');
    dateCell.textContent = formatDate(visit.visitDate);
    tr.appendChild(dateCell);

    var typeCell = document.createElement('td');
    typeCell.textContent = TYPE_LABELS[visit.visitType] || visit.visitType || '';
    tr.appendChild(typeCell);

    var statusCell = document.createElement('td');
    var statusBadge = document.createElement('span');
    statusBadge.className = 'badge ' + (STATUS_BADGE[visit.visitStatus] || 'badge-gray');
    statusBadge.textContent = STATUS_LABELS[visit.visitStatus] || visit.visitStatus || '';
    statusCell.appendChild(statusBadge);
    tr.appendChild(statusCell);

    var archCell = document.createElement('td');
    var archBadge = document.createElement('span');
    archBadge.className = 'badge ' + (visit.isArchived ? 'badge-gray' : 'badge-green');
    archBadge.textContent = visit.isArchived ? 'Arşivlendi' : 'Aktif';
    archCell.appendChild(archBadge);
    tr.appendChild(archCell);

    var actCell = document.createElement('td');
    actCell.style.whiteSpace = 'nowrap';

    var viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn btn-outline btn-sm';
    viewBtn.setAttribute('data-action', 'view');
    viewBtn.textContent = 'Detay';
    viewBtn.addEventListener('click', function () {
      window.KPYApp.Router.navigate('visits/' + visit.id);
    });
    actCell.appendChild(viewBtn);

    if (hasPermission('visits.manage') && !visit.isArchived) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-teal btn-sm';
      editBtn.style.marginLeft = '6px';
      editBtn.setAttribute('data-action', 'edit');
      editBtn.textContent = 'Düzenle';
      editBtn.addEventListener('click', function () {
        window.KPYApp.views.VisitForm.open(visit.id, function () { loadVisits(content); });
      });
      actCell.appendChild(editBtn);
    }

    if (hasPermission('visits.manage')) {
      var archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.className = 'btn ' + (visit.isArchived ? 'btn-outline' : 'btn-danger') + ' btn-sm';
      archBtn.style.marginLeft = '6px';
      archBtn.setAttribute('data-action', visit.isArchived ? 'restore' : 'archive');
      archBtn.textContent = visit.isArchived ? 'Geri Al' : 'Arşivle';
      archBtn.addEventListener('click', function () {
        doArchiveToggle(visit.id, visit.isArchived, content);
      });
      actCell.appendChild(archBtn);
    }

    tr.appendChild(actCell);
    return tr;
  }

  function doArchiveToggle(id, isArchived, content) {
    var repo = window.KPYApp.VisitsRepository;
    var call = isArchived ? repo.restore(id) : repo.archive(id);
    call.then(function (res) {
      if (res && res.ok) {
        loadVisits(content);
      } else {
        showToast((res && res.error) || 'İşlem başarısız.', 'danger');
      }
    }).catch(function () {
      showToast('Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function showToast(message, type) {
    var old = document.getElementById('visits-toast');
    if (old) old.remove();
    var toast = document.createElement('div');
    toast.id = 'visits-toast';
    toast.className = 'alert alert-' + (type || 'info');
    toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    toast.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9000;max-width:360px;';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(function () { if (toast.parentNode) toast.remove(); }, 3000);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Visits = { render: render };
})();
