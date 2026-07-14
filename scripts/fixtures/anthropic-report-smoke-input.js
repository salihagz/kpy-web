'use strict';

/**
 * anthropic-report-smoke-input.js — Anthropic/Claude smoke testi için SENTETİK
 * (tamamen uydurma) rapor input snapshot'ı (WEB-10B2A).
 *
 * Bu fixture:
 *   * YALNIZ sentetik veri içerir. Gerçek firma, gerçek kişi, e-posta, kullanıcı adı,
 *     UUID veya secret İÇERMEZ.
 *   * `assessment-report-input.service` çıktısıyla aynı şekle sahiptir; mock ve
 *     anthropic sağlayıcılarının beklediği alanları taşır.
 *   * Deterministiktir: aynı çağrı aynı sonucu verir (rastgelelik/zaman yok).
 *   * `getSmokeFixtureInput()` her çağrıda GÜVENLİ bir DERİN KOPYA döndürür; dahili
 *     şablon donduruludur (deep-frozen), böylece çağıran taraf kaynağı mutate edemez.
 *
 * Bu dosya DB'ye yazmaz, ağ çağrısı yapmaz ve public seed'i değiştirmez.
 */

// 8 boyut: code / name / score / completionRatio. (Görev tanımındaki değerler.)
const DIMENSIONS = [
  { code: 'STRATEGY', name: 'Strateji', score: 78, completionRatio: 0.9 },
  { code: 'PROCESS', name: 'Süreç Yönetimi', score: 62, completionRatio: 0.85 },
  { code: 'DIGITAL', name: 'Dijital Altyapı', score: 74, completionRatio: 0.9 },
  { code: 'DATA', name: 'Veri Yönetimi', score: 55, completionRatio: 0.8 },
  { code: 'PEOPLE', name: 'İnsan ve Yetkinlik', score: 60, completionRatio: 0.85 },
  { code: 'INNOVATION', name: 'İnovasyon', score: 70, completionRatio: 0.85 },
  { code: 'SUSTAINABILITY', name: 'Sürdürülebilirlik', score: 58, completionRatio: 0.8 },
  { code: 'GOVERNANCE', name: 'Yönetişim', score: 71, completionRatio: 0.9 },
];

// Sentetik input snapshot'ının tek referans şablonu (mutate EDİLMEZ).
const SMOKE_FIXTURE_INPUT = {
  company: {
    companyCode: 'SYNTH-001',
    name: 'Sentetik Üretim Test A.Ş.',
    sector: 'Üretim',
    subSector: 'Endüstriyel Otomasyon',
    employeeCount: 150,
    ownershipType: 'Özel',
    country: 'Türkiye',
    city: 'İstanbul',
  },
  // Ziyaret bu senaryoda ilişkilendirilmemiştir.
  visit: null,
  assessment: {
    status: 'completed',
    notes: 'Sentetik smoke test değerlendirmesi',
    startedAt: '2026-07-01T09:00:00.000Z',
    completedAt: '2026-07-01T12:00:00.000Z',
  },
  template: {
    code: 'KPY_DEFAULT',
    name: 'Kurumsal Performans Değerlendirmesi',
    version: 1,
  },
  summary: {
    overallScore: 68.5,
    maturityLevel: 'managed',
    completionRatio: 0.85,
  },
  dimensions: DIMENSIONS.map((d) => ({
    code: d.code,
    name: d.name,
    score: d.score,
    completionRatio: d.completionRatio,
  })),
  coverage: {
    scoredCriteriaCount: 34,
    totalCriteriaCount: 40,
    scoredDimensionsCount: 8,
    totalDimensionsCount: 8,
    criteriaCompletionRatio: 0.85,
    dimensionCompletionRatio: 1,
    isComplete: false,
  },
  comparison: {
    method: 'same-template',
    sampleCount: 4,
    overall: {
      currentScore: 68.5,
      peerAverage: 65,
      difference: 3.5,
    },
    // Aynı code/currentScore değerleri (peer ortalaması uydurulmaz → null).
    dimensions: DIMENSIONS.map((d) => ({
      code: d.code,
      currentScore: d.score,
      peerAverage: null,
      difference: null,
      peerSampleCount: 4,
    })),
    strongestDimensions: [
      { code: 'STRATEGY', name: 'Strateji', currentScore: 78 },
      { code: 'DIGITAL', name: 'Dijital Altyapı', currentScore: 74 },
      { code: 'GOVERNANCE', name: 'Yönetişim', currentScore: 71 },
    ],
    weakestDimensions: [
      { code: 'DATA', name: 'Veri Yönetimi', currentScore: 55 },
      { code: 'SUSTAINABILITY', name: 'Sürdürülebilirlik', currentScore: 58 },
      { code: 'PEOPLE', name: 'İnsan ve Yetkinlik', currentScore: 60 },
    ],
    previousAssessment: null,
    warnings: [],
  },
  dataQualityWarnings: [
    { code: 'LIMITED_COMPARISON_DATA', message: 'Kıyaslama yalnız 4 benzer değerlendirmeye dayanıyor.' },
    { code: 'PARTIAL_CRITERIA_COVERAGE', message: 'Kriterlerin %85\'i puanlandı; kapsam kısmi.' },
  ],
};

// Şablonu ve tüm iç içe nesneleri dondur (kaynak asla mutate edilemez).
function deepFreeze(node) {
  if (node !== null && typeof node === 'object') {
    for (const key of Object.keys(node)) deepFreeze(node[key]);
    Object.freeze(node);
  }
  return node;
}
deepFreeze(SMOKE_FIXTURE_INPUT);

/**
 * getSmokeFixtureInput() → sentetik input snapshot'ının GÜVENLİ derin kopyası.
 * Çağıran taraf döneni serbestçe değiştirebilir; kaynak şablon etkilenmez.
 * Aynı çağrı her zaman derin-eşit sonuç verir (deterministik).
 */
function getSmokeFixtureInput() {
  return structuredClone(SMOKE_FIXTURE_INPUT);
}

module.exports = {
  getSmokeFixtureInput,
  // Salt-okunur (deep-frozen) şablon — yalnız inceleme/karşılaştırma için.
  SMOKE_FIXTURE_INPUT,
};
