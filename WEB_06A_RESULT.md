# WEB-06A SONUÇ RAPORU

Aşama: WEB-06A — Frontend Shell, Login Ekranı ve Repository Katmanı  
Tamamlanma: 2026-07-03  
Test Sonucu: **475/475** (65 yeni test, 410 mevcut test korundu)

---

## 1. Genel Bakış

WEB-06A aşaması KPY Intelligence web uygulamasının ilk görünür katmanını oluşturur. Backend API (WEB-02A—WEB-05B) üzerine T-ERA markalı bir SPA (Single Page Application) inşa edildi. Uygulama hiçbir framework, bundler veya yeni runtime bağımlılığı kullanmadan yalnızca vanilla JavaScript, HTML ve CSS ile yazıldı.

Mimarinin temel ilkesi: Frontend ve API aynı Express sunucusundan (`http://localhost:3000/`) sunulur. Session cookie doğal çalışır, frontend token saklamaz, API anahtarı veya session ID hiçbir zaman JavaScript'e verilmez.

---

## 2. Oluşturulan Dosyalar

### 2.1 HTML

| Dosya | Açıklama |
|-------|----------|
| `apps/web/public/index.html` | T-ERA markalı SPA giriş noktası, 7 CSS + 8 JS yüklemesi, defer |
| `apps/web/public/404.html` | T-ERA markalı 404 sayfası |

### 2.2 CSS (T-ERA Tasarım Sistemi)

| Dosya | Açıklama |
|-------|----------|
| `assets/css/variables.css` | Renk değişkenleri: Navy `#0d2260`, Teal `#00b4c8`, gri skalası |
| `assets/css/base.css` | Reset, tipografi, yardımcı sınıflar |
| `assets/css/layout.css` | App shell grid, sidebar, content-area |
| `assets/css/components.css` | Kart, tablo, rozet, stat kart, buton bileşenleri |
| `assets/css/auth.css` | Login, bootstrap, change-password form stilleri |

### 2.3 JavaScript — Core Katmanı

| Dosya | Modül | Sorumluluk |
|-------|-------|-----------|
| `assets/js/core/state.js` | `KPYApp.State` | Observable key-value store (get/set/subscribe) |
| `assets/js/core/dom.js` | `KPYApp.Dom` | Güvenli DOM yardımcıları (textContent, class, visibility) |
| `assets/js/core/api-client.js` | `KPYApp.ApiClient` | fetch + AbortController timeout + 401 handler |
| `assets/js/core/router.js` | `KPYApp.Router` | Hash routing, auth guard, spy-testable navigate |
| `assets/js/main.js` | — | Boot sequence: health → bootstrap → me → dispatch |

### 2.4 JavaScript — Repository Katmanı

| Dosya | Modül | Endpoint'ler |
|-------|-------|-------------|
| `assets/js/repositories/auth.repository.js` | `KPYApp.AuthRepository` | getBootstrapStatus, createFirstAdmin, login, logout, getCurrentUser, checkPermission, changePassword |
| `assets/js/repositories/users.repository.js` | `KPYApp.UsersRepository` | list, create, updateRole, setActive, resetPassword |
| `assets/js/repositories/companies.repository.js` | `KPYApp.CompaniesRepository` | list, get, create, update (PUT), archive, restore |

### 2.5 JavaScript — View Katmanı

| Dosya | Gösterdiği Ekran |
|-------|----------------|
| `assets/js/views/bootstrap.view.js` | İlk yönetici hesabı oluşturma formu |
| `assets/js/views/login.view.js` | Kullanıcı girişi formu |
| `assets/js/views/change-password.view.js` | Zorunlu parola değişimi formu |
| `assets/js/views/shell.view.js` | App shell: sidebar nav + header + logout butonu |
| `assets/js/views/dashboard.view.js` | Dashboard: stat kartları + karşılama mesajı |

### 2.6 Test Dosyaları

