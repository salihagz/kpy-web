# KPY Web — Pilot v1 Demo Rehberi (AI Destekli Kurumsal Performans Raporu)

Bu rehber, hocaya gösterilecek **5–7 dakikalık** AI rapor demosu içindir. Tamamen **sentetik**
veriyle çalışır; **canlı Claude çağrısı gerektirmez** (mock/önceden hazırlanmış rapor yeterlidir).
Gerçek parola, API anahtarı veya gerçek firma verisi bu belgede **yer almaz**.

---

## 1. Demo öncesi hazırlık

```powershell
cd C:\KPY-Web-System
npm run migrate            # şema (schema_version 9)
npm run seed:kpy-template  # KPY_DEFAULT şablonu (8 boyut / 40 kriter) — idempotent
npm run seed:kpy-open-ended     # 20 açık uçlu soru — idempotent
npm run demo:prepare-kpy-pilot  # DEMO-KPY-001: skor+açık uçlu+uzman analizi+3 rapor (mock; canlı çağrı yok)
npm run pilot:check        # hazırlık denetimi (READY / CONDITIONAL_READY / NOT_READY; secret yazmaz)
npm test                   # (opsiyonel) tüm testler yeşil mi (2458/2458)
npm run dev                # API + statik frontend
```

> **0.3.0-pilot demo akışı (öneri):** Değerlendirme detayında → (1) sayısal skorlar, (2) **Açık Uçlu
> Değerlendirme**, (3) **Kurumsal Performans Derecesi** kartı (5+100 skor, olgunluk, tamamlanma,
> önceki döneme göre değişim), (4) **AI Uzman Analizi**: analiz türü seç + "Uzman Analizini Başlat"
> → 6 ajan adımı + bulgular/çelişkiler/riskler/yol haritası → "Bu Analizden Rapor Oluştur" (25 bölüm,
> uzman onayı bekleyen taslak). Demo verisi mock ile üretilir; canlı Claude için yalnız yerel `.env`
> (`AI_PROVIDER=anthropic` + `AI_API_KEY` + `AI_MODEL`). Admin panelinden tek-tık için:
> `POST /api/v1/admin/demo/prepare-kpy-pilot` (idempotent).

Tarayıcı: <http://localhost:3000/>

### İlk kez: admin hesabı

İlk açılışta bootstrap ekranı gelir; bir **admin** hesabı oluşturun (parolayı burada yazmayın,
kendiniz belirleyin). Demo verisini hazırlayan script bu admin'i sahibi olarak kullanır.

### Sentetik demo verisi (API anahtarı GEREKTİRMEZ)

```powershell
npm run demo:prepare-ai-report
```

Bu komut **yalnız** `DEMO-KPY-001` firmasını ve ona bağlı sentetik veriyi hazırlar (mock AI
sağlayıcı; **canlı Claude çağrısı yok**): 1 firma, 1 tamamlanmış ziyaret, 1 skorlanmış
değerlendirme (8 boyut/40 kriter), özet ve **3 AI rapor sürümü** — v1 (eski/superseded), v2
(onaylı), v3 (uzman tarafından düzenlenmiş, onay bekleyen review). Idempotenttir: tekrar
çalıştırmak duplicate üretmez, başka firmaları etkilemez.

> Admin yoksa script güvenli biçimde atlar ve önce admin oluşturmanızı söyler.

---

## 2. Demo akışı (5–7 dakika)

1. **Firma ve değerlendirme:** `DEMO-KPY-001 — KPY Pilot Üretim A.Ş. (Sentetik)` firmasının
   değerlendirme detay ekranını açın.
2. **Genel skor ve boyut skorları:** Özet bölümünde genel skor, olgunluk ve 8 boyut skoru.
3. **AI rapor bölümü:** "AI Destekli Kurumsal Performans Raporu" başlığı ve karar-desteği açıklaması.
4. **Yönetici özeti:** En son sürümün yönetici özeti.
5. **Güçlü / gelişim alanları:** Kanıt ve skorlarla.
6. **Kıyaslama ve riskler:** Kıyaslama yorumu + risk önem düzeyleri.
7. **Öncelikli aksiyonlar:** Öncelik sırası, vade ve gerekçeler.
8. **Versiyon geçmişi:** Sağdaki geçmişte v1/v2/v3; durum ve güven rozetleri.
9. **Field expert düzenlemesi:** (field_expert rolüyle) "Raporu Düzenle" → bir metin alanını
   güncelle → "Değişiklikleri Kaydet" → "Uzman Tarafından Düzenlendi" rozeti.
10. **Orijinal Claude çıktısı:** "Orijinal Claude Çıktısını Gör" → düzenlenmemiş sürüm → geri dön.
11. **Admin onayı:** (admin rolüyle) review sürümde "Raporu Onayla" → onay diyaloğu → "Onayla ve
    Kilitle" → durum **Onaylandı**, düzenle/onay butonları kalkar (immutable).
12. **Approved / superseded:** Onaylı sürüm ve eski **Eski Sürüm** (superseded) gösterimi;
    onay metadata korunur.
13. **Yazdırılabilir PDF:** Onaylı raporu açın → aksiyon çubuğunda **"Raporu Yazdır / PDF"** →
    yazdırma önizlemesi (kurumsal A4 belge) → **A4** seçin, kenar boşlukları varsayılan/minimum →
    **PDF olarak kaydet**. Navigasyon/butonlar PDF'de görünmez; firma/skor/boyut/AI rapor tek belgede;
    review/approved/superseded durumu belgede açıkça yazar. Örnek dosya adı:
    `KPY_Raporu_DEMO-KPY-001_v2.pdf` (gerçek firma verisi içeren PDF'i repoya/public klasöre koymayın;
    dokümana API anahtarı/secret yazmayın).

Rolleri göstermek için üç kullanıcı hazır olabilir (kullanıcı yönetiminden viewer/field_expert
oluşturun) veya tek admin ile buton görünürlüğünü anlatın.

---

## 3. Ana mesaj

> "Claude raporu otomatik üretir; sistem skor ve boyut tutarlılığını (grounding) kontrol eder;
> yetkili uzman raporu düzenleyip onaylar; bütün sürümler ve denetim geçmişi korunur."

---

## 4. Demo sırasında SÖYLENMEYECEK iddialar

- Model sıfırdan eğitildi.
- Sektörün tamamını temsil ediyor.
- İstatistiksel olarak kesin sonuç veriyor.
- İnsan uzmanın yerine geçiyor.
- Tüm firmalarda hatasız çalışır.

Rapor bir **karar desteği** aracıdır ve **yetkili uzman incelemesi** gerektirir.

---

## 5. Olası hata durumunda geri dönüş (fallback)

- Canlı Claude yerine `npm run demo:prepare-ai-report` ile **önceden hazırlanmış sentetik**
  raporları gösterin.
- Bir istek takılırsa sayfayı **yenileyin**.
- Yanlış sürüm açıldıysa **"En Güncel Sürüme Dön"** butonunu kullanın.
- Ağ/anahtar sorunu olursa demo canlı üretim yapmadan mevcut sürümlerle tamamlanabilir.

---

## 6. Güvenlik notları

- API anahtarı / model adı / prompt **frontend'e gelmez**; tarayıcı doğrudan Anthropic'e istek
  atmaz (yalnız kendi `/api/v1/...` backend'i).
- Konsolda API anahtarı / prompt / tam AI çıktısı / snapshot **loglanmaz**.
- Demo verisi tamamen **sentetik**tir; gerçek firma/kişi verisi kullanılmaz.
