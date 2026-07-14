# WEB_03B_RESULT — Auth Service, Session Store ve Auth Endpoint'leri

Aşama: WEB-03B  
Tarih: 2026-07-02  
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Masaüstü `auth-service.js`'teki auth mantığı PostgreSQL ve Express mimarisine taşındı. 7 auth endpoint'i yazıldı, session middleware eklendi, 85 yeni test geçiyor. Toplam test sayısı 60 → 145. Masaüstü proje değiştirilmedi.

---

## 2. Oluşturulan / Değiştirilen Dosyalar

### Yeni Dosyalar

| Dosya | Açıklama |
|-------|----------|
| `apps/api/src/auth/password.js` | `hashPassword`, `verifyPassword` — Node.js crypto.scrypt, timingSafeEqual |
| `apps/api/src/auth/permissions.js` | `PERMISSIONS` map, `getPermissionsForRole`, `hasPermission` |
| `apps/api/src/auth/session.js` | `createSessionMiddleware` — injectable store, HttpOnly, SameSite=Strict |
| `apps/api/src/validation/auth.validation.js` | `normalizeUsername`, `validateFullName`, `validatePassword` |
| `apps/api/src/services/auth.service.js` | Tüm auth servisi — getBootstrapStatus, createFirstAdmin, login, logout, getCurrentUser, changePassword, writeAuditLog |
| `apps/api/src/routes/auth.routes.js` | `createAuthRouter(pool, opts)` — 7 endpoint |
| `apps/api/src/middleware/requireAuth.js` | `createRequireAuth(pool)` — her istekte DB doğrulama |
| `apps/api/src/middleware/requirePasswordChanged.js` | Zorunlu parola değişimi kontrolü |
| `apps/api/tests/auth.service.test.js` | 31 test (password, validation, permissions, service) |
| `apps/api/tests/auth.api.test.js` | 36 test (HTTP endpoint entegrasyonu) |
| `apps/api/tests/auth.security.test.js` | 18 test (cookie, audit log, güvenlik) |

### Güncellenen Dosyalar

| Dosya | Değişiklik |
|-------|-----------|
| `apps/api/src/app.js` | `createApp(pool, opts)` — session + authRouter + extraRoutes injection; geriye dönük uyumlu |
| `apps/api/src/config/env.js` | `SESSION_SECRET` validasyonu (≥32 karakter), `SESSION_COOKIE_NAME`, `SESSION_TTL_MINUTES` getter'ları |
| `apps/api/src/server.js` | Session middleware ve auth router oluşturma, production kontrolü |
| `.env.example` | `SESSION_SECRET`, `SESSION_COOKIE_NAME`, `SESSION_TTL_MINUTES` eklendi |
| `package.json` | `express-session` bağımlılığı + 3 yeni test scripti |
| `WEB_STATUS.md` | WEB-03B tamamlandı, test baseline güncellendi |
| `WEB_PLAN.md` | WEB-03B tamamlandı, WEB-04 sonraki görev |

---

## 3. Auth Endpoint'leri

| Method | Path | Açıklama |
|--------|------|----------|
| `GET` | `/api/v1/auth/bootstrap` | Sistem durumu (requiresFirstAdmin) |
| `POST` | `/api/v1/auth/bootstrap` | İlk admin oluştur (LOCK TABLE race-safe) |
| `POST` | `/api/v1/auth/login` | Giriş + session regenerate |
| `POST` | `/api/v1/auth/logout` | Çıkış + session destroy |
| `GET` | `/api/v1/auth/me` | Kullanıcı bilgisi + permissions |
| `GET` | `/api/v1/auth/permission/:perm` | İzin kontrolü (requirePasswordChanged korumalı) |
| `POST` | `/api/v1/auth/change-password` | Parola değiştir + session regenerate |

---

## 4. Güvenlik Özellikleri

