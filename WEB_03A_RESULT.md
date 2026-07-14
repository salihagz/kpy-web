# WEB_03A_RESULT — PostgreSQL Users ve Auth Audit Migration'ları

Aşama: WEB-03A
Tarih: 2026-07-02
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

`002_users.sql` ve `003_password_security.sql` migration dosyaları masaüstü kaynak şemasından PostgreSQL'e uyarlanarak oluşturuldu. Gerçek `kpy_web` veritabanında uygulandı. 30 yeni migration testi yazıldı (30/30 geçiyor). Toplam test sayısı 60/60. Masaüstü proje değiştirilmedi.

---

## 2. İncelenen Masaüstü Kaynakları

| Dosya | Amaç |
|-------|-------|
| `src/database/migrations/002_users.sql` | Kaynak users + auth_audit_logs şeması (SQLite) |
| `src/database/migrations/003_password_security.sql` | Kaynak parola güvenliği ek kolonları (SQLite) |
| `src/services/auth-service.js` | Kullanılan kolonlar, FK davranışları, audit log yapısı |

Alanlar doğrudan kaynak migration ve auth servisinden incelenerek belirlendi; tahmin yapılmadı.

---

## 3. Oluşturulan Migration Dosyaları

```text
database/migrations/
├── 001_initial.sql        (mevcut — değiştirilmedi)
├── 002_users.sql          (yeni)
└── 003_password_security.sql (yeni)
```

---

## 4. Users Tablo Yapısı

| Kolon | PostgreSQL Tipi | Nullable | Default | Kaynak |
|-------|----------------|----------|---------|--------|
| id | UUID | NO | — | Uygulama üretir |
| username | TEXT | NO | — | 3-50 karakter, TRIM CHECK |
| full_name | TEXT | NO | — | `full_name` (display_name değil) |
| password_hash | TEXT | NO | — | |
| password_salt | TEXT | NO | — | |
| password_algorithm | TEXT | NO | 'scrypt' | |
| role | TEXT | NO | — | CHECK constraint |
| is_active | BOOLEAN | NO | TRUE | SQLite INTEGER → BOOLEAN |
| failed_login_count | INTEGER | NO | 0 | CHECK >= 0 |
| locked_until | TIMESTAMPTZ | YES | — | SQLite TEXT → TIMESTAMPTZ |
| last_login_at | TIMESTAMPTZ | YES | — | |
| created_at | TIMESTAMPTZ | NO | CURRENT_TIMESTAMP | |
| updated_at | TIMESTAMPTZ | NO | CURRENT_TIMESTAMP | |
| must_change_password | BOOLEAN | NO | FALSE | 003 migration'ında eklendi |
| password_changed_at | TIMESTAMPTZ | YES | — | 003 migration'ında eklendi |
| password_reset_at | TIMESTAMPTZ | YES | — | 003 migration'ında eklendi |
| password_reset_by | UUID | YES | — | 003 migration'ında eklendi, FK → users(id) |

---

## 5. Username Unique Yaklaşımı

SQLite'ın `COLLATE NOCASE` ifadesi PostgreSQL'de kullanılmaz. Bunun yerine:

```sql
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username));
```

Bu index ile `admin`, `Admin`, `ADMIN` aynı unique değere (`admin`) map edilir. İkinci kayıt reddedilir. Ek CHECK constraint:

```sql
CHECK (username = TRIM(username) AND LENGTH(username) >= 3 AND LENGTH(username) <= 50)
```

Bu kural auth servisinin `normalizeUsername()` fonksiyonuyla (TRIM + 3-50 karakter validasyonu) tutarlıdır.

---

## 6. Role ve Constraint'ler

```sql
CHECK (role IN ('admin', 'field_expert', 'viewer'))
CHECK (failed_login_count >= 0)
CHECK (username = TRIM(username) AND LENGTH(username) >= 3 AND LENGTH(username) <= 50)
```

