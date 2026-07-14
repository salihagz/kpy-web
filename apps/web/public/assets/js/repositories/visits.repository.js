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

  var VisitsRepository = {
    list: function (filters) {
      return api().get('/visits' + buildQs(filters));
    },

    get: function (id) {
      return api().get('/visits/' + encodeURIComponent(id));
    },

    create: function (input) {
      return api().post('/visits', input);
    },

    update: function (id, input) {
      return api().put('/visits/' + encodeURIComponent(id), input);
    },

    archive: function (id) {
      return api().post('/visits/' + encodeURIComponent(id) + '/archive', {});
    },

    restore: function (id) {
      return api().post('/visits/' + encodeURIComponent(id) + '/restore', {});
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.VisitsRepository = VisitsRepository;
})();
