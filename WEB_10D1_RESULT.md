# WEB-10D1 — Yazdırılabilir Kurumsal Performans Raporu ve Tarayıcıdan PDF Çıktısı

## 1. Genel Sonuç

Seçili AI kurumsal performans raporu artık **ayrı, yazdırılabilir bir belge görünümünde** açılıyor ve
tarayıcının **Dosya → Yazdır → PDF olarak kaydet** akışıyla A4 PDF olarak alınabiliyor. Belge; firma,
değerlendirme, genel/boyut skorları ve AI raporun tüm önemli bölümlerini tek belgede toplar; uzman
düzenlemesi ve insan onayı bilgisini gösterir; navigasyon/form/buton gibi teknik UI'ı yazdırmadan çıkarır.

Bu aşamada **sunucu-taraflı PDF/Puppeteer/Playwright yok**, PDF backend'de saklanmaz, yeni migration/endpoint
**yok**, canlı Anthropic çağrısı **yok**, e-posta/Word/e-imza **yok**. `npm test` **TAMAMEN YEŞİL —
2179/2179** (baseline 2076 + 103 yeni; 0 fail, 0 skip).

## 2. Ön Analiz ve Mimari Karar

- **Router:** hash router prefix-walk yapıyor; ayrı bir `print` route'u kaydına gerek yok — mevcut
  `assessments` route handler'ı genişletildi (`assessments/:aid/ai-reports/:rid/print`).
- **Karar: ayrı SPA route** (aynı sayfa yerine). Print CSS daha kontrollü; seçili sürüm doğrudan açılır;
  ana ekran butonları karışmaz; kullanıcı yanlış sürümü yazdırmaz; tarayıcı geri butonu çalışır.
- **Render:** print view `#app`'e **doğrudan** render edilir (login/bootstrap gibi) → shell/nav DOM'da
  yoktur; bu, en temiz A4 izolasyonudur. Print CSS ayrıca shell/nav/toolbar/button/form/dialog'u gizler.
- **Veri:** yalnız mevcut endpoint'ler; **snapshot istenmez**. Kıyaslama örnek sayısı istemcide güvenli
  değil → bilinen sınır olarak raporlanır (belgeye basılmaz).

## 3. Print Route

