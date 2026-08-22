-- 009_ai_expert_analysis.sql — Çok-ajanlı YZ kurumsal performans uzman analizi (§4)
--
-- Amaç: Bir değerlendirme için sayısal skorlar + açık uçlu yanıtlar + kıyaslama verisini
--   birlikte analiz eden, mantıksal uzman ajan adımlarından oluşan analiz çalıştırmalarını
--   GÜVENLİ biçimde saklamak. Bu migration yalnız saklama zeminini kurar; provider bağlantısı,
--   servis mantığı ve frontend ayrı katmanlardadır.
--
-- Genel ilkeler (mevcut standartla uyumlu — bkz. 007_ai_assessment_reports.sql):
--   * UUID PK'ler uygulama katmanında (crypto.randomUUID) üretilir; DB default yok.
--   * Zaman alanları TIMESTAMPTZ. Enum benzeri alanlar CHECK ile sınırlanır.
--   * Analiz bir değerlendirmenin çocuğudur → assessment silinirse analizleri de gider (CASCADE).
--   * requested_by user FK ON DELETE SET NULL (iş kaydı korunur).
--   * GÜVENLİK: tam prompt, API key, ham provider cevabı SAKLANMAZ. Snapshot minimize edilir
--     (e-posta/session/answeredBy/secret İÇERMEZ). Bu kural servis katmanında zorlanır; DB
--     yalnız yapısal CHECK taşır.

-- ─────────────────────────────────────────────────────────────────────────────
-- ai_expert_analysis_runs — Değerlendirme başına uzman analiz çalıştırması
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ai_expert_analysis_runs (
  id              UUID          PRIMARY KEY,

  assessment_id   UUID          NOT NULL,

  -- Analiz türü (bkz. ai-expert-analysis.constants.js). CHECK ile sınırlı.
  analysis_type   VARCHAR(40)   NOT NULL
                                CONSTRAINT chk_expert_runs_type
                                CHECK (analysis_type IN (
                                  'quick_executive',
                                  'detailed_performance',
                                  'root_cause',
                                  'risk',
                                  'improvement_roadmap',
                                  'management_decision'
                                )),

  -- Üretici (ör. 'mock', 'anthropic'). Yalnız izlenebilirlik; API key saklanmaz.
  provider        VARCHAR(50)   NOT NULL,
  model_name      VARCHAR(150),

  -- Hangi prompt sürümüyle üretildiği (izlenebilirlik). Zorunlu.
  prompt_version  VARCHAR(100)  NOT NULL,

  -- Yaşam döngüsü.
  status          VARCHAR(20)   NOT NULL DEFAULT 'queued'
                                CONSTRAINT chk_expert_runs_status
                                CHECK (status IN ('queued', 'running', 'completed', 'failed')),

  -- Kullanıcının GÜVENLİ ek talimatı (opsiyonel). Güvenilmeyen veri; prompt injection
  -- olarak çalıştırılmaz. Uzunluk servis katmanında da sınırlanır.
  user_instruction TEXT         CONSTRAINT chk_expert_runs_instruction_len
                                CHECK (user_instruction IS NULL OR char_length(user_instruction) <= 2000),

  -- Analiz girdisinin minimize edilmiş anlık kopyası (skor/boyut/açık uçlu özet + kıyaslama).
  -- GÜVENLİK: e-posta/session/answeredBy/secret İÇERMEZ (servis katmanında temizlenir).
  input_snapshot  JSONB         NOT NULL
                                CONSTRAINT chk_expert_runs_input_object
                                CHECK (jsonb_typeof(input_snapshot) = 'object'),

  -- Sentezlenmiş analiz çıktısı (structured output). Henüz üretilmemiş olabilir.
  output          JSONB         CONSTRAINT chk_expert_runs_output_object
                                CHECK (output IS NULL OR jsonb_typeof(output) = 'object'),

  -- Yalnız GÜVENLİ domain hata kodu (ham hata mesajı DEĞİL).
  safe_error_code VARCHAR(80),

  requested_by    UUID,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at    TIMESTAMPTZ,

  CONSTRAINT fk_expert_runs_assessment
    FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_expert_runs_requested_by
    FOREIGN KEY (requested_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_expert_runs_assessment
  ON ai_expert_analysis_runs (assessment_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- ai_expert_analysis_steps — Çalıştırma içindeki mantıksal uzman ajan adımları
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ai_expert_analysis_steps (
  id              UUID          PRIMARY KEY,

  run_id          UUID          NOT NULL,

  -- Uzman ajan kodu. CHECK ile sınırlı (bkz. constants).
  agent_code      VARCHAR(40)   NOT NULL
                                CONSTRAINT chk_expert_steps_agent
                                CHECK (agent_code IN (
                                  'data_quality',
                                  'performance',
                                  'root_cause',
                                  'risk_priority',
                                  'improvement_roadmap',
                                  'report_synthesis'
                                )),

  status          VARCHAR(20)   NOT NULL DEFAULT 'queued'
                                CONSTRAINT chk_expert_steps_status
                                CHECK (status IN ('queued', 'running', 'completed', 'failed')),

  output          JSONB         CONSTRAINT chk_expert_steps_output_object
                                CHECK (output IS NULL OR jsonb_typeof(output) = 'object'),

  safe_error_code VARCHAR(80),

  display_order   INTEGER       NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at    TIMESTAMPTZ,

  CONSTRAINT fk_expert_steps_run
    FOREIGN KEY (run_id) REFERENCES ai_expert_analysis_runs (id) ON DELETE CASCADE,
  CONSTRAINT uq_expert_steps_run_agent UNIQUE (run_id, agent_code)
);

CREATE INDEX IF NOT EXISTS idx_expert_steps_run
  ON ai_expert_analysis_steps (run_id, display_order ASC);

-- ─────────────────────────────────────────────────────────────────────────────
-- Şema versiyonu güncelleme
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO app_meta (key, value)
VALUES ('schema_version', '9')
ON CONFLICT (key)
DO UPDATE SET
  value      = EXCLUDED.value,
  updated_at = CURRENT_TIMESTAMP;
