# WEB-08A — Visits ve Değerlendirme Modülü PostgreSQL Şema Tasarımı (Sonuç Raporu)

Tarih: 2026-07-08
Aşama: WEB-08A — Ziyaret ve değerlendirme modülü için PostgreSQL şema tasarımı
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Ziyaret (visits) ve değerlendirme (assessment) modülü için 7 tablodan oluşan
normalize edilmiş bir PostgreSQL şeması tasarlandı ve `006_visits_assessments.sql`
migration'ı ile uygulandı. Şema; şablon/boyut/kriter hiyerarşisini, ziyaret ve
değerlendirme oturumlarını, kriter bazlı skorları ve özet skor saklama zeminini
kapsar. Bu aşamada **yalnız şema, migration, sabit dosyaları ve testler** üretildi;
API/servis, UI ve skor hesaplama motoru kapsam dışı bırakıldı.

- Yeni migration: `006_visits_assessments.sql` (schema_version 5 → **6**)
- Yeni tablo: **7** (visits, assessment_templates, assessment_dimensions,
  assessment_criteria, assessments, assessment_scores, assessment_summary)
- Yeni sabit dosyası: **2** (`visit.constants.js`, `assessment.constants.js`)
- Yeni test: **84** (hedef ≥55 fazlasıyla karşılandı)
- Toplam: **756/756** test geçiyor (eski 672 korundu)
- Seed/iş verisi: **eklenmedi** (bilinçli karar — aşağıda §8)

## 2. Masaüstü Proje Analizi

Masaüstü `KPY-Field-System` bir tek-kullanıcılı demo analiz aracıdır ve sabit
(hardcoded) veri kullanır. İncelenen dosyalar:

- `src/renderer/assets/data/dimensions.js` — **8 boyut** (A–H), her biri `weight`
  (0.125), `name`, `description`, `color`, `icon`.
- `src/renderer/assets/data/questions.js` — **40 soru/kriter** (boyut başına 5:
  A1–A5, B1–B5 …), her biri `dimId`, `text`, `subTopic`, `scoreRubric` (1–5 Likert
  açıklamaları), pozitif/negatif anahtar kelimeler, `relatedQ`.
- `src/renderer/assets/data/assessments.js` — firma × soru bazlı cevaplar:
  `{ s: öz-skor 1–5, v: doğrulanmış skor 1–5, e: kanıt seviyesi 0–4, open: açık
  uçlu metin, note: görüşmeci notu }`.
- `src/renderer/assets/js/core/constants.js` — `MATURITY_LEVELS` (4 seviye:
  başlangıç/gelişen/olgun/lider, 0–39/40–59/60–79/80–100), `EVIDENCE_LEVELS` (0–4).
- `src/renderer/assets/js/engines/scoring.js` — `likertTo100 = (likert-1)*25`,
  boyut ağırlıklı ortalama, olgunluk eşleme.

**Kritik bulgu:** Masaüstünde **"visit / ziyaret" kavramı yoktur** (yalnız
`state.lastVisited` UI navigasyon izidir). Visits web tarafı için yeni bir
kavramdır. Değerlendirme yapısı ise doğrudan normalize edilerek taşındı:
dimensions → `assessment_dimensions`, questions → `assessment_criteria`,
assessments (s/v/e/open/note) → `assessment_scores`, maturity → `assessment_summary`.

## 3. Şema Tasarım Kararları

- **UUID PK'ler** uygulama katmanında üretilir (`crypto.randomUUID`); mevcut
  proje standardıyla (users/companies) tutarlı.
- **Enum benzeri alanlar** ayrı ENUM tipi yerine **CHECK constraint** ile
  sınırlandırıldı (proje standardı; migration çakışması/tip yönetimi riski yok).
- **Tarih/zaman:** `visit_date` iş günü olduğu için **DATE**; diğer tüm
  zaman damgaları **TIMESTAMPTZ**.
- **updated_at:** proje genelinde trigger kullanılmadığından burada da trigger
  eklenmedi; `DEFAULT CURRENT_TIMESTAMP` + güncelleme servis katmanında (companies/
  users ile aynı yaklaşım).
