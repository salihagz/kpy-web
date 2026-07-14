# WEB-09A — Dashboard/Raporlama KPI Summary Cards ve Assessment Overview (Sonuç Raporu)

Tarih: 2026-07-10
Aşama: WEB-09A — Dashboard KPI kartları + değerlendirme özeti + son ziyaretler
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Mevcut dashboard, gerçek verilerle beslenen KPI kartları, "Değerlendirme Özeti" (son 5 +
skor/olgunluk) ve "Son Ziyaretler" bölümleriyle zenginleştirildi. **Backend değişikliği,
yeni migration, grafik kütüphanesi, PDF/AI/dashboard tasarım sistemi yapılmadı** (kapsam dışı).
Tüm KPI'lar mevcut list + `getSummary` çağrılarıyla frontend'de hesaplanır.

- Değişen dosya: `dashboard.view.js` (yeniden yazıldı; sistem durumu/hoşgeldin korundu)
- Yeni dosya: `WEB_09A_RESULT.md`, `dashboard-reporting.test.js`
- Yeni test: **53** · Toplam: **1180/1180** (eski 1127 korundu)
- Public şema: kirlenmedi (tüm testler mock ApiClient/mock DOM)

## 2. WEB-08F Test Sayısı Düzeltmesi

`WEB_08F_RESULT.md` kabul kriterleri tablosundaki hatalı `1130/1130` ifadesi, gerçek
`npm test` çıktısı (**1127**) ile doğrulanarak `1127/1127` olarak düzeltildi. Rapordaki
diğer tüm sayılar (genel sonuç, test tablosu) zaten 1127'ydi; artık tutarlı.

## 3. Dashboard KPI Tasarımı

`stat-card` bileşenleriyle, izne göre gösterilen KPI kartları:

| Kart | İzin | Hesap |
|------|------|-------|
| Toplam Firma | companies.view | list `total` (archive izni varsa arşiv dahil) |
| Aktif Firma | companies.view | arşivlenmemiş sayısı (archive izni varsa `items` filtresi, yoksa = toplam) |
| Toplam Ziyaret | visits.view | list `total` (aktif) |
| Planlanan / Tamamlanan Ziyaret | visits.view | `countByStatus(items, visitStatus, …)` |
| Toplam Değerlendirme | assessments.view | list `total` |
| Tamamlanan Değerlendirme | assessments.view | status ∈ {completed, approved} |
| Hesaplanmış Özet | assessments.view | taranan özetlerde `calculated=true` sayısı |
| Ortalama Skor | assessments.view | taranan özetlerin ortalama `overallScore`'u (null'lar hariç) |
| En Yaygın Olgunluk | assessments.view | taranan özetlerde en sık `maturityLevel` (Türkçe) |

Özet KPI'ları için değerlendirme başına `getSummary` çağrılır; maliyet **ilk 50 değerlendirme**
(`SUMMARY_SCAN`) ile sınırlanır (bkz. §12). Saf hesap yardımcıları (`computeSummaryStats`,
`countByStatus`, `fmtRatio`, `fmtScore`, `maturityLabel`) `Dashboard.helpers` altında test edilebilir.

## 4. Assessment Overview Tasarımı

"Değerlendirme Özeti" kartı — son 5 değerlendirme tablosu: Firma (ad), Durum (TR), Skor,
Olgunluk (TR), Tamamlanma (`%NN`), "Detaya git" butonu (`#/assessments/:id`). Özet
hesaplanmamışsa skor hücresi **"Henüz hesaplanmadı"**, olgunluk `—` gösterir. Kayıt yoksa
`role="status"` boş durumu: "Henüz değerlendirme kaydı yok."

## 5. Recent Visits Tasarımı

"Son Ziyaretler" kartı — son 5 ziyaret: Firma (ad), Tarih, Durum (TR), "Detay" butonu
(`#/visits/:id`). Kayıt yoksa `role="status"`: "Henüz ziyaret kaydı yok."

## 6. Permission UI Kararları

- Kartlar/bölümler yalnız ilgili izin varsa **oluşturulur** (yoksa hiç render edilmez — "Yetkiniz yok" yazılmaz).
- İlgili izin yoksa o repository'ye **istek atılmaz** (gereksiz çağrı yok; test doğrular).
- Maturity/olgunluk etiketleri assessment-detail ile **aynı** Türkçe eşleme.

| İzin | Gösterilen |
|------|-----------|
| companies.view | Toplam/Aktif Firma |
| visits.view | Ziyaret KPI'ları + Son Ziyaretler |
| assessments.view | Değerlendirme KPI'ları + özet + Değerlendirme Özeti |

Backend yetkisi esas güvenliktir; UI gizleme savunma amaçlıdır.

## 7. DOM Güvenliği

- Tüm veri `textContent` ile yazılır; `innerHTML` yalnız boş string temizliğinde.
- `DATABASE_URL`/`SESSION_SECRET`/`kpyDesktop`/Electron/IPC yok; token storage'a yazılmaz;
  console'a secret yazılmaz; doğrudan `fetch` yok (repository delege).
