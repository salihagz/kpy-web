'use strict';

/**
 * mock-expert-analysis.service.js — Deterministik, dış bağlantısız YZ uzman analizi motoru (§6,§8).
 *
 * Gerçek bir dış model çağrısı YAPMAZ. Orchestrator'ın ürettiği MİNİMİZE snapshot'tan
 * (skor + boyut + açık uçlu sinyal + kıyaslama; PII/secret İÇERMEZ) tamamen deterministik,
 * §8 yapısına uygun bir uzman analizi çıktısı üretir. Aynı girdi → aynı çıktı; rastgelelik/zaman yok.
 *
 * SAYISAL + NİTEL BİRLİKTE: yüksek sayısal skora rağmen açık uçlu "sorun/kök-neden" sinyali olan
 * boyutlar contradictions[] olarak RAPORLANIR (gizlenmez).
 */

const {
  EXPERT_ANALYSIS_SCHEMA_VERSION,
} = require('../models/ai-expert-analysis.constants');

const STRENGTH_MIN = 60;          // güçlü yön eşiği (0-100)
const DEVELOPMENT_MAX = 60;       // gelişim alanı eşiği
const CONTRADICTION_SCORE_MIN = 65; // yüksek skor sayılan eşik (çelişki tespiti)
const MAX_HL = 3;

const DISCLAIMER =
  'Bu analiz yapay zekâ destekli karar desteği sunar; nihai değerlendirme yetkili insan uzman tarafından yapılmalıdır.';

function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
function pct(v) { return `%${Math.round(isNum(v) ? v : 0)}`; }
function round1(v) { return isNum(v) ? Math.round(v * 10) / 10 : null; }

function scoredDims(dims) {
  return dims.filter((d) => d && typeof d.code === 'string' && isNum(d.score));
}

