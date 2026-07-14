(function () {
  'use strict';

  var _state = {
    currentUser: null,
    permissions: [],
    authStatus: 'unknown',
    currentRoute: null,
    loading: false,
  };

  var _listeners = [];

  var State = {
    get: function (key) { return _state[key]; },
    set: function (key, value) {
      _state[key] = value;
      _listeners.forEach(function (fn) { try { fn(key, value); } catch (e) {} });
    },
    getAll: function () {
      return {
        currentUser: _state.currentUser,
        permissions: _state.permissions,
        authStatus: _state.authStatus,
        currentRoute: _state.currentRoute,
        loading: _state.loading,
      };
    },
    subscribe: function (fn) {
      _listeners.push(fn);
      return function () {
        var idx = _listeners.indexOf(fn);
        if (idx > -1) _listeners.splice(idx, 1);
      };
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.State = State;
})();
