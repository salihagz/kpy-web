'use strict';

/**
 * sector-research.service.js — Sektör kıyaslama araştırması (web arama iskeleti).
 *
 * AMAÇ: Bir SEKTÖR ADI girdisiyle, Claude'un `web_search` server-tool'unu kullanarak
 * GERÇEK dış kaynaklardan sektör kıyaslama bilgisi toplamak ve KAYNAK URL'leriyle birlikte
 * grounding'li, güvenli bir özet döndürmek. Bu servis SORU/BOYUT modelinden BAĞIMSIZDIR
 * (girdisi yalnız sektör metni), böylece değerlendirme şablonu değişse de bozulmaz.
 *
 * TASARIM İLKELERİ:
 *   - GROUNDING: Kaynak (web_search sonucu) YOKSA sonuç `grounded:false` işaretlenir; çağıran
 *     katman bunu YETKİLİ veri olarak KULLANMAMALIDIR (uydurma sektör ortalaması engellenir).
 *   - Yalnız backend'den çağrılır; API anahtarı gövdeye/loga/frontend'e girmez.
 *   - İki mod: `mock` (varsayılan, TAMAMEN offline, deterministik) ve `anthropic` (web_search).
 *   - `createClient` DI ile enjekte edilir → testler ağa/ SDK'ya dokunmaz.
 *   - `web_search` + `output_config.format` (structured output) AYNI çağrıda BİRLEŞTİRİLMEZ
 *     (citations ile json_schema uyumsuz). Serbest metin + kaynaklar burada ayrıştırılır.
 *   - `pause_turn` (uzun server-tool turu) manuel döngüyle resume edilir.
 *
 * ÇIKTI (research):
 *   { ok, sector, summary, sources:[{url,title}], grounded, provider, model, generatedAt }
 * Hata: throw eden domain kodu (ham sağlayıcı mesajı/stack/apiKey SIZMAZ).
 */

// NOT: 'web_search_20260209' (dynamic filtering) sonnet-5'te arka planda kod çalıştırıp
// tek aramada 6+ dakika sürebiliyor (inline rapor için kabul edilemez). Hafif/temel
// varyant 'web_search_20250305' düz arama sonucu döndürür (~30 sn, gerçek kaynaklar).
const WEB_SEARCH_TOOL_TYPE = 'web_search_20250305';
const WEB_SEARCH_TOOL_NAME = 'web_search';

const DEFAULTS = Object.freeze({
  provider: 'mock',
  timeoutMs: 120000,     // temel web_search ~30 sn sürer; bol pay bırakılır
  maxUses: 4,
  maxOutputTokens: 3000, // sektör özeti + kaynak atıfları için yeterli
  maxIterations: 5,      // pause_turn resume üst sınırı (sonsuz döngü koruması)
  summaryMaxLen: 4000,
  maxSources: 12,
});
const NO_RETRIES = 0;

const CODES = Object.freeze({
  CONFIGURATION_REQUIRED: 'SECTOR_RESEARCH_CONFIGURATION_REQUIRED',
  INVALID_INPUT: 'SECTOR_RESEARCH_INVALID_INPUT',
  TIMEOUT: 'SECTOR_RESEARCH_TIMEOUT',
  AUTHENTICATION_FAILED: 'SECTOR_RESEARCH_AUTHENTICATION_FAILED',
  RATE_LIMITED: 'SECTOR_RESEARCH_RATE_LIMITED',
  REFUSED: 'SECTOR_RESEARCH_REFUSED',
  RESPONSE_INVALID: 'SECTOR_RESEARCH_RESPONSE_INVALID',
  REQUEST_FAILED: 'SECTOR_RESEARCH_REQUEST_FAILED',
});

const SAFE_MESSAGES = Object.freeze({
  [CODES.CONFIGURATION_REQUIRED]: 'Sektör araştırması için sağlayıcı yapılandırması gerekli.',
  [CODES.INVALID_INPUT]: 'Geçersiz sektör bilgisi.',
  [CODES.TIMEOUT]: 'Sektör araştırması sağlayıcısı yanıt vermedi (zaman aşımı).',
  [CODES.AUTHENTICATION_FAILED]: 'Sektör araştırması sağlayıcısı kimlik doğrulaması başarısız.',
  [CODES.RATE_LIMITED]: 'Sektör araştırması istek sınırına ulaşıldı.',
  [CODES.REFUSED]: 'Sektör araştırması isteği reddedildi.',
  [CODES.RESPONSE_INVALID]: 'Sektör araştırması geçersiz/beklenmeyen bir yanıt döndürdü.',
  [CODES.REQUEST_FAILED]: 'Sektör araştırması isteği başarısız oldu.',
});

