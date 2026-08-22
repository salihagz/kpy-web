(function () {
  'use strict';

  // AI Uzman Analizi repository'si. Merkezî ApiClient (CSRF/timeout) delege.
  // GÜVENLİK: gövdede YALNIZ {analysisType, userInstruction?} gönderilir. Gizli/türetilmiş
  // alanlar (sağlayıcı gizli anahtarı, model adı, sistem talimatı, girdi anlık kopyası,
  // durum, istek sahibi) istemciden ASLA gönderilmez; bunları backend belirler.
  function api() { return window.KPYApp.ApiClient; }
  function base(assessmentId) { return '/assessments/' + encodeURIComponent(assessmentId) + '/expert-analyses'; }

  var ExpertAnalysisRepository = {
    list: function (assessmentId) {
      return api().get(base(assessmentId));
    },
    get: function (assessmentId, runId) {
      return api().get(base(assessmentId) + '/' + encodeURIComponent(runId));
    },
    // Uzun sürebilir → daha geniş timeout.
    create: function (assessmentId, analysisType, userInstruction) {
      var body = { analysisType: analysisType };
      if (userInstruction && String(userInstruction).trim().length > 0) {
        body.userInstruction = String(userInstruction);
      }
      return api().post(base(assessmentId), body, { timeoutMs: 240000 });
    },
    createReport: function (assessmentId, runId) {
      return api().post(base(assessmentId) + '/' + encodeURIComponent(runId) + '/create-report', {}, { timeoutMs: 60000 });
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.ExpertAnalysisRepository = ExpertAnalysisRepository;
})();
