-- 003_password_security.sql — Parola yönetimi alanları
-- users tablosuna zorunlu parola değişimi ve sıfırlama izleme kolonları ekler.
-- Kaynak: SQLite 003_password_security.sql → PostgreSQL uyarlaması
-- Her ALTER TABLE ayrı komuttur; migration transaction içinde atomik çalışır.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_reset_at TIMESTAMPTZ;

-- Sıfırlamayı yapan admin silinse bile kullanıcı kaydı korunur (ON DELETE SET NULL).
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_reset_by UUID
    REFERENCES users(id) ON DELETE SET NULL;
