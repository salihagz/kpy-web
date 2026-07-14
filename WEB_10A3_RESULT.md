# WEB-10A3 — AI Provider Abstraction ve Yapılandırılmış Rapor Doğrulama (Sonuç Raporu)

Tarih: 2026-07-12
Aşama: WEB-10A3 — Provider abstraction + deterministik mock + çıktı sözleşmesi + güçlü doğrulama
Durum: ✅ Tamamlandı — `npm test` tamamen yeşil

---

## 1. Genel Sonuç

Sağlayıcıdan bağımsız AI servis sözleşmesi, deterministik mock provider, yapılandırılmış rapor
çıktı sözleşmesi ve güçlü doğrulama/güvenlik/sanitization servisi eklendi. Ek olarak WEB-10A2
raporundaki sayı düzeltmesi ve seed kaynaklı 3 eski testin (public'i silmeden) daraltılması yapıldı.

**Bu aşamada gerçek dış AI çağrısı, gerçek API key, DB rapor yazımı, route, frontend, PDF veya
yeni migration YOK.**

- Yeni: `apps/api/src/models/ai-report-output.constants.js`
- Yeni: `apps/api/src/services/ai-provider.service.js` (factory)
- Yeni: `apps/api/src/services/mock-ai-provider.service.js` (deterministik)
- Yeni: `apps/api/src/services/ai-report-validation.service.js` (validate + sanitize)
- Yeni test: `ai-provider.test.js` (**49**), `ai-report-validation.test.js` (**55**) → **104** (≥85 hedefi)
- `.env.example`: AI_PROVIDER / AI_MODEL / AI_API_KEY / AI_REPORT_TIMEOUT_MS (gerçek anahtar yok)
- Toplam: **1501 test · 1501 pass · 0 fail** (exit 0)

## 2. WEB-10A2 Rapor Sayı Düzeltmesi

`WEB_10A2_RESULT.md` giriş satırındaki "**1** önceden var olan ortamsal test kırmızı" ifadesi
gerçek sayı olan "**3**" ile düzeltildi.

## 3. Public Seed Testlerinin Kök Nedeni ve Düzeltmesi

**Kök neden:** `companies-migration` test 70, `companies.security` test 279 ve
`visits-assessments-schema` test 78, public şemanın **tamamen boş** olmasını varsayıyordu. Ancak
KPY_DEFAULT şablonunun public'te bulunması **meşru bir operasyon durumudur** (`npm run seed:kpy-template`
açık ops adımı): 1 şablon + 8 boyut + 40 kriter + 1 `KPY_TEMPLATE_SEEDED` audit satırı ekler.

**Düzeltme (public'e dokunmadan):** Bu testler gerçek public şemayı denetlediği için izole şemaya
taşınamaz; bunun yerine **assertion'lar daraltıldı** — resmi KPY_DEFAULT seed kayıtları test kirliliği
sayılmayacak şekilde dışlandı:
- **audit_logs:** `WHERE action <> 'KPY_TEMPLATE_SEEDED'` → resmi seed audit'i hariç 0 olmalı.
- **assessment_templates:** `WHERE template_code <> 'KPY_DEFAULT'` → resmi şablon hariç 0.
- **assessment_dimensions / assessment_criteria:** KPY_DEFAULT şablonuna ait satırlar hariç 0.
- **visits / assessments / assessment_scores / assessment_summary:** seed dokunmadığı için hâlâ tam 0.

Testlerin amacı korundu: **public'te test artığı olmadığını** doğrular; meşru seed'i yasaklamaz.
Public KPY seed'i **silinmedi, değiştirilmedi, yeniden seed edilmedi**. (Doğrulama: seed hâlâ
KPY_DEFAULT / 8 / 40 / 1 audit; `ai_assessment_reports` = 0.)

## 4. Provider Abstraction

`ai-provider.service.js` → `createAiProvider(options)` factory. Provider nesnesi:
`{ name, modelName, generateStructuredReport(input, generationOptions) }`.
- `provider === 'mock'` → deterministik mock (API key **gerektirmez**).
- Bilinen dış sağlayıcı (`anthropic`/`openai`/`gemini`, rezerve) **anahtarsız** →
  `AI_PROVIDER_CONFIGURATION_REQUIRED`; anahtarla → `AI_PROVIDER_UNSUPPORTED` (bu sürümde uygulanmadı).
