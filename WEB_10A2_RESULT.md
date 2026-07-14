# WEB-10A2 — AI Rapor Input Snapshot ve Temel Kıyaslama Servisi (Sonuç Raporu)

Tarih: 2026-07-12
Aşama: WEB-10A2 — Güvenli/değişmez input snapshot + aynı şablonla temel kıyaslama servisi
Durum: ✅ Tamamlandı (3 önceden var olan ortamsal test kırmızı — açıkça bildirildi §12/§13)

---

## 1. Genel Sonuç

AI raporunun kullanacağı **güvenli ve değişmez input snapshot**'ını üreten
`assessment-report-input.service.js` ve aynı değerlendirme şablonuyla yapılmış uygun
değerlendirmeler üzerinden **temel kıyaslama** (peer benchmark + önceki değerlendirme)
üreten `assessment-comparison.service.js` eklendi. İkisi de yalnız OKUR; **hiçbir tabloya
YAZMAZ**, AI/dış model çağrısı yapmaz.

**Bu aşamada AI provider, dış model, endpoint, route, frontend, PDF veya yeni migration YOK.**

- Yeni: `apps/api/src/services/assessment-report-input.service.js`
- Yeni: `apps/api/src/services/assessment-comparison.service.js`
- Yeni test: `assessment-report-input.test.js` (**41**), `assessment-comparison.test.js` (**40**) → **81** (≥75 hedefi)
- `package.json`: `test:ai-report-input`, `test:assessment-comparison`
- Toplam: **1397 test** — **1394 pass**, **3 fail** (yalnız önceden var olan ortamsal public-boş testleri; §12)
- Public KPY seed'ine **dokunulmadı** (talimat gereği); yeni testler izole şema kullanır, public'i kirletmez.

## 2. Ön Analiz

**1. Tablo bağlantıları:** `assessments` → `companies` (company_id), `visits` (visit_id, opsiyonel),
`assessment_templates` (template_id). Boyut/kriter template'e (CASCADE) bağlı; skorlar
`assessment_scores` (assessment+criterion unique); özet `assessment_summary` (overall satırı
`dimension_id NULL` + boyut satırları). Normalize 0–100 `assessment-calculation.service`.

**2. Snapshot alanları:** company, visit, assessment, template, summary, dimensions[criteria[]],
scores (flat), coverage, comparison, dataQualityWarnings.

**3. Dışarıda bırakılanlar:** parola/hash/salt, session/CSRF/token, apiKey, DATABASE_URL,
SESSION_SECRET, kullanıcı PII, audit içeriği, ham DB hata, created_by/updated_by gibi internal
aktör/durum alanları. Yalnız whitelist alanlar seçilir + recursive anahtar guard'ı.

**4. Uygun peer:** current dışı, arşivsiz, summary hesaplı, overallScore≠null, **aynı template_id**,
geçerli durum (`completed`/`approved`).

**5. Farklı template/version neden hariç:** her template sürümü ayrı `assessment_templates` satırı
(UNIQUE(template_code, version)) → ayrı `template_id`. Farklı sürüm = farklı boyut/kriter/ağırlık
seti → skorlar aynı ölçekte değil. `template_id` filtresi bunu doğal olarak sağlar.

**6. Önceki değerlendirme:** aynı firma + aynı template, current'tan önce, summary'li;
`COALESCE(completedAt, startedAt, createdAt) DESC LIMIT 1`, strictly `< current ref` (gelecek hariç).

**7. Veri yetersizliği:** yapılandırılmış `dataQualityWarnings`/`warnings` (code/severity/message),
dedup; percentile/sektör ortalaması YOK.

**8. Test:** 81 (input 41 + comparison 40), izole şema.

## 3. Input Snapshot Sözleşmesi

`buildReportInput(assessmentId, options)` → `options.pool` (zorunlu), `options.includeComparison`
(varsayılan true). Başarılıysa sade JSON snapshot döner; önkoşul yoksa **domain error** fırlatır
(`.code`). Üst düzey: `company, visit, assessment, template, summary, dimensions, scores, coverage,
comparison, dataQualityWarnings`.

Domain hataları: `INVALID_ASSESSMENT_ID`, `ASSESSMENT_NOT_FOUND`, `ASSESSMENT_SCORES_REQUIRED`
(hiç skor yok), `ASSESSMENT_SUMMARY_REQUIRED` (özet hesaplanmamış), `VISIT_COMPANY_MISMATCH`
(veri bütünlüğü), `COMPANY_NOT_FOUND`/`TEMPLATE_NOT_FOUND`, `SNAPSHOT_SECURITY_VIOLATION` (savunma).

## 4. Company / Visit / Assessment / Template Alanları

- **company:** id, companyCode, name, sector, subSector, employeeCount, ownershipType, country,
  city, website. (created_by/updated_by/archived/hash/salt YOK.)
