# WEB-10C2 — AI Raporu Düzenleme ve İnsan Onayı Arayüzü

## 1. Genel Sonuç

WEB-10C1 salt-görüntüleme arayüzü, **review** aşamasındaki raporun düzenlenmesi, düzenlenmiş içeriğin
kaydedilmesi, orijinal Claude çıktısının korunup görüntülenmesi ve **admin** tarafından insan onayı ile
genişletildi. Yapılandırılmış rapor formatı korundu (serbest HTML/Markdown/WYSIWYG **yok**); skor ve boyut
bilgileri değiştirilemez; onay sonrası rapor immutable; önceki onaylı raporlar `superseded` olarak doğru
gösteriliyor. Backend response her başarılı işlemde **effective state** olarak esas alınıyor.

Bu aşamada **PDF/yazdırma yok**, backend endpoint/migration **değişmedi**, gerçek Anthropic çağrısı **yok**.
`npm test` **TAMAMEN YEŞİL — 1999/1999** (baseline 1887 + 112 yeni: repository +10, edit/approve view +102;
0 fail, 0 skip). Testler mock ApiClient/mock DOM kullanır; public DB kirletilmedi.

## 2. Ön Analiz

- **View state:** modül `MOD.active` + per-mount `inst`; async guard `isLive` + `detailToken` (WEB-10C1).
- **Repository:** `update(id, reportId, output)` → PUT `{output}`; `approve(id, reportId)` → POST `{}`.
- **Edit koşulu:** `status==='review'` && `assessments.edit` && `!archived` && `!viewingOld` && `!showingOriginal`.
- **İzin:** view=`assessments.view`, edit=`assessments.edit`, approve=`assessments.manage`.
- **Orijinal ayrımı:** backend `output`(effective) vs `originalOutput`; edit her zaman effective `output`'un
  **deep clone**'u; `selectedReport` mutate edilmez.
- **XSS:** textarea/input/select `element.value = safeString`; görüntüleme `textContent`; innerHTML yok.
- **Onay kilidi:** approved/superseded → `canEdit/canApprove` false → butonlar render edilmez.
- **Test:** 112 yeni (repo 10 + view 102).

## 3. Repository Güncellemesi

`ai-report.repository.js`:
- `update(assessmentId, reportId, output)` → `PUT /assessments/:id/ai-reports/:reportId`, gövde **yalnız**
  `{ output }`. status/version/confidenceLevel/generatedBy/approvedBy/snapshot/anahtar/model **gönderilmez**.
- `approve(assessmentId, reportId)` → `POST .../approve`, gövde `{}`.
- URL parçaları `encodeURIComponent`; CSRF/timeout merkezî ApiClient; kendi fetch/XHR/console yok.

## 4. Permission Matrisi

| Rol | Görüntüle | Düzenle (review) | Onayla (review) |
|-----|-----------|------------------|-----------------|
| viewer (`assessments.view`) | ✅ | ✖ | ✖ |
| field_expert (`+edit`) | ✅ | ✅ | ✖ |
| admin (`+manage`) | ✅ | ✅ | ✅ |

Asıl savunma backend'dedir (403/409/422); frontend yalnız buton görünürlüğü sağlar.

## 5. Edit Form Yapısı

`Raporu Düzenle` → effective `output`'un deep clone'u üzerinden form. **Düzenlenebilir:** executiveSummary
(textarea), strengths/developmentAreas `title`+`evidence`, risks `title`+`severity`(select)+`evidence`,
priorityActions `title`+`timeframe`(select)+`rationale`, comparisonCommentary (textarea), short/medium roadmap
`action`. **Salt-okunur (readOnly + disabled + aria-readonly):** strength/development `dimensionCode`+`score`,
action `priority`+`relatedDimensionCodes`, dataQualityWarnings, confidenceLevel, disclaimer. `maxlength`
backend limitleriyle uyumlu (özet 2000, kıyaslama 1500, başlık 200, kanıt 800, gerekçe 1000, roadmap 500).
Butonlar: `Değişiklikleri Kaydet` / `İptal`.

## 6. Frontend Validation

Backend'in yerine geçmez (ikinci katman). Zorunlu (boş olamaz): executiveSummary, tüm title/evidence/rationale,
tüm roadmap action; severity ∈ {low,medium,high}; timeframe ∈ {short,medium}. Yalnız düz metin (textarea/input/
select); HTML/Markdown editör yok. Kaydederken **whitelist** output şeması üretilir (`buildOutputPayload`):
bilinmeyen alanlar, `inputSnapshot`/`comparisonSnapshot`, undefined/NaN/Infinity/DOM/function **elenir**;
`schemaVersion` `1.0`'a sabitlenir; readonly değerler (score/dimensionCode/priority/order/related/warnings/
confidence/disclaimer) orijinalinden korunur. Hata özeti `role=alert`; ilgili alan `aria-invalid`.

