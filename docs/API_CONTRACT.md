# API_CONTRACT — IPC → HTTP REST API Geçiş Sözleşmesi

Kaynak: `KPY-Field-System v0.3.0` IPC kanalları  
Hedef: Express 5 REST API  
Tarih: 2026-06-29

---

## Genel Kurallar

### Base URL
```
/api/v1
```

### İstek / Yanıt Formatı
- `Content-Type: application/json`
- Tüm başarılı yanıtlar `{ ok: true, ... }` döner
- Tüm hata yanıtları `{ ok: false, error: "mesaj" }` döner

### HTTP Durum Kodları
| Durum | Anlam |
|-------|-------|
| 200 | Başarılı GET / PUT / PATCH |
| 201 | Başarılı POST (kayıt oluşturuldu) |
| 400 | Geçersiz istek / validation hatası |
| 401 | Oturum yok veya süresi dolmuş |
| 403 | Yetersiz yetki |
| 404 | Kayıt bulunamadı |
| 409 | Çakışma (unique constraint) |
| 423 | Hesap kilitli |
| 500 | Sunucu hatası |

### Kimlik Doğrulama
Web sürümünde IPC'nin yerini **HttpOnly session cookie** alır.  
Her korumalı endpoint middleware'i: `requireAuth → requirePermission(...)`.

---

## IPC → HTTP Eşleme Tablosu

| Mevcut IPC Kanalı | HTTP Metodu | Endpoint | Gerekli İzin |
|-------------------|-------------|----------|--------------|
| `auth:bootstrap-status` | GET | `/api/v1/auth/bootstrap` | — (açık) |
| `auth:create-first-admin` | POST | `/api/v1/auth/bootstrap` | — (açık, bir kez) |
| `auth:login` | POST | `/api/v1/auth/login` | — (açık) |
| `auth:logout` | POST | `/api/v1/auth/logout` | oturum gerekli |
| `auth:current-user` | GET | `/api/v1/auth/me` | oturum gerekli |
| `auth:has-permission` | GET | `/api/v1/auth/permission/:perm` | oturum gerekli |
| `auth:change-password` | POST | `/api/v1/auth/change-password` | oturum gerekli |
| `users:list` | GET | `/api/v1/users` | `users.manage` |
| `users:create` | POST | `/api/v1/users` | `users.manage` |
| `users:update-role` | PATCH | `/api/v1/users/:id/role` | `users.manage` |
| `users:set-active` | PATCH | `/api/v1/users/:id/active` | `users.manage` |
| `users:reset-password` | POST | `/api/v1/users/:id/reset-password` | `users.manage` |
| `companies:list` | GET | `/api/v1/companies` | `companies.view` |
| `companies:get` | GET | `/api/v1/companies/:id` | `companies.view` |
| `companies:create` | POST | `/api/v1/companies` | `companies.manage` |
| `companies:update` | PUT | `/api/v1/companies/:id` | `companies.manage` |
| `companies:archive` | POST | `/api/v1/companies/:id/archive` | `companies.archive` |
| `companies:restore` | POST | `/api/v1/companies/:id/restore` | `companies.archive` |
| `database:health` | GET | `/api/v1/health` | — (açık) |

---

## AUTH Endpoint'leri

### GET /api/v1/auth/bootstrap
Sistem ilk kez başlatılıyor mu kontrol eder.

