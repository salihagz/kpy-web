# WEB-10A4 — AI Rapor Servis Katmanı, Versiyonlama ve API Endpoint’leri (SONUÇ)

## 1. Genel sonuç

AI değerlendirme raporu üretimi uçtan uca backend üzerinde çalışır hâle getirildi:
assessment verisi → güvenli input snapshot + kıyaslama → mock provider ile yapılandırılmış
rapor → sanitize + validate + grounding → `ai_assessment_reports` tablosuna **versiyonlu**
kayıt → listeleme / detay / latest → düzenleme → insan onayı → audit log → 6 API endpoint.

- Yeni servis: `apps/api/src/services/assessment-ai-report.service.js`
- Yeni endpoint’ler: mevcut `assessments.routes.js` altına eklendi (6 uç).
- Yeni testler: **110** (service 70 + API 40). Hepsi yeşil.
- `npm test` tamamen yeşil (eski tüm testler + yeni 110). Public KPY seed’i değişmedi.
- Bu aşamada gerçek dış AI API çağrısı, frontend, PDF, yeni migration YOK (planlandığı gibi).

## 2. Önceki yarım oturumdan kalan durum

Önceki oturum kullanım limiti nedeniyle yalnız `models/ai-report.constants.js` dosyasına
`AI_REPORT_AUDIT_ACTIONS`, `AI_REPORT_PROMPT_VERSION`, `AI_REPORT_DEFAULT_PROVIDER`
sabitlerini ekleyecek kadar ilerlemişti. Servis, route, test veya sonuç dokümanı YOKTU.

Karar: bu sabitler korundu ve yeniden kullanıldı; hiçbir dosya körlemesine yeniden
yazılmadı. WEB-10A1/A2/A3 çıktıları (migration 007, input/comparison/provider/validation
servisleri) olduğu gibi tüketildi.

## 3. Ön analiz (teknik kararlar)

1. **DI deseni:** Servis fonksiyonları `(args…, actor, pool/options)` alır, `{ ok, status,
   error, code }` veya `{ ok:true, report/items/… }` döner (mevcut assessment.service ile aynı).
2. **Audit:** `audit.service.writeAuditLog(client, {...})` transaction içinde; hassas
   anahtarlar `safeJsonReplacer` ile zaten redакte edilir.
3. **Yetki:** Route’ta `requirePermission(...)` + serviste `hasPermission(actor.role, …)`
   ikinci savunma.
4. **Transaction sınırı:** Versiyon ayırma + `generating` kaydı KISA transaction; provider
   çağrısı + sanitize/validate transaction DIŞINDA; sonuç (`review`/`failed`) ayrı kısa
   transaction.
5. **Provider neden uzun transaction dışında:** Model çağrısı yavaş/dış kaynağa bağlı
   olabilir; DB kilidini bu süre boyunca tutmak bağlantı havuzunu ve satır kilitlerini
   tıkar. Bu yüzden yalnız versiyon ayırma kilitlenir.
6. **Version yarışı:** `SELECT … FOR UPDATE` ile assessment satırı kilitlenir →
   `COALESCE(MAX(version),0)+1`. Eş zamanlı istekler serileşir; `uq_ai_reports_assessment_version`
   son savunma, `23505` durumunda sınırlı (3) retry.
7. **Approved değişmezliği:** Servis, yalnız `status='review'` düzenleme/onaylamaya izin
   verir; `approved` düzenlenemez.
8. **Yeni onay:** Yeni rapor `approved` olunca aynı assessment’ın önceki `approved`
   raporları `superseded` olur; eski `approved_by`/`approved_at` KORUNUR.
9. **API sözleşmesi:** `{ ok:true, report }` / `{ ok:true, items, total, limit, offset }`;
   hata `{ ok:false, error, code }`. Snapshot’lar cevaba GİRMEZ.
10. **Önceki oturum:** yalnız sabitler; kalan tüm maddeler bu oturumda tamamlandı.

## 4. Generate işlem akışı

`generateReport(assessmentId, actor, { pool, provider?, promptVersion?, createProvider? })`:

