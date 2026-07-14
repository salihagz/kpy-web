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

  var AssessmentTemplatesRepository = {
    list: function (filters) {
      return api().get('/assessment-templates' + buildQs(filters));
    },

    get: function (id) {
      return api().get('/assessment-templates/' + encodeURIComponent(id));
    },

    listDimensions: function (templateId, filters) {
      return api().get('/assessment-templates/' + encodeURIComponent(templateId) +
        '/dimensions' + buildQs(filters));
    },

    getDimension: function (id) {
      return api().get('/assessment-dimensions/' + encodeURIComponent(id));
    },

    listCriteria: function (dimensionId, filters) {
      return api().get('/assessment-dimensions/' + encodeURIComponent(dimensionId) +
        '/criteria' + buildQs(filters));
    },

    getCriterion: function (id) {
      return api().get('/assessment-criteria/' + encodeURIComponent(id));
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.AssessmentTemplatesRepository = AssessmentTemplatesRepository;
})();
