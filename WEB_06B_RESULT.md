# WEB-06B — Firma ve Kullanıcı Yönetimi UI (Sonuç Raporu)

Tarih: 2026-07-07
Aşama: WEB-06B — Firma ve kullanıcı yönetimi ekranlarını gerçek API'ye bağlama
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Firma ve kullanıcı yönetimi ekranları gerçek Express/PostgreSQL API'sine bağlandı. Firma
listesi, arama/filtreleme, oluşturma, düzenleme, detay, arşivleme ve geri alma; kullanıcı
listesi, oluşturma, rol değiştirme, aktif/pasif yapma ve admin parola sıfırlama akışları
çalışıyor. Rol bazlı buton görünürlüğü, DOM güvenliği ve temel erişilebilirlik gereksinimleri
uygulandı.

- Yeni test: **104** (43 companies-ui + 35 users-ui + 26 crud-security)
- Toplam: **590/590** test geçiyor (486 mevcut korunuyor)
- Public şemaya otomatik test verisi yazılmadı.

## 2. Yarıda Kalan Görevden Devam Durumu

Görev kullanım limiti nedeniyle yarıda kalmıştı. Devralındığında durum:

- Tüm view dosyaları (companies, company-detail, company-form, users), repository'ler,
  `main.js` rota kaydı ve `index.html` script etiketleri **mevcut ve büyük ölçüde tamamdı**.
- İki test **async sızıntı** nedeniyle başarısızdı: `withView` senkron callback bittikten sonra
  `global.document`'ı `undefined`'a döndürüyor, view'ın `repo.list().then(...)` devam eden
  microtask'ı `document.getElementById`'a erişince patlıyordu (unhandledRejection).

Devamda yapılanlar:

1. Test harness'i düzeltildi — `withView` teardown'da geçerli bir mock document bırakıyor;
   geç çalışan (guard'lı) render devam fonksiyonları çökmeden null alıp erken dönüyor.
   Prod view'lara savunmacı kod eklenmedi (tarayıcıda `document` her zaman mevcut).
2. Spec'in istediği eksik UI alanları tamamlandı: mustChangePassword rozeti, son giriş ve
   oluşturma sütunları, pasif/arşivli satır görsel farkı.
3. Temel erişilebilirlik gereksinimleri eklendi: `role="alert"`, `aria-busy`, modal
   `role="dialog"`/`aria-modal`, Escape ile kapatma, ilk alana focus, label–input bağlantıları.
4. `users.service.js` `must_change_password` alanını liste/detay yanıtlarında döndürüyor
   (UI rozetinin anlamlı olması için; presence-check testleri kırılmadı).

## 3. Oluşturulan / Güncellenen Dosyalar

Frontend view:
- `apps/web/public/assets/js/views/companies.view.js` (liste, filtre, satır aksiyonları)
- `apps/web/public/assets/js/views/company-detail.view.js` (detay, arşiv/restore)
- `apps/web/public/assets/js/views/company-form.view.js` (oluştur/düzenle modal)
- `apps/web/public/assets/js/views/users.view.js` (liste, modal'lar, rol/aktiflik/parola)

Frontend altyapı (mevcut, doğrulandı):
- `apps/web/public/assets/js/repositories/companies.repository.js`
- `apps/web/public/assets/js/repositories/users.repository.js`
- `apps/web/public/assets/js/main.js` (companies `:id` prefix + users rotaları)
- `apps/web/public/assets/js/core/router.js` (prefix eşleştirme)
- `apps/web/public/assets/js/views/shell.view.js` (role-based nav, logout state temizliği)
- `apps/web/public/index.html` (4 yeni script etiketi)

CSS:
- `apps/web/public/assets/css/components.css` (`badge-warning`, `.row-inactive`)

Backend (küçük, geriye dönük uyumlu):
- `apps/api/src/services/users.service.js` (`mustChangePassword` alanı listUsers/getUserById)

Test:
- `apps/web/tests/companies-ui.test.js`
- `apps/web/tests/users-ui.test.js`
- `apps/web/tests/crud-security.test.js`

Belgeler:
- `WEB_06B_RESULT.md` (bu dosya), `WEB_STATUS.md`, `WEB_PLAN.md`

## 4. Firma Listesi

- `CompaniesRepository.list(filters)` ile gerçek API'den yükleniyor (limit/offset sayfalama).
- Arama (firma kodu/adı, 300ms debounce), sektör filtresi, mülkiyet türü filtresi.
- "Arşivlenenleri Göster" seçeneği yalnızca `companies.archive` izni olanlara (admin) görünür.
- Sütunlar: Kod, Firma Adı, Sektör, Mülkiyet, Durum (Aktif/Arşivlendi rozeti), İşlemler.
- Loading (spinner + `aria-busy`), empty state ("Firma bulunamadı"), hata (güvenli mesaj,
  `role="alert"`) durumları.
- "Firma Ekle" butonu yalnızca `companies.manage` izniyle. Satırda "Detay" herkese; "Düzenle"
  yalnız manage + arşivlenmemiş; "Arşivle/Geri Al" yalnız `companies.archive`.

## 5. Firma Formu

- `company-form.view.js` modal; oluşturma ve düzenleme aynı formu kullanır.
- Oluşturmada `companyCode` düzenlenebilir; düzenlemede masaüstü davranışına uygun readonly.
- `employeeCount` `parseInt(…, 10)` ile güvenli integer'a çevrilir; boş opsiyonel alanlar
  `undefined` (JSON'da gönderilmez / null davranışı).
- Çift submit engeli: submit anında buton `disabled` + "Kaydediliyor…".
- Başarı sonrası modal kapanır ve liste/detay yenilenir (`onSave`).
- Sunucu hataları kullanıcıya sadeleştirilmiş Türkçe mesaj olarak gösterilir; teknik
  PostgreSQL detayları sızmaz. Duplicate code gibi validasyon hataları `errors[]` üzerinden.

## 6. Firma Detay

- `#/companies/:id` router prefix eşleştirmesiyle `CompanyDetail.render(id)` çağırır.
- `CompaniesRepository.get(id)` ile yüklenir; loading `aria-busy`, hata `role="alert"`.
- Gösterilen alanlar: kod, ad, sektör, alt sektör, mülkiyet, çalışan sayısı, ülke, şehir,
  durum, web sitesi (rel=noopener), notlar, oluşturma/güncelleme/arşivlenme tarihleri.
- Arşivli firmada uyarı bandı ve "Arşivden Çıkar"; aksi halde "Arşivle". "Düzenle" yalnız
  manage + arşivlenmemiş. "← Firmalar" ile listeye dönüş.

## 7. Arşivleme ve Restore

- Liste ve detayda arşivle/geri al `CompaniesRepository.archive(id)` / `.restore(id)`.
- Başarı sonrası liste/detay yeniden yüklenir.
- Arşivli satır görsel olarak farklı: `row-inactive` sınıfı (soluk) + gri "Arşivlendi" rozeti.

## 8. Kullanıcı Listesi

- `UsersRepository.list()` ile gerçek API'den yüklenir.
- Sütunlar: Kullanıcı Adı, Ad Soyad, Rol (renkli rozet), Durum, Son Giriş, Oluşturma, İşlemler.
- Zorunlu parola değişimi olan kullanıcıda `badge-warning` "Parola Değişimi" rozeti.
- Pasif kullanıcı satırı `row-inactive` ile soluk gösterilir; durum "Pasif" (kırmızı rozet).
- Hash, salt, passwordAlgorithm **hiçbir şekilde render edilmez** (API zaten döndürmüyor,
  UI de bu alanlara dokunmuyor — crud-security testleriyle doğrulandı).
- Loading `aria-busy`, empty state, hata `role="alert"`.

## 9. Kullanıcı Oluşturma

- "Kullanıcı Ekle" modalı yalnız `users.manage` iznine açık.
- Alanlar: kullanıcı adı, ad soyad, şifre, şifre tekrar, rol.
- Client-side doğrulama: zorunlu alanlar + şifre eşleşmesi. Çift submit engeli.
- Duplicate username gibi hatalar API'den gelen mesajla gösterilir; başarı sonrası liste yenilenir.

## 10. Rol ve Aktiflik Yönetimi

- Rol değiştirme modalı `UsersRepository.updateRole(id, role)`.
- Aktif/pasif toggle `UsersRepository.setActive(id, isActive)`.
- Kendi hesabını pasif yapma engellenir: kullanıcı kendi satırında toggle/parola butonlarını
  görmez (`isCurrentLoggedInUser`). Son aktif admin / self-protection hataları API'den gelen
  mesajla `role="alert"` olarak gösterilir.

## 11. Parola Sıfırlama

- Yalnız admin, başka kullanıcı için "Şifre Sıfırla" görebilir.
- `temporaryPassword` + `temporaryPasswordConfirmation` alanları (type=password).
- Başarı sonrası modal kapanır ve "Şifre başarıyla sıfırlandı" bilgi mesajı gösterilir
  (kullanıcı ilk girişte parolasını değiştirmek zorundadır — mustChangePassword rozetiyle
  listede görünür).
- Geçici parola response'a yazılmaz; plaintext parola console'a loglanmaz (test edildi).
- Modal kapanınca DOM'dan kaldırılır (parola alanları da yok olur).

## 12. Router

- `#/companies` → liste, `#/companies/:id` → detay (router prefix eşleştirmesi),
  `#/users` → kullanıcı yönetimi.
- Yetkisiz kullanıcı: nav menüsü izinsiz öğeleri göstermez; route handler yine güvenli
  şekilde render eder (sunucu tarafı `requirePermission` yetkisiz API çağrılarını 403 döner).
- Logout sonrası `currentUser`, `authStatus`, `permissions` state'i temizlenir ve login'e
  yönlendirilir (`shell.view.js`).

## 13. Permission UI

- Viewer: yalnız liste ve detay görür (oluştur/düzenle/arşiv butonları gizli).
- Field expert: firma oluşturur/düzenler; arşivleyemez (`companies.archive` yok).
- Admin: tüm firma işlemleri + include-archived + kullanıcı yönetimi.
- Users menüsü ve ekranı yalnız `users.manage` iznine açık (viewer/field_expert görmez).

## 14. DOM Güvenliği

- API/kullanıcı verisi yalnız `textContent` ve güvenli DOM node oluşturmayla render edilir.
- `innerHTML` yalnız sabit/statik template için kullanılır (kullanıcı verisi interpolate
  edilmez) — crud-security ve *-ui testleri bunu regex ile doğrular.
- `insertAdjacentHTML(userInput)`, `document.write`, `eval`, `new Function(userInput)` yok.
- Frontend'de `DATABASE_URL`, `SESSION_SECRET`, `window.kpyDesktop`, Electron importu yok.

## 15. Accessibility

- Form label–input bağlantıları (`htmlFor`/`for`) firma formu ve kullanıcı modal alanlarında.
- Modal `role="dialog"` + `aria-modal="true"` (+ firma formunda `aria-labelledby`).
- Escape ile modal kapatma; açılışta ilk alana focus.
- Hata mesajlarında `role="alert"`, bilgi/başarı mesajlarında `role="status"`.
- Loading durumunda sonuç alanında `aria-busy`.
- Butonlar gerçek `<button>` (klavye erişilebilir); görünür focus stilleri global CSS'te
  (`:focus-visible { outline: 2px solid var(--teal) }`).

## 16. Test Sonuçları

Sırayla çalıştırıldı (paralel değil):

| Komut | Sonuç |
|-------|-------|
| `npm run test:web-companies` | 43/43 ✅ |
| `npm run test:web-users` | 35/35 ✅ |
| `npm run test:web-crud-security` | 26/26 ✅ |
| `npm test` (tümü) | 590/590 ✅ |

- Yeni test toplamı: 104 (hedef ≥75 karşılandı).
- Eski 486 test korundu ve geçiyor.
- `must_change_password` alanı eklendikten sonra users.service/api testleri (75) geçiyor.

## 17. Manuel Doğrulama

Otomatik testler tamamlandı. Kod tarafı manuel doğrulamaya hazır:

```powershell
npm test
npm run dev
# Tarayıcı: http://localhost:3000/
```

Kontrol listesi (kullanıcı tarafından çalıştırılacak): admin login → firma oluştur → düzenle →
detay → arşivle → geri al → kullanıcı oluştur → rol değiştir → aktif/pasif → geçici parola
sıfırla → logout/login. WEB-06A'da gerçek tarayıcıda setup/login/dashboard akışı doğrulanmıştı.

## 18. Public Veritabanı Durumu

- Migration versiyonu değişmedi (schema_version=4).
- Public şemaya **otomatik test verisi yazılmadı**; UI testleri saf birim testidir (mock
  repository/DOM). API servis testleri izole `withTestSchema` şemasında çalışır.
- Manuel testte kullanıcının oluşturduğu gerçek kayıtlar public şemada kalabilir.

## 19. Bilinen Sorunlar

- Modal focus-trap tam döngüsel değil (Escape + ilk alana focus var; Tab tuşu modal dışına
  çıkabilir). Temel a11y gereksinimi karşılanıyor; tam trap sonraki iyileştirmeye bırakıldı.
- Firma listesi sayfalama basit numaralı butonlar (çok sayıda sayfada uzayabilir) — mevcut
  veri hacmi için yeterli.
- Kullanıcı listesi sunucu tarafı filtreleme/sayfalama kullanmıyor (API tümünü döndürüyor).

## 20. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Firma listesi gerçek API'den yükleniyor | ✅ |
| Firma oluşturma çalışıyor | ✅ |
| Firma düzenleme çalışıyor | ✅ |
| Firma detay çalışıyor | ✅ |
| Firma arşivleme ve restore çalışıyor | ✅ |
| Kullanıcı listesi gerçek API'den yükleniyor | ✅ |
| Kullanıcı oluşturma çalışıyor | ✅ |
| Rol değiştirme çalışıyor | ✅ |
| Aktif/pasif yönetimi çalışıyor | ✅ |
| Admin parola sıfırlama çalışıyor | ✅ |
| Viewer yalnız görüntüleme | ✅ |
| Field expert firma oluşturma/düzenleme | ✅ |
| Admin tüm işlemler | ✅ |
| Users ekranı yalnız users.manage | ✅ |
| Teknik hata kullanıcıya sızmıyor | ✅ |
| Plaintext parola frontend'de saklanmıyor | ✅ |
| DOM güvenliği korunuyor | ✅ |
| Accessibility temel gereksinimleri | ✅ |
| Eski 486 test geçiyor | ✅ |
| Yeni WEB-06B testleri geçiyor | ✅ (104) |
| WEB_STATUS ve WEB_PLAN güncellendi | ✅ |
| WEB_06B_RESULT.md oluşturuldu | ✅ |

## 21. Sonraki Görev

**WEB-07A:** CSRF, rate limiting ve production session store güvenlik sertleştirmesi.