## 7. Save ve Cancel Akışı

**Save:** DOM'dan değerler toplanır → validation → `saving=true`, buton disabled + `aria-live`
"Değişiklikler kaydediliyor…" (çift-tık `saving` bayrağıyla engellenir) → `repo.update` → başarı: **backend
report esas** (selectedReport güncellenir), edit kapanır, `hasEditedOutput` badge, liste yenilenir,
"Rapor değişiklikleri kaydedildi.", odak başlığa; başarısız: form + değerler + edit modu korunur, güvenli
hata. **Cancel:** kirli (dirty) ise onay diyaloğu ("Kaydedilmemiş değişiklikler silinecek…"); temizse doğrudan.
Sürüm değişimi de kirli iken onay ister. Kaydetme/onay sırasında sürüm değişimine izin verilir; devredeki
yanıt `actionToken` ile yok sayılır (yanlış raporu ezmez); unmount sonrası DOM güncellenmez.

## 8. Orijinal / Düzenlenmiş Çıktı Görünümü

`hasEditedOutput` true → "Uzman Tarafından Düzenlendi" badge + "Orijinal Claude Çıktısını Gör"
(`aria-pressed`). Orijinal görünüm: `originalOutput` **salt-okunur**, bilgi kutusu "Claude tarafından ilk
oluşturulan, düzenlenmemiş raporu görüntülüyorsunuz.", "Düzenlenmiş Rapora Dön". Orijinal görünümden edit
başlatılamaz; edit her zaman effective `output` üzerinden.

## 9. Approve Confirmation

`Raporu Onayla` → modal (`role=dialog`, `aria-modal=true`, `aria-labelledby`): başlık "AI Raporunu Onayla",
mesaj "…yetkili insan uzman tarafından onaylanmış olarak işaretleyecek ve rapor sonradan düzenlenemeyecektir.",
"Onayla ve Kilitle" / "Vazgeç". İlk odak güvenli (Vazgeç) butonda; Escape kapatır; kapanınca odak tetikleyici
butona döner. Edit modundayken approve butonu render edilmez (önce kaydet/iptal).

## 10. Onay ve Immutable Durum

Onay: `approving=true`, buton disabled + `aria-live` "Rapor onaylanıyor…", `repo.approve` → başarı: **backend
report esas**, status `approved`, onay tarihi, "Rapor yetkili uzman tarafından onaylandı.", edit/approve
butonları kalkar, liste yenilenir; başarısız: selectedReport korunur, güvenli hata. Approved görünüm:
`ai-report-approved-info` "Yetkili uzman onayı tamamlandı." (renk **+ metin**), effective output salt görüntüleme,
`hasEditedOutput` badge korunur, orijinal çıktı görüntülenebilir. Çift onay `approving` bayrağıyla engellenir.

## 11. Superseded Görünümü

Status `superseded` → "Eski Sürüm"; `ai-report-superseded-info` "Bu raporun yerine daha yeni ve onaylanmış bir
sürüm bulunmaktadır."; düzenle/onay butonu yok; salt görüntüleme; `approvedAt` ve önceki onay metadata korunur
(gizlenmez); "En Güncel Sürüme Dön" görünür.

## 12. Hata Mesajları

Backend kodları güvenli Türkçe mesaja eşlenir: `AI_REPORT_ALREADY_APPROVED`, `AI_REPORT_APPROVAL_NOT_ALLOWED`,
`AI_REPORT_EDIT_NOT_ALLOWED`, `AI_REPORT_OUTPUT_INVALID`, `AI_REPORT_OUTPUT_LIMIT_EXCEEDED`,
`AI_REPORT_OUTPUT_SECURITY_VIOLATION`, `AI_REPORT_OUTPUT_GROUNDING_MISMATCH`, `AI_REPORT_NOT_FOUND`,
`AI_REPORT_VERSION_CONFLICT` (409 "Sayfayı yenileyin"), `FORBIDDEN` (403), default. Ham SQL/provider/stack/
request id/apikey **gösterilmez** (testlerle doğrulandı).

## 13. XSS ve Güvenlik

Kullanıcı/AI metni yalnız `element.value = safeString` (input/textarea/select) ve görüntülemede `textContent`;
`innerHTML`/`insertAdjacentHTML`/şablon-HTML/Markdown **yok**. `<script>`/`<img onerror>` metinleri literal kalır,
DOM'a parse edilmez (testlerle doğrulandı). Kaydetmede whitelist; unknown/snapshot/apikey/model **gönderilmez**;
`schemaVersion` zorlanır. Backend güvenlik doğrulaması esas savunma; frontend ikinci katman.

## 14. Accessibility