| Özellik | Uygulama |
|---------|---------|
| Parola hash | crypto.scrypt, 64-byte anahtar, 16-byte rastgele salt |
| Hash karşılaştırma | `crypto.timingSafeEqual` (timing-safe) |
| Cookie güvenliği | HttpOnly + SameSite=Strict + Secure (production) |
| Session fixation | `session.regenerate()` login, bootstrap ve parola değişikliği sonrası |
| SESSION_SECRET | Minimum 32 karakter zorunlu, startup'ta validate |
| Production MemoryStore | Açıkça reddedilir, hata ile durdurulur |
| requireAuth | Her korumalı istekte PostgreSQL'den kullanıcı doğrulama (aktif mi, kilitli mi) |
| Brute force | 5 başarısız giriş = 5 dakika kilit (`locked_until`) |
| Credential leakage | `password_hash`, `password_salt` hiçbir response veya audit log'a girmez |
| Generic hata | Yanlış parola ve olmayan kullanıcı için aynı hata mesajı |

---

## 5. Parola Doğrulama Kuralları

| Kural | Değer |
|-------|-------|
| Minimum uzunluk | 10 karakter |
| Harf zorunlu | En az 1 harf (Türkçe dahil) |
| Rakam zorunlu | En az 1 rakam |
| Username ile aynı olamaz | Evet |
| Mevcut parola ile aynı olamaz | Evet (changePassword) |
| Username format | `^[a-z0-9._-]+$`, 3-50 karakter, trim+lowercase |
| Full name | 3-100 karakter, trim |

---

## 6. Test Dağılımı

### auth.service.test.js (31 test)

| # | Kategori | Açıklama |
|---|----------|----------|
| 1-2 | Password output | hash/salt shape ve hex format |
| 3 | Salt uniqueness | Her çağrı farklı salt üretir |
| 4-6 | verifyPassword | Doğru, yanlış, boş string |
| 7 | Algorithm rejection | bcrypt gibi desteklenmeyen algoritmalar reddedilir |
| 8-12 | normalizeUsername | trim+lowercase, kısa, uzun, geçersiz karakter, non-string |
| 13-17 | validatePassword | Geçerli, kısa, harfsiz, rakamsız, username ile aynı |
| 18-20 | validateFullName | Geçerli, kısa, uzun |
| 21-25 | Permissions | admin/viewer/field_expert yetkileri, hasPermission |
| 26-31 | Auth Service DB | getBootstrapStatus, createFirstAdmin (geçersiz/mismatch/başarılı), login (hata/başarılı) |

### auth.api.test.js (36 test)

| # | Kategori | Test Sayısı |
|---|----------|-------------|
| 32-39 | Bootstrap | 8 test (empty, success, 409, 400, concurrent) |
| 40-46 | Login | 7 test (yanlış, generic error, başarılı, cookie, pasif, brute force, kilit) |
| 47-49 | /me endpoint | 3 test (401, 200, no hash/salt) |
| 50-52 | Logout | 3 test (401, 200, sonrası 401) |
| 53-59 | change-password | 7 test (401, yanlış, aynı, mismatch, zayıf, başarılı, eski reddedildi) |
| 60-64 | requirePasswordChanged | 5 test (false=erişebilir, true=403, me erişimi, change-password erişimi, sonrası erişim) |
| 65-67 | Permission endpoint | 3 test (admin allowed, viewer denied, 401) |

### auth.security.test.js (18 test)

| # | Kategori | Test Sayısı |
|---|----------|-------------|
| 68-73 | Session config | Kısa secret, 32-char, 48-char, prod MemoryStore, prod no-store, dev MemoryStore |
| 74-75 | Cookie flags | HttpOnly, SameSite=Strict |
| 76-78 | Response security | Login no hash/salt, hata no submitted password, bootstrap no credentials |
| 79-84 | Audit logs | first_admin_created, login_success, login_failed, logout, PASSWORD_CHANGED, details no hash/salt |
| 85 | requireAuth | Pasif kullanıcı DB'den kontrol edilir |

---

## 7. Race Condition Koruması

### Bootstrap (LOCK TABLE)

```sql
BEGIN;
LOCK TABLE users IN EXCLUSIVE MODE;
SELECT COUNT(*) FROM users;  -- 0 ise devam, >0 ise 409
INSERT INTO users ...;
INSERT INTO auth_audit_logs ...;
COMMIT;
```

Eş zamanlı iki POST /bootstrap isteğinde sadece biri başarılı olur (test 39 doğruluyor).

### Login (SELECT FOR UPDATE)

```sql
BEGIN;
SELECT ... FROM users WHERE LOWER(username) = $1 FOR UPDATE;
-- Parola doğrula
UPDATE users SET failed_login_count = ..., last_login_at = ... WHERE id = $1;
INSERT INTO auth_audit_logs ...;
COMMIT;
```

