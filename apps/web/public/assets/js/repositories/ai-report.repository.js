(function () {
  'use strict';

  // AI değerlendirme raporu repository'si (WEB-10C1).
  // Mevcut repository konvansiyonuna uyar: IIFE + window.KPYApp.ApiClient delegasyonu.
  // CSRF, timeout ve hata zarfı MERKEZÎ ApiClient tarafından yönetilir (burada tekrar edilmez).
  //
  // GÜVENLİK: Bu istemci sağlayıcıya ait hiçbir gizli bilgiyi (API key, model adı,
  // timeout, maxTokens, system prompt, input/comparison snapshot) GÖNDERMEZ ve
  // frontend'den doğrudan Anthropic API'sine ÇAĞRI YAPMAZ; yalnız kendi backend'imize gider.

  function api() { return window.KPYApp.ApiClient; }

  // AI rapor üretimi Claude nedeniyle 30s'yi aşabilir. YALNIZ generate isteğinde daha
  // uzun istemci-tarafı timeout kullanılır; diğer istekler global varsayılanı korur.
  // Bu değer istek gövdesine/backend'e GÖNDERİLMEZ; sadece istemci iptal süresidir.
  var GENERATE_TIMEOUT_MS = 240000;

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

  var AiReportRepository = {
    // POST /assessments/:id/ai-reports — yalnız güvenli, sabit gövde gönderilir.
    // Uzun timeout YALNIZ üçüncü argüman (request options) ile geçer; gövdeye girmez.
    generate: function (assessmentId) {
      return api().post(
        '/assessments/' + encodeURIComponent(assessmentId) + '/ai-reports',
        { provider: 'anthropic', promptVersion: 'kpy-report-v1' },
        { timeoutMs: GENERATE_TIMEOUT_MS }
      );
    },

    // GET /assessments/:id/ai-reports?limit=&offset=
    list: function (assessmentId, options) {
      var o = options || {};
      var qs = buildQs({ limit: o.limit, offset: o.offset });
      return api().get('/assessments/' + encodeURIComponent(assessmentId) + '/ai-reports' + qs);
    },

    // GET /assessments/:id/ai-reports/latest — rapor yoksa backend 404 döner;
    // çağıran taraf bunu "henüz rapor yok" boş durumu olarak yorumlayabilir.
    getLatest: function (assessmentId) {
      return api().get('/assessments/' + encodeURIComponent(assessmentId) + '/ai-reports/latest');
    },

    // GET /assessments/:id/ai-reports/:reportId
    getById: function (assessmentId, reportId) {
      return api().get(
        '/assessments/' + encodeURIComponent(assessmentId) +
        '/ai-reports/' + encodeURIComponent(reportId)
      );
    },

    // PUT /assessments/:id/ai-reports/:reportId — yalnız {output} gönderilir (WEB-10C2).
    // Durum/sürüm/güven düzeyi/üreten-onaylayan/anahtar/model gibi gizli veya türetilmiş
    // alanlar gövdeye KONMAZ; backend bunları kendisi yönetir.
    update: function (assessmentId, reportId, output) {
      return api().put(
        '/assessments/' + encodeURIComponent(assessmentId) +
        '/ai-reports/' + encodeURIComponent(reportId),
        { output: output }
      );
    },

    // POST /assessments/:id/ai-reports/:reportId/approve — boş, güvenli gövde.
    approve: function (assessmentId, reportId) {
      return api().post(
        '/assessments/' + encodeURIComponent(assessmentId) +
        '/ai-reports/' + encodeURIComponent(reportId) + '/approve',
        {}
      );
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.AiReportRepository = AiReportRepository;
})();
