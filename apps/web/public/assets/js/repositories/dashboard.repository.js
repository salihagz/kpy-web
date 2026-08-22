(function () {
  'use strict';

  // Yönetici portföy kokpiti repository'si (Faz C).
  // Mevcut repository konvansiyonuna uyar: IIFE + window.KPYApp.ApiClient delegasyonu.
  // CSRF, timeout ve hata zarfı MERKEZÎ ApiClient tarafından yönetilir.

  function api() { return window.KPYApp.ApiClient; }

  var DashboardRepository = {
    // GET /dashboard/portfolio — tek çağrıda portföy özeti.
    getPortfolio: function () {
      return api().get('/dashboard/portfolio');
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.DashboardRepository = DashboardRepository;
})();