**Yetki:** Açık  
**Query:** —  
**Request body:** —

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "requiresFirstAdmin": false,
  "authenticated": true
}
```

**Audit:** Yok

---

### POST /api/v1/auth/bootstrap
İlk yönetici hesabını oluşturur. Sistemde kullanıcı varsa `409` döner.

**Yetki:** Açık (bir kez çalışır)  
**Request body:**
```json
{
  "username": "string (3-50, [a-z0-9._-])",
  "fullName": "string (3-100)",
  "password": "string (≥10 karakter, harf+rakam)",
  "passwordConfirmation": "string"
}
```

**Başarılı yanıt (201):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 409 | Sistem zaten yapılandırılmış |
| 400 | Kullanıcı adı / ad soyad / şifre formatı hatası |
| 400 | Şifre ve tekrarı eşleşmiyor |

**Audit:** `first_admin_created`  
**Validasyon:** username regex, fullName uzunluk, parola politikası

---

### POST /api/v1/auth/login
Kullanıcı girişi yapar. Başarılı olursa HttpOnly session cookie set eder.

**Yetki:** Açık  
**Request body:**
```json
{
  "username": "string",
  "password": "string"
}
```

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "requiresPasswordChange": false,
  "user": {
    "id": "uuid",
    "username": "string",
    "fullName": "string",
    "role": "admin | field_expert | viewer"
  }
}
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 401 | Kullanıcı adı veya şifre hatalı (generic) |
| 423 | Hesap geçici olarak kilitlendi (N dakika) |
| 403 | Hesabınız pasif durumda |

**Audit:** `login_success` / `login_failed`  
**Güvenlik:** Brute-force koruması (5 hatalı = 5 dk kilit), timing-safe karşılaştırma  
**Cookie:** `kpy_session` — HttpOnly, Secure, SameSite=Strict

---

### POST /api/v1/auth/logout
Oturumu sonlandırır, session cookie'yi temizler.

**Yetki:** Oturum gerekli  
**Request body:** —

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Audit:** `logout`

---

### GET /api/v1/auth/me
Aktif kullanıcı bilgisini döner.

**Yetki:** Oturum gerekli  
**Request body:** —

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "user": {
    "id": "uuid",
    "username": "string",
    "fullName": "string",
    "role": "admin | field_expert | viewer",
    "mustChangePassword": false
  }
}
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 401 | Oturum bulunamadı |

---

### POST /api/v1/auth/change-password
Oturum açık kullanıcının kendi parolasını değiştirir.

**Yetki:** Oturum gerekli (`mustChangePassword` oturumunda da çalışır)  
**Request body:**
```json
{
  "currentPassword": "string",
  "newPassword": "string (≥10, harf+rakam)",
  "newPasswordConfirmation": "string"
}
```

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 400 | Mevcut parola hatalı |
| 400 | Yeni parola mevcut ile aynı |
| 400 | Parola politikası ihlali |
| 400 | Parola ve tekrarı eşleşmiyor |

**Audit:** `PASSWORD_CHANGED` / `PASSWORD_CHANGE_COMPLETED` (zorunlu değişim ise)  
**Not:** Başarı sonrası session otomatik invalidate edilir; frontend yeniden login'e yönlendirir.

---

## USERS Endpoint'leri

### GET /api/v1/users
Kullanıcı listesini döner. Hash/salt kesinlikle döndürülmez.

**Yetki:** `users.manage` (admin)  
**Query parametreleri:** —

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "users": [
    {
      "id": "uuid",
      "username": "string",
      "fullName": "string",
      "role": "admin | field_expert | viewer",
      "isActive": true,
      "failedLoginCount": 0,
      "lockedUntil": null,
      "lastLoginAt": "ISO8601 | null",
      "createdAt": "ISO8601",
      "updatedAt": "ISO8601"
    }
  ]
}
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 401 | Oturum gerekli |
| 403 | Yetersiz yetki |

---

### POST /api/v1/users
Yeni kullanıcı oluşturur. Kullanıcı `must_change_password = true` ile başlar.

**Yetki:** `users.manage`  
**Request body:**
```json
{
  "username": "string (3-50, [a-z0-9._-])",
  "fullName": "string (3-100)",
  "password": "string (≥10)",
  "passwordConfirmation": "string",
  "role": "admin | field_expert | viewer"
}
```

**Başarılı yanıt (201):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 400 | Geçersiz kullanıcı adı / ad soyad / şifre |
| 400 | Geçersiz rol |
| 409 | Bu kullanıcı adı zaten kullanılıyor |

**Audit:** `USER_CREATED`

---

### PATCH /api/v1/users/:id/role
Kullanıcı rolünü değiştirir.

**Yetki:** `users.manage`  
**URL param:** `id` — kullanıcı UUID  
**Request body:**
```json
{ "role": "admin | field_expert | viewer" }
```

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 400 | Geçersiz rol |
| 403 | Son aktif yönetici rolü düşürülemez |
| 404 | Kullanıcı bulunamadı |

**Audit:** `USER_ROLE_CHANGED`

---

### PATCH /api/v1/users/:id/active
Kullanıcıyı pasifleştirir veya aktifleştirir.

**Yetki:** `users.manage`  
**URL param:** `id` — kullanıcı UUID  
**Request body:**
```json
{ "isActive": true }
```

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 403 | Son aktif yönetici pasifleştirilemez |
| 403 | Kendi hesabınızı pasifleştiremezsiniz |
| 404 | Kullanıcı bulunamadı |

**Audit:** `USER_DEACTIVATED` / `USER_REACTIVATED`

---

### POST /api/v1/users/:id/reset-password
Yönetici başka kullanıcının parolasını geçici parola ile sıfırlar.

**Yetki:** `users.manage`  
**URL param:** `id` — hedef kullanıcı UUID  
**Request body:**
```json
{
  "temporaryPassword": "string (≥10)",
  "temporaryPasswordConfirmation": "string"
}
```

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 400 | Parola politikası ihlali |
| 400 | Parola ve tekrarı eşleşmiyor |
| 403 | Kendi parolanızı bu yöntemle sıfırlayamazsınız |
| 404 | Kullanıcı bulunamadı |

**Audit:** `PASSWORD_RESET_BY_ADMIN`

---

## COMPANIES Endpoint'leri

### GET /api/v1/companies
Firma listesini sayfalı ve filtrelenmiş döner.

**Yetki:** `companies.view`  
**Query parametreleri:**
| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `search` | string | Kod veya firma adı (LIKE) |
| `sector` | string | Tam eşleşme |
| `ownershipType` | string | `private\|public\|mixed\|ngo\|other` |
| `includeArchived` | boolean | Arşivlenenleri dahil et (yalnızca admin) |
| `limit` | integer | Maks 200, varsayılan 50 |
| `offset` | integer | Varsayılan 0 |

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "items": [
    {
      "id": "uuid",
      "companyCode": "string",
      "companyName": "string",
      "sector": "string",
      "subSector": "string | null",
      "employeeCount": 0,
      "ownershipType": "private",
      "country": "Türkiye",
      "city": "string | null",
      "website": "string | null",
      "notes": "string | null",
      "isArchived": false,
      "createdBy": "uuid",
      "updatedBy": "uuid | null",
      "archivedBy": "uuid | null",
      "createdAt": "ISO8601",
      "updatedAt": "ISO8601",
      "archivedAt": "ISO8601 | null"
    }
  ],
  "total": 0,
  "limit": 50,
  "offset": 0
}
```

