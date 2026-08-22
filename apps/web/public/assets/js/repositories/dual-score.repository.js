(function () {
  'use strict';

  // Çift skor (5+100 / olgunluk / tamamlanma / kıyaslama) repository'si.
  function api() { return window.KPYApp.ApiClient; }

  var DualScoreRepository = {
    get: function (assessmentId) {
      return api().get('/assessments/' + encodeURIComponent(assessmentId) + '/dual-score');
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.DualScoreRepository = DualScoreRepository;
})();