- **Soft archive:** `visits` ve `assessments` kritik tablolarında hard delete
  yerine `archived_at` kolonu; ayrıca `assessment_status='archived'` durumu.
- **Olgunluk ölçeği:** masaüstünün 4 Türkçe seviyesi yerine, spesifikasyonun
  istediği 5 seviyeli İngilizce ölçek (initial/developing/managed/optimized/leading)
  benimsendi. Sabit dosyasında bu tercih notlandı.
- **assessment_summary → ayrı tablo** (view/materialized view yerine): en basit ve
  güvenli yaklaşım; hesaplanan `maturity_level`, `calculated_by/at` gibi denetim
  alanlarının kalıcı saklanması. Hesaplama motoru bu aşamada yazılmadı.

## 4. Oluşturulan Tablolar

| Tablo | Amaç | Masaüstü Karşılığı |
|-------|------|--------------------|
| `visits` | Firma ziyaretleri | — (yeni kavram) |
| `assessment_templates` | Versiyonlanabilir değerlendirme şablonu | — (yapısal) |
| `assessment_dimensions` | Ana boyutlar | `dimensions.js` |
| `assessment_criteria` | Kriter/soru bazlı alanlar | `questions.js` |
| `assessments` | Firma/ziyaret değerlendirme oturumu | — (oturum kavramı yeni) |
| `assessment_scores` | Kriter bazlı cevap/skor | `assessments.js` (s/v/e/open/note) |
| `assessment_summary` | Genel + boyut özet skor saklama zemini | `scoring.js` çıktısı |

## 5. İlişkiler ve Foreign Key Kararları

| FK | Hedef | ON DELETE | Gerekçe |
|----|-------|-----------|---------|
| visits.company_id | companies | **RESTRICT** | Ziyareti olan firma yanlışlıkla silinemesin (firma zaten soft-archive) |
| visits.lead_user_id / created_by / updated_by | users | SET NULL | Kullanıcı silinse ziyaret korunur |
| assessment_dimensions.template_id | assessment_templates | **CASCADE** | Boyut şablona ait alt kayıt |
| assessment_criteria.dimension_id | assessment_dimensions | **CASCADE** | Kriter boyuta ait alt kayıt |
| assessments.company_id | companies | **RESTRICT** | Kritik referans korunur |
| assessments.template_id | assessment_templates | **RESTRICT** | Değerlendirmeli şablon silinemez |
| assessments.visit_id | visits | SET NULL | Ziyaret silinse değerlendirme korunur, bağ kopar |
| assessments.assessed_by / created_by / updated_by | users | SET NULL | Kullanıcı silinse kayıt korunur |
| assessment_scores.assessment_id | assessments | **CASCADE** | Skor değerlendirmenin çocuğu |
| assessment_scores.criterion_id | assessment_criteria | **RESTRICT** | Kriter silinmez, inactive edilir → skor korunur |
| assessment_scores.scored_by | users | SET NULL | Kullanıcı silinse skor korunur |
| assessment_summary.assessment_id | assessments | **CASCADE** | Özet değerlendirmenin çocuğu |
| assessment_summary.dimension_id | assessment_dimensions | **CASCADE** | Boyut silinse ilgili özet gider |
| assessment_summary.calculated_by | users | SET NULL | Kullanıcı silinse özet korunur |

**Ana ilke:** İş verisi (visit/assessment/score) kullanıcı silinmesinden etkilenmez
(SET NULL); firma/şablon gibi kritik kayıtlar iş verisi varken silinemez (RESTRICT);
gerçek alt kayıtlar (dimension/criteria/score/summary) sahibiyle birlikte gider (CASCADE).

## 6. Check Constraint Kararları

