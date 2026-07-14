'use strict';

/**
 * mock-ai-provider.service.js — Deterministik, dış bağlantısız AI sağlayıcısı (WEB-10A3).
 *
 * Gerçek bir dış model çağrısı YAPMAZ. Yalnız WEB-10A2 rapor input snapshot'ından
 * (assessment-report-input.service çıktısı) türetilen KURALLI ve TAMAMEN DETERMİNİSTİK
 * bir yapılandırılmış rapor üretir: aynı girdi → aynı çıktı. Rastgelelik veya zaman
 * kaynağı kullanılmaz; girdi mutate edilmez; çıktı sade JSON nesnesidir.
 *
 * Not: Bu üretici çıktıyı DB'ye yazmaz ve günlüğe basmaz. Doğrulama/temizleme
 * ai-report-validation.service tarafından ayrıca yapılır.
 */

const { AI_REPORT_OUTPUT_SCHEMA_VERSION } = require('../models/ai-report-output.constants');

// Grounding ile tutarlı eşikler: skoru 40 altındaki boyut güçlü yön, 80 ve üstündeki
// boyut gelişim alanı olarak SUNULMAZ (çıktı kaynak skorla çelişmesin).
const STRENGTH_MIN_SCORE = 40;
const DEVELOPMENT_MAX_SCORE = 80;
const MAX_HIGHLIGHTS = 3;
const RELIABLE_SAMPLE = 5;
const WARNING_MSG_MAX = 500;
const MAX_WARNINGS = 15;

const MATURITY_TR = Object.freeze({
  initial: 'Başlangıç',
  developing: 'Gelişen',
  managed: 'Yönetilen',
  optimized: 'Optimize',
  leading: 'Lider',
});

const DISCLAIMER_TEXT =
  'Bu rapor yapay zekâ destekli karar desteği sunar; nihai değerlendirme yetkili uzman tarafından yapılmalıdır.';

function isFiniteNumber(v) { return typeof v === 'number' && Number.isFinite(v); }
function pct(ratio) { return `%${Math.round((isFiniteNumber(ratio) ? ratio : 0) * 100)}`; }
function fmt(n) { return isFiniteNumber(n) ? String(n) : 'yok'; }

function dimEvidence(name, score, peerAverage) {
  let text = `${name} boyutunda ${score} puan`;
  if (isFiniteNumber(peerAverage)) text += `, benzerlerin ortalaması ${peerAverage}`;
  return text + '.';
}

