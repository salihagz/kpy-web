(function () {
  'use strict';

  // Açık uçlu değerlendirme yanıtları repository'si. Merkezî ApiClient (CSRF/timeout) delege.
  function api() { return window.KPYApp.ApiClient; }

  var OpenEndedRepository = {
    list: function (assessmentId) {
      return api().get('/assessments/' + encodeURIComponent(assessmentId) + '/open-ended-answers');
    },
    // Yalnız {answers:[{questionId,answerText}]} gönderilir.
    save: function (assessmentId, answers) {
      return api().put('/assessments/' + encodeURIComponent(assessmentId) + '/open-ended-answers', { answers: answers });
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.OpenEndedRepository = OpenEndedRepository;
})();