- `is_active`: PostgreSQL `BOOLEAN` (SQLite'ta `INTEGER CHECK (0,1)`)
- `must_change_password`: PostgreSQL `BOOLEAN NOT NULL DEFAULT FALSE` (SQLite'ta `INTEGER DEFAULT 0`)

---

## 7. Auth Audit Logs Yapısı

| Kolon | Tip | Nullable | Not |
|-------|-----|----------|-----|
| id | UUID | NO | PK |
| user_id | UUID | YES | FK → users(id) ON DELETE SET NULL |
| username_attempt | TEXT | YES | |
| event_type | TEXT | NO | |
| success | BOOLEAN | NO | SQLite INTEGER → BOOLEAN |
| details | TEXT | YES | Kaynak TEXT (JSONB değil) |
| created_at | TIMESTAMPTZ | NO | CURRENT_TIMESTAMP |

`details` alanı kaynak auth serviste `'wrong_password'`, `'role=admin'` gibi sade string değerler içerdiğinden TEXT olarak bırakıldı.

---

## 8. Password Security Kolonları

003 migration'ı `ALTER TABLE` ile users tablosuna 4 kolon ekler:

| Kolon | Tip | Kaynak Davranış |
|-------|-----|----------------|
| must_change_password | BOOLEAN NOT NULL DEFAULT FALSE | Admin yeni kullanıcı oluştururken TRUE set eder |
| password_changed_at | TIMESTAMPTZ | Kullanıcı kendi parolasını değiştirince set edilir |
| password_reset_at | TIMESTAMPTZ | Admin sıfırlamada set edilir |
| password_reset_by | UUID FK | Sıfırlamayı yapan admin ID'si |

`ADD COLUMN IF NOT EXISTS` kullanılır (PostgreSQL 9.6+); migration runner checksum sistemiyle uyumlu.

---

## 9. Foreign Key Davranışları

| FK | Kaynak Tablo | Hedef | Davranış |
|----|-------------|-------|---------|
| auth_audit_logs.user_id | auth_audit_logs | users(id) | ON DELETE SET NULL — kullanıcı silinince audit kaydı korunur |
| users.password_reset_by | users | users(id) | ON DELETE SET NULL — admin silinince kullanıcı kaydı bozulmaz |

Her iki FK da `ON DELETE SET NULL` ile denetim ve veri bütünlüğü sağlanır.

---

## 10. Indexler

| Index | Tablo | Kolon | Amaç |
|-------|-------|-------|------|
| idx_users_username_lower | users | LOWER(username) | Case-insensitive unique username |
| idx_auth_logs_user | auth_audit_logs | user_id | Kullanıcıya göre audit sorgusu |
| idx_auth_logs_event | auth_audit_logs | event_type | Olay tipine göre filtreleme |
| idx_auth_logs_created | auth_audit_logs | created_at | Tarih aralığı sorguları |

Hassas alanlar (password_hash, password_salt) için gereksiz index oluşturulmadı.

---

## 11. Migration Testleri

`apps/api/tests/users-migration.test.js` — 30 test:

| # | Test |
|---|------|
| 1 | 002_users.sql runner tarafından algılanıyor |
| 2 | users tablosu oluşuyor |
| 3 | auth_audit_logs tablosu oluşuyor |
| 4 | Users PK UUID tipinde |
| 5 | username NOT NULL |
| 6 | Aynı username farklı harf büyüklüğüyle reddediliyor |
| 7 | admin rolü kabul ediliyor |
| 8 | field_expert rolü kabul ediliyor |
| 9 | viewer rolü kabul ediliyor |
| 10 | Geçersiz rol reddediliyor |
| 11 | is_active boolean tipinde |
| 12 | Negatif failed_login_count reddediliyor |
| 13 | User FK davranışı doğru (NULL izin, var olmayan reddedilir) |
| 14 | Audit kaydı kullanıcı silindiğinde korunuyor |
| 15 | Gerekli indexler oluşuyor |
| 16 | 002 migration ikinci çalıştırmada atlanıyor |
| 17 | must_change_password kolonu oluşuyor (boolean) |
| 18 | password_changed_at TIMESTAMPTZ |
| 19 | password_reset_at TIMESTAMPTZ |
| 20 | password_reset_by UUID tipinde |
| 21 | password_reset_by FK doğru |
| 22 | Reset yapan admin silinince alan NULL oluyor |
| 23 | Default must_change_password FALSE |
| 24 | 003 migration ikinci çalıştırmada atlanıyor |
| 25 | 002 checksum mismatch yakalanıyor |
| 26 | 003 checksum mismatch yakalanıyor |
| 27 | Hatalı users migration rollback oluyor |
| 28 | Hatalı migration history kaydı bırakmıyor |
| 29 | Test schema işlem sonunda temizleniyor |
| 30 | Hata mesajlarında DATABASE_URL veya parola görünmüyor |

---

## 12. Genel Test Sonuçları

```
tests 60 | pass 60 | fail 0 | skip 0
```

| Test Dosyası | Testler | Geçen |
|-------------|---------|-------|
| health.test.js | 8 | 8 |
| database.test.js | 6 | 6 |
| migration.test.js | 16 | 16 |
| users-migration.test.js | 30 | 30 |
| **Toplam** | **60** | **60** |

**Not:** İki migration test dosyasının paralel worker'larda çalışması global advisory lock (key: 7374958) üzerinde çakışmaya neden oluyordu. `npm test` scripti `--test-concurrency=1` ile güncellendi; dosyalar artık sırayla çalışıyor.

---

## 13. Gerçek Veritabanı Doğrulaması

`kpy_web` veritabanı, `npm run migrate` çalıştırıldıktan sonra:

```
=== schema_migrations ===
1 | 001_initial.sql | 2026-06-30
2 | 002_users.sql   | 2026-07-02
3 | 003_password_security.sql | 2026-07-02
```

```
=== public tables ===
app_meta
auth_audit_logs
schema_migrations
users
```

`npm run migrate:status`:
```
Migration Status

  001_initial.sql                applied
  002_users.sql                  applied
  003_password_security.sql      applied
```

Foreign key'ler:
```
auth_audit_logs.user_id  -> users | ON DELETE: SET NULL
users.password_reset_by  -> users | ON DELETE: SET NULL
```

---

## 14. Güvenlik Kontrolü

| Kontrol | Durum |
|---------|-------|
| Masaüstü proje değiştirilmedi | ✅ |
| Loglarda DATABASE_URL görünmüyor | ✅ Test 30 doğruluyor |
| Loglarda parola görünmüyor | ✅ Test 30 doğruluyor |
| password_hash / password_salt indexi yok | ✅ Gereksiz index oluşturulmadı |
| Advisory lock dedicated client'ta | ✅ Mevcut kod doğruydu, değiştirilmedi |
| SQL enjeksiyon riski yok | ✅ Migration SQL dosyalardan gelir |
| Auth endpoint veya session geliştirilmedi | ✅ Kapsam dışı tutuldu |

---

## 15. Bilinen Sorunlar

- `npm test` (tüm dosyalar) artık `--test-concurrency=1` ile sırayla çalışıyor. Bu yaklaşım testin doğruluğunu bozmaz; yalnızca tüm suite'in çalışma süresi biraz uzamıştır.
- `npm run test:migrations` ve `npm run test:users-migration` ayrı çalıştırıldığında her zaman başarılıydı; sorun yalnızca paralel dosya çalıştırmasında ortaya çıkıyordu.

---

## 16. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Masaüstü proje değiştirilmedi | ✅ |
| Advisory lock aynı dedicated client ile kullanılıyor | ✅ (Mevcut kod doğruydu) |
| `002_users.sql` PostgreSQL uyumlu | ✅ |
| `003_password_security.sql` PostgreSQL uyumlu | ✅ |
| `users` tablosu oluşturuldu | ✅ |
| `auth_audit_logs` tablosu oluşturuldu | ✅ |
| Username case-insensitive unique | ✅ (LOWER index) |
| Role CHECK constraint çalışıyor | ✅ Test 10 |
| Boolean alanlar PostgreSQL BOOLEAN | ✅ (is_active, must_change_password, success) |
| Tarihler TIMESTAMPTZ | ✅ (Tüm tarih alanları) |
| Foreign key davranışları test edildi | ✅ Test 13, 14, 21, 22 |
| Password security kolonları oluşturuldu | ✅ |
| Migration ikinci çalıştırmada atlandı | ✅ Test 16, 24 |
| Checksum kontrolü çalışıyor | ✅ Test 25, 26 |
| Hata halinde rollback çalışıyor | ✅ Test 27, 28 |
| Testler izole schema içinde çalışıyor | ✅ withTestSchema + test_usr_ prefix |
| Gerçek public şemada beklenen tablolar oluştu | ✅ Doğrulandı |
| Tüm eski testler geçiyor | ✅ 30/30 → 60/60 |
| Yeni migration testleri geçiyor | ✅ 30/30 |
| Hassas bilgiler log veya rapora yazılmadı | ✅ |
| Auth endpoint veya session geliştirilmedi | ✅ |
| WEB_STATUS güncellendi | ✅ |
| WEB_PLAN güncellendi | ✅ |
| WEB_03A_RESULT.md oluşturuldu | ✅ |

---

## 17. Sonraki Tek Görev

```
WEB-03B: Auth service, session store ve auth endpoint'lerini geliştir.
```

- `src/services/auth.service.js` — auth-service.js'ten pg'ye uyarlama
- `src/middleware/requireAuth.js` — session kontrolü
- `src/routes/auth.routes.js` — login, logout, me, change-password, bootstrap
- Session store (dev: MemoryStore)
- Cookie politikası: HttpOnly, Secure, SameSite=Strict
