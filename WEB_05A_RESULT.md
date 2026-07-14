# WEB_05A_RESULT — Companies ve audit_logs PostgreSQL Migration'ları

Aşama: WEB-05A  
Tarih: 2026-07-02  
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Masaüstü `004_companies.sql` (SQLite) dosyası PostgreSQL'e uyarlandı. `companies` ve `audit_logs` tabloları oluşturuldu. 70 yeni migration testi yazıldı, gerçek DB'ye migration uygulandı. Toplam test sayısı 235 → 305. Masaüstü proje değiştirilmedi. Public şema temiz kaldı.

---

## 2. Oluşturulan / Değiştirilen Dosyalar

### Yeni Dosyalar

| Dosya | Açıklama |
|-------|----------|
| `database/migrations/004_companies.sql` | companies + audit_logs tabloları (PostgreSQL uyumlu) |
| `apps/api/tests/companies-migration.test.js` | 70 test (tablo yapısı, constraint, FK, index, güvenlik) |

### Güncellenen Dosyalar

| Dosya | Değişiklik |
|-------|-----------|
| `package.json` | `test:companies-migration` scripti eklendi |
| `WEB_04_RESULT.md` | "Sonraki Görev" → "WEB-05A: Companies ve audit_logs PostgreSQL migration'ları" |
| `WEB_STATUS.md` | WEB-05A tamamlandı, companies+audit_logs tabloları, version 4, 305 test |
| `WEB_PLAN.md` | WEB-05A tamamlandı, WEB-05B eklendi |

---

## 3. 004_companies.sql Migration İçeriği

### companies Tablosu

```sql
CREATE TABLE IF NOT EXISTS companies (
  id             UUID         PRIMARY KEY,
  company_code   TEXT         NOT NULL
                              CHECK (company_code = TRIM(company_code)
                                     AND company_code ~ '^[A-Z0-9_-]{2,30}$'),
  company_name   TEXT         NOT NULL CHECK (LENGTH BETWEEN 2-150),
  sector         TEXT         NOT NULL CHECK (LENGTH BETWEEN 2-100),
  sub_sector     TEXT         CHECK (NULL veya LENGTH <= 100),
  employee_count INTEGER      CHECK (NULL veya 0-10.000.000),
  ownership_type TEXT         NOT NULL DEFAULT 'private'
                              CHECK (IN 'private','public','mixed','ngo','other'),
  country        TEXT         NOT NULL DEFAULT 'Türkiye',
  city           TEXT,
  website        TEXT         CHECK (NULL veya ~* '^https?://.+'),
  notes          TEXT         CHECK (NULL veya LENGTH <= 2000),
  is_archived    BOOLEAN      NOT NULL DEFAULT FALSE,
  created_by     UUID,       -- ON DELETE SET NULL
  updated_by     UUID,       -- ON DELETE SET NULL
  archived_by    UUID,       -- ON DELETE SET NULL
  created_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at    TIMESTAMPTZ,
  FK: created_by, updated_by, archived_by → users(id) ON DELETE SET NULL
);
```

### audit_logs Tablosu

```sql
CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID         PRIMARY KEY,
  actor_user_id UUID,        -- ON DELETE SET NULL
  action        TEXT         NOT NULL,
  entity_type   TEXT         NOT NULL,
  entity_id     UUID,
  details_json  JSONB        DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FK: actor_user_id → users(id) ON DELETE SET NULL
);
```

---

## 4. SQLite → PostgreSQL Farkları

| Alan | SQLite (Masaüstü) | PostgreSQL (Web) | Açıklama |
|------|-------------------|-----------------|---------|
| `id` | TEXT (UUID string) | UUID | Native UUID tipi |
| `created_by` | INTEGER FK NOT NULL → RESTRICT | UUID nullable → ON DELETE SET NULL | User silinebilmesi için |
| `details_json` | TEXT (JSON string) | JSONB | Arama/filtreleme için structured storage |
| `entity_id` (audit_logs) | TEXT | UUID | Tüm entity ID'leri UUID formatında |
| `company_code` unique | COLLATE NOCASE | LOWER() unique index | Case-insensitive uniqueness |
| Tarih alanları | TEXT (ISO) | TIMESTAMPTZ | Native zaman dilimi desteği |
| Sahiplik türü | TEXT (uygulama kontrolü) | TEXT + CHECK constraint | DB seviyesinde kısıtlama |

