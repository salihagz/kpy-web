'use strict';

const rateLimit = require('express-rate-limit');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// 429 yanıtı — teknik detay, IP veya internal key sızdırmaz.
function rateLimitHandler(req, res /* , next, options */) {
  res.status(429).json({
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin.',
    },
  });
}

function createLimiter({ windowMs, limit, skip }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    // Anahtar üretimi IP tabanlı (express-rate-limit varsayılanı). Yanıtta asla dönülmez.
    handler: rateLimitHandler,
    ...(skip ? { skip } : {}),
  });
}

// Üç limiter grubu üretir. Her limiter kendi (bellek) store'una sahiptir; testlerde
// yeni bir app örneği oluşturmak limiterları sıfırlar (deterministik test).
//
// config:
//   windowMinutes, generalMax, authMax, mutationMax
function createRateLimiters(config = {}) {
  const windowMs = (config.windowMinutes || 15) * 60 * 1000;

  return {
    // Genel: tüm /api/v1 istekleri. Health (liveness probe) throttle edilmez.
    // Not: limiter '/api/v1' altına mount edildiğinde req.path strip edilir; bu yüzden
    // tam yolu içeren req.originalUrl kontrol edilir.
    general: createLimiter({
      windowMs,
      limit: config.generalMax || 300,
      skip: (req) => (req.originalUrl || req.url || '').startsWith('/api/v1/health'),
    }),
    // Auth: yalnız unsafe method'lar (POST). GET bootstrap gibi safe istekler sayılmaz.
    auth: createLimiter({
      windowMs,
      limit: config.authMax || 10,
      skip: (req) => SAFE_METHODS.has(req.method),
    }),
    // Admin mutasyon: yalnız unsafe method'lar (users/companies yazma işlemleri).
    mutation: createLimiter({
      windowMs,
      limit: config.mutationMax || 100,
      skip: (req) => SAFE_METHODS.has(req.method),
    }),
  };
}

module.exports = { createRateLimiters, createLimiter, rateLimitHandler };
