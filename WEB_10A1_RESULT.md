# WEB-10A1 — AI Rapor Veritabanı Şeması ve Temel Sabitler (Sonuç Raporu)

Tarih: 2026-07-11
Aşama: WEB-10A1 — AI destekli kurumsal performans raporları için güvenli DB altyapısı
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Yapay zekâ destekli değerlendirme raporlarının **versiyonlanması, saklanması, düzenlenmesi,
onaylanması ve hata durumlarının kayıt altına alınması** için `ai_assessment_reports` tablosu
(migration 007), `ai-report.constants.js` sabitleri ve 52 yeni izole şema testi eklendi.

**Bu aşamada AI servisi, dış model bağlantısı, endpoint, route, frontend, PDF veya seed YOK.**
Yalnızca güvenli saklama zemini kuruldu.

- Yeni migration: `database/migrations/007_ai_assessment_reports.sql` (schema_version 6 → 7)
- Yeni sabitler: `apps/api/src/models/ai-report.constants.js`
- Yeni test: `apps/api/tests/ai-report-schema.test.js` (**52** test ≥ 35 hedefi)
- `package.json`: `test:ai-report-schema` scripti
- Toplam test: **1316/1316** (eski 1264 korundu + 52 yeni)
- Public şema: kirlenmedi (yalnız `npm run migrate` ile tablo şeması uygulandı, iş verisi yok)

## 2. Ön Analiz