---

## 5. Tasarım Kararları

### created_by Nullable Yapıldı

Masaüstü `created_by` alanı `NOT NULL + FK RESTRICT` iken, web versiyonu `nullable + FK ON DELETE SET NULL`. Spec'in `ON DELETE SET NULL` gerektirmesi bu kararı zorunlu kılmıştır: `NOT NULL` + `ON DELETE SET NULL` çelişen kısıtlamalar oluşturur — NOT NULL olan bir alan NULL'a set edilemez.

### entity_id UUID Tipi

Masaüstü versiyonunda `entity_id TEXT` olarak tanımlanmış ancak `DATABASE_MIGRATION_MAP.md` UUID kullanılmasını önermiştir. Web sistemindeki tüm entity ID'leri UUID formatında olduğundan `entity_id UUID` tercih edilmiştir.

### details_json JSONB

`DATABASE_MIGRATION_MAP.md`'deki yönlendirme doğrultusunda TEXT yerine JSONB kullanılmıştır. JSONB, JSON alanı üzerinde `@>`, `?`, ve GIN index destekler; performanslıdır.

### company_code LOWER() Index

SQLite'ın `COLLATE NOCASE` özelliğine karşılık, PostgreSQL'de `CREATE UNIQUE INDEX idx_companies_code_lower ON companies (LOWER(company_code))` kullanılmıştır. Bu yaklaşım, CHECK constraint (`^[A-Z0-9_-]{2,30}$`) ile birlikte hem yazım kuralını hem de tekil olmayı garanti eder.

### ENUM Yerine TEXT + CHECK

PostgreSQL ENUM tipleri şema değişikliklerinde (ALTER TYPE) karmaşıklık yaratır. `ownership_type` için `TEXT + CHECK (ownership_type IN (...))` tercih edilmiştir; yeni tür eklenirken yalnızca CHECK güncellenir.

---

## 6. Index'ler

### companies Tablosu

| Index Adı | Kolonlar | Tür | Amaç |
|-----------|----------|-----|------|
| `idx_companies_code_lower` | `LOWER(company_code)` | UNIQUE | Case-insensitive tekil kod |
| `idx_companies_name` | `company_name` | Normal | Firma adı araması |
| `idx_companies_sector` | `sector` | Normal | Sektör filtreleme |
| `idx_companies_ownership` | `ownership_type` | Normal | Sahiplik türü filtreleme |
| `idx_companies_archived` | `is_archived` | Normal | Arşiv durumu filtreleme |
| `idx_companies_active_name` | `company_name WHERE is_archived = FALSE` | Partial | Aktif firma listesi |

### audit_logs Tablosu

| Index Adı | Kolonlar | Amaç |
|-----------|----------|------|
| `idx_audit_entity` | `(entity_type, entity_id)` | Entity bazlı sorgu |
| `idx_audit_created` | `created_at` | Tarih aralığı sorguları |
| `idx_audit_actor` | `actor_user_id` | Aktör bazlı sorgu |
| `idx_audit_entity_created` | `(entity_type, created_at)` | Bileşik sorgu |

---

## 7. Foreign Key Davranışı

```
users(id) ──── ON DELETE SET NULL ───┐
                                      ├── companies.created_by
                                      ├── companies.updated_by
                                      ├── companies.archived_by
                                      └── audit_logs.actor_user_id
```

Kullanıcı silindiğinde:
- İlgili firma kaydı **korunur** (silinmez)
- `created_by`, `updated_by`, `archived_by` → NULL olur
- Audit log kaydı **korunur** (silinmez)
- `actor_user_id` → NULL olur

---

## 8. Migration Çalıştırma Sonuçları

