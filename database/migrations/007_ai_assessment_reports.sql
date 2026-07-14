-- 007_ai_assessment_reports.sql — Yapay zekâ destekli kurumsal performans raporları
-- Amaç: AI ile üretilen değerlendirme raporlarının versiyonlanması, saklanması,
--   düzenlenmesi, onaylanması ve hata durumlarının kayıt altına alınması için
--   GÜVENLİ SAKLAMA ZEMİNİ. Bu aşamada AI servisi, dış model bağlantısı, endpoint
--   veya frontend YOKTUR (WEB-10A2+ aşamalarında gelir).
--
-- Genel ilkeler (mevcut proje standardıyla uyumlu — bkz. 006_visits_assessments.sql):
--   * UUID PK'ler uygulama katmanında üretilir (crypto.randomUUID); DB default yok.
--   * Tüm tarih/zaman alanları TIMESTAMPTZ.
--   * Enum benzeri alanlar CHECK constraint ile sınırlandırılır (ayrı ENUM tipi yok).
--   * Kullanıcı silinse bile iş kayıtları korunur → user FK'leri ON DELETE SET NULL.
--   * Rapor, değerlendirmenin çocuğudur → assessment silinirse raporları da gider
--     (assessment_scores / assessment_summary ile birebir aynı CASCADE deseni).
--   * updated_at DEFAULT CURRENT_TIMESTAMP; güncelleme servis katmanında elle yapılır
--     (proje genelinde trigger kullanılmıyor).
--   * Constraint isimleri okunabilir (fk_/chk_/uq_ önekleri).
--   * Approved raporun DEĞİŞMEZLİĞİ ESAS OLARAK SERVİS KATMANINDA uygulanır; DB yalnız
--     bütünlük CHECK'i taşır. Bu aşamada trigger YAZILMAZ.

