# WEB_04_RESULT — Kullanıcı Yönetimi Servisi ve Endpoint'leri

Aşama: WEB-04  
Tarih: 2026-07-02  
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Masaüstü `auth-service.js`'teki kullanıcı yönetimi mantığı PostgreSQL ve Express mimarisine taşındı. 5 kullanıcı yönetimi endpoint'i yazıldı, `requirePermission` middleware eklendi, 90 yeni test geçiyor. Toplam test sayısı 145 → 235. Masaüstü proje değiştirilmedi. Public şema temiz kaldı.

---

## 2. Oluşturulan / Değiştirilen Dosyalar

### Yeni Dosyalar

| Dosya | Açıklama |
|-------|----------|
| `apps/api/src/middleware/requirePermission.js` | `requirePermission(perm)` factory — hasPermission kontrolü, 401/403 |
| `apps/api/src/validation/users.validation.js` | validateRole, validateActiveStatus, validateUserId, validateCreateUser, validateAdminResetPassword |
| `apps/api/src/services/users.service.js` | listUsers, getUserById, createUser, updateUserRole, setUserActive, adminResetPassword |
| `apps/api/src/routes/users.routes.js` | `createUsersRouter(pool)` — 5 endpoint |
| `apps/api/tests/users.service.test.js` | 35 test (validation + service DB) |
| `apps/api/tests/users.api.test.js` | 40 test (HTTP endpoint entegrasyonu) |
| `apps/api/tests/users.security.test.js` | 15 test (requirePermission, audit log, güvenlik) |

### Güncellenen Dosyalar

| Dosya | Değişiklik |
|-------|-----------|
| `apps/api/src/app.js` | `usersRouter` injection (geriye dönük uyumlu, opsiyonel) |
| `package.json` | 3 yeni test scripti: test:users-service, test:users-api, test:users-security |
| `WEB_03B_RESULT.md` | "6 auth endpoint" → "7 auth endpoint" düzeltmesi |
| `WEB_STATUS.md` | WEB-04 tamamlandı, test baseline 235/235 |
| `WEB_PLAN.md` | WEB-04 tamamlandı, sonraki görev WEB-05 |

---

## 3. Users Endpoint'leri

| Method | Path | Açıklama | İzin |
|--------|------|----------|------|
| `GET` | `/api/v1/users` | Kullanıcı listesi (hash/salt dışında) | `users.manage` |
| `POST` | `/api/v1/users` | Yeni kullanıcı (mustChangePassword=true) | `users.manage` |
| `PATCH` | `/api/v1/users/:id/role` | Rol değiştir (son admin koruması) | `users.manage` |
| `PATCH` | `/api/v1/users/:id/active` | Aktif/pasif yap (son admin + self koruması) | `users.manage` |
| `POST` | `/api/v1/users/:id/reset-password` | Yönetici parola sıfırlama (self koruması) | `users.manage` |

---

## 4. Middleware Zinciri

```
requireAuth → requirePasswordChanged → requirePermission('users.manage') → handler
```

- `requireAuth`: Session var mı, kullanıcı aktif mi, kilitli mi? DB'den her istekte kontrol.
- `requirePasswordChanged`: `mustChangePassword=true` ise 403 `PASSWORD_CHANGE_REQUIRED`.
- `requirePermission('users.manage')`: Role'ün `users.manage` iznine sahip olup olmadığını kontrol eder.

---

## 5. Güvenlik Özellikleri

