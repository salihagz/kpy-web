# PRODUCTION_CHECKLIST — KPY Web System

Son güncelleme: 2026-07-07 (WEB-07B)

Bu belge, KPY Web System'i production ortamına almadan önce yapılması gereken kontrolleri
listeler. Hiçbir gerçek secret veya gerçek veritabanı bilgisi içermez; tüm değerler placeholder'dır.

---

## 1. Amaç

WEB-07A ile eklenen güvenlik katmanlarının (CSRF, rate limiting, PostgreSQL session store,
trust proxy, secure cookie) production ortamında doğru yapılandırıldığını garanti altına almak
ve deployment öncesi tekrarlanabilir bir kontrol listesi sağlamak.

## 2. Mevcut Sistem Durumu

- API: Express 5 + PostgreSQL (pg). Auth, users, companies modülleri hazır.
- Güvenlik: CSRF (session-bağlı token), rate limiting (express-rate-limit), session store
  (connect-pg-simple), helmet, CORS (credentials), secure cookie.
- Migration versiyonu: 5 (`005_sessions.sql` dahil).
- Test: 672/672 geçiyor (662 WEB-07A + 10 smoke).
- Frontend: vanilla JS SPA, api-client CSRF token'ı bellekte tutar, unsafe isteklere header ekler.

## 3. Zorunlu Environment Değişkenleri

> Gerçek değerleri güvenli bir secret yöneticisinde saklayın; repoya veya loglara yazmayın.

| Değişken | Örnek (placeholder) | Development | Production | Not |
|----------|---------------------|-------------|-----------|-----|
| `NODE_ENV` | `production` | `development` | `production` | production secure cookie + pg store zorunlu kılar |
| `DATABASE_URL` | `postgresql://USER:PASS@HOST:5432/DBNAME` | yerel DB | ayrı, en az yetkili DB kullanıcısı | secret; loglanmaz |
| `SESSION_SECRET` | `<64+ hex rastgele>` | ≥32 char | güçlü rastgele, placeholder yasak | `change_me/replace_this` içerirse prod başlamaz |
| `SESSION_COOKIE_NAME` | `kpy.sid` | `kpy.sid` | `kpy.sid` | teknoloji sızdırmayan ad |
| `SESSION_TTL_MINUTES` | `480` | `480` | kuruma göre | cookie + session ömrü (dk) |
| `SESSION_STORE` | `postgres` | `memory` (varsayılan) | `postgres` | prod'da `memory` → uygulama başlamaz |
| `TRUST_PROXY` | `1` | `0` | proxy varsa `1`, yoksa `0` | secure cookie için proxy X-Forwarded-Proto göndermeli |
| `RATE_LIMIT_WINDOW_MINUTES` | `15` | `15` | `15` | limit penceresi |
| `RATE_LIMIT_GENERAL_MAX` | `300` | `300` | trafiğe göre | tüm /api/v1 (health hariç) |
| `RATE_LIMIT_AUTH_MAX` | `10` | `10` | `10` (sıkı) | login/bootstrap/change-password |
| `RATE_LIMIT_MUTATION_MAX` | `100` | `100` | trafiğe göre | users/companies yazma |
| `CSRF_TOKEN_BYTES` | `32` | `32` | `32` (veya üstü) | token entropi (byte) |
| `CORS_ORIGIN` | `https://ORNEK-ALAN.com` | `http://localhost:3000` | gerçek https origin | tam origin; cookie'li istek için kritik |
| `PORT` | `3000` | `3000` | proxy arkası port | — |

## 4. Veritabanı Migration Adımları

```powershell
# 1. Migration durumunu görüntüle (read-only)
npm run migrate:status

# 2. Bekleyen migration'ları uygula (005_sessions.sql dahil)
npm run migrate

# 3. Tekrar durum kontrolü — tümü "applied" olmalı (001..005)
npm run migrate:status
```

- `005_sessions.sql` `user_sessions(sid, sess, expire)` tablosunu ve `IDX_user_sessions_expire`
  index'ini oluşturur. Idempotent (`IF NOT EXISTS`) ve transaction-safe.
