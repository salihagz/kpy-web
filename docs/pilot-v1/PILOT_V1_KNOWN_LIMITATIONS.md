# KPY Intelligence — Pilot v1 Bilinen Sınırlamalar

Aşağıdakiler pilot v1'de **bilinçli olarak** kapsam dışıdır veya sınırlıdır. Dürüstçe belirtilir.

- **Sektör benchmark'ı yok.** Kıyaslama yalnız aynı şablonla yapılan mevcut değerlendirmelere dayanır.
- **Percentile yok.** Yüzdelik dilim / persentil hesaplanmaz veya iddia edilmez.
- **Küçük örneklem.** Kıyaslama örneklemi küçükse rapor bunu veri kalitesi uyarısı olarak belirtir;
  kıyaslama örnek sayısı istemci belgesine (PDF) basılmaz (veri gizliliği).
- **Model sıfırdan eğitilmedi.** Claude genel amaçlı bir modeldir; KPY için özel eğitim yapılmadı.
- **RAG yok.** Harici belge getirme / vektör arama yoktur.
- **Server-side PDF yok.** PDF, tarayıcının Yazdır → PDF akışıyla alınır; sunucuda üretilip saklanmaz.
- **Mobil gerçek cihaz QA sınırlı.** Responsive kurallar var; gerçek cihaz turu önerilir.
- **Gerçek Chrome print turu gerekli.** Print/PDF görsel doğrulaması (A4, Türkçe karakter, sayfa
  bölünmesi) gerçek tarayıcıda yapılmalı; otomatik testler yapı/CSS-kuralı düzeyinde kapsar.
- **Windows/Node UV_HANDLE_CLOSING.** Canlı Claude çağrısı sonrası süreç kapanışında görülebilen bir
  libuv kapanış artefaktıdır; üretilen rapora veya doğrulamalara etkisi yoktur.
- **Rapor öğesi ekleme/silme yok.** İlk pilotta mevcut güçlü/gelişim/risk/aksiyon/roadmap öğeleri
  düzenlenir; yeni öğe eklenmez veya silinmez.
- **İnsan onayı zorunlu.** Rapor bir karar-destek aracıdır; yetkili uzman incelemesi/onayı gerektirir.
- **Ticari production hardening tamamlanmadı.** Pilot amaçlıdır; production/commercial release değildir.

## 0.3.0-pilot yapılmayanlar (dürüst)

- **Masaüstü-benzeri arayüz yenilemesi yapılmadı (§2).** Yeni özellikler (çift skor, AI uzman analizi)
  mevcut assessment detay ekranına entegre edildi; sol sabit menü yeniden yapısı, 6-sekme düzeni ve
  ana panel KPI yeniden tasarımı bu teslimde YOK.
- **25 bölümlü uzman raporunun ayrı frontend görünümü + A4 print/PDF yapılmadı (§10/§11).** Rapor
  backend'de üretilir/saklanır ('2.0'), analiz sonucu uzman analizi ekranında bölüm bölüm gösterilir;
  ayrı yazdırılabilir 25-bölüm sayfası eklenmedi.
- **Çok-ajanlı analiz "6 ayrı canlı çağrı" DEĞİLDİR.** Maliyet politikası gereği mantıksal 6 ajan tek
  sentez çağrısıyla üretilir (quick=1, detailed≤3 tavan); mock tamamen offline'dır.
- **Canlı Claude uzman analizi bu ortamda çalıştırılmadı.** Sağlayıcı soyutlaması hazırdır; gerçek
  çağrı yalnız yerel `.env` yapılandırmasıyla ve backend'de yapılır.