| Özellik | Uygulama |
|---------|---------|
| Hash/salt response'a girmez | listUsers ve tüm endpoint'lerde yalnızca güvenli alanlar döner |
| Son aktif admin koruması | updateUserRole ve setUserActive: `LOCK TABLE users IN EXCLUSIVE MODE` + COUNT |
| Self-deactivation koruması | setUserActive: `actorId === userId` kontrolü |
| Self-reset koruması | adminResetPassword: `actorId === targetUserId` + audit log PASSWORD_RESET_DENIED |
| UUID format doğrulama | Route handler ve service: UUID regex kontrolü, 400 ile reddedilir |
| PostgreSQL hata gizleme | Unique constraint → 409 (ham hata mesajı client'a gitmez) |
| Audit log güvenliği | Hash/salt/plaintext parola hiçbir audit detayına girmez |

---

## 6. Son Aktif Admin Koruması

### updateUserRole (LOCK TABLE)

```sql
BEGIN;
LOCK TABLE users IN EXCLUSIVE MODE;
SELECT id, role, is_active FROM users WHERE id = $1;
-- rol 'admin' && newRole != 'admin' ise:
SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = true;
-- count <= 1 ise: ROLLBACK → 403
UPDATE users SET role = $1 ...;
INSERT INTO auth_audit_logs ...;
COMMIT;
```

### setUserActive (LOCK TABLE)

```sql
BEGIN;
LOCK TABLE users IN EXCLUSIVE MODE;
SELECT id, role, is_active FROM users WHERE id = $1;
-- !isActive && role='admin' && is_active=true ise:
SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = true;
-- count <= 1 ise: ROLLBACK → 403
-- actorId === userId ise: ROLLBACK → 403
UPDATE users SET is_active = $1 ...;
INSERT INTO auth_audit_logs ...;
COMMIT;
```

---

## 7. Audit Olayları

| Olay | Tetikleyen Endpoint | success |
|------|--------------------| --------|
| `USER_CREATED` | POST /users | true |
| `USER_ROLE_CHANGED` | PATCH /users/:id/role | true |
| `USER_DEACTIVATED` | PATCH /users/:id/active (isActive=false) | true |
| `USER_REACTIVATED` | PATCH /users/:id/active (isActive=true) | true |
| `PASSWORD_RESET_BY_ADMIN` | POST /users/:id/reset-password | true |
| `PASSWORD_RESET_DENIED` | POST /users/:id/reset-password (self) | false |

---

## 8. Validation Kuralları

| Alan | Kural |
|------|-------|
| `id` (path param) | UUID v4 formatı (`/^[0-9a-f]{8}-...-[0-9a-f]{12}$/i`) — geçersizse 400 |
| `username` | 3-50 karakter, `/^[a-z0-9._-]+$/`, trim+lowercase (normalizeUsername) |
| `fullName` | 3-100 karakter, trim |
| `role` | `admin \| field_expert \| viewer` |
| `isActive` | `boolean` (strict — "true" string reddedilir) |
| `password` | ≥10 karakter, harf + rakam zorunlu, username ile aynı olamaz |
| `temporaryPassword` | Aynı parola politikası |

---

## 9. Test Dağılımı

### users.service.test.js (35 test)

| # | Kategori | Açıklama |
|---|----------|----------|
| 86-91 | Validation | validateRole, validateActiveStatus, validateUserId |
| 92-94 | listUsers | boş dizi, no hash/salt, doğru alanlar |
| 95-97 | getUserById | bulundu, bulunamadı, UUID olmayan |
| 98-103 | createUser | geçerli, mustChangePassword, duplicate 409, bad username, bad role, mismatch |
| 104-108 | updateUserRole | geçerli, no-op, invalid role, 404, last admin 403 |
| 109-113 | setUserActive | deactivate, reactivate, last admin 403, self 403, 404 |
| 114-120 | adminResetPassword | geçerli, mustChangePassword, self 403, 404, mismatch, weak, bad UUID |

### users.api.test.js (40 test)

| # | Kategori | Test Sayısı |
|---|----------|-------------|
| 121-126 | GET /users | 6 test (401, 403×2, mustChange 403, 200, no hash/salt) |
| 127-135 | POST /users | 9 test (401, 403, 201, mustChange, 409, 400×4) |
| 136-142 | PATCH /:id/role | 7 test (401, 403, 200, 400 role, 403 last, 404, 400 uuid) |
| 143-151 | PATCH /:id/active | 9 test (401, 403, 200×2, 403×2, 404, 400 uuid, 400 bool) |
| 152-160 | POST /:id/reset-password | 9 test (401, 403, 200, 403 self, 404, 400×2, 400 uuid, mustChange) |

### users.security.test.js (15 test)

| # | Kategori | Test Sayısı |
|---|----------|-------------|
| 161-165 | requirePermission | 5 test (401 no user, 403×2, next×2) |
| 166-170 | Response güvenliği | 5 test (hash/salt, DATABASE_URL, audit log×2, response) |
| 171-175 | Race condition + Edge | 5 test (eş zamanlı last admin, pasif user, audit USER_CREATED, PASSWORD_RESET_DENIED, PG hata gizleme) |

---

## 10. Genel Test Sonuçları

```
tests 235 | pass 235 | fail 0 | skip 0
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
| users.service.test.js | 35 | 35 |
| users.api.test.js | 40 | 40 |
| users.security.test.js | 15 | 15 |
| **Toplam** | **235** | **235** |

---

## 11. Public Şema Durumu

Testler sonrası `kpy_web.public` şemasında:

```
public.users:           0 kayıt (test verisi yazılmadı)
public.auth_audit_logs: 0 kayıt (test verisi yazılmadı)
```

Tüm testler izole `test_u*` şemalarında çalışır ve sonradan `DROP SCHEMA CASCADE` ile temizlenir.

---

## 12. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Masaüstü proje değiştirilmedi | ✅ |
| Yeni runtime paketi eklenmedi | ✅ |
| GET /api/v1/users admin erişebilir | ✅ (test 125) |
| GET /api/v1/users field_expert 403 | ✅ (test 122) |
| GET /api/v1/users viewer 403 | ✅ (test 123) |
| mustChangePassword admin /users'e erişemez | ✅ (test 124) |
| POST /api/v1/users kullanıcı oluşturulur | ✅ (test 129) |
| POST /api/v1/users mustChangePassword=true | ✅ (test 130) |
| PATCH /:id/role son admin koruması | ✅ (test 140, 171) |
| PATCH /:id/active son admin koruması | ✅ (test 147) |
| PATCH /:id/active self-deactivation koruması | ✅ (test 148) |
| POST /:id/reset-password self koruması | ✅ (test 155) |
| UUID olmayan path param 400 | ✅ (test 142, 150, 159) |
| isActive boolean strict | ✅ (test 151) |
| hash/salt hiçbir response'a girmez | ✅ (test 126, 166, 170) |
| Audit log plaintext parola içermez | ✅ (test 168, 169) |
| DATABASE_URL response'a sızmaz | ✅ (test 167) |
| PostgreSQL hata mesajı response'a sızmaz | ✅ (test 175) |
| Audit log: USER_CREATED | ✅ (test 173) |
| Audit log: USER_ROLE_CHANGED | ✅ (service test 104) |
| Audit log: USER_DEACTIVATED / USER_REACTIVATED | ✅ (service test 109-110) |
| Audit log: PASSWORD_RESET_BY_ADMIN | ✅ (test 169) |
| Audit log: PASSWORD_RESET_DENIED (self) | ✅ (test 174) |
| Eş zamanlı last admin koruması | ✅ (test 171) |
| Pasif kullanıcı sonraki istekte reddedilir | ✅ (test 172) |
| requirePermission 401 (user yok) | ✅ (test 161) |
| requirePermission 403 (izin yok) | ✅ (test 162, 163) |
| requirePermission next() (izin var) | ✅ (test 164, 165) |
| WEB_03B_RESULT.md düzeltmesi | ✅ |
| WEB_STATUS.md güncellendi | ✅ |
| WEB_PLAN.md güncellendi | ✅ |
| public şema kirletilmedi | ✅ |
| Minimum 65 yeni test | ✅ (90 yeni test) |

---

## 13. Sonraki Görev

```
WEB-05A: Companies ve audit_logs PostgreSQL migration'ları
```

- `database/migrations/004_companies.sql` — companies + audit_logs tabloları (PostgreSQL uyumlu)
- `apps/api/tests/companies-migration.test.js` — ≥45 test
- Gerçek DB'ye migration uygulanır, public şema temiz kalır
