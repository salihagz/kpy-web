# WEB-08B — Visits ve Değerlendirme API Service/Repository Katmanı (Sonuç Raporu)

Tarih: 2026-07-09
Aşama: WEB-08B — Ziyaret ve değerlendirme modülü iş mantığı (service), doğrulama
(validation), HTTP yönlendirme (routes) ve test katmanı
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

WEB-08A'da kurulan 7 tablolu şema üzerine ziyaret (visits) ve değerlendirme
(assessments) modüllerinin **tam yığın** iş mantığı katmanı eklendi: doğrulama,
servis (transaction + audit), HTTP route'ları, `app.js`/`server.js` bağlantısı ve
testler. Companies modülünün deseni birebir izlendi.

- Kapsam (onaylı): **Visits CRUD + Assessments oturum CRUD + kriter Scores upsert/list/delete**
- Kapsam dışı (bilinçli): şablon/boyut/kriter yönetim CRUD'u ve varsayılan KPY
  şablonu seed'i → **WEB-08C**; skor hesaplama/olgunluk motoru → sonraki aşama.
- Yeni izin: `visits.view`, `assessments.view` (admin/field_expert/viewer)
- Yeni kaynak dosyası: **6** (2 validation, 2 service, 2 routes)
- Değişen dosya: **4** (`permissions.js`, `app.js`, `server.js`, `package.json`)
- Yeni test: **70** (visit.service 23, assessment.service 26, visits.api 11,
  assessments.api 10) — hepsi izole `test_*` şemasında
- Toplam: **826/826** test geçiyor (eski 756 korundu)
- Public şema: **kirlenmedi** (7 tablo da 0 kayıt; artık test şeması yok)

## 2. Oluşturulan / Değişen Dosyalar

| Dosya | Tür | Açıklama |
|-------|-----|----------|
| `apps/api/src/validation/visits.validation.js` | yeni | Ziyaret giriş doğrulaması (saf) |
| `apps/api/src/validation/assessments.validation.js` | yeni | Oturum + skor giriş doğrulaması (saf) |
| `apps/api/src/services/visit.service.js` | yeni | Ziyaret iş mantığı (CRUD + arşiv + audit) |
| `apps/api/src/services/assessment.service.js` | yeni | Oturum CRUD + skor upsert/list/delete |
| `apps/api/src/routes/visits.routes.js` | yeni | `/api/v1/visits` HTTP yönlendirmeleri |
| `apps/api/src/routes/assessments.routes.js` | yeni | `/api/v1/assessments` (+ `/scores`) yönlendirmeleri |
| `apps/api/src/auth/permissions.js` | değişti | `visits.view` + `assessments.view` eklendi |
| `apps/api/src/app.js` | değişti | visits/assessments router kaydı + mutation rate-limit yolları |
| `apps/api/src/server.js` | değişti | Router'lar örneklenip app'e bağlandı |
| `package.json` | değişti | 4 yeni `test:*` scripti |
| `apps/api/tests/visit.service.test.js` | yeni | 23 test |
| `apps/api/tests/assessment.service.test.js` | yeni | 26 test |
| `apps/api/tests/visits.api.test.js` | yeni | 11 test |
| `apps/api/tests/assessments.api.test.js` | yeni | 10 test |

## 3. HTTP Uç Noktaları

**Visits** (`/api/v1/visits`):
- `GET /` — liste (filtre: companyId, visitType, visitStatus, leadUserId, dateFrom,
  dateTo, includeArchived, limit, offset) — `visits.view`
- `GET /:id` — detay — `visits.view`
- `POST /` — oluştur — `visits.manage`
- `PUT /:id` — güncelle — `visits.manage`
- `POST /:id/archive`, `POST /:id/restore` — soft arşiv/geri yükle — `visits.manage`

**Assessments** (`/api/v1/assessments`):
- `GET /` — liste (filtre: companyId, visitId, templateId, assessmentStatus,
  includeArchived, limit, offset) — `assessments.view`
- `GET /:id` — detay — `assessments.view`
- `POST /` — oturum oluştur — `assessments.edit`
- `PUT /:id` — güncelle (durum geçişi dahil) — `assessments.edit`
  (durumu `approved` yapmak ek olarak `assessments.validate` ister)
- `POST /:id/archive`, `POST /:id/restore` — `assessments.edit`
- `GET /:id/scores` — kriter skorları — `assessments.view`
- `PUT /:id/scores` — kriter skoru upsert (create→201, update→200) — `assessments.edit`
- `DELETE /:id/scores/:criterionId` — skor sil — `assessments.edit`

## 4. İzin Kararları

`permissions.js`'e iki yeni okuma izni eklendi ve üç role dağıtıldı:

| Rol | visits.view | visits.manage | assessments.view | assessments.edit | assessments.validate |
|-----|:-:|:-:|:-:|:-:|:-:|
| admin | ✅ | ✅ | ✅ | ✅ | ✅ |
| field_expert | ✅ | ✅ | ✅ | ✅ | ✅ |
| viewer | ✅ | — | ✅ | — | — |

- `*.view` ile `*.manage`/`*.edit` ayrımı companies deseniyle tutarlıdır (okuma ≠ yazma).
- `visits.manage`/`assessments.edit` sabitleri WEB-01'den beri vardı; view izinleri
  bu aşamada eklendi. Mevcut `auth.service.test.js` testleri `.includes()` kullandığından
  yeni izinler eski testleri kırmadı.
