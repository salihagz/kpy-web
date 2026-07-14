(function () {
  'use strict';

  var OWNERSHIP_LABELS = {
    private: 'Özel',
    public: 'Kamu',
    mixed: 'Karma',
    ngo: 'STK/Vakıf',
    other: 'Diğer',
  };

  function render(companyId) {
    window.KPYApp.views.Shell.render(function (main) {
      var content = document.createElement('div');
      content.id = 'company-detail-content';

      var footer = main.querySelector('.app-footer');
      main.insertBefore(content, footer);

      renderLoading(content);
      loadCompany(companyId, content);
    });
  }

  function renderLoading(content) {
    content.innerHTML = '';
    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = 'Firma Detayı';
    header.appendChild(h1);
    content.appendChild(header);

    content.setAttribute('aria-busy', 'true');
    var spinner = document.createElement('div');
    spinner.className = 'spinner';
    spinner.id = 'company-detail-spinner';
    content.appendChild(spinner);
  }

  function loadCompany(companyId, content) {
    window.KPYApp.CompaniesRepository.get(companyId).then(function (res) {
      if (res && res.ok && res.company) {
        renderDetail(res.company, content);
      } else {
        renderError(content, (res && res.error) || 'Firma bulunamadı.');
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
    h1.textContent = 'Firma Detayı';
    header.appendChild(h1);
    content.appendChild(header);

    var backBtn = buildBackButton();
    content.appendChild(backBtn);

    var errEl = document.createElement('div');
    errEl.className = 'alert alert-danger';
    errEl.id = 'company-detail-error';
    errEl.setAttribute('role', 'alert');
    errEl.textContent = message;
    content.appendChild(errEl);
  }

  function renderDetail(company, content) {
    content.innerHTML = '';
    content.setAttribute('aria-busy', 'false');

    var header = document.createElement('div');
    header.className = 'page-header';

    var titleWrap = document.createElement('div');
    var h1 = document.createElement('h1');
    h1.id = 'company-detail-name';
    h1.textContent = company.companyName || '';
    titleWrap.appendChild(h1);

    var codeLine = document.createElement('p');
    codeLine.style.cssText = 'margin:4px 0 0;font-size:14px;color:var(--gray-500);';
    var codeSpan = document.createElement('span');
    codeSpan.id = 'company-detail-code';
    codeSpan.textContent = company.companyCode || '';
    codeLine.appendChild(codeSpan);
    titleWrap.appendChild(codeLine);

    header.appendChild(titleWrap);

    var actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '8px';

    var backBtn = buildBackButton();
    actions.appendChild(backBtn);

    if (hasPermission('companies.manage') && !company.isArchived) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-teal';
      editBtn.id = 'btn-edit-company';
      editBtn.textContent = 'Düzenle';
      editBtn.addEventListener('click', function () {
        window.KPYApp.views.CompanyForm.open(company.id, function () {
          loadCompany(company.id, content);
        });
      });
      actions.appendChild(editBtn);
    }

    if (hasPermission('companies.archive')) {
      var archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.id = 'btn-archive-company';
      archBtn.className = 'btn ' + (company.isArchived ? 'btn-outline' : 'btn-danger');
      archBtn.textContent = company.isArchived ? 'Arşivden Çıkar' : 'Arşivle';
      archBtn.addEventListener('click', function () {
        doArchiveToggle(company.id, company.isArchived, content);
      });
      actions.appendChild(archBtn);
    }

    header.appendChild(actions);
    content.appendChild(header);

    var msgEl = document.createElement('div');
    msgEl.id = 'company-detail-msg';
    msgEl.className = 'hidden';
    content.appendChild(msgEl);

    if (company.isArchived) {
      var archBanner = document.createElement('div');
      archBanner.className = 'alert alert-warning';
      archBanner.textContent = 'Bu firma arşivlenmiştir.';
      content.appendChild(archBanner);
    }

    var card = document.createElement('div');
    card.className = 'card';
    card.style.marginBottom = '20px';

    var cardHeader = document.createElement('div');
    cardHeader.className = 'card-header';
    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Firma Bilgileri';
    cardHeader.appendChild(cardTitle);
    card.appendChild(cardHeader);

    var cardBody = document.createElement('div');
    cardBody.className = 'card-body';

    var grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;';

    var fields = [
      { label: 'Firma Kodu', value: company.companyCode },
      { label: 'Firma Adı', value: company.companyName },
      { label: 'Sektör', value: company.sector },
      { label: 'Alt Sektör', value: company.subSector },
      { label: 'Mülkiyet Türü', value: OWNERSHIP_LABELS[company.ownershipType] || company.ownershipType },
      { label: 'Çalışan Sayısı', value: company.employeeCount !== null && company.employeeCount !== undefined ? String(company.employeeCount) : null },
      { label: 'Ülke', value: company.country },
      { label: 'Şehir', value: company.city },
      { label: 'Durum', value: company.isArchived ? 'Arşivlendi' : 'Aktif' },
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

    if (company.website) {
      var webRow = document.createElement('div');
      webRow.style.marginTop = '16px';
      var webLbl = document.createElement('div');
      webLbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      webLbl.textContent = 'Web Sitesi';
      webRow.appendChild(webLbl);
      var webLink = document.createElement('a');
      webLink.href = company.website;
      webLink.target = '_blank';
      webLink.rel = 'noopener noreferrer';
      webLink.textContent = company.website;
      webLink.style.fontSize = '14px';
      webRow.appendChild(webLink);
      cardBody.appendChild(webRow);
    }

    if (company.notes) {
      var notesRow = document.createElement('div');
      notesRow.style.marginTop = '16px';
      var notesLbl = document.createElement('div');
      notesLbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      notesLbl.textContent = 'Notlar';
      notesRow.appendChild(notesLbl);
      var notesVal = document.createElement('p');
      notesVal.style.cssText = 'font-size:14px;color:var(--gray-700);white-space:pre-wrap;margin:0;';
      notesVal.textContent = company.notes;
      notesRow.appendChild(notesVal);
      cardBody.appendChild(notesRow);
    }

    card.appendChild(cardBody);
    content.appendChild(card);

    var metaCard = buildMetaCard(company);
    content.appendChild(metaCard);
  }

  function buildMetaCard(company) {
    var card = document.createElement('div');
    card.className = 'card';

    var cardHeader = document.createElement('div');
    cardHeader.className = 'card-header';
    var h3 = document.createElement('h3');
    h3.textContent = 'İzleme Bilgileri';
    cardHeader.appendChild(h3);
    card.appendChild(cardHeader);

    var body = document.createElement('div');
    body.className = 'card-body';

    var metaFields = [
      { label: 'Oluşturulma Tarihi', value: formatDate(company.createdAt) },
      { label: 'Son Güncelleme', value: formatDate(company.updatedAt) },
    ];

    if (company.isArchived && company.archivedAt) {
      metaFields.push({ label: 'Arşivlenme Tarihi', value: formatDate(company.archivedAt) });
    }

    var grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px;';

    metaFields.forEach(function (f) {
      var item = document.createElement('div');
      var lbl = document.createElement('div');
      lbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:4px;font-weight:600;';
      lbl.textContent = f.label;
      var val = document.createElement('div');
      val.style.cssText = 'font-size:13px;color:var(--gray-600);';
      val.textContent = f.value || '—';
      item.appendChild(lbl);
      item.appendChild(val);
      grid.appendChild(item);
    });

    body.appendChild(grid);
    card.appendChild(body);
    return card;
  }

  function doArchiveToggle(id, isArchived, content) {
    var repo = window.KPYApp.CompaniesRepository;
    var call = isArchived ? repo.restore(id) : repo.archive(id);
    call.then(function (res) {
      if (res && res.ok) {
        loadCompany(id, content);
      } else {
        showMsg(content, (res && res.error) || 'İşlem başarısız.', 'danger');
      }
    }).catch(function () {
      showMsg(content, 'Sunucuya ulaşılamadı.', 'danger');
    });
  }

  function showMsg(content, message, type) {
    var el = document.getElementById('company-detail-msg');
    if (!el) {
      el = document.createElement('div');
      el.id = 'company-detail-msg';
      if (content.firstChild) {
        content.insertBefore(el, content.firstChild.nextSibling);
      } else {
        content.appendChild(el);
      }
    }
    el.className = 'alert alert-' + (type || 'info');
    el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    el.textContent = message;
  }

  function buildBackButton() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline';
    btn.id = 'btn-back-companies';
    btn.textContent = '← Firmalar';
    btn.addEventListener('click', function () {
      window.KPYApp.Router.navigate('companies');
    });
    return btn;
  }

  function hasPermission(perm) {
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function formatDate(dateStr) {
    if (!dateStr) return null;
    try {
      var d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('tr-TR', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (_) {
      return dateStr;
    }
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.CompanyDetail = { render: render };
})();
