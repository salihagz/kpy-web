'use strict';

/**
 * ai-expert-provider.service.js — Uzman analizi için sağlayıcıdan bağımsız factory (§6).
 *
 * createExpertProvider(options) → { name, modelName, generateExpertAnalysis(snapshot, genOpts) }
 *
 *   'mock'      — deterministik, ağ çağrısı YOK (varsayılan; API anahtarı gerektirmez).
 *   'anthropic' — Claude (opsiyonel). apiKey + modelName zorunlu; yalnız backend'de. Bu sürümde
 *                 canlı uzman-analizi yolu ENJEKTE EDİLEN client ile çalışır (test/backend);
 *                 gerçek client olmadan CANLI ÇAĞRI YAPILMAZ → CONFIGURATION_REQUIRED.
 *
 * Hata kodları: EXPERT_PROVIDER_UNSUPPORTED | EXPERT_PROVIDER_CONFIGURATION_REQUIRED
 */

const { createMockExpertProvider } = require('./mock-expert-analysis.service');

const KNOWN_EXTERNAL = Object.freeze(['anthropic', 'openai', 'gemini']);

function _err(code, message) { const e = new Error(message); e.code = code; return e; }

function createExpertProvider(options = {}) {
  // Doğrudan enjekte edilen provider (orchestrator testleri / gelecekteki gerçek bağlama).
  if (options.provider && typeof options.provider.generateExpertAnalysis === 'function') {
    return options.provider;
  }

  const providerName = String(options.providerName || process.env.AI_PROVIDER || 'mock').toLowerCase().trim();
  const config = {
    modelName: options.modelName || process.env.AI_MODEL || '',
    apiKey: options.apiKey || process.env.AI_API_KEY || '',
    timeoutMs: Number.isFinite(options.timeoutMs) ? options.timeoutMs : 30000,
  };

  if (providerName === 'mock') {
    return createMockExpertProvider(config);
  }

  if (providerName === 'anthropic') {
    if (!config.apiKey || !config.modelName) {
      throw _err('EXPERT_PROVIDER_CONFIGURATION_REQUIRED',
        'anthropic uzman sağlayıcısı için zorunlu yapılandırma (API anahtarı ve model adı) eksik.');
    }
    // Enjekte edilmiş bir client verildiyse onu kullan (test/backend); yoksa CANLI ÇAĞRI YAPMA.
    if (options.expertClient && typeof options.expertClient.generateExpertAnalysis === 'function') {
      return {
        name: 'anthropic',
        modelName: config.modelName,
        generateExpertAnalysis: (snapshot, genOpts) => options.expertClient.generateExpertAnalysis(snapshot, genOpts),
      };
    }
    throw _err('EXPERT_PROVIDER_CONFIGURATION_REQUIRED',
      'anthropic uzman analizi için canlı istemci yapılandırılmadı; bu ortamda canlı çağrı yapılmaz.');
  }

  if (KNOWN_EXTERNAL.includes(providerName)) {
    throw _err('EXPERT_PROVIDER_UNSUPPORTED', `${providerName} uzman sağlayıcısı bu sürümde desteklenmiyor.`);
  }
  throw _err('EXPERT_PROVIDER_UNSUPPORTED', `Bilinmeyen uzman sağlayıcısı: ${providerName || '(boş)'}`);
}

module.exports = { createExpertProvider, KNOWN_EXTERNAL };
