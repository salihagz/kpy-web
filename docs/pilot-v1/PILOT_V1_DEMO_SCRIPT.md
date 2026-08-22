# KPY Intelligence — Pilot v1 Sunum Akışı (5–7 dakika)

Sentetik `DEMO-KPY-001` verisiyle, **canlı Claude çağrısı gerektirmeden** yürütülebilir.
Hazırlık: `npm run demo:prepare-ai-report` → `npm run dev` → <http://localhost:3000/>.

1. **Firma** — "DEMO-KPY-001, KPY Pilot Üretim A.Ş. (Sentetik) firmasının kurumsal performans
   değerlendirmesini açıyorum. Tüm veri sentetiktir."
2. **Assessment** — "Bu değerlendirme KPY_DEFAULT şablonunu, 8 boyut ve 40 kriteri kullanıyor."
3. **Skorlar** — "Genel skor ve olgunluk seviyesi otomatik hesaplandı; her boyutun kendi skoru var."
4. **AI raporu** — "Bu bölümdeki rapor Claude tarafından, skorlar ve kıyaslama verisiyle üretildi;
   bir karar-destek belgesidir, nihai karar verici değildir."
5. **Güçlü / gelişim alanları** — "Her bulgu bir boyuta ve skora dayanır; kanıt cümlesiyle sunulur."
6. **Kıyaslama** — "Aynı şablonla akranlara göre konum yorumlanır; uydurma sektör ortalaması yoktur."
7. **Aksiyonlar** — "Öncelik sırasıyla, kısa/orta vadeli ve gerekçeli aksiyonlar."
8. **Versiyon** — "Sağdaki geçmişte tüm sürümler; her biri durum ve güven rozetiyle korunur."
9. **Uzman düzenleme** — "Yetkili uzman metni düzenleyebilir; skor ve boyut bilgileri korunur,
   değiştirilemez."
10. **Orijinal Claude çıktısı** — "Düzenlemeden bağımsız olarak Claude'un ilk ürettiği çıktı
    saklanır ve görüntülenebilir."
11. **İnsan onayı** — "Admin raporu onaylar; onay sonrası rapor değişmez hâle gelir; eski onaylı
    sürüm 'Eski Sürüm' (superseded) olur."
12. **PDF** — "Onaylı raporu Yazdır / PDF ile A4 kurumsal belge olarak alıyorum; navigasyon ve
    butonlar PDF'de görünmez; onay durumu belgede açıkça yazar."

**Ana mesaj:** "Claude raporu üretir; sistem tutarlılığı denetler; yetkili uzman düzenleyip
onaylar; tüm sürümler ve denetim geçmişi korunur."

**Söylenmeyecekler:** model sıfırdan eğitildi / sektörün tamamını temsil ediyor / istatistiksel
kesinlik / insan uzmanın yerine geçiyor / her firmada hatasız çalışır.