| Dosya | Test Sayısı | Test Aralığı | Konu |
|-------|-------------|-------------|------|
| `apps/web/tests/frontend-static.test.js` | 10 | 411–420 | Static serving, SPA fallback, güvenlik |
| `apps/web/tests/api-client.test.js` | 10 | 421–430 | ApiClient IIFE — Node.js ortamında |
| `apps/web/tests/repositories.test.js` | 34 | 431–454 | 3 repository (auth, users, companies) |
| `apps/web/tests/frontend-security.test.js` | 21 | 455–475 | HTML/JS güvenlik, router auth guard |

### 2.7 Güncellenen Dosyalar

| Dosya | Değişiklik |
|-------|-----------|
| `apps/api/src/app.js` | Static serving + SPA fallback + uzantı filtresi eklendi |
| `package.json` | 3 yeni test scripti + ana test komutu web testlerini kapsıyor |
| `WEB_STATUS.md` | WEB-06A tamamlandı, test sayısı güncellendi |
| `WEB_PLAN.md` | WEB-06A tamamlandı, WEB-06B eklendi |

---

## 3. Express Static Serving Mimarisi

`apps/api/src/app.js`'e eklenen statik sunma katmanı:

```
8a. express.static(WEB_PUBLIC, { index: false })
    → Gerçek dosyaları (CSS, JS, resimler) hash kontrolü olmadan sunar
8b. SPA fallback (app.use)
    → Koşullar: GET + /api/* değil + uzantı yok veya .html
    → Accept header: boşsa veya */* veya text/html ise index.html döner
    → application/json gibi Accept header varsa next()
9.  404 handler
    → /api/* → JSON 404
    → Diğerleri → 404.html (varsa) veya JSON 404
```

**Önemli güvenlik kararı:** Uzantılı path'ler (`.json`, `.env`, vb.) SPA fallback'ten geçmez, 404 handler'a düşer. Bu, dizin geçişi saldırılarından (traverse → normalize → `/package.json`) sonuç 200 dönmesini engeller.

---

## 4. JavaScript Mimari İlkeleri

### 4.1 IIFE Namespace Deseni

Tüm frontend JS dosyaları `(function() { 'use strict'; ... })()` sarmalayıcı kullanır. Her modül `window.KPYApp.*` üzerine yazar:

```javascript
window.KPYApp = window.KPYApp || {};
window.KPYApp.AuthRepository = AuthRepository;
```

### 4.2 Pencere Yakalama

`router.js` `window`'u IIFE başında `var w = window` ile yakalar. Bu, Node.js test ortamında `global.window` geçici olarak set edilip restore edildiğinde router'ın çalışmaya devam etmesini sağlar.

### 4.3 Router Self-Referanslı Navigate

`dispatch()` yönlendirme kararı verdiğinde `Router.navigate()` çağırır (yerel `navigate` fonksiyonu değil). Bu, test sırasında `R.navigate = spy` atamasının çalışmasını sağlar.

### 4.4 Güvenlik Kısıtlamaları

- Token localStorage/sessionStorage'a yazılmaz
- Session ID hiçbir zaman JavaScript'e expose edilmez
- `document.cookie` okunmaz
- `innerHTML`'e kullanıcı verisi doğrudan interpolate edilmez
- Parola hiçbir zaman loglanmaz
- `window.kpyDesktop` (Electron) referansı yoktur

---

## 5. Boot Sequence

`main.js`'in sunucu açılışında yaptıkları sırası:

```
1. GET /api/v1/health
   → Başarısız: Kurtarma ekranı göster (retry butonu)
   → Başarılı: Devam et

2. GET /api/v1/auth/bootstrap
   → requiresFirstAdmin=true: State'e yaz, setup rotasına git
   → requiresFirstAdmin=false: Devam et

3. GET /api/v1/auth/me
   → 200: currentUser + permissions State'e yaz, authStatus='authenticated'
   → 401: authStatus='unauthenticated'

4. window.addEventListener('hashchange', dispatch)
5. Router.dispatch() — ilk rota işlemesi
```

---

## 6. Router Auth Guard Mantığı

```
requiresFirstAdmin=true       → setup (her rotadan)
authStatus='unauthenticated'  → login (her rotadan)
authStatus='authenticated' +
  mustChangePassword=true     → change-password (her rotadan)
authStatus='authenticated' +
  rota: setup/login/change-password → dashboard
```

