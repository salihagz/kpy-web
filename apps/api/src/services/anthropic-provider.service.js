'use strict';

/**
 * anthropic-provider.service.js — Anthropic Claude sağlayıcısı (WEB-10B1).
 *
 * Mevcut mock sağlayıcıyla AYNI sözleşmeyi uygular:
 *   { name, modelName, generateStructuredReport(input, generationOptions) }
 *
 * Yalnız backend'den çağrılır. Tarayıcıdan Anthropic API çağrısı yapılmaz; API anahtarı
 * frontend'e gönderilmez, kaynak koda yazılmaz, request/response içinde loglanmaz.
 *
 * Akış (generateStructuredReport):
 *   1) Prompt paketi + minimize veri (kpy-corporate-performance.prompt) — input MUTATE edilmez.
 *   2) Claude uyumlu SADE şema (ai-report-anthropic-schema).
 *   3) Messages API (output_config.format = json_schema). Streaming/tool/web-search/file YOK.
 *   4) Yanıt ayrıştırma: stop_reason güvenli mi → content → tek text block → JSON.parse → plain object.
 *   5) TAM sanitize/validate/grounding provider İÇİNDE DEĞİL; assessment-ai-report.service akışında yapılır.
 *
 * Provider yalnız SADE rapor object döndürür; DB'ye yazmaz. Hata durumlarında GÜVENLİ domain
 * kodları fırlatır (ham Anthropic mesajı / request id / header / stack trace SIZMAZ).
 *
 * Domain hata kodları:
 *   AI_PROVIDER_CONFIGURATION_REQUIRED
 *   AI_PROVIDER_TIMEOUT
 *   AI_PROVIDER_AUTHENTICATION_FAILED
 *   AI_PROVIDER_RATE_LIMITED
 *   AI_PROVIDER_RESPONSE_INVALID
 *   AI_PROVIDER_REFUSED
 *   AI_PROVIDER_REQUEST_FAILED
 */

const {
  buildKpyCorporatePerformancePrompt,
} = require('../prompts/kpy-corporate-performance.prompt');
const {
  buildAnthropicReportSchema,
} = require('../models/ai-report-anthropic-schema');

const PROVIDER_NAME = 'anthropic';
const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_MAX_OUTPUT_TOKENS = 5000;

// Yanıtın güvenli/beklenen kabul edildiği bitiş sebepleri.
const SAFE_STOP_REASONS = Object.freeze(['end_turn', 'stop_sequence']);

const CODES = Object.freeze({
  CONFIGURATION_REQUIRED: 'AI_PROVIDER_CONFIGURATION_REQUIRED',
  TIMEOUT: 'AI_PROVIDER_TIMEOUT',
  AUTHENTICATION_FAILED: 'AI_PROVIDER_AUTHENTICATION_FAILED',
  RATE_LIMITED: 'AI_PROVIDER_RATE_LIMITED',
  RESPONSE_INVALID: 'AI_PROVIDER_RESPONSE_INVALID',
  REFUSED: 'AI_PROVIDER_REFUSED',
  REQUEST_FAILED: 'AI_PROVIDER_REQUEST_FAILED',
});

// Kullanıcıya/DB'ye dönecek GÜVENLİ mesajlar (ham sağlayıcı içeriği taşımaz).
const SAFE_MESSAGES = Object.freeze({
  [CODES.TIMEOUT]: 'AI sağlayıcısı yanıt vermedi (zaman aşımı).',
  [CODES.AUTHENTICATION_FAILED]: 'AI sağlayıcısı kimlik doğrulaması başarısız.',
  [CODES.RATE_LIMITED]: 'AI sağlayıcısı istek sınırına ulaşıldı.',
  [CODES.RESPONSE_INVALID]: 'AI sağlayıcısı geçersiz/beklenmeyen bir yanıt döndürdü.',
  [CODES.REFUSED]: 'AI sağlayıcısı isteği reddetti.',
  [CODES.REQUEST_FAILED]: 'AI sağlayıcısına yapılan istek başarısız oldu.',
});

function _err(code) {
  const e = new Error(SAFE_MESSAGES[code] || 'AI sağlayıcısı hatası.');
  e.code = code;
  return e;
}

