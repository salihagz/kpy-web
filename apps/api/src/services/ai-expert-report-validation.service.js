'use strict';

/**
 * ai-expert-report-validation.service.js — 25 bölümlü uzman raporunun ('2.0') düzenleme/onay
 * doğrulaması (§11).
 *
 *   validateExpertReportOutput(output) → onay/görüntüleme için yapı+güvenlik doğrular.
 *   buildEditedExpertReport(newOutput, prevOutput) → SKOR ve YAPI DEĞİŞTİRİLEMEZ kuralıyla,
 *     yalnız METİN alanlarını yeni değerlerden alıp geri kalanı ÖNCEKİ (otoritatif) rapordan
 *     korur; veri kalitesi uyarıları ve disclaimer SİLİNEMEZ. Güvenlik taraması uygulanır.
 */

const EXPERT_REPORT_SCHEMA_VERSION = '2.0';
const CODE_INVALID = 'EXPERT_REPORT_OUTPUT_INVALID';
const CODE_SECURITY = 'EXPERT_REPORT_OUTPUT_SECURITY_VIOLATION';

const FORBIDDEN_KEY_TOKENS = ['password', 'hash', 'salt', 'session', 'csrf', 'token', 'apikey', 'databaseurl', 'authorization', 'cookie', 'answeredby'];
const HTML_TAG_RE = /<\s*\/?\s*[a-zA-Z][^<>]*>/;
const DANGEROUS_RE = /(javascript:|onerror\s*=|onload\s*=|<\s*script\b|<\s*iframe\b)/i;
const CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

function _err(code, msg) { const e = new Error(msg); e.code = code; return e; }
function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function normalizeKey(k) { return String(k).toLowerCase().replace(/[^a-z0-9]/g, ''); }

function scanSecurity(node) {
  if (Array.isArray(node)) { node.forEach(scanSecurity); return; }
  if (isPlainObject(node)) {
    for (const key of Object.keys(node)) {
      const nk = normalizeKey(key);
      if (FORBIDDEN_KEY_TOKENS.some((t) => nk.includes(t))) throw _err(CODE_SECURITY, `Yasak alan adı: ${key}`);
      scanSecurity(node[key]);
    }
    return;
  }
  if (typeof node === 'string') {
    if (CONTROL_RE.test(node)) throw _err(CODE_SECURITY, 'Kontrol karakteri/null byte.');
    if (DANGEROUS_RE.test(node) || HTML_TAG_RE.test(node)) throw _err(CODE_SECURITY, 'Güvensiz HTML/JS içeriği.');
  }
}

function validateExpertReportOutput(output) {
  if (!isPlainObject(output)) throw _err(CODE_INVALID, 'Rapor düz JSON nesnesi olmalı.');
  scanSecurity(output);
  if (output.schemaVersion !== EXPERT_REPORT_SCHEMA_VERSION) throw _err(CODE_INVALID, `schemaVersion "${EXPERT_REPORT_SCHEMA_VERSION}" olmalı.`);
  if (!Array.isArray(output.sections) || output.sections.length !== 25) throw _err(CODE_INVALID, 'Rapor 25 bölüm içermelidir.');
  for (const s of output.sections) {
    if (!isPlainObject(s) || typeof s.title !== 'string' || !s.title.trim()) throw _err(CODE_INVALID, 'Bölüm başlığı boş olamaz.');
  }
  if (typeof output.disclaimer !== 'string' || !output.disclaimer.trim()) throw _err(CODE_INVALID, 'disclaimer silinemez.');
  // Veri kalitesi uyarıları bölümü korunmalı.
  const dq = output.sections.find((s) => s.title === 'Veri Kalitesi Uyarıları');
  if (!dq) throw _err(CODE_INVALID, 'Veri Kalitesi Uyarıları bölümü korunmalıdır.');
  if (!isPlainObject(output.overallAssessment)) throw _err(CODE_INVALID, 'overallAssessment korunmalıdır.');
  return output;
}