---

## 7. Test Mimarisi

### 7.1 IIFE Modüllerini Node.js'te Test Etme

Browser IIFE'leri Node.js'te test etmek için iki farklı desen kullanıldı:

**makeClient deseni** (api-client.test.js):
```javascript
function makeClient(mockFetch, stateOverride) {
  global.fetch = mockFetch;
  global.window = mockWindow;
  new Function(CLIENT_CODE)();
  return { client, done: () => { /* restore */ } };
}
// Her test: try { await ... } finally { done(); }
```
`done()` tüm async işlem tamamlanana kadar çağrılmaz; `global.fetch` korunur.

**loadRepo deseni** (repositories.test.js):
```javascript
function loadRepo(filename, apiSpy) {
  const mockWindow = { KPYApp: { ApiClient: apiSpy } };
  new Function('window', code)(mockWindow);
  return mockWindow.KPYApp;
}
```
Repository'ler `window` parametresi alır; global kirlilik yok.

**loadModuleWithGlobal deseni** (frontend-security.test.js):
```javascript
function loadModuleWithGlobal(filePath, mockWindow) {
  global.window = mockWindow;
  try { new Function(code)(); } finally { global.window = savedWindow; }
}
```
Router `var w = window` ile yükleme anında yakalar, restore sonrası çalışmaya devam eder.

---

## 8. Test Sonuçları

### 8.1 Yeni Test Dağılımı

| Test Dosyası | Geçen | Başarısız | Kapsam |
|-------------|-------|-----------|--------|
| frontend-static.test.js | 10 | 0 | Static serving, SPA fallback, health |
| api-client.test.js | 10 | 0 | GET/POST/PUT, credentials, hata yönetimi |
| repositories.test.js | 34 | 0 | AuthRepository (10), UsersRepository (6), CompaniesRepository (8) |
| frontend-security.test.js | 21 | 0 | HTML/JS güvenlik, router auth guard, retry |
| **Toplam** | **65** | **0** | — |

### 8.2 Tam Test Geçmişi

```
ℹ tests 475
ℹ suites 13
ℹ pass  475
ℹ fail  0
```

---

## 9. Güvenlik Kontrol Listesi

| Kontrol | Durum |
|---------|-------|
| index.html inline script yok | ✅ |
| index.html inline event handler yok (onclick= vb.) | ✅ |
| Frontend JS Electron (kpyDesktop) referansı yok | ✅ |
| Frontend JS DATABASE_URL içermiyor | ✅ |
| Frontend JS SESSION_SECRET içermiyor | ✅ |
| Auth token localStorage'a yazılmıyor | ✅ |
| Auth token sessionStorage'a yazılmıyor | ✅ |
| Kullanıcı verisi innerHTML'e interpolate edilmiyor | ✅ |
| Parola console.log'a geçmiyor | ✅ |
| Session cookie HttpOnly (backend enforced) | ✅ |
| API yanıtında hash/salt yok (backend enforced) | ✅ |
| Dizin geçişi 404 döner | ✅ |
| API 404'ü JSON, frontend 404'ü HTML döner | ✅ |

---

## 10. SPA Fallback Kararları

### 10.1 Accept Header Davranışı

| Accept Header | Durum |
|--------------|-------|
| (boş — tarayıcı doğrudan navigasyon) | index.html döner |
| `*/*` (supertest varsayılanı) | index.html döner |
| `text/html` | index.html döner |
| `text/html, application/xhtml+xml, */*` (tarayıcı) | index.html döner |
| `application/json` | next() → 404 |

### 10.2 Uzantı Filtresi

| Path | Davranış |
|------|----------|
| `/` | SPA → index.html |
| `/dashboard` | SPA → index.html |
| `/companies/123` | SPA → index.html |
| `/favicon.ico` | express.static (varsa) → sonra 404 |
| `/package.json` | Uzantı `.json` → next() → 404 |
| `/assets/../../.env` | normalize → `/.env` → uzantı filtresi → 404 |

---

## 11. Repository Katmanı Tasarım Kararları

