(function () {
  'use strict';

  var EYE_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  function render() {
    var app = document.getElementById('app');
    if (!app) return;

    app.innerHTML = '';

    var screen = document.createElement('div');
    screen.className = 'auth-screen';

    var left = buildLeft();
    var right = buildRight();

    screen.appendChild(left);
    screen.appendChild(right);
    app.appendChild(screen);

    initLogoFallback();
    initPasswordToggle();
    initForm();
  }

  function buildLeft() {
    var left = document.createElement('div');
    left.className = 'auth-left';
    left.innerHTML = '<div class="auth-logo-box"><img id="auth-logo" src="/assets/images/t-era-logo.jpg" alt="T-ERA Logo"><span class="auth-logo-fallback" id="auth-logo-fallback">T-ERA</span></div>';

    var sysName = document.createElement('div');
    sysName.className = 'auth-system-name';
    sysName.textContent = 'KPY Intelligence';
    left.appendChild(sysName);

    var sysSub = document.createElement('div');
    sysSub.className = 'auth-system-sub';
    sysSub.textContent = 'Kurumsal Performans Kıyaslama\nve Karar Destek Sistemi';
    left.appendChild(sysSub);

    var features = document.createElement('div');
    features.className = 'auth-features';
    features.innerHTML = [
      '<div class="auth-feature-item"><div class="auth-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div><div class="auth-feature-text"><strong>Güvenli Web Erişimi</strong><span>HttpOnly cookie ile koruma</span></div></div>',
      '<div class="auth-feature-item"><div class="auth-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></div><div class="auth-feature-text"><strong>Açıklanabilir Karar Desteği</strong><span>8 boyut, 40 soru, 22 tutarsızlık kuralı</span></div></div>',
      '<div class="auth-feature-item"><div class="auth-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg></div><div class="auth-feature-text"><strong>Rol Tabanlı Yetkilendirme</strong><span>Yönetici, Saha Uzmanı, Görüntüleyici</span></div></div>',
    ].join('');
    left.appendChild(features);

    var badge = document.createElement('span');
    badge.className = 'auth-web-badge';
    badge.textContent = 'Web Sürümü';
    left.appendChild(badge);

    return left;
  }

  function buildRight() {
    var right = document.createElement('div');
    right.className = 'auth-right';

    var header = document.createElement('div');
    header.className = 'auth-app-header';
    var h2 = document.createElement('h2');
    h2.textContent = 'KPY Intelligence';
    var ver = document.createElement('span');
    ver.textContent = 'Web Sürümü';
    header.appendChild(h2);
    header.appendChild(ver);
    right.appendChild(header);

    var card = document.createElement('div');
    card.className = 'auth-card';

    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Sisteme Giriş';
    card.appendChild(cardTitle);

    var userGroup = document.createElement('div');
    userGroup.className = 'form-group';
    var userLabel = document.createElement('label');
    userLabel.setAttribute('for', 'login-username');
    userLabel.textContent = 'Kullanıcı Adı';
    var userInp = document.createElement('input');
    userInp.type = 'text';
    userInp.id = 'login-username';
    userInp.setAttribute('autocomplete', 'username');
    userInp.setAttribute('autocorrect', 'off');
    userInp.setAttribute('spellcheck', 'false');
    userInp.placeholder = 'Kullanıcı adınızı girin';
    userGroup.appendChild(userLabel);
    userGroup.appendChild(userInp);
    card.appendChild(userGroup);

    var pwGroup = document.createElement('div');
    pwGroup.className = 'form-group';
    var pwLabel = document.createElement('label');
    pwLabel.setAttribute('for', 'login-password');
    pwLabel.textContent = 'Şifre';
    var pwWrap = document.createElement('div');
    pwWrap.className = 'password-wrapper';
    var pwInp = document.createElement('input');
    pwInp.type = 'password';
    pwInp.id = 'login-password';
    pwInp.setAttribute('autocomplete', 'current-password');
    pwInp.placeholder = 'Şifrenizi girin';
    var toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'toggle-password';
    toggleBtn.id = 'login-pw-toggle';
    toggleBtn.setAttribute('aria-label', 'Şifreyi göster');
    toggleBtn.innerHTML = EYE_OPEN;
    pwWrap.appendChild(pwInp);
    pwWrap.appendChild(toggleBtn);
    pwGroup.appendChild(pwLabel);
    pwGroup.appendChild(pwWrap);
    card.appendChild(pwGroup);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-auth';
    btn.id = 'btn-login';
    btn.textContent = 'Giriş Yap';
    card.appendChild(btn);

    var msg = document.createElement('div');
    msg.className = 'auth-message';
    msg.id = 'login-message';
    card.appendChild(msg);

    right.appendChild(card);
    return right;
  }

  function initLogoFallback() {
    var img = document.getElementById('auth-logo');
    var fb = document.getElementById('auth-logo-fallback');
    if (!img || !fb) return;
    img.addEventListener('error', function () {
      img.style.display = 'none';
      fb.style.display = 'block';
    });
    if (img.complete && !img.naturalWidth) img.dispatchEvent(new Event('error'));
  }

  function initPasswordToggle() {
    var btn = document.getElementById('login-pw-toggle');
    var inp = document.getElementById('login-password');
    if (!btn || !inp) return;
    var visible = false;
    btn.addEventListener('click', function () {
      visible = !visible;
      inp.type = visible ? 'text' : 'password';
      btn.innerHTML = visible ? EYE_CLOSE : EYE_OPEN;
      btn.setAttribute('aria-label', visible ? 'Şifreyi gizle' : 'Şifreyi göster');
    });
  }

  function initForm() {
    var btn = document.getElementById('btn-login');
    var pwInp = document.getElementById('login-password');
    if (!btn) return;
    var submitting = false;

    function doLogin() {
      if (submitting) return;

      var username = (document.getElementById('login-username') || {}).value || '';
      var password = (pwInp || {}).value || '';
      var Dom = window.KPYApp.Dom;

      if (!username.trim() || !password) {
        Dom.showError('login-message', 'Kullanıcı adı ve şifre gereklidir.');
        return;
      }

      Dom.hideMsg('login-message');
      submitting = true;
      btn.disabled = true;
      btn.textContent = 'Giriş yapılıyor…';

      window.KPYApp.AuthRepository.login({
        username: username.trim(),
        password: password,
      }).then(function (res) {
        if (res && res.ok) {
          clearSensitiveFields();
          window.KPYApp.State.set('currentUser', res.user);
          window.KPYApp.State.set('authStatus', 'authenticated');
          if (res.requiresPasswordChange || (res.user && res.user.mustChangePassword)) {
            var u = window.KPYApp.State.get('currentUser');
            if (u) u.mustChangePassword = true;
            window.KPYApp.Router.resetCurrentRoute();
            window.KPYApp.Router.navigate('change-password');
          } else {
            return window.KPYApp.AuthRepository.getCurrentUser().then(function (me) {
              if (me && me.ok && me.user) {
                window.KPYApp.State.set('currentUser', me.user);
                window.KPYApp.State.set('permissions', me.user.permissions || []);
              }
              window.KPYApp.Router.resetCurrentRoute();
              window.KPYApp.Router.navigate('dashboard');
            });
          }
        } else {
          submitting = false;
          btn.disabled = false;
          btn.textContent = 'Giriş Yap';
          var errMsg = (res && res.error) || 'Giriş yapılamadı. Lütfen bilgilerinizi kontrol edin.';
          Dom.showError('login-message', errMsg);
        }
      }).catch(function () {
        submitting = false;
        btn.disabled = false;
        btn.textContent = 'Giriş Yap';
        Dom.showError('login-message', 'Bağlantı hatası. Lütfen tekrar deneyin.');
      });
    }

    btn.addEventListener('click', doLogin);
    if (pwInp) {
      pwInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') doLogin();
      });
    }
  }

  function clearSensitiveFields() {
    var inp = document.getElementById('login-password');
    if (inp) inp.value = '';
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Login = { render: render };
})();