Aynı kullanıcıya eş zamanlı başarısız giriş denemeleri `failed_login_count`'u doğru sayar.

---

## 8. Role → Permission Haritası

| İzin | admin | field_expert | viewer |
|------|-------|--------------|--------|
| users.manage | ✅ | — | — |
| companies.view | ✅ | ✅ | ✅ |
| companies.manage | ✅ | ✅ | — |
| companies.archive | ✅ | — | — |
| visits.manage | ✅ | ✅ | — |
| assessments.edit | ✅ | ✅ | — |
| assessments.validate | ✅ | ✅ | — |
| reports.view | ✅ | ✅ | ✅ |
| exports.create | ✅ | ✅ | ✅ |
| backups.manage | ✅ | — | — |

---

## 9. Genel Test Sonuçları

```
tests 145 | pass 145 | fail 0 | skip 0
```

| Test Dosyası | Test Sayısı | Geçen |
|-------------|-------------|-------|
| health.test.js | 8 | 8 |
| database.test.js | 6 | 6 |
| migration.test.js | 16 | 16 |
| users-migration.test.js | 30 | 30 |
| auth.service.test.js | 31 | 31 |
| auth.api.test.js | 36 | 36 |
| auth.security.test.js | 18 | 18 |
| **Toplam** | **145** | **145** |

---

## 10. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Masaüstü proje değiştirilmedi | ✅ |
| Yalnızca express-session eklendi | ✅ |
| crypto.scrypt parola hash | ✅ |
| timingSafeEqual kullanıldı | ✅ |
| SESSION_SECRET ≥ 32 karakter zorunlu | ✅ (test 68) |
| Production MemoryStore reddedildi | ✅ (test 71, 72) |
| Cookie: HttpOnly + SameSite=Strict | ✅ (test 74, 75) |
| Session sadece userId saklar | ✅ |
| Session regeneration sonrası login/change-password | ✅ |
| requireAuth her istekte DB'den kontrol eder | ✅ (test 85) |
| Login FOR UPDATE (race-safe) | ✅ |
| Bootstrap LOCK TABLE (race-safe) | ✅ (test 39) |
| 5 başarısız giriş → 5 dk kilit | ✅ (test 45, 46) |
| Audit log: first_admin_created | ✅ (test 79) |
| Audit log: login_success | ✅ (test 80) |
| Audit log: login_failed | ✅ (test 81) |
| Audit log: logout | ✅ (test 82) |
| Audit log: PASSWORD_CHANGED | ✅ (test 83) |
| hash/salt hiçbir response'a girmez | ✅ (test 49, 76, 78) |
| hash/salt audit log'a girmez | ✅ (test 84) |
| Generic login error (user not found = wrong password aynı mesaj) | ✅ (test 41) |
| must_change_password: /me ve /change-password erişilebilir | ✅ (test 62, 63) |
| must_change_password: diğer route'lar 403 | ✅ (test 61) |
| Parola değişikliği sonrası korumalı route erişimi | ✅ (test 64) |
| GET /permission/:perm rol bazlı kontrol | ✅ (test 65, 66) |
| Eski testler geçiyor | ✅ 60/60 → 145/145 |
| Minimum 60 yeni test | ✅ 85 yeni test |
| WEB_STATUS güncellendi | ✅ |
| WEB_PLAN güncellendi | ✅ |
| WEB_03B_RESULT.md oluşturuldu | ✅ |

---

## 11. Bilinen Kısıtlamalar

- **Session Store:** Development ortamında MemoryStore kullanılır. Production için Redis veya connect-pg-simple yapılandırması WEB-07'de eklenmesi planlanmaktadır.
- **CSRF Koruması:** WEB-07 kapsamında eklenecek.
- **Rate Limiter:** WEB-07 kapsamında eklenecek.

---

## 12. Sonraki Görev

```
WEB-04: Kullanıcı Yönetimi Servisi
```

- `src/services/users.service.js` — listUsers, createUser, updateRole, setActive, adminResetPassword
- `src/middleware/requirePermission.js` — Rol/izin kontrolü
- `src/routes/users.routes.js` — 5 endpoint
- `src/validation/users.validation.js`
