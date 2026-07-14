(function () {
  'use strict';

  var TYPE_LABELS = { onsite: 'Yerinde', remote: 'Uzaktan', hybrid: 'Hibrit', follow_up: 'Takip' };
  var STATUS_LABELS = { planned: 'Planlandı', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', cancelled: 'İptal' };
  var A_STATUS_LABELS = { draft: 'Taslak', in_progress: 'Devam Ediyor', completed: 'Tamamlandı', approved: 'Onaylandı', archived: 'Arşivlendi' };

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function render(visitId) {
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'visit-detail-content';
      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);
      renderLoading(content);
      loadVisit(visitId, content);
    });
  }

  function renderLoading(content) {
    content.innerHTML = '';
    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Ziyaret Detayı';
    header.appendChild(h1);
    content.appendChild(header);
    content.setAttribute('aria-busy', 'true');
    var spinner = document.createElement('div');
    spinner.className = 'spinner';
    spinner.id = 'visit-detail-spinner';
    content.appendChild(spinner);
  }

  function loadVisit(visitId, content) {
    window.KPYApp.VisitsRepository.get(visitId).then(function (res) {
      if (res && res.ok && res.visit) {
        renderDetail(res.visit, content);
        loadAssessments(res.visit.id, content);
      } else {
        renderError(content, (res && res.error) || 'Ziyaret bulunamadı.');
      }
    }).catch(function () {
      renderError(content, 'Sunucuya ulaşılamadı.');
    });
  }

  function renderError(content, message) {
    content.innerHTML = '';
    content.setAttribute('aria-busy', 'false');
    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Ziyaret Detayı';
    header.appendChild(h1);
    content.appendChild(header);
    content.appendChild(buildBackButton());
    var errEl = document.createElement('div');
    errEl.className = 'alert alert-danger';
    errEl.id = 'visit-detail-error';
    errEl.setAttribute('role', 'alert');
    errEl.textContent = message;
    content.appendChild(errEl);
  }

  function renderDetail(visit, content) {
    content.innerHTML = '';
    content.setAttribute('aria-busy', 'false');

    var header = document.createElement('div');
    header.className = 'page-header';

    var titleWrap = document.createElement('div');
    var h1 = document.createElement('h1');
    h1.id = 'visit-detail-title';
    h1.textContent = 'Ziyaret — ' + (visit.visitDate || '');
    titleWrap.appendChild(h1);
    header.appendChild(titleWrap);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;';
    actions.appendChild(buildBackButton());

    if (hasPermission('visits.manage') && !visit.isArchived) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-teal';
      editBtn.id = 'btn-edit-visit';
      editBtn.textContent = 'Düzenle';
      editBtn.addEventListener('click', function () {
        window.KPYApp.views.VisitForm.open(visit.id, function () { loadVisit(visit.id, content); });
      });
      actions.appendChild(editBtn);
    }

    header.appendChild(actions);
    content.appendChild(header);

    if (visit.isArchived) {
      var archBanner = document.createElement('div');
      archBanner.className = 'alert alert-warning';
      archBanner.textContent = 'Bu ziyaret arşivlenmiştir.';
      content.appendChild(archBanner);
    }

    var card = document.createElement('div');
    card.className = 'card';
    card.style.marginBottom = '20px';
    var cardHeader = document.createElement('div');
    cardHeader.className = 'card-header';
    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Ziyaret Bilgileri';
    cardHeader.appendChild(cardTitle);
    card.appendChild(cardHeader);

    var cardBody = document.createElement('div');
    cardBody.className = 'card-body';
    var grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;';

    var fields = [
      { label: 'Firma Kimliği', value: visit.companyId },
      { label: 'Ziyaret Tarihi', value: visit.visitDate },
      { label: 'Tür', value: TYPE_LABELS[visit.visitType] || visit.visitType },
      { label: 'Durum', value: STATUS_LABELS[visit.visitStatus] || visit.visitStatus },
      { label: 'Sorumlu Kullanıcı', value: visit.leadUserId },
      { label: 'Arşiv Durumu', value: visit.isArchived ? 'Arşivlendi' : 'Aktif' },
    ];
    fields.forEach(function (f) {
      if (f.value === null || f.value === undefined || f.value === '') return;
      var item = document.createElement('div');
      var lbl = document.createElement('div');
      lbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      lbl.textContent = f.label;
      item.appendChild(lbl);
      var val = document.createElement('div');
      val.style.cssText = 'font-size:14px;color:var(--gray-800);font-weight:500;';
      val.textContent = f.value;
      item.appendChild(val);
      grid.appendChild(item);
    });
    cardBody.appendChild(grid);

    if (visit.notes) {
      var notesRow = document.createElement('div');
      notesRow.style.marginTop = '16px';
      var notesLbl = document.createElement('div');
      notesLbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      notesLbl.textContent = 'Notlar';
      notesRow.appendChild(notesLbl);
      var notesVal = document.createElement('p');
      notesVal.style.cssText = 'font-size:14px;color:var(--gray-700);white-space:pre-wrap;margin:0;';
      notesVal.textContent = visit.notes;
      notesRow.appendChild(notesVal);
      cardBody.appendChild(notesRow);
    }

    card.appendChild(cardBody);
    content.appendChild(card);

    var assessCard = document.createElement('div');
    assessCard.className = 'card';
    assessCard.id = 'visit-assessments-card';
    var ah = document.createElement('div');
    ah.className = 'card-header';
    var ahTitle = document.createElement('h3');
    ahTitle.textContent = 'İlgili Değerlendirmeler';
    ah.appendChild(ahTitle);
    assessCard.appendChild(ah);
    var ab = document.createElement('div');
    ab.className = 'card-body';
    ab.id = 'visit-assessments-body';
    ab.setAttribute('aria-busy', 'true');
    var loadingP = document.createElement('p');
    loadingP.textContent = 'Yükleniyor…';
    ab.appendChild(loadingP);
    assessCard.appendChild(ab);
    content.appendChild(assessCard);
  }

  function loadAssessments(visitId, content) {
    if (!window.KPYApp.AssessmentsRepository) return;
    window.KPYApp.AssessmentsRepository.list({ visitId: visitId, limit: 100 }).then(function (res) {
      renderAssessments(res && res.ok ? (res.items || []) : []);
    }).catch(function () {
      renderAssessments([]);
    });
  }

  function renderAssessments(items) {
    var body = document.getElementById('visit-assessments-body');
    if (!body) return;
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');

    if (!items.length) {
      var empty = document.createElement('p');
      empty.id = 'visit-assessments-empty';
      empty.style.cssText = 'color:var(--gray-500);margin:0;';
      empty.textContent = 'Bu ziyarete bağlı değerlendirme yok.';
      body.appendChild(empty);
      return;
    }

    var list = document.createElement('ul');
    list.style.cssText = 'list-style:none;margin:0;padding:0;';
    items.forEach(function (a) {
      var li = document.createElement('li');
      li.style.cssText = 'padding:8px 0;border-bottom:1px solid var(--gray-100);';
      var link = document.createElement('a');
      link.href = '#/assessments/' + a.id;
      link.textContent = (A_STATUS_LABELS[a.assessmentStatus] || a.assessmentStatus || 'Değerlendirme');
      link.addEventListener('click', function (e) {
        e.preventDefault();
        window.KPYApp.Router.navigate('assessments/' + a.id);
      });
      li.appendChild(link);
      list.appendChild(li);
    });
    body.appendChild(list);
  }

  function buildBackButton() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline';
    btn.id = 'btn-back-visits';
    btn.textContent = '← Ziyaretler';
    btn.addEventListener('click', function () {
      window.KPYApp.Router.navigate('visits');
    });
    return btn;
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.VisitDetail = { render: render };
})();
