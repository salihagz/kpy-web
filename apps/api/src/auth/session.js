'use strict';

const session = require('express-session');

const MIN_SECRET_LENGTH = 32;
const SESSION_TABLE = 'user_sessions';

// Ortama göre session store üretir.
//   storeType 'postgres' → connect-pg-simple (kalıcı, production için)
//   storeType 'memory'   → express-session MemoryStore (dev/test)
// Tablo migration (005_sessions.sql) ile oluşturulduğu için createTableIfMissing kapalıdır.
function createSessionStore({ storeType = 'memory', pgPool = null, ttlMinutes = 480 } = {}) {
  if (storeType === 'postgres') {
    if (!pgPool) {
      throw new Error('PostgreSQL session store için bir pg pool gereklidir.');
    }
    const PgStore = require('connect-pg-simple')(session);
    return new PgStore({
      pool: pgPool,
      tableName: SESSION_TABLE,
      createTableIfMissing: false,
      // Süresi dolmuş session'ları periyodik temizle (saniye).
      pruneSessionInterval: 15 * 60,
      ttl: ttlMinutes * 60,
    });
  }
  return new session.MemoryStore();
}

// express-session opsiyonlarını üretir. Ayrı fonksiyon olarak dışa açılır ki
// cookie güvenlik bayrakları HTTP katmanı olmadan doğrudan test edilebilsin.
function buildSessionOptions({
  store = null,
  secret,
  cookieName = 'kpy.sid',
  ttlMinutes = 480,
  isProduction = false,
} = {}) {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET en az ${MIN_SECRET_LENGTH} karakter olmalıdır.`
    );
  }

  if (isProduction) {
    const noStore = !store;
    const isMemoryStore = store instanceof session.MemoryStore;
    if (noStore || isMemoryStore) {
      throw new Error(
        'Production ortamında MemoryStore kullanılamaz. Kalıcı bir session store yapılandırın (ör. connect-pg-simple).'
      );
    }
  }

  const opts = {
    secret,
    name: cookieName,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      // Aynı-site istekler için strict yeterlidir: uygulama ve API aynı origin'de
      // (aynı Express sunucusu) çalışır, cross-site POST'lar cookie taşımaz —
      // bu da CSRF token'a ek bir savunma katmanı sağlar.
      sameSite: 'strict',
      secure: isProduction,
      maxAge: ttlMinutes * 60 * 1000,
      path: '/',
    },
  };

  if (store) opts.store = store;
  return opts;
}

function createSessionMiddleware(config = {}) {
  return session(buildSessionOptions(config));
}

module.exports = {
  createSessionMiddleware,
  createSessionStore,
  buildSessionOptions,
  SESSION_TABLE,
};
