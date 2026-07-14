# KPY Web — Uçtan Uca Demo Senaryosu (WEB-09C)

Bu senaryo, gerçek dev ortamında + gerçek PostgreSQL + KPY_DEFAULT seed ile tam bir
firma→ziyaret→değerlendirme→skor→özet→dashboard akışını manuel yürütmek içindir.
**Otomatik çalışmaz**; demo verisi public DB'ye otomatik eklenmez — kullanıcı elle oluşturur.

## Ortamı başlat

```powershell
cd C:\KPY-Web-System
npm run migrate
npm run seed:kpy-template   # AÇIK ops adımı — otomatik değil, idempotent (tekrar çalıştırılabilir)
npm run dev
```

Tarayıcı: <http://localhost:3000/>

> Not: `seed:kpy-template` yalnız KPY_DEFAULT şablonunu (8 boyut / 40 kriter) ekler; firma/
> ziyaret/değerlendirme verisi eklemez. Secret/token/DATABASE_URL bu belgeye yazılmaz.

## Minimum demo veri seti

### Firma

```text
Firma adı     : Demo Dijital Üretim A.Ş.
Firma kodu    : DEMO001
Sektör        : Üretim
Alt sektör    : Otomasyon
Çalışan sayısı: 150
Sahiplik türü : Özel (private)
Ülke          : Türkiye
Şehir         : İstanbul
Web sitesi    : https://example.com
Not           : Demo değerlendirme firması
```

### Ziyaret

```text
Firma         : Demo Dijital Üretim A.Ş.
Ziyaret tarihi: Bugünün tarihi (YYYY-MM-DD)
Ziyaret türü  : Yerinde (onsite)     # geçerli türler: onsite, remote, hybrid, follow_up
Ziyaret durumu: Tamamlandı (completed)  # geçerli durumlar: planned, in_progress, completed, cancelled
Not           : Demo saha ziyareti
```

> Not: Sistemdeki geçerli ziyaret türleri **onsite / remote / hybrid / follow_up**, geçerli
> durumlar **planned / in_progress / completed / cancelled**'dır. (`field_visit` gibi değerler
> geçersizdir.)

### Değerlendirme

```text
Firma  : Demo Dijital Üretim A.Ş.
Şablon : KPY_DEFAULT v1
Durum  : Devam Ediyor (in_progress)  # ya da Tamamlandı (completed)
Not    : Demo KPY değerlendirmesi
```

### Skor örneği (kısmi completion kabul edilebilir)

40 kriterin tamamını doldurmak zorunlu değildir. Demo için **her 8 boyuttan en az 1 kriter**
puanlayın (daha anlamlı dashboard için):

```text
Boyut A: 3
Boyut B: 4
Boyut C: 4
Boyut D: 5
Boyut E: 3
Boyut F: 4
Boyut G: 2
Boyut H: 5
```

- Tam completion (%100) göstermek istenirse 40 kriterin tamamı puanlanmalıdır.
- Kısmi puanlamada **completion ratio'nun düşük görünmesi normaldir** (ör. boyut başına 1/5 → %20).

## Adımlar (uçtan uca)

1. **Admin login** — bootstrap ile ilk admin oluştur veya mevcut admin ile giriş yap.
2. **KPY seed kontrolü** — `npm run seed:kpy-template` çalıştığından emin ol (aksi halde
   değerlendirme formunda şablon dropdown'ı seed mesajı gösterir).
3. **Firma oluştur** — Firmalar → "Firma Ekle" → yukarıdaki demo firma → kaydet. Liste **dolu**
   görünmeli (WEB-09B `items` düzeltmesi).
4. **Firma detayını aç** — listeden firmaya tıkla.
5. **Ziyaret oluştur** — Ziyaretler → "Yeni Ziyaret" → firma dropdown **dolu** → tarih + tür +
   durum → kaydet.
6. **Ziyaret detayını aç** — listeden ziyarete tıkla.
7. **Değerlendirme oluştur** — Değerlendirmeler → "Yeni Değerlendirme" → firma + şablon
   (KPY … v1) → (opsiyonel ziyaret) → kaydet.
8. **Değerlendirme detayını aç** — listeden değerlendirmeye tıkla.
9. **Kriter skorlarını gir** — Skor Girişi → her boyuttan ≥1 kriter → 1–5 seç → "Kaydet";
   boyut başlığında "n/m kriter puanlandı" güncellenir.
10. **Özeti hesapla** — Özet bölümünde "Özeti Hesapla" (işlem sırasında buton disabled/aria-busy).
11. **Overall score + maturity gör** — genel skor (max 1 ondalık) + Türkçe olgunluk + boyut
    tablosu + tamamlanma (%NN).
12. **Dashboard'a dön** — sol menü → Dashboard.
13. **KPI kartlarını kontrol et** — firma/ziyaret/değerlendirme sayıları, hesaplanmış özet,
    ortalama skor, en yaygın olgunluk.
14. **Assessment overview** — "Değerlendirme Özeti"nde demo değerlendirme; skor + Türkçe olgunluk.
15. **Recent visits → ziyaret** — "Son Ziyaretler" → "Detay" → ziyaret detayı açılır.
16. **Overview → değerlendirme** — "Değerlendirme Özeti" → "Detaya git" → değerlendirme detayı.
17. **Logout** — Çıkış yap.
18. **Tekrar login** — dashboard verileri yeniden yüklenir, state temizlenmiş olur.

## Beklenen sonuç

- Firma listesi ve tüm firma dropdown'ları **dolu** (WEB-09B `items` düzeltmesi).
- Dashboard KPI'ları oluşturulan verilerle tutarlı.
- Olgunluk seviyeleri Türkçe (Başlangıç/Gelişen/Yönetilen/Optimize/Lider).
- Overall skor en fazla 1 ondalık; tamamlanma `%NN`.
- Boş durumlar ve hata mesajları sade Türkçe.

## Son demo kontrol listesi

```text
[ ] npm run migrate çalıştı
[ ] npm run seed:kpy-template çalıştı
[ ] npm run dev çalıştı
[ ] Admin login oldu
[ ] Demo firma oluşturuldu
[ ] Demo ziyaret oluşturuldu
[ ] Demo değerlendirme oluşturuldu
[ ] En az 8 kriter skoru girildi
[ ] Summary hesaplandı
[ ] Overall score göründü
[ ] Maturity level Türkçe göründü
[ ] Dashboard KPI kartları güncellendi
[ ] Assessment overview'da demo değerlendirme göründü
[ ] Recent visits'te demo ziyaret göründü
[ ] Dashboard'dan detay route'ları çalıştı
[ ] Logout/login çalıştı
[ ] Console'da secret/token/password görünmedi
```
