'use strict';

const crypto = require('node:crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const HEADER = 'x-csrf-token';

// Session'a bağlı senkronize-token (synchronizer token) deseni.
// Token cryptographically secure üretilir, session'da saklanır ve unsafe
// method'larda X-CSRF-Token header'ı ile timing-safe karşılaştırılır.

function generateToken(tokenBytes) {
  return crypto.randomBytes(tokenBytes || 32).toString('hex');
}

// Session'da CSRF token yoksa üretip yazar; mevcut token'ı döndürür.
// Session yoksa null döner (çağıran tarafın ele alması gerekir).
function ensureToken(req, tokenBytes) {
  if (!req.session) return null;
  if (!req.session.csrfToken) {
    req.session.csrfToken = generateToken(tokenBytes);
  }
  return req.session.csrfToken;
}

// Login/bootstrap/change-password sonrası session regenerate edilince eski token
// kaybolur; bu yardımcı yeni session'a taze bir token yazar.
function rotateToken(req, tokenBytes) {
  if (!req.session) return null;
  req.session.csrfToken = generateToken(tokenBytes);
  return req.session.csrfToken;
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || b.length === 0) {
    return false;
  }
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  try {
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

function isBypassed(reqPath, bypassPrefixes) {
  for (const p of bypassPrefixes) {
    if (reqPath === p || reqPath.startsWith(p)) return true;
  }
  return false;
}

// Unsafe method'lar için CSRF doğrulaması yapan middleware üretir.
// - Safe method'lar (GET/HEAD/OPTIONS) her zaman bypass edilir.
// - bypassPrefixes içindeki path'ler (health, csrf-token endpoint) bypass edilir.
// - Token yok / yanlış ise teknik detay sızdırmadan 403 döner.
function createCsrfProtection({ bypassPrefixes = [] } = {}) {
  return function csrfProtection(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    if (isBypassed(req.path, bypassPrefixes)) return next();

    const sessionToken = req.session && req.session.csrfToken;
    const headerToken = req.get(HEADER);

    if (!safeEqual(headerToken || '', sessionToken || '')) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'CSRF_TOKEN_INVALID',
          message: 'Güvenlik doğrulaması başarısız. Sayfayı yenileyip tekrar deneyin.',
        },
      });
    }

    return next();
  };
}

module.exports = {
  createCsrfProtection,
  ensureToken,
  rotateToken,
  generateToken,
  SAFE_METHODS,
  HEADER,
};
