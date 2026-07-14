(function () {
  'use strict';

  function api() { return window.KPYApp.ApiClient; }

  var AuthRepository = {
    getBootstrapStatus: function () {
      return api().get('/auth/bootstrap');
    },

    createFirstAdmin: function (input) {
      return api().post('/auth/bootstrap', {
        username: input.username,
        fullName: input.fullName,
        password: input.password,
        passwordConfirmation: input.passwordConfirmation,
      });
    },

    login: function (input) {
      return api().post('/auth/login', {
        username: input.username,
        password: input.password,
      });
    },

    logout: function () {
      return api().post('/auth/logout', {});
    },

    getCurrentUser: function () {
      return api().get('/auth/me');
    },

    checkPermission: function (permission) {
      return api().get('/auth/permission/' + encodeURIComponent(permission));
    },

    changePassword: function (input) {
      return api().post('/auth/change-password', {
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        newPasswordConfirmation: input.newPasswordConfirmation,
      });
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.AuthRepository = AuthRepository;
})();