| # | Soru | Cevap |
|---|------|-------|
| 1 | Mevcut son migration | `006_visits_assessments.sql` (schema_version=6) |
| 2 | Yeni migration numarası | **007** → schema_version=7 |
| 3 | assessments/users bağlantısı | `assessment_id → assessments.id` **CASCADE** (rapor, assessment'ın çocuğu — `assessment_scores`/`assessment_summary` ile aynı desen); `generated_by → users.id` **SET NULL**; `approved_by → users.id` **RESTRICT** (onay = kritik denetim çıpası) |
| 4 | Versiyonlama koruması | `(assessment_id, version)` UNIQUE + `version >= 1`; en son = `ORDER BY version DESC`; eski = `superseded` (servis) |
| 5 | Approved değişmezliği | **Servis katmanında** (görev talebi). DB yalnız bütünlük CHECK'i taşır; trigger yok |
| 6 | Constraint/Index | Aşağıda §7–§8 |
| 7 | Kaç test | **52** (35 hedefinin üzerinde) |

**Konum sapması (bilinçli karar):** Görevde `apps/api/src/constants/ai-report.constants.js`
yolu önerildi; ancak projede sabitler `apps/api/src/models/*.constants.js` altında
(`visit.constants.js`, `assessment.constants.js`). "Projedeki mevcut constant desenine uyulacak
/ farklı standart oluşturulmayacak" ilkesi gereği dosya **`apps/api/src/models/ai-report.constants.js`**
olarak kardeş dosyalarla aynı desende oluşturuldu. Yeni bir `constants/` dizini açmak mevcut
konvansiyondan sapma olurdu.

## 3. Migration Numarası

`006` sonrası doğru sıradaki numara **007** kullanıldı. Runner `NNN_name.sql` desenini,
SHA-256 checksum'ı, advisory lock'u ve tek-transaction/rollback'i uyguluyor; 007 bu yapıya
sorunsuz katıldı. `schema_version` app_meta'da 7'ye yükseltildi.

## 4. ai_assessment_reports Tablosu

Değerlendirme başına versiyonlanan AI rapor kayıtlarını tutar. Rapor bir `assessments`
satırına aittir; her assessment için çok sayıda versiyon (v1, v2, …) saklanır.

## 5. Alanlar ve Veri Tipleri

| Kolon | Tip | Null | Not |
|-------|-----|------|-----|
| id | UUID | NO | PK (uygulama üretir) |
| assessment_id | UUID | NO | FK → assessments |
| version | INTEGER | NO | `>= 1` |
| status | VARCHAR(30) | NO | DEFAULT 'draft', CHECK |
| provider | VARCHAR(50) | YES | ör. 'mock' |
| model_name | VARCHAR(150) | YES | — |
| prompt_version | VARCHAR(100) | NO | izlenebilirlik |
| input_snapshot | JSONB | NO | object (CHECK) |
| comparison_snapshot | JSONB | YES | null veya object |
| output_json | JSONB | YES | null veya object |
| edited_output_json | JSONB | YES | null veya object |
| confidence_level | VARCHAR(20) | YES | null veya low/medium/high |
| generated_by | UUID | YES | FK → users (SET NULL) |
| approved_by | UUID | YES | FK → users (RESTRICT) |
| generated_at | TIMESTAMPTZ | YES | — |
| approved_at | TIMESTAMPTZ | YES | — |
| error_message | TEXT | YES | ≤ 8000; failed'da zorunlu |
| created_at | TIMESTAMPTZ | NO | DEFAULT CURRENT_TIMESTAMP |
| updated_at | TIMESTAMPTZ | NO | DEFAULT CURRENT_TIMESTAMP |

## 6. Foreign Key Kararları

- `assessment_id → assessments.id` **ON DELETE CASCADE** — Rapor, değerlendirmenin çocuğudur;
  `assessment_scores` ve `assessment_summary` ile birebir aynı yaklaşım. (Assessment'lar
  pratikte soft-archive edilir; hard-delete olursa raporlar da tutarlı biçimde gider.)
- `generated_by → users.id` **ON DELETE SET NULL** — Üretim bir denetim çıpası değildir;
  proje geneli user FK deseniyle uyumlu; kullanıcı silinse rapor korunur.
- `approved_by → users.id` **ON DELETE RESTRICT** — **Bilinçli sapma.** Onay, kesinleşmiş bir
  denetim olayıdır ve `approved` raporun onay-bütünlüğü CHECK'i approved_by'ın dolu kalmasını
  gerektirir. SET NULL olsaydı, onaylayan kullanıcı silindiğinde CHECK bozulurdu. Projede
  kritik referanslar (companies, templates) zaten RESTRICT kullanıyor; aynı gerekçe. Sistem
  kullanıcıları hard-delete etmez (`is_active=false`), dolayısıyla pratik maliyet yok.

## 7. Constraint Kararları

- `chk_ai_reports_version`: `version >= 1` (0 ve negatif reddedilir).
- `chk_ai_reports_status`: status ∈ {draft, generating, review, approved, failed, superseded}.
- `chk_ai_reports_confidence`: null veya {low, medium, high}.
- `chk_ai_reports_input_object`: `jsonb_typeof(input_snapshot) = 'object'` (array/scalar reddedilir).
- `chk_ai_reports_comparison_object` / `_output_object` / `_edited_object`: null **veya** object.
- `chk_ai_reports_approved_required`: `status='approved' ⇒ approved_by AND approved_at dolu`.
- `chk_ai_reports_approved_pairing`: approved_by/approved_at **çiftli** (ya ikisi dolu ya ikisi
  boş). Böylece sonradan `superseded` olan (önceden onaylanmış) rapor onay bilgisini korur;
  approved-olmayan durumda approved alanları boştur (tutarlılık kuralı). RESTRICT sayesinde
  bu çift asla cascade ile bozulmaz.
- `chk_ai_reports_generated_before_approved`: `approved_at` varsa `generated_at` da olmalı ve
  `approved_at >= generated_at` (zaman tutarlılığı).
- `chk_ai_reports_failed_error`: `status='failed' ⇒ error_message dolu` (hata izlenebilirliği).
- `chk_ai_reports_error_len`: `error_message ≤ 8000`.
- `uq_ai_reports_assessment_version`: `(assessment_id, version)` UNIQUE.

**Approved değişmezliği** (rapor onaylandıktan sonra düzenlenememesi) DB trigger'ı ile DEĞİL,
görev talebine uygun olarak **servis katmanında** (WEB-10A2+) uygulanacaktır. Bu aşamada
gereksiz trigger yazılmadı.

## 8. Index Kararları

| Index | Amaç |
|-------|------|
| `uq_ai_reports_assessment_version` (unique) | Assessment'a göre versiyon listeleme (leftmost) **ve** en son versiyonu bulma (version DESC geri tarama) |
| `idx_ai_reports_status` | Status'a göre filtreleme (ör. onay bekleyen 'review') |
| `idx_ai_reports_generated_at` | Üretim zamanına göre sıralama |
| `idx_ai_reports_approved_at` | Onay zamanına göre sıralama |

Unique index assessment listeleme + latest sorgularını karşıladığı için **ayrı düz
`assessment_id` index'i eklenmedi** (gereksiz index'ten kaçınıldı).

## 9. Constants

`apps/api/src/models/ai-report.constants.js` (Object.freeze, iki kat donmuş):

- `AI_REPORT_STATUSES` = [draft, generating, review, approved, failed, superseded]
- `AI_REPORT_CONFIDENCE_LEVELS` = [low, medium, high]
- `DEFAULT_AI_REPORT_STATUS` = 'draft'
- `AI_REPORT_PROMPT_VERSION` = 'kpy-report-v1'
- `AI_REPORT_DEFAULT_PROVIDER` = 'mock'

Migration CHECK'leriyle senkron; testlerde DB ile senkron doğrulandı (test 44/45).

## 10. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run migrate` | 007 uygulandı (schema_version=7) ✅ |
| `npm run test:ai-report-schema` | **52/52** ✅ |
| `npm test` (temiz public) | **1316/1316** ✅ (eski 1264 + 52 yeni), exit 0 |