Form label'ları `for`/`htmlFor` ile bağlı; salt-okunur alanlar "(salt okunur)" + `aria-readonly`; validation
özeti `role=alert` + ilgili alan `aria-invalid`+`aria-describedby`; kaydetme/onay `aria-live=polite`; onay
diyaloğu `role=dialog`/`aria-modal`/`aria-labelledby`, ilk odak güvenli butonda, Escape kapatır, odak
tetikleyiciye döner; disabled durumlar gerçek `disabled`; original/effective toggle `aria-pressed`; durum/onay
yalnız renkle değil metinle de aktarılır.

## 15. Responsive Tasarım

Form bölümleri kart yapısında; textarea `width:100%` + `box-sizing:border-box`; buton grupları `flex-wrap`;
diyalog `max-width:480px` + `box-sizing:border-box` (viewport dışına taşmaz); WEB-10C1 `flex-wrap` yerleşimi
korunur. Mevcut CSS değişkenleri kullanıldı; yeni renk sistemi oluşturulmadı.

## 16. Test Sonuçları

| Dosya | Test |
|-------|------|
| `apps/web/tests/ai-report.repository.test.js` | 26 (16 mevcut + 10 update/approve) |
| `apps/web/tests/assessment-ai-report.view.test.js` | 74 (WEB-10C1, korundu) |
| `apps/web/tests/assessment-ai-report-edit-approve.view.test.js` | 102 (yeni) |
| **Bu aşamada yeni** | **112** |

Komutlar (hepsi yeşil): `npm run test:ai-report-web-repository`, `npm run test:assessment-ai-report-view`,
`npm run test:assessment-ai-report-edit-approve`, `npm test`. `npm test`: **1999/1999 YEŞİL** (1887 + 112).
Testler mock ApiClient/mock DOM; canlı Anthropic/backend çağrısı, API key, public DB yazımı YOK.

## 17. Manuel Kontrol

- Statik: iki AI script index.html'de kayıtlı ve statik sunuluyor; view/repo IIFE + `window.KPYApp`.
- Davranışsal doğrulama 112 otomatik testle yapıldı: edit görünürlük matrisi, form doldurma + readonly,
  maxlength, validation, save (whitelist/çift-tık/disabled/backend-esas/hata koruma/yarış/unmount), cancel/dirty,
  orijinal toggle, approve (dialog/Escape/odak/çift-tık/immutable/hata), superseded/approved, XSS inertliği.
- Gerçek tarayıcı gezintisi ve **canlı Claude çağrısı bu aşamada zorunlu değildir**; controlled fixture/mock
  yeterlidir. Gereksiz canlı API çağrısı tekrarlanmadı.

## 18. Public DB Durumu

Yeni migration YOK; backend endpoint/servis **değişmedi**; public KPY seed kirletilmedi. Yalnız frontend view/
repository + testler + bir package script'i eklendi/güncellendi.

## 19. Bilinen Sınırlar

- İlk pilotta yeni strength/development/risk/action/roadmap öğesi **ekleme/silme yok**; mevcut öğeler düzenlenir.
- dimensionCode/score/priority/order/relatedDimensionCodes/confidence/disclaimer/dataQualityWarnings **readonly**
  (kasıtlı; gerçek skorlar ve insan onayı açıklaması değiştirilemez).
- PDF/yazdırma ve uçtan uca tarayıcı QA WEB-10C3'e bırakıldı.
- `generating` durumunda polling yok (WEB-10C1 kararı korunur).

## 20. Kabul Kriterleri

- [x] Repository `update` ve `approve` metotları hazır (yalnız `{output}` / `{}`).
- [x] Review raporu düzenlenebiliyor; score ve dimension değiştirilemiyor.
- [x] Backend response effective state olarak kullanılıyor.
- [x] Kaydetme çift-tık korumalı; hatada form korunuyor.
- [x] Orijinal Claude çıktısı görüntülenebiliyor (salt-okunur); edit effective üzerinden.
- [x] Admin review raporunu onaylayabiliyor; field_expert onaylayamıyor.
- [x] Onay sonrası rapor immutable; superseded rapor salt görüntüleniyor (metadata korunur).
- [x] Güvenli Türkçe hata mesajları; ham/stack/apikey/model sızmaz.
- [x] Kullanıcı input `innerHTML` ile render edilmiyor (XSS inert).
- [x] Unsaved changes koruması (cancel + sürüm değişimi + unmount).
- [x] Accessibility dialog/form kuralları (role/aria-modal/Escape/odak/aria-live/aria-invalid).
- [x] 112 yeni test (≥95); yeni ve eski (1887) testler geçiyor → 1999/1999.
- [x] Testlerde canlı Anthropic çağrısı yok; public DB kirlenmedi.
- [x] `WEB_10C2_RESULT.md` oluşturuldu; `WEB_STATUS.md` ve `WEB_PLAN.md` güncellendi.

## 21. Sonraki Görev

**WEB-10C3** — AI rapor arayüzü uçtan uca tarayıcı QA, görsel düzenlemeler ve pilot demo hazırlığı.