- `visits.visit_type` ∈ {onsite, remote, hybrid, follow_up}
- `visits.visit_status` ∈ {planned, in_progress, completed, cancelled}
- `assessment_templates.template_code` regex `^[A-Z0-9_-]{2,40}$` + trim
- `assessment_templates.version >= 1`
- `assessment_dimensions.weight >= 0`, `display_order >= 0`
- `assessment_criteria.score_type` ∈ {numeric, boolean, scale, text}
- `assessment_criteria` `min_score <= max_score`, `weight >= 0`, `display_order >= 0`
- `assessments.assessment_status` ∈ {draft, in_progress, completed, approved, archived}
- `assessments` **completed_at tutarlılığı:** `completed_at IS NULL OR status ∈
  {completed, approved, archived}` — DB seviyesinde tutuldu (basit ve güvenli).
  Daha karmaşık geçiş kuralları (started_at zorunluluğu, durum makinesi) servis
  katmanına bırakıldı.
- `assessment_scores` **en az bir cevap:** `numeric_score / text_value /
  boolean_value` alanlarından en az biri dolu olmalı (boş satır engellenir).
  "Hangi tip hangi alanı doldurur / min-max aralık" doğrulaması bilinçli olarak
  **servis katmanına** bırakıldı (spesifikasyon uyarınca aşırı karmaşık DB check'ten
  kaçınıldı).
- `assessment_summary.maturity_level` ∈ {initial, developing, managed, optimized, leading} (veya NULL)
- Metin uzunluk sınırları (notes ≤ 4000, description ≤ 2000 vb.) tüm serbest metin alanlarında.

## 7. Index Kararları

Oluşturulan index'ler (spesifikasyondaki tüm öneriler + ek partial index'ler):

`idx_visits_company`, `idx_visits_date`, `idx_visits_status`, `idx_visits_lead_user`,
`idx_visits_active_date` (partial, archived_at IS NULL),
`idx_templates_active`,
`idx_dimensions_template`, `idx_dimensions_active`,
`idx_criteria_dimension`, `idx_criteria_active`,
`idx_assessments_company`, `idx_assessments_visit`, `idx_assessments_template`,
`idx_assessments_status`, `idx_assessments_active` (partial, archived_at IS NULL),
`idx_scores_assessment`, `idx_scores_criterion`,
`idx_summary_assessment`,
`uq_summary_assessment_dimension` (partial unique, dimension_id NOT NULL),
`uq_summary_assessment_overall` (partial unique, dimension_id NULL).

**Özet tekilliği:** `assessment_summary`'de overall satırı `dimension_id = NULL`
ile temsil edildiğinden, tek UNIQUE constraint NULL'ları farklı sayardı. Bu nedenle
iki **partial unique index** kuruldu: biri boyut bazlı (dimension_id NOT NULL), biri
genel özet (dimension_id NULL) için — her assessment'ta tek overall garanti edilir.

## 8. Seed / Template Kararı

**Seed EKLENMEDİ.** Gerekçe: Masaüstünde net bir kriter seti (8 boyut × 5 soru =
40 kriter, 1–5 Likert rubrikleriyle) mevcut olmasına rağmen, bu iş verisinin
migration'a gömülmesi hem migration standardına (schema-only) aykırıdır hem de
"uydurma kriter" riskini taşır. Spesifikasyonun açık uyarısı gereği varsayılan
şablon/kriter tohumlaması ayrı bir aşamaya bırakıldı:

> **Öneri — WEB-08C (veya WEB-08B içinde ayrı seed script):** masaüstü
> `dimensions.js` + `questions.js`'ten türetilecek "KPY v1" şablonu (8 boyut, 40
> kriter, scale 1–5) ayrı bir `seed` script'i ile taşınmalı; migration'a
> gömülmemeli. Likert→100 dönüşümü ve olgunluk eşiği hesaplama motoru
> (WEB-08B/skor motoru) tarafından üretilecek.

## 9. Model / Constant Dosyaları

- `apps/api/src/models/visit.constants.js` — `VISIT_TYPES`, `VISIT_STATUSES`,
  varsayılanlar.
- `apps/api/src/models/assessment.constants.js` — `ASSESSMENT_STATUSES`,
  `SCORE_TYPES`, `MATURITY_LEVELS`, varsayılanlar.

Her iki dosya salt sabit içerir (servis/API mantığı yok), `Object.freeze` ile
dondurulmuş ve migration CHECK constraint'leriyle **birebir senkron** tutulmuştur.
Test 82–83 bu senkronizasyonu DB'ye karşı doğrular.

