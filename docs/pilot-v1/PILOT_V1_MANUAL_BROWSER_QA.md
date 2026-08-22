# KPY Intelligence — Pilot v1 Gerçek Chrome Manuel QA

Bu kontrol **gerçek tarayıcıda kullanıcı tarafından** yapılır. Otomatik test sonucuyla manuel
sonucu **karıştırmayın**. Her satır: `PASS` / `FAIL` / `NOT TESTED` / `N/A` + Not.

## Başlangıç

- [ ] `npm run pilot:check` çalıştı (overall: READY / CONDITIONAL_READY) — Not: ____
- [ ] `npm run dev` çalıştı; <http://localhost:3000/> açıldı — ____
- [ ] Chrome DevTools **Console** açık — ____
- [ ] Chrome DevTools **Network** açık — ____

## Genişlikler (yatay scroll yok, taşma yok)

- [ ] 1440 px — ____
- [ ] 1024 px — ____
- [ ] 768 px — ____
- [ ] 390 px — ____

## Roller (buton görünürlüğü)

- [ ] viewer: generate/edit/approve yok — ____
- [ ] field_expert: generate + edit; approve yok — ____
- [ ] admin: generate + edit + approve — ____

## Durumlar

- [ ] empty (rapor yok) — ____
- [ ] generating — ____
- [ ] review — ____
- [ ] edited review — ____
- [ ] approved — ____
- [ ] superseded — ____
- [ ] failed (ham hata görünmez) — ____

## Akış

- [ ] generate (uzun işlem mesajı; ikinci istek engeli) — ____
- [ ] edit (score/dimension readonly; kaydet; hata formu korur) — ____
- [ ] original toggle — ____
- [ ] approve (dialog; Escape; odak dönüşü; onay sonrası immutable) — ____
- [ ] version history (yeni→eski; seçim; eski sürüm notu) — ____
- [ ] print route açılıyor (doğru sürüm) — ____
- [ ] PDF preview (A4) — ____
- [ ] PDF save (dosya açılıyor) — ____

## Güvenlik

- [ ] Console'da API key yok — ____
- [ ] Console'da prompt yok — ____
- [ ] Console'da tam AI output / snapshot yok — ____
- [ ] Network'te doğrudan Anthropic isteği yok (yalnız /api/v1) — ____
- [ ] Console error yok — ____
- [ ] Unhandled promise rejection yok — ____

## Print / PDF

- [ ] A4 seçili — ____
- [ ] Toolbar / navigasyon / butonlar PDF'de gizli — ____
- [ ] Türkçe karakterler düzgün — ____
- [ ] Boyut tablosu taşmıyor, satır ortadan bölünmüyor — ____
- [ ] Uzun metin sayfa dışına çıkmıyor — ____
- [ ] Onay durumu (review/approved/superseded) belgede açık — ____
- [ ] PDF dosyası açılabiliyor — ____

**Sonuç:** ____________________  ·  **Genel manuel değerlendirme:** PASS / CONDITIONAL / FAIL