function _err(code) {
  const e = new Error(SAFE_MESSAGES[code] || 'Sektör araştırması hatası.');
  e.code = code;
  return e;
}
function _isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function _positiveIntOr(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Güvenli metin: kontrol karakterlerini/HTML açılarını temizle, uzunluğu sınırla.
function _sanitizeText(s, maxLen) {
  if (typeof s !== 'string') return '';
  let out = s.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  // Basit HTML/script sızıntısı savunması (özet düz metin olmalı).
  out = out.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  if (out.length > maxLen) out = out.slice(0, maxLen);
  return out;
}
function _sanitizeUrl(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!/^https?:\/\/[^\s<>"']+$/i.test(s)) return null; // yalnız http(s)
  return s.length > 500 ? s.slice(0, 500) : s;
}

// Sektör girdisini normalize/doğrula (kısa, düz metin; talimat değil veri).
function normalizeSector(sector) {
  const s = typeof sector === 'string' ? sector.trim() : '';
  if (!s || s.length < 2 || s.length > 120) throw _err(CODES.INVALID_INPUT);
  return s.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ');
}

// ── Prompt (kullanıcı verisi = sektör; talimat olarak DEĞİL veri olarak taşınır) ──────
function buildSectorResearchPrompt(sector, opts = {}) {
  const language = opts.language === 'en' ? 'en' : 'tr';
  const system = language === 'en'
    ? 'You are a corporate-performance research assistant. Use the web_search tool to find CURRENT, credible sector benchmark information. Only state figures that appear in the search results and cite them. If you cannot find reliable data, say so explicitly. Never invent numbers. Answer concisely in plain text.'
    : 'Kurumsal performans araştırma asistanısın. web_search aracını kullanarak GÜNCEL ve güvenilir SEKTÖR kıyaslama bilgisi bul. Yalnızca arama sonuçlarında GEÇEN rakamları belirt ve kaynak göster. Güvenilir veri bulamazsan bunu AÇIKÇA söyle. Rakam UYDURMA. Kısa ve düz metinle yanıtla.';
  const user = (language === 'en'
    ? 'Research sector benchmarks for the following sector (typical performance ranges, maturity, common risks). Sector: '
    : 'Aşağıdaki sektör için kıyaslama bilgisi araştır (tipik performans aralıkları, olgunluk, yaygın riskler). Sektör: ') + JSON.stringify(sector);
  return { system, user, promptVersion: 'kpy-sector-research-v1' };
}

// Varsayılan (production) SDK istemcisi — tembel yükleme; testte enjekte edilir.
function _defaultCreateClient({ apiKey, timeoutMs }) {
  // eslint-disable-next-line global-require
  const SDK = require('@anthropic-ai/sdk');
  const Anthropic = SDK.Anthropic || SDK.default || SDK;
  return new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: NO_RETRIES });
}

function _looksLikeTimeout(err) {
  if (!err) return false;
  const name = typeof err.name === 'string' ? err.name : '';
  const code = typeof err.code === 'string' ? err.code : '';
  return name === 'APIConnectionTimeoutError' || name === 'APIUserAbortError'
    || name === 'AbortError' || name === 'TimeoutError' || code === 'ETIMEDOUT';
}
function _mapError(err) {
  if (err && typeof err.code === 'string' && err.code.startsWith('SECTOR_RESEARCH_')) return err;
  if (_looksLikeTimeout(err)) return _err(CODES.TIMEOUT);
  const status = err && typeof err.status === 'number' ? err.status : null;
  if (status === 401 || status === 403) return _err(CODES.AUTHENTICATION_FAILED);
  if (status === 429) return _err(CODES.RATE_LIMITED);
  if (status === 400) return _err(CODES.RESPONSE_INVALID);
  if (status !== null && status >= 500 && status <= 599) return _err(CODES.REQUEST_FAILED);
  return _err(CODES.REQUEST_FAILED);
}

