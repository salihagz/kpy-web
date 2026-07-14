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

    var left = document.createElement('div');
    left.className = 'auth-left';
    left.innerHTML = '<div class="auth-logo-box"><img id="auth-logo" src="/assets/images/t-era-logo.jpg" alt="T-ERA Logo"><span class="auth-logo-fallback" id="auth-logo-fallback">T-ERA</span></div>';

    var sysName = document.createElement('div');
    sysName.className = 'auth-system-name';
    sysName.textContent = 'KPY Intelligence';
    left.appendChild(sysName);

    var sysSub = document.createElement('div');
    sysSub.className = 'auth-system-sub';
    sysSub.textContent = 'Güvenlik nedeniyle parolanızı değiştirmeniz gerekmektedir.';
    left.appendChild(sysSub);

    var infoBox = document.createElement('div');
    infoBox.style.cssText = 'background:rgba(0,180,200,.12);border:1px solid rgba(0,180,200,.25);border-radius:8px;padding:14px 16px;margin-top:auto;';
    var infoText = document.createElement('p');
    infoText.style.cssText = 'color:rgba(255,255,255,.85);font-size:13px;line-height:1.6;margin:0;';
    infoText.textContent = 'Hesabınız için geçici bir parola atanmıştır. Sisteme devam edebilmek için yeni parolanızı belirleyin.';
    infoBox.appendChild(infoText);
    left.appendChild(infoBox);

    var right = document.createElement('div');
    right.className = 'auth-right';

    var header = document.createElement('div');
    header.className = 'auth-app-header';
    var h2 = document.createElement('h2');
    h2.textContent = 'KPY Intelligence';
    var ver = document.createElement('span');
    ver.textContent = 'Parola Güncelleme';
    header.appendChild(h2);
    header.appendChild(ver);
    right.appendChild(header);

    var card = document.createElement('div');
    card.className = 'auth-card';

    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'Parolanızı Değiştirin';
    card.appendChild(cardTitle);

    var cardSub = document.createElement('p');
    cardSub.className = 'auth-card-sub';
    cardSub.textContent = 'Güvenliğiniz için geçici parolanızı değiştirmeden sisteme devam edemezsiniz.';
    card.appendChild(cardSub);

    card.appendChild(pwGroup('cp-current', 'Mevcut Geçici Parola', 'current-password', 'Size verilen geçici parola', null));
    card.appendChild(pwGroup('cp-new', 'Yeni Parola', 'new-password', 'En az 10 karakter, harf ve rakam', 'cp-new-toggle'));

    var hints = document.createElement('p');
    hints.className = 'password-hints';
    hints.textContent = 'En az 10 karakter • En az bir harf • En az bir rakam • Mevcut parola ile aynı olamaz';
    card.appendChild(hints);

    card.appendChild(pwGroup('cp-new2', 'Yeni Parola Tekrar', 'new-password', 'Yeni parolayı tekrar girin', null));

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-auth';
    btn.id = 'btn-change-password';
    btn.textContent = 'Parolayı Güncelle';
    card.appendChild(btn);

    var msg = document.createElement('div');
    msg.className = 'auth-message';
    msg.id = 'cp-message';
    card.appendChild(msg);

    var logoutDiv = document.createElement('div');
    logoutDiv.className = 'auth-logout-link';
    logoutDiv.appendChild(document.createTextNode('Farklı hesapla giriş yapmak için '));
    var logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.id = 'cp-logout-btn';
    logoutBtn.textContent = 'çıkış yapın';
    logoutDiv.appendChild(logoutBtn);
    card.appendChild(logoutDiv);

    right.appendChild(card);
    screen.appendChild(left);
    screen.appendChild(right);
    app.appendChild(screen);

    initLogoFallback();
    initPasswordToggle('cp-new-toggle', 'cp-new');
    initForm();
    initLogout();
  }

  function pwGroup(id, label, autocomplete, placeholder, toggleId) {
    var g = document.createElement('div');
    g.className = 'form-group';
    var lbl = document.createElement('label');
    lbl.setAttribute('for', id);
    lbl.textContent = label;
    var wrap = document.createElement('div');
    wrap.className = 'password-wrapper';
    var inp = document.createElement('input');
    inp.type = 'password';
    inp.id = id;
    inp.setAttribute('autocomplete', autocomplete);
    inp.placeholder = placeholder;
    wrap.appendChild(inp);
    if (toggleId) {
      var tbtn = document.createElement('button');
      tbtn.type = 'button';
      tbtn.className = 'toggle-password';
      tbtn.id = toggleId;
      tbtn.setAttribute('aria-label', 'Şifreyi göster');
      tbtn.innerHTML = EYE_OPEN;
      wrap.appendChild(tbtn);
    }
    g.appendChild(lbl);
    g.appendChild(wrap);
    return g;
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

  function initPasswordToggle(btnId, inputId) {
    var btn = document.getElementById(btnId);
    var inp = document.getElementById(inputId);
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
    var btn = document.getElementById('btn-change-password');
    if (!btn) return;
    var submitting = false;

    btn.addEventListener('click', function () {
      if (submitting) return;

      var current = (document.getElementById('cp-current') || {}).value || '';
      var newPw = (document.getElementById('cp-new') || {}).value || '';
      var newPw2 = (document.getElementById('cp-new2') || {}).value || '';
      var Dom = window.KPYApp.Dom;

      if (!current || !newPw || !newPw2) {
        Dom.showError('cp-message', 'Tüm alanları doldurun.');
        return;
      }

      Dom.hideMsg('cp-message');
      submitting = true;
      btn.disabled = true;
      btn.textContent = 'Güncelleniyor…';

      window.KPYApp.AuthRepository.changePassword({
        currentPassword: current,
        newPassword: newPw,
        newPasswordConfirmation: newPw2,
      }).then(function (res) {
        if (res && res.ok) {
          clearSensitiveFields();
          return window.KPYApp.AuthRepository.getCurrentUser().then(function (me) {
            if (me && me.ok && me.user) {
              window.KPYApp.State.set('currentUser', me.user);
              window.KPYApp.State.set('permissions', me.user.permissions || []);
              window.KPYApp.State.set('authStatus', 'authenticated');
            }
            window.KPYApp.Router.resetCurrentRoute();
            window.KPYApp.Router.navigate('dashboard');
          });
        }
        submitting = false;
        btn.disabled = false;
        btn.textContent = 'Parolayı Güncelle';
        Dom.showError('cp-message', (res && res.error) || 'Parola güncellenemedi.');
      }).catch(function () {
        submitting = false;
        btn.disabled = false;
        btn.textContent = 'Parolayı Güncelle';
        Dom.showError('cp-message', 'Bağlantı hatası. Lütfen tekrar deneyin.');
      });
    });
  }

  function initLogout() {
    var btn = document.getElementById('cp-logout-btn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      window.KPYApp.AuthRepository.logout().then(function () {
        window.KPYApp.State.set('currentUser', null);
        window.KPYApp.State.set('authStatus', 'unauthenticated');
        window.KPYApp.State.set('permissions', []);
        window.KPYApp.Router.resetCurrentRoute();
        window.KPYApp.Router.navigate('login');
      });
    });
  }

  function clearSensitiveFields() {
    ['cp-current', 'cp-new', 'cp-new2'].forEach(function (id) {
      var inp = document.getElementById(id);
      if (inp) inp.value = '';
    });
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.ChangePassword = { render: render };
})();
