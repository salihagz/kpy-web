-- Migration 001: Temel sistem tabloları
-- schema_migrations ve app_meta tablolarını oluşturur.
-- SQLite sözdizimi kullanılmaz; tüm tarih alanları TIMESTAMPTZ'dir.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER      PRIMARY KEY,
  name       TEXT         NOT NULL,
  checksum   TEXT         NOT NULL,
  applied_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS app_meta (
  key        TEXT         PRIMARY KEY,
  value      TEXT,
  updated_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO app_meta (key, value)
VALUES ('schema_version', '1')
ON CONFLICT (key) DO NOTHING;
