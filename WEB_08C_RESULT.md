# WEB-08C — Varsayılan KPY Şablonu Seed + Template/Dimension/Criteria API (Sonuç Raporu)

Tarih: 2026-07-09
Aşama: WEB-08C — Varsayılan KPY değerlendirme şablonu seed script'i + şablon/boyut/
kriter okuma ve aktif-pasif yönetim API'si
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Masaüstü KPY-Field-System referans modelinden birebir türetilen 8 boyutlu, 40 kriterli
**"KPY Varsayılan Değerlendirme Şablonu" (KPY_DEFAULT v1)** için idempotent bir seed
script'i ve bu yapıyı okuyup aktif/pasif eden bir API katmanı eklendi. Skor hesaplama
ve olgunluk motoru bilinçli olarak **WEB-08D'ye** bırakıldı.

- Seed: `database/seeds/seed_kpy_default_template.js` (+ veri: `kpy-default-template.data.js`)
- Yeni npm script: `seed:kpy-template`
- Yeni kaynak dosyası: **3** (service, validation, routes) + **2** seed dosyası
- Değişen dosya: **4** (`permissions.js`, `app.js`, `server.js`, `package.json`)
- Yeni izin: `assessments.manage` (yalnız **admin**)
- Yeni test: **64** (seed 16, service 31, api 17) — hepsi izole `test_*` şemasında
- Toplam: **890/890** test geçiyor (eski 826 korundu)
- Public şema: **kirlenmedi** (tüm assessment_* tabloları 0 kayıt; artık test şeması yok)

## 2. Masaüstü dimensions/questions Analizi

| Soru | Yanıt |
|------|-------|
| Nasıl tutuluyor? | `window.KPYApp.data.dimensions` (dimensions.js) ve `.questions` (questions.js) — düz, hardcoded JS dizileri. |
| Kaç boyut / kriter? | **8 boyut (A–H)**, **40 kriter** (boyut başına tam 5). Doğrulandı: orphan yok. |
| Ölçek? | Tüm sorular **1–5 Likert** (`scoreRubric` 1..5). |
| Ağırlık? | Boyut ağırlığı **0.125** (8 × 0.125 = 1.0). Soru bazlı ağırlık **YOK** (eşit ortalama). |

Kaynak dosyalar (masaüstü, yalnız okundu — değiştirilmedi):
`src/renderer/assets/data/dimensions.js`, `src/renderer/assets/data/questions.js`.

## 3. Seed Tasarımı

- **Migration değil, ayrı script** (`database/seeds/`). Gerekçe: şema (006) zaten mevcut;
  bu **iş verisi** tohumlamasıdır, yapısal değişiklik değildir; migration standardı
  (schema-only) korunur. Manuel çalıştırılır: `npm run seed:kpy-template`.
- **Veri ayrımı:** `kpy-default-template.data.js` salt veri (masaüstünden PROGRAMLI
  olarak türetildi — elle transkripsiyon hatası riski yok); `seed_kpy_default_template.js`
  yalnız yazma mantığı (`seedKpyDefaultTemplate(pool)`).
- **Transaction:** BEGIN/COMMIT; hata → ROLLBACK (test 7 enjekte hata ile doğruladı).
- **Idempotent:** üç unique constraint üzerinde `ON CONFLICT DO NOTHING`
  (`uq_templates_code_version`, `uq_dimensions_template_code`, `uq_criteria_dimension_code`).
  İkinci koşu 0 satır ekler; eksik boyut/kriter varsa tamamlar (test 6); mevcut
  kayıtları — ör. admin'in is_active toggle'larını — **EZMEZ**.
- **Güvenlik:** console'a asla secret / DATABASE_URL yazmaz; yalnız özet sayı basar.
- **Test edilebilir:** ana mantık pool parametresi aldığından izole `test_seed_*`
  şemasıyla test edilir.

## 4. Oluşturulan Varsayılan KPY Template

```text
template_code : KPY_DEFAULT
template_name : KPY Varsayılan Değerlendirme Şablonu
version       : 1
is_active     : true
boyut sayısı  : 8   (A–H, weight 0.125, display_order 0–7)
kriter sayısı : 40  (boyut başına 5, scale 1–5)
```

## 5. Dimension ve Criteria Eşleştirmesi

