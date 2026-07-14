# WEB_01_RESULT — Envanter ve Geçiş Planı Sonuç Raporu

Aşama: WEB-01  
Tarih: 2026-06-29  
Kaynak: KPY-Field-System v0.3.0 (221/221 test)

---

## İncelenen Dosyalar

| Kategori | Dosya Sayısı |
|----------|-------------|
| IPC handler dosyaları | 4 (`auth-ipc.js`, `companies-ipc.js`, `users-ipc.js`, `database-ipc.js`) |
| Servis dosyaları | 2 (`auth-service.js`, `company-service.js`) |
| Veritabanı migration dosyaları | 4 (`001` → `004`) |
| Renderer view dosyaları | 19 |
| Engine dosyaları | 11 |
| Core dosyaları | 6 (`app.js`, `router.js`, `state.js`, `utils.js`, `constants.js`, `storage.js`) |
| CSS dosyaları | 9 |
| HTML dosyaları | 2 (`index.html`, `login.html`) |
| Test dosyaları | 6 HTML + 6 JS = 12 |
| Ana Electron dosyaları | 2 (`main.js`, `preload.js`) |
| **Toplam** | **~87** |

---

## Yeniden Kullanılabilir Modüller

### Doğrudan Kopyalanabilir (Değişiklik Gerekmez)

- **11 engine dosyası** — Tamamen bağımsız saf JavaScript motoru; IPC kullanmaz
  - scoring, consistency, dna, recommendation, roadmap, benchmark, evidence, extraction, similarity, simulation, summary
- **9 CSS dosyası** — T-ERA tasarım sistemi; framework bağımsız
- **5 statik veri dosyası** — dimensions, questions, rules, recommendations, practices
- **Branding** — t-era-logo.jpg
- **core/router.js** — Hash-tabanlı SPA router; çalışıyor
- **core/utils.js** — Bağımsız yardımcılar
- **core/constants.js** — Sabitler
- **core/state.js** — In-memory state

### Küçük Değişiklikle Kullanılabilir (Repository swap)

- **login.js** — `window.kpyDesktop.auth.*` → `AuthRepository.*` (6 çağrı)
- **core/app.js** — `window.kpyDesktop.auth.*` → `AuthRepository.*` (4 çağrı)
- **views/companies.js** — `window.kpyDesktop.companies.*` → `CompanyRepository.*` (6 çağrı)
- **views/company-detail.js** — `window.kpyDesktop.companies.get()` → `CompanyRepository.get()` (1 çağrı)
- **views/company-form.js** — `window.kpyDesktop.companies.*` → `CompanyRepository.*` (2 çağrı)
- **views/user-management.js** — `window.kpyDesktop.users.*` → `UserRepository.*` (5 çağrı)
- **14 diğer view** — Zaten IPC-bağımsız; minimal değişiklik (state/routing)
- **2 HTML şablonu** — CSP başlıkları web'e uyarlanacak

---

## Electron'a Özel Modüller (Atılacak)

| Dosya / Bileşen | Neden |
|-----------------|-------|
| `main.js` | Electron process yönetimi |
| `preload.js` | Electron contextBridge |
| `src/ipc/auth-ipc.js` | `ipcMain.handle` |
| `src/ipc/companies-ipc.js` | `ipcMain.handle` |
| `src/ipc/users-ipc.js` | `ipcMain.handle` |
| `src/ipc/database-ipc.js` | `ipcMain.handle` |
| `window.kpyDesktop.*` API | contextBridge nesnesi |
| `electron` npm paketi | Masaüstüne özel |
| `better-sqlite3` npm paketi | Electron-native binding |

---

## SQLite'a Özel Modüller (PostgreSQL'e Uyarlanacak)