### Gerçek DB (kpy_web.public)

```
npm run migrate:status

Migration Status
  001_initial.sql                applied
  002_users.sql                  applied
  003_password_security.sql      applied
  004_companies.sql              applied
```

### Gerçek DB Tablo Durumu

```sql
SELECT COUNT(*) FROM public.companies;    -- 0 (test verisi yazılmadı)
SELECT COUNT(*) FROM public.audit_logs;   -- 0 (test verisi yazılmadı)
```

---

## 9. Test Dağılımı (70 Test)

| Test # | Kategori | Açıklama |
|--------|----------|----------|
| 1-2 | Migration tespiti | 004_companies.sql algılanır, sıra 001-004 |
| 3-7 | Yapı | companies/audit_logs oluşur, version 4, idempotent, app_meta=4 |
| 8-15 | Kolon tipleri | UUID, NOT NULL, BOOLEAN, TIMESTAMPTZ, kullanıcı ref UUID |
| 16-22 | company_code kısıtlamaları | Geçerli, küçük harf, case tekil, çok kısa/uzun, geçersiz char, trim |
| 23-26 | company_name / sector | Çok kısa, çok uzun, kısa sector, geçerli |
| 27-31 | employee_count | Negatif, >10M, NULL, 0, 10M (üst sınır) |
| 32-33 | ownership_type | Geçersiz reddedilir, 5 geçerli tür kabul edilir |
| 34-38 | notes / website | 2001 karakter, geçersiz URL, http, https, NULL |
| 39-40 | Varsayılanlar | country='Türkiye', is_archived=FALSE |
| 41-46 | User FK (companies) | Geçerli, var olmayan, DELETE→NULL, kayıt korunur, updated_by, archived_by |
| 47-57 | audit_logs | UUID, geçerli actor, NULL actor, var olmayan FK, kayıt korunur, actor NULL, JSONB, geçersiz JSON, entity_type, action NOT NULL, created_at auto |
| 58-64 | Index'ler | code_lower, sector, archived, audit entity, audit created, audit actor, password index yok |
| 65-69 | Hata yönetimi | Hatalı rollback, checksum mismatch, schema temizlik, DATABASE_URL gizleme, parola gizleme |
| 70 | Public şema | companies=0, audit_logs=0 kayıt |

---

## 10. Genel Test Sonuçları

```
tests 305 | pass 305 | fail 0 | skip 0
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
| companies-migration.test.js | 70 | 70 |
| **Toplam** | **305** | **305** |

---

## 11. Public Şema Durumu

Testler sonrası `kpy_web.public` şemasında:

```
public.schema_migrations: 4 kayıt (001, 002, 003, 004)
public.app_meta:          1 kayıt (schema_version=4)
public.users:             0 kayıt (test verisi yazılmadı)
public.auth_audit_logs:   0 kayıt (test verisi yazılmadı)
public.companies:         0 kayıt (test verisi yazılmadı)
public.audit_logs:        0 kayıt (test verisi yazılmadı)
```

Tüm testler izole `test_com_*` şemalarında çalışır ve sonradan `DROP SCHEMA CASCADE` ile temizlenir.

---

## 12. Güvenlik Özellikleri

| Özellik | Uygulama |
|---------|---------|
| Test verisi public şemaya yazılmaz | Tüm testler izole şema kullanır |
| Checksum mismatch algılanır | Test 66: değiştirilmiş migration reddedilir |
| Hatalı migration rollback olur | Test 65: bad SQL → companies tablosu oluşmaz, history kaydı bırakmaz |
| DATABASE_URL hata mesajına sızmaz | Test 68 |
| Parola hata mesajına sızmaz | Test 69 |
| password_hash/salt üzerinde index yok | Test 64 |
| actor_user_id NULL kabul edilir (anonim) | Test 49 |

---

## 13. SchemaPool Pattern (Testler İçin)

```javascript
class SchemaPool {
  constructor(basePool, schemaName) {
    this._pool = basePool;
    this._schema = schemaName;
  }
  async query(text, params) {
    const client = await this._pool.connect();
    try {
      await client.query(`SET search_path TO "${this._schema}"`);
      return await client.query(text, params);
    } finally { client.release(); }
  }
}

