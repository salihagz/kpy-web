# WEB-10B2A — Claude Smoke Test Altyapısı ve Offline Kalite Değerlendirmesi

## 1. Genel Sonuç

Canlı Claude API çağrısı **yapılmadan**, gerçek Claude cevabını sonradan ölçebilecek eksiksiz bir
offline değerlendirme altyapısı kuruldu:

- Sentetik (tamamen uydurma) smoke fixture (`scripts/fixtures/anthropic-report-smoke-input.js`).
- 100 puanlık, eşiği 80 olan AI rapor **kalite değerlendirme motoru**
  (`scripts/lib/evaluate-ai-report-quality.js`).
- Offline/live iki modlu, log-güvenli smoke script (`scripts/anthropic-ai-report-smoke.js`).
- 75 yeni test (quality evaluator 41 + smoke support 34).

`npm test` **TAMAMEN YEŞİL — 1787/1787** (baseline 1712 + 75 yeni; 71 suite, 0 fail). Offline smoke
mock sağlayıcıyla **100/100 → PASS** üretir. Bu aşamada **gerçek Anthropic API çağrısı yapılmadı**,
API anahtarı istenmedi/kullanılmadı, `.env`'e gerçek değer yazılmadı, migration/seed/frontend/PDF
üretilmedi, public DB kirletilmedi. Kabul kriterlerinin tamamı karşılandı (bkz. §17).

## 2. Ön Analiz

1. **Smoke script mevcut mu?** Evet (WEB-10B1). Tek modluydu: yalnız env varsa çalışır, yoksa kod 0.
   Sentetik snapshot **inline**'dı; fixture dosyası, offline/mock modu ve kalite motoru yoktu.
2. **API key olmadan ne yapıyordu?** Env eksikse "Atlandı" yazıp `return 0` — hiçbir ağ çağrısı yok.
3. **Ne logluyordu?** Yalnız provider/model adı, şema sonucu, confidence, strengths/dev/risks/action
   **adedi** — ham içerik yok.
4. **Sızıntı riski?** Düşük; API key/prompt/tam input/tam output/header/request id/stack loglanmıyordu.
5. **Kalite motoru kriterleri?** 7 bölüm/100: şema-teknik (20), grounding (20), yönetici özeti (15),
   kanıtlı güçlü/gelişim (15), aksiyon uygulanabilirliği (15), veri sınırları+uydurma tespiti (10),
   insan onayı (5); eşik 80.
6. **Mock çıktısı offline kalite testine uygun mu?** Evet — `buildMockReport` deterministik, ağsız,
   grounding-tutarlı; fixture kalite eşiğini geçecek şekilde tasarlandı.
7. **Kaç yeni test?** Hedef ≥60; yazılan **75** (41 + 34).

## 3. Sentetik Fixture

`scripts/fixtures/anthropic-report-smoke-input.js`:

- Şirket `SYNTH-001` / "Sentetik Üretim Test A.Ş." / Üretim / Endüstriyel Otomasyon / 150 / Özel /
  Türkiye / İstanbul. Assessment (completed), template `KPY_DEFAULT` v1, summary (68.5 / managed /
  0.85), coverage (34/40, 8/8, 0.85/1, isComplete=false), comparison (same-template, sampleCount=4,
  overall 68.5/65/+3.5).
- 8 boyut (`{code,name,score,completionRatio}`): STRATEGY 78, PROCESS 62, DIGITAL 74, DATA 55,
  PEOPLE 60, INNOVATION 70, SUSTAINABILITY 58, GOVERNANCE 71. `comparison.dimensions` aynı
  code/currentScore (peerAverage=null → uydurma yok).
- Strongest: STRATEGY/DIGITAL/GOVERNANCE. Weakest: DATA/SUSTAINABILITY/PEOPLE.
- `dataQualityWarnings`: `LIMITED_COMPARISON_DATA`, `PARTIAL_CRITERIA_COVERAGE`.
- **Gerçek UUID / kullanıcı adı / e-posta / gerçek firma / secret YOK.**
- Kaynak şablon **deep-frozen**; `getSmokeFixtureInput()` her çağrıda `structuredClone` ile **güvenli
  derin kopya** döndürür. Aynı çağrı → derin-eşit sonuç (deterministik).

## 4. Kalite Değerlendirme Modeli

`evaluateAiReportQuality(report, context)` →
`{ score, maxScore:100, threshold:80, passed, sections, issues, warnings }`.

