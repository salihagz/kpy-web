# WEB_MIGRATION_AUDIT — Mevcut Sistem Yeniden Kullanım Envanteri

Kaynak: `KPY-Field-System v0.3.0`  
Tarih: 2026-06-29  
Test temeli: 221/221

---

## 1. Doğrudan Web'de Yeniden Kullanılabilir

Bu dosyalar sıfır veya minimal değişiklikle web sürümüne taşınabilir.

### CSS — Stil Sistemi

| Dosya | Konum | Notlar |
|-------|-------|--------|
| `variables.css` | `src/renderer/assets/css/` | CSS custom properties, T-ERA renk sistemi — olduğu gibi |
| `base.css` | `src/renderer/assets/css/` | Reset, tipografi, temel kurallar |
| `components.css` | `src/renderer/assets/css/` | Button, badge, card, tablo, form bileşenleri |
| `layout.css` | `src/renderer/assets/css/` | Sidebar, topbar, main alanı grid |
| `charts.css` | `src/renderer/assets/css/` | Chart konteyner stilleri |
| `presentation.css` | `src/renderer/assets/css/` | Sunum modu |
| `print.css` | `src/renderer/assets/css/` | Yazdırma stilleri |
| `login.css` | `src/renderer/assets/css/` | Giriş ekranı |
| `branding.css` | `src/renderer/assets/css/` | T-ERA logo ve marka |

### Görsel Varlıklar

| Dosya | Konum | Notlar |
|-------|-------|--------|
| `t-era-logo.jpg` | `src/renderer/assets/branding/` | T-ERA logo |

### HTML Şablonları

| Dosya | Konum | Notlar |
|-------|-------|--------|
| `index.html` | `src/renderer/` | Ana uygulama shell — CSP başlıkları web'e uyarlanacak |
| `login.html` | `src/renderer/` | Giriş ekranı |

### Saf JavaScript Motorları (Bağımsız, IPC Kullanmaz)

| Dosya | Bağımlılık | Notlar |
|-------|-----------|--------|
| `engines/scoring.js` | Yalnızca `data/` nesneleri | Tamamen taşınabilir |
| `engines/consistency.js` | Yalnızca `data/` nesneleri | |
| `engines/dna.js` | Yalnızca `data/` nesneleri | |
| `engines/recommendation.js` | Yalnızca `data/` nesneleri | |
| `engines/roadmap.js` | Yalnızca `data/` nesneleri | |
| `engines/benchmark.js` | Yalnızca `data/` nesneleri | |
| `engines/evidence.js` | Yalnızca `data/` nesneleri | |
| `engines/extraction.js` | Yalnızca `data/` nesneleri | |
| `engines/similarity.js` | Yalnızca `data/` nesneleri | |
| `engines/simulation.js` | Yalnızca `data/` nesneleri | |
| `engines/summary.js` | Yalnızca `data/` nesneleri | |

### Sabit Veri Dosyaları

| Dosya | Notlar |
|-------|--------|
| `data/dimensions.js` | Boyut tanımları, ağırlıklar — statik |
| `data/questions.js` | Soru bankası — statik |
| `data/rules.js` | Doğrulama kuralları — statik |
| `data/recommendations.js` | Öneri metinleri — statik |
| `data/practices.js` | Pratikler — statik |

### Core Yardımcılar

| Dosya | Notlar |
|-------|--------|
| `core/utils.js` | `escapeHtml`, `svgIcon`, tarih formatlama — bağımsız |
| `core/constants.js` | `NAV_ITEMS`, sabitler — bağımsız |
| `core/state.js` | In-memory state yönetimi — bağımsız |

---

## 2. Küçük Değişiklikle Yeniden Kullanılabilir

### Değiştirilmesi Gereken: `window.kpyDesktop.*` → Repository katmanı

| Dosya | Mevcut Bağımlılık | Gerekli Değişiklik |
|-------|------------------|-------------------|
| `views/companies.js` | `window.kpyDesktop.companies.*` | `CompanyRepository.*` |
| `views/company-detail.js` | `window.kpyDesktop.companies.get()` | `CompanyRepository.get()` |
| `views/company-form.js` | `window.kpyDesktop.companies.create/update()` | `CompanyRepository.*` |
| `views/user-management.js` | `window.kpyDesktop.users.*` | `UserRepository.*` |
| `core/app.js` | `window.kpyDesktop.auth.*` | `AuthRepository.*` |
| `assets/js/login.js` | `window.kpyDesktop.auth.*` | `AuthRepository.*` |

### Router

| Dosya | Değişiklik Seviyesi | Notlar |
|-------|-------------------|--------|
| `core/router.js` | Minimal | Hash-tabanlı SPA router — olduğu gibi çalışır |

### Bildirim / Modal Bileşenleri

| Dosya | Değişiklik Seviyesi | Notlar |
|-------|-------------------|--------|
| `core/app.js` (modal kodu) | Minimal | `openChangePasswordModal` — CSS sınıfları aynı |

### Görünüm Bileşenleri (IPC-bağımsız olanlar)

