'use strict';

/**
 * visit.constants.js — Ziyaret modülü için izin verilen değer sabitleri.
 *
 * Bu dosya SERVİS/API mantığı içermez. Amaç: migration CHECK constraint'leriyle
 * birebir tutarlı sabitleri tek yerde toplamak. Böylece ileriki aşamalarda
 * (WEB-08B servis/repository, validasyon, testler) aynı listeler tekrar
 * tanımlanmaz ve DB ile sürüklenmez.
 *
 * NOT: Bu dosyadaki listeler `database/migrations/006_visits_assessments.sql`
 * içindeki CHECK constraint'lerle senkron tutulmalıdır.
 */

// visits.visit_type CHECK ile birebir.
const VISIT_TYPES = Object.freeze(['onsite', 'remote', 'hybrid', 'follow_up']);

// visits.visit_status CHECK ile birebir.
const VISIT_STATUSES = Object.freeze(['planned', 'in_progress', 'completed', 'cancelled']);

// Migration DEFAULT değerleriyle birebir.
const DEFAULT_VISIT_TYPE = 'onsite';
const DEFAULT_VISIT_STATUS = 'planned';

module.exports = Object.freeze({
  VISIT_TYPES,
  VISIT_STATUSES,
  DEFAULT_VISIT_TYPE,
  DEFAULT_VISIT_STATUS,
});