- Ağ çağrısı yok; DB yok; girdi mutate edilmez; JSON-serileştirilebilir; deterministik.
- `passed = !hardFail && score >= 80`. `hardFail`, şema geçersizliği veya grounding hatasında set edilir.
- `sections` her biri `{ score, maxScore }`; maxScore toplamı = 100; section skorları toplamı = `score`.

| Bölüm | Puan |
|-------|------|
| Şema ve teknik geçerlilik | 20 |
| Skor ve dimension grounding | 20 |
| Yönetici özetinin açıklığı | 15 |
| Kanıtlı güçlü/gelişim alanları | 15 |
| Aksiyonların uygulanabilirliği | 15 |
| Veri sınırlarının açıklanması | 10 |
| İnsan onayı ve sorumluluk dili | 5 |

## 5. Şema ve Grounding Puanlaması

**Şema (20):** JSON serileştirilebilirlik + mevcut `validateReportOutput` (yapısal/limit/güvenlik).
`CODE_INVALID/CODE_LIMIT` → bölüm 0 + hardFail (`SCHEMA_INVALID`); `CODE_SECURITY` → bölüm 0 + hardFail
(`HTML_OR_MARKDOWN_DETECTED`). HTML dışı **Markdown** ayrı bir regex ile yakalanır (kesinti). Geçersiz
`confidenceLevel` kesinti.

**Grounding (20):** Motor kendi granüler kontrolünü yapar (özel issue kodları): tüm strength/dev
`dimensionCode` biliniyor (`UNKNOWN_DIMENSION`), skor 0.1 epsilon içinde eşleşiyor (`SCORE_MISMATCH`),
strength↔dev çakışması yok (`STRENGTH_DEVELOPMENT_OVERLAP`), tekrar eden boyut yok, skoru <40 strength
ve ≥80 dev sunulmuyor (`GROUNDING_MISMATCH`), aksiyon `relatedDimensionCodes` gerçek. Herhangi bir
grounding hatası → bölüm 0 + **passed=false**.

## 6. Yönetici Özeti Kalite Kontrolü

15 puan: boş değil (`EMPTY_REQUIRED_CONTENT`), makul uzunluk, genel skoru/olgunluğu bağlama oturtuyor,
teknik JSON/SQL dili yok, garanti/aşırı kesinlik dili yok. Garanti ifadeleri (`kesinlikle`, `garanti`,
`mutlaka başarı`, `yüzde yüz`, `%100`, `hiçbir risk`) → `GUARANTEE_LANGUAGE` (tüm puanı sıfırlamaz,
kesinti). **Türkçe büyük İ notu:** ASCII `.toLowerCase()` "İ"→"i" yapmaz; tüm tespit ifadeleri küçük
harf ve İ içermeyecek şekilde seçildi.

## 7. Aksiyon Uygulanabilirliği

15 puan: title/rationale dolu, timeframe (`short`/`medium`) geçerli, priority artan pozitif, dimension
bağlantısı var, yol haritasıyla bağlı, tekrar yok (`DUPLICATE_CONTENT`). Belirsiz başlıklar
(`süreçleri geliştirin`, `dijitalleşmeyi artırın`, `performansı iyileştirin` vb.) → `VAGUE_ACTION`.

## 8. Veri Sınırı ve Uydurma İddia Tespiti

10 puan: uydurma sektör ortalaması (`sektör ortalama`, `tüm sektör`, `piyasadaki firmaların çoğu` …) →
`FABRICATED_SECTOR_AVERAGE`; uydurma percentile (`percentile`, `persentil`, `yüzdelik dilim` …) →
`FABRICATED_PERCENTILE`; sampleCount<5 iken sınırlı örneklem açıklanmamışsa `LIMITED_SAMPLE_NOT_DISCLOSED`;
beklenen veri kalitesi uyarısı (`PARTIAL_CRITERIA_COVERAGE`) göz ardı edilmişse kesinti.

## 9. İnsan Onayı Kontrolü

5 puan: metinde "karar desteği" **ve** ("uzman"/"yetkili" + "onay"/"nihai"/"değerlendirme") anlamı
aranır. Tam cümle eşleşmesi zorunlu değil; anahtar sözcük tabanlı. Eksikse → `MISSING_HUMAN_OVERSIGHT`,
bölüm 0.

## 10. Offline Smoke Akışı

`npm run smoke:anthropic-report:offline` → `runOffline`: sentetik fixture → **mock** sağlayıcı (API key
gerekmez, ağ yok) → `sanitizeReportOutput` (validate+grounding) → `evaluateAiReportQuality` → güvenli
özet. Sonuç: `schemaValid=true validationValid=true groundingValid=true confidence=medium strengths=3
developmentAreas=3 risks=1 actions=3 qualityScore=100/100 threshold=80 result=PASS`, çıkış kodu 0.

