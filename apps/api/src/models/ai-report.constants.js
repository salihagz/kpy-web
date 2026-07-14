'use strict';

/**
 * ai-report.constants.js — AI değerlendirme raporu modülü için izin verilen değer
 * sabitleri ve varsayılanları.
 *
 * Bu dosya SERVİS/API mantığı içermez. Amaç: migration CHECK constraint'leriyle ve
 * ileriki servislerle (WEB-10A2+) birebir tutarlı sabitleri tek yerde toplamak.
 * Böylece aynı string değerler servis/validasyon/testlerde tekrar yazılmaz ve
 * DB ile sürüklenmez.
 *
 * KONUM NOTU: Görev tanımında `apps/api/src/constants/` yolu önerilmiş olsa da,
 * projedeki mevcut sabit deseni `apps/api/src/models/*.constants.js` altındadır
 * (bkz. visit.constants.js, assessment.constants.js). Farklı bir standart
 * oluşturmamak için bu dosya da models/ altında, kardeş dosyalarla aynı desende
 * tanımlanmıştır.
 *
 * NOT: Bu dosyadaki listeler `database/migrations/007_ai_assessment_reports.sql`
 * içindeki CHECK constraint'lerle senkron tutulmalıdır.
 */

// ai_assessment_reports.status CHECK ile birebir.
const AI_REPORT_STATUSES = Object.freeze([
  'draft',
  'generating',
  'review',
  'approved',
  'failed',
  'superseded',
]);

// ai_assessment_reports.confidence_level CHECK ile birebir (NULL ayrıca serbest).
const AI_REPORT_CONFIDENCE_LEVELS = Object.freeze(['low', 'medium', 'high']);

// Migration status DEFAULT'u ile birebir.
const DEFAULT_AI_REPORT_STATUS = 'draft';

// Rapor üretiminde kullanılan prompt sürümü (izlenebilirlik).
const AI_REPORT_PROMPT_VERSION = 'kpy-report-v1';

// Varsayılan üretici. Bu aşamada dış model bağlantısı yok → 'mock'.
const AI_REPORT_DEFAULT_PROVIDER = 'mock';

// AI rapor yaşam döngüsü audit action'ları (WEB-10A4). Audit gürültüsünü azaltmak
// için per-satır SUPERSEDED audit'i yazılmaz; APPROVED audit'i supersede sayısını taşır.
const AI_REPORT_AUDIT_ACTIONS = Object.freeze({
  GENERATED: 'AI_REPORT_GENERATED',
  FAILED: 'AI_REPORT_FAILED',
  EDITED: 'AI_REPORT_EDITED',
  APPROVED: 'AI_REPORT_APPROVED',
  SUPERSEDED: 'AI_REPORT_SUPERSEDED',
});

module.exports = Object.freeze({
  AI_REPORT_STATUSES,
  AI_REPORT_CONFIDENCE_LEVELS,
  DEFAULT_AI_REPORT_STATUS,
  AI_REPORT_PROMPT_VERSION,
  AI_REPORT_DEFAULT_PROVIDER,
  AI_REPORT_AUDIT_ACTIONS,
});
