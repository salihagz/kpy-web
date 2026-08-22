'use strict';

/**
 * ai-provider.service.js — Sağlayıcıdan bağımsız AI servis sözleşmesi ve factory (WEB-10A3/10B1).
 *
 * createAiProvider(options) → provider nesnesi:
 *   { name, modelName, generateStructuredReport(input, generationOptions) }
 *
 * Desteklenen sağlayıcılar:
 *   'mock'      — deterministik, ağ çağrısı yok (varsayılan; API anahtarı gerektirmez).
 *   'anthropic' — Claude (WEB-10B1). apiKey ve modelName zorunlu; yalnız backend'den çağrılır.
 * 'openai'/'gemini' ileride eklenmek üzere REZERVE isimlerdir; çağrılırsa yapılandırma/destek
 * hatası döner (bu sürümde uygulanmadı; ağ çağrısı yapılmaz).
 *
 * Domain hata kodları:
 *   AI_PROVIDER_UNSUPPORTED            — bilinmeyen ya da bu sürümde desteklenmeyen sağlayıcı
 *   AI_PROVIDER_CONFIGURATION_REQUIRED — bilinen dış sağlayıcı için zorunlu yapılandırma eksik
 */

const { createMockAiProvider } = require('./mock-ai-provider.service');
const { createAnthropicProvider } = require('./anthropic-provider.service');

// İleride uygulanacak dış sağlayıcılar dahil, factory'nin tanıdığı sağlayıcı adları.
const KNOWN_EXTERNAL_PROVIDERS = Object.freeze(['anthropic', 'openai', 'gemini']);
// Bu sürümde uygulanmış dış sağlayıcılar (gerçek istemci üretilebilenler).
const IMPLEMENTED_EXTERNAL_PROVIDERS = Object.freeze(['anthropic']);

const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_MAX_OUTPUT_TOKENS = 8000;

function _err(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

function _intOr(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * options: { provider?, modelName?, apiKey?, timeoutMs?, maxOutputTokens?, createClient? }
 * Belirtilmeyen değerler ortam değişkenlerinden okunur (AI_PROVIDER/AI_MODEL/AI_API_KEY/
 * AI_REPORT_TIMEOUT_MS/AI_REPORT_MAX_OUTPUT_TOKENS). Varsayılan sağlayıcı 'mock'.
 * createClient yalnız test'te sahte SDK client enjekte etmek için kullanılır.
 */
function createAiProvider(options = {}) {
  const providerName = String(options.provider || process.env.AI_PROVIDER || 'mock').toLowerCase().trim();

  const config = {
    modelName: options.modelName || process.env.AI_MODEL || '',
    apiKey: options.apiKey || process.env.AI_API_KEY || '',
    timeoutMs: Number.isFinite(options.timeoutMs)
      ? options.timeoutMs
      : _intOr(process.env.AI_REPORT_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxOutputTokens: Number.isFinite(options.maxOutputTokens)
      ? options.maxOutputTokens
      : _intOr(process.env.AI_REPORT_MAX_OUTPUT_TOKENS, DEFAULT_MAX_OUTPUT_TOKENS),
  };

  if (providerName === 'mock') {
    // Mock sağlayıcı API anahtarı GEREKTİRMEZ.
    return createMockAiProvider(config);
  }

  if (providerName === 'anthropic') {
    // apiKey ve modelName zorunlu. Eksikse yapılandırma hatası (hiç istemci oluşturulmaz).
    if (!config.apiKey || !config.modelName) {
      throw _err('AI_PROVIDER_CONFIGURATION_REQUIRED',
        'anthropic sağlayıcısı için zorunlu yapılandırma (API anahtarı ve model adı) eksik.');
    }
    return createAnthropicProvider({
      apiKey: config.apiKey,
      modelName: config.modelName,
      timeoutMs: config.timeoutMs,
      maxOutputTokens: config.maxOutputTokens,
      createClient: options.createClient,
    });
  }

  if (KNOWN_EXTERNAL_PROVIDERS.includes(providerName)) {
    if (!config.apiKey) {
      throw _err('AI_PROVIDER_CONFIGURATION_REQUIRED',
        `${providerName} sağlayıcısı için zorunlu yapılandırma (API anahtarı) eksik.`);
    }
    // Yapılandırma tam olsa bile bu dış sağlayıcı bu sürümde uygulanmadı (ağ çağrısı yok).
    throw _err('AI_PROVIDER_UNSUPPORTED',
      `${providerName} sağlayıcısı bu sürümde henüz desteklenmiyor.`);
  }

  throw _err('AI_PROVIDER_UNSUPPORTED', `Bilinmeyen AI sağlayıcısı: ${providerName || '(boş)'}`);
}

module.exports = {
  createAiProvider,
  KNOWN_EXTERNAL_PROVIDERS,
  IMPLEMENTED_EXTERNAL_PROVIDERS,
};