1. Yetki (`assessments.edit`) → yoksa 403.
2. `assessmentId` format kontrolü → 400.
3. Provider ÖNCE oluşturulur (`createAiProvider`); desteklenmeyen/yapılandırılmamış
   sağlayıcı **hiç kayıt oluşturmadan** reddedilir (400).
4. Assessment var mı / arşivli mi (hızlı önkoşul) → 404 / 409.
5. `buildReportInput` ile güvenli input snapshot (skor/summary önkoşulları burada zorlanır;
   eksikse 409 `ASSESSMENT_SCORES_REQUIRED` / `ASSESSMENT_SUMMARY_REQUIRED`).
6. Versiyon ayrılır + `status='generating'` kaydı (kilitli kısa transaction).
7. Provider çağrısı (transaction DIŞINDA) → `generateStructuredReport(inputSnapshot)`.
8. `sanitizeReportOutput(raw, context)` (sanitize + validate + grounding tek adımda).
9. Başarılı → `status='review'`, `output_json`, `confidence_level`, `edited_output_json=NULL`,
   `error_message=NULL`; eski `review` raporlar `superseded` yapılır; audit `AI_REPORT_GENERATED`.
10. Başarısız (provider exception veya validation) → `status='failed'`, güvenli
    `error_message`; audit `AI_REPORT_FAILED`; kullanıcıya 502 `AI_REPORT_GENERATION_FAILED`.

Grounding context: `dimensionCodes` = `snapshot.dimensions[].code`; `dimensionScores` =
`snapshot.comparison.dimensions[].currentScore` (provider’ın kullandığı kaynak skorla birebir).

## 5. Transaction ve version locking

- **Transaction A (versiyon ayırma):** `BEGIN` → `SELECT id, archived_at FROM assessments
  WHERE id=$1 FOR UPDATE` → `MAX(version)+1` → `INSERT … 'generating'` → `COMMIT`.
  `23505` (unique version) → `ROLLBACK` + retry (maks 3), tükenirse 409
  `AI_REPORT_VERSION_CONFLICT`.
- **Provider + doğrulama:** transaction YOK.
- **Transaction B (review/failed):** yalnız ilgili satırı `status='generating'` guard’ıyla
  günceller; başarıda eski review’ları supersede eder; audit yazar.

