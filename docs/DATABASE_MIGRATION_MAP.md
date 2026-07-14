# DATABASE_MIGRATION_MAP — SQLite → PostgreSQL Geçiş Planı

Kaynak: `KPY-Field-System` SQLite şeması (4 migration)  
Hedef: PostgreSQL 15+  
Tarih: 2026-06-29

---

## Genel Dönüşüm Kuralları

| SQLite Davranışı | PostgreSQL Karşılığı |
|-----------------|---------------------|
| `TEXT PRIMARY KEY` (UUID string) | `UUID PRIMARY KEY DEFAULT gen_random_uuid()` |
| `INTEGER NOT NULL DEFAULT 0 CHECK (IN (0,1))` | `BOOLEAN NOT NULL DEFAULT FALSE` |
| `TEXT` tarih/zaman alanı | `TIMESTAMPTZ` |
| `datetime('now')` | `NOW()` veya `CURRENT_TIMESTAMP` |
| `COLLATE NOCASE` UNIQUE | `UNIQUE` + `LOWER()` fonksiyon index |
| `better-sqlite3` sync API | `pg` async/await Pool API |
| `db.prepare(...).get()` | `await pool.query(...) → rows[0]` |
| `db.prepare(...).all()` | `await pool.query(...) → rows` |
| `db.prepare(...).run()` | `await pool.query(...)` |
| `db.transaction(fn)()` | `BEGIN / COMMIT` ile manuel transaction |
| `?` parametresi | `$1, $2, ...` parametresi |
| `LIKE` (case-insensitive) | `ILIKE` |
| `COUNT(*) AS c ... .get().c` | `rows[0].count` (text, parseInt gerekir) |

---

## Tablo 1: schema_migrations

### SQLite (001_initial.sql)
```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  applied_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
```