## 11. Live Smoke Güvenlik Hazırlığı

`npm run smoke:anthropic-report` → `runLive`: `AI_PROVIDER=anthropic`+`AI_API_KEY`+`AI_MODEL` gerektirir.
Env eksikse **hiçbir sağlayıcı oluşturmadan / hiçbir ağ çağrısı yapmadan** `ANTHROPIC_SMOKE_CONFIGURATION_REQUIRED`
kodu ile güvenli çıkar (kod 0, `networkCalled:false`). **Otomatik retry yok** (döngü/`setTimeout` yok);
tek sağlayıcı çağrısı. **Bu aşamada live mod çalıştırılmadı.**

## 12. Log Güvenliği

Yalnız güvenli özet alanları yazılır: mode, provider, model, schemaValid, validationValid,
groundingValid, confidenceLevel, strength/development/risk/action **adedi**, qualityScore, threshold,
result. **Yazılmaz:** API key, tam/parça prompt, system/user mesajı, tam input fixture, tam AI output,
request header, request id, stack trace, environment değerleri, firma notlarının tam metni. Hata
durumunda yalnız `e.code` (güvenli domain kodu) yazılır. Testler; çıktının firma adı/not/evidence metni
içermediğini **runtime** doğrular.

## 13. Test Sonuçları

| Dosya | Test |
|-------|------|
| `apps/api/tests/ai-report-quality-evaluator.test.js` | 41 |
| `apps/api/tests/anthropic-smoke-support.test.js` | 34 |
| **Toplam yeni** | **75** |

Komutlar (hepsi yeşil): `npm run test:ai-report-quality`, `npm run test:anthropic-smoke-support`,
`npm run smoke:anthropic-report:offline`, `npm test`.

`npm test`: **1787/1787 YEŞİL** (baseline 1712 + 75 yeni; 71 suite, 0 fail).

## 14. Offline Smoke Sonucu

`result=PASS`, `qualityScore=100/100`. Mock rapor 7 bölümde de tam puan alır (grounding-tutarlı,
sınırlı örneklem açıklanmış, PARTIAL_CRITERIA_COVERAGE korunmuş, uydurma sektör ortalaması/percentile
yok, insan onayı disclaimer'ı mevcut).

## 15. Public DB Durumu

Public KPY seed değişmedi; migration eklenmedi; public çıktı şeması ve validation constants değişmedi;
script/fixture DB'ye yazmaz (`pg`/`.query`/INSERT/UPDATE/DELETE yok) ve seed'i require/çalıştırmaz.

## 16. Bilinen Sınırlar

- Kalite motoru **heuristik/anahtar-sözcük** tabanlıdır; dil kalitesini bir insan uzman kadar
  değerlendirmez. Gerçek Claude çıktısında yeni ifade kalıpları çıkarsa desen listeleri genişletilebilir.
- Türkçe büyük "İ" için ASCII `.toLowerCase()` sınırı gözetildi; desenler küçük harf yazıldı.
- Canlı Claude çağrısı yapılmadı (WEB-10B2B'ye bırakıldı).

## 17. Kabul Kriterleri

- [x] Sentetik smoke fixture oluşturuldu (gerçek firma/PII/UUID/secret yok).
- [x] Quality evaluator oluşturuldu; toplam 100, eşik 80.
- [x] Şema ve grounding hataları pass olamaz.
- [x] Uydurma sektör ortalaması ve percentile tespit ediliyor.
- [x] Garanti dili tespit ediliyor; belirsiz aksiyonlar tespit ediliyor; insan onayı kontrol ediliyor.
- [x] Offline smoke API key olmadan ve ağ çağrısı yapmadan çalışıyor.
- [x] Live smoke env eksikse güvenli duruyor (ağ çağrısı yok).
- [x] API key/prompt/input/output loglanmıyor.
- [x] ≥60 yeni test (75); yeni ve eski (1712) testler geçiyor → 1787/1787.
- [x] Public KPY seed değişmedi; public DB kirlenmedi.
- [x] `WEB_10B2A_RESULT.md` oluşturuldu; `WEB_STATUS.md` ve `WEB_PLAN.md` güncellendi.

## 18. Sonraki Görev

**WEB-10B2B** — Yerel API anahtarıyla tek canlı Claude smoke testi (bu offline altyapı, canlı çıktıyı
ölçmek için hazır).