### 11.1 Kimlik Doğrulama

- Token saklanmaz
- `document.cookie` okunmaz
- Tüm istekler `credentials: 'include'` ile gönderilir
- Session cookie browser tarafından otomatik yönetilir

### 11.2 Şirket Güncelleme — PUT vs PATCH

`CompaniesRepository.update()` `PUT` kullanır. Backend sözleşmesi tam kaynak değiştirme (PUT) gerektirir. `PATCH` kullanılmaz.

### 11.3 URL Kodlaması

Tüm repository'ler path parametrelerini `encodeURIComponent()` ile kodlar. Query parametreleri `URLSearchParams` ile oluşturulur.

### 11.4 ApiClient — 401 Otomatik İşleme

401 yanıt aldığında ApiClient otomatik olarak:
```javascript
State.set('authStatus', 'unauthenticated');
State.set('currentUser', null);
```
yapar. Router bu state değişikliğini izler ve login sayfasına yönlendirir.

---

## 12. Düzeltilen Hatalar

### 12.1 WEB_PUBLIC Yolu

- Hatalı: `path.resolve(__dirname, '..', '..', '..', 'web', 'public')` → proje kökü + web/public (mevcut değil)
- Düzeltildi: `path.resolve(__dirname, '..', '..', 'web', 'public')` → `apps/web/public` ✓

### 12.2 `global.fetch` Async Kapsam Sorunu

API client testi `global.fetch`'i test tamamlanmadan restore ediyordu. `makeClient()` + `done()` deseniyle çözüldü; `done()` `finally` bloğunda çağrılır.

### 12.3 Router `window` Kapanma Sorunu

Router `window`'u serbest değişken olarak kullanıyordu; `loadModuleWithGlobal` restore sonrası `dispatch()` çağrıldığında `window` undefined oluyordu. `var w = window` ile IIFE başında yakalama yapılarak çözüldü.

### 12.4 Router Navigate Spy Sorunu

`dispatch()` yerel `navigate()` fonksiyonunu çağırıyordu; testlerde `R.navigate = spy` ataması çalışmıyordu. `Router.navigate(targetRoute)` self-referansıyla çözüldü.

### 12.5 Directory Traversal → SPA 200

`/assets/../../package.json` → normalize → `/package.json` → SPA fallback → 200 dönüyordu. Uzantı filtresi (`path.extname` kontrolü) eklenerek çözüldü.

### 12.6 `new Pool()` ile healthCheck Eksikliği

`frontend-static.test.js` ve `frontend-security.test.js` raw `pg.Pool()` kullanıyordu; bu nesnenin `healthCheck()` metodu yoktur. Mock pool deseniyle çözüldü: `{ healthCheck: async () => true }`.

---

## 13. Yeni npm Scriptleri

```json
"test": "node --test --test-concurrency=1 apps/api/tests/*.test.js apps/web/tests/*.test.js",
"test:web-static": "node --test apps/web/tests/frontend-static.test.js",
"test:web-repositories": "node --test apps/web/tests/api-client.test.js apps/web/tests/repositories.test.js",
"test:web-security": "node --test apps/web/tests/frontend-security.test.js"
```

---

## 14. app.js Değişikliği — Tam Middleware Zinciri

```
1. Request ID (X-Request-Id header)
2. Helmet (güvenlik başlıkları)
3. CORS
4. express.json (1mb limit)
5. Session (injectable, opsiyonel)
6. /api/v1/health
7. /api/v1/auth, /api/v1/users, /api/v1/companies (injectable)
   Extra routes (test injection)
8a. express.static(WEB_PUBLIC, { index: false })
8b. SPA fallback (app.use — GET, !api/*, Accept koşulu, uzantı filtresi)
9. 404 handler (API → JSON, Frontend → 404.html veya JSON)
10. Central error handler
```

`skipStatic` seçeneği var: testler bu seçenekle statik sunmayı devre dışı bırakabilir.

---

## 15. Frontend Rota Haritası