-- ─────────────────────────────────────────────────────────────────────────────
-- ai_assessment_reports — Değerlendirme başına versiyonlanan AI rapor kayıtları
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ai_assessment_reports (
  id                  UUID         PRIMARY KEY,

  -- Rapor bir değerlendirmeye aittir. Değerlendirme silinirse raporları da gider
  -- (assessment_summary / assessment_scores ile aynı çocuk-kayıt yaklaşımı).
  assessment_id       UUID         NOT NULL,

  -- Aynı değerlendirme için birden çok rapor versiyonu tutulur; en yenisi en yüksek
  -- version'dır. Eski versiyonlar servis katmanında 'superseded' statüsüne alınır.
  version             INTEGER      NOT NULL
                                   CONSTRAINT chk_ai_reports_version
                                   CHECK (version >= 1),

  -- Rapor yaşam döngüsü. Migration DEFAULT'u servis katmanının başlangıç durumuyla
  -- (draft) birebir. Geçerli değerler ai-report.constants.js ile senkron olmalı.
  status              VARCHAR(30)  NOT NULL DEFAULT 'draft'
                                   CONSTRAINT chk_ai_reports_status
                                   CHECK (status IN (
                                     'draft',
                                     'generating',
                                     'review',
                                     'approved',
                                     'failed',
                                     'superseded'
                                   )),

  -- Üretici (ör. 'mock', 'anthropic'). Bu aşamada yalnız saklanır; bağlantı yok.
  provider            VARCHAR(50),
  model_name          VARCHAR(150),

  -- Hangi prompt sürümüyle üretildiği (izlenebilirlik). Zorunlu.
  prompt_version      VARCHAR(100) NOT NULL,

  -- AI girdisinin (assessment/skor/özet vb.) anlık kopyası. Zorunlu ve JSON object.
  -- Bu aşamada GERÇEK kullanıcı/firma verisi eklenmez; yalnız yapı hazırlanır.
  input_snapshot      JSONB        NOT NULL
                                   CONSTRAINT chk_ai_reports_input_object
                                   CHECK (jsonb_typeof(input_snapshot) = 'object'),

  -- Kıyaslama (benchmark / önceki dönem) anlık kopyası. Opsiyonel; doluysa object.
  comparison_snapshot JSONB        CONSTRAINT chk_ai_reports_comparison_object
                                   CHECK (
                                     comparison_snapshot IS NULL
                                     OR jsonb_typeof(comparison_snapshot) = 'object'
                                   ),

  -- Modelin ürettiği ham rapor çıktısı. Opsiyonel (henüz üretilmemiş olabilir); object.
  output_json         JSONB        CONSTRAINT chk_ai_reports_output_object
                                   CHECK (
                                     output_json IS NULL
                                     OR jsonb_typeof(output_json) = 'object'
                                   ),

  -- İnsan tarafından düzenlenmiş çıktı. Opsiyonel; object.
  edited_output_json  JSONB        CONSTRAINT chk_ai_reports_edited_object
                                   CHECK (
                                     edited_output_json IS NULL
                                     OR jsonb_typeof(edited_output_json) = 'object'
                                   ),

  -- Modelin/insanın güven düzeyi. NULL olabilir; doluysa low/medium/high.
  confidence_level    VARCHAR(20)  CONSTRAINT chk_ai_reports_confidence
                                   CHECK (
                                     confidence_level IS NULL
                                     OR confidence_level IN ('low', 'medium', 'high')
                                   ),

  -- Üreten kullanıcı: üretim bir denetim çıpası değildir; kullanıcı silinse rapor
  -- korunur, bağ kopar (SET NULL — proje geneli user FK deseni).
  generated_by        UUID,
  -- Onaylayan kullanıcı: ONAY, kesinleşmiş bir denetim olayıdır. approved raporun
  -- approved_by'ı boşalırsa aşağıdaki onay-bütünlüğü CHECK'i bozulurdu; ayrıca onay
  -- çıpasının kaybolması denetim açısından istenmez. Bu nedenle approved_by
  -- ON DELETE RESTRICT'tir (projede companies/templates gibi KRİTİK referanslarla
  -- aynı yaklaşım): bir raporu onaylamış kullanıcı hard-delete edilemez (sistem
  -- zaten kullanıcıları silmez, is_active=false yapar).
  approved_by         UUID,

  generated_at        TIMESTAMPTZ,
  approved_at         TIMESTAMPTZ,

  -- failed durumunda hata nedeni. Aşağıdaki CHECK ile failed → dolu zorunludur.
  error_message       TEXT         CONSTRAINT chk_ai_reports_error_len
                                   CHECK (error_message IS NULL OR LENGTH(error_message) <= 8000),

  created_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Onay bütünlüğü:
  --   * status = 'approved' ise approved_by VE approved_at dolu olmalı.
  --   * approved_by / approved_at ÇİFTLİ (paired): ya ikisi de dolu ya ikisi de boş.
  --     Böylece daha sonra 'superseded' olan (önceden onaylanmış) bir rapor onay
  --     bilgisini (kim/ne zaman) KORUR — geçmiş kaybolmaz.
  CONSTRAINT chk_ai_reports_approved_required CHECK (
    status <> 'approved'
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CONSTRAINT chk_ai_reports_approved_pairing CHECK (
    (approved_by IS NULL AND approved_at IS NULL)
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),

  -- Zaman tutarlılığı: approved_at varsa generated_at da olmalı ve onay >= üretim.
  CONSTRAINT chk_ai_reports_generated_before_approved CHECK (
    approved_at IS NULL
    OR (generated_at IS NOT NULL AND approved_at >= generated_at)
  ),

  -- failed durumunda hata mesajı zorunlu (hata izlenebilirliği).
  CONSTRAINT chk_ai_reports_failed_error CHECK (
    status <> 'failed' OR error_message IS NOT NULL
  ),

  -- Rapor değerlendirmenin çocuğudur → CASCADE.
  CONSTRAINT fk_ai_reports_assessment
    FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  -- Üretici kullanıcı silinse rapor korunur, bağ kopar (SET NULL).
  CONSTRAINT fk_ai_reports_generated_by
    FOREIGN KEY (generated_by) REFERENCES users(id) ON DELETE SET NULL,
  -- Onaylayan kritik denetim çıpasıdır → silinmesine izin verilmez (RESTRICT).
  CONSTRAINT fk_ai_reports_approved_by
    FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE RESTRICT,

  -- Aynı değerlendirmede bir version numarası tekildir.
  CONSTRAINT uq_ai_reports_assessment_version UNIQUE (assessment_id, version)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Index'ler
--   * uq_ai_reports_assessment_version (yukarıdaki UNIQUE) hem "assessment'a göre
--     versiyon listeleme" hem "en son versiyonu bulma" (assessment_id + version DESC
--     geri tarama) sorgularını karşılar → ayrı düz assessment index'i EKLENMEZ.
-- ─────────────────────────────────────────────────────────────────────────────

-- Status'a göre filtreleme (ör. onay bekleyen 'review' raporları).
CREATE INDEX IF NOT EXISTS idx_ai_reports_status       ON ai_assessment_reports (status);

-- Üretim zamanına göre sıralama.
CREATE INDEX IF NOT EXISTS idx_ai_reports_generated_at ON ai_assessment_reports (generated_at);

-- Onay zamanına göre sıralama.
CREATE INDEX IF NOT EXISTS idx_ai_reports_approved_at  ON ai_assessment_reports (approved_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- Şema versiyonu güncelleme
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO app_meta (key, value)
VALUES ('schema_version', '7')
ON CONFLICT (key)
DO UPDATE SET
  value      = EXCLUDED.value,
  updated_at = CURRENT_TIMESTAMP;