`#/assessments/:assessmentId/ai-reports/:reportId/print`. `main.js` `assessments` handler'ı: `parts[2] ===
'ai-reports' && parts[4] === 'print'` ise `V.AssessmentAiReportPrint.render(parts[1], parts[3])`; aksi halde
mevcut detay/list davranışı korunur (guard'lı, mevcut ekran bozulmaz). Yeni view
`assessment-ai-report-print.view.js` + index.html script/CSS kaydı.

## 4. Veri Yükleme

Print view paralel yükler: `AssessmentsRepository.get` (assessment), `AiReportRepository.getById` (rapor) →
doğrula → `CompaniesRepository.get` (firma) + `AssessmentsRepository.getSummary` (genel + boyut skorları).
Rapor↔assessment eşleşmesi backend'de zorlanır; başka assessment'a ait reportId → getById 404 → güvenli
"Yazdırılacak rapor bulunamadı." Input/comparison snapshot **istenmez/açılmaz**. Rapor detayından
version/status/provider/confidenceLevel/output/originalOutput/hasEditedOutput/generatedAt/approvedAt vb.
kullanılır; teknik UUID (generatedBy/approvedBy salt UUID ise) belgeye **basılmaz**.

## 5. Yazdır Butonu

AI report view aksiyon çubuğuna `Raporu Yazdır / PDF` eklendi: yalnız `selectedReport` varsa, status
∈ {review, approved, superseded} ise ve `assessments.view` izni varsa görünür (failed/generating'de yok).
Buton **seçili sürümün** (effective) print route'una gider; otomatik latest'e geçmez (eski sürüm seçiliyse o
yazdırılır). Orijinal Claude çıktısı görünümünde ana buton yine effective raporu yazdırır; ayrı "orijinal
PDF" seçeneği eklenmedi (pilot tercihi) — `hasEditedOutput` bilgisi print belgesinde gösterilir.

## 6. Belge Üst Bilgisi

Başlık **KPY Intelligence** + alt başlık **AI Destekli Kurumsal Performans Değerlendirme Raporu**; meta:
firma adı/kodu, sektör, alt sektör, şehir, değerlendirme tarihi, rapor sürümü, durum, güven seviyesi,
sağlayıcı (Claude/Demo Motoru), oluşturulma, onay tarihi, uzman düzenlemesi (Var/Yok); isim varsa
oluşturan/onaylayan. Tek `<h1>`; bölümler `<h2>`.

## 7. Skor ve Boyut Özeti

Yönetici skor özeti: genel skor (max 1 ondalık), olgunluk (Türkçe), kriter tamamlanma (%), boyut tamamlanma;
null → "Veri Yok", NaN/Infinity → "Veri Yok". Boyut skorları erişilebilir `<table>` (`<caption>` + `<th
scope>`): boyut adı/kod/skor(1 ondalık)/tamamlanma. Karmaşık grafik kütüphanesi eklenmedi; skorlar metinle.

## 8. AI Rapor Bölümleri

Effective output'tan 10 bölüm (textContent): Yönetici Özeti, Güçlü/Gelişim Alanları (title/dimensionCode/
score/evidence), Riskler (severity Türkçe), Öncelikli Aksiyonlar (priority sırası + timeframe Türkçe +
rationale + relatedDimensionCodes), Kıyaslama Yorumu, Kısa/Orta Vadeli Yol Haritası (order sırası), Veri
Kalitesi Uyarıları (gizlenmez), AI ve İnsan Onayı Açıklaması (disclaimer, sonda).

## 9. Onay / Superseded İşaretleri

Belge üstünde metinli uyarı (yalnız renk değil): review → "Bu rapor henüz yetkili uzman tarafından
onaylanmamıştır."; approved → "…onaylanmıştır."; superseded → "…geçmiş bir sürümdür. Yerine daha yeni bir
onaylı rapor bulunmaktadır." Print'te kenarlık + metin (arka plana bağlı anlam yok).

## 10. Print CSS

Yeni `assets/css/ai-report-print.css` (index.html'de bağlı). Ekran: ortalanmış beyaz belge önizleme, mevcut
renk değişkenleri. `@media print`: `@page size:A4 margin`, shell/nav/sidebar/toolbar/button/form/dialog
`display:none`, belge gölgesi/kenarlık kaldır, metin siyah, `thead{display:table-header-group}`, `tr` ve
kartlar `break-inside:avoid`, `h2` sonrası kırılma engeli, `overflow-wrap:anywhere`, doc/table `width:100%
overflow:visible` (sabit-genişlik taşma yok). Yeni renk sistemi tanımlanmadı (`:root` yok).

## 11. XSS ve Veri Güvenliği

Print view yalnız `createElement`/`textContent`; `innerHTML`/`document.write`/`insertAdjacentHTML`/markdown
**yok**. `<script>`/`<img onerror>` metinleri literal kalır (testlerle doğrulandı). API key/prompt/snapshot/
ham sağlayıcı çıktısı DOM'a girmez; route id'leri `encode`/`decode` güvenli; `console.log` yok; doğrudan
Anthropic isteği yok.

## 12. Accessibility

Belge `<main role="document">`, tek `<h1>`, bölümler `<h2>`, tablo `<caption>` + `<th scope>`, butonlar
gerçek `button`, geri dönüş gerçek button + hata durumunda `href` link, loading `aria-live=polite`, hata
`role=alert`, durum/skor metinle (yalnız renk/progress değil), odak belge başlığına (`tabindex=-1`)
taşınabilir, print toolbar klavye ile kullanılabilir.

## 13. Responsive Önizleme

Ekran önizleme responsive: `@media screen (max-width:768px)` meta 2 sütun + padding, `(max-width:420px)`
tek sütun + toolbar. Uzun metin/kod kırılır, yatay scroll yok; tablo gerekirse `overflow-x` container. PDF
çıktısı A4 genişliğini korur.

## 14. Test Sonuçları

| Dosya | Test |
|-------|------|
| `apps/web/tests/assessment-ai-report-print.view.test.js` | 87 (route/veri R1–R12 + view 13–85) |
| `apps/web/tests/assessment-ai-report-print-css.test.js` | 16 |
| **Bu aşamada yeni** | **103** |

Komutlar (hepsi yeşil): `npm run test:assessment-ai-report-print-view`,
`npm run test:assessment-ai-report-print-css`, `npm run test:ai-report-web-repository`,
`npm run test:assessment-ai-report-view`, `npm run test:assessment-ai-report-edit-approve`,
`npm run test:assessment-ai-report-browser-qa`, `npm test`. `npm test`: **2179/2179 YEŞİL** (2076 + 103).
Testlerde `window.print` mock'landı; gerçek yazıcı/PDF üretimi, canlı Anthropic çağrısı, gerçek API key,
public DB yazımı **yok**.

## 15. Manuel Print/PDF QA

**Dürüst durum:** Bu ortamda **interaktif gerçek Chrome bulunmadığından** gerçek print preview / PDF
kaydetme / Türkçe karakter / sayfa sayısı **kontrol edilemedi**. Kapsanan davranışlar **otomatik testle
doğrulandı**: doğru assessment/rapor sürümü yükleme, belge başlığı/meta, onay durumu işaretleri, boyut
tablosu, tüm bölümler, `window.print` çağrısı (otomatik değil), failed/generating engeli, XSS inertliği,
snapshot/secret sızmazlığı, print CSS kuralları (@page A4, nav/button gizleme, break-inside, thead-group).
Pilot öncesi gerçek Chrome'da bir print/PDF turu (checklist ile) önerilir. Kontrol edilmemiş madde
"başarılı" olarak işaretlenmedi.

## 16. Demo Rehberi Güncellemesi

`PILOT_DEMO_GUIDE.md`'ye PDF adımı eklendi (approved raporu aç → Yazdır/PDF → A4 → PDF kaydet; örnek dosya
adı `KPY_Raporu_DEMO-KPY-001_v2.pdf`; gerçek firma PDF'ini public'e koymama, secret yazmama notları).

## 17. Public DB Durumu

Yeni migration/endpoint YOK; backend değişmedi; public KPY seed kirletilmedi. Yalnız frontend (print view +
print CSS) + testler + iki package script'i eklendi.

## 18. Bilinen Sınırlar

- Interaktif gerçek tarayıcı yok → gerçek print preview/PDF görsel doğrulaması manuel bir turda yapılmalı
  (checklist hazır). Otomatik testler davranış/CSS-kuralı düzeyinde kapsar.
- Kıyaslama örnek sayısı istemcide güvenli olmadığından belgeye basılmaz (bilinen sınır).
- Server-side PDF/sabit sayfa numarası yok; tarayıcının kendi header/footer'ına güvenilmez (belge sonunda
  tek footer).
- Orijinal Claude çıktısı için ayrı PDF seçeneği yok (pilot tercihi); `hasEditedOutput` belgede gösterilir.

## 19. Kabul Kriterleri

- [x] Seçili AI raporu için print route hazır (ayrı hash route + guard'lı handler).
- [x] "Raporu Yazdır / PDF" butonu çalışıyor; effective (seçili sürüm) raporu yazdırır.
- [x] Firma ve assessment üst bilgileri, genel skor ve boyut skorları belgede.
- [x] AI raporun tüm önemli bölümleri belgede; review/approved/superseded durumu açıkça işaretli; onay bilgisi var.
- [x] Navigasyon ve butonlar print'te gizli; A4 print CSS hazır.
- [x] AI metni güvenli `textContent` ile render; API key/prompt/snapshot belgeye girmiyor.
- [x] 103 yeni test (≥85); yeni ve eski (2076) testler geçiyor → 2179/2179.
- [x] Testlerde canlı Anthropic çağrısı yok; public DB kirlenmedi; `window.print` mock.
- [x] `PILOT_DEMO_GUIDE.md` PDF adımıyla güncellendi.
- [x] `WEB_10D1_RESULT.md` oluşturuldu; `WEB_STATUS.md` ve `WEB_PLAN.md` güncellendi.

## 20. Sonraki Görev

**WEB-10D2** — Pilot v1 son tarayıcı QA, demo provası, güvenlik kontrolü ve teslim paketi.
