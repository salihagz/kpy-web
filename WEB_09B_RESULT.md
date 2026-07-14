# WEB-09B — Dashboard Manuel Doğrulama, Companies Response Fix ve Demo Senaryosu (Sonuç Raporu)

Tarih: 2026-07-10
Aşama: WEB-09B — `items`/`companies` uyumsuzluğu düzeltmesi + demo senaryosu + dashboard doğrulama
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

WEB-09A'da keşfedilen kritik gerçek-tarayıcı hatası (Companies API `items` döner ama
frontend `res.companies` bekler → firma listesi/dropdown'lar boş) **tek noktadan + defansif
görünüm katmanıyla** düzeltildi. Uçtan uca demo senaryosu (`DEMO_SCENARIO.md`) yazıldı.
Backend değişmedi, yeni migration/grafik/AI yok.

- Değişen: `companies.repository.js` (normalizasyon) + 5 view (`items` standardı) + 4 test mock (gerçek API şekli)
- Yeni dosya: `company-response-normalization.test.js`, `DEMO_SCENARIO.md`, `WEB_09B_RESULT.md`
- Yeni test: **36** · Toplam: **1216/1216** (eski 1180 korundu)
- Public şema: kirlenmedi

## 2. WEB-09A'da Bulunan items/companies Sorunu

`GET /api/v1/companies` gerçek yanıtı `{ ok, items, total, limit, offset }` döner
(`company.service.listCompanies` → route `res.json(result)`). Ancak `companies.view.js`,
`visits.view.js`, `visit-form.view.js`, `assessments.view.js`, `assessment-form.view.js`
`res.companies` okuyordu → gerçek tarayıcıda firma listesi/dropdown'lar **boş** görünürdü.
Testler mock `companies` döndürdüğü için sorun yakalanmamıştı.

## 3. Kök Neden Analizi

- **Sözleşme uyumsuzluğu:** Backend list sözleşmesi `items`; frontend'in bir kısmı eski
  `companies` alanını varsayıyordu.
- **Mock kayması:** UI testleri repository'yi mock'layıp `companies` döndürdüğünden gerçek
  `items` yolu hiç sınanmıyordu; sözleşme ihlali sessiz kaldı.

## 4. Yapılan Düzeltme (karar + gerekçe)