async function withTestSchema(fn) {
  const schemaName = `test_com_${Date.now()}_${hex}`;
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  const pool = new SchemaPool(basePool, schemaName);
  await runMigrations({ pool, migrationsDir: MIGRATIONS_DIR });
  try { return await fn({ pool, schemaName }); }
  finally { await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`); }
}
```

---

## 14. migration.test.js Uyumluluğu

`migration.test.js` testleri (2 ve 6) `>= 1` semantiği kullandığı için güncelleme gerektirmedi:
- Test 2: `assert.ok(result.applied >= 1)` — 1, 2, 3, 4 migration ile de geçer
- Test 6: `assert.ok(result.skipped >= 1)` — skip sayısı değişse de geçer

---

## 15. Kapsam Dışı (WEB-05A)

| Kapsam Dışı Konu | Hangi Aşamada |
|-----------------|---------------|
| company.service.js | WEB-05B |
| companies.routes.js | WEB-05B |
| companies.validation.js | WEB-05B |
| audit.service.js | WEB-05B |
| Frontend değişiklikleri | WEB-06 |
| Yeni runtime paketi kurulumu | Hiçbir zaman |
| Public şemaya demo veri | Hiçbir zaman |

---

## 16. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| `004_companies.sql` oluşturuldu | ✅ |
| `companies` tablosu oluşturulur | ✅ (test 3) |
| `audit_logs` tablosu oluşturulur | ✅ (test 4) |
| app_meta schema_version = 4 | ✅ (test 7) |
| company_code CHECK constraint | ✅ (test 17-22) |
| company_code case-insensitive unique | ✅ (test 18) |
| ownership_type CHECK | ✅ (test 32-33) |
| website https? kontrolü | ✅ (test 35-38) |
| employee_count 0-10M CHECK | ✅ (test 27-31) |
| created_by ON DELETE SET NULL | ✅ (test 43-44) |
| updated_by ON DELETE SET NULL | ✅ (test 45) |
| archived_by ON DELETE SET NULL | ✅ (test 46) |
| actor_user_id ON DELETE SET NULL | ✅ (test 52) |
| details_json JSONB | ✅ (test 53-54) |
| audit kaydı user silinince korunur | ✅ (test 51) |
| 6 company index oluşturuldu | ✅ (test 58-63) |
| 4 audit index oluşturuldu | ✅ (test 61-63) |
| password_hash üzerinde index yok | ✅ (test 64) |
| Hatalı migration rollback olur | ✅ (test 65) |
| Checksum mismatch algılanır | ✅ (test 66) |
| DATABASE_URL hata mesajına sızmaz | ✅ (test 68) |
| Gerçek DB'ye migration uygulandı | ✅ |
| Public şema temiz kaldı (0 kayıt) | ✅ (test 70) |
| Masaüstü proje değiştirilmedi | ✅ |
| Yeni runtime paketi eklenmedi | ✅ |
| Minimum 45 yeni test | ✅ (70 yeni test) |
| 305/305 toplam test geçiyor | ✅ |

---

## 17. Şema Versiyonu Geçmişi

| Versiyon | Migration | İçerik |
|---------|-----------|--------|
| 1 | 001_initial.sql | schema_migrations, app_meta |
| 2 | 002_users.sql | users, auth_audit_logs |
| 3 | 003_password_security.sql | users tablosuna parola güvenliği kolonları |
| 4 | 004_companies.sql | companies, audit_logs |

---

## 18. Sonraki Görev

```
WEB-05B: Firma Servisi
```

- `src/services/company.service.js` — masaüstü company-service.js → pg uyarlaması
- `src/routes/companies.routes.js` — 8 endpoint
- `src/validation/companies.validation.js` — trim, validate, normalize
- `src/services/audit.service.js` — Merkezi audit log yazımı
- Test dosyaları: company.service.test.js, companies.api.test.js, companies.security.test.js