function buildExpertAnalysis(snapshot = {}) {
  const analysisType = typeof snapshot.analysisType === 'string' ? snapshot.analysisType : 'detailed_performance';
  const overall = snapshot.overall || {};
  const dims = Array.isArray(snapshot.dimensions) ? snapshot.dimensions : [];
  const oe = snapshot.openEnded || {};
  const prev = snapshot.previous || null;
  const inputWarnings = Array.isArray(snapshot.dataQualityWarnings) ? snapshot.dataQualityWarnings : [];

  const scoreOutOf100 = round1(overall.scoreOutOf100);
  const scoreOutOf5 = isNum(overall.scoreOutOf5) ? Math.round(overall.scoreOutOf5 * 100) / 100 : (scoreOutOf100 !== null ? Math.round((scoreOutOf100 / 20) * 100) / 100 : null);
  const maturityLevel = typeof overall.maturityLevel === 'string' ? overall.maturityLevel : null;
  const criteriaPct = isNum(overall.criteriaCompletionPct) ? overall.criteriaCompletionPct : 0;
  const dimensionPct = isNum(overall.dimensionCompletionPct) ? overall.dimensionCompletionPct : 0;

  const scored = scoredDims(dims);
  const byDesc = [...scored].sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  const byAsc = [...scored].sort((a, b) => a.score - b.score || a.code.localeCompare(b.code));

  const strengths = byDesc
    .filter((d) => d.score >= STRENGTH_MIN)
    .slice(0, MAX_HL)
    .map((d) => ({
      title: `${d.name} boyutunda güçlü performans`,
      detail: `${d.name} (${d.code}) boyutunda ${round1(d.score)} puan; kurumsal güçlü alan.`,
      dimensionCode: d.code,
      score: round1(d.score),
    }));

  const strengthCodes = new Set(strengths.map((s) => s.dimensionCode));
  const developmentAreas = byAsc
    .filter((d) => d.score < DEVELOPMENT_MAX && !strengthCodes.has(d.code))
    .slice(0, MAX_HL)
    .map((d) => ({
      title: `${d.name} boyutunda gelişim fırsatı`,
      detail: `${d.name} (${d.code}) boyutunda ${round1(d.score)} puan; hedefli iyileştirme önerilir.`,
      dimensionCode: d.code,
      score: round1(d.score),
    }));

  // ÇELİŞKİLER: yüksek sayısal skor + açık uçlu sorun sinyali.
  const contradictions = scored
    .filter((d) => d.hasProblemSignal === true && d.score >= CONTRADICTION_SCORE_MIN)
    .slice(0, 8)
    .map((d) => ({
      title: `${d.name}: yüksek skor, açık uçlu sorun sinyali`,
      detail: `${d.name} (${d.code}) boyutunda sayısal skor ${round1(d.score)} yüksek olmasına karşın açık uçlu yanıtlarda süreç/kök-neden sorunu belirtilmiş. Çelişki yönetim değerlendirmesine sunulur.`,
      dimensionCode: d.code,
      numericScore: round1(d.score),
    }));

  // KÖK NEDENLER: gelişim alanları + sorun sinyalli boyutlar.
  const rootCauseDims = scored
    .filter((d) => d.hasProblemSignal === true || d.score < DEVELOPMENT_MAX)
    .sort((a, b) => a.score - b.score || a.code.localeCompare(b.code))
    .slice(0, 5);
  const rootCauses = rootCauseDims.map((d) => ({
    title: `${d.name} boyutunda temel neden`,
    detail: `${d.name} (${d.code}) boyutunda ${round1(d.score)} puan ve açık uçlu ${d.hasProblemSignal ? 'sorun sinyali mevcut' : 'sinyal yok'}; süreç olgunluğu ve sahiplik gözden geçirilmeli.`,
    dimensionCode: d.code,
  }));

  // RİSKLER.
  const risks = [];
  if (criteriaPct < 50) risks.push({ title: 'Veri kapsamı riski', severity: 'high', detail: `Kriter tamamlanma oranı ${pct(criteriaPct)} ile düşük; sonuçlar kısmi.` });
  else if (criteriaPct < 80) risks.push({ title: 'Veri kapsamı riski', severity: 'medium', detail: `Kriter tamamlanma oranı ${pct(criteriaPct)}; kapsam kısmi.` });
  if (scoreOutOf100 !== null && scoreOutOf100 < 40) risks.push({ title: 'Performans riski', severity: 'high', detail: `Genel skor ${scoreOutOf100} kritik seviyede.` });
  else if (scoreOutOf100 !== null && scoreOutOf100 < 60) risks.push({ title: 'Gelişim riski', severity: 'medium', detail: `Genel skor ${scoreOutOf100}; belirgin gelişim alanı.` });
  for (const c of contradictions.slice(0, 3)) {
    risks.push({ title: `${c.dimensionCode} çelişki riski`, severity: 'medium', detail: 'Sayısal skor ile nitel bulgu çelişiyor; karar öncesi doğrulanmalı.' });
  }

  // HIZLI KAZANIMLAR.
  const quickWins = developmentAreas.slice(0, 3).map((d) => ({
    title: `${d.dimensionCode} için hızlı iyileştirme`,
    detail: `${d.title} kapsamında 30 gün içinde uygulanabilir hızlı kazanım.`,
    dimensionCode: d.dimensionCode,
    expectedBenefit: 'Kısa vadede ölçülebilir iyileşme',
  }));

  // ÖNCELİKLİ AKSİYONLAR (sorumlu rol/zaman/KPI/bağımlılık/fayda ile).
  const priorityActions = rootCauseDims.slice(0, 5).map((d, i) => ({
    title: `${d.name} boyutunu iyileştir`,
    priority: i + 1,
    responsibleRole: 'İlgili birim yöneticisi',
    timeframe: i < 2 ? 'short' : 'medium',
    kpi: `${d.code} boyut skorunda +10 puan`,
    dependency: i === 0 ? 'Üst yönetim onayı' : `Aksiyon ${i} tamamlanması`,
    expectedBenefit: 'Olgunluk seviyesinde ilerleme',
    rationale: `${d.name} (${d.code}) boyutunda skor ${round1(d.score)}; hedefli müdahale önceliklidir.`,
    relatedDimensionCodes: [d.code],
  }));

  // YOL HARİTASI.
  const mkRoadmap = (titlePrefix, source) => source.map((d, i) => ({
    order: i + 1,
    action: `${titlePrefix}: ${d.name} (${d.code})`,
    dimensionCode: d.code,
  }));
  const roadmap = {
    thirtyDays: mkRoadmap('30 gün', developmentAreas.map((d) => ({ name: d.title, code: d.dimensionCode })).slice(0, 3)),
    ninetyDays: mkRoadmap('90 gün', rootCauseDims.slice(0, 3)),
    sixMonths: mkRoadmap('6 ay', rootCauseDims.slice(0, 2)),
    twelveMonths: [{ order: 1, action: '12 ay: kurumsal performans yönetim sistemini olgunlaştır', dimensionCode: null }],
  };

  // KPI ÖNERİLERİ.
  const recommendedKpis = scored.slice(0, 8).map((d) => ({
    name: `${d.name} olgunluk skoru`,
    dimensionCode: d.code,
    target: `${Math.min(100, Math.round(d.score) + 10)} puan`,
  }));

  // DESTEK İHTİYAÇLARI.
  const supportNeeds = developmentAreas.map((d) => ({
    title: `${d.dimensionCode} için uzman desteği`,
    detail: `${d.title} kapsamında dış/iç uzman desteği değerlendirilmeli.`,
  }));

  // YÖNETİM SORULARI.
  const questionsForManagement = [
    ...contradictions.map((c) => `${c.dimensionCode} boyutunda yüksek skora karşın belirtilen süreç sorunu nasıl açıklanıyor?`),
    ...developmentAreas.map((d) => `${d.dimensionCode} boyutunda iyileştirme için hangi kaynaklar ayrılacak?`),
  ].slice(0, 10);

  // VERİ KALİTESİ UYARILARI (input'tan sade taşınır, tekrarsız).
  const seen = new Set();
  const dataQualityWarnings = [];
  for (const w of inputWarnings) {
    if (!w || typeof w.code !== 'string' || seen.has(w.code)) continue;
    seen.add(w.code);
    dataQualityWarnings.push({ code: w.code, message: typeof w.message === 'string' ? w.message.slice(0, 500) : '' });
  }
  if (isNum(oe.percentage) && oe.percentage < 100) {
    dataQualityWarnings.push({ code: 'OPEN_ENDED_INCOMPLETE', message: `Açık uçlu tamamlanma ${pct(oe.percentage)}.` });
  }
  if (criteriaPct < 100) {
    dataQualityWarnings.push({ code: 'CRITERIA_INCOMPLETE', message: `Kriter tamamlanma ${pct(criteriaPct)}.` });
  }

  // LİMİTASYONLAR.
  const limitations = [
    'Analiz yalnızca girilen değerlendirme verisine dayanır; dış/sektör benchmark üretilmez.',
    'Açık uçlu yanıtların yorumu ham metin analizine değil, yapısal sinyallere dayanır.',
  ];

  // GÜVEN / VERİ TAMLIĞI.
  let confidenceLevel;
  if (criteriaPct < 50) confidenceLevel = 'low';
  else if (criteriaPct < 80 || (isNum(oe.percentage) && oe.percentage < 60)) confidenceLevel = 'medium';
  else confidenceLevel = 'high';
  const dataCompleteness = Math.round((criteriaPct + dimensionPct + (isNum(oe.percentage) ? oe.percentage : 0)) / 3);

  // KEY FINDINGS + EXECUTIVE SUMMARY.
  const keyFindings = [];
  if (scoreOutOf100 !== null) keyFindings.push(`Genel skor ${scoreOutOf100}/100 (${scoreOutOf5}/5), olgunluk: ${maturityLevel || 'belirlenmedi'}.`);
  if (strengths[0]) keyFindings.push(`En güçlü alan: ${strengths[0].dimensionCode}.`);
  if (developmentAreas[0]) keyFindings.push(`En açık gelişim alanı: ${developmentAreas[0].dimensionCode}.`);
  if (contradictions[0]) keyFindings.push(`Sayısal-nitel çelişki tespit edildi: ${contradictions.map((c) => c.dimensionCode).join(', ')}.`);
  if (prev && isNum(prev.scoreOutOf100)) keyFindings.push(`Önceki döneme göre değişim: ${round1(scoreOutOf100 - prev.scoreOutOf100)} puan.`);

  const executiveSummary =
    `Kurumsal performans genel skoru ${scoreOutOf100 !== null ? scoreOutOf100 : 'hesaplanamadı'}/100`
    + `${scoreOutOf5 !== null ? ` (${scoreOutOf5}/5)` : ''}, olgunluk seviyesi ${maturityLevel || 'belirlenmedi'}. `
    + `Kriter tamamlanma ${pct(criteriaPct)}, açık uçlu tamamlanma ${pct(isNum(oe.percentage) ? oe.percentage : 0)}. `
    + (contradictions.length > 0
        ? `${contradictions.length} boyutta sayısal skor ile açık uçlu bulgular arasında çelişki raporlanmıştır. `
        : 'Sayısal ve nitel bulgular tutarlıdır. ')
    + 'Öncelikli aksiyonlar ve yol haritası aşağıda sunulmuştur.';

  return {
    schemaVersion: EXPERT_ANALYSIS_SCHEMA_VERSION,
    analysisType,
    executiveSummary,
    overallAssessment: {
      scoreOutOf100,
      scoreOutOf5,
      maturityLevel,
      confidenceLevel,
      dataCompleteness,
    },
    keyFindings,
    strengths,
    developmentAreas,
    contradictions,
    rootCauses,
    risks,
    quickWins,
    priorityActions,
    roadmap,
    supportNeeds,
    recommendedKpis,
    questionsForManagement,
    dataQualityWarnings,
    limitations,
    humanReviewNotes: '',
    disclaimer: DISCLAIMER,
  };
}

/** Mock uzman sağlayıcısı. API anahtarı GEREKTİRMEZ; tamamen offline. */
function createMockExpertProvider(config = {}) {
  const modelName = (config.modelName && String(config.modelName).trim()) || 'kpy-mock-expert-1';
  return {
    name: 'mock',
    modelName,
    // eslint-disable-next-line no-unused-vars
    async generateExpertAnalysis(snapshot, generationOptions) {
      return buildExpertAnalysis(snapshot || {});
    },
  };
}

module.exports = {
  createMockExpertProvider,
  buildExpertAnalysis,
  DISCLAIMER,
};