**İki katmanlı genel çözüm** (dashboard'daki tek-seferlik defansif okuma genelleştirildi):

1. **Repository normalizasyonu (tek nokta):** `CompaniesRepository.list` gerçek yanıtı
   `normalizeList` ile işleyip **hem `items` hem `companies`** alias'ını garantiler. Böylece
   production'da hangi anahtarı okuyan olursa olsun veri gelir; ileride yeni tüketiciler de
   güvenle çalışır.
2. **Görünüm standardı:** Tüm tüketici view'lar `res.items || res.companies` okuyacak şekilde
   taşındı (birincil `items`, geriye-uyum `companies`).
3. **Mock hizalama:** UI test mock'ları gerçek API şekline (`items`) çekildi; böylece testler
   artık gerçek yolu sınar. Geriye-uyum fallback'i sayesinde hiçbir eski test kırılmadı.

**Neden backend değil:** Backend sözleşmesi (`items`) proje genelinde tutarlıdır (visits/
assessments de `items`); asıl sapma frontend'deydi. Backend'e `companies` alias eklemek
sözleşmeyi kirletirdi. Düzeltme doğru katmanda (frontend) yapıldı.

## 5. Etkilenen Frontend Ekranları

| Dosya | Değişiklik |
|-------|-----------|
| `companies.repository.js` | `normalizeList` → yanıtta `items` + `companies` alias garantisi |
| `companies.view.js` | liste `res.items \|\| res.companies` |
| `visits.view.js` | firma-adı haritası `res.items \|\| res.companies` |
| `assessments.view.js` | firma-adı haritası `res.items \|\| res.companies` |
| `visit-form.view.js` | firma dropdown `res.items \|\| res.companies` |
| `assessment-form.view.js` | firma dropdown `res.items \|\| res.companies` |
| `dashboard.view.js` | zaten defansifti (değişmedi) |

## 6. Test Güncellemeleri

- **Mock hizalama (gerçek API şekli `items`):** `companies-ui.test.js`, `visits-ui.test.js`,
  `assessments-ui.test.js`, `visits-assessments-polish.test.js`.
- **Yeni dosya:** `company-response-normalization.test.js` (36 test) — repository normalizasyonu
  (items↔companies alias, total korunumu, boş/null/hata passthrough, qs), view entegrasyonları
  (companies listesi, visit/assessment form dropdown, visits/assessments firma-adı haritası,
  dashboard firma KPI — hepsi `items` şekliyle), güvenlik + router regresyonu.

## 7. Dashboard Manuel Doğrulama Notları

`MANUAL_QA_CHECKLIST.md` (WEB-08F) + `DEMO_SCENARIO.md` ile birlikte kullanılır. Kontroller:
firma toplam/aktif, ziyaret toplam/planlı/tamamlı, değerlendirme toplam/tamamlı, hesaplanmış
özet sayısı, ortalama skor, en yaygın olgunluk (Türkçe), son ziyaret/değerlendirme route
navigasyonu, özet yoksa "Henüz hesaplanmadı", veri yoksa boş durum, yetkisiz kartların gizliliği.

## 8. Demo Senaryosu

`DEMO_SCENARIO.md` — admin login → firma → seed kontrolü → ziyaret → değerlendirme → skor
girişi → özet hesapla → dashboard KPI/overview → recent'tan detaya → logout/login. Minimum
veri seti: 1 firma + KPY_DEFAULT + 1 ziyaret + 1 değerlendirme + skorlar + hesaplanmış özet.
Seed açık ops adımı; demo verisi otomatik eklenmez.

## 9. UI Polish Değişiklikleri

Bu aşamada asıl iş sözleşme düzeltmesiydi; görünüm davranışı korundu. Firma adı çözümü artık
`items` üzerinden çalıştığı için gerçek tarayıcıda **id yerine firma adı** görünür (önceki boş
durum giderildi). Boş durum (`role="status"`), API hata (`role="alert"`), `aria-busy` yükleme
davranışları korundu. Büyük tasarım refactor yapılmadı.

## 10. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:web-company-response` | **36/36** ✅ |
| `npm run test:web-dashboard-reporting` | 53/53 ✅ |
| `npm run test:web-companies` | 43/43 ✅ |
| `npm run test:web-visits` | 42/42 ✅ |
| `npm run test:web-assessments` | 31/31 ✅ |
| `npm test` (tümü) | **1216/1216** ✅ (eski 1180 + yeni 36) |

## 11. Public Veritabanı Durumu

Tüm testler mock ApiClient/mock DOM ile çalışır; DB'ye bağlanmaz. Public şema kirlenmez.
Backend değişmediğinden API testleri (izole `test_*`) korunur. Demo verisi yalnız kullanıcının
manuel işlemleriyle oluşur.

## 12. Bilinen Sınırlar

- Dashboard KPI'ları hâlâ frontend'de list + `getSummary` taramasıyla hesaplanır
  (`SUMMARY_SCAN=50`); büyük hacim için backend aggregation endpoint önerilir (WEB-09A §12).
- Normalizasyon yalnız `CompaniesRepository.list` içindir; visits/assessments list zaten
  `items` sözleşmesini kullanır (tutarlı; ek normalizasyona gerek yok).
- Manuel demo/QA insan tarafından yürütülür (otomatik değil).

## 13. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| items/companies uyumsuzluğu düzeltildi | ✅ |
| CompaniesRepository/view standardı netleşti (`items` + alias) | ✅ |
| Companies view gerçek API response ile çalışıyor | ✅ |
| Visit form gerçek API response ile firma seçimi yapıyor | ✅ |
| Assessment form gerçek API response ile firma seçimi yapıyor | ✅ |
| Dashboard gerçek API response ile KPI hesaplıyor | ✅ |
| Test mock'ları gerçek API formatına yaklaştı | ✅ (4 dosya `items`) |
| Demo senaryosu dokümante edildi | ✅ (`DEMO_SCENARIO.md`) |
| Dashboard manuel doğrulama checklist'i güncel | ✅ (MANUAL_QA + DEMO) |
| Yeni testler geçiyor (36 ≥ 35) | ✅ |
| Eski 1180 test geçiyor | ✅ (1216/1216) |
| Public schema kirlenmiyor | ✅ |
| WEB_09B_RESULT.md + WEB_STATUS.md + WEB_PLAN.md güncellendi | ✅ |

## 14. Sonraki Görev

**WEB-09C:** Gerçek tarayıcı demo verisiyle uçtan uca manuel test ve küçük demo polish.