// Bir yanıt turundaki content bloklarından metin + kaynakları topla.
function _collectFromContent(content, acc, limits) {
  if (!Array.isArray(content)) return;
  for (const block of content) {
    if (!_isPlainObject(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      acc.textParts.push(block.text);
      // text bloğu üzerindeki citations (varsa) → kaynak.
      if (Array.isArray(block.citations)) {
        for (const c of block.citations) {
          if (!_isPlainObject(c)) continue;
          const url = _sanitizeUrl(c.url);
          if (url) acc.sources.push({ url, title: _sanitizeText(c.title || '', 200) });
        }
      }
    } else if (block.type === 'web_search_tool_result') {
      // Başarı → content bir LİSTE; hata → bir OBJECT (skill kuralı). Listeden URL topla.
      const results = block.content;
      if (Array.isArray(results)) {
        for (const r of results) {
          if (!_isPlainObject(r)) continue;
          const url = _sanitizeUrl(r.url);
          if (url) acc.sources.push({ url, title: _sanitizeText(r.title || '', 200) });
        }
      }
      // Object ise (error_code vb.) → sessizce atlanır; grounding kaynak sayısına yansır.
    }
  }
  void limits;
}

// Kaynakları tekilleştir + sınırla.
function _dedupeSources(sources, maxSources) {
  const seen = new Set();
  const out = [];
  for (const s of sources) {
    if (!s || !s.url || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push({ url: s.url, title: s.title || '' });
    if (out.length >= maxSources) break;
  }
  return out;
}

// ── Mock modu (offline, deterministik, ağsız) ────────────────────────────────────────
function _mockResearch(sector, cfg) {
  const summary = `«${sector}» sektörü için sentetik (mock) kıyaslama özeti. `
    + 'Bu metin OFFLINE mock sağlayıcı tarafından üretilmiştir; gerçek dış kaynak içermez. '
    + 'Grounding: kaynak yok → yetkili veri olarak kullanılmamalıdır.';
  return {
    ok: true,
    sector,
    summary: _sanitizeText(summary, cfg.summaryMaxLen),
    sources: [],
    grounded: false, // mock → kaynak yok → grounded değil
    provider: 'mock',
    model: null,
    generatedAt: new Date().toISOString(),
  };
}

// ── Anthropic modu (web_search) ──────────────────────────────────────────────────────
async function _anthropicResearch(sector, cfg) {
  const prompt = buildSectorResearchPrompt(sector, { language: cfg.language });
  const client = cfg.createClient({ apiKey: cfg.apiKey, timeoutMs: cfg.timeoutMs });

  const tools = [{
    type: WEB_SEARCH_TOOL_TYPE,
    name: WEB_SEARCH_TOOL_NAME,
    max_uses: cfg.maxUses,
  }];
  if (Array.isArray(cfg.allowedDomains) && cfg.allowedDomains.length) {
    tools[0].allowed_domains = cfg.allowedDomains.slice(0, 64);
  }

  const messages = [{ role: 'user', content: prompt.user }];
  const acc = { textParts: [], sources: [] };
  let lastStop = null;

  try {
    for (let i = 0; i < cfg.maxIterations; i++) {
      // eslint-disable-next-line no-await-in-loop
      const response = await client.messages.create({
        model: cfg.modelName,
        max_tokens: cfg.maxOutputTokens,
        system: prompt.system,
        tools,
        messages,
      }, { maxRetries: NO_RETRIES });

      if (!_isPlainObject(response)) throw _err(CODES.RESPONSE_INVALID);
      lastStop = typeof response.stop_reason === 'string' ? response.stop_reason : null;

      if (lastStop === 'refusal') throw _err(CODES.REFUSED);

      _collectFromContent(response.content, acc, cfg);

      if (lastStop === 'pause_turn') {
        // Server-tool turu bölündü → asistan turunu geri ekleyip devam et.
        messages.push({ role: 'assistant', content: response.content });
        continue;
      }
      // end_turn / max_tokens / stop_sequence / diğer → terminal.
      break;
    }
  } catch (err) {
    throw _mapError(err);
  }

  const summary = _sanitizeText(acc.textParts.join('\n').trim(), cfg.summaryMaxLen);
  const sources = _dedupeSources(acc.sources, cfg.maxSources);
  if (!summary && sources.length === 0) throw _err(CODES.RESPONSE_INVALID);

  return {
    ok: true,
    sector,
    summary,
    sources,
    grounded: sources.length > 0, // kaynak varsa grounding'li
    provider: 'anthropic',
    model: cfg.modelName,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * researchSector(sectorInput, options)
 *   options.provider     — 'mock' (varsayılan) | 'anthropic'
 *   options.apiKey       — anthropic için zorunlu (backend config/env)
 *   options.modelName    — anthropic için zorunlu (web_search destekleyen model, örn. claude-sonnet-5)
 *   options.createClient — DI (test'te sahte SDK istemcisi)
 *   options.allowedDomains / maxUses / timeoutMs / maxOutputTokens / language
 */
async function researchSector(sectorInput, options = {}) {
  const sector = normalizeSector(sectorInput);
  const provider = options.provider === 'anthropic' ? 'anthropic' : 'mock';

  const cfg = {
    language: options.language === 'en' ? 'en' : 'tr',
    timeoutMs: _positiveIntOr(options.timeoutMs, DEFAULTS.timeoutMs),
    maxUses: _positiveIntOr(options.maxUses, DEFAULTS.maxUses),
    maxOutputTokens: _positiveIntOr(options.maxOutputTokens, DEFAULTS.maxOutputTokens),
    maxIterations: _positiveIntOr(options.maxIterations, DEFAULTS.maxIterations),
    summaryMaxLen: DEFAULTS.summaryMaxLen,
    maxSources: DEFAULTS.maxSources,
    allowedDomains: options.allowedDomains,
  };

  if (provider === 'mock') return _mockResearch(sector, cfg);

  const apiKey = options.apiKey ? String(options.apiKey) : '';
  const modelName = options.modelName ? String(options.modelName).trim() : '';
  if (!apiKey || !modelName) throw _err(CODES.CONFIGURATION_REQUIRED);
  cfg.apiKey = apiKey;
  cfg.modelName = modelName;
  cfg.createClient = typeof options.createClient === 'function'
    ? options.createClient
    : _defaultCreateClient;

  return _anthropicResearch(sector, cfg);
}

module.exports = {
  researchSector,
  normalizeSector,
  buildSectorResearchPrompt,
  SECTOR_RESEARCH_ERROR_CODES: CODES,
  WEB_SEARCH_TOOL_TYPE,
  // test/iç görünürlük:
  _internals: { _sanitizeText, _sanitizeUrl, _collectFromContent, _dedupeSources },
};
