'use strict';

/**
 * assessment.constants.js — Değerlendirme modülü için izin verilen değer sabitleri.
 *
 * Bu dosya SERVİS/API mantığı içermez. Amaç: migration CHECK constraint'leriyle
 * birebir tutarlı sabitleri tek yerde toplamak (score_type, assessment_status,
 * maturity_level). İleriki aşamalarda (WEB-08B+) validasyon ve testler bu
 * sabitleri kullanır.
 *
 * NOT: Bu dosyadaki listeler `database/migrations/006_visits_assessments.sql`
 * içindeki CHECK constraint'lerle senkron tutulmalıdır.
 */

// assessments.assessment_status CHECK ile birebir.
const ASSESSMENT_STATUSES = Object.freeze([
  'draft',
  'in_progress',
  'completed',
  'approved',
  'archived',
]);

// assessment_criteria.score_type CHECK ile birebir.
const SCORE_TYPES = Object.freeze(['numeric', 'boolean', 'scale', 'text']);

// assessment_summary.maturity_level CHECK ile birebir.
// Masaüstü 4 seviyeye (başlangıç/gelişen/olgun/lider) karşılık web tarafında
// 5 seviyeli, sektör standardına yakın İngilizce olgunluk ölçeği benimsendi.
const MATURITY_LEVELS = Object.freeze([
  'initial',
  'developing',
  'managed',
  'optimized',
  'leading',
]);

// Migration DEFAULT değerleriyle birebir.
const DEFAULT_ASSESSMENT_STATUS = 'draft';
const DEFAULT_SCORE_TYPE = 'scale';

module.exports = Object.freeze({
  ASSESSMENT_STATUSES,
  SCORE_TYPES,
  MATURITY_LEVELS,
  DEFAULT_ASSESSMENT_STATUS,
  DEFAULT_SCORE_TYPE,
});