- Onaylama (`approved`) ayrı `assessments.validate` iznine bağlandı.

## 5. Önemli İş Kuralları (Servis Katmanı)

- **FK hataları anlamlı mesaja çevrildi:** `err.constraint` ile firma/kullanıcı/şablon/
  ziyaret/kriter ayrımı yapılıp 400 döndürülür (ham 500 yerine).
- **Durum geçiş tutarlılığı (assessments):** migration'daki
  `chk_assessments_completed_consistency` CHECK'i ile uyumlu — servis, `in_progress`'e
  ilk geçişte `started_at`'i doldurur; `completed/approved/archived`'a geçişte
  `completed_at`'i doldurur; `draft/in_progress`'e dönüşte `completed_at`'i **temizler**
  (aksi halde CHECK ihlali olurdu).
- **Skor tip/aralık doğrulaması (WEB-08A'dan devredilen):** upsert sırasında kriter
  (`assessment_criteria`) join'lenip `score_type`'a uygun alan zorunlu kılınır,
  `numeric/scale` için `min_score..max_score` aralığı kontrol edilir; kriterin
  değerlendirmenin şablonuna ait ve `is_active` olduğu doğrulanır.
- **Skor upsert tekilliği:** `ON CONFLICT (assessment_id, criterion_id)` ile aynı
  kritere tek satır; `xmax = 0` ile create/update ayrımı yapılıp doğru audit action
  (`SCORE_CREATED`/`SCORE_UPDATED`) ve HTTP kodu (201/200) döner.
- **Arşivli değerlendirmeye skor girilemez** (409).
- **Soft arşiv:** `archived_at` kolonu (companies `is_archived` deseniyle aynı mantık);
  arşivli kayıtlar yalnız `*.manage`/`*.edit` yetkisi olan kullanıcıya görünür.
- **Tarih (DATE) TZ düzeltmesi:** pg `DATE`'i yerel gece yarısı `Date` döndürdüğünden
  `toISOString()` UTC+3'te bir gün geri kayıyordu; `visit_date` yerel bileşenlerden
  `YYYY-MM-DD` olarak formatlanıyor.

## 6. Denetim (Audit) Kayıtları

Her mutasyon `audit_logs`'a yazılır (`audit_logs` üzerinde action/entity_type CHECK yok):
`VISIT_CREATED/UPDATED/ARCHIVED/RESTORED`, `ASSESSMENT_CREATED/UPDATED/ARCHIVED/RESTORED`,
`SCORE_CREATED/UPDATED/DELETED`. Tüm yazma işlemleri BEGIN/COMMIT içinde; hata halinde
ROLLBACK.

## 7. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:visit-service` | **23/23** ✅ |
| `npm run test:assessment-service` | **26/26** ✅ |
| `npm run test:visits-api` | **11/11** ✅ |
| `npm run test:assessments-api` | **10/10** ✅ |
| `npm test` (tümü) | **826/826** ✅ (eski 756 + yeni 70) |

Test dağılımı yeni 70: doğrulama birim (visits 12, assessments 7), servis (visits 11,
assessments 19), API/HTTP + güvenlik (visits 11, assessments 10). Tümü izole
`test_vs_*/test_as_*/test_vap_*/test_aap_*` şemalarında çalışır ve sonunda DROP edilir.

## 8. Public Veritabanı Durumu

Doğrulandı: `public` şemasındaki 7 tablonun tamamı **0 kayıt** içeriyor ve tam test
koşusu sonrası **artık hiçbir `test_*` şeması kalmıyor**. Public şema test verisiyle
kirlenmedi.

## 9. Bilinen Sınırlar / Kapsam Dışı

- **Şablon/boyut/kriter yönetim CRUD'u yok** → WEB-08C (seed + admin API). Skor
  testleri şablon iskeletini test içinde doğrudan INSERT ederek kurar.
- **Skor hesaplama / olgunluk motoru yok** → yalnız `assessment_scores` girişi;
  `assessment_summary` üretimi sonraki aşama.
- Ziyaret ile değerlendirmenin **aynı firmaya** ait olduğu çapraz kontrolü DB FK
  düzeyinde zorlanmaz (visit_id opsiyonel SET NULL); gerekirse WEB-08C'de iş kuralı.
- Frontend/UI yok (WEB-08 UI aşaması).

## 10. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Visits service + validation + routes | ✅ |
| Assessments oturum service + validation + routes | ✅ |
| Kriter skoru upsert/list/delete (tip+aralık doğrulaması) | ✅ |
| Audit entegrasyonu (tüm mutasyonlar) | ✅ |
| Rol/izin kontrolü (view/manage/edit/validate) | ✅ |
| Router'lar app.js + server.js'e bağlandı | ✅ |
| Yeni testler geçiyor (70) | ✅ |
| Eski 756 test korundu (826/826) | ✅ |
| Public şema kirlenmedi | ✅ |
| WEB_08B_RESULT.md + status/plan güncellendi | ✅ |

## 11. Sonraki Görev

**WEB-08C:** Varsayılan KPY şablonu seed script'i (masaüstü `dimensions.js` +
`questions.js` → 8 boyut × 5 kriter) ve gerekirse şablon/boyut/kriter yönetim API'si;
ardından skor hesaplama/olgunluk motoru. Bu aşamada üretilen servis ve şema doğrudan
kullanılacak.
