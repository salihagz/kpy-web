# WEB-10C3 — Uçtan Uca Tarayıcı QA, Görsel İyileştirme ve Pilot Demo Hazırlığı

## 1. Genel Sonuç

AI rapor akışının frontend'i pilot v1 için teslim edilebilir duruma getirildi: (a) Claude üretiminin
30 sn'yi aşabildiği durum için **yalnız generate isteğine** güvenli uzun timeout (240000 ms) eklendi;
(b) uzun-işlem loading deneyimi netleştirildi; (c) görsel taşma/wrap/responsive güvenceleri ortak CSS'e
taşındı; (d) durum ve rol matrisleri kontrollü testlerle doğrulandı; (e) tamamen sentetik, idempotent bir
pilot demo hazırlama scripti + demo rehberi eklendi.

`npm test` **TAMAMEN YEŞİL — 2076/2076** (baseline 1999 + 77 yeni; 0 fail, 0 skip). Bu aşamada
**PDF/yazdırma yok**, backend endpoint/migration **değişmedi**, gerçek Anthropic çağrısı **yok**,
API anahtarı frontend'e/kaynağa **taşınmadı**.

## 2. Ön Analiz

- **Başlatma:** `npm run migrate` → `npm run seed:kpy-template` → `npm run dev`; `http://localhost:3000/`.
- **ApiClient timeout:** 30000 sabit; per-request desteği yoktu → `request()` `options.timeoutMs`'i okuyacak
  şekilde genişletildi (get/post/put/del zaten `options` iletiyor).
- **Demo verisi:** DB'de hazır sentetik assessment yok → idempotent `prepare-ai-report-demo.js` (mock).
- **Browser framework:** Playwright/Puppeteer yok → mevcut `node --test` + mock-DOM + CSS-kaynak doğrulaması
  + gerçek tarayıcı manuel kontrol.

## 3. AI Generate Timeout Düzeltmesi

- `core/api-client.js`: `request()` artık `options.timeoutMs` (pozitif, sonlu) verilirse onu kullanır; aksi
  halde global `TIMEOUT_MS = 30000` korunur. `timeoutMs` **istek gövdesine/başlığına konmaz** — yalnız
  istemci-tarafı iptal süresidir.
- `ai-report.repository.js`: `generate` → `api().post(path, body, { timeoutMs: 240000 })`. `GENERATE_TIMEOUT_MS = 240000`;
  yalnız 3. argümanda (request options). list/getLatest/getById/update/approve **varsayılan** timeout kullanır.
- Frontend'den backend'e timeout/model parametresi gönderilmez; API key/model frontend'e gelmez. Timeout
  olursa mevcut güvenli mesaj ("Claude yanıtı zaman aşımına uğradı.") korunur. Kullanıcıya süre teknik sayı
  olarak gösterilmez.

## 4. Tarayıcı QA Ortamı

Ağ/anahtar gerektirmeyen sıra kullanıldı: mevcut rapor kayıtları / kontrollü mock repository / idempotent
sentetik demo scripti. Büyük browser framework **eklenmedi**. Doğrulama: `node --test` mock-DOM testleri +
CSS kaynak kuralları + (manuel) Chrome DevTools responsive + console/network. Testlerde canlı Anthropic
çağrısı, gerçek API anahtarı, public DB yazımı **yok**.

## 5. Sentetik Demo Verisi

`scripts/prepare-ai-report-demo.js` (`npm run demo:prepare-ai-report`): **yalnız** `DEMO-KPY-001 —
KPY Pilot Üretim A.Ş. (Sentetik)` firmasını mevcut servis akışıyla hazırlar — 1 firma, 1 tamamlanmış
ziyaret, 1 skorlanmış değerlendirme (8 boyut/40 kriter), özet ve **3 AI rapor sürümü** (v1 superseded,
v2 approved, v3 review + uzman düzenlemesi). Kurallar: **yalnız mock sağlayıcı** (canlı çağrı yok); API
anahtarı okunmaz/loglanmaz; hardcoded parola/PII yok; idempotent (rapor sayımı guard'ı ile duplicate
üretmez); başka firma/kullanıcı silinmez; log yalnız güvenli metadata; admin yoksa güvenli atlar
(NO_ADMIN). `npm test` bu scripti (public hazırlamayı) çalıştırmaz.