function _cleanStr(s) {
  if (typeof s !== 'string') return s;
  return s.replace(/\r\n?/g, '\n').replace(/\t+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Bölüm türüne göre YALNIZ metin alanlarını yeni içerikten alır; skor/kod/yapı korunur.
function _mergeSection(prev, next) {
  if (!isPlainObject(next) || next.title !== prev.title || next.kind !== prev.kind) return prev; // yapı değişmez
  const out = { title: prev.title, kind: prev.kind, content: prev.content };
  const pc = prev.content; const nc = next.content;
  switch (prev.kind) {
    case 'text':
      out.content = typeof nc === 'string' ? _cleanStr(nc) : pc;
      break;
    case 'list':
      out.content = Array.isArray(pc) ? pc.map((it, i) => ({ text: (Array.isArray(nc) && nc[i] && typeof nc[i].text === 'string') ? _cleanStr(nc[i].text) : it.text })) : pc;
      break;
    case 'detailList':
      out.content = Array.isArray(pc) ? pc.map((it, i) => {
        const n = Array.isArray(nc) ? nc[i] : null;
        return { title: n && typeof n.title === 'string' ? _cleanStr(n.title) : it.title, detail: n && typeof n.detail === 'string' ? _cleanStr(n.detail) : it.detail, dimensionCode: it.dimensionCode, score: it.score };
      }) : pc;
      break;
    case 'riskList':
      out.content = Array.isArray(pc) ? pc.map((it, i) => {
        const n = Array.isArray(nc) ? nc[i] : null;
        return { title: n && typeof n.title === 'string' ? _cleanStr(n.title) : it.title, severity: it.severity, detail: n && typeof n.detail === 'string' ? _cleanStr(n.detail) : it.detail };
      }) : pc;
      break;
    case 'actionList':
      out.content = Array.isArray(pc) ? pc.map((it, i) => {
        const n = Array.isArray(nc) ? nc[i] : null;
        return {
          title: n && typeof n.title === 'string' ? _cleanStr(n.title) : it.title,
          priority: it.priority, responsibleRole: n && typeof n.responsibleRole === 'string' ? _cleanStr(n.responsibleRole) : it.responsibleRole,
          timeframe: it.timeframe, kpi: n && typeof n.kpi === 'string' ? _cleanStr(n.kpi) : it.kpi,
          dependency: n && typeof n.dependency === 'string' ? _cleanStr(n.dependency) : it.dependency,
          expectedBenefit: n && typeof n.expectedBenefit === 'string' ? _cleanStr(n.expectedBenefit) : it.expectedBenefit,
          rationale: n && typeof n.rationale === 'string' ? _cleanStr(n.rationale) : it.rationale,
        };
      }) : pc;
      break;
    case 'roadmapList':
      out.content = Array.isArray(pc) ? pc.map((it, i) => ({ order: it.order, action: (Array.isArray(nc) && nc[i] && typeof nc[i].action === 'string') ? _cleanStr(nc[i].action) : it.action, dimensionCode: it.dimensionCode })) : pc;
      break;
    case 'kpiList':
      out.content = Array.isArray(pc) ? pc.map((it, i) => {
        const n = Array.isArray(nc) ? nc[i] : null;
        return { name: n && typeof n.name === 'string' ? _cleanStr(n.name) : it.name, dimensionCode: it.dimensionCode, target: n && typeof n.target === 'string' ? _cleanStr(n.target) : it.target };
      }) : pc;
      break;
    // scoredList, keyValue, warningList → SKOR/UYARI korunur (düzenlenemez/silinemez).
    default:
      out.content = pc;
  }
  return out;
}

function buildEditedExpertReport(newOutput, prevOutput) {
  if (!isPlainObject(prevOutput)) throw _err(CODE_INVALID, 'Önceki rapor bulunamadı.');
  if (!isPlainObject(newOutput)) throw _err(CODE_INVALID, 'Düzenleme gövdesi nesne olmalı.');
  scanSecurity(newOutput);

  const prev = prevOutput;
  const prevSections = Array.isArray(prev.sections) ? prev.sections : [];
  const nextSections = Array.isArray(newOutput.sections) ? newOutput.sections : [];

  const merged = {
    schemaVersion: EXPERT_REPORT_SCHEMA_VERSION,       // sabit
    reportType: prev.reportType,
    analysisType: prev.analysisType,
    overallAssessment: prev.overallAssessment,          // SKORLAR DEĞİŞMEZ
    sections: prevSections.map((s, i) => _mergeSection(s, nextSections[i])),
    disclaimer: prev.disclaimer,                        // SİLİNEMEZ
  };
  return validateExpertReportOutput(merged);
}

module.exports = {
  validateExpertReportOutput,
  buildEditedExpertReport,
  EXPERT_REPORT_SCHEMA_VERSION,
  CODE_INVALID,
  CODE_SECURITY,
};
