(function () {
  'use strict';

  function api() { return window.KPYApp.ApiClient; }

  function buildQs(filters) {
    var params = new URLSearchParams();
    Object.keys(filters || {}).forEach(function (k) {
      var v = filters[k];
      if (v !== undefined && v !== null && v !== '') {
        params.append(k, String(v));
      }
    });
    var qs = params.toString();
    return qs ? '?' + qs : '';
  }

  var UsersRepository = {
    list: function (filters) {
      return api().get('/users' + buildQs(filters));
    },

    create: function (input) {
      var body = {
        username: input.username,
        fullName: input.fullName,
        password: input.password,
        passwordConfirmation: input.passwordConfirmation,
        role: input.role,
      };
      // Firma kullanıcısı için firma bağı (yalnız company_user'da anlamlı).
      if (input.companyId) body.companyId = input.companyId;
      return api().post('/users', body);
    },

    updateRole: function (id, role) {
      return api().patch('/users/' + encodeURIComponent(id) + '/role', { role: role });
    },

    setActive: function (id, isActive) {
      return api().patch('/users/' + encodeURIComponent(id) + '/active', { isActive: isActive });
    },

    resetPassword: function (id, input) {
      return api().post('/users/' + encodeURIComponent(id) + '/reset-password', {
        temporaryPassword: input.temporaryPassword,
        temporaryPasswordConfirmation: input.temporaryPasswordConfirmation,
      });
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.UsersRepository = UsersRepository;
})();
