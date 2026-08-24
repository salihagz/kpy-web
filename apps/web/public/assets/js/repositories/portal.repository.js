(function () {
  'use strict';

  // Firma portalı repository'si (Faz D). Firma kullanıcısı YALNIZ kendi verisini çeker;
  // endpoint firma parametresi kabul etmez (izolasyon backend'de company_id ile sağlanır).

  function api() { return window.KPYApp.ApiClient; }

  var PortalRepository = {
    // GET /portal/overview — kendi firmasının özeti + onaylı AI raporu.
    getOverview: function () {
      return api().get('/portal/overview');
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.PortalRepository = PortalRepository;
})();
