(function () {
  'use strict';

  var BASE = '/api/v1';
  var TIMEOUT_MS = 30000;
  var CSRF_HEADER = 'X-CSRF-Token';
  var UNSAFE_METHODS = { POST: true, PUT: true, PATCH: true, DELETE: true };

  // CSRF token YALNIZCA bellekte tutulur; tarayıcı kalıcı/oturum depolama alanlarına
  // asla yazılmaz ve konsola asla loglanmaz.
  var _csrfToken = null;

  function isJsonResponse(res) {
    var ct = res.headers.get('content-type') || '';
    return ct.indexOf('application/json') !== -1;
  }

  function networkError() {
    return { ok: false, error: 'Sunucuya ulaşılamıyor. Lütfen bağlantınızı kontrol edin.' };
  }

  function timeoutError() {
    return { ok: false, error: 'İstek zaman aşımına uğradı. Lütfen tekrar deneyin.' };
  }

  function unexpectedError() {
    return { ok: false, error: 'Sunucu beklenmedik bir yanıt döndürdü.' };
  }

  function csrfError() {
    return { ok: false, error: 'Güvenlik doğrulaması başarısız. Lütfen sayfayı yenileyin.' };
  }

  function handle401() {
    if (window.KPYApp && window.KPYApp.State) {
      window.KPYApp.State.set('currentUser', null);
      window.KPYApp.State.set('authStatus', 'unauthenticated');
    }
  }

  // GET /security/csrf-token → belleğe yazar. Başarısızsa token'ı olduğu gibi bırakır.
  function fetchCsrfToken() {
    return fetch(BASE + '/security/csrf-token', {
      method: 'GET',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    }).then(function (res) {
      if (!res || !isJsonResponse(res)) return false;
      return res.json().then(function (data) {
        if (data && data.success && data.data && data.data.csrfToken) {
          _csrfToken = data.data.csrfToken;
          return true;
        }
        return false;
      }).catch(function () { return false; });
    }).catch(function () { return false; });
  }

  function isCsrfRejection(status, data) {
    return status === 403 && data && data.error && data.error.code === 'CSRF_TOKEN_INVALID';
  }

  function request(path, options, _isRetry) {
    options = options || {};
    var method = options.method || 'GET';
    // Per-request timeout (opsiyonel). Belirtilmezse global varsayılan korunur.
    // Yalnız çağıran açıkça uzun bir işlem (ör. AI rapor üretimi) için artırabilir.
    // timeoutMs istek gövdesine/başlığına KONMAZ; yalnız istemci tarafı iptal süresidir.
    var timeoutMs = (typeof options.timeoutMs === 'number' && isFinite(options.timeoutMs) && options.timeoutMs > 0)
      ? options.timeoutMs
      : TIMEOUT_MS;
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);

    var headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    // Unsafe method'lara bellekteki CSRF token'ı ekle (varsa).
    if (UNSAFE_METHODS[method] && _csrfToken) {
      headers[CSRF_HEADER] = _csrfToken;
    }

    var fetchOptions = {
      method: method,
      credentials: 'include',
      signal: controller.signal,
      headers: headers,
    };
    if (options.body !== undefined) {
      fetchOptions.body = options.body;
    }

    return fetch(BASE + path, fetchOptions).then(function (res) {
      clearTimeout(timer);

      if (res.status === 204) return { ok: true };

      if (!isJsonResponse(res)) {
        return unexpectedError();
      }

      return res.json().then(function (data) {
        // CSRF 403: token'ı bir kez yenile ve isteği tam olarak bir kez tekrar et.
        if (isCsrfRejection(res.status, data) && !_isRetry) {
          return fetchCsrfToken().then(function () {
            return request(path, options, true);
          });
        }
        if (isCsrfRejection(res.status, data)) {
          return csrfError();
        }
        if (res.status === 401) handle401();
        return data;
      });
    }).catch(function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') return timeoutError();
      return networkError();
    });
  }

  var ApiClient = {
    request: request,
    // Uygulama açılışında ve login/logout sonrası çağrılabilir.
    fetchCsrfToken: fetchCsrfToken,
    refreshCsrfToken: fetchCsrfToken,
    hasCsrfToken: function () { return _csrfToken !== null; },
    get: function (path, options) {
      return request(path, Object.assign({}, options, { method: 'GET' }));
    },
    post: function (path, body, options) {
      return request(path, Object.assign({}, options, { method: 'POST', body: JSON.stringify(body) }));
    },
    put: function (path, body, options) {
      return request(path, Object.assign({}, options, { method: 'PUT', body: JSON.stringify(body) }));
    },
    patch: function (path, body, options) {
      return request(path, Object.assign({}, options, { method: 'PATCH', body: JSON.stringify(body) }));
    },
    del: function (path, options) {
      return request(path, Object.assign({}, options, { method: 'DELETE' }));
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.ApiClient = ApiClient;
})();
