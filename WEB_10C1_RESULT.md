# WEB-10C1 — AI Raporu Oluşturma, Görüntüleme ve Versiyon Geçmişi Arayüzü

## 1. Genel Sonuç

Assessment detay ekranına, mevcut altı backend endpoint'i üzerine oturan **salt görüntüleme + oluşturma +
versiyon geçmişi** arayüzü eklendi. Kullanıcılar; AI raporu oluşturabiliyor, en son raporu görüntüleyebiliyor,
sürümleri listeleyip eski bir sürümü seçebiliyor, durum/güven seviyesini görebiliyor ve Claude üretim hatalarını
**güvenli** biçimde görebiliyor. Bu aşamada **düzenleme, onay ve PDF YOK** (WEB-10C2'ye bırakıldı); backend
endpoint'i, migration veya API key/model seçimi frontend'e **eklenmedi**; frontend'den doğrudan Anthropic
çağrısı **yapılmıyor**.

`npm test` **TAMAMEN YEŞİL — 1887/1887** (baseline 1797 + 90 yeni; 0 fail, 0 skip). Yeni: repository 16 +
view 74 test. Public DB kirletilmedi; testlerde canlı Anthropic/backend çağrısı yok.

## 2. Ön Analiz

1. **Assessment detay ekranı:** `apps/web/public/assets/js/views/assessment-detail.view.js` (IIFE,
   `window.KPYApp.views.AssessmentDetail`). AI bölümü Özet'ten sonra **guard'lı** bir `mount` çağrısıyla eklendi.
2. **Repository/API client:** IIFE → `window.KPYApp.XRepository`; `api().get/post/put/del` (core/api-client.js).
   CSRF, 30 sn timeout ve `{ok,error}` zarfı **merkezî** ApiClient'te. Yeni repo aynı desene uyar.
3. **Rol/permission:** `window.KPYApp.State.get('permissions')` (main.js `/me` yanıtından). Generate için
   `assessments.edit`.
4. **Entegrasyon:** Ayrı modül `views/assessment-ai-report.view.js` (`AssessmentAiReport.mount(container, a)`);
   detay ekranı kapsayıcı yaratıp guard'lı çağırır → modül yoksa mevcut ekran bozulmaz.
5. **Loading/error/empty:** mevcut `card`/`alert alert-danger|info|warning`/`badge-*`/`btn btn-*`/`aria-busy`
   desenleri kullanıldı.
6. **Versiyon geçmişi:** `list` (version DESC) kaynak; en yeni üstte; seçim `getById` ile yalnız içerik panelini
   günceller; "En Güncel Sürüme Dön" `getLatest`.
7. **Zararlı metin:** yalnız `textContent`/`createElement`; iç-HTML/bitişik-HTML/şablon-HTML/markdown YOK;
   temizlik `firstChild`+`removeChild`.
8. **Test sayısı:** 90 (repository 16 + view 74) ≥ 80 hedefi.

## 3. Repository / API Entegrasyonu

`apps/web/public/assets/js/repositories/ai-report.repository.js` → `window.KPYApp.AiReportRepository`:

- `generate(assessmentId)` → `POST /assessments/:id/ai-reports`, gövde **yalnız** `{provider:'anthropic',
  promptVersion:'kpy-report-v1'}`. apiKey / modelName / timeout / maxTokens / systemPrompt / input & comparison
  snapshot / generatedBy / approvedBy / status / version **gönderilmez**.
- `list(assessmentId, {limit, offset})` → `GET /assessments/:id/ai-reports?limit=&offset=`.
- `getLatest(assessmentId)` → `GET .../latest`. 404 kodu (`AI_REPORT_NOT_FOUND`) **yutulmaz**; çağıran taraf
  boş-durum olarak yorumlar.
- `getById(assessmentId, reportId)` → `GET .../:reportId`. URL parçaları `encodeURIComponent`.
- edit/approve **eklenmedi** (WEB-10C2). CSRF/timeout **merkezî** ApiClient'te; repo kendi `fetch`/XHR açmaz,
  `console` kullanmaz.

## 4. Assessment Detail Entegrasyonu

`assessment-detail.view.js` içinde Özet bölümünden sonra `#assessment-ai-report-host` kapsayıcısı oluşturulur ve
`window.KPYApp.views.AssessmentAiReport.mount(...)` **guard'lı** çağrılır (`typeof …mount === 'function'`). Modül
yüklenmezse mevcut ekran değişmeden çalışır (regresyon güvencesi). index.html'e iki `defer` script eklendi.

## 5. Generate Akışı

- İzin `assessments.edit` (+ arşivli değil) → `#ai-report-generate-btn`. Etiket: rapor yoksa
  "Claude ile AI Raporu Oluştur", varsa "Yeni Rapor Sürümü Oluştur".
- Butona basınca **onay** paneli (`#ai-report-confirm`): "Mevcut değerlendirme skorları kullanılarak yeni bir AI
  raporu oluşturulacaktır. Devam edilsin mi?" → Evet/İptal.
- Onaylayınca: buton `disabled` + `aria-busy`, "AI raporu oluşturuluyor…" (`aria-live=polite`); `generating`
  bayrağı **çift gönderimi engeller** (tek istek). Frontend timeout uydurulmadı; ApiClient standardı (30 sn).
- Başarı: yeni sürüm seçilir, liste yeniden yüklenir (seçim korunur), "Yeni AI rapor sürümü oluşturuldu."
  mesajı, odak rapor başlığına taşınır.

## 6. Empty / Loading / Error Durumları

- **Empty:** rapor yok → `#ai-report-empty` "Henüz AI raporu oluşturulmamış"; yetkiliye generate butonu,
  yetkisize "Rapor oluşturma yetkiniz bulunmuyor…".
- **Loading:** liste `#ai-report-list-loading` ve detay `#ai-report-detail-loading` (`aria-live=polite`).
- **Error:** üst `#ai-report-error` (`role=alert`) + "Tekrar Dene"; detay hatası mevcut seçili raporu **kaybetmez**.
- **Latest 404** teknik hata değil, boş duruma dönüşür.

## 7. AI Rapor İçerik Bölümleri

Effective `output` alanı; tüm alanlar `textContent`: Yönetici Özeti, Güçlü Alanlar (title/dimensionCode/score/
evidence; skor 1 ondalık), Gelişim Alanları (görsel olarak ayrık accent/arka plan), Riskler (severity Türkçe
rozet), Öncelikli Aksiyonlar (priority sırası + timeframe Türkçe + rationale + relatedDimensionCodes), Kıyaslama
Yorumu, Kısa/Orta Vadeli Yol Haritası (order sırası), Veri Kalitesi Uyarıları (kod küçük badge + mesaj ana
içerik), AI ve İnsan Onayı Açıklaması (disclaimer, bilgi kutusu). Durum kartı: sürüm, durum, güven, sağlayıcı
(Claude/Demo), oluşturulma/onay tarihi, düzenlenmiş içerik rozeti; model adı **küçük ikincil** bilgi.

## 8. Versiyon Geçmişi

`#ai-report-history` en yeni üstte (version DESC); her sürüm bir **button** (klavye erişilebilir): v numarası +
durum/güven rozetleri + düzenlenmiş rozeti + tarih. Seçim `getById` ile yalnız içerik panelini günceller (tüm
sayfa yeniden yüklenmez); seçili sürüm `aria-current="true"`. Eski sürümde `#ai-report-old-version-note`
"Geçmiş bir rapor sürümünü görüntülüyorsunuz." + `#ai-report-back-to-latest` "En Güncel Sürüme Dön". Detay
yükleme başarısızsa seçili rapor korunur.

## 9. Permission Görünümü

`assessments.edit` yoksa veya değerlendirme arşivliyse generate butonu yok; asıl savunma backend 403'tür.
Viewer: raporları görüntüler, oluşturamaz. 403 → "Bu işlem için yetkiniz bulunmuyor."

## 10. XSS ve Frontend Güvenliği

- `innerHTML` / `insertAdjacentHTML` / `document.write` / şablon-HTML / markdown **YOK**; temizlik
  `firstChild`+`removeChild`. Tüm AI alanları (title/evidence/rationale/commentary/roadmap action/warning
  message/disclaimer) **güvenilmez** kabul, yalnız `textContent`.
- `<script>` / `<img onerror>` gibi metinler literal `textContent` olur, DOM düğümüne parse edilmez (testlerle
  doğrulandı). Model/API key/prompt/snapshot frontend'e gitmez; view `console.log` ile ham çıktı yazmaz.
- Global frontend güvenlik taraması (frontend-security.test.js) yeni dosyalarla YEŞİL.

## 11. Accessibility

Doğru başlık hiyerarşisi (h2/h3); gerçek `button` elementleri; yükleme `aria-live=polite`; hata `role=alert`;
durum/güven **renk + metin** (yalnız renk değil); versiyon öğeleri klavye ile seçilebilir (button); disabled
generate butonu gerçek `disabled`; başarılı üretim sonrası odak rapor başlığına (`tabindex=-1`) taşınabilir.

## 12. Responsive Tasarım

`#ai-report-layout` `display:flex;flex-wrap:wrap` → geniş ekranda içerik + sağda geçmiş; dar ekranda tek sütun
(`min-width:0` ile yatay taşma yok). Kartlar ve rozetler `flex-wrap`. Yeni renk sistemi uydurulmadı; mevcut CSS
değişkenleri/komponentleri kullanıldı.

## 13. Test Sonuçları

| Dosya | Test |
|-------|------|
| `apps/web/tests/ai-report.repository.test.js` | 16 |
| `apps/web/tests/assessment-ai-report.view.test.js` | 74 |
| **Toplam yeni** | **90** |

Komutlar (hepsi yeşil): `npm run test:ai-report-web-repository`, `npm run test:assessment-ai-report-view`,
`npm test`. `npm test`: **1887/1887 YEŞİL** (1797 + 90). Testler mock ApiClient/mock DOM kullanır; gerçek
backend/Anthropic çağrısı, API key, public DB yazımı YOK.

## 14. Manuel Kontrol

- Statik doğrulama: index.html iki yeni scripti (`repositories/ai-report.repository.js`,
  `views/assessment-ai-report.view.js`) referanslar; dosyalar statik olarak sunulur (mevcut static test deseni).
- Davranışsal doğrulama 90 otomatik testle yapıldı: başlık/açıklama, empty state, viewer≠generate,
  expert/admin generate, onay + çift-tık koruması, loading disabled, içerik bölümleri, versiyon geçmişi,
  eski sürüm + latest'e dön, güvenli hata mesajları, XSS inertliği, a11y ve responsive.
- Not: Gerçek tarayıcı gezintisi ve **canlı Claude çağrısı bu aşamada zorunlu değildir**; DB'de rapor yoksa
  mock provider/kontrollü fixture yeterlidir. Gereksiz canlı API çağrısı tekrarlanmadı.

## 15. Public DB ve API Durumu

Yeni migration YOK; backend endpoint/servis **değişmedi**; public KPY seed kirletilmedi. Yalnız frontend dosyaları
+ testler + iki package script'i eklendi. Repository CSRF'i merkezî ApiClient üzerinden kullanır.

## 16. Bilinen Sınırlar

- Düzenleme (edit) ve onay (approve) UI'ı bu aşamada **yok** (WEB-10C2). Repository'ye edit/approve metodu
  eklenmedi (kullanılmayan kapsam bırakılmadı).
- `generating` durumunda **polling yok**; kullanıcı manuel "Yenile" ile durumu tazeler (bilinçli; sonsuz polling
  eklenmedi).
- Kalite/uzunluk sınırları backend'de zorlanır; frontend uzun metinleri `white-space:pre-wrap` ile taşmadan gösterir.
- Gerçek tarayıcıda görsel ince ayar (spacing/mobil) manuel bir QA turunda gözden geçirilebilir.

## 17. Kabul Kriterleri

- [x] AI report repository oluşturuldu (generate/list/getLatest/getById; edit/approve eklenmedi).
- [x] Assessment detail içine AI rapor bölümü eklendi (guard'lı, mevcut ekran bozulmadan).
- [x] Claude ile rapor oluşturma butonu çalışıyor (onay + tek istek + loading).
- [x] Viewer generate yapamıyor; expert/admin yapabiliyor.
- [x] Loading ve çift tıklama koruması var.
- [x] Güvenli, koda eşlenmiş Türkçe hata mesajları (ham/stack/apikey/model sızmaz).
- [x] Latest rapor görüntüleniyor; 404 → boş durum.
- [x] Versiyon geçmişi çalışıyor (yeni→eski, seçim, aria-current).
- [x] Eski sürüm seçilebiliyor + "En Güncel Sürüme Dön".
- [x] Tüm rapor bölümleri gösteriliyor; confidence/status/severity/timeframe Türkçe; skor 1 ondalık.
- [x] AI metni `innerHTML` kullanılmadan render ediliyor (XSS inert).
- [x] API key/model frontend'e gönderilmiyor; snapshot alanları gösterilmiyor.
- [x] 90 yeni test (≥80); yeni ve eski (1797) testler geçiyor → 1887/1887.
- [x] Testlerde canlı Anthropic çağrısı yok; public DB kirlenmedi.
- [x] `WEB_10C1_RESULT.md` oluşturuldu; `WEB_STATUS.md` ve `WEB_PLAN.md` güncellendi.

## 18. Sonraki Görev

**WEB-10C2** — AI raporu düzenleme ve insan onayı arayüzü (review aşamasındaki raporun `output`'unu düzenleme →
`PUT`, ve `POST .../approve`; supersede/ALREADY_APPROVED durumları; izin `assessments.edit`/`manage`).
