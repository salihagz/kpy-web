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
    sysSub.textContent = 'Kurumsal Performans Kıyaslama ve Karar Destek Sistemi';
    left.appendChild(sysSub);

    var features = document.createElement('div');
    features.className = 'auth-features';
    features.innerHTML = [
      '<div class="auth-feature-item"><div class="auth-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div><div class="auth-feature-text"><strong>Güvenli Web Erişimi</strong><span>HttpOnly session cookie ile oturum yönetimi</span></div></div>',
      '<div class="auth-feature-item"><div class="auth-feature-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg></div><div class="auth-feature-text"><strong>Rol Tabanlı Yetkilendirme</strong><span>Yönetici, Saha Uzmanı, Görüntüleyici</span></div></div>',
    ].join('');
    left.appendChild(features);

    var badge = document.createElement('span');
    badge.className = 'auth-web-badge';
    badge.textContent = 'Web Sürümü';
    left.appendChild(badge);

    var right = document.createElement('div');
    right.className = 'auth-right';

    var header = document.createElement('div');
    header.className = 'auth-app-header';
    var h2 = document.createElement('h2');
    h2.textContent = 'KPY Intelligence';
    var ver = document.createElement('span');
    ver.textContent = 'İlk Kurulum';
    header.appendChild(h2);
    header.appendChild(ver);
    right.appendChild(header);

    var card = document.createElement('div');
    card.className = 'auth-card';

    var cardTitle = document.createElement('h3');
    cardTitle.textContent = 'İlk Yönetici Hesabını Oluştur';
    card.appendChild(cardTitle);

    var cardSub = document.createElement('p');
    cardSub.className = 'auth-card-sub';
    cardSub.textContent = 'Sistemi ilk kez kullanıyorsunuz. Yönetici hesabınızı oluşturun.';
    card.appendChild(cardSub);

    card.appendChild(formGroup('setup-fullname', 'Ad Soyad', 'text', 'off', 'Adınızı ve soyadınızı girin'));
    card.appendChild(formGroup('setup-username', 'Kullanıcı Adı', 'text', 'off', 'Harf, rakam, nokta, tire, alt çizgi'));
    card.appendChild(passwordGroup('setup-password', 'Şifre', 'new-password', 'En az 10 karakter, harf ve rakam', 'setup-pw-toggle'));

    var hints = document.createElement('p');
    hints.className = 'password-hints';
    hints.textContent = 'En az 10 karakter • En az bir harf • En az bir rakam';
    card.appendChild(hints);

    card.appendChild(passwordGroup('setup-password2', 'Şifre Tekrar', 'new-password', 'Şifreyi tekrar girin', null));

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-auth';
    btn.id = 'btn-create-admin';
    btn.textContent = 'Yönetici Hesabını Oluştur';
    card.appendChild(btn);

    var msg = document.createElement('div');
    msg.className = 'auth-message';
    msg.id = 'setup-message';
    card.appendChild(msg);

    right.appendChild(card);
    screen.appendChild(left);
    screen.appendChild(right);
    app.appendChild(screen);

    initLogoFallback();
    initPasswordToggle('setup-pw-toggle', 'setup-password');
    initForm();
  }

  function formGroup(id, label, type, autocomplete, placeholder) {
    var g = document.createElement('div');
    g.className = 'form-group';
    var lbl = document.createElement('label');
    lbl.setAttribute('for', id);
    lbl.textContent = label;
    var inp = document.createElement('input');
    inp.type = type;
    inp.id = id;
    inp.setAttribute('autocomplete', autocomplete);
    inp.setAttribute('autocorrect', 'off');
    inp.setAttribute('spellcheck', 'false');
    inp.placeholder = placeholder;
    g.appendChild(lbl);
    g.appendChild(inp);
    return g;
  }

  function passwordGroup(id, label, autocomplete, placeholder, toggleId) {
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
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toggle-password';
      btn.id = toggleId;
      btn.setAttribute('aria-label', 'Şifreyi göster');
      btn.innerHTML = EYE_OPEN;
      wrap.appendChild(btn);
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
    var btn = document.getElementById('btn-create-admin');
    if (!btn) return;
    var submitting = false;

    btn.addEventListener('click', function () {
      if (submitting) return;

      var fullName = (document.getElementById('setup-fullname') || {}).value || '';
      var username = (document.getElementById('setup-username') || {}).value || '';
      var password = (document.getElementById('setup-password') || {}).value || '';
      var password2 = (document.getElementById('setup-password2') || {}).value || '';

      var Dom = window.KPYApp.Dom;

      if (!fullName.trim() || !username.trim() || !password || !password2) {
        Dom.showError('setup-message', 'Tüm alanları doldurun.');
        return;
      }
      if (password !== password2) {
        Dom.showError('setup-message', 'Şifre ve tekrarı eşleşmiyor.');
        return;
      }

      Dom.hideMsg('setup-message');
      submitting = true;
      btn.disabled = true;
      btn.textContent = 'Oluşturuluyor…';

      window.KPYApp.AuthRepository.createFirstAdmin({
        username: username.trim().toLowerCase(),
        fullName: fullName.trim(),
        password: password,
        passwordConfirmation: password2,
      }).then(function (res) {
        if (res && res.ok) {
          clearSensitiveFields();
          return window.KPYApp.AuthRepository.getCurrentUser().then(function (me) {
            if (me && me.ok && me.user) {
              window.KPYApp.State.set('currentUser', me.user);
              window.KPYApp.State.set('permissions', me.user.permissions || []);
              window.KPYApp.State.set('authStatus', 'authenticated');
              window.KPYApp.State.set('requiresFirstAdmin', false);
              window.KPYApp.Router.resetCurrentRoute();
              window.KPYApp.Router.navigate('dashboard');
            }
          });
        }
        submitting = false;
        btn.disabled = false;
        btn.textContent = 'Yönetici Hesabını Oluştur';
        Dom.showError('setup-message', (res && res.error) || 'Hesap oluşturulamadı.');
      }).catch(function () {
        submitting = false;
        btn.disabled = false;
        btn.textContent = 'Yönetici Hesabını Oluştur';
        Dom.showError('setup-message', 'Bağlantı hatası. Lütfen tekrar deneyin.');
      });
    });
  }

  function clearSensitiveFields() {
    ['setup-password', 'setup-password2'].forEach(function (id) {
      var inp = document.getElementById(id);
      if (inp) inp.value = '';
    });
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Bootstrap = { render: render };
})();