Eş zamanlılık testi (service #5): 3 paralel generate → versiyonlar `[1,2,3]`, çakışma yok.

## 6. Başarılı / başarısız rapor kayıtları

**Başarılı (`review`):** `provider, model_name, prompt_version, input_snapshot,
comparison_snapshot, output_json, edited_output_json=NULL, confidence_level, generated_by,
generated_at, error_message=NULL`.

**Başarısız (`failed`):** `version, assessment_id, provider, model_name, prompt_version,
input_snapshot, comparison_snapshot, generated_by, generated_at` korunur;
`error_message` GÜVENLİ (yalnız kendi domain kodumuz, ≤ 8000 karakter). Ham provider
cevabı / stack trace / secret **yazılmaz**; `output_json` NULL kalır. Önceki geçerli
`review`/`approved` rapor bozulmaz.

## 7. List / detail / latest response sözleşmesi

**Liste öğesi:** `id, assessmentId, version, status, provider, modelName, promptVersion,
confidenceLevel, generatedAt, approvedAt, generatedBy, approvedBy, createdAt, updatedAt,
hasEditedOutput`. Tam `output`/snapshot DÖNMEZ. Sıralama `version DESC`, `limit`(≤100)/
`offset`/`total`.

**Detay / latest:** `id, assessmentId, version, status, provider, modelName, promptVersion,
confidenceLevel, output, originalOutput, hasEditedOutput, errorMessage, generatedAt,
approvedAt, generatedBy, approvedBy, createdAt, updatedAt`.
`output` = `edited_output_json ?? output_json`; `originalOutput` = `output_json`.
`input_snapshot` / `comparison_snapshot` ASLA dönmez. Başka assessment’a ait `reportId`
erişilemez (404).

## 8. Edit akışı

`updateReportContent(assessmentId, reportId, output, actor, { pool })`:
- Yalnız `status='review'` düzenlenebilir (aksi 409 `AI_REPORT_EDIT_NOT_ALLOWED`).
- Gövde yalnız `output` nesnesi; DB kolonları doğrudan değiştirilemez (route body guard).
- `sanitizeReportOutput` (whitelist + validate + grounding) yeniden çalışır; hata → 422.
- `edited_output_json` yazılır; `output_json` KORUNUR; `confidence_level` effective
  çıktıya göre güncellenir; `updated_at` güncellenir.
- Audit `AI_REPORT_EDITED` (metadata: `assessmentId, reportId, version, status`; tam metin/
  snapshot YOK).

## 9. Approve ve supersede akışı

`approveReport(assessmentId, reportId, actor, { pool })`:
- Yalnız `status='review'` onaylanabilir; `approved` tekrar → 409 `AI_REPORT_ALREADY_APPROVED`;
  diğer durumlar → 409 `AI_REPORT_APPROVAL_NOT_ALLOWED`.
- Effective output (`edited` varsa o) transaction içinde yeniden validate edilir (422 aksi).
- Önceki `approved` raporlar `superseded` yapılır (eski `approved_by`/`approved_at` korunur).
- `status='approved'`, `approved_by=actor.id`, `approved_at=now`, `updated_at=now`.
- Audit `AI_REPORT_APPROVED`.

**Supersede politikası (§12):** Yeni generate BAŞLARKEN eski review hemen supersede
edilmez; yeni generate **failed** olursa eski review korunur; yeni generate **review**
olursa eski review’lar supersede olur; **approved** rapor yalnız yeni rapor **approved**
olduğunda supersede olur; failed raporlar geçmişte saklanır.

## 10. Permission matrisi (backend’de zorunlu)

| İşlem | İzin | viewer | field_expert | admin |
|------|------|--------|--------------|-------|
| list / latest / detail | `assessments.view` | ✓ | ✓ | ✓ |
| generate (POST) | `assessments.edit` | ✗ (403) | ✓ | ✓ |
| edit (PUT) | `assessments.edit` | ✗ (403) | ✓ | ✓ |
| approve (POST) | `assessments.manage` | ✗ (403) | ✗ (403) | ✓ |

Not: `assessments.manage` yalnız `admin` rolündedir (`auth/permissions.js`).

## 11. Endpoint’ler

```
POST /api/v1/assessments/:id/ai-reports                 → 201 (üret)
GET  /api/v1/assessments/:id/ai-reports                 → 200 (listele)
GET  /api/v1/assessments/:id/ai-reports/latest          → 200 / 404
GET  /api/v1/assessments/:id/ai-reports/:reportId       → 200 / 404
PUT  /api/v1/assessments/:id/ai-reports/:reportId       → 200 (düzenle)
POST /api/v1/assessments/:id/ai-reports/:reportId/approve → 200 (onayla)
```

- `/latest` route’u `:reportId` dinamik route’undan ÖNCE tanımlıdır.
- Generate gövdesi yalnız `{ provider?, promptVersion? }`; varsayılanlar
  `AI_REPORT_DEFAULT_PROVIDER` (`mock`) ve `AI_REPORT_PROMPT_VERSION` (`kpy-report-v1`).
- Body guard: `apiKey, api_key, token, authorization, modelName, model_name, inputSnapshot,
  comparisonSnapshot, status, version, approvedBy, generatedBy` gönderilirse **400**.
- Edit gövdesi yalnız `{ output }`.

## 12. HTTP durum kodları

201 generate · 200 list/detail/latest/edit/approve · 400 geçersiz UUID / kabul edilmeyen
alan / kullanılamayan sağlayıcı · 401 oturumsuz · 403 yetki · 404 not found / mismatch ·
409 archived / önkoşul (summary/score) / state conflict (edit/approve/already-approved/
version conflict) · 422 çıktı doğrulama (edit/approve) · 502 provider/generation failure.
Ham stack trace / SQL hatası cevaba GİRMEZ.

## 13. Audit log

Yazılan action’lar: `AI_REPORT_GENERATED`, `AI_REPORT_FAILED`, `AI_REPORT_EDITED`,
`AI_REPORT_APPROVED` (sabit: `models/ai-report.constants.js` `AI_REPORT_AUDIT_ACTIONS`).
Metadata: `assessmentId, reportId, version, provider, status`. Gürültüyü azaltmak için
per-satır `SUPERSEDED` audit’i YAZILMAZ (supersede, GENERATED/APPROVED bağlamında olur).
Audit’e input/comparison snapshot, AI output tam metni, prompt, API key, secret, stack
YAZILMAZ.

## 14. Test sonuçları

- Yeni: `apps/api/tests/assessment-ai-report-service.test.js` (70 test) +
  `apps/api/tests/assessment-ai-report-api.test.js` (40 test) = **110 yeni test**, hepsi yeşil.
- Komutlar: `npm run test:ai-report-service`, `npm run test:ai-report-api`.
- `npm test` (test-concurrency=1) **tamamen yeşil**: eski tüm testler + yeni 110.
- Kapsam: generate review/version/eş zamanlılık/lock, archived/summary/score reddi,
  unsupported provider, snapshot/comparison/output kaydı, provider exception & invalid
  output → failed (güvenli error, stack/secret yok), audit, list DESC/pagination/total/
  tam-output sızmaması, latest/detail, mismatch 404, edit review-only/sanitize/grounding/
  security/audit/orijinal korunumu, approve/already-approved/failed-reddi/supersede/eski
  metadata korunumu, permission matrisi, 6 endpoint, CSRF (unsafe zorunlu, GET muaf),
  API key/modelName reddi, snapshot/secret sızmaması, public seed değişmezliği.

## 15. Public DB durumu

Tüm testler **izole test şemasında** çalışır (`test_air_…`, `test_aira_…`); public şema
ve resmi `KPY_DEFAULT` seed’i SİLİNMEDİ, DEĞİŞTİRİLMEDİ, YENİDEN SEED EDİLMEDİ. Test #112
resmi seed’i izole şemaya tohumlayıp AI-rapor akışının onu değiştirmediğini doğrular.
Yeni migration YOK; şema sürümü 7 (WEB-10A1) korunur.

## 16. Bilinen sınırlar

- Yalnız `mock` provider aktiftir; `anthropic/openai/gemini` REZERVE (yapılandırma/destek
  hatası döner). Gerçek dış AI çağrısı YOK (WEB-10B).
- Kıyaslama percentile/sektör ortalaması içermez (WEB-10A2 sınırı korunur).
- Version yarışı esas olarak `FOR UPDATE` ile serileşir; unique constraint + sınırlı retry
  son savunmadır (sonsuz retry yok).
- Frontend / PDF / RAG kapsam dışıdır.

## 17. Kabul kriterleri (durum)

- [x] Yarım kalan çalışma incelendi, mevcut ilerleme korundu.
- [x] `assessment-ai-report.service.js` tamamlandı (6 public metot).
- [x] Generate snapshot + comparison + provider + validation kullanıyor.
- [x] Raporlar DB’ye versiyonlu kaydediliyor; eş zamanlı çakışma önleniyor.
- [x] Provider çağrısı uzun transaction dışında; failed rapor güvenli kaydediliyor.
- [x] List/latest/detail çalışıyor; edit yalnız review; approved değiştirilemiyor.
- [x] Approve eski approved’ı superseded yapıyor; eski onay metadata korunuyor.
- [x] Permission matrisi backend’de; 6 endpoint çalışıyor; audit yazılıyor.
- [x] Snapshot cevaba sızmıyor; body’den apiKey/modelName kabul edilmiyor.
- [x] ≥110 yeni test tamam ve geçiyor; eski testler geçiyor; `npm test` yeşil.
- [x] Public KPY seed değişmedi; public şema test verisiyle kirlenmedi.
- [x] `WEB_10A4_RESULT.md` tamamlandı; `WEB_STATUS.md` / `WEB_PLAN.md` güncellendi.

## 18. Sonraki görev

**WEB-10B — Gerçek AI sağlayıcısı ve kurumsal performans uzmanı prompt paketi.**
