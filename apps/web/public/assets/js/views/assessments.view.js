(function () {
  'use strict';

  var STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };
  var STATUS_BADGE = { draft: 'badge-gray', in_progress: 'badge-blue', completed: 'badge-green', approved: 'badge-teal', archived: 'badge-gray' };

  var STATUS_OPTIONS = [
    { value: '', label: 'Tüm Durumlar' },
    { value: 'draft', label: 'Taslak' },
    { value: 'in_progress', label: 'Devam Ediyor' },
    { value: 'completed', label: 'Tamamlandı' },
    { value: 'approved', label: 'Onaylandı' },
    { value: 'archived', label: 'Arşivlendi' },
  ];

  var state = {
    assessments: [],
    total: 0,
    limit: 50,
    companyId: '',
    templateId: '',
    assessmentStatus: '',
    includeArchived: false,
    loading: false,
    error: null,
    companyMap: {},
    templateMap: {},
  };

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function render() {
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'assessments-content';
      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);
      buildPage(content);
      loadLookups();
      loadAssessments(content);
    });
  }

  function loadLookups() {
    if (window.KPYApp.CompaniesRepository) {
      window.KPYApp.CompaniesRepository.list({ limit: 200 }).then(function (res) {
        var list = res && res.ok ? (res.items || res.companies) : null;
        if (Array.isArray(list)) {
          var map = {};
          list.forEach(function (c) { map[c.id] = c.companyName || c.companyCode || c.id; });
          state.companyMap = map;
          reRenderIfIdle();
        }
      }).catch(function () {});
    }
    if (window.KPYApp.AssessmentTemplatesRepository) {
      window.KPYApp.AssessmentTemplatesRepository.list({}).then(function (res) {
        if (res && res.ok && Array.isArray(res.items)) {
          var map = {};
          res.items.forEach(function (t) {
            map[t.id] = (t.templateName || t.templateCode || t.id) + (t.version ? ' v' + t.version : '');
          });
          state.templateMap = map;
          reRenderIfIdle();
        }
      }).catch(function () {});
    }
  }

  function reRenderIfIdle() {
    var content = document.getElementById('assessments-content');
    var area = document.getElementById('assessments-results');
    if (content && area && !state.loading) renderResults(content);
  }

  function buildPage(content) {
    content.innerHTML = '';
    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Değerlendirmeler';
    header.appendChild(h1);

    if (hasPermission('assessments.edit')) {
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-primary';
      addBtn.id = 'btn-add-assessment';
      addBtn.textContent = 'Yeni Değerlendirme';
      addBtn.addEventListener('click', function () {
        window.KPYApp.views.AssessmentForm.open(null, function () { loadAssessments(content); });
      });
      header.appendChild(addBtn);
    }

    content.appendChild(header);
    content.appendChild(buildFilters(content));

    var resultsArea = document.createElement('div');
    resultsArea.id = 'assessments-results';
    content.appendChild(resultsArea);
  }

  function buildFilters(content) {
    var card = document.createElement('div');
    card.className = 'card';
    card.style.marginBottom = '16px';
    var body = document.createElement('div');
    body.className = 'card-body';
    body.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;';

    body.appendChild(buildSelectGroup('Durum', 'assessments-status', STATUS_OPTIONS, state.assessmentStatus, function (val) {
      state.assessmentStatus = val; loadAssessments(content);
    }));

    if (hasPermission('assessments.edit')) {
      var archGroup = document.createElement('div');
      archGroup.style.cssText = 'display:flex;align-items:center;gap:6px;padding-bottom:3px;';
      var archCheck = document.createElement('input');
      archCheck.type = 'checkbox';
      archCheck.id = 'assessments-include-archived';
      archCheck.checked = state.includeArchived;
      archCheck.addEventListener('change', function () {
        state.includeArchived = this.checked; loadAssessments(content);
      });
      var archLabel = document.createElement('label');
      archLabel.htmlFor = 'assessments-include-archived';
      archLabel.setAttribute('for', 'assessments-include-archived');
      archLabel.textContent = 'Arşivlenenleri Göster';
      archLabel.style.cssText = 'font-size:13px;color:var(--gray-600);cursor:pointer;white-space:nowrap;';
      archGroup.appendChild(archCheck);
      archGroup.appendChild(archLabel);
      body.appendChild(archGroup);
    }

    card.appendChild(body);
    return card;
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

  function loadAssessments(content) {
    state.loading = true;
    state.error = null;
    renderResults(content);

    var filters = { limit: state.limit };
    if (state.companyId) filters.companyId = state.companyId;
    if (state.templateId) filters.templateId = state.templateId;
    if (state.assessmentStatus) filters.assessmentStatus = state.assessmentStatus;
    if (state.includeArchived) filters.includeArchived = 'true';

    window.KPYApp.AssessmentsRepository.list(filters).then(function (res) {
      if (res && res.ok) {
        state.assessments = res.items || [];
        state.total = typeof res.total === 'number' ? res.total : state.assessments.length;
        state.error = null;
      } else {
        state.assessments = [];
        state.error = (res && res.error) || 'Değerlendirmeler yüklenemedi.';
      }
      state.loading = false;
      renderResults(content);
    }).catch(function () {
      state.assessments = [];
      state.error = 'Sunucuya ulaşılamadı.';
      state.loading = false;
      renderResults(content);
    });
  }

  function companyLabel(id) { return state.companyMap[id] || id || '—'; }
  function templateLabel(id) { return state.templateMap[id] || id || '—'; }

  function renderResults(content) {
    var area = document.getElementById('assessments-results');
    if (!area) return;
    area.innerHTML = '';
    area.setAttribute('aria-busy', state.loading ? 'true' : 'false');

    if (state.loading) {
      var spinner = document.createElement('div');
      spinner.className = 'spinner';
      spinner.id = 'assessments-spinner';
      area.appendChild(spinner);
      return;
    }

    if (state.error) {
      var errEl = document.createElement('div');
      errEl.className = 'alert alert-danger';
      errEl.id = 'assessments-error';
      errEl.setAttribute('role', 'alert');
      errEl.textContent = state.error;
      area.appendChild(errEl);
      return;
    }

    if (!state.assessments.length) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.id = 'assessments-empty';
      var emptyP = document.createElement('p');
      emptyP.textContent = 'Değerlendirme bulunamadı.';
      empty.appendChild(emptyP);
      area.appendChild(empty);
      return;
    }

    var metaRow = document.createElement('div');
    metaRow.className = 'section-header';
    metaRow.style.marginBottom = '12px';
    var metaText = document.createElement('span');
    metaText.id = 'assessments-meta';
    metaText.textContent = state.total + ' değerlendirme';
    metaRow.appendChild(metaText);
    area.appendChild(metaRow);

    var tableCard = document.createElement('div');
    tableCard.className = 'card';
    var tableWrap = document.createElement('div');
    tableWrap.style.overflowX = 'auto';
    var table = document.createElement('table');
    table.className = 'data-table';
    table.id = 'assessments-table';

    var thead = document.createElement('thead');
    var hrow = document.createElement('tr');
    ['Firma', 'Şablon', 'Durum', 'Başlangıç', 'Arşiv', 'İşlemler'].forEach(function (col) {
      var th = document.createElement('th');
      th.textContent = col;
      hrow.appendChild(th);
    });
    thead.appendChild(hrow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    state.assessments.forEach(function (a) {
      tbody.appendChild(buildRow(a, content));
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    tableCard.appendChild(tableWrap);
    area.appendChild(tableCard);
  }

  function buildRow(a, content) {
    var tr = document.createElement('tr');
    tr.setAttribute('data-assessment-id', String(a.id));
    if (a.isArchived) tr.className = 'row-inactive';

    var companyCell = document.createElement('td');
    var companyLink = document.createElement('a');
    companyLink.href = '#/assessments/' + a.id;
    companyLink.textContent = companyLabel(a.companyId);
    companyLink.style.fontWeight = '600';
    companyLink.addEventListener('click', function (e) {
      e.preventDefault();
      window.KPYApp.Router.navigate('assessments/' + a.id);
    });
    companyCell.appendChild(companyLink);
    tr.appendChild(companyCell);

    var templateCell = document.createElement('td');
    templateCell.textContent = templateLabel(a.templateId);
    tr.appendChild(templateCell);

    var statusCell = document.createElement('td');
    var statusBadge = document.createElement('span');
    statusBadge.className = 'badge ' + (STATUS_BADGE[a.assessmentStatus] || 'badge-gray');
    statusBadge.textContent = STATUS_LABELS[a.assessmentStatus] || a.assessmentStatus || '';
    statusCell.appendChild(statusBadge);
    tr.appendChild(statusCell);

    var startCell = document.createElement('td');
    startCell.textContent = a.startedAt ? String(a.startedAt).slice(0, 10) : '—';
    tr.appendChild(startCell);

    var archCell = document.createElement('td');
    var archBadge = document.createElement('span');
    archBadge.className = 'badge ' + (a.isArchived ? 'badge-gray' : 'badge-green');
    archBadge.textContent = a.isArchived ? 'Arşivlendi' : 'Aktif';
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
      window.KPYApp.Router.navigate('assessments/' + a.id);
    });
    actCell.appendChild(viewBtn);

    if (hasPermission('assessments.edit') && !a.isArchived) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-teal btn-sm';
      editBtn.style.marginLeft = '6px';
      editBtn.setAttribute('data-action', 'edit');
      editBtn.textContent = 'Düzenle';
      editBtn.addEventListener('click', function () {
        window.KPYApp.views.AssessmentForm.open(a.id, function () { loadAssessments(content); });
      });
      actCell.appendChild(editBtn);
    }

    if (hasPermission('assessments.edit')) {
      var archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.className = 'btn ' + (a.isArchived ? 'btn-outline' : 'btn-danger') + ' btn-sm';
      archBtn.style.marginLeft = '6px';
      archBtn.setAttribute('data-action', a.isArchived ? 'restore' : 'archive');
      archBtn.textContent = a.isArchived ? 'Geri Al' : 'Arşivle';
      archBtn.addEventListener('click', function () {
        doArchiveToggle(a.id, a.isArchived, content);
      });
      actCell.appendChild(archBtn);
    }

    tr.appendChild(actCell);
    return tr;
  }

  function doArchiveToggle(id, isArchived, content) {
    var repo = window.KPYApp.AssessmentsRepository;
    var call = isArchived ? repo.restore(id) : repo.archive(id);
    call.then(function (res) {
      if (res && res.ok) {
        loadAssessments(content);
      } else {
        showToast((res && res.error) || 'İşlem başarısız.', 'danger');
      }
    }).catch(function () {
      showToast('Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function showToast(message, type) {
    var old = document.getElementById('assessments-toast');
    if (old) old.remove();
    var toast = document.createElement('div');
    toast.id = 'assessments-toast';
    toast.className = 'alert alert-' + (type || 'info');
    toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    toast.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9000;max-width:360px;';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(function () { if (toast.parentNode) toast.remove(); }, 3000);
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Assessments = { render: render };
})();