## 6. Görsel İyileştirmeler

Yeni ortak `assets/css/ai-report.css` (index.html'de bağlı): `.ai-report-longtext`
(overflow-wrap/word-break/pre-wrap), `.ai-report-code`, `.ai-report-badges`/`.ai-report-actions`
(flex-wrap), `.ai-report-layout` (flex-wrap + min-width:0 sütunlar), `.ai-report-field` (%100 + box-sizing),
`.ai-report-dialog` (max-width + mobil `@media`). View'da uzun-metin/badge/kod/aksiyon/dialog/form alanları
bu sınıflara bağlandı; tekrar eden `white-space:pre-wrap` gibi satır-içi stiller sınıfa taşındı. Yeni renk
sistemi oluşturulmadı; mevcut değişkenler korundu.

## 7. Responsive Sonuçları

`.ai-report-layout` flex-wrap + `min-width:0` sütunlar → 1440/1024/768/390 px'te tek yerleşimde sarar,
yatay scroll oluşturmaz; `@media (max-width:640px)` tek sütun + dialog `max-width:100%`. Textarea/input
`%100 + box-sizing`. Uzun kelime/kodlar `overflow-wrap:anywhere` ile kırılır. **Otomatik doğrulama:** CSS
kuralları ve view sınıfları testlerle (browser-qa 14–24, 61) doğrulandı. **Gerçek tarayıcı ölçümü:** bu
ortamda interaktif tarayıcı bulunmadığından piksel-düzeyi görsel kontrol **kontrol edilemedi**; CSS kuralları
taşma/wrap için eklendi (bkz. §13).

## 8. Durum Matrisi

Kontrollü fixture ile doğrulandı (browser-qa 25–31): **yok** (empty), **generating** (mesaj + yenile, polling
yok), **review** (doğru etiket), **review+edited** (rozet + orijinal toggle), **approved** (bilgi kutusu +
edit/approve yok), **superseded** (bilgi kutusu + salt görünüm + metadata), **failed** (güvenli mesaj, ham
errorMessage sızmaz, yetkiliye yeni sürüm butonu). Her durumda doğru Türkçe etiket, güvenli mesaj, snapshot
sızıntısı yok.

## 9. Rol Matrisi

Doğrulandı (browser-qa 32–34b): **viewer** (görüntüler; generate/edit/approve yok), **field_expert**
(generate + edit; approve yok), **admin** (generate + edit + approve; approved'ı değiştiremez). Frontend
görünürlük ile backend yetki ayrı; frontend buton gizliliği güvenlik kontrolü sayılmaz (asıl savunma 403).

## 10. Accessibility QA

Doğrulandı (browser-qa 48–55): aria-current (seçili sürüm), aria-pressed (orijinal toggle), diyalog odak
dönüşü + Escape, gerçek `disabled` (+aria-busy), durum/onay yalnız renkle değil metinle de. Tab sırası ve
canlı ekran-okuyucu davranışı gerçek tarayıcıda **kontrol edilemedi** (interaktif ortam yok); yapı (label
bağları, role/aria) statik ve DOM testleriyle doğrulandı.

## 11. Console ve Network Güvenliği

Statik + DOM testleriyle doğrulandı: view `console.log` kullanmaz; doğrudan Anthropic isteği yok
(`api.anthropic.com` yok); snapshot/API key DOM'a girmez; edit body yalnız `{output}` (whitelist),
generate body `{provider,promptVersion}`, approve güvenli. Raporda secret/tam request body kopyalanmadı;
yalnız güvenli özet yazıldı.

## 12. Demo Rehberi

`PILOT_DEMO_GUIDE.md`: demo öncesi komutlar (migrate/seed/dev + `demo:prepare-ai-report`, API anahtarı
gerektirmeyen seçenek), 5–7 dk akış (12 adım), ana mesaj, söylenmeyecek iddialar, hata durumunda fallback,
güvenlik notları. Gerçek parola/API anahtarı içermez.

## 13. Manuel QA Sonucu

`MANUAL_QA_CHECKLIST.md`'ye "AI Rapor Arayüzü QA (WEB-10C3)" bölümü eklendi (tarayıcı/genişlik/rol/durum +
generate/edit/original/approve/version/XSS/console/network/responsive/accessibility satırları).

**Dürüst durum:** Bu ortamda **interaktif gerçek tarayıcı bulunmadığından** piksel-düzeyi görsel/manuel
gezinti **kontrol edilemedi**. Kapsanan davranışlar **otomatik testle doğrulandı** (timeout, durum/rol
matrisi, XSS inertliği, aria, CSS wrap/overflow kuralları, snapshot/secret sızmazlığı). Görsel taşma/wrap
riskleri için CSS kuralları eklendi; gerçek tarayıcıda son bir manuel tur (checklist ile) pilot öncesi
önerilir. Kontrol edilmemiş hiçbir madde "başarılı" olarak işaretlenmedi.

## 14. Test Sonuçları

| Dosya | Test |
|-------|------|
| `apps/web/tests/ai-report-generate-timeout.test.js` | 14 |
| `apps/web/tests/assessment-ai-report-browser-qa.test.js` | 50 |
| `apps/api/tests/ai-report-demo-preparation.test.js` | 13 (static + DB-gated) |
| **Bu aşamada yeni** | **77** |

Komutlar (hepsi yeşil): `npm run test:ai-report-generate-timeout`, `npm run test:assessment-ai-report-browser-qa`,
`npm run test:ai-report-demo-preparation`, `npm run test:ai-report-web-repository`,
`npm run test:assessment-ai-report-view`, `npm run test:assessment-ai-report-edit-approve`, `npm test`.
`npm test`: **2076/2076 YEŞİL** (1999 + 77). WEB-10C1 loading-mesajı testi (#27) yeni metne göre güncellendi.
Testlerde canlı Anthropic çağrısı, gerçek API anahtarı, public DB yazımı **yok** (demo DB testi izole şema +
mock sağlayıcı).

## 15. Public DB Durumu

Yeni migration YOK; backend endpoint/servis **değişmedi**; public KPY seed kirletilmedi. Demo hazırlama
scripti **yalnız açık ops** adımıdır (`npm test` çalıştırmaz) ve yalnız DEMO-KPY-001'i etkiler. Demo DB testi
izole şemada çalışır; public'e dokunmaz.

## 16. Bilinen Sınırlar

- Interaktif gerçek tarayıcı bu ortamda yok → piksel-düzeyi görsel/gezinti manuel turu pilot öncesi
  yapılmalı (checklist hazır). Otomatik testler davranış/yapı/CSS-kuralı düzeyinde kapsar.
- Timeout istemci-tarafı iptal süresidir; backend/proxy kendi sürelerini ayrı yönetir.
- Demo scripti mevcut admin gerektirir (bootstrap sonrası); yoksa güvenli atlar.
- PDF/yazdırma ve son teslim WEB-10D'ye bırakıldı.

## 17. Kabul Kriterleri

- [x] AI generate için güvenli uzun frontend timeout (240000 ms) var; diğer istekler değişmedi.
- [x] Generate loading deneyimi uzun işlem için anlaşılır ("birkaç dakika sürebilir"); ikinci istek engeli.
- [x] Gerçek tarayıcı QA kapsamı: otomatik doğrulananlar + kontrol edilemeyenler **dürüstçe** yazıldı (§7/§10/§13).
- [x] Viewer/field_expert/admin matrisleri doğrulandı.
- [x] Empty/generating/review/approved/superseded/failed durumları doğrulandı.
- [x] Responsive taşma/wrap için ortak CSS kuralları eklendi ve testlerle doğrulandı.
- [x] Console'da secret/prompt/output logu yok; frontend doğrudan Anthropic'e istek atmıyor.
- [x] Sentetik pilot demo scripti (idempotent, mock, yalnız DEMO-KPY-001) hazır; `PILOT_DEMO_GUIDE.md` var.
- [x] `MANUAL_QA_CHECKLIST.md` güncellendi (AI rapor bölümü).
- [x] 77 yeni test (≥60); yeni ve eski (1999) testler geçiyor → 2076/2076.
- [x] Testlerde canlı Anthropic çağrısı yok; public DB ve KPY seed zarar görmedi.
- [x] `WEB_10C3_RESULT.md` oluşturuldu; `WEB_STATUS.md` ve `WEB_PLAN.md` güncellendi.

## 18. Sonraki Görev

**WEB-10D** — Yazdırılabilir kurumsal performans raporu, PDF çıktısı ve pilot v1 son teslim.