| Hash | Ekran | Auth Koşulu |
|------|-------|------------|
| `#setup` | İlk admin oluşturma | requiresFirstAdmin=true |
| `#login` | Giriş | unauthenticated |
| `#change-password` | Parola değişimi | authenticated + mustChangePassword |
| `#dashboard` | Dashboard | authenticated |
| `#companies` | Firma listesi | authenticated + companies.view |
| `#users` | Kullanıcı yönetimi | authenticated + users.manage |

---

## 16. Kapsam Dışı (WEB-06A)

Aşağıdakiler kapsam dışında bırakıldı ve WEB-06B'ye ertelendi:

- Firma listesi, detay, form UI (WEB-06B)
- Kullanıcı yönetimi UI (WEB-06B)
- PWA / Service Worker (WEB-09)
- IndexedDB / Çevrimdışı (WEB-10)
- CSRF (WEB-07)
- Rate limiter (WEB-07)
- Redis session store
- Gerçek demo kullanıcısı/firma verisi

---

## 17. Dosya Boyutları

| Dosya | Satır |
|-------|-------|
| api-client.js | ~90 |
| router.js | ~89 |
| state.js | ~50 |
| dom.js | ~60 |
| auth.repository.js | ~55 |
| users.repository.js | ~55 |
| companies.repository.js | ~65 |
| main.js | ~110 |

---

## 18. Korunan Güvenlik Kısıtlamaları

Önceki aşamalardan gelen güvenlik kısıtlamaları WEB-06A boyunca korundu:

| Kısıtlama | Korundu mu? |
|-----------|------------|
| Masaüstü proje değiştirilmedi | ✅ |
| Gerçek public şemaya test kullanıcısı yazılmadı | ✅ |
| Yeni runtime paketi kurulmadı | ✅ |
| Plaintext parola DB'ye yazılmadı | ✅ |
| Hash/salt response'a girmedi | ✅ |
| Plaintext parola loglanmadı | ✅ |
| DATABASE_URL response'a sızmadı | ✅ |
| SESSION_SECRET response'a sızmadı | ✅ |
| PostgreSQL hata mesajı response'a sızmadı | ✅ |

---

## 19. CSS Renk Sistemi (T-ERA)

```css
--color-primary:       #0d2260;  /* Navy */
--color-secondary:     #00b4c8;  /* Teal */
--color-white:         #ffffff;
--color-bg:            #f5f6fa;
--color-surface:       #ffffff;
--color-border:        #e2e8f0;
--color-text-primary:  #1a202c;
--color-text-secondary:#64748b;
--color-success:       #10b981;
--color-error:         #ef4444;
--color-warning:       #f59e0b;
```

---

## 20. Tek Köken Mimarisi

Frontend ve API aynı Express sunucusundan çalışır:

```
http://localhost:3000/
├── /api/v1/*           → Express API routes
├── /assets/css/*       → express.static
├── /assets/js/*        → express.static
├── /assets/images/*    → express.static
├── /                   → SPA (index.html)
└── /any/other/path     → SPA (index.html)
```

Avantajları:
- CORS sorunları yok
- Session cookie `SameSite=Strict` ile doğal çalışır
- Token yönetimi gereksiz
- Geliştirme/production ortamı farkı yok

---

## 21. Bootstrap Akışı

İlk kez açıldığında uygulama:
1. `GET /api/v1/health` — sunucu canlı mı?
2. `GET /api/v1/auth/bootstrap` — `requiresFirstAdmin: true` ise setup ekranı
3. Admin oluşturulunca otomatik giriş yapılır
4. `mustChangePassword: true` ise change-password ekranı
5. Dashboard'a yönlendirilir

---

## 22. Manuel Doğrulama Talimatları

```bash
# Sunucuyu başlat
npm run dev

# Browser'da aç
http://localhost:3000/

# Beklenen: "İlk Yönetici Hesabını Oluştur" ekranı (eğer admin yoksa)
# Beklenen: Login ekranı (eğer admin varsa)
```

Statik dosyalar test edilebilir:
```bash
npm run test:web-static
npm run test:web-repositories
npm run test:web-security
```

---

## 23. Sonraki Adım: WEB-06B

