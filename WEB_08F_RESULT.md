# WEB-08F — Visits/Assessments Manuel Doğrulama Hazırlığı ve UI Polish (Sonuç Raporu)

Tarih: 2026-07-10
Aşama: WEB-08F — Gerçek DB + seed ile uçtan uca manuel doğrulama hazırlığı + küçük UI polish
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

WEB-08E frontend'i üzerine **büyük özellik eklemeden** küçük kullanılabilirlik/erişilebilirlik
cilası ve boş-durum sadeleştirmesi yapıldı; gerçek tarayıcı doğrulaması için bir manuel QA
checklist'i oluşturuldu. Backend değişmedi, yeni migration/AI/PDF/grafik/dashboard yok.

- Değişen view: `visit-form`, `assessment-form`, `assessment-detail`
- Yeni dosya: `MANUAL_QA_CHECKLIST.md`, `WEB_08F_RESULT.md`, `visits-assessments-polish.test.js`
- Yeni test: **40** · Toplam: **1127/1127** (eski 1087 korundu; 1 mevcut assertion `%` formatı için güncellendi)
- Public şema: kirlenmedi (tüm testler mock DOM/mock ApiClient)

## 2. İncelenen WEB-08E Çıktısı

3 repository + 6 view mevcut ve çalışır durumda. Tespit edilen polish açıkları: firma/şablon
boş durumlarında zayıf yönlendirme, `completion` İngilizce `NN%` formatı, olgunluk/genel-skor
`null` durumlarında sade `—`, skor select'te placeholder yokluğu, boyut başlığında ilerleme
göstergesi yokluğu, calculate sırasında `aria-busy` yokluğu, score select'in kriter adıyla
erişilebilir ilişkisinin zayıflığı.

## 3. Manuel Doğrulama Hazırlığı

`MANUAL_QA_CHECKLIST.md` (50 madde) oluşturuldu. Dev akışı:

```powershell
cd C:\KPY-Web-System
npm run migrate
npm run seed:kpy-template   # AÇIK ops adımı — otomatik değil, idempotent
npm run dev
```

Tarayıcı: <http://localhost:3000/>. Seed **otomatik çalıştırılmaz**; public DB'ye test verisi
eklenmez (yalnız KPY_DEFAULT şablonu). Kullanıcının oluşturduğu kayıtlar public'te kalabilir.

## 4. UI Polish Değişiklikleri

| Değişiklik | Dosya |
|-----------|-------|
| Firma yoksa "Önce bir firma oluşturmanız gerekiyor." + submit disable | visit-form, assessment-form |
| Şablon yoksa seed komutlu mesaj (`npm run seed:kpy-template`) + submit disable | assessment-form |
| Genel skor `null` → "Hesaplanacak yeterli skor yok." (role=status) | assessment-detail |
| Olgunluk `null` → "Henüz belirlenmedi" | assessment-detail |
| Completion `%NN` Türkçe format | assessment-detail |
| Skor select "Puan seç" placeholder | assessment-detail |
| Boyut başlığında "n/m kriter puanlandı" (kaydet/temizlede canlı güncellenir) | assessment-detail |
| Calculate sırasında `aria-busy=true` + disabled | assessment-detail |
| Skor select'e kriter adlı `aria-label` | assessment-detail |
| Özet boş mesajı zenginleştirildi ("… Özeti Hesapla butonunu kullanın.") | assessment-detail |

## 5. Empty State İyileştirmeleri

- **Firma yok:** her iki form açılır ama gönderilemez; net Türkçe yönlendirme.
- **Şablon yok:** assessment formu seed komutunu içeren mesaj gösterir, submit kilitli.
- **Özet yok:** "Henüz özet hesaplanmadı. Skorları girdikten sonra 'Özeti Hesapla' butonunu kullanın."
- **Skor yok (hesaplandı ama boyut skorlanmadı):** "Hesaplanacak yeterli skor yok." + olgunluk "Henüz belirlenmedi".

## 6. Score Input İyileştirmeleri

- "Puan seç" placeholder ile boş/seçilmemiş durum netleşti.
- Boyut başlığında canlı ilerleme (`dim-progress-<id>`), kaydet/temizle sonrası anında güncellenir.
- Kaydet → "Kaydedildi" (`role=status`), hata → `role=alert`; kısa satır içi mesaj.
- Select `aria-label`'ı kriter kodu/adıyla ilişkilendirildi (görsel etiket kısa kaldığı için).
- Viewer + arşivli değerlendirmede inputlar `disabled`, kaydet/temizle butonu yok, salt-okunur notu.