| Masaüstü alanı | Web tablosu / kolonu | Not |
|----------------|----------------------|-----|
| dimension.id (A–H) | `assessment_dimensions.dimension_code` | — |
| dimension.name | `dimension_name` | — |
| dimension.description | `description` | — |
| dimension.weight (0.125) | `weight` | Masaüstünden **birebir** |
| (dizideki sıra) | `display_order` (0–7) | — |
| question.id (A1–H5) | `assessment_criteria.criterion_code` | — |
| question.subTopic | `criterion_name` | Kısa alt başlık |
| question.text | `question_text` | Tam soru metni |
| question.scoreRubric (1–5) | `description` | "1) … 2) …" biçiminde derlendi |
| — | `score_type` = `scale`, `min_score`=1, `max_score`=5 | Likert ölçeği |
| (masaüstünde yok) | `weight` = **1.0** | Soru ağırlığı yok → **eşit ağırlık** (uydurma değil; masaüstünün eşit-ortalama davranışının karşılığı; §13'te not) |
| (varsayılan) | `is_required`=true, `is_active`=true | — |

**Uydurma yapılmadı:** 8 boyut ve 40 kriter masaüstünde nettir ve aynen taşındı.
Yalnız _net olmayan tek alan_ soru bazlı ağırlıktır; bu bilinçli olarak eşit (1.0)
atandı ve burada açıkça belirtildi.

## 6. Template API

| Endpoint | İzin | Açıklama |
|----------|------|----------|
| `GET /api/v1/assessment-templates` | `assessments.view` | Liste; `dimensionCount`+`criteriaCount`; varsayılan yalnız aktif; `includeInactive=true` yalnız admin |
| `GET /api/v1/assessment-templates/:id` | `assessments.view` | Detay + ilişkili `dimensions[]` (pasifler yalnız admin'e) |
| `PATCH /api/v1/assessment-templates/:id/active` | `assessments.manage` | `{ isActive: boolean }`; audit yazar |

## 7. Dimension API

| Endpoint | İzin | Açıklama |
|----------|------|----------|
| `GET /api/v1/assessment-templates/:templateId/dimensions` | `assessments.view` | `display_order` sırasıyla; `criteriaCount`; pasifler gizli (admin `includeInactive`) |
| `GET /api/v1/assessment-dimensions/:id` | `assessments.view` | Detay + `criteriaCount` |
| `PATCH /api/v1/assessment-dimensions/:id/active` | `assessments.manage` | audit yazar |

## 8. Criteria API

| Endpoint | İzin | Açıklama |
|----------|------|----------|
| `GET /api/v1/assessment-dimensions/:dimensionId/criteria` | `assessments.view` | `display_order` sırasıyla; `score_type/min/max/weight/is_required` döner; pasifler gizli |
| `GET /api/v1/assessment-criteria/:id` | `assessments.view` | Detay (rubrik `description` dahil) |
| `PATCH /api/v1/assessment-criteria/:id/active` | `assessments.manage` | audit yazar |

## 9. Permission Kararları

Yeni izin: **`assessments.manage`** → yalnız **admin** rolüne eklendi.

**Gerekçe:** Şablon/boyut/kriter, tüm firmaların değerlendirmelerini etkileyen
**paylaşımlı ana yapıdır**. WEB-08B'deki `assessments.edit` (field_expert'te de var)
tek bir oturumu/skoru düzenlemek içindir; ana yapıyı aktif/pasif etmek daha güçlü,
yalnız-admin bir yetki olmalıdır. Böylece field_expert şablonu **okuyabilir** ama
**değiştiremez**.

| Rol | assessments.view | assessments.edit | assessments.validate | assessments.manage |
|-----|:-:|:-:|:-:|:-:|
| admin | ✅ | ✅ | ✅ | ✅ |
| field_expert | ✅ | ✅ | ✅ | — |
| viewer | ✅ | — | — | — |

`auth.service.test.js` izin testleri `.includes()` kullandığından yeni izin eski
testleri kırmadı (890/890).

## 10. Audit Entegrasyonu

| Action | Ne zaman |
|--------|----------|
| `KPY_TEMPLATE_SEEDED` | Seed gerçekten satır eklediğinde (idempotent re-run yazmaz); `actor_user_id = NULL` (sistem) |
| `TEMPLATE_ACTIVATED` / `TEMPLATE_DEACTIVATED` | Şablon aktif/pasif toggle |
| `DIMENSION_ACTIVATED` / `DIMENSION_DEACTIVATED` | Boyut toggle |
| `CRITERION_ACTIVATED` / `CRITERION_DEACTIVATED` | Kriter toggle |

Toggle zaten mevcut durumdaysa (no-op) audit yazılmaz. Tüm yazma işlemleri
transaction içinde.

## 11. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:kpy-template-seed` | **16/16** ✅ |
| `npm run test:assessment-template-service` | **31/31** ✅ |
| `npm run test:assessment-templates-api` | **17/17** ✅ |
| `npm test` (tümü) | **890/890** ✅ (eski 826 + yeni 64) |

Kapsam: seed (oluşturma, idempotent, rollback, izolasyon, unique, display_order,
score_type/min/max, ağırlık, audit, WEB-08B entegrasyonu); service (template/dimension/
criteria liste/detay/aktif-pasif, includeInactive yetki, pasif gizleme, 404, audit,
viewer/field_expert 403); api (401/403/200, PATCH yetki, geçersiz gövde/UUID, 404,
stack-trace/secret sızıntısı yok, regresyon: pasif kritere skor reddi). Tümü izole
`test_seed_*/test_ats_*/test_atap_*` şemalarında; sonunda DROP edilir.

## 12. Public Veritabanı Durumu

Doğrulandı: `public` şemasındaki tüm `assessment_*` (ve visits) tabloları **0 kayıt**;
tam test koşusu sonrası **hiç `test_*` şeması kalmıyor**.

**Önemli — public seed edilmedi (bilinçli):** Seed, izole test şemalarında doğrulandı
ancak dev/prod `public` veritabanına **otomatik uygulanmadı**. Tohumlama, migration
gibi **açık bir operasyon adımıdır**; production'da veya dev'de çalıştırmak için:

```bash
npm run seed:kpy-template
```

Script idempotenttir; birden çok kez güvenle çalıştırılabilir.

## 13. Bilinen Sınırlar

- **Skor hesaplama / olgunluk motoru yazılmadı** → WEB-08D (`assessment_summary` üretimi).
- **Kriter ağırlığı eşit (1.0) atandı** — masaüstünde soru bazlı ağırlık yok; WEB-08D
  skor motoru bu eşit ağırlığı ("boyut içi basit ortalama") kullanacak. Farklı ağırlık
  isteniyorsa ayrı bir düzenleme gerekir.
- **Template/dimension/criteria için CREATE/DELETE API'si yok** (yalnız seed + aktif/pasif).
  Paylaşımlı ana yapının serbest CRUD'u bilinçli olarak kapsam dışı bırakıldı; ihtiyaç
  olursa ayrı bir aşamada değerlendirilir.
- **Yeni template versiyonu** (KPY_DEFAULT v2 vb.) tohumlama akışı yok; şu an yalnız v1.
- UI yok (WEB-08 UI aşaması).

## 14. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Varsayılan KPY template seed script'i oluşturuldu | ✅ |
| Seed idempotent çalışıyor | ✅ (test 4, 8, 12) |
| Template/dimension/criteria kayıtları doğru oluşuyor | ✅ (1 + 8 + 40) |
| Template liste/detay API çalışıyor | ✅ |
| Dimension liste/detay API çalışıyor | ✅ |
| Criteria liste/detay API çalışıyor | ✅ |
| Aktif/pasif yönetimi yetkiyle çalışıyor | ✅ (`assessments.manage`) |
| Viewer yalnız okuyor | ✅ |
| Admin yönetebiliyor | ✅ |
| Audit kayıtları yazılıyor | ✅ |
| Yeni testler geçiyor (64 ≥ 60) | ✅ |
| Eski 826 test geçiyor | ✅ (890/890) |
| Public schema test verisiyle kirlenmiyor | ✅ |
| WEB_08C_RESULT.md oluşturuldu | ✅ |
| WEB_STATUS.md ve WEB_PLAN.md güncellendi | ✅ |
| Skor hesaplama WEB-08D'ye bırakıldı | ✅ |

## 15. Sonraki Görev

**WEB-08D:** Skor hesaplama, `assessment_summary` üretimi ve olgunluk seviyesi motoru.
Likert (1–5) → 100 dönüşümü, boyut ağırlıklı ortalama (dimension weight 0.125), genel
skor ve `maturity_level` (initial/developing/managed/optimized/leading) eşleme. Bu
aşamada tohumlanan KPY_DEFAULT şablonu ve kriter ağırlıkları doğrudan kullanılacak.
