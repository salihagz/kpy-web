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

  // Gerçek API `GET /companies` yanıtı `{ ok, items, total, limit, offset }` döner.
  // Bazı görünümler geçmişte `res.companies` bekliyordu. Tek noktadan normalize edip
  // hem `items` hem `companies` alias'ını garantileriz; böylece tüm tüketiciler
  // (companies/visits/assessments view'ları, form'lar, dashboard) tutarlı çalışır.
  function normalizeList(res) {
    if (!res || typeof res !== 'object') return res;
    if (Array.isArray(res.items) && !Array.isArray(res.companies)) {
      res.companies = res.items;
    } else if (Array.isArray(res.companies) && !Array.isArray(res.items)) {
      res.items = res.companies;
    }
    return res;
  }

  var CompaniesRepository = {
    list: function (filters) {
      return api().get('/companies' + buildQs(filters)).then(normalizeList);
    },

    get: function (id) {
      return api().get('/companies/' + encodeURIComponent(id));
    },

    create: function (input) {
      return api().post('/companies', input);
    },

    update: function (id, input) {
      return api().put('/companies/' + encodeURIComponent(id), input);
    },

    archive: function (id) {
      return api().post('/companies/' + encodeURIComponent(id) + '/archive', {});
    },

    restore: function (id) {
      return api().post('/companies/' + encodeURIComponent(id) + '/restore', {});
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.CompaniesRepository = CompaniesRepository;
})();