## 10. Migration Sonucu

```
[migrate] Skipped: 001..005 (already applied)
[migrate] Applied: 006_visits_assessments.sql (v6)
[migrate] Complete. Applied: 1, Skipped: 5
```

`npm run migrate:status` → 001–006 hepsi `applied`. `schema_version = 6`.
Migration transaction-safe (runner BEGIN/COMMIT sarar); hatalı durumda rollback
olur ve kayıt bırakmaz (test 8). Eski migration dosyaları ve checksum'ları
değiştirilmedi.

## 11. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:visits-schema` | **84/84** ✅ |
| `npm test` (tümü) | **756/756** ✅ |

Test dağılımı (84): migration (8), visits (16), templates (6), dimensions (7),
criteria (9), assessments (9), scores (11), summary (9), index/tip (2), güvenlik/
bütünlük (7). Tümü izole `test_va_*` şemasında çalışır; public şemaya yazmaz.

**Eski test uyarlaması (zorunlu):** `companies-migration.test.js` test 7,
"tüm migration'lar sonrası schema_version = 4" varsayıyordu. 005 schema_version'a
dokunmadığı için bugüne dek geçiyordu; 006 onu 6'ya çıkardığından bu kırılgan
mutlak assertion `>= 4` olacak şekilde güncellendi (testin amacı — 004'ün
uygulanması — korunur, gelecekteki migration'larda kırılmaz). Bu, eski testin
_davranışını_ değil kırılgan varsayımını düzeltir; 672 testin tamamı geçmeye devam
eder.

## 12. Public Veritabanı Durumu

Migration dev DB'de (`kpy_web`) uygulandı: 7 yeni tablo `public` şemasında
oluşturuldu ve **hepsi 0 kayıt** içeriyor (seed yok). Otomatik testler yalnız
izole `test_va_*` şemalarında çalışıp temizlendiğinden public şema test verisiyle
kirlenmedi (test 78, 84 doğrular).

## 13. Bilinen Sınırlar

- Skor hesaplama / olgunluk eşleme motoru **yazılmadı** (yalnız saklama zemini).
- Varsayılan KPY şablonu/kriter seti **tohumlanmadı** (§8 — ayrı aşamaya bırakıldı).
- `assessment_scores`'ta "score_type'a uygun alan doldurulması" ve numeric min/max
  aralık doğrulaması DB'de değil **servis katmanında** yapılacak (bilinçli).
- `assessments` durum geçiş makinesi (draft→in_progress→completed→approved) yalnız
  completed_at tutarlılığı düzeyinde DB'de; tam iş kuralı servis katmanında olacak.
- Boyut ağırlıkları toplamının 1.0 olması DB'de zorlanmaz (servis doğrulaması).

## 14. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| `006_visits_assessments.sql` oluşturuldu | ✅ |
| Migration başarıyla uygulanıyor | ✅ |
| Schema version 6 oluyor | ✅ |
| visits / templates / dimensions / criteria / assessments / scores / summary hazır | ✅ |
| CHECK constraint'ler çalışıyor | ✅ |
| FK ilişkileri çalışıyor | ✅ |
| Unique constraint'ler çalışıyor | ✅ |
| Gerekli index'ler var | ✅ |
| Public schema test verisiyle kirlenmiyor | ✅ |
| En az 55 yeni schema testi geçiyor | ✅ (84) |
| Eski 672 test geçiyor | ✅ (756/756) |
| WEB_08A_RESULT.md oluşturuldu | ✅ |
| WEB_STATUS.md ve WEB_PLAN.md güncellendi | ✅ |
| Yanlışlıkla iş verisi seed edilmedi | ✅ |

## 15. Sonraki Görev

**WEB-08B:** Visits ve assessment API service/repository katmanı (validasyon,
CRUD servisleri, audit entegrasyonu). Bu aşamada tasarlanan sabit dosyaları
(`visit.constants.js`, `assessment.constants.js`) ve şema doğrudan kullanılacak.
Varsayılan KPY şablonu tohumlaması için ayrı seed script'i (öneri: WEB-08C)
değerlendirilecek.