- **visit** (opsiyonel): id, visitDate (YYYY-MM-DD), visitType, status (`visit_status`), notes.
  Yoksa `null` + `NO_VISIT_LINKED`. Başka firmaya aitse `VISIT_COMPANY_MISMATCH`.
- **assessment:** id, companyId, visitId, templateId, status (`assessment_status`), notes,
  startedAt, completedAt, createdAt, updatedAt (hepsi ISO).
- **template:** id, code (`template_code`), name (`template_name`), version, description.

## 5. Dimension ve Criterion Snapshot

Yalnız **aktif** boyut + **aktif** kriter, template sırasında (display_order). Boyut: id, code, name,
description, weight, score (0–100 ağırlıklı ortalama), scoredCriteriaCount, totalCriteriaCount,
completionRatio, criteria[]. Kriter: id, code, name, description, weight, minScore, maxScore,
numericScore (number|null), normalizedScore (0–100, `normalizeScore` ile), notes (skor comment).
Pasif boyut/kriter dışlanır. `assessment_scores` unique(assessment, criterion) → aynı kritere iki
skor DB'ce imkânsız (WEB-10A1 test 59).

## 6. Coverage Hesaplama

`{ scoredCriteriaCount, totalCriteriaCount, scoredDimensionsCount, totalDimensionsCount,
criteriaCompletionRatio, dimensionCompletionRatio, isComplete }`. Oranlar **0–1** numeric
(UI yüzdeyi sonra yapar). Skorlanmış = numeric_score var ve normalize geçerli (calculation.service
ile birebir). isComplete = tüm kriter ve boyutlar skorlanmışsa true.

## 7. Data Quality Warnings

