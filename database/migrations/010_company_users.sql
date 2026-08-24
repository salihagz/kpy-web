-- ─────────────────────────────────────────────────────────────────────────────
-- 010_company_users.sql — Firma portal kullanıcıları (Faz D)
--
-- Amaç: Firmaların kendi verilerini görebileceği "company_user" rolünü ve bu
-- kullanıcıyı bir firmaya bağlayan users.company_id sütununu ekler. Bu, portal
-- veri izolasyonunun TEMELİDİR: firma kullanıcısı yalnız kendi company_id'sine
-- ait veriyi görebilecek (izolasyon servis/route katmanında company_id ile sağlanır).
--
-- Idempotent: IF EXISTS/IF NOT EXISTS ile tekrar çalıştırmaya güvenli.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) company_id sütunu (nullable — yalnız company_user için dolu).
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_id UUID;

-- 2) Rol kümesine 'company_user' eklenir (inline CHECK'in otomatik adı users_role_check).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'field_expert', 'viewer', 'company_user'));

-- 3) Tutarlılık: company_user bir firmaya BAĞLI olmalı; diğer roller firmaya bağlı OLMAMALI.
--    (role = 'company_user')  ==  (company_id IS NOT NULL)
ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_company_role;
ALTER TABLE users ADD CONSTRAINT chk_users_company_role
  CHECK ((role = 'company_user') = (company_id IS NOT NULL));

-- 4) FK: firma silinmesin diye RESTRICT (firmalar zaten arşivlenir, silinmez).
ALTER TABLE users DROP CONSTRAINT IF EXISTS fk_users_company;
ALTER TABLE users ADD CONSTRAINT fk_users_company
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT;

-- 5) İndeks: firmaya göre kullanıcı arama (yalnız bağlı satırlar).
CREATE INDEX IF NOT EXISTS idx_users_company
  ON users (company_id) WHERE company_id IS NOT NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- Şema versiyonu güncelleme
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO app_meta (key, value)
VALUES ('schema_version', '10')
ON CONFLICT (key)
DO UPDATE SET
  value      = EXCLUDED.value,
  updated_at = CURRENT_TIMESTAMP;
