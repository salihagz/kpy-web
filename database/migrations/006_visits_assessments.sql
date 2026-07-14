-- 006_visits_assessments.sql — Ziyaret ve değerlendirme modülü şeması
-- Kaynak: KPY-Field-System masaüstü değerlendirme yapısının (dimensions/questions/
--   assessments) PostgreSQL'e normalize edilmiş uyarlaması + yeni "visits" kavramı.
-- Bu aşama YALNIZCA saklama zeminini kurar. Skor hesaplama, karar motoru,
-- API/servis ve UI SONRAKİ aşamalarda (WEB-08B+) gelir.
--
-- Genel ilkeler (mevcut proje standardıyla uyumlu):
--   * UUID PK'ler uygulama katmanında üretilir (crypto.randomUUID).
--   * Tüm tarih/zaman alanları TIMESTAMPTZ (visit_date iş günü olduğu için DATE).
--   * Enum benzeri alanlar CHECK constraint ile sınırlandırılır (ayrı ENUM tipi yok).
--   * Kullanıcı silinse bile iş kayıtları korunur → user FK'leri ON DELETE SET NULL.
--   * Firma / assessment kritik kayıtları yanlışlıkla silinmesin → ON DELETE RESTRICT.
--   * Şablon alt kayıtları (dimension/criteria) şablona aittir → ON DELETE CASCADE.
--   * updated_at DEFAULT CURRENT_TIMESTAMP; güncelleme servis katmanında elle yapılır
--     (proje genelinde trigger kullanılmıyor; companies/users ile tutarlı).
--   * Soft archive: kritik tablolarda hard delete yerine archived_at kullanılır.
--   * Constraint isimleri okunabilir (fk_/chk_/uq_ önekleri).

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. visits — Firma ziyaretleri (masaüstünde karşılığı yok; web için yeni kavram)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS visits (
  id             UUID         PRIMARY KEY,

  -- Firma zorunlu. Firma soft-archive edilir, hard delete edilmez; yine de
  -- ziyareti olan bir firmanın yanlışlıkla silinmesini RESTRICT ile engelleriz.
  company_id     UUID         NOT NULL,

  -- Ziyaretin gerçekleştiği/planlandığı iş günü.
  visit_date     DATE         NOT NULL,

  visit_type     TEXT         NOT NULL DEFAULT 'onsite'
                              CONSTRAINT chk_visits_type
                              CHECK (visit_type IN ('onsite', 'remote', 'hybrid', 'follow_up')),

  visit_status   TEXT         NOT NULL DEFAULT 'planned'
                              CONSTRAINT chk_visits_status
                              CHECK (visit_status IN ('planned', 'in_progress', 'completed', 'cancelled')),

  -- Ziyaretten sorumlu uzman/lider. Kullanıcı silinse ziyaret korunur.
  lead_user_id   UUID,

  notes          TEXT         CONSTRAINT chk_visits_notes
                              CHECK (notes IS NULL OR LENGTH(notes) <= 4000),

  created_by     UUID,
  updated_by     UUID,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Soft archive: hard delete yerine arşivleme.
  archived_at    TIMESTAMPTZ,

  CONSTRAINT fk_visits_company
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT,
  CONSTRAINT fk_visits_lead_user
    FOREIGN KEY (lead_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_visits_created_by
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_visits_updated_by
    FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Aynı firma için aynı gün birden fazla ziyaret KASITLI olarak serbest bırakıldı:
-- farklı ekipler/oturumlar (ör. sabah operasyon, öğleden sonra finans) veya iptal
-- edilip yeniden planlanan ziyaretler aynı güne düşebilir. Bu nedenle
-- (company_id, visit_date) üzerinde UNIQUE constraint konmadı; tekilleştirme
-- gerekirse servis katmanında iş kuralıyla yapılır.

CREATE INDEX IF NOT EXISTS idx_visits_company        ON visits (company_id);
CREATE INDEX IF NOT EXISTS idx_visits_date           ON visits (visit_date);
CREATE INDEX IF NOT EXISTS idx_visits_status         ON visits (visit_status);
CREATE INDEX IF NOT EXISTS idx_visits_lead_user      ON visits (lead_user_id);
-- Aktif (arşivlenmemiş) ziyaretler için partial index.
CREATE INDEX IF NOT EXISTS idx_visits_active_date
  ON visits (visit_date)
  WHERE archived_at IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. assessment_templates — Değerlendirme şablonları (versiyonlanabilir)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessment_templates (
  id             UUID         PRIMARY KEY,

  template_code  TEXT         NOT NULL
                              CONSTRAINT chk_templates_code
                              CHECK (
                                template_code = TRIM(template_code)
                                AND template_code ~ '^[A-Z0-9_-]{2,40}$'
                              ),

  template_name  TEXT         NOT NULL
                              CONSTRAINT chk_templates_name
                              CHECK (
                                template_name = TRIM(template_name)
                                AND LENGTH(template_name) BETWEEN 2 AND 150
                              ),

  -- Aynı şablon kodunun farklı versiyonları olabilir (aktif/pasif versiyonlama).
  version        INTEGER      NOT NULL DEFAULT 1
                              CONSTRAINT chk_templates_version
                              CHECK (version >= 1),

  description    TEXT         CONSTRAINT chk_templates_description
                              CHECK (description IS NULL OR LENGTH(description) <= 2000),

  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT uq_templates_code_version UNIQUE (template_code, version)
);

CREATE INDEX IF NOT EXISTS idx_templates_active ON assessment_templates (is_active);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. assessment_dimensions — Ana değerlendirme boyutları (masaüstü: dimensions.js)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessment_dimensions (
  id             UUID         PRIMARY KEY,

  template_id    UUID         NOT NULL,

  dimension_code TEXT         NOT NULL
                              CONSTRAINT chk_dimensions_code
                              CHECK (
                                dimension_code = TRIM(dimension_code)
                                AND LENGTH(dimension_code) BETWEEN 1 AND 40
                              ),

  dimension_name TEXT         NOT NULL
                              CONSTRAINT chk_dimensions_name
                              CHECK (
                                dimension_name = TRIM(dimension_name)
                                AND LENGTH(dimension_name) BETWEEN 2 AND 150
                              ),

  description    TEXT         CONSTRAINT chk_dimensions_description
                              CHECK (description IS NULL OR LENGTH(description) <= 2000),

  display_order  INTEGER      NOT NULL DEFAULT 0
                              CONSTRAINT chk_dimensions_display_order
                              CHECK (display_order >= 0),

  -- Ağırlık numeric ve negatif olamaz. Toplam ağırlık (1.0) kontrolü DB'de
  -- ZORLANMAZ; bu iş kuralı servis katmanında doğrulanır.
  weight         NUMERIC(6,4) NOT NULL DEFAULT 0
                              CONSTRAINT chk_dimensions_weight
                              CHECK (weight >= 0),

  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Şablon silinirse boyutları da gider (boyut şablona aittir).
  CONSTRAINT fk_dimensions_template
    FOREIGN KEY (template_id) REFERENCES assessment_templates(id) ON DELETE CASCADE,
  -- Aynı şablon içinde dimension_code tekildir; farklı şablonlarda tekrar edebilir.
  CONSTRAINT uq_dimensions_template_code UNIQUE (template_id, dimension_code)
);

CREATE INDEX IF NOT EXISTS idx_dimensions_template ON assessment_dimensions (template_id);
CREATE INDEX IF NOT EXISTS idx_dimensions_active   ON assessment_dimensions (is_active);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. assessment_criteria — Kriter / soru bazlı alanlar (masaüstü: questions.js)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessment_criteria (
  id             UUID         PRIMARY KEY,

  dimension_id   UUID         NOT NULL,

  criterion_code TEXT         NOT NULL
                              CONSTRAINT chk_criteria_code
                              CHECK (
                                criterion_code = TRIM(criterion_code)
                                AND LENGTH(criterion_code) BETWEEN 1 AND 40
                              ),

  criterion_name TEXT         NOT NULL
                              CONSTRAINT chk_criteria_name
                              CHECK (
                                criterion_name = TRIM(criterion_name)
                                AND LENGTH(criterion_name) BETWEEN 2 AND 200
                              ),

  description    TEXT         CONSTRAINT chk_criteria_description
                              CHECK (description IS NULL OR LENGTH(description) <= 2000),

  question_text  TEXT         CONSTRAINT chk_criteria_question
                              CHECK (question_text IS NULL OR LENGTH(question_text) <= 2000),

  -- Cevap tipi: numeric | boolean | scale | text.
  score_type     TEXT         NOT NULL DEFAULT 'scale'
                              CONSTRAINT chk_criteria_score_type
                              CHECK (score_type IN ('numeric', 'boolean', 'scale', 'text')),

  -- scale/numeric kriterler için beklenen aralık (masaüstü Likert: 1..5).
  min_score      NUMERIC(10,4) NOT NULL DEFAULT 1,
  max_score      NUMERIC(10,4) NOT NULL DEFAULT 5,

  weight         NUMERIC(6,4) NOT NULL DEFAULT 0
                              CONSTRAINT chk_criteria_weight
                              CHECK (weight >= 0),

  display_order  INTEGER      NOT NULL DEFAULT 0
                              CONSTRAINT chk_criteria_display_order
                              CHECK (display_order >= 0),

  is_required    BOOLEAN      NOT NULL DEFAULT TRUE,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT chk_criteria_score_range CHECK (min_score <= max_score),

  -- Boyut silinirse kriterleri de gider (kriter boyuta aittir).
  CONSTRAINT fk_criteria_dimension
    FOREIGN KEY (dimension_id) REFERENCES assessment_dimensions(id) ON DELETE CASCADE,
  -- Aynı boyut içinde criterion_code tekildir; farklı boyutta tekrar edebilir.
  CONSTRAINT uq_criteria_dimension_code UNIQUE (dimension_id, criterion_code)
);

CREATE INDEX IF NOT EXISTS idx_criteria_dimension ON assessment_criteria (dimension_id);
CREATE INDEX IF NOT EXISTS idx_criteria_active    ON assessment_criteria (is_active);

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. assessments — Firma/ziyaret için değerlendirme oturumu
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessments (
  id                UUID         PRIMARY KEY,

  company_id        UUID         NOT NULL,
  -- Ziyaret bağlanabilir ama zorunlu değil (masa başı değerlendirme mümkün).
  visit_id          UUID,
  template_id       UUID         NOT NULL,

  assessment_status TEXT         NOT NULL DEFAULT 'draft'
                                 CONSTRAINT chk_assessments_status
                                 CHECK (assessment_status IN (
                                   'draft', 'in_progress', 'completed', 'approved', 'archived'
                                 )),

  started_at        TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,

  assessed_by       UUID,
  created_by        UUID,
  updated_by        UUID,

  notes             TEXT         CONSTRAINT chk_assessments_notes
                                 CHECK (notes IS NULL OR LENGTH(notes) <= 4000),

  created_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at       TIMESTAMPTZ,

  -- completed_at yalnız completed/approved durumlarında dolu olabilir.
  -- Daha karmaşık geçiş kuralları (started_at zorunluluğu vb.) servis katmanında.
  CONSTRAINT chk_assessments_completed_consistency CHECK (
    completed_at IS NULL
    OR assessment_status IN ('completed', 'approved', 'archived')
  ),

  -- Firma/şablon kritik referans → yanlışlıkla silinmesin (RESTRICT).
  CONSTRAINT fk_assessments_company
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT,
  CONSTRAINT fk_assessments_template
    FOREIGN KEY (template_id) REFERENCES assessment_templates(id) ON DELETE RESTRICT,
  -- Ziyaret silinirse değerlendirme korunur, bağ kopar (SET NULL).
  CONSTRAINT fk_assessments_visit
    FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE SET NULL,
  CONSTRAINT fk_assessments_assessed_by
    FOREIGN KEY (assessed_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_assessments_created_by
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_assessments_updated_by
    FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_assessments_company  ON assessments (company_id);
CREATE INDEX IF NOT EXISTS idx_assessments_visit    ON assessments (visit_id);
CREATE INDEX IF NOT EXISTS idx_assessments_template ON assessments (template_id);
CREATE INDEX IF NOT EXISTS idx_assessments_status   ON assessments (assessment_status);
CREATE INDEX IF NOT EXISTS idx_assessments_active
  ON assessments (company_id)
  WHERE archived_at IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. assessment_scores — Kriter bazlı cevap / skor kayıtları (masaüstü: assessments.js)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessment_scores (
  id             UUID         PRIMARY KEY,

  assessment_id  UUID         NOT NULL,
  criterion_id   UUID         NOT NULL,

  -- score_type'a göre bunlardan biri dolar. Aralık (min/max) doğrulaması ve
  -- "hangi alan hangi tipte dolmalı" iş kuralı SERVİS katmanında yapılır.
  -- DB seviyesinde yalnız en az bir cevap alanının dolu olduğunu garanti ederiz.
  numeric_score  NUMERIC(10,4),
  text_value     TEXT         CONSTRAINT chk_scores_text
                              CHECK (text_value IS NULL OR LENGTH(text_value) <= 4000),
  boolean_value  BOOLEAN,

  comment        TEXT         CONSTRAINT chk_scores_comment
                              CHECK (comment IS NULL OR LENGTH(comment) <= 4000),
  evidence_note  TEXT         CONSTRAINT chk_scores_evidence
                              CHECK (evidence_note IS NULL OR LENGTH(evidence_note) <= 4000),

  scored_by      UUID,
  scored_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Basit güvenli check: en az bir cevap alanı dolu olmalı (boş satır engellenir).
  CONSTRAINT chk_scores_at_least_one_value CHECK (
    numeric_score IS NOT NULL
    OR text_value IS NOT NULL
    OR boolean_value IS NOT NULL
  ),

  -- Değerlendirme silinirse skorları da gider (skor değerlendirmenin çocuğudur).
  CONSTRAINT fk_scores_assessment
    FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  -- Kriter silinmez, is_active=false yapılır → skorlar korunsun (RESTRICT).
  CONSTRAINT fk_scores_criterion
    FOREIGN KEY (criterion_id) REFERENCES assessment_criteria(id) ON DELETE RESTRICT,
  CONSTRAINT fk_scores_scored_by
    FOREIGN KEY (scored_by) REFERENCES users(id) ON DELETE SET NULL,

  -- Aynı değerlendirmede bir kritere tek cevap.
  CONSTRAINT uq_scores_assessment_criterion UNIQUE (assessment_id, criterion_id)
);

CREATE INDEX IF NOT EXISTS idx_scores_assessment ON assessment_scores (assessment_id);
CREATE INDEX IF NOT EXISTS idx_scores_criterion  ON assessment_scores (criterion_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. assessment_summary — Genel ve boyut bazlı özet skorlar (saklama zemini)
--    Hesaplama motoru bu aşamada YAZILMAZ; yalnız veri saklama tablosu.
--    View yerine tablo tercih edildi: en basit ve güvenli yaklaşım, hesaplanan
--    değerlerin (maturity_level, calculated_by/at) kalıcı ve denetlenebilir olması.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessment_summary (
  id              UUID         PRIMARY KEY,

  assessment_id   UUID         NOT NULL,
  -- NULL → genel (overall) özet; dolu → boyut bazlı özet.
  dimension_id    UUID,

  overall_score   NUMERIC(10,4),
  dimension_score NUMERIC(10,4),

  maturity_level  TEXT         CONSTRAINT chk_summary_maturity
                              CHECK (
                                maturity_level IS NULL
                                OR maturity_level IN (
                                  'initial', 'developing', 'managed', 'optimized', 'leading'
                                )
                              ),

  calculated_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  calculated_by   UUID,

  CONSTRAINT fk_summary_assessment
    FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  CONSTRAINT fk_summary_dimension
    FOREIGN KEY (dimension_id) REFERENCES assessment_dimensions(id) ON DELETE CASCADE,
  CONSTRAINT fk_summary_calculated_by
    FOREIGN KEY (calculated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- assessment + dimension tekilliği:
--   * Boyut bazlı özet: (assessment_id, dimension_id) tekil (dimension_id NOT NULL).
--   * Genel özet: her assessment için tek overall satırı (dimension_id NULL).
-- NULL değerler UNIQUE'te "farklı" sayıldığından iki ayrı partial unique index gerekir.
CREATE UNIQUE INDEX IF NOT EXISTS uq_summary_assessment_dimension
  ON assessment_summary (assessment_id, dimension_id)
  WHERE dimension_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_summary_assessment_overall
  ON assessment_summary (assessment_id)
  WHERE dimension_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_summary_assessment ON assessment_summary (assessment_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Şema versiyonu güncelleme
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO app_meta (key, value)
VALUES ('schema_version', '6')
ON CONFLICT (key)
DO UPDATE SET
  value      = EXCLUDED.value,
  updated_at = CURRENT_TIMESTAMP;