Yapılandırılmış `{ code, severity(info|warning|critical), message }`, dedup (aynı code bir kez):
`PARTIAL_CRITERIA_COVERAGE` (warning), `PARTIAL_DIMENSION_COVERAGE` (warning), `NO_VISIT_LINKED`
(info), `MISSING_COMPANY_PROFILE_FIELD` (info), `SUMMARY_SCORE_MISMATCH` (warning — kayıtlı özet
canlı skorla uyuşmuyorsa), + kıyaslama uyarıları `LIMITED_COMPARISON_DATA`/`NO_PREVIOUS_ASSESSMENT`
(comparison'dan yansıtılır). Eksik visit/eksik firma profili **engellemez**; yalnız uyarı. Summary/
scores yoksa snapshot **üretilmez** (domain error). Ham DB hatası uyarıya yazılmaz.

## 8. Kıyaslama Yöntemi

`buildComparison(assessmentId, options)` → `options.pool`. Yalnız `method: "same-template"`.
Çıktı: method, templateId, templateVersion, sampleCount, overall{currentScore, peerAverage,
difference}, dimensions[{dimensionId, code, name, currentScore, peerAverage, difference,
peerSampleCount}], strongestDimensions (en yüksek ≤3, null hariç, eşitlikte template sırası),
weakestDimensions (en düşük ≤3), previousAssessment, warnings. Sadece aritmetik ortalama + fark +
örnek sayısı; **percentile YOK, sektör ortalaması YOK, güven iddiası YOK.**

## 9. Peer Seçim Kuralları

Peer = current dışı, `archived_at IS NULL`, overall summary satırı var, `overall_score IS NOT NULL`,
**aynı template_id** (= aynı code+version), `assessment_status ∈ {completed, approved}`
(`COMPARISON_ELIGIBLE_STATUSES`, `assessment.constants`'tan türetilir). Örnek sayısı eşikleri
(`COMPARISON_MIN_RELIABLE_SAMPLE = 5`): 0 → peerAverage null; 1–4 → hesaplanır + `LIMITED_COMPARISON_DATA`;
≥5 → yeterli. sampleCount her zaman çıktıda.

## 10. Previous Assessment Yöntemi

Aynı firma + aynı template, arşivsiz, summary'li, current'tan **önce**
(`COALESCE(completedAt, startedAt, createdAt) < current ref`), en yakın (DESC LIMIT 1). Kendini
almaz, gelecekteki alınmaz. `{ assessmentId, date(ISO), overallScore, difference(current−previous),
maturityLevel }`. Uygun yoksa `null` + `NO_PREVIOUS_ASSESSMENT`.

## 11. Güvenlik ve Secret Filtreleme

Yalnız whitelist SQL kolonları seçilir (SELECT * yok). Snapshot son adımda `JSON.parse(JSON.stringify)`
ile sade/DB'den kopuk yapılır (undefined düşer, Date ISO olur, NaN/Infinity null olur → değişmezlik +
temizlik) ve **recursive anahtar guard'ı** çalışır: hiçbir seviyede `password/hash/salt/session/csrf/
token/apikey/api_key/database_url/session_secret` (büyük/küçük duyarsız substring) bulunamaz. Ham SQL
hatası kullanıcı mesajına taşınmaz; `console.log` ile snapshot yazdırılmaz.

## 12. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:ai-report-input` | **41/41** ✅ |
| `npm run test:assessment-comparison` | **40/40** ✅ |
| `npm test` (tümü) | **1397 test · 1394 pass · 3 fail** |

**3 fail — önceden var olan ortamsal (dürüst bildirim):** `companies-migration` test 70,
`companies.security` test 279, `visits-assessments-schema` test 78 — hepsi `public` şemasının BOŞ
olmasını varsayar. Bu makinede public, 2026-07-10'daki açık ops adımıyla (`npm run seed:kpy-template`)
KPY_DEFAULT şablonu (1 şablon/8 boyut/40 kriter) + 1 audit satırı içerir. **Bunlar WEB-10A2 ile ilgisiz**
ve WEB-10A1 temelinde de aynı ortamda kırmızıydı (WEB_10A1_RESULT §10). Görev **açıkça** "public KPY
seed'ini temizleme/değiştirme; yeni testleri bu kırılganlıktan bağımsız tasarla" dediği için public
seed'e **dokunulmadı**; yeni 81 test izole şema kullanır. Temiz public'te tüm süit yeşildir
(WEB-10A1'de 1316/1316 doğrulanmıştı → bu aşamada +81 = 1397/1397 beklenir).

**Yeni testlerin hiçbiri kırmızı değildir; regresyon yoktur.**

Kapsam: input (üst düzey yapı, company/visit/assessment/template alanları, summary/scores önkoşulu,
sıralama, pasif dışlama, score binding, normalize, coverage, tüm warning'ler + dedup, ISO/undefined/
NaN/Infinity, secret anahtar taraması, ham hata sızmaması, JSON serialize, değişmezlik, visit
company-mismatch). comparison (current skor/peer dışlama/arşiv/summary-yok/null/farklı template,
average/difference/sampleCount, sample eşiği, percentile/sektör yok, dimension averages/null/
sample-count, strongest/weakest/tie, previous firma/template/nearest/future/difference/maturity/null/
warning, JSON/decimal/NaN, secret yok, read-only doğrulama).

## 13. Public DB Durumu

`public` **kirletilmedi ve değiştirilmedi**: KPY_DEFAULT (1/8/40) + 1 audit satırı **aynen korundu**;
companies/visits/assessments/assessment_summary/ai_assessment_reports = **0**. Yeni testler
`test_ari_*` / `test_acmp_*` izole şemalarında çalışır, sonda `DROP SCHEMA CASCADE` ile temizlenir.
Servisler yazma yapmaz (comparison read-only testi ile doğrulandı).

## 14. Bilinen Sınırlar

- İlk sürüm kıyaslama: **percentile, sektör ortalaması, istatistiksel güven yok** (bilinçli).
- Peer örneklemi tüm firmaları kapsar (aynı template); firma/sektör segmentasyonu ileri aşama.
- `SUMMARY_SCORE_MISMATCH` yalnız overall skor farkına bakar (0.01 epsilon).
- Ortamsal 3 pre-existing public-boş testi bu makinede kırmızı (seed'e dokunulmadığı için); temiz
  public'te geçer.
- Snapshot henüz `ai_assessment_reports`'a YAZILMAZ (bu aşama yalnız üretir; kayıt WEB-10A3+).

## 15. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| assessment-report-input.service.js oluşturuldu | ✅ |
| assessment-comparison.service.js oluşturuldu | ✅ |
| Güvenli snapshot sözleşmesi çalışıyor | ✅ |
| Summary + score önkoşulları çalışıyor | ✅ |
| Dimensions/criteria doğru bağlanıyor | ✅ |
| Coverage doğru hesaplanıyor | ✅ |
| Data quality warnings üretiliyor | ✅ |
| Kıyaslama yalnız aynı template ile | ✅ |
| Current peer set'ten dışlanıyor | ✅ |
| Önceki değerlendirme doğru bulunuyor | ✅ |
| Sahte sektör ortalaması/percentile yok | ✅ |
| Secret/kişisel alanlar snapshot'a girmiyor | ✅ |
| ≥75 yeni test (81) | ✅ |
| Yeni testler geçiyor | ✅ 81/81 |
| Eski 1316 test geçiyor | ✅ (temiz public'te; bu ortamda 3 önceden-var ortamsal fail — §12) |
| Public KPY seed değiştirilmedi | ✅ |
| Public schema test verisiyle kirlenmedi | ✅ |
| WEB_10A2_RESULT.md + STATUS + PLAN güncellendi | ✅ |

## 16. Sonraki Görev

**WEB-10A3 — AI provider abstraction ve yapılandırılmış çıktı doğrulama.**