### PostgreSQL Karşılığı
```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER      PRIMARY KEY,
  name       TEXT         NOT NULL,
  applied_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

**Değişiklikler:**
- `TEXT` tarih → `TIMESTAMPTZ`
- `datetime('now')` → `NOW()`

**Index:** PRIMARY KEY yeterli  
**Foreign key:** Yok  
**Constraint:** Yok (version INTEGER PK)

---

## Tablo 2: app_meta

### SQLite (001_initial.sql)
```sql
CREATE TABLE IF NOT EXISTS app_meta (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### PostgreSQL Karşılığı
```sql
CREATE TABLE IF NOT EXISTS app_meta (
  key        TEXT         PRIMARY KEY,
  value      TEXT,
  updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

**Değişiklikler:**
- `TEXT` tarih → `TIMESTAMPTZ`
- `datetime('now')` → `NOW()`

---

## Tablo 3: users

### SQLite (002_users.sql + 003_password_security.sql)
```sql
CREATE TABLE IF NOT EXISTS users (
  id                 TEXT    PRIMARY KEY,
  username           TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  full_name          TEXT    NOT NULL,
  password_hash      TEXT    NOT NULL,
  password_salt      TEXT    NOT NULL,
  password_algorithm TEXT    NOT NULL DEFAULT 'scrypt',
  role               TEXT    NOT NULL CHECK (role IN ('admin', 'field_expert', 'viewer')),
  is_active          INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until       TEXT,
  last_login_at      TEXT,
  created_at         TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- 003 eklentiler:
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  password_changed_at  TEXT,
  password_reset_at    TEXT,
  password_reset_by    TEXT
);
```

### PostgreSQL Karşılığı
```sql
CREATE TABLE IF NOT EXISTS users (
  id                   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  username             TEXT         NOT NULL,
  full_name            TEXT         NOT NULL,
  password_hash        TEXT         NOT NULL,
  password_salt        TEXT         NOT NULL,
  password_algorithm   TEXT         NOT NULL DEFAULT 'scrypt',
  role                 TEXT         NOT NULL CHECK (role IN ('admin', 'field_expert', 'viewer')),
  is_active            BOOLEAN      NOT NULL DEFAULT TRUE,
  failed_login_count   INTEGER      NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  last_login_at        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  must_change_password BOOLEAN      NOT NULL DEFAULT FALSE,
  password_changed_at  TIMESTAMPTZ,
  password_reset_at    TIMESTAMPTZ,
  password_reset_by    UUID         REFERENCES users(id) ON DELETE SET NULL
);

-- COLLATE NOCASE yerine case-insensitive unique index
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username));
```

**Değişiklikler:**
| Alan | SQLite | PostgreSQL | Uygulama Notu |
|------|--------|------------|---------------|
| `id` | TEXT UUID | UUID | `gen_random_uuid()` veya uygulama katmanı `crypto.randomUUID()` |
| `username` UNIQUE | `COLLATE NOCASE` | `LOWER()` index | Servis katmanı `normalizeUsername()` zaten küçük harfe çevirir |
| `is_active` | `INTEGER CHECK (0,1)` | `BOOLEAN` | `=== 1` karşılaştırması → `=== true` |
| `must_change_password` | `INTEGER CHECK (0,1)` | `BOOLEAN` | Aynı |
| `locked_until` | TEXT | TIMESTAMPTZ | `new Date(locked_until) > new Date()` çalışmaya devam eder |
| `last_login_at` | TEXT | TIMESTAMPTZ | |
| `created_at` | TEXT | TIMESTAMPTZ | |
| `updated_at` | TEXT | TIMESTAMPTZ | |
| `password_changed_at` | TEXT | TIMESTAMPTZ | |
| `password_reset_at` | TEXT | TIMESTAMPTZ | |
| `password_reset_by` | TEXT | UUID FK | |

**Index'ler:**
```sql
CREATE INDEX IF NOT EXISTS idx_users_username ON users (LOWER(username));
```

---

## Tablo 4: auth_audit_logs

### SQLite (002_users.sql)
```sql
CREATE TABLE IF NOT EXISTS auth_audit_logs (
  id               TEXT    PRIMARY KEY,
  user_id          TEXT,
  username_attempt TEXT,
  event_type       TEXT    NOT NULL,
  success          INTEGER NOT NULL CHECK (success IN (0, 1)),
  details          TEXT,
  created_at       TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
```

### PostgreSQL Karşılığı
```sql
CREATE TABLE IF NOT EXISTS auth_audit_logs (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID         REFERENCES users(id) ON DELETE SET NULL,
  username_attempt TEXT,
  event_type       TEXT         NOT NULL,
  success          BOOLEAN      NOT NULL,
  details          TEXT,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

**Değişiklikler:**
| Alan | SQLite | PostgreSQL |
|------|--------|------------|
| `id` | TEXT | UUID |
| `user_id` | TEXT FK | UUID FK |
| `success` | `INTEGER CHECK (0,1)` | BOOLEAN |
| `created_at` | TEXT | TIMESTAMPTZ |

**Index'ler:**
```sql
CREATE INDEX IF NOT EXISTS idx_auth_logs_user    ON auth_audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_logs_created ON auth_audit_logs(created_at);
```

---

## Tablo 5: companies

### SQLite (004_companies.sql)
```sql
CREATE TABLE IF NOT EXISTS companies (
  id             TEXT    PRIMARY KEY,
  company_code   TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  company_name   TEXT    NOT NULL,
  sector         TEXT    NOT NULL,
  sub_sector     TEXT,
  employee_count INTEGER CHECK (employee_count IS NULL OR employee_count >= 0),
  ownership_type TEXT    NOT NULL DEFAULT 'private'
    CHECK (ownership_type IN ('private','public','mixed','ngo','other')),
  country        TEXT    NOT NULL DEFAULT 'Türkiye',
  city           TEXT,
  website        TEXT,
  notes          TEXT,
  is_archived    INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_by     TEXT    NOT NULL,
  updated_by     TEXT,
  archived_by    TEXT,
  created_at     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at    TEXT,
  FOREIGN KEY (created_by)  REFERENCES users(id),
  FOREIGN KEY (updated_by)  REFERENCES users(id),
  FOREIGN KEY (archived_by) REFERENCES users(id)
);
```

### PostgreSQL Karşılığı
```sql
CREATE TABLE IF NOT EXISTS companies (
  id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  company_code   TEXT         NOT NULL,
  company_name   TEXT         NOT NULL,
  sector         TEXT         NOT NULL,
  sub_sector     TEXT,
  employee_count INTEGER      CHECK (employee_count IS NULL OR employee_count >= 0),
  ownership_type TEXT         NOT NULL DEFAULT 'private'
    CHECK (ownership_type IN ('private','public','mixed','ngo','other')),
  country        TEXT         NOT NULL DEFAULT 'Türkiye',
  city           TEXT,
  website        TEXT,
  notes          TEXT,
  is_archived    BOOLEAN      NOT NULL DEFAULT FALSE,
  created_by     UUID         NOT NULL REFERENCES users(id),
  updated_by     UUID         REFERENCES users(id),
  archived_by    UUID         REFERENCES users(id),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  archived_at    TIMESTAMPTZ
);

-- COLLATE NOCASE yerine
CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_code_lower
  ON companies (LOWER(company_code));
```

**Değişiklikler:**
| Alan | SQLite | PostgreSQL |
|------|--------|------------|
| `id` | TEXT | UUID |
| `company_code` UNIQUE | `COLLATE NOCASE` | `LOWER()` unique index |
| `is_archived` | `INTEGER CHECK (0,1)` | BOOLEAN |
| `created_by` | TEXT FK | UUID FK |
| `updated_by` | TEXT FK | UUID FK |
| `archived_by` | TEXT FK | UUID FK |
| `created_at` | TEXT | TIMESTAMPTZ |
| `updated_at` | TEXT | TIMESTAMPTZ |
| `archived_at` | TEXT | TIMESTAMPTZ |

**Index'ler:**
```sql
CREATE INDEX IF NOT EXISTS idx_companies_name     ON companies(company_name);
CREATE INDEX IF NOT EXISTS idx_companies_sector   ON companies(sector);
CREATE INDEX IF NOT EXISTS idx_companies_archived ON companies(is_archived);
```

---

## Tablo 6: audit_logs

### SQLite (004_companies.sql)
```sql
CREATE TABLE IF NOT EXISTS audit_logs (
  id            TEXT    PRIMARY KEY,
  actor_user_id TEXT,
  action        TEXT    NOT NULL,
  entity_type   TEXT    NOT NULL,
  entity_id     TEXT,
  details_json  TEXT,
  created_at    TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
```

### PostgreSQL Karşılığı
```sql
CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID         REFERENCES users(id) ON DELETE SET NULL,
  action        TEXT         NOT NULL,
  entity_type   TEXT         NOT NULL,
  entity_id     UUID,
  details_json  JSONB,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

**Değişiklikler:**
| Alan | SQLite | PostgreSQL | Not |
|------|--------|------------|-----|
| `id` | TEXT | UUID | |
| `actor_user_id` | TEXT FK | UUID FK | |
| `entity_id` | TEXT | UUID | Firma veya kullanıcı ID'si |
| `details_json` | TEXT (JSON string) | JSONB | Sorgu ve filtreleme için |
| `created_at` | TEXT | TIMESTAMPTZ | |

**Index'ler:**
```sql
CREATE INDEX IF NOT EXISTS idx_audit_entity  ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_actor   ON audit_logs(actor_user_id);
```

---

## Servis Katmanı Kod Değişiklikleri

### Parametre Stili

**SQLite (better-sqlite3):**
```js
db.prepare('SELECT * FROM users WHERE id = ?').get(id)
db.prepare('INSERT INTO users (id, username) VALUES (?, ?)').run(id, username)
```

**PostgreSQL (pg):**
```js
const res = await pool.query('SELECT * FROM users WHERE id = $1', [id])
res.rows[0]
await pool.query('INSERT INTO users (id, username) VALUES ($1, $2)', [id, username])
```

### Boolean Karşılaştırma

**SQLite:**
```js
if (user.is_active === 1) ...
if (user.must_change_password === 1) ...
```

**PostgreSQL:**
```js
if (user.is_active === true) ...
if (user.must_change_password === true) ...
```

### LIKE → ILIKE

**SQLite:**
```js
where.push('(company_code LIKE ? OR company_name LIKE ?)')
```

**PostgreSQL:**
```js
where.push(`(company_code ILIKE $${n} OR company_name ILIKE $${n+1})`)
```

### Transaction

**SQLite:**
```js
const txn = db.transaction(() => { /* sync */ })
txn()
```

**PostgreSQL:**
```js
const client = await pool.connect()
try {
  await client.query('BEGIN')
  /* ... */
  await client.query('COMMIT')
} catch (e) {
  await client.query('ROLLBACK')
} finally {
  client.release()
}
```

### COUNT Sonucu

**SQLite:**
```js
const row = db.prepare('SELECT COUNT(*) AS c FROM users').get()
row.c  // number
```

**PostgreSQL:**
```js
const res = await pool.query('SELECT COUNT(*) AS c FROM users')
parseInt(res.rows[0].c)  // pg COUNT string döner
```

---

## Migration Sırası (PostgreSQL)

```
001_schema_migrations.sql   — schema_migrations + app_meta
002_users.sql               — users + auth_audit_logs
003_password_security.sql   — users tablosuna ek kolonlar
004_companies.sql           — companies + audit_logs
```

PostgreSQL migration runner `schema_migrations` tablosunu kullanır.  
Her migration transaction içinde çalışır; başarısız olursa rollback eder.

---

## Risk Analizi

| Risk | Detay | Önlem |
|------|-------|-------|
| UUID tip değişimi | Mevcut masaüstü verileri TEXT UUID; PostgreSQL tip dönüşümü gerekebilir | Web verisi sıfırdan başlar; migrasyon gerekmez |
| Boolean dönüşümü | `=== 1` yerine `=== true` — tüm servislerde tarama gerekli | Servis kodunu yazmadan önce checklist oluştur |
| COLLATE NOCASE → LOWER() | Benzersizlik kontrolü uygulama katmanında `normalizeCode()` / `normalizeUsername()` zaten yapıyor | PostgreSQL'de de aynı normalize mantığı korunur |
| LIKE case sensitivity | SQLite LIKE büyük/küçük harf duyarsız ASCII için; PostgreSQL LIKE duyarlı | `ILIKE` kullan veya `LOWER()` wrap |
| Sync → Async | better-sqlite3 tüm sorguları sync; pg async — servis katmanı tamamen async olacak | Zaten `async function` kalıbı kullanılıyor; `await pool.query(...)` eklenecek |
| TEXT tarih parsing | Mevcut `new Date(user.locked_until)` ISO8601 string parsar; pg TIMESTAMPTZ JS Date nesnesi döner | `locked_until > new Date()` her iki durumda çalışır |
