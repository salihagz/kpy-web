(function () {
  'use strict';

  function showRecovery(message) {
    var app = document.getElementById('app');
    if (!app) return;

    app.innerHTML = '';

    var screen = document.createElement('div');
    screen.className = 'error-screen';

    var icon = document.createElement('div');
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.5" width="56" height="56"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
    screen.appendChild(icon);

    var h2 = document.createElement('h2');
    h2.textContent = 'Sunucuya Ulaşılamıyor';
    screen.appendChild(h2);

    var p = document.createElement('p');
    p.textContent = message || 'API sunucusuna bağlanılamadı. Lütfen ağ bağlantınızı ve sunucu durumunu kontrol edin.';
    screen.appendChild(p);

    var retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-primary';
    retryBtn.id = 'btn-retry';
    retryBtn.textContent = 'Tekrar Dene';
    retryBtn.addEventListener('click', function () {
      retryBtn.disabled = true;
      retryBtn.textContent = 'Deneniyor…';
      start();
    });
    screen.appendChild(retryBtn);

    app.appendChild(screen);
  }

  function hideInitialLoading() {
    var loader = document.getElementById('initial-loading');
    if (loader) loader.style.display = 'none';
  }

  // Firma portal kullanıcısı mı? Admin ekranlarından portala yönlendirmek için.
  function isCompanyUser() {
    var u = window.KPYApp.State.get('currentUser');
    return !!(u && u.role === 'company_user');
  }
  // Admin route'una giren firma kullanıcısını portala yollar (true = yönlendirildi).
  function redirectCompanyUser() {
    if (isCompanyUser()) { window.KPYApp.Router.navigate('portal'); return true; }
    return false;
  }

  function registerRoutes() {
    var R = window.KPYApp.Router;
    var V = window.KPYApp.views;

    R.register('setup', function () { V.Bootstrap.render(); });
    R.register('login', function () { V.Login.render(); });
    R.register('change-password', function () { V.ChangePassword.render(); });

    // Firma portalı (yalnız company_user). Diğer roller dashboard'a yönlendirilir.
    R.register('portal', function () {
      if (!isCompanyUser()) { window.KPYApp.Router.navigate('dashboard'); return; }
      V.Portal.render();
    });

    // Firma raporu yazdırma görünümü (yalnız company_user; #app'e doğrudan render).
    R.register('portal-report-print', function () {
      if (!isCompanyUser()) { window.KPYApp.Router.navigate('dashboard'); return; }
      V.PortalReportPrint.render();
    });

    R.register('dashboard', function () {
      if (redirectCompanyUser()) return;
      V.Dashboard.render();
    });

    R.register('companies', function () {
      if (redirectCompanyUser()) return;
      var hash = R.currentHash();
      var parts = hash.split('/');
      if (parts.length >= 2 && parts[1]) {
        V.CompanyDetail.render(parts[1]);
      } else {
        V.Companies.render();
      }
    });

    R.register('visits', function () {
      if (redirectCompanyUser()) return;
      var hash = R.currentHash();
      var parts = hash.split('/');
      if (parts.length >= 2 && parts[1]) {
        V.VisitDetail.render(parts[1]);
      } else {
        V.Visits.render();
      }
    });

    R.register('assessments', function () {
      if (redirectCompanyUser()) return;
      var hash = R.currentHash();
      var parts = hash.split('/');
      // Yazdırma alt yolu: assessments/:aid/ai-reports/:rid/print
      if (parts.length >= 5 && parts[2] === 'ai-reports' && parts[4] === 'print' &&
        V.AssessmentAiReportPrint && typeof V.AssessmentAiReportPrint.render === 'function') {
        V.AssessmentAiReportPrint.render(parts[1], parts[3]);
      } else if (parts.length >= 2 && parts[1]) {
        V.AssessmentDetail.render(parts[1]);
      } else {
        V.Assessments.render();
      }
    });

    R.register('users', function () {
      if (redirectCompanyUser()) return;
      V.Users.render();
    });

    R.register('404', function () {
      if (isCompanyUser()) { V.Portal.render(); return; }
      V.Dashboard.render();
    });
  }

  function buildPlaceholder(title, desc, svgStr) {
    var wrapper = document.createElement('div');

    var header = document.createElement('div');
    header.className = 'page-header';
    var h1 = document.createElement('h1');
    h1.textContent = title;
    header.appendChild(h1);
    wrapper.appendChild(header);

    var card = document.createElement('div');
    card.className = 'card';

    var body = document.createElement('div');
    body.className = 'card-body placeholder-view';

    var iconBox = document.createElement('div');
    iconBox.className = 'placeholder-icon';
    iconBox.innerHTML = svgStr;
    body.appendChild(iconBox);

    var h3 = document.createElement('h3');
    h3.style.cssText = 'color:var(--gray-600);margin-bottom:8px;';
    h3.textContent = title;
    body.appendChild(h3);

    var p = document.createElement('p');
    p.style.cssText = 'color:var(--gray-400);font-size:13px;';
    p.textContent = desc;
    body.appendChild(p);

    card.appendChild(body);
    wrapper.appendChild(card);
    return wrapper;
  }

  function start() {
    var loading = document.getElementById('initial-loading');
    if (loading) {
      loading.style.display = 'flex';
    } else {
      var app = document.getElementById('app');
      if (app) {
        var loader = document.createElement('div');
        loader.className = 'app-loading';
        loader.id = 'initial-loading';
        loader.innerHTML = '<img src="/assets/images/t-era-logo.jpg" alt="T-ERA Logo" class="tera-logo"><div class="loading-spinner" aria-hidden="true"></div><p>Yükleniyor…</p>';
        app.innerHTML = '';
        app.appendChild(loader);
      }
    }

    // CSRF token'ı erkenden al — setup/login POST'ları için hazır olmalı.
    // Başarısız olsa bile devam et; unsafe isteklerde 403 alınırsa client bir kez yeniler.
    window.KPYApp.ApiClient.fetchCsrfToken();

    window.KPYApp.ApiClient.get('/health').then(function (healthRes) {
      if (!healthRes || !healthRes.ok) {
        hideInitialLoading();
        showRecovery('API sunucusuna bağlanılamadı.');
        return;
      }

      return window.KPYApp.AuthRepository.getBootstrapStatus().then(function (bootstrapRes) {
        if (!bootstrapRes) {
          hideInitialLoading();
          showRecovery('Bootstrap durumu alınamadı.');
          return;
        }

        if (bootstrapRes.requiresFirstAdmin) {
          window.KPYApp.State.set('requiresFirstAdmin', true);
          window.KPYApp.State.set('authStatus', 'unauthenticated');
          hideInitialLoading();
          registerRoutes();
          window.addEventListener('hashchange', function () { window.KPYApp.Router.dispatch(); });
          window.KPYApp.Router.navigate('setup');
          window.KPYApp.Router.dispatch();
          return;
        }

        window.KPYApp.State.set('requiresFirstAdmin', false);

        if (bootstrapRes.authenticated) {
          return window.KPYApp.AuthRepository.getCurrentUser().then(function (meRes) {
            if (meRes && meRes.ok && meRes.user) {
              window.KPYApp.State.set('currentUser', meRes.user);
              window.KPYApp.State.set('permissions', meRes.user.permissions || []);
              window.KPYApp.State.set('authStatus', 'authenticated');
            } else {
              window.KPYApp.State.set('authStatus', 'unauthenticated');
            }
            hideInitialLoading();
            registerRoutes();
            window.addEventListener('hashchange', function () { window.KPYApp.Router.dispatch(); });
            window.KPYApp.Router.dispatch();
          });
        }

        window.KPYApp.State.set('authStatus', 'unauthenticated');
        hideInitialLoading();
        registerRoutes();
        window.addEventListener('hashchange', function () { window.KPYApp.Router.dispatch(); });
        window.KPYApp.Router.dispatch();
      });
    }).catch(function () {
      hideInitialLoading();
      showRecovery('Sunucuya ulaşılamıyor. Lütfen bağlantınızı kontrol edin.');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