- API hataları sade Türkçe (`res.error`), stack trace sızmaz.

## 8. Accessibility

- KPI kartları `stat-card`/`stat-label`/`stat-value` semantiği.
- Overview/recent yükleme alanları `aria-busy` (yüklerken true, sonra false).
- API hataları `role="alert"`; boş durumlar `role="status"`.
- "Detay/Detaya git" gerçek `<button type="button">` (klavye erişilebilir).

## 9. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:web-dashboard-reporting` | **53/53** ✅ |
| `npm test` (tümü) | **1180/1180** ✅ (eski 1127 + yeni 53) |

Kapsam: saf yardımcılar (maturity/`%`/skor format, countByStatus, computeSummaryStats —
ortalama/en yaygın/null/boş), KPI kart render + izne göre varlık, değer popülasyonu
(firma toplam/aktif, ziyaret toplam/planlı/tamamlı, değerlendirme toplam/tamamlı, özet
sayısı/ort. skor/olgunluk), overview tablo + "Henüz hesaplanmadı" + boş durum + navigasyon +
firma adı map, recent visits tablo/boş/navigasyon, izin gizleme + istek atmama, API hata
`role=alert` + N/A, güvenlik (DATABASE_URL/SESSION_SECRET/Electron/IPC/token-storage/innerHTML/
fetch), placeholder.

## 10. Manuel Doğrulama Notları

```powershell
npm run migrate
npm run seed:kpy-template   # açık ops adımı, otomatik değil
npm run dev
```

Tarayıcı <http://localhost:3000/> → admin login → Dashboard: firma/ziyaret/değerlendirme KPI
kartları, hesaplanmış değerlendirmede overall skor + Türkçe olgunluk, son ziyaret/değerlendirme
listeleri route'a gider, veri yoksa sade boş durum mesajları. (Ayrıntı: `MANUAL_QA_CHECKLIST.md`.)

## 11. Public Veritabanı Durumu

Tüm dashboard testleri mock ApiClient/mock DOM ile çalışır; DB'ye bağlanmaz. Public şema
kirlenmez. Backend değişmediğinden API testleri (izole `test_*`) aynen korunur.

## 12. Bilinen Sınırlar

- **Frontend aggregation:** KPI'lar list sayfası (`limit=100`) + özet taraması (`SUMMARY_SCAN=50`)
  üzerinden hesaplanır. Büyük veri hacminde bu **backend aggregation endpoint** gerektirir
  (ör. `/api/v1/reports/overview`); şimdilik demo/orta hacim için kabul edilebilir. Ortalama
  skor/olgunluk dağılımı yalnız taranan ilk 50 değerlendirmeyi yansıtır.
- **Keşfedilen mevcut sorun (kapsam dışı, düzeltilmedi):** Gerçek `GET /api/v1/companies`
  yanıtı `items` anahtarıyla döner (`company.service.listCompanies`), ancak
  `companies.view.js` ve WEB-08E firma-adı haritaları (`visits.view`, `assessments.view`,
  form'lar) `res.companies` okur. Bu, gerçek tarayıcıda firma listesinin/dropdown'ların **boş
  görünmesine** yol açar (testler mock `companies` döndürdüğü için yakalanmamış). WEB-09A
  dashboard'u bu sorundan etkilenmemek için `res.items || res.companies` **defansif** okur.
  **Öneri:** WEB-09B'de bu anahtar uyumsuzluğu tek noktadan düzeltilmeli (frontend `items`'a
  hizalanmalı + ilgili mock'lar güncellenmeli).
- Grafik/PDF/AI/dashboard tasarım sistemi yok (kapsam dışı).

## 13. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| WEB-08F test sayısı tutarsızlığı düzeltildi | ✅ (1130→1127) |
| Dashboard KPI kartları eklendi | ✅ (9 kart) |
| Assessment overview eklendi | ✅ |
| Recent visits eklendi | ✅ |
| Maturity Türkçe etiketleniyor | ✅ |
| Summary yok/null durumları düzgün gösteriliyor | ✅ ("Henüz hesaplanmadı"/"Henüz belirlenmedi") |
| Permission UI güvenli (izinsiz kart gizli, istek atılmaz) | ✅ |
| DOM güvenliği korunuyor | ✅ |
| Accessibility temel gereksinimleri korunuyor | ✅ |
| Yeni dashboard testleri geçiyor (53 ≥ 45) | ✅ |
| Eski testler geçiyor | ✅ (1180/1180) |
| Public schema kirlenmiyor | ✅ |
| WEB_09A_RESULT.md + WEB_STATUS.md + WEB_PLAN.md güncellendi | ✅ |

## 14. Sonraki Görev

**WEB-09B:** Dashboard manuel doğrulama, küçük görsel cila ve demo senaryosu hazırlığı —
**ayrıca §12'de keşfedilen `items`/`companies` anahtar uyumsuzluğunun düzeltilmesi önerilir.**
