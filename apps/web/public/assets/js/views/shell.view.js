(function () {
  'use strict';

  var ROLE_LABELS = { admin: 'Yönetici', field_expert: 'Saha Uzmanı', viewer: 'Görüntüleyici' };

  var NAV_ITEMS = [
    {
      id: 'portal',
      label: 'Portalım',
      permission: 'portal.view',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    },
    {
      id: 'dashboard',
      label: 'Dashboard',
      permission: 'assessments.view',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>',
    },
    {
      id: 'companies',
      label: 'Firmalar',
      permission: 'companies.view',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    },
    {
      id: 'visits',
      label: 'Ziyaretler',
      permission: 'visits.view',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    },
    {
      id: 'assessments',
      label: 'Değerlendirmeler',
      permission: 'assessments.view',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    },
    {
      id: 'users',
      label: 'Kullanıcı Yönetimi',
      permission: 'users.manage',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    },
  ];

  function hasPermission(perm) {
    if (!perm) return true;
    var perms = window.KPYApp.State.get('permissions') || [];
    return perms.indexOf(perm) !== -1;
  }

  function render(contentFn) {
    var app = document.getElementById('app');
    if (!app) return;

    var user = window.KPYApp.State.get('currentUser');
    var role = (user && user.role) || '';
    var roleLabel = ROLE_LABELS[role] || role;
    var displayName = (user && (user.fullName || user.username)) || '';

    var shell = document.createElement('div');
    shell.className = 'app-shell';

    var sidebar = buildSidebar(displayName, roleLabel);
    var topbar = buildTopbar(displayName, roleLabel);
    var main = document.createElement('main');
    main.id = 'main';

    var footer = document.createElement('div');
    footer.className = 'app-footer';
    footer.textContent = 'KPY Intelligence Web';

    main.appendChild(footer);

    shell.appendChild(sidebar);
    shell.appendChild(topbar);
    shell.appendChild(main);

    app.innerHTML = '';
    app.appendChild(shell);

    if (contentFn) contentFn(main);
    highlightNav(window.KPYApp.State.get('currentRoute'));

    initSidebarNav();
    initLogout();
    initLogoFallback();
    initTheme();
  }

  var MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/></svg>';
  var SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

  function currentTheme() {
    var root = document.documentElement;
    if (root && root.getAttribute && root.getAttribute('data-theme')) return root.getAttribute('data-theme');
    try { if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark'; } catch (e) {}
    return 'light';
  }

  function applyTheme(theme) {
    var root = document.documentElement;
    if (root && root.setAttribute) root.setAttribute('data-theme', theme);
    var btn = document.getElementById('theme-toggle');
    if (btn) btn.innerHTML = (theme === 'dark') ? SUN_ICON : MOON_ICON;
  }

  function initTheme() {
    var saved = null;
    try { if (typeof localStorage !== 'undefined') saved = localStorage.getItem('kpy-theme'); } catch (e) {}
    applyTheme(saved || currentTheme());
    var btn = document.getElementById('theme-toggle');
    if (!btn || !btn.addEventListener) return;
    btn.addEventListener('click', function () {
      var next = (currentTheme() === 'dark') ? 'light' : 'dark';
      applyTheme(next);
      try { if (typeof localStorage !== 'undefined') localStorage.setItem('kpy-theme', next); } catch (e) {}
    });
  }

  function buildSidebar(displayName, roleLabel) {
    var sidebar = document.createElement('aside');
    sidebar.id = 'sidebar';

    var brand = document.createElement('div');
    brand.id = 'sidebar-brand';
    brand.innerHTML = '<div class="tera-logo-box"><img id="sidebar-logo-img" src="/assets/images/t-era-logo.jpg" alt="T-ERA Logo"><span class="tera-logo-fallback" id="sidebar-logo-fallback" style="display:none">T-ERA</span></div>';

    var brandTitle = document.createElement('div');
    brandTitle.className = 'brand-title';
    brandTitle.textContent = 'KPY Intelligence';
    brand.appendChild(brandTitle);

    var brandSub = document.createElement('div');
    brandSub.className = 'brand-subtitle';
    brandSub.textContent = 'Kurumsal Performans Sistemi';
    brand.appendChild(brandSub);

    sidebar.appendChild(brand);

    var nav = document.createElement('nav');
    nav.id = 'sidebar-nav';
    nav.setAttribute('aria-label', 'Ana Navigasyon');

    NAV_ITEMS.forEach(function (item) {
      if (!hasPermission(item.permission)) return;
      var link = document.createElement('a');
      link.className = 'nav-link';
      link.href = '#/' + item.id;
      link.setAttribute('data-hash', item.id);
      link.setAttribute('role', 'menuitem');

      var icon = document.createElement('span');
      icon.className = 'nav-icon';
      icon.innerHTML = item.svg;
      icon.querySelector('svg').setAttribute('aria-hidden', 'true');

      var label = document.createElement('span');
      label.className = 'nav-label';
      label.textContent = item.label;

      link.appendChild(icon);
      link.appendChild(label);
      nav.appendChild(link);
    });

    sidebar.appendChild(nav);

    var sidebarFooter = document.createElement('div');
    sidebarFooter.id = 'sidebar-footer';

    var userInfo = document.createElement('div');
    userInfo.className = 'sidebar-footer-user';
    var nameEl = document.createElement('strong');
    nameEl.textContent = displayName;
    userInfo.appendChild(nameEl);
    var roleEl = document.createTextNode(roleLabel);
    userInfo.appendChild(roleEl);
    sidebarFooter.appendChild(userInfo);

    sidebar.appendChild(sidebarFooter);
    return sidebar;
  }

  function buildTopbar(displayName, roleLabel) {
    var topbar = document.createElement('header');
    topbar.id = 'topbar';

    var left = document.createElement('div');
    left.className = 'topbar-left';

    var titleEl = document.createElement('span');
    titleEl.className = 'topbar-title';
    titleEl.textContent = 'KPY Intelligence';
    left.appendChild(titleEl);

    var right = document.createElement('div');
    right.className = 'topbar-right';

    var themeBtn = document.createElement('button');
    themeBtn.type = 'button';
    themeBtn.id = 'theme-toggle';
    themeBtn.setAttribute('aria-label', 'Açık/koyu tema değiştir');
    themeBtn.title = 'Tema değiştir';
    right.appendChild(themeBtn);

    var chip = document.createElement('span');
    chip.className = 'topbar-user-chip';
    chip.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
    var nameSpan = document.createElement('span');
    nameSpan.textContent = displayName;
    chip.appendChild(nameSpan);
    if (roleLabel) {
      var sep = document.createTextNode(' — ');
      chip.appendChild(sep);
      var roleBadge = document.createElement('span');
      roleBadge.className = 'role-badge';
      roleBadge.textContent = roleLabel;
      chip.appendChild(roleBadge);
    }
    right.appendChild(chip);

    var logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-outline btn-sm';
    logoutBtn.id = 'btn-logout';
    logoutBtn.textContent = 'Çıkış Yap';
    right.appendChild(logoutBtn);

    topbar.appendChild(left);
    topbar.appendChild(right);
    return topbar;
  }

  function initSidebarNav() {
    var nav = document.getElementById('sidebar-nav');
    if (!nav) return;
    nav.addEventListener('click', function (e) {
      var link = e.target.closest('.nav-link');
      if (!link) return;
      e.preventDefault();
      var hash = link.getAttribute('data-hash');
      if (hash) window.KPYApp.Router.navigate(hash);
    });
  }

  function initLogout() {
    var btn = document.getElementById('btn-logout');
    if (!btn) return;
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = 'Çıkış yapılıyor…';
      window.KPYApp.AuthRepository.logout().then(function () {
        window.KPYApp.State.set('currentUser', null);
        window.KPYApp.State.set('authStatus', 'unauthenticated');
        window.KPYApp.State.set('permissions', []);
        window.KPYApp.Router.resetCurrentRoute();
        window.KPYApp.Router.navigate('login');
      }).catch(function () {
        window.KPYApp.State.set('currentUser', null);
        window.KPYApp.State.set('authStatus', 'unauthenticated');
        window.KPYApp.Router.resetCurrentRoute();
        window.KPYApp.Router.navigate('login');
      });
    });
  }

  function initLogoFallback() {
    var img = document.getElementById('sidebar-logo-img');
    var fb = document.getElementById('sidebar-logo-fallback');
    if (!img || !fb) return;
    img.addEventListener('error', function () {
      img.style.display = 'none';
      fb.style.display = 'block';
    });
    if (img.complete && !img.naturalWidth) img.dispatchEvent(new Event('error'));
  }

  function highlightNav(hash) {
    document.querySelectorAll('.nav-link').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-hash') === hash);
    });
  }

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.views = window.KPYApp.views || {};
  window.KPYApp.views.Shell = {
    render: render,
    highlightNav: highlightNav,
  };
})();
