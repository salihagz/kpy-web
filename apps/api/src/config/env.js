'use strict';

const REQUIRED = ['DATABASE_URL'];
const SESSION_SECRET_MIN_LENGTH = 32;

// .env.example içindeki yer tutucu değerler — production'da kullanılmaları engellenir.
const INSECURE_SECRET_MARKERS = ['change_me', 'change-me', 'replace_this'];

function isProduction() {
  return (process.env.NODE_ENV || 'development') === 'production';
}

function validateEnv() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < SESSION_SECRET_MIN_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be at least ${SESSION_SECRET_MIN_LENGTH} characters long.`
    );
  }

  // Production'da yer tutucu / örnek secret ile başlatmayı reddet.
  if (isProduction()) {
    const lowered = secret.toLowerCase();
    if (INSECURE_SECRET_MARKERS.some((m) => lowered.includes(m))) {
      throw new Error(
        'SESSION_SECRET production ortamında örnek/yer tutucu bir değer olamaz. Güçlü, rastgele bir secret üretin.'
      );
    }
  }
}

function intEnv(name, fallback) {
  const v = Number.parseInt(process.env[name], 10);
  return Number.isFinite(v) ? v : fallback;
}

module.exports = {
  validateEnv,
  isProduction,
  get PORT() {
    return intEnv('PORT', 3000);
  },
  get NODE_ENV() {
    return process.env.NODE_ENV || 'development';
  },
  get CORS_ORIGIN() {
    return process.env.CORS_ORIGIN || 'http://localhost:3000';
  },
  get SESSION_SECRET() {
    return process.env.SESSION_SECRET || '';
  },
  get SESSION_COOKIE_NAME() {
    return process.env.SESSION_COOKIE_NAME || 'kpy.sid';
  },
  get SESSION_TTL_MINUTES() {
    return intEnv('SESSION_TTL_MINUTES', 480);
  },
  // 'postgres' → connect-pg-simple, 'memory' → express-session MemoryStore.
  // Production'da 'memory' seçilirse session katmanı başlatmayı reddeder.
  get SESSION_STORE() {
    return (process.env.SESSION_STORE || (isProduction() ? 'postgres' : 'memory')).toLowerCase();
  },
  get CSRF_TOKEN_BYTES() {
    return intEnv('CSRF_TOKEN_BYTES', 32);
  },
  get RATE_LIMIT_WINDOW_MINUTES() {
    return intEnv('RATE_LIMIT_WINDOW_MINUTES', 15);
  },
  get RATE_LIMIT_GENERAL_MAX() {
    return intEnv('RATE_LIMIT_GENERAL_MAX', 300);
  },
  get RATE_LIMIT_AUTH_MAX() {
    return intEnv('RATE_LIMIT_AUTH_MAX', 10);
  },
  get RATE_LIMIT_MUTATION_MAX() {
    return intEnv('RATE_LIMIT_MUTATION_MAX', 100);
  },
  // Express 'trust proxy' ayarı. Reverse proxy arkasında secure cookie ve doğru
  // istemci IP'si için gereklidir. 0 = güvenme (varsayılan), 1 = ilk proxy'ye güven.
  get TRUST_PROXY() {
    return intEnv('TRUST_PROXY', 0);
  },
};
