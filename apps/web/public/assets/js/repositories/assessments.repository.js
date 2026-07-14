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

  var AssessmentsRepository = {
    list: function (filters) {
      return api().get('/assessments' + buildQs(filters));
    },

    get: function (id) {
      return api().get('/assessments/' + encodeURIComponent(id));
    },

    create: function (input) {
      return api().post('/assessments', input);
    },

    update: function (id, input) {
      return api().put('/assessments/' + encodeURIComponent(id), input);
    },

    archive: function (id) {
      return api().post('/assessments/' + encodeURIComponent(id) + '/archive', {});
    },

    restore: function (id) {
      return api().post('/assessments/' + encodeURIComponent(id) + '/restore', {});
    },

    // ── Kriter skorları ──────────────────────────────────────────────────────
    listScores: function (assessmentId) {
      return api().get('/assessments/' + encodeURIComponent(assessmentId) + '/scores');
    },

    upsertScore: function (assessmentId, input) {
      return api().put('/assessments/' + encodeURIComponent(assessmentId) + '/scores', input);
    },

    deleteScore: function (assessmentId, criterionId) {
      return api().del('/assessments/' + encodeURIComponent(assessmentId) +
        '/scores/' + encodeURIComponent(criterionId));
    },

    // ── Özet (summary) ───────────────────────────────────────────────────────
    calculateSummary: function (assessmentId) {
      return api().post('/assessments/' + encodeURIComponent(assessmentId) + '/calculate-summary', {});
    },

    getSummary: function (assessmentId) {
      return api().get('/assessments/' + encodeURIComponent(assessmentId) + '/summary');
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.AssessmentsRepository = AssessmentsRepository;
})();
