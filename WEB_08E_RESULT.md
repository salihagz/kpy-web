# WEB-08E — Visits/Assessments Frontend Repository ve Temel UI (Sonuç Raporu)

Tarih: 2026-07-10
Aşama: WEB-08E — Ziyaret/değerlendirme repository katmanı + temel SPA ekranları
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Backend'de WEB-08A…08D ile kurulan ziyaret/değerlendirme/skor/özet API'lerinin üzerine,
mevcut vanilla-JS IIFE SPA mimarisiyle **birebir tutarlı** bir frontend katmanı eklendi:
3 repository, 6 view (liste/form/detay × ziyaret/değerlendirme), skor giriş ekranı ve
özet/olgunluk görüntüleme. Router ve shell menüsü genişletildi. Backend'de büyük
değişiklik, yeni migration, grafik/PDF/AI/dashboard **yapılmadı** (kapsam dışı).

- Yeni repository: **3** · Yeni view: **6** · Değişen dosya: `main.js`, `shell.view.js`, `index.html`, `package.json`
- Yeni test: **132** (repositories 35, visits-ui 42, assessments-ui 31, summary-ui 24)
- Toplam: **1087/1087** test (eski 955 korundu, sıfır regresyon)
- Public şema: kirlenmedi (tüm yeni testler mock DOM/mock ApiClient ile çalışır, DB'ye dokunmaz)

## 2. Eklenen Repository Dosyaları

| Dosya | Metotlar |
|-------|----------|
| `repositories/visits.repository.js` | list, get, create, update, archive, restore |
| `repositories/assessments.repository.js` | list, get, create, update, archive, restore, listScores, upsertScore, deleteScore, calculateSummary, getSummary |
| `repositories/assessment-templates.repository.js` | list, get, listDimensions, getDimension, listCriteria, getCriterion |

Hepsi `window.KPYApp.ApiClient`'e delege eder; CSRF header'ı **elle eklenmez** (merkezi
ApiClient ekler). `buildQs` ile güvenli query string, `encodeURIComponent` ile id kaçışı.
Admin aktif/pasif (setActive) endpoint'leri bilinçli olarak UI'ya bağlanmadı (kapsam dışı).

## 3. Eklenen View Dosyaları

| Dosya | İçerik |
|-------|--------|
| `views/visits.view.js` | Ziyaret listesi (filtre, tablo, rol bazlı butonlar) |
| `views/visit-form.view.js` | Ziyaret oluştur/düzenle modalı |
| `views/visit-detail.view.js` | Ziyaret detayı + ilgili değerlendirmeler |
| `views/assessments.view.js` | Değerlendirme listesi |
| `views/assessment-form.view.js` | Değerlendirme oluştur/düzenle modalı |
| `views/assessment-detail.view.js` | Genel bilgi + **skor girişi** + **özet** bölümleri |

## 4. Visits UI

- **Liste:** Firma (ad/kod, id→ad haritası CompaniesRepository'den), tarih, tür, durum,
  arşiv rozeti, işlemler. Filtreler: durum, tür, dateFrom, dateTo, `includeArchived`
  (yalnız `visits.manage`). Loading spinner, empty state, `role="alert"` hata,
  `aria-busy` toggling, arşivli satırlarda `row-inactive`.
- **Form (modal):** Firma (select, CompaniesRepository), visitDate (`date` → YYYY-MM-DD),
  tür/durum (select), leadUserId (opsiyonel — `/users` yalnız admin olduğundan UUID metin
  girişi), notlar. Çift submit engeli (buton disable), teknik hata gizlenir (`res.error`/
  `res.errors` gösterilir), `onSave` sonrası liste yenilenir.
- **Detay:** Ziyaret alanları + notlar + `visitId` ile filtrelenmiş ilgili değerlendirme
  listesi (tıklanınca değerlendirme detayına gider).

Buton görünürlüğü: Detay (herkes), Yeni/Düzenle/Arşivle-GeriAl (yalnız `visits.manage`).

## 5. Assessments UI

- **Liste:** Firma, şablon (ad+version, id→ad haritası TemplatesRepository'den), durum
  rozeti, başlangıç, arşiv, işlemler. Filtre: durum + `includeArchived` (yalnız
  `assessments.edit`). Aynı loading/empty/error/a11y desenleri.
- **Form (modal):** Firma (select), şablon (select, TemplatesRepository — **şablon yoksa**
  "Yönetici şablon tohumlamasını çalıştırmalı" mesajı), visitId (opsiyonel), durum, notlar.
  Düzenlemede firma/şablon salt-okunur (create-only; backend UPDATE bunları kabul etmez),
  yalnız değiştirilebilir alanlar gönderilir.
- **Detay:** 3 bölüm — Genel bilgiler, Skor girişi (§6), Özet (§7). Durum rozeti, arşiv
  banner'ı, geri navigasyonu.

Buton görünürlüğü: Detay (herkes), Yeni/Düzenle/Arşivle-GeriAl (yalnız `assessments.edit`).

## 6. Skor Girişi UI

Assessment detay içinde: `templateId` → `listDimensions` → her boyut için `listCriteria`
(yalnız aktif; `includeInactive` **istenmez** → pasif kriter listede görünmez) →
`listScores` ile mevcut skorlar. Her kriter için `min–max` aralığında `select` (KPY_DEFAULT
1–5), mevcut skor prefill. **Kaydet** → `upsertScore({criterionId, numericScore})`,
**Temizle** → `deleteScore`. Skor sonrası özet **otomatik hesaplanmaz** (ayrı buton).

Kurallar uygulandı: viewer skorları görür ama input `disabled` + kaydet butonu yok;
field_expert/admin skor girer; arşivli değerlendirmede tüm inputlar `disabled` +
salt-okunur notu; kriter/skor mesajları `role` ile duyurulur; CSRF ApiClient'ten otomatik.

## 7. Summary UI

`getSummary` ile snapshot + canlı coverage. Overall: `overallScore`, olgunluk (Türkçe),
`scoredDimensionsCount/totalDimensionsCount`, `completionRatio` (%), `calculatedAt`.
Boyut tablosu: kod, ad, skor, kriter sayısı, tamamlanma. Özet yoksa "Henüz özet
hesaplanmadı". **Özeti Hesapla** butonu yalnız `assessments.edit` (arşivlide gizli) →
`calculateSummary` → ardından `getSummary` ile yenile.

Olgunluk etiketleri: initial→Başlangıç, developing→Gelişen, managed→Yönetilen,
optimized→Optimize, leading→Lider.

## 8. Router ve Shell Menü Entegrasyonu

- `main.js`: `visits` ve `assessments` route'ları prefix-match ile kaydedildi
  (`visits/:id`→VisitDetail, `assessments/:id`→AssessmentDetail; parametresiz→liste).
- `shell.view.js` NAV_ITEMS'e **Ziyaretler** (`visits.view`) ve **Değerlendirmeler**
  (`assessments.view`) eklendi — izinsiz roller menüyü görmez.
- `index.html`: 3 repository + 6 view script'i `defer` ile eklendi (router/main öncesinde).

## 9. Permission UI Kararları

| Aksiyon | İzin | admin | field_expert | viewer |
|---------|------|:-:|:-:|:-:|
| Ziyaret/değerlendirme menüsü + liste + detay | `*.view` | ✅ | ✅ | ✅ |
| Ziyaret oluştur/düzenle/arşiv + includeArchived | `visits.manage` | ✅ | ✅ | — |
| Değerlendirme oluştur/düzenle/arşiv + includeArchived | `assessments.edit` | ✅ | ✅ | — |
| Skor kaydet/temizle | `assessments.edit` | ✅ | ✅ | — |
| Özeti hesapla | `assessments.edit` | ✅ | ✅ | — |

UI gizleme **savunma amaçlıdır**; asıl yetki kontrolü backend'dedir (viewer POST'ları 403).
Yeni izin eklenmedi (mevcut WEB-08B/08C izinleri kullanıldı).

## 10. DOM Güvenliği

- Tüm API/kullanıcı verisi `textContent` ile yazılır; `innerHTML` yalnız **boş string**
  (`= ''`) temizliği için kullanılır — veri interpolasyonu yok (frontend-security testleri
  tüm JS'i tarar, geçti).
- `DATABASE_URL`/`SESSION_SECRET`/`password`/`kpyDesktop`/Electron/IPC yok; CSRF token
  storage'a yazılmaz (ApiClient bellekte tutar); console'a secret yazılmaz.
- Teknik DB hataları kullanıcıya sızmaz (sade Türkçe mesajlar / `res.error`).

## 11. Accessibility

- Modallar `role="dialog"` + `aria-modal="true"` + `aria-labelledby`; Escape kapatır;
  açılışta ilk alana focus.
- Hata kutuları `role="alert"`; durum mesajları `role="status"`.
- Liste/detay yükleme alanları `aria-busy` toggle eder.
- Tüm form/filtre label'ları `htmlFor`/`for` ile input'a bağlı.
- Butonlar gerçek `<button type="button">` (klavye erişilebilir).

## 12. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:web-visits-assessments-repositories` | **35/35** ✅ |
| `npm run test:web-visits` | **42/42** ✅ |
| `npm run test:web-assessments` | **31/31** ✅ |
| `npm run test:web-assessment-summary` | **24/24** ✅ |
| `npm test` (tümü) | **1087/1087** ✅ (eski 955 + yeni 132) |

Kapsam: repository URL/method/qs/encode + CSRF centrality + fetch-yasağı; liste render/
empty/loading/error/rol butonları/filtre→repo; form modal/dialog/Escape/focus/create-update/
şablon-yok mesajı; detay get/back/ilgili kayıtlar; skor input render/prefill/save/clear/
viewer-disabled/archived-disabled/pasif-gizli/empty; summary get/empty/calc-buton-gating/
calc-akışı/overall-skor/maturity-TR/completion-%/boyut-tablosu/label-eşleme; güvenlik
(innerHTML interpolasyon yok); router `visits/:id` + `assessments/:id` prefix match.

## 13. Manuel Doğrulama Notları

Gerçek dev ortamında:

```powershell
npm run migrate
npm run seed:kpy-template   # açık ops adımı — otomatik çalışmaz
npm run dev
```

- Seed **otomatik çalıştırılmaz**; public DB'ye tohumlama kullanıcının açık komutuyla yapılır.
- Şablon yoksa değerlendirme formu şablon listesini boş bulur ve kullanıcıya sade bir
  mesaj gösterir ("Kullanılabilir değerlendirme şablonu bulunamadı…").

## 14. Public Veritabanı Durumu

Yeni testlerin tamamı **mock ApiClient / mock DOM** ile çalışır; hiçbiri veritabanına
bağlanmaz. Public şema kirlenmez. Backend API testleri (izole `test_*` şemaları) değişmedi.

## 15. Bilinen Sınırlar

- **Firma/şablon adı** liste API'lerinde JOIN edilmediğinden client-side id→ad haritasıyla
  gösterilir (CompaniesRepository/TemplatesRepository ek çağrısı); harita gelene kadar id
  görünebilir. Backend refactor bilinçli olarak yapılmadı.
- **leadUserId** UUID metin girişi (kullanıcı listesi `/users` yalnız admin olduğundan
  select yapılmadı).
- Liste sayfalamaları basit (limit=50/100, sonsuz kaydırma/sayfalama UI yok).
- Grafik, PDF/Word, AI yorum, dashboard entegrasyonu, tam responsive polish, offline/PWA
  **yok** (kapsam dışı → sonraki aşamalar).
- Değerlendirme formunda companyId/templateId filtreleri (liste) UI'da açılmadı; yalnız
  durum + arşiv filtresi var (temel UI kapsamı).

## 16. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Visits/Assessments/Templates repository çalışıyor | ✅ (35 test) |
| Visits list/detail/form UI çalışıyor | ✅ |
| Assessments list/detail/form UI çalışıyor | ✅ |
| Score input UI çalışıyor | ✅ |
| Summary UI + Calculate çalışıyor | ✅ |
| Viewer yalnız okuyor / field_expert & admin skor girebiliyor | ✅ |
| Archived assessment düzenlenemiyor (input disabled) | ✅ |
| Router route'ları çalışıyor (prefix match) | ✅ |
| Shell menüsü izinlere göre çalışıyor | ✅ |
| DOM güvenliği + accessibility korunuyor | ✅ |
| Yeni testler geçiyor (132 ≥ 90) | ✅ |
| Eski 955 test geçiyor | ✅ (1087/1087) |
| Public schema kirlenmiyor | ✅ |
| WEB_08E_RESULT.md + WEB_STATUS.md + WEB_PLAN.md güncellendi | ✅ |

## 17. Sonraki Görev

**WEB-08F:** Visits/Assessments manuel tarayıcı doğrulaması ve UI polish (gerçek DB + seed
ile uçtan uca akış, görsel/responsive iyileştirmeler, kenar durum cilası).
