# KPY Web — Visits/Assessments Manuel Tarayıcı Doğrulama Checklist'i (WEB-08F)

Bu checklist, WEB-08E frontend'inin gerçek bir dev ortamında + gerçek PostgreSQL +
KPY_DEFAULT seed ile uçtan uca doğrulanması içindir. **Otomatik çalışmaz**; kullanıcı
tarafından manuel yürütülür.

## Dev ortamını başlatma

```powershell
cd C:\KPY-Web-System
npm run migrate
npm run seed:kpy-template   # AÇIK ops adımı — otomatik çalıştırılmaz, idempotenttir
npm run dev
```

Tarayıcı: <http://localhost:3000/>

> Not: `seed:kpy-template` yalnız KPY_DEFAULT şablonunu (8 boyut / 40 kriter) ekler; firma/
> ziyaret/değerlendirme **test verisi eklemez**. Manuel doğrulamada oluşturduğunuz kayıtlar
> public DB'de kalır.

---

## Hazırlık
- [ ] 1. `npm run migrate` başarıyla çalıştı (schema_version = 6).
- [ ] 2. `npm run seed:kpy-template` çalıştı ("KPY_DEFAULT" tohumlandı).
- [ ] 3. Dev server açıldı, `/` yükleniyor.
- [ ] 4. Admin login oldu.
- [ ] 5. DevTools Console'da secret/token/password görünmüyor.

## Firma
- [ ] 6. Firma oluştur (Firmalar → Firma Ekle).
- [ ] 7. Firma detayına gir.
- [ ] 8. Firma listede görünüyor.

## Ziyaret
- [ ] 9. Sidebar'da "Ziyaretler" menüsü görünüyor.
- [ ] 10. Yeni ziyaret oluştur.
- [ ] 11. Firma seçimi (dropdown) çalışıyor.
- [ ] 12. Ziyaret tarihi `YYYY-MM-DD` olarak gönderiliyor (Network sekmesinden doğrula).
- [ ] 13. Ziyaret listede görünüyor.
- [ ] 14. Ziyaret detayına gir.
- [ ] 15. Ziyaret düzenle.
- [ ] 16. Ziyaret arşivle.
- [ ] 17. Arşivli satır görsel olarak farklı (row-inactive + "Arşivlendi" rozeti).
- [ ] 18. Geri al (restore) çalışıyor.

## Değerlendirme
- [ ] 19. Sidebar'da "Değerlendirmeler" menüsü görünüyor.
- [ ] 20. Yeni değerlendirme oluştur.
- [ ] 21. Firma seçimi çalışıyor.
- [ ] 22. Şablon seçimi "KPY … v1" (KPY_DEFAULT) gösteriyor.
- [ ] 23. Ziyaret opsiyonel — boş bırakılabiliyor veya UUID girilebiliyor.
- [ ] 24. Değerlendirme listede görünüyor.
- [ ] 25. Değerlendirme detayına gir.
- [ ] 26. Değerlendirme düzenle (durum/notlar).
- [ ] 27. Değerlendirme arşivle / geri al.

## Skor girişi
- [ ] 28. Boyutlar (A–H) listeleniyor.
- [ ] 29. Her boyutun kriterleri listeleniyor.
- [ ] 30. 1–5 skor seçimi ("Puan seç" placeholder) çalışıyor.
- [ ] 31. Skor "Kaydet" çalışıyor ("Kaydedildi" mesajı).
- [ ] 32. Skor "Temizle" çalışıyor.
- [ ] 33. Boyut başlığında "n/m kriter puanlandı" ilerlemesi güncelleniyor.
- [ ] 34. Viewer rolünde skor inputları disabled.
- [ ] 35. Field expert / admin skor girebiliyor.
- [ ] 36. Arşivli değerlendirmede tüm inputlar disabled + salt-okunur notu.

## Summary
- [ ] 37. Özet yoksa "Henüz özet hesaplanmadı…" mesajı görünüyor.
- [ ] 38. "Özeti Hesapla" butonu çalışıyor (işlem sırasında disabled/aria-busy).
- [ ] 39. Genel skor görünüyor.
- [ ] 40. Olgunluk seviyesi Türkçe (Başlangıç/Gelişen/Yönetilen/Optimize/Lider).
- [ ] 41. Boyut skoru tablosu görünüyor.
- [ ] 42. Tamamlanma oranı `%NN` formatında.
- [ ] 43. Hiç skor yoksa "Hesaplanacak yeterli skor yok." + olgunluk "Henüz belirlenmedi".
- [ ] 44. Skor değiştirip tekrar hesaplayınca özet güncelleniyor; duplicate satır oluşmuyor.

## Güvenlik
- [ ] 45. Viewer create/edit/calculate butonlarını görmüyor.
- [ ] 46. Yetkisiz API çağrıları backend'de 403 dönüyor (viewer POST /calculate-summary).
- [ ] 47. Unsafe isteklerde `X-CSRF-Token` header'ı gidiyor (Network sekmesi).
- [ ] 48. Token localStorage/sessionStorage'a yazılmıyor (Application sekmesi).
- [ ] 49. Hata mesajlarında stack trace / DATABASE_URL / SESSION_SECRET yok.
- [ ] 50. Logout sonrası state temizleniyor, login'e yönleniyor.

## Demo akışı son kontrol listesi (WEB-09C — bkz. `DEMO_SCENARIO.md`)
- [ ] npm run migrate çalıştı
- [ ] npm run seed:kpy-template çalıştı
- [ ] npm run dev çalıştı
- [ ] Admin login oldu
- [ ] Demo firma oluşturuldu
- [ ] Demo ziyaret oluşturuldu
- [ ] Demo değerlendirme oluşturuldu
- [ ] En az 8 kriter skoru girildi
- [ ] Summary hesaplandı
- [ ] Overall score göründü
- [ ] Maturity level Türkçe göründü
- [ ] Dashboard KPI kartları güncellendi
- [ ] Assessment overview'da demo değerlendirme göründü
- [ ] Recent visits'te demo ziyaret göründü
- [ ] Dashboard'dan detay route'ları çalıştı
- [ ] Logout/login çalıştı
- [ ] Console'da secret/token/password görünmedi