---

### GET /api/v1/companies/:id
Tek firma kaydını döner.

**Yetki:** `companies.view`  
**URL param:** `id` — firma UUID

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "company": { /* yukarıdaki firma nesnesi */ }
}
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 404 | Firma bulunamadı |

---

### POST /api/v1/companies
Yeni firma oluşturur.

**Yetki:** `companies.manage`  
**Request body:**
```json
{
  "companyCode": "string (2-30, [A-Z0-9_-])",
  "companyName": "string (2-150)",
  "sector": "string (2-100)",
  "subSector": "string (≤100) | null",
  "employeeCount": "integer (0-10000000) | null",
  "ownershipType": "private | public | mixed | ngo | other",
  "country": "string (≤100, varsayılan Türkiye)",
  "city": "string (≤100) | null",
  "website": "https://... (≤250) | null",
  "notes": "string (≤2000) | null"
}
```

**Başarılı yanıt (201):**
```json
{ "ok": true, "id": "uuid" }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 400 | Alan validasyon hatası |
| 409 | Bu firma kodu zaten kullanılıyor |

**Audit:** `COMPANY_CREATED`

---

### PUT /api/v1/companies/:id
Firma kaydını günceller. Yalnızca gönderilen alanlar güncellenir (partial update destekli).

**Yetki:** `companies.manage`  
**URL param:** `id` — firma UUID  
**Request body:** `POST /api/v1/companies` ile aynı alanlar, tümü opsiyonel

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 400 | Alan validasyon hatası veya güncellenecek alan yok |
| 409 | Bu firma kodu zaten kullanılıyor |
| 404 | Firma bulunamadı |

**Audit:** `COMPANY_UPDATED`

---

### POST /api/v1/companies/:id/archive
Firmayı arşivler.

**Yetki:** `companies.archive`  
**URL param:** `id` — firma UUID

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 404 | Firma bulunamadı |

**Audit:** `COMPANY_ARCHIVED`

---

### POST /api/v1/companies/:id/restore
Arşivden geri getirir.

**Yetki:** `companies.archive`  
**URL param:** `id` — firma UUID

**Başarılı yanıt (200):**
```json
{ "ok": true }
```

**Hata yanıtları:**
| Kod | Mesaj |
|-----|-------|
| 404 | Firma bulunamadı |

**Audit:** `COMPANY_RESTORED`

---

## HEALTH Endpoint

### GET /api/v1/health
Sunucu ve veritabanı sağlık durumu.

**Yetki:** Açık  

**Başarılı yanıt (200):**
```json
{
  "ok": true,
  "status": "healthy",
  "database": "connected",
  "version": "1.0.0",
  "timestamp": "ISO8601"
}
```

---

## Validasyon Kuralları Özeti

| Alan | Kural |
|------|-------|
| `username` | 3-50 karakter, `/^[a-z0-9._-]+$/`, küçük harfe normalize edilir |
| `fullName` | 3-100 karakter, trim |
| `password` | ≥10 karakter, en az 1 harf + 1 rakam, kullanıcı adı ile aynı olamaz |
| `companyCode` | 2-30 karakter, `/^[A-Z0-9_-]+$/`, büyük harfe normalize edilir |
| `companyName` | 2-150 karakter |
| `sector` | 2-100 karakter |
| `subSector` | ≤100 karakter, opsiyonel |
| `employeeCount` | 0-10.000.000 tam sayı, opsiyonel |
| `ownershipType` | `private\|public\|mixed\|ngo\|other` |
| `country` | ≤100 karakter, varsayılan `Türkiye` |
| `city` | ≤100 karakter, opsiyonel |
| `website` | `https?://...` prefix, ≤250 karakter, opsiyonel |
| `notes` | ≤2000 karakter, opsiyonel |
| `role` | `admin\|field_expert\|viewer` |