**Bir mevcut testte zorunlu güncelleme (dürüst bildirim):** `visits-assessments-schema.test.js`
test 4, `schema_version` değerini `=== '6'` olarak sabit doğruluyordu; migration 007 bunu 7'ye
yükselttiğinden bu **kırılgan assertion** `>= 6`'ya gevşetildi. Bu, WEB-08A'da
`companies-migration.test.js` test 7'nin `>=4` yapılmasıyla **birebir aynı, yerleşik yaklaşımdır**;
yeni migration eklendiğinde beklenen bakımdır. Başka hiçbir mevcut test değiştirilmedi.

**Test ortamı notu (dürüst bildirim):** Bu makinede `public` şeması, 2026-07-10'da çalıştırılan
`npm run seed:kpy-template` **açık ops adımıyla** KPY_DEFAULT şablonu (1 şablon / 8 boyut /
40 kriter) + 1 `KPY_TEMPLATE_SEEDED` audit satırı içeriyordu. Üç **mevcut** test —
`companies-migration` test 70, `companies.security` test 279, `visits-assessments-schema` test 78 —
`public`'in boş olmasını varsaydığı için bu **önceden var olan** seed nedeniyle kırmızıydı;
WEB-10A1 ile **hiçbir ilgisi yoktur** ve WEB-09C temelinde de bu ortamda kırmızı olurdu.
Doğrulama için public seed geçici olarak temizlenip tam süit **1316/1316 (exit 0)** ile geçtiği
görüldü, ardından **idempotent** `npm run seed:kpy-template` ile public demo önkoşulu **eski
haline** getirildi (şablon + audit satırı yeniden üretildi). WEB-10A1'in eklediği tablo
`public.ai_assessment_reports` = **0** satır (public kirlenmedi).

**Kapsam (52 test):** migration dosyası/sıra/transaction-safety/idempotent runner, tablo+kolon
NOT NULL/tip, UUID PK, 3 FK (CASCADE/SET NULL/RESTRICT), version unique + `>0`, status/confidence
CHECK (geçerli+geçersiz), approved required/pairing/zaman tutarlılığı, failed→error, JSONB object
(object kabul / array-scalar red / null), index+constraint önekleri, constants tamlık/senkron/
immutability, secret taraması, public schema temizliği, migration seed yok.

Testler `visits-assessments-schema.test.js` ile aynı **izole test şeması** (SchemaPool +
`test_ai_*` şeması, sonda DROP CASCADE) desenini kullanır; public şemaya veri yazmaz.

## 11. Public Veritabanı Durumu

`npm run migrate` yalnızca `ai_assessment_reports` **şemasını** public'e uyguladı; **hiçbir iş
verisi/seed/demo raporu eklenmedi**. Test 51 public tabloyu (varsa) boş doğrular; test 52
migration sonrası tablonun boş olduğunu doğrular. Migration/constants dosyalarında API key,
DATABASE_URL, SESSION_SECRET, parola veya token yoktur (test 50).

## 12. Bilinen Sınırlar

- Approved raporun **değişmezliği** bu aşamada DB'de zorlanmaz; servis katmanında (WEB-10A2+)
  uygulanacaktır. DB yalnız onay-bütünlüğü CHECK'lerini taşır.
- `approved_by` **RESTRICT** olduğundan, bir raporu onaylamış kullanıcı hard-delete edilemez
  (sistem kullanıcıları zaten silmez, deaktive eder — kabul edilen tasarım).
- Snapshot kolonları JSONB yapı olarak hazır; gerçek AI girdi/kıyaslama üretimi WEB-10A2'de gelir.
- AI provider, dış API çağrısı, route, frontend ve PDF kapsam dışıdır (sonraki aşamalar).

## 13. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Yeni migration doğru sırada (007) | ✅ |
| ai_assessment_reports tablosu oluşturuldu | ✅ |
| Version unique constraint çalışıyor | ✅ |
| Status ve confidence constraint'leri çalışıyor | ✅ |
| Foreign key'ler doğru (CASCADE/SET NULL/RESTRICT) | ✅ |
| JSONB alanları güvenli (jsonb_typeof=object) | ✅ |
| Gerekli index'ler oluşturuldu | ✅ |
| ai-report.constants.js oluşturuldu (models/) | ✅ |
| ≥ 35 yeni test (52) | ✅ |
| Yeni testler geçiyor | ✅ 52/52 |
| Eski 1264 test geçiyor | ✅ 1316/1316 (temiz public, exit 0) |
| 1 kırılgan mevcut test güncellendi (schema_version `>=6`) | ✅ (yerleşik precedent) |
| Public schema test verisiyle kirlenmiyor | ✅ (ai_assessment_reports=0; mevcut seed korundu) |
| WEB_10A1_RESULT.md oluşturuldu | ✅ |
| WEB_STATUS.md + WEB_PLAN.md güncellendi | ✅ |

## 14. Sonraki Görev

**WEB-10A2 — AI rapor input snapshot ve temel kıyaslama servisi.**