function buildMockReport(snapshot) {
  const company = snapshot.company || {};
  const summary = snapshot.summary || {};
  const coverage = snapshot.coverage || {};
  const comparison = snapshot.comparison || {};
  const inputWarnings = Array.isArray(snapshot.dataQualityWarnings) ? snapshot.dataQualityWarnings : [];

  const strongest = Array.isArray(comparison.strongestDimensions) ? comparison.strongestDimensions : [];
  const weakest = Array.isArray(comparison.weakestDimensions) ? comparison.weakestDimensions : [];
  const compDims = Array.isArray(comparison.dimensions) ? comparison.dimensions : [];
  const sampleCount = isFiniteNumber(comparison.sampleCount) ? comparison.sampleCount : 0;
  const overallScore = isFiniteNumber(summary.overallScore) ? summary.overallScore : null;
  const criteriaRatio = isFiniteNumber(coverage.criteriaCompletionRatio) ? coverage.criteriaCompletionRatio : 0;

  // Boyut koduna göre peer ortalaması.
  const peerAvgByCode = new Map();
  for (const d of compDims) {
    if (d && typeof d.code === 'string') peerAvgByCode.set(d.code, isFiniteNumber(d.peerAverage) ? d.peerAverage : null);
  }

  // Güçlü yönler: en yüksek skorlu boyutlar (≥40), en fazla 3.
  const strengthDims = strongest
    .filter((d) => d && typeof d.code === 'string' && isFiniteNumber(d.currentScore) && d.currentScore >= STRENGTH_MIN_SCORE)
    .slice(0, MAX_HIGHLIGHTS);
  const strengthCodes = new Set(strengthDims.map((d) => d.code));
  const strengths = strengthDims.map((d) => ({
    title: `${d.name} boyutunda güçlü performans`,
    evidence: dimEvidence(d.name, d.currentScore, peerAvgByCode.get(d.code)),
    dimensionCode: d.code,
    score: d.currentScore,
  }));

  // Gelişim alanları: en düşük skorlu boyutlar (<80), güçlü yönlerle çakışmayan, en fazla 3.
  const devDims = weakest
    .filter((d) => d && typeof d.code === 'string' && isFiniteNumber(d.currentScore)
      && d.currentScore < DEVELOPMENT_MAX_SCORE && !strengthCodes.has(d.code))
    .slice(0, MAX_HIGHLIGHTS);
  const developmentAreas = devDims.map((d) => ({
    title: `${d.name} boyutunda gelişim fırsatı`,
    evidence: dimEvidence(d.name, d.currentScore, peerAvgByCode.get(d.code)),
    dimensionCode: d.code,
    score: d.currentScore,
  }));

  // Riskler: deterministik kurallar, aynı risk bir kez.
  const risks = [];
  if (criteriaRatio < 0.5) {
    risks.push({ title: 'Veri kapsamı riski', severity: 'high', evidence: `Kriter tamamlanma oranı ${pct(criteriaRatio)} ile düşük.` });
  } else if (criteriaRatio < 0.8) {
    risks.push({ title: 'Veri kapsamı riski', severity: 'medium', evidence: `Kriter tamamlanma oranı ${pct(criteriaRatio)}; kapsam kısmi.` });
  }
  if (overallScore !== null && overallScore < 40) {
    risks.push({ title: 'Performans riski', severity: 'high', evidence: `Genel skor ${overallScore} ile kritik seviyede.` });
  } else if (overallScore !== null && overallScore < 60) {
    risks.push({ title: 'Gelişim riski', severity: 'medium', evidence: `Genel skor ${overallScore}; gelişim alanı belirgin.` });
  }
  if (sampleCount < RELIABLE_SAMPLE) {
    risks.push({ title: 'Kıyaslama güveni riski', severity: 'medium', evidence: `Kıyaslama yalnız ${sampleCount} benzer değerlendirmeye dayanıyor.` });
  }

  // Öncelikli aksiyonlar: gelişim alanları üzerinden, en fazla 3; ilk iki kısa vade.
  const priorityActions = devDims.map((d, i) => ({
    title: `${d.name} boyutunu geliştir`,
    priority: i + 1,
    timeframe: i < 2 ? 'short' : 'medium',
    rationale: `${d.name} boyutunda skor ${d.currentScore}; hedefli iyileştirme önerilir.`,
    relatedDimensionCodes: [d.code],
  }));

  // Kıyaslama yorumu: sektör ortalaması / percentile uydurulmaz.
  let comparisonCommentary;
  if (sampleCount === 0) {
    comparisonCommentary = 'Karşılaştırma için yeterli benzer değerlendirme bulunmuyor; bulgular yalnız firma içi verilere dayanıyor.';
  } else if (sampleCount < RELIABLE_SAMPLE) {
    comparisonCommentary = `Karşılaştırma verisi sınırlı (${sampleCount} benzer değerlendirme); sonuçlar temkinli yorumlanmalıdır.`;
  } else {
    const ov = comparison.overall || {};
    const cur = isFiniteNumber(ov.currentScore) ? ov.currentScore : overallScore;
    const peerAvg = isFiniteNumber(ov.peerAverage) ? ov.peerAverage : null;
    const diff = isFiniteNumber(ov.difference) ? ov.difference : null;
    comparisonCommentary = `Genel skor ${fmt(cur)}, ${sampleCount} benzer değerlendirmenin ortalaması ${fmt(peerAvg)}`
      + (diff !== null ? ` (fark ${diff >= 0 ? '+' : ''}${diff}).` : '.');
  }

  // Yol haritası: öncelikli aksiyonların vadesine göre.
  const shortTermRoadmap = priorityActions
    .filter((a) => a.timeframe === 'short')
    .map((a, i) => ({ order: i + 1, action: a.title }));
  let mediumTermRoadmap = priorityActions
    .filter((a) => a.timeframe === 'medium')
    .map((a, i) => ({ order: i + 1, action: a.title }));
  if (mediumTermRoadmap.length === 0) {
    mediumTermRoadmap = [{ order: 1, action: 'Sonuçları periyodik olarak gözden geçirin ve iyileştirme planını güncelleyin.' }];
  }

  // Veri kalitesi uyarıları: input'tan sade taşınır, tekrarlar kaldırılır, limit uygulanır.
  const seenCodes = new Set();
  const dataQualityWarnings = [];
  for (const w of inputWarnings) {
    if (!w || typeof w.code !== 'string' || seenCodes.has(w.code)) continue;
    seenCodes.add(w.code);
    const message = typeof w.message === 'string' ? w.message.slice(0, WARNING_MSG_MAX) : '';
    dataQualityWarnings.push({ code: w.code, message });
    if (dataQualityWarnings.length >= MAX_WARNINGS) break;
  }

  // Güven düzeyi: deterministik.
  let confidenceLevel;
  if (criteriaRatio < 0.5) confidenceLevel = 'low';
  else if (criteriaRatio < 0.8 || sampleCount < RELIABLE_SAMPLE) confidenceLevel = 'medium';
  else confidenceLevel = 'high';

  const maturityLabel = MATURITY_TR[summary.maturityLevel] || 'belirlenmedi';
  const scoreText = overallScore !== null ? String(overallScore) : 'hesaplanamadı';
  const companyName = typeof company.name === 'string' && company.name.trim() ? company.name : 'Firma';
  const executiveSummary =
    `${companyName} için genel olgunluk skoru ${scoreText} (${maturityLabel}). `
    + `Kriter tamamlanma oranı ${pct(criteriaRatio)}. `
    + `Kıyaslama ${sampleCount} benzer değerlendirmeye dayanıyor.`;

  return {
    schemaVersion: AI_REPORT_OUTPUT_SCHEMA_VERSION,
    executiveSummary,
    strengths,
    developmentAreas,
    risks,
    priorityActions,
    comparisonCommentary,
    shortTermRoadmap,
    mediumTermRoadmap,
    dataQualityWarnings,
    confidenceLevel,
    disclaimer: DISCLAIMER_TEXT,
  };
}

/**
 * Mock sağlayıcı örneği. API anahtarı GEREKTİRMEZ.
 * config: { modelName?, apiKey?, timeoutMs? } (apiKey mock için kullanılmaz)
 */
function createMockAiProvider(config = {}) {
  const modelName = (config.modelName && String(config.modelName).trim()) || 'kpy-mock-report-1';
  return {
    name: 'mock',
    modelName,
    // eslint-disable-next-line no-unused-vars
    async generateStructuredReport(input, generationOptions) {
      // Girdi salt-okunur kullanılır; mutate edilmez.
      return buildMockReport(input || {});
    },
  };
}

module.exports = {
  createMockAiProvider,
  buildMockReport,
  DISCLAIMER_TEXT,
};