WEB-06B aşamasında tamamlanacaklar:
- Firma listesi view (arama, filtreleme, sayfalama)
- Firma oluşturma/düzenleme/arşivleme formu
- Kullanıcı yönetimi view (rol değiştirme, aktif/pasif)
- Shell'e yeni rota kayıtları
- Client-side form doğrulama (Türkçe hata mesajları)

---

## 24. Düzeltme — Manuel Doğrulamada Bulunan Hata (WEB-06A Sonrası)

### Semptom

İlk admin oluştururken tarayıcıda:
```
pool.connect is not a function
```
hatası ile 500 yanıt döndü.

### Kök Neden

Test mock pool nesneleri `connect()` metoduna sahipken, production `pool.js` modülü yalnızca `{ query, healthCheck, closePool }` dışa aktarıyordu. `auth.service.js`, `users.service.js` ve `company.service.js` transaction işlemleri için `pool.connect()` çağırıyor. Ek olarak `server.js` `usersRouter` ve `companiesRouter` inject etmiyordu.

### Yapılan Düzeltmeler

| Dosya | Değişiklik |
|-------|-----------|
| `apps/api/src/database/pool.js` | `async function connect() { return getPool().connect(); }` eklendi ve export edildi |
| `apps/api/src/server.js` | `createUsersRouter` ve `createCompaniesRouter` import edildi; her ikisi de `createApp()`'a inject edildi |
| `apps/api/tests/database.test.js` | Test 1 güncellendi — `connect` de kontrol ediliyor |

### Eklenen Regresyon Testleri

**`apps/api/tests/database-adapter.test.js`** (11 yeni test, izole PostgreSQL şeması):

| Test | Kapsam |
|------|--------|
| 1–4 | Statik: `connect`, `query`, `healthCheck`, `closePool` export kontrol |
| 5 | `dbPool.connect()` client döndürür, `query` ve `release` vardır |
| 6 | `connect()` üzerinden BEGIN/COMMIT transaction çalışır |
| 7 | Health check `connect()` kullanımından sonra çalışmaya devam eder |
| 8 | Hassas bağlantı bilgileri hata mesajına girmez |
| 9 | `createFirstAdmin` `pool.connect is not a function` hatası oluşturmaz (izole şema) |
| 10 | `createFirstAdmin` gerçek adapter ile başarıyla tamamlanır (izole şema) |
| 11 | `login` transaction gerçek adapter ile başarıyla tamamlanır (izole şema) |

Tüm regresyon testleri izole PostgreSQL şemasında çalışır. Public `users` tablosuna kayıt yazılmaz.

### Yeni Toplam Test Sonucu

```
ℹ tests 486
ℹ suites 16
ℹ pass  486
ℹ fail  0
```

### Manuel Tarayıcı Doğrulaması

`npm run dev` başlatıldıktan sonra `http://localhost:3000/` adresinde:
- Eğer hiç admin yoksa: **"İlk Yönetici Hesabını Oluştur"** formu görünür
- Form doldurunca admin oluşturulur ve dashboard'a yönlendirilir
- Kullanıcı tarayıcıdaki setup formundan bizzat admin oluşturur; Claude veya test kodu gerçek admin oluşturmaz

---

## 25. Kabul Kriterleri Özeti

| Kriter | Durum |
|--------|-------|
| `GET /` → 200 HTML | ✅ |
| Static dosyalar serve edilir | ✅ |
| SPA fallback çalışır | ✅ |
| Dizin geçişi engellenir | ✅ |
| API 404 → JSON | ✅ |
| Frontend 404 → HTML | ✅ |
| index.html inline script/handler yok | ✅ |
| Token localStorage'a yazılmaz | ✅ |
| Router auth guard çalışır | ✅ |
| Router spy testable | ✅ |
| pool.connect is not a function hatası giderildi | ✅ |
| usersRouter ve companiesRouter production'a inject edildi | ✅ |
| 65 frontend testi geçiyor | ✅ |
| 11 adapter regresyon testi geçiyor | ✅ |
| 486/486 toplam test geçiyor | ✅ |
| Yeni runtime paketi yok | ✅ |
| Gerçek DB'ye test verisi yazılmadı | ✅ |
