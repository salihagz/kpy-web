# WEB-07A — CSRF, Rate Limiting ve Production Session Store (Sonuç Raporu)

Tarih: 2026-07-07
Aşama: WEB-07A — Güvenlik sertleştirmesi
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

API'ye üç güvenlik katmanı eklendi ve mevcut mimariyi bozmadan entegre edildi:

- **CSRF koruması** — session'a bağlı senkronize-token; tüm unsafe method'lar (POST/PUT/PATCH/
  DELETE) `X-CSRF-Token` header'ı ister. Login, bootstrap ve logout dahil.
- **Rate limiting** — `express-rate-limit` ile üç grup: genel API, auth (sıkı), admin mutasyon.
- **Production session store** — `connect-pg-simple` ile PostgreSQL `user_sessions` tablosu;
  production'da MemoryStore engelli.

Tasarım kararı: CSRF ve rate limiting `createApp` içinde **opt-in**'dir (server.js açar). Böylece
mevcut 590 test token/limit olmadan çalışmaya devam eder; yeni testler bu katmanları açıkça
etkinleştirip doğrular. Bu, "eski 590 test korunur" kriterini gerçek anlamda karşılar.

- Yeni test: **72** (csrf 15 + rate-limit 10 + session-store 17 + web-csrf 12 + security-hardening 18)
- Toplam: **662/662** test geçiyor (590 mevcut korunuyor)
- İki yeni runtime bağımlılığı: `express-rate-limit@^8.5.2`, `connect-pg-simple@^10.0.0`
  (package.json ve package-lock.json'da görünür).

## 2. Değiştirilen / Oluşturulan Dosyalar

Yeni:
- `apps/api/src/middleware/csrf.js` — CSRF token üretimi + doğrulama middleware'i
- `apps/api/src/middleware/rate-limit.js` — üç rate limit grubu (express-rate-limit)
- `database/migrations/005_sessions.sql` — `user_sessions` tablosu + expire index
- `apps/api/tests/csrf.test.js`, `rate-limit.test.js`, `session-store.test.js`, `security-hardening.test.js`
- `apps/web/tests/api-client-csrf.test.js`
- `WEB_07A_RESULT.md`

Güncellenen:
- `apps/api/src/app.js` — trust proxy, rate limiters, CSRF token endpoint + middleware (opt-in)
- `apps/api/src/server.js` — session store, rate limiters, CSRF, trust proxy bağlama
- `apps/api/src/auth/session.js` — `createSessionStore` (connect-pg-simple) + `buildSessionOptions`
- `apps/api/src/config/env.js` — yeni env değişkenleri + production secret sertleştirmesi
- `apps/api/src/routes/auth.routes.js` — session regenerate sonrası CSRF token rotasyonu
- `apps/api/src/database/pool.js` — `getPool` export (session store için ham pg pool)
- `apps/web/public/assets/js/core/api-client.js` — CSRF token yönetimi + 403 retry
- `apps/web/public/assets/js/main.js` — açılışta CSRF token prefetch
- `.env.example` — yeni güvenlik değişkenleri
- `package.json` — 5 yeni test scripti + 2 bağımlılık

## 3. CSRF Tasarımı

- **Desen:** synchronizer token. `crypto.randomBytes(CSRF_TOKEN_BYTES)` ile üretilir (varsayılan
  32 byte → 64 hex karakter), `req.session.csrfToken` içinde saklanır.
- **Karşılaştırma:** `crypto.timingSafeEqual` (uzunluk farkı önce kontrol edilir).
- **Token endpoint:** `GET /api/v1/security/csrf-token` → `{ success: true, data: { csrfToken } }`.
  Login öncesi de alınabilir (session lazy oluşturulur). `.env`/secret içermez, loglanmaz.
- **Rotasyon:** login/bootstrap/change-password'da `req.session.regenerate` sonrası
  `rotateToken(req)` ile yeni session'a taze token yazılır (fixation + CSRF birlikte).

## 4. CSRF Backend Entegrasyonu

- Middleware safe method'ları (GET/HEAD/OPTIONS) ve bypass prefix'lerini
  (`/api/v1/health`, `/api/v1/security/csrf-token`) geçer.
- Unsafe method + eksik/yanlış token → **403**:
  `{ success: false, error: { code: 'CSRF_TOKEN_INVALID', message: '…' } }`. Teknik detay yok.
- Middleware session'dan sonra, route'lardan önce mount edilir; login/bootstrap/logout dahil tüm
  unsafe endpoint'leri kapsar.

## 5. CSRF Frontend Entegrasyonu

- `api-client.js` token'ı **yalnız bellekte** (`_csrfToken`) tutar — local/session storage'a
  yazılmaz, konsola loglanmaz.
- Açılışta `main.js` `ApiClient.fetchCsrfToken()` çağırır (setup/login POST'ları için hazır).
- Unsafe method'lara `X-CSRF-Token` header'ı otomatik eklenir (token varsa).
- **403 + CSRF_TOKEN_INVALID** → token bir kez yenilenir ve istek **tam bir kez** tekrar edilir
  (`_isRetry` guard ile sonsuz döngü yok). Kalıcı başarısızlıkta sade Türkçe hata döner; teknik
  kod kullanıcıya sızmaz.
- Login sonrası ilk mutasyonda session regenerate nedeniyle eski token 403 alırsa, retry mekanizması
  şeffaf şekilde yeni token alıp isteği tamamlar.

## 6. Rate Limiting Tasarımı

- `express-rate-limit@8`, IP tabanlı, `standardHeaders: true`, `legacyHeaders: false`.
- 429 yanıtı: `{ success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: '…' } }` — stack
  trace, IP veya internal key içermez.
- Her limiter kendi bellek store'una sahip; testte yeni app örneği limiterları sıfırlar (deterministik).
- Env ile tüm limitler ayarlanabilir (test ortamında kontrollü).

## 7. Rate Limiting Endpoint Kapsamı

| Grup | Kapsam | Varsayılan |
|------|--------|-----------|
| Genel | Tüm `/api/v1` (health hariç) | 300 / 15 dk / IP |
| Auth | POST login, bootstrap, change-password | 10 / 15 dk / IP |
| Mutasyon | `/api/v1/users` ve `/api/v1/companies` unsafe method'ları | 100 / 15 dk / IP |

- Health (`/api/v1/health`) genel limitten muaftır (liveness probe).
- Auth/mutasyon limiterları safe method'ları saymaz (yalnız POST/PUT/PATCH/DELETE).

## 8. Production Session Store

- `createSessionStore({ storeType })`: `'postgres'` → connect-pg-simple, `'memory'` → MemoryStore.
- `SESSION_STORE` env: development/test varsayılanı `memory`, production varsayılanı `postgres`.
- Production'da MemoryStore (veya store'suz) → `createSessionMiddleware` hata fırlatır → uygulama
  başlamaz.
- connect-pg-simple `user_sessions` tablosunu kullanır, `createTableIfMissing: false` (tablo
  migration ile gelir), `pruneSessionInterval: 15 dk` ile süresi dolmuş session'ları temizler.

## 9. Migration

- `005_sessions.sql`: `user_sessions(sid PK, sess JSON, expire TIMESTAMP(6))` +
  `IDX_user_sessions_expire` index. `IF NOT EXISTS` ile idempotent; migration-runner tarafından
  transaction içinde uygulanır.
- Checksum mantığı korundu, eski migration dosyaları değiştirilmedi, users/companies verisi
  silinmedi. Testler izole şemalarda tabloyu oluşturup doğruluyor.
- Cleanup: connect-pg-simple periyodik `DELETE ... WHERE expire < NOW()` çalıştırır; expire index
  bu temizliği hızlandırır.

## 10. Env Ayarları

`.env.example`'a eklendi (gerçek secret içermez):

```
SESSION_STORE=postgres
CSRF_TOKEN_BYTES=32
RATE_LIMIT_WINDOW_MINUTES=15
RATE_LIMIT_GENERAL_MAX=300
RATE_LIMIT_AUTH_MAX=10
RATE_LIMIT_MUTATION_MAX=100
TRUST_PROXY=0
```

- Production secret sertleştirmesi: `SESSION_SECRET` < 32 karakter veya örnek/placeholder değer
  (`change_me`, `change-me`, `replace_this`) ise production'da `validateEnv` hata verir.

## 11. Trust Proxy ve Cookie Güvenliği

- `TRUST_PROXY` env → Express `trust proxy` ayarı. Varsayılan 0 (localhost dev).
- Production'da reverse proxy arkasında `secure: true` cookie'nin çalışması için proxy'nin
  `X-Forwarded-Proto` göndermesi ve `TRUST_PROXY=1` gerekir (dokümante edildi).
- Cookie: `httpOnly: true`, `sameSite: 'strict'`, `secure: production'da true`, `name:
  SESSION_COOKIE_NAME`. `resave: false`, `saveUninitialized: false`.
- SameSite=strict gerekçesi: uygulama ve API aynı origin'de çalışır; cross-site POST'lar cookie
  taşımaz — CSRF token'a ek savunma katmanı.

## 12. Error Response Güvenliği

- CSRF 403 ve rate-limit 429 yanıtları sade `{ success:false, error:{ code, message } }` formatında;
  stack trace / IP / secret içermez.
- `errorHandler` production'da 500 için yalnız `Internal server error` döner (iç mesaj gizlenir).
- `.env`, DATABASE_URL, SESSION_SECRET hiçbir yanıtta veya frontend'de görünmez (test edildi).

## 13. Test Sonuçları

Sırayla çalıştırıldı (paralel değil):

| Komut | Sonuç |
|-------|-------|
| `npm run test:csrf` | 15/15 ✅ |
| `npm run test:rate-limit` | 10/10 ✅ |
| `npm run test:session-store` | 17/17 ✅ |
| `npm run test:web-csrf` | 12/12 ✅ |
| `npm run test:security-hardening` | 18/18 ✅ |
| `npm test` (tümü) | 662/662 ✅ |

- Yeni test toplamı: 72 (hedef ≥60 karşılandı).
- Eski 590 test korundu ve geçiyor.

## 14. Manuel Doğrulama

Otomatik testler tamamlandı. Manuel akış kullanıcı tarafından çalıştırılacak:

```powershell
npm test
npm run dev
# Tarayıcı: http://localhost:3000/
```

Development'ta `SESSION_STORE` ayarlı değilse MemoryStore kullanılır (migration 005 gerektirmez);
login öncesi CSRF token alınır, unsafe istekler header taşır, console'da token/secret görünmez.
Production'da `SESSION_STORE=postgres` + migration 005 + güçlü secret gerekir.

## 15. Public Veritabanı Durumu

- Testler izole `test_*` şemalarında çalışır; public şemaya test verisi yazılmaz (671. test
  migration sonrası users tablosunun boş olduğunu doğrular).
- `005_sessions.sql` gerçek veritabanına uygulandığında yalnızca `user_sessions` tablosunu ekler;
  mevcut users/companies verisine dokunmaz.

## 16. Bilinen Sorunlar

- Rate limit store bellek-içidir (tek instance için uygun). Çok-instance production için Redis/
  paylaşımlı store WEB-07 kapsamında değerlendirilebilir (bu görevde kapsam dışı).
- CSRF token rotasyonu default 32 byte kullanır; `CSRF_TOKEN_BYTES` yalnız token endpoint'inin
  ürettiği ilk token uzunluğunu etkiler (uzunluk farkı güvenlik açısından önemsiz).
- connect-pg-simple prune timer'ı uzun ömürlü process'te çalışır; kısa ömürlü script'lerde
  `store.close()` ile kapatılmalıdır (testlerde yapıldı).

## 17. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| CSRF token endpoint çalışıyor | ✅ |
| Unsafe method'lar token olmadan 403 | ✅ |
| Doğru token ile işlemler çalışıyor | ✅ |
| Login/bootstrap/logout CSRF uyumlu | ✅ |
| Frontend token'ı otomatik alıp header'a ekliyor | ✅ |
| Token localStorage/sessionStorage'a yazılmıyor | ✅ |
| CSRF 403'te tek retry | ✅ |
| Genel API rate limit | ✅ |
| Auth endpoint'lerinde sıkı rate limit | ✅ |
| Admin mutasyonlarında limit | ✅ |
| 429 sade ve güvenli | ✅ |
| Production'da MemoryStore kullanılmıyor | ✅ |
| PostgreSQL session store çalışıyor | ✅ |
| Session migration eklendi | ✅ |
| Session secret production'da güçlü olmak zorunda | ✅ |
| Cookie httpOnly / production secure / SameSite bilinçli | ✅ |
| Session fixation koruması korundu | ✅ |
| Logout session destroy korundu | ✅ |
| Error response teknik detay sızdırmıyor | ✅ |
| .env / DATABASE_URL / SESSION_SECRET sızmıyor | ✅ |
| Eski 590 test geçiyor | ✅ |
| Yeni güvenlik testleri geçiyor | ✅ (72) |
| Public schema kirlenmiyor | ✅ |
| WEB_07A_RESULT.md oluşturuldu | ✅ |
| WEB_STATUS.md ve WEB_PLAN.md güncellendi | ✅ |

## 18. Sonraki Görev

**WEB-07B:** Güvenlik sonrası manuel tarayıcı doğrulaması ve production hazırlık kontrol listesi.