---

## Audit Olayları Listesi

| Olay | Kaynak |
|------|--------|
| `first_admin_created` | POST /bootstrap |
| `login_success` | POST /login |
| `login_failed` | POST /login |
| `logout` | POST /logout |
| `PASSWORD_CHANGED` | POST /change-password |
| `PASSWORD_CHANGE_COMPLETED` | POST /change-password (zorunlu) |
| `PASSWORD_CHANGE_REQUIRED` | POST /login (zorunlu değişim) |
| `PASSWORD_CHANGE_FAILED` | POST /change-password |
| `PASSWORD_RESET_BY_ADMIN` | POST /users/:id/reset-password |
| `PASSWORD_RESET_DENIED` | POST /users/:id/reset-password (self) |
| `USER_CREATED` | POST /users |
| `USER_ROLE_CHANGED` | PATCH /users/:id/role |
| `USER_DEACTIVATED` | PATCH /users/:id/active |
| `USER_REACTIVATED` | PATCH /users/:id/active |
| `USER_MANAGEMENT_DENIED` | Herhangi /users (yetkisiz) |
| `COMPANY_CREATED` | POST /companies |
| `COMPANY_UPDATED` | PUT /companies/:id |
| `COMPANY_ARCHIVED` | POST /companies/:id/archive |
| `COMPANY_RESTORED` | POST /companies/:id/restore |
| `COMPANY_ACCESS_DENIED` | Herhangi /companies (yetkisiz) |