- Bilinmeyen ad → `AI_PROVIDER_UNSUPPORTED`.
- Config env'den okunur (AI_PROVIDER/AI_MODEL/AI_API_KEY/AI_REPORT_TIMEOUT_MS), varsayılan `mock`.
- **Ağ çağrısı yok** (kaynak taraması: fetch/axios/http/https yok).

## 5. Mock Provider

`mock-ai-provider.service.js` — WEB-10A2 input snapshot'ından **tamamen deterministik** rapor
üretir (aynı girdi → aynı çıktı; rastgelelik/zaman kaynağı yok; girdi mutate edilmez; DB/log yok):
- **executiveSummary:** company.name + overallScore + maturity (TR) + coverage% + sampleCount.
- **strengths:** strongestDimensions (skor ≥ 40), en fazla 3; evidence skor + peerAverage.
- **developmentAreas:** weakestDimensions (skor < 80), güçlü yönlerle çakışmayan, en fazla 3.
- **risks:** deterministik kurallar (coverage<0.5 high / <0.8 medium; overall<40 high / 40–59.99
  medium; sample<5 medium), aynı risk bir kez.
- **priorityActions:** gelişim alanları üzerinden ≤3; priority 1..n; ilk iki `short`, kalan `medium`.
- **comparisonCommentary:** sample 0 / 1–4 / 5+ ayrımı; sektör ortalaması/percentile **yok**.
- **roadmap:** short/medium aksiyonlardan; medium yoksa güvenli genel takip aksiyonu.
- **dataQualityWarnings:** input'tan sade taşınır, tekrar kaldırılır, limit uygulanır.
- **confidence:** coverage<0.5 low / (<0.8 veya sample<5) medium / (≥0.8 ve ≥5) high.
- **disclaimer:** sabit TR metin.

## 6. Output Sözleşmesi

`ai-report-output.constants.js`: `AI_REPORT_OUTPUT_SCHEMA_VERSION='1.0'`,
`AI_REPORT_RISK_SEVERITIES=[low,medium,high]`, `AI_REPORT_ACTION_TIMEFRAMES=[short,medium]`,
`AI_REPORT_CONFIDENCE_LEVELS` (mevcut `ai-report.constants`'tan **yeniden kullanım**),
`AI_REPORT_LIMITS` (uzunluk + adet limitleri). Object.freeze ile immutable. Çıktı yapısı görev
§2'deki sözleşmedir (schemaVersion, executiveSummary, strengths/developmentAreas/risks/
priorityActions, comparisonCommentary, short/mediumTermRoadmap, dataQualityWarnings, confidenceLevel,
disclaimer).

## 7. Yapısal Doğrulama

`validateReportOutput(output, context)` (geçerliyse output döner, değilse throw): plain object,
schemaVersion=1.0, executiveSummary/comparisonCommentary/disclaimer/confidenceLevel zorunlu, 7 dizi
alanı, item tipleri (title/evidence/dimensionCode/score, risk severity, action timeframe/priority/
relatedDimensionCodes, roadmap order/action, warning code/message), priority ve roadmap order için
**pozitif tam sayı + tekil + artan**, score **sonlu ve 0–100**, boş item reddi. İhlal → `AI_REPORT_OUTPUT_INVALID`.
Uzunluk/adet limitleri → `AI_REPORT_OUTPUT_LIMIT_EXCEEDED`.

## 8. Grounding Doğrulama

context `{ dimensionCodes, dimensionScores, inputSnapshot }` ile: strength/development dimensionCode
bilinen olmalı; relatedDimensionCodes bilinen olmalı; score kaynak skora **epsilon 0.1** içinde
eşit; aynı boyut strengths/developmentAreas içinde tekrar edemez ve ikisinde aynı anda olamaz.
Açık çelişki: **strength skoru < 40** veya **development skoru ≥ 80** → `AI_REPORT_OUTPUT_GROUNDING_MISMATCH`.
40–79.99 aralığında iki yorum da mümkün (aşırı katı davranılmaz). Metin içi sayılar parse edilmez;
yalnız yapılandırılmış `score` alanları doğrulanır.

## 9. Güvenlik Doğrulama

Recursive tarama TÜM alanları (bilinmeyenler dahil) gezer:
- **Yasak anahtar adları** (normalize + case-insensitive): password/hash/salt/session/csrf/token/
  apiKey/api_key/DATABASE_URL/SESSION_SECRET/authorization/cookie → `AI_REPORT_OUTPUT_SECURITY_VIOLATION`.
- **String içerik:** gerçek HTML tag'i, `<script`/`<iframe`/`<object`/`<embed`, `javascript:`,
  `onerror=`, `onload=` → SECURITY_VIOLATION (AI çıktısı HTML kabul edilmez; UI ileride textContent).
