(function () {
  'use strict';

  var w = window;

  var _routes = {};
  var _currentRoute = null;
  var _navigating = false;

  function register(hash, handler) {
    _routes[hash] = handler;
  }

  function currentHash() {
    return (w.location.hash || '').replace(/^#\/?/, '') || 'dashboard';
  }

  function navigate(hash) {
    if (_navigating) return;
    w.location.hash = hash;
  }

  function dispatch() {
    var route = currentHash();

    if (_navigating || route === _currentRoute) return;
    _navigating = true;

    var State = w.KPYApp && w.KPYApp.State;
    var authStatus = State ? State.get('authStatus') : 'unknown';
    var user = State ? State.get('currentUser') : null;
    var mustChangePassword = user && user.mustChangePassword;
    var requiresFirstAdmin = State ? State.get('requiresFirstAdmin') : false;

    var targetRoute = route;

    if (requiresFirstAdmin) {
      if (route !== 'setup') targetRoute = 'setup';
    } else if (authStatus === 'unauthenticated') {
      if (route !== 'login') targetRoute = 'login';
    } else if (authStatus === 'authenticated') {
      if (mustChangePassword) {
        if (route !== 'change-password') targetRoute = 'change-password';
      } else if (route === 'setup' || route === 'login' || route === 'change-password') {
        // Firma kullanıcısının anasayfası portal; diğerleri dashboard.
        targetRoute = (user && user.role === 'company_user') ? 'portal' : 'dashboard';
      }
    } else {
      _navigating = false;
      return;
    }

    if (targetRoute !== route) {
      _navigating = false;
      Router.navigate(targetRoute);
      return;
    }

    _currentRoute = route;
    if (State) State.set('currentRoute', route);

    var handler = _routes[targetRoute];
    if (!handler) {
      var slashIdx = targetRoute.lastIndexOf('/');
      while (!handler && slashIdx > 0) {
        handler = _routes[targetRoute.substring(0, slashIdx)];
        slashIdx = targetRoute.lastIndexOf('/', slashIdx - 1);
      }
    }
    handler = handler || _routes['404'];
    _navigating = false;
    if (handler) handler();
  }

  function highlightNav(hash) {
    document.querySelectorAll('.nav-link').forEach(function (el) {
      el.classList.toggle('active', el.dataset.hash === hash);
    });
  }

  function resetCurrentRoute() {
    _currentRoute = null;
  }

  var Router = {
    register: register,
    navigate: navigate,
    dispatch: dispatch,
    currentHash: currentHash,
    highlightNav: highlightNav,
    resetCurrentRoute: resetCurrentRoute,
  };

  w.KPYApp = w.KPYApp || {};
  w.KPYApp.Router = Router;
})();