- Eski migration dosyaları DEĞİŞTİRİLMEMELİDİR (checksum uyuşmazlığı deployment'ı durdurur).
- Migration mevcut users/companies verisine dokunmaz.

## 5. Session Store Kontrolü

- [ ] `SESSION_STORE=postgres` ayarlı.
- [ ] `005_sessions.sql` production DB'ye uygulandı (`user_sessions` tablosu mevcut).
- [ ] Uygulama başlangıç logunda `session store = postgres` görünüyor.
- [ ] `NODE_ENV=production` iken MemoryStore ile başlatma denemesi hata veriyor (beklenen davranış).
- [ ] Süresi dolmuş session temizliği: connect-pg-simple `pruneSessionInterval` (15 dk) çalışıyor;
  gerekirse harici cron `DELETE FROM user_sessions WHERE expire < NOW()` çalıştırabilir.

## 6. CSRF Kontrolü

- [ ] `GET /api/v1/security/csrf-token` token döndürüyor (`{ success, data.csrfToken }`).
- [ ] Token'sız/yanlış token ile unsafe istek (POST/PUT/PATCH/DELETE) 403 `CSRF_TOKEN_INVALID`.
- [ ] Login/bootstrap/logout CSRF korumasından geçiyor.
- [ ] Frontend açılışta token alıyor; unsafe isteklerde `X-CSRF-Token` header'ı gidiyor.
- [ ] CSRF 403 durumunda frontend token'ı bir kez yenileyip isteği tek sefer retry ediyor.
- [ ] Token yalnız bellekte; localStorage/sessionStorage'da ve console'da görünmüyor.

## 7. Rate Limit Kontrolü

- [ ] Genel limit tüm `/api/v1` isteklerine uygulanıyor; `/api/v1/health` muaf.
- [ ] Auth endpoint'lerinde sıkı limit (varsayılan 10/15dk).
- [ ] Admin mutasyon endpoint'lerinde limit (varsayılan 100/15dk).
- [ ] 429 yanıtı sade: `{ success:false, error:{ code:'RATE_LIMIT_EXCEEDED', message } }`;
  stack trace / IP / internal key içermiyor.
- [ ] Çok-instance dağıtımda limitlerin instance başına olduğu biliniyor (paylaşımlı store bu
  aşamada kapsam dışı — bkz. Bilinen Riskler).

## 8. Cookie ve Trust Proxy Ayarları

- [ ] `NODE_ENV=production` → cookie `secure: true`.
- [ ] Cookie `httpOnly: true`, `sameSite: strict`.
- [ ] Reverse proxy (nginx/traefik/ALB) arkasındaysa `TRUST_PROXY=1` ve proxy `X-Forwarded-Proto`
  gönderiyor; aksi halde secure cookie set edilmez ve login döngüye girer.
- [ ] Proxy yoksa (doğrudan HTTPS) `TRUST_PROXY=0`.
- [ ] TLS/HTTPS sonlandırma yapılandırıldı (secure cookie yalnız HTTPS'te gönderilir).

## 9. Güvenli Secret Yönetimi

- [ ] `SESSION_SECRET` en az 32 karakter, kriptografik olarak rastgele.
- [ ] Placeholder değer kullanılmıyor (`change_me`, `change-me`, `replace_this` → prod başlamaz).
- [ ] Secret'lar env/secret manager'da; repoda, imajda veya logda değil.
- [ ] `.env` dosyası `.gitignore`'da (repoya girmez).
- [ ] `.env.example` yalnızca placeholder içeriyor.

## 10. Log Güvenliği

- [ ] CSRF token, plaintext parola, `SESSION_SECRET`, `DATABASE_URL` loglanmıyor
  (kaynak kodda `console.*` ile hassas veri yok — security-hardening testleriyle doğrulanıyor).
- [ ] Error handler production'da 500 için yalnız `Internal server error` döndürüyor
  (iç hata mesajı/stack sızmıyor).
- [ ] Uygulama logları (varsa merkezi log sistemi) hassas alanları maskeliyor.

## 11. Public Dosya Güvenliği

- [ ] Statik servis yalnız `apps/web/public` altını sunuyor; `.env` ve kaynak kod erişilemez.
- [ ] `GET /.env` .env içeriği döndürmüyor (404 HTML/JSON).
- [ ] SPA fallback `/api/*` route'larını yutmuyor (API 404 JSON kalıyor).
- [ ] Frontend JS'te `DATABASE_URL`, `SESSION_SECRET`, Electron/IPC/`window.kpyDesktop` yok.

## 12. Smoke Test Komutları

Otomatik smoke (DB'siz, güvenlik bağlanışını doğrular):

```powershell
npm run test:smoke
```

Güvenlik test grupları (mevcut, tekrar yazılmadı — referans):

```powershell
npm run test:csrf
npm run test:rate-limit
npm run test:session-store
npm run test:web-csrf
npm run test:security-hardening
```

Tüm test paketi:

```powershell
npm test        # 672/672 geçmeli
```

Canlı sunucu smoke (manuel, gerçek DB + ayağa kalkmış server):

```powershell
npm run dev
# Başka bir terminalde:
#   GET  http://localhost:3000/api/v1/health              → 200
#   GET  http://localhost:3000/api/v1/security/csrf-token → { success, data.csrfToken }
#   POST http://localhost:3000/api/v1/auth/login (token'sız) → 403
```

## 13. Manuel Tarayıcı Test Listesi

`npm run dev` sonrası `http://localhost:3000/` adresinde:

**Auth:** login ekranı açılıyor → login öncesi CSRF token alınıyor → admin login → sayfa
yenilenince session korunuyor → logout → tekrar login → console'da token/parola/secret yok.

**Firma:** liste yükleniyor → oluşturma → düzenleme → detay → arşivleme → geri alma → arama/filtre
→ API hatası teknik detay göstermiyor.

**Kullanıcı:** liste yükleniyor → yeni kullanıcı → rol değiştirme → aktif/pasif → parola sıfırlama
→ kendi hesabını pasif yapma engeli → son admin koruması.

**CSRF:** unsafe isteklerde `X-CSRF-Token` header'ı görünüyor (DevTools > Network) → token
storage'da yok → CSRF 403'te token yenileme + tek retry → login sonrası ilk mutasyon bozulmuyor.

**Rate limit:** normal kullanımda tetiklenmiyor → art arda çok login denemesi 429 sade mesaj →
429 stack/IP göstermiyor.

## 14. Rollback Planı

- **Kod:** Deployment öncesi mevcut sürüm etiketlenir/yedeklenir; sorun halinde bir önceki
  sürüme dönülür.
- **Migration:** `005_sessions.sql` yalnızca ekleme yapar (yeni tablo). Rollback gerekirse
  uygulama `SESSION_STORE=memory` (veya önceki sürüm) ile çalışabilir; `user_sessions` tablosu
  bırakılabilir (zararsız) veya `DROP TABLE user_sessions` ile kaldırılabilir. Diğer tablolara
  dokunmaz.
- **Session store:** Sorun halinde geçici olarak `SESSION_STORE=memory` + eski sürüm ile hizmet
  sürdürülebilir (aktif session'lar geçersiz olur, kullanıcılar yeniden login olur).
- **Env:** Değişiklikler env düzeyinde geri alınabilir; kod değişikliği gerektirmez.

## 15. Production'a Çıkmadan Önce Son Onay Listesi

- [ ] `NODE_ENV=production`
- [ ] Güçlü `SESSION_SECRET` (placeholder değil)
- [ ] `SESSION_STORE=postgres`
- [ ] `005_sessions.sql` uygulandı (`migrate:status` → 001..005 applied)
- [ ] `DATABASE_URL` doğru, en az yetkili kullanıcı
- [ ] `CORS_ORIGIN` gerçek https origin
- [ ] Proxy varsa `TRUST_PROXY=1` + HTTPS + X-Forwarded-Proto
- [ ] Rate limit değerleri trafiğe uygun
- [ ] `npm test` → 672/672
- [ ] `npm run test:smoke` → geçiyor
- [ ] Manuel tarayıcı test listesi (Bölüm 13) tamam
- [ ] Loglarda secret/token/parola görünmüyor
- [ ] `.env` repoda değil; secret'lar secret manager'da
- [ ] Rollback planı (Bölüm 14) gözden geçirildi

---

Sonraki görev: **WEB-08A** — Visits ve değerlendirme modülü için PostgreSQL şema tasarımı.
