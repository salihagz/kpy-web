-- 002_users.sql — Kullanıcı tablosu ve kimlik doğrulama kayıt tablosu
-- Kaynak: SQLite 002_users.sql → PostgreSQL uyarlaması
-- UUID üretimi uygulama katmanında yapılır (crypto.randomUUID).
-- COLLATE NOCASE yerine LOWER(username) üzerinde unique index kullanılır.

CREATE TABLE IF NOT EXISTS users (
  id                 UUID         PRIMARY KEY,
  username           TEXT         NOT NULL
                                    CHECK (
                                      username = TRIM(username)
                                      AND LENGTH(username) >= 3
                                      AND LENGTH(username) <= 50
                                    ),
  full_name          TEXT         NOT NULL,
  password_hash      TEXT         NOT NULL,
  password_salt      TEXT         NOT NULL,
  password_algorithm TEXT         NOT NULL DEFAULT 'scrypt',
  role               TEXT         NOT NULL
                                    CHECK (role IN ('admin', 'field_expert', 'viewer')),
  is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
  failed_login_count INTEGER      NOT NULL DEFAULT 0
                                    CHECK (failed_login_count >= 0),
  locked_until       TIMESTAMPTZ,
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Case-insensitive unique username: 'Admin', 'admin', 'ADMIN' hepsi aynı kullanıcı adıdır.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS auth_audit_logs (
  id               UUID         PRIMARY KEY,
  user_id          UUID,
  username_attempt TEXT,
  event_type       TEXT         NOT NULL,
  success          BOOLEAN      NOT NULL,
  details          TEXT,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Kullanıcıya göre audit log sorgusu
CREATE INDEX IF NOT EXISTS idx_auth_logs_user
  ON auth_audit_logs(user_id);

-- Olay tipine göre filtreleme
CREATE INDEX IF NOT EXISTS idx_auth_logs_event
  ON auth_audit_logs(event_type);

-- Tarih aralığı sorguları
CREATE INDEX IF NOT EXISTS idx_auth_logs_created
  ON auth_audit_logs(created_at);
