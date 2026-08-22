-- 008_open_ended_questions.sql — Açık uçlu kurumsal değerlendirme soruları ve yanıtları
-- Amaç: Sayısal kriterlere ek olarak, kurumun gerçek sorunlarını/darboğazlarını/iyileştirme
--   ihtiyaçlarını serbest metinle toplamak. Sorular şablona (template) bağlıdır; yanıtlar
--   değerlendirmeye (assessment) bağlıdır.
--
-- Genel ilkeler (006/007 ile uyumlu):
--   * UUID PK'ler uygulama katmanında üretilir (crypto.randomUUID); DB default yok.
--   * TIMESTAMPTZ; enum benzeri alanlar CHECK ile değil, uygulama/validation ile sınırlanır.
--   * Fiziksel silme yerine is_active kullanılır (soru seti korunur).
--   * Kullanıcı silinse bile iş kaydı korunur → user FK ON DELETE SET NULL.
--   * Yanıt, değerlendirmenin çocuğudur → assessment silinirse yanıtları da gider (CASCADE).

-- ─────────────────────────────────────────────────────────────────────────────
-- open_ended_questions — şablona bağlı açık uçlu soru seti
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS open_ended_questions (
  id             UUID PRIMARY KEY,
  template_id    UUID NOT NULL REFERENCES assessment_templates (id) ON DELETE CASCADE,
  dimension_code VARCHAR(30),                       -- NULL ise genel soru
  question_code  VARCHAR(50)  NOT NULL,
  question_text  TEXT         NOT NULL,
  help_text      TEXT,
  is_required    BOOLEAN      NOT NULL DEFAULT false,
  display_order  INTEGER      NOT NULL DEFAULT 0,
  max_length     INTEGER      NOT NULL DEFAULT 2000,
  is_active      BOOLEAN      NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT uq_open_ended_q_template_code UNIQUE (template_id, question_code),
  CONSTRAINT ck_open_ended_q_text          CHECK (length(btrim(question_text)) > 0),
  CONSTRAINT ck_open_ended_q_maxlen        CHECK (max_length BETWEEN 100 AND 8000)
);

CREATE INDEX IF NOT EXISTS idx_open_ended_q_template ON open_ended_questions (template_id);
CREATE INDEX IF NOT EXISTS idx_open_ended_q_active   ON open_ended_questions (template_id, is_active);

-- ─────────────────────────────────────────────────────────────────────────────
-- assessment_open_ended_answers — değerlendirmeye bağlı yanıtlar
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS assessment_open_ended_answers (
  id            UUID PRIMARY KEY,
  assessment_id UUID NOT NULL REFERENCES assessments (id) ON DELETE CASCADE,
  question_id   UUID NOT NULL REFERENCES open_ended_questions (id) ON DELETE CASCADE,
  answer_text   TEXT,
  answered_by   UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT uq_open_ended_a_assessment_question UNIQUE (assessment_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_open_ended_a_assessment ON assessment_open_ended_answers (assessment_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Şema versiyonu güncelleme
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO app_meta (key, value)
VALUES ('schema_version', '8')
ON CONFLICT (key)
DO UPDATE SET
  value      = EXCLUDED.value,
  updated_at = CURRENT_TIMESTAMP;