## 7. Summary UI İyileştirmeleri

- `%NN` Türkçe yüzde formatı (overall + boyut satırları).
- `null` genel skor ve olgunluk için anlamlı mesajlar.
- Calculate butonu işlem sırasında `disabled` + `aria-busy`, bitince eski haline döner.
- Yeniden hesaplama backend'de idempotent (DELETE+INSERT) olduğundan duplicate satır oluşmaz
  (WEB-08D garantisi; UI yalnız yeniden okur).

## 8. Accessibility İyileştirmeleri

- Dinamik başarı mesajları `role="status"`, hata mesajları `role="alert"`.
- Calculate butonunda `aria-busy` durum bildirimi.
- Skor select'leri kriter adıyla `aria-label` üzerinden ilişkili.
- Modal Escape/focus davranışı korundu (regresyon yok).

## 9. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:web-visits-assessments-polish` | **40/40** ✅ |
| `npm run test:web-visits-assessments-repositories` | 35/35 ✅ |
| `npm run test:web-visits` | 42/42 ✅ |
| `npm run test:web-assessments` | 31/31 ✅ |
| `npm run test:web-assessment-summary` | 24/24 ✅ |
| `npm test` (tümü) | **1127/1127** ✅ (eski 1087 + yeni 40) |

Yeni testler: form boş-firma/boş-şablon guard'ları + submit disable; summary empty/null/insufficient/
maturity-null/`%` format; calculate buton gating + aria-busy; skor placeholder/aria-label/boyut
ilerleme/kaydet-güncelleme/status-alert; viewer & archived disabled; güvenlik regresyonu (tüm FE JS
taranır: DATABASE_URL/SESSION_SECRET/kpyDesktop/Electron/IPC/token-storage/innerHTML-interpolasyon/
fetch yasağı); router `visits/:id`+`assessments/:id` bütünlüğü; view export'ları; artefakt varlığı.

## 10. Manuel Tarayıcı Checklist'i

`MANUAL_QA_CHECKLIST.md` — 50 madde, 8 bölüm (Hazırlık, Firma, Ziyaret, Değerlendirme, Skor
girişi, Summary, Güvenlik). Yukarıdaki dev akışıyla yürütülür.

## 11. Public Veritabanı Durumu

Tüm yeni/mevcut frontend testleri **mock ApiClient / mock DOM** ile çalışır; veritabanına
bağlanmaz. Public şema kirlenmez. Backend API testleri izole `test_*` şemalarında kalır.
Seed yalnız kullanıcının açık komutuyla public'e uygulanır.

## 12. Bilinen Sınırlar

- Firma/şablon adı liste API'lerinde JOIN edilmediğinden client-side id→ad haritasıyla gösterilir
  (WEB-08E'den devam eden bilinçli sınır; backend refactor yapılmadı).
- Manuel checklist otomatik yürütülmez (tanım gereği insan doğrulaması).
- Gerçek tarayıcı görsel/responsive cila minimal tutuldu (büyük tasarım refactor kapsam dışı).
- `leadUserId` hâlâ opsiyonel UUID metin girişi (`/users` yalnız admin).

## 13. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Manuel tarayıcı checklist'i oluşturuldu | ✅ (`MANUAL_QA_CHECKLIST.md`, 50 madde) |
| Empty state mesajları netleşti | ✅ |
| Şablon yoksa seed mesajı gösteriliyor | ✅ |
| Firma yoksa "önce firma oluştur" mesajı gösteriliyor | ✅ |
| Summary yok/null durumları düzgün gösteriliyor | ✅ |
| Score input polish yapıldı (placeholder/ilerleme/aria) | ✅ |
| Accessibility temel gereksinimleri korundu | ✅ |
| Yeni polish testleri geçiyor (40 ≥ 35) | ✅ |
| Eski 1087 test geçiyor | ✅ (1127/1127) |
| Public schema kirlenmiyor | ✅ |
| WEB_08F_RESULT.md + WEB_STATUS.md + WEB_PLAN.md güncellendi | ✅ |

## 14. Sonraki Görev

**WEB-09A:** Dashboard/Raporlama için KPI summary kartları ve assessment overview (firma/
değerlendirme/olgunluk özetlerinin dashboard'a taşınması).
