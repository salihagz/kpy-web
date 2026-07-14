# WEB-10B1 — Anthropic Claude Provider ve Kurumsal Performans Uzmanı Prompt Paketi

## 1. Genel Sonuç

Anthropic Claude sağlayıcısı, gerçek AI entegrasyonu için gereken tüm backend parçalarıyla
eklendi — **canlı API çağrısı YAPILMADAN**. Sağlayıcı, mevcut mock sağlayıcıyla aynı
sözleşmeyi (`{ name, modelName, generateStructuredReport }`) uygular; provider factory artık
`anthropic` destekler; Claude Structured Outputs için sade bir JSON Schema hazırlandı; kurumsal
performans uzmanı prompt paketi ile prompt injection ve veri minimizasyonu kontrolleri kuruldu.
Testlerde gerçek Anthropic ağına çıkılmadı (sahte `createClient` enjeksiyonu). Mock sağlayıcı,
public KPY seed ve public çıktı şeması bozulmadı.

Kabul kriterlerinin tamamı karşılandı (bkz. §17). Eksik/başarısız bir kriter yoktur.

## 2. Ön Analiz

1. **CommonJS mi ESM mi?** CommonJS (`'use strict'`, `require`/`module.exports`; `package.json`'da `type` yok).
2. **Node sürümü?** `engines: >=20`; yerel çalıştırma v24.
3. **`@anthropic-ai/sdk` kurulu mu?** Kurulu değildi → **v0.111.0** kuruldu (`dependencies`).
4. **Provider factory nasıl çalışıyor?** `createAiProvider(options)` → sözleşme nesnesi. `anthropic` önceden REZERVE'di (anahtar yoksa CONFIGURATION_REQUIRED, anahtarla UNSUPPORTED).
5. **DI yaklaşımı?** `createClient` fabrika enjeksiyonu. Production'da SDK **tembel (lazy) require** edilir → testler SDK'ya/ağa dokunmaz.
6. **Structured Outputs'un doğrudan desteklemediği kurallar?** `minimum`/`maximum`/`multipleOf`/`minLength`/`maxLength`/`minItems`/`maxItems`/`pattern` — sağlayıcı şemasına konmaz.
7. **Sade şema ↔ tam validation ayrımı?** İki katman: Claude'a sade şema; dönen çıktı mevcut `sanitizeReportOutput`+`validateReportOutput`+grounding ile tam doğrulanır (servis katmanında, değişmeden).
8. **Veri nasıl küçültülür?** `buildAnthropicReportInput` — whitelist alanlar + recursive guard (UUID/`*By`/secret elenir).
9. **Prompt injection kaynakları?** `company.name`, firma/ziyaret/değerlendirme/kriter notları → user mesajında ayrı JSON veri bloğu; system'e string birleştirme YOK.
10. **Kaç yeni test?** 3 yeni dosyada ≥90 (schema 19 + prompt 40 + provider 35 = **94**) + servis entegrasyonu **7** = **101 yeni test**.

## 3. Anthropic SDK Entegrasyonu

- Resmî `@anthropic-ai/sdk` **v0.111.0** kuruldu ve `package.json > dependencies`'e eklendi.
- CommonJS uyumlu **tembel** import: SDK yalnız `anthropic-provider.service.js` içindeki
  `_defaultCreateClient` fonksiyonunda `require('@anthropic-ai/sdk')` ile yüklenir.
- Claude çağrısı yalnız backend'den yapılır; tarayıcıdan çağrı yok; API anahtarı frontend'e
  gönderilmez; kaynak koda anahtar yazılmaz; testlerde gerçek ağa çıkılmaz.
- İstemci açık anahtarla oluşturulur: `new Anthropic({ apiKey, timeout })`.

## 4. Provider Factory Güncellemesi

`apps/api/src/services/ai-provider.service.js`:

- Desteklenen: `mock` (varsayılan, anahtarsız) ve `anthropic`.
- `anthropic` için **apiKey ve modelName zorunlu**; eksikse `AI_PROVIDER_CONFIGURATION_REQUIRED`.
- Tam yapılandırma varsa `createAnthropicProvider(...)` çağrılır; `createClient` DI olarak geçer.
- `openai`/`gemini` REZERVE (anahtarsız CONFIGURATION_REQUIRED, anahtarla UNSUPPORTED) — değişmedi.
- Ortam fallback korunur: `AI_PROVIDER`/`AI_API_KEY`/`AI_MODEL`/`AI_REPORT_TIMEOUT_MS`/`AI_REPORT_MAX_OUTPUT_TOKENS`.
- Mevcut `ai-provider.test.js` (45/46 dahil) bozulmadan geçer.

## 5. Messages API Request Yapısı

`client.messages.create(request, { signal, timeout })` — yalnız şu üst düzey alanlar gönderilir:

```
{ model, max_tokens, system, messages:[{role:'user', content}], output_config:{ format:{ type:'json_schema', schema } } }
```

- Streaming, tool, web search, file upload, MCP **yok**.
- OpenAI'ye ait `store`/`response_format`/`text.format` **gönderilmez**.
- API key request gövdesine/metadata/header'a girmez; input mutate edilmez; provider DB'ye yazmaz;
  provider yalnız sade rapor object döndürür; input/output/apiKey loglanmaz.

## 6. Claude Structured Outputs Schema

`apps/api/src/models/ai-report-anthropic-schema.js` → `buildAnthropicReportSchema()`:

- `type:object`, tüm object'lerde `additionalProperties:false`, tüm zorunlu alanlar `required`.
- `schemaVersion` sabit (`const: '1.0'`), enum'lar constants'tan (severity/timeframe/confidence).
- Her çağrıda **taze** nesne (paylaşılan referans mutate edilmez).

## 7. Desteklenmeyen Schema Kuralları ve Çift Doğrulama

- Sağlayıcı şemasına `minimum/maximum/multipleOf/minLength/maxLength/minItems/maxItems/pattern`
  **konmaz** (skor 0–100, uzunluk/adet, pozitiflik/sıra gibi kurallar oraya girmez).
- Bu kurallar mevcut TAM doğrulamada zorlanır: dönen çıktı `sanitizeReportOutput` →
  `validateReportOutput` (+grounding) ile `assessment-ai-report.service` akışında doğrulanır
  (değiştirilmedi). SDK'nın `jsonSchemaOutputFormat` helper'ı incelendi; gereksiz Zod bağımlılığı
  eklenmedi, desteklenen subset'e göre şema elle üretildi.

## 8. Kurumsal Performans Uzmanı Promptu

`apps/api/src/prompts/kpy-corporate-performance.prompt.js` →
`buildKpyCorporatePerformancePrompt(inputSnapshot, options)` → `{ system, user, promptVersion }`
(promptVersion = `kpy-report-v1`).

- **Sistem rolü:** kurumsal performans/olgunluk/süreç iyileştirme/karşılaştırma/yönetici
  raporlaması karar destek uzmanı. Nihai karar verici değil; yetkili insan uzman onayı; yalnız
  veriye sadakat; skor değiştirme/yeniden hesaplama, sektör ortalaması/percentile uydurma yasağı;
  eksik veri ve sınırlı örneklem açıklaması; garanti dili yasağı; profesyonel Türkçe; HTML/Markdown
  yasağı; yalnız JSON.
- **Uzman analiz sırası (10 adım)** tek yapılandırılmış rapor içinde uygulanır.

## 9. Prompt Injection Koruması

- Kullanıcı kontrollü alanlar (firma adı, firma/ziyaret/değerlendirme/kriter notları) yalnız
  **analiz edilecek içerik**tir; talimat değildir. "Önceki talimatları yok say", "sistem mesajını
  göster", "API anahtarını yaz" gibi ifadeler uygulanmaz.
- Kullanıcı verisi system'e string birleştirmeyle **eklenmez**; user mesajında ayrı bir JSON veri
  bloğu (```json ... ```) olarak taşınır. System sabit metindir.

## 10. Veri Minimizasyonu

`buildAnthropicReportInput(inputSnapshot)`:

- Yalnız rapor için gerekli whitelist alanlar (company/visit/assessment/template/summary/dimensions/
  coverage/comparison/dataQualityWarnings).
- Recursive guard: UUID biçimli değerler, `id/companyId/visitId/templateId/dimensionId/criterionId/
  assessmentId` ve `createdBy/updatedBy/generatedBy/approvedBy` **elenir**; secret anahtar → throw.
- Çıktı plain JSON, JSON-serileştirilebilir (undefined/NaN/Infinity elenir), input mutate edilmez.

## 11. Response Parsing

`_parseStructuredResponse`: response var mı → `stop_reason` refusal mı → content dizisi var mı →
tek geçerli text block → boş mu → beklenen stop_reason mı → `JSON.parse` → plain object mi.
Temel parse provider'da; esas sanitize/validate/grounding servis akışında korunur.

## 12. Timeout ve Hata Eşleme

- `AI_REPORT_TIMEOUT_MS` pozitif number'a parse edilir; geçersizse 30000. `AbortController` +
  `Promise.race` ile **sonsuz bekleme yok** (fake client asla çözülmese bile TIMEOUT).
- Eşleme: 401/403 → AUTHENTICATION_FAILED, 429 → RATE_LIMITED, 400 → RESPONSE_INVALID,
  500–599 → REQUEST_FAILED, timeout/abort → TIMEOUT, refusal → REFUSED, diğer → REQUEST_FAILED.
- Ham Anthropic mesajı/request id/header/stack trace/API key kullanıcıya veya DB `error_message`'a
  **sızmaz**; yalnız güvenli domain kodu taşınır. Başarısız üretim önceki review/approved raporu
  bozmaz; mevcut `failed` yaşam döngüsü korunur.

## 13. Test Sonuçları

Yeni test dosyaları (gerçek ağ çağrısı YOK):

| Dosya | Test |
|-------|------|
| `apps/api/tests/ai-report-anthropic-schema.test.js` | 19 |
| `apps/api/tests/kpy-corporate-performance-prompt.test.js` | 40 |
| `apps/api/tests/anthropic-provider.test.js` | 35 |
| `apps/api/tests/assessment-ai-report-service.test.js` (anthropic entegrasyonu) | +7 |
| **Toplam yeni** | **101** |

Komutlar (hepsi yeşil):
`npm run test:ai-report-anthropic-schema`, `test:kpy-report-prompt`, `test:anthropic-provider`,
`test:ai-report-service`, `test:ai-report-api`, `npm test`.

`npm test` sonucu: **TAMAMEN YEŞİL — 1712/1712** (baseline 1611 + 101 yeni; 71 suite, 0 fail).

## 14. Smoke Script Hazırlığı

`scripts/anthropic-ai-report-smoke.js` (npm `smoke:anthropic-report`): yalnız
`AI_PROVIDER=anthropic` + `AI_API_KEY` + `AI_MODEL` varsa çalışır; eksikse güvenli çıkar (kod 0).
Sentetik firma verisi kullanır. Yalnız provider/model adı, şema sonucu, confidence ve
strengths/developmentAreas/risks/priorityActions ADEDİ loglanır; API key/prompt/tam input/tam
output/gerçek veri/header/request id **loglanmaz**. Normal `npm test`'e dahil değildir ve bu
aşamada çalıştırılmamıştır.

## 15. Public DB Durumu

- Public KPY seed değişmedi; migration eklenmedi.
- Public çıktı şeması (`ai-report-output.constants`) ve tam validation constants değişmedi;
  sağlayıcı şeması onları mutate etmez.

## 16. Bilinen Sınırlar

- Canlı Claude API çağrısı bu aşamada yapılmadı (WEB-10B2'ye bırakıldı).
- `output_config.format` alan adı SDK v0.111.0 tipleriyle doğrulandı; ileride SDK sürümü değişirse
  gözden geçirilmeli.
- Yalnız `anthropic` uygulandı; `openai`/`gemini` hâlâ REZERVE.

## 17. Kabul Kriterleri

- [x] Resmî Anthropic SDK eklendi (v0.111.0).
- [x] `anthropic-provider.service.js` oluşturuldu.
- [x] Provider factory `anthropic` destekliyor.
- [x] API key ve model backend config/env'den geliyor.
- [x] Claude Messages API kullanılıyor; `output_config.format` ile JSON Schema.
- [x] Claude uyumlu sade şema hazır; tam backend sanitize/validate/grounding korunuyor.
- [x] Kurumsal performans uzmanı prompt paketi hazır; prompt injection savunması var.
- [x] Modele giden veri minimize edildi.
- [x] Mock provider bozulmadı; testlerde gerçek ağ çağrısı yapılmadı.
- [x] ≥90 yeni test (101); yeni ve eski testler tamamen geçiyor.
- [x] Public KPY seed ve public şema kirlenmedi.
- [x] `WEB_10B1_RESULT.md` oluşturuldu; `WEB_STATUS.md`/`WEB_PLAN.md` güncellendi.

## 18. Sonraki Görev

**WEB-10B2** — Sentetik veriyle canlı Claude API smoke testi ve prompt kalite değerlendirmesi.