| Bileşen | Değişiklik |
|---------|-----------|
| `src/database/db.js` | `better-sqlite3` → `pg Pool` |
| `001_initial.sql` | `datetime('now')` → `NOW()`, TEXT tarih → TIMESTAMPTZ |
| `002_users.sql` | UUID TEXT → UUID tip, INTEGER bool → BOOLEAN, COLLATE NOCASE → LOWER() index |
| `003_password_security.sql` | Sözdizimi uyumlu; PostgreSQL ALTER TABLE çalışır |
| `004_companies.sql` | UUID TEXT → UUID tip, INTEGER bool → BOOLEAN, COLLATE NOCASE → LOWER() index |
| Tüm `?` parametreleri | `$1, $2...` olacak |
| `db.prepare().get/all/run()` | `await pool.query(...)` olacak |
| `db.transaction(fn)()` | `BEGIN/COMMIT` transaction olacak |

---

## API Endpoint Sayısı

| Grup | Endpoint Sayısı |
|------|----------------|
| Auth | 7 |
| Users | 5 |
| Companies | 8 |
| Health | 1 |
| **Toplam** | **21** |

---

## PostgreSQL'e Taşınacak Tablo Sayısı

| Tablo | Öncelik |
|-------|---------|
| `schema_migrations` | Migration 1 |
| `app_meta` | Migration 1 |
| `users` | Migration 2+3 |
| `auth_audit_logs` | Migration 2 |
| `companies` | Migration 4 |
| `audit_logs` | Migration 4 |
| **Toplam** | **6 tablo** |

---

## Riskler

| Risk | Seviye | Önlem |
|------|--------|-------|
| Boolean dönüşümü (`=== 1` → `=== true`) | Orta | Servis kodunu yazmadan önce sistematik tarama gerekli |
| COLLATE NOCASE davranışı | Orta | `LOWER()` index + uygulama katmanı normalize — ikisi birlikte çalışır |
| Sync → Async sorgu stili | Düşük | `better-sqlite3` sync; `pg` async — ancak servisler zaten `async function` |
| COUNT string dönüşümü | Düşük | `parseInt(res.rows[0].c)` unutulursa bug; test ile yakalanır |
| Demo modu sürekliliği | Düşük | Demo modu statik veriye dayalı; web'de de çalışmaya devam eder |
| Session timeout | Orta | Masaüstünde session process belleğinde; web'de store gerekli |
| CSRF açıkları | Orta | SameSite=Strict birincil koruma; çift gönderim cookie ek katman |
| AI API anahtarı sızması | Yüksek | Anahtar yalnızca `.env` dosyasında; frontend'e hiç çıkmaz |

---

## Oluşturulan Belgeler

| Belge | Yol | Amaç |
|-------|-----|------|
| WEB_MIGRATION_AUDIT.md | `docs/` | Tüm dosyaların yeniden kullanım sınıflandırması |
| API_CONTRACT.md | `docs/` | 21 endpoint'in tam sözleşmesi |
| DATABASE_MIGRATION_MAP.md | `docs/` | 6 tablo SQLite → PostgreSQL haritası |
| WEB_ARCHITECTURE.md | `docs/` | Klasör yapısı, güvenlik, çevrimdışı, AI |
| WEB_PLAN.md | kök | 11 aşamalı geliştirme planı |
| WEB_STATUS.md | kök | Modül durum tablosu |
| WEB_01_RESULT.md | kök | Bu dosya |

---

## WEB-02 için Tek Görev

```
Express 5 API iskeletini, PostgreSQL bağlantısını ve ilk health endpoint'ini kur.
```

**Detay:**
1. `apps/api/` dizini oluştur
2. `package.json` — Express 5, pg, express-session, helmet, cors, dotenv
3. `src/app.js` — Express app factory
4. `src/server.js` — HTTP server
5. `src/database/pool.js` — pg Pool (DATABASE_URL env'den)
6. `src/routes/health.routes.js` — `GET /api/v1/health`
7. `src/middleware/errorHandler.js` — 500 hataları merkezi yönetim
8. `.env.example`

**Kabul Kriteri:** `GET /api/v1/health` → `{ ok: true, database: "connected" }` döner.

---

## Masaüstü Test Temeli Korunuyor

| Metrik | Değer |
|--------|-------|
| Masaüstü sürüm | v0.3.0 |
| Test sayısı | 221/221 |
| Son test tarihi | WEB-01 öncesi |
| Masaüstü projeye dokunuldu mu? | **Hayır** |