- **Null byte / kontrol karakterleri** (\t \n \r hariç) → SECURITY_VIOLATION.
Ham sağlayıcı hata cevabı kullanıcı çıktısına taşınmaz.

## 10. Sanitization

`sanitizeReportOutput(output, context)`: input'u **mutate etmez** (yeni nesne), ham girdiyi önce
güvenlik taramasından geçirir (**gizli saldırı yükünü sessizce temizlemez → throw**), sonra bilinen
alanları whitelist'ler (**bilinmeyen alanları eler**), string'leri temizler (trim, CRLF→LF, çoklu
boşluk/satır sadeleştirme), en sonda `validateReportOutput` çalıştırır. NaN/Infinity/undefined
üretmez. Zararlı HTML → güvenlik hatası (sessiz dönüşüm yok).

## 11. Environment Hazırlığı

`.env.example`'a gerçek secret olmadan eklendi: `AI_PROVIDER=mock`, `AI_MODEL=`, `AI_API_KEY=`,
`AI_REPORT_TIMEOUT_MS=30000`. AI_API_KEY yalnız backend'de kullanılır, **frontend'e gönderilmez**;
mock provider anahtar gerektirmez. Testler `process.env`'i kalıcı değiştirmez (kaydet/geri-yükle).

## 12. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:ai-provider` | **49/49** ✅ |
| `npm run test:ai-report-validation` | **55/55** ✅ |
| `npm test` (tümü) | **1501/1501** ✅ · 0 fail · exit 0 |

Kapsam: provider (dosya varlığı, factory/mock/default/unknown/config-required, contract, Promise,
determinism, kaynak-tarama rastgelelik/zaman/ağ yok, no-mutate, plain JSON, exec summary/strengths/
dev/overlap/risk kuralları/priority/timeframe/commentary/percentile-sektör yok/confidence/warnings/
disclaimer/limits/secret, validation entegrasyonu, degenerate). validation (yapısal 26+, grounding
9, güvenlik anahtar/HTML/kontrol, sanitize trim/newline/whitespace/no-mutate/unknown-field/malicious-
throw/serialize/undefined, limit, DB'ye dokunmama). 3 eski seed testi düzeltildi.

## 13. Public DB Durumu

Public **kirletilmedi ve değiştirilmedi**: KPY_DEFAULT (1/8/40) + 1 audit satırı **aynen korundu**;
`ai_assessment_reports` = 0. Yeni servisler tamamen DB'siz (saf mantık); testler DB'ye yazmaz. Eski 3
test artık meşru seed'i dışlayarak yeşil.

## 14. Bilinen Sınırlar

- Dış AI sağlayıcıları (anthropic/openai/gemini) **rezerve** ama uygulanmadı (ağ çağrısı yok).
- Mock deterministik/kural tabanlıdır; gerçek dil modeli muhakemesi yoktur.
- Grounding yalnız yapılandırılmış `score` alanlarını denetler; serbest metin sayıları parse edilmez.
- Rapor henüz `ai_assessment_reports`'a **yazılmaz** (servis katmanı + endpoint WEB-10A4).
- HTML tespiti muhafazakârdır (AI çıktısında HTML beklenmez); nadir "a < b" gibi metinler tag
  benzeri sayılabilir — mock böyle metin üretmez.

## 15. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| WEB_10A2_RESULT sayı 1 → 3 düzeltildi | ✅ |
| Public seed silinmeden eski 3 test düzeltildi | ✅ |
| npm test tamamen yeşil | ✅ 1501/1501 |
| ai-provider.service.js + mock-ai-provider.service.js | ✅ |
| Mock deterministik | ✅ |
| Gerçek dış API çağrısı yok | ✅ (kaynak taramasıyla doğrulandı) |
| AI report output constants | ✅ |
| ai-report-validation.service.js | ✅ |
| Yapısal + grounding + güvenlik doğrulama | ✅ |
| Sanitization input mutate etmiyor | ✅ |
| Secret/HTML reddediliyor | ✅ |
| ≥85 yeni test (104) | ✅ |
| Yeni + eski testler geçiyor | ✅ |
| Public KPY seed değişmedi, public kirlenmedi | ✅ |
| WEB_10A3_RESULT.md + STATUS + PLAN güncellendi | ✅ |

## 16. Sonraki Görev

**WEB-10A4 — AI rapor servis katmanı, versiyonlama ve API endpoint'leri.**
