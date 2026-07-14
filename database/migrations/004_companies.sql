-- 004_companies.sql — Firma tablosu ve genel audit log tablosu
-- Kaynak: SQLite 004_companies.sql → PostgreSQL uyarlaması
-- companies ve audit_logs tablolarını oluşturur.
-- UUID üretimi uygulama katmanında yapılır (crypto.randomUUID).

CREATE TABLE IF NOT EXISTS companies (
  id             UUID         PRIMARY KEY,

  -- Firma kodu: sadece büyük harf, rakam, tire, alt çizgi (2-30 karakter).
  -- Uygulama katmanı her zaman trim + uppercase uygular.
  -- Veritabanı constraint giriş değerinin temiz olduğunu garanti eder.
  company_code   TEXT         NOT NULL
                              CHECK (
                                company_code = TRIM(company_code)
                                AND company_code ~ '^[A-Z0-9_-]{2,30}$'
                              ),

  company_name   TEXT         NOT NULL
                              CHECK (
                                company_name = TRIM(company_name)
                                AND LENGTH(company_name) >= 2
                                AND LENGTH(company_name) <= 150
                              ),

  sector         TEXT         NOT NULL
                              CHECK (
                                sector = TRIM(sector)
                                AND LENGTH(sector) >= 2
                                AND LENGTH(sector) <= 100
                              ),

  sub_sector     TEXT         CHECK (
                                sub_sector IS NULL
                                OR (
                                  sub_sector = TRIM(sub_sector)
                                  AND LENGTH(sub_sector) <= 100
                                )
                              ),

  employee_count INTEGER      CHECK (
                                employee_count IS NULL
                                OR employee_count BETWEEN 0 AND 10000000
                              ),

  ownership_type TEXT         NOT NULL DEFAULT 'private'
                              CHECK (
                                ownership_type IN (
                                  'private', 'public', 'mixed', 'ngo', 'other'
                                )
                              ),

  country        TEXT         NOT NULL DEFAULT 'Türkiye'
                              CHECK (
                                country = TRIM(country)
                                AND LENGTH(country) >= 1
                                AND LENGTH(country) <= 100
                              ),

  city           TEXT         CHECK (
                                city IS NULL
                                OR (
                                  city = TRIM(city)
                                  AND LENGTH(city) <= 100
                                )
                              ),

  -- https?:// prefix zorunlu; ayrıntılı validasyon servis katmanında yapılır.
  website        TEXT         CHECK (
                                website IS NULL
                                OR website ~* '^https?://.+'
                              ),

  notes          TEXT         CHECK (
                                notes IS NULL
                                OR LENGTH(notes) <= 2000
                              ),

  is_archived    BOOLEAN      NOT NULL DEFAULT FALSE,

  -- Kullanıcı silinse bile firma kaydı korunur (ON DELETE SET NULL).
  created_by     UUID,
  updated_by     UUID,
  archived_by    UUID,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at    TIMESTAMPTZ,

  CONSTRAINT fk_companies_created_by
    FOREIGN KEY (created_by)  REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_companies_updated_by
    FOREIGN KEY (updated_by)  REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_companies_archived_by
    FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE SET NULL
);

-- COLLATE NOCASE yerine case-insensitive unique index.
-- 'ABC-01', 'abc-01', 'Abc-01' hepsi aynı firma kodudur.
CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_code_lower
  ON companies (LOWER(company_code));

-- Firma adı araması için index (arşivlenmemiş kayıtlar öncelikli).
CREATE INDEX IF NOT EXISTS idx_companies_name
  ON companies (company_name);

-- Sektör filtreleme
CREATE INDEX IF NOT EXISTS idx_companies_sector
  ON companies (sector);

-- Sahiplik türü filtreleme
CREATE INDEX IF NOT EXISTS idx_companies_ownership
  ON companies (ownership_type);

-- Arşiv durumu filtreleme (en sık kullanılan filtre)
CREATE INDEX IF NOT EXISTS idx_companies_archived
  ON companies (is_archived);

-- Aktif firma listesi için partial index
CREATE INDEX IF NOT EXISTS idx_companies_active_name
  ON companies (company_name)
  WHERE is_archived = FALSE;

-- Genel uygulama audit logu: firma, kullanıcı ve gelecekteki entity olaylarını saklar.
-- auth_audit_logs'tan ayrıdır; kimlik doğrulama dışı olaylar buraya yazılır.
CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID         PRIMARY KEY,
  actor_user_id UUID,
  action        TEXT         NOT NULL,
  entity_type   TEXT         NOT NULL,
  -- entity_id TEXT olarak bırakılmadı; tüm entity ID'leri UUID formatındadır.
  entity_id     UUID,
  -- PostgreSQL JSONB: arama ve filtreleme için TEXT yerine structured storage.
  details_json  JSONB        DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Aktör kullanıcı silinse bile audit kaydı korunur.
  CONSTRAINT fk_audit_actor
    FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Entity bazlı audit sorgusu
CREATE INDEX IF NOT EXISTS idx_audit_entity
  ON audit_logs (entity_type, entity_id);

-- Tarih aralığı sorguları
CREATE INDEX IF NOT EXISTS idx_audit_created
  ON audit_logs (created_at);

-- Aktör bazlı audit sorgusu
CREATE INDEX IF NOT EXISTS idx_audit_actor
  ON audit_logs (actor_user_id);

-- Entity tipi + tarih bileşik sorgusu
CREATE INDEX IF NOT EXISTS idx_audit_entity_created
  ON audit_logs (entity_type, created_at);

-- Şema versiyonu güncelleme
INSERT INTO app_meta (key, value)
VALUES ('schema_version', '4')
ON CONFLICT (key)
DO UPDATE SET
  value      = EXCLUDED.value,
  updated_at = CURRENT_TIMESTAMP;