function _isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function _positiveIntOr(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Varsayılan (production) istemci üreticisi. SDK YALNIZ burada, tembel (lazy) yüklenir;
// böylece testler sahte createClient enjekte ettiğinde SDK'ya/ağa hiç dokunmaz.
function _defaultCreateClient({ apiKey, timeoutMs }) {
  // eslint-disable-next-line global-require
  const SDK = require('@anthropic-ai/sdk');
  const Anthropic = SDK.Anthropic || SDK.default || SDK;
  return new Anthropic({ apiKey, timeout: timeoutMs });
}

// ── Hata eşleme (ham sağlayıcı bilgisini SIZDIRMADAN) ─────────────────────────────

function _looksLikeTimeout(err) {
  if (!err) return false;
  const name = typeof err.name === 'string' ? err.name : '';
  const code = typeof err.code === 'string' ? err.code : '';
  return (
    name === 'APIConnectionTimeoutError' ||
    name === 'APIUserAbortError' ||
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    code === 'ETIMEDOUT' ||
    err.__timeout === true
  );
}

function _mapProviderError(err) {
  // Zaten bizim domain hatamızsa (ör. yanıt ayrıştırma, timeout race) aynen taşı.
  if (err && typeof err.code === 'string' && err.code.startsWith('AI_PROVIDER_')) {
    return err;
  }
  if (_looksLikeTimeout(err)) return _err(CODES.TIMEOUT);

  const status = err && typeof err.status === 'number' ? err.status : null;
  if (status === 401 || status === 403) return _err(CODES.AUTHENTICATION_FAILED);
  if (status === 429) return _err(CODES.RATE_LIMITED);
  if (status === 400) return _err(CODES.RESPONSE_INVALID);
  if (status !== null && status >= 500 && status <= 599) return _err(CODES.REQUEST_FAILED);

  // Bağlantı/diğer beklenmeyen hatalar — güvenli genel kod.
  return _err(CODES.REQUEST_FAILED);
}

// ── Yanıt ayrıştırma (§10) ────────────────────────────────────────────────────────

function _parseStructuredResponse(response) {
  if (!_isPlainObject(response)) throw _err(CODES.RESPONSE_INVALID);

  // Güvenlik: reddedilmiş üretim ayrı kod.
  if (response.stop_reason === 'refusal') throw _err(CODES.REFUSED);

  const content = response.content;
  if (!Array.isArray(content) || content.length === 0) throw _err(CODES.RESPONSE_INVALID);

  const textBlocks = content.filter(
    (b) => _isPlainObject(b) && b.type === 'text' && typeof b.text === 'string'
  );
  if (textBlocks.length === 0) throw _err(CODES.RESPONSE_INVALID);

  const text = textBlocks.map((b) => b.text).join('');
  if (text.trim().length === 0) throw _err(CODES.RESPONSE_INVALID);

  // Beklenmeyen bitiş sebebi (ör. max_tokens ile kesilmiş) → güvenli reddet.
  if (typeof response.stop_reason === 'string' && !SAFE_STOP_REASONS.includes(response.stop_reason)) {
    throw _err(CODES.RESPONSE_INVALID);
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_e) {
    throw _err(CODES.RESPONSE_INVALID);
  }
  if (!_isPlainObject(parsed)) throw _err(CODES.RESPONSE_INVALID);
  return parsed;
}

// ── Zaman aşımı korumalı çağrı ────────────────────────────────────────────────────

async function _callWithTimeout(client, request, timeoutMs) {
  const controller = new AbortController();
  let timer = null;
  const timeoutPromise = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      try { controller.abort(); } catch (_e) { /* yoksay */ }
      reject(_err(CODES.TIMEOUT));
    }, timeoutMs);
  });

  try {
    // Girdi savunması: create bir Promise döndürmeli.
    const createPromise = Promise.resolve().then(() =>
      client.messages.create(request, { signal: controller.signal, timeout: timeoutMs })
    );
    return await Promise.race([createPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ── Public factory ────────────────────────────────────────────────────────────────

/**
 * createAnthropicProvider(options)
 *   options.apiKey          — zorunlu (backend config/env'den; kaynak koda yazılmaz).
 *   options.modelName       — zorunlu (kaynak kodda sabitlenmez).
 *   options.timeoutMs       — pozitif number; geçersizse 30000.
 *   options.maxOutputTokens — pozitif number; geçersizse 5000.
 *   options.createClient    — istemci üreticisi (test'te sahte SDK client enjekte etmek için).
 */
function createAnthropicProvider(options = {}) {
  const apiKey = options.apiKey ? String(options.apiKey) : '';
  const modelName = options.modelName ? String(options.modelName).trim() : '';

  if (!apiKey || !modelName) {
    const e = new Error('anthropic sağlayıcısı için apiKey ve modelName zorunludur.');
    e.code = CODES.CONFIGURATION_REQUIRED;
    throw e;
  }

  const timeoutMs = _positiveIntOr(options.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxOutputTokens = _positiveIntOr(options.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS);
  const createClient = typeof options.createClient === 'function'
    ? options.createClient
    : _defaultCreateClient;

  return {
    name: PROVIDER_NAME,
    modelName,

    async generateStructuredReport(input, generationOptions = {}) {
      // 1) Prompt + minimize veri (input mutate edilmez; kullanıcı verisi user JSON bloğunda).
      const prompt = buildKpyCorporatePerformancePrompt(input, {
        promptVersion: generationOptions.promptVersion,
      });

      // 2) Claude uyumlu sade şema.
      const schema = buildAnthropicReportSchema();

      // 3) Messages API isteği — streaming/tool/web-search/file/MCP YOK.
      //    OpenAI'ye ait store/response_format/text.format gibi alanlar GÖNDERİLMEZ.
      const request = {
        model: modelName,
        max_tokens: maxOutputTokens,
        system: prompt.system,
        messages: [
          { role: 'user', content: prompt.user },
        ],
        output_config: {
          format: {
            type: 'json_schema',
            schema,
          },
        },
      };

      // 4) İstemci (production'da resmi SDK; test'te sahte). API key request gövdesine girmez.
      const client = createClient({ apiKey, timeoutMs, maxOutputTokens });

      let response;
      try {
        response = await _callWithTimeout(client, request, timeoutMs);
      } catch (err) {
        throw _mapProviderError(err);
      }

      // 5) Yanıt ayrıştırma (temel). Esas sanitize/validate/grounding servis katmanında.
      return _parseStructuredResponse(response);
    },
  };
}

module.exports = {
  createAnthropicProvider,
  ANTHROPIC_PROVIDER_NAME: PROVIDER_NAME,
  ANTHROPIC_PROVIDER_ERROR_CODES: CODES,
};