| Dosya | Bağımlılık | Değişiklik |
|-------|-----------|-----------|
| `views/assessment.js` | `data/` nesneleri | Minimal |
| `views/dashboard.js` | `data/` + `Scoring` | Minimal |
| `views/gap.js` | `Scoring` + `State` | Minimal |
| `views/dna.js` | `dna` engine | Minimal |
| `views/contradiction.js` | `consistency` engine | Minimal |
| `views/benchmark-view.js` | `benchmark` engine | Minimal |
| `views/missing.js` | `data/` | Minimal |
| `views/practices.js` | `data/` | Minimal |
| `views/recommendations.js` | `recommendation` engine | Minimal |
| `views/roadmap.js` | `roadmap` engine | Minimal |
| `views/simulation.js` | `simulation` engine | Minimal |
| `views/summary.js` | `summary` engine | Minimal |
| `views/evidence.js` | `evidence` engine | Minimal |
| `views/presentation.js` | CSS/modal | Minimal |

---

## 3. Web Backend'e Taşınması Gereken

Bu modüller Express API'ye taşınır; frontend doğrudan erişemez.

| Modül | Mevcut Konum | Web Karşılığı |
|-------|-------------|---------------|
| `auth-service.js` | `src/services/` | `apps/api/src/services/auth.service.js` |
| `company-service.js` | `src/services/` | `apps/api/src/services/company.service.js` |
| Parola hashleme (scrypt) | `auth-service.js` | Backend'de Node.js `crypto.scrypt` — aynı algoritma |
| Rol/izin haritası (PERMISSIONS) | `auth-service.js` | `apps/api/src/middleware/authorize.js` |
| Audit log yazma | `auth-service.js` + `company-service.js` | `apps/api/src/services/audit.service.js` |
| Veritabanı erişimi | `src/database/db.js` | `apps/api/src/database/` (PostgreSQL / pg) |
| SQLite migration-runner | `src/database/migration-runner.js` | Ayrı migration sistemi (`database/migrations/`) |

---

## 4. Electron'a Özel — Web'de Kullanılmayacak

| Dosya / Modül | Neden Web'de Yok |
|---------------|-----------------|
| `main.js` | Electron process yönetimi |
| `preload.js` | Electron contextBridge IPC köprüsü |
| `src/ipc/auth-ipc.js` | `ipcMain.handle` kaydı |
| `src/ipc/companies-ipc.js` | `ipcMain.handle` kaydı |
| `src/ipc/users-ipc.js` | `ipcMain.handle` kaydı |
| `src/ipc/database-ipc.js` | `ipcMain.handle` kaydı |
| `window.kpyDesktop.*` | Electron contextBridge API'si |
| `ipcRenderer.invoke(...)` | Electron IPC çağrısı |
| `ipcMain` | Electron ana process event listener |
| `BrowserWindow` | Electron pencere yönetimi |
| `electron` paketi | Node.js masaüstü çerçevesi |
| `better-sqlite3` paketi | Electron-native SQLite binding |
| Test betikleri (`--test-*` flag) | Electron process argümanı |
| `package.json scripts (test:*)` | `electron . --test-*` format |

---

## 5. SQLite'a Özel — PostgreSQL'e Uyarlanacak

| Bileşen | Mevcut SQLite Kullanımı | PostgreSQL Uyarlaması |
|---------|------------------------|----------------------|
| `db.js` | `new Database(path)` (better-sqlite3) | `new Pool(config)` (pg) |
| `001_initial.sql` | `datetime('now')` | `CURRENT_TIMESTAMP` veya `NOW()` |
| `002_users.sql` | `TEXT PRIMARY KEY` UUID | `UUID PRIMARY KEY` |
| `002_users.sql` | `INTEGER NOT NULL CHECK (0,1)` | `BOOLEAN NOT NULL` |
| `002_users.sql` | `TEXT` tarih alanları | `TIMESTAMPTZ` |
| `002_users.sql` | `COLLATE NOCASE` | `CITEXT` extension veya `LOWER()` index |
| `003_password_security.sql` | `ALTER TABLE ADD COLUMN` | PostgreSQL sözdizimi uyumlu |
| `004_companies.sql` | `TEXT PRIMARY KEY` UUID | `UUID PRIMARY KEY` |
| `004_companies.sql` | `INTEGER DEFAULT 0 CHECK (0,1)` | `BOOLEAN NOT NULL DEFAULT FALSE` |
| `004_companies.sql` | `COLLATE NOCASE` unique | `UNIQUE + LOWER() index` |
| Sync sorgu stili | `db.prepare(...).get/all/run()` | `await pool.query(...)` async |
| Transaction | `db.transaction(fn)()` | `BEGIN / COMMIT` veya pg transaction |
| `CURRENT_TIMESTAMP` | Tamam | Tamam |
| `datetime('now')` | SQLite-özel | `NOW()` |

---

## 6. Demo Veri Dosyaları

| Dosya | Notlar |
|-------|--------|
| `data/assessments.js` | Demo değerlendirme verileri — web'de API'den gelecek |
| `data/companies.js` | Demo firma verileri — web'de API'den gelecek |

Demo modu web sürümünde korunabilir ama veriler localStorage/IndexedDB'de tutulur.

---

## Özet Sayılar

| Kategori | Dosya Sayısı |
|----------|-------------|
| Doğrudan yeniden kullanılabilir | 35 |
| Küçük değişiklikle yeniden kullanılabilir | 21 |
| Backend'e taşınacak | 8 |
| Electron'a özel / atılacak | 8 |
| SQLite'a özel / uyarlanacak | 6 migration + 1 db.js |
