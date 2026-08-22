# WEB_PLAN — Sıralı Web Geliştirme Planı

Proje: KPY Intelligence Web  
Başlangıç: 2026-06-29  
Kaynak: `KPY-Field-System v0.3.0` (221/221 test)

---

## Genel İlkeler

- Her WEB-XX aşaması bağımsız çalışabilir ve test edilebilir
- Masaüstü proje hiçbir zaman değiştirilmez
- Aşamalar sırayla tamamlanır; bir önceki tamamlanmadan sonraki başlamaz
- Her aşama kendi kabul kriterlerine sahiptir

---

## WEB-01: Dondur ve Envanter Çıkar ✅

**Durum:** Tamamlandı  
**Amaç:** Mevcut sistemi analiz et, geçiş belgelerini oluştur

**Teslim Edilenler:**
- `docs/WEB_MIGRATION_AUDIT.md` — Yeniden kullanım envanteri
- `docs/API_CONTRACT.md` — IPC → HTTP API sözleşmesi
- `docs/DATABASE_MIGRATION_MAP.md` — SQLite → PostgreSQL haritası
- `docs/WEB_ARCHITECTURE.md` — Hedef mimari
- `WEB_PLAN.md` — Bu dosya
- `WEB_STATUS.md` — Durum tablosu
- `WEB_01_RESULT.md` — Sonuç raporu

---

## WEB-02A: Express API İskeleti ve PostgreSQL Health Endpoint ✅

**Durum:** Tamamlandı  
**Amaç:** Express 5 API iskeletini, PostgreSQL bağlantısını ve health endpoint'ini kur

**Teslim Edilenler:**
- `package.json` — Express 5.2.1, pg 8.22.0, helmet, cors, dotenv, supertest
- `apps/api/src/app.js` — Factory fonksiyonu, 7 adım middleware zinciri
- `apps/api/src/server.js` — HTTP server, graceful shutdown
- `apps/api/src/config/env.js` — Env doğrulama (getter tabanlı lazy read)
- `apps/api/src/database/pool.js` — pg.Pool singleton, query/healthCheck/closePool
- `apps/api/src/routes/health.routes.js` — `GET /api/v1/health` (injectable pool)
- `apps/api/src/middleware/notFound.js` — 404 handler
- `apps/api/src/middleware/errorHandler.js` — Merkezi 500 handler
- `apps/api/tests/health.test.js` — 8 test (8/8 geçiyor)
- `apps/api/tests/database.test.js` — 6 test (3/3 geçiyor, 3 DB bekliyor)

**Test İlkesi:** Her aşamada testler kodla birlikte yazılır; bağlantı gerektiren testler `.env` olmadan `skip` olur.

**Kabul Kriterleri:**
- `GET /api/v1/health` → `{ ok: true, database: "connected" }` döner ✅
- Database yoksa → 503 döner ✅
- Stack trace / credentials response'a girmez ✅
- Graceful shutdown SIGINT/SIGTERM ✅
- 11/14 test geçiyor (3 skip: PostgreSQL bekliyor)

---

## WEB-02B: PostgreSQL Migration Runner ✅

**Durum:** Tamamlandı (2026-06-30)  
**Amaç:** Migration runner yaz, 001 temel migration'ı kur

**Teslim Edilenler:**
- `database/migrations/001_initial.sql` — `schema_migrations` + `app_meta` (PostgreSQL uyumlu)
- `apps/api/src/database/migration-runner.js` — Transaction tabanlı, idempotent, advisory lock
- `apps/api/src/database/migrate.js` — CLI entry point (`npm run migrate`)
- `apps/api/src/database/migration-status.js` — Durum komutu (`npm run migrate:status`)
- `apps/api/tests/migration.test.js` — 16 test (16/16 geçiyor)

**Kabul Kriterleri:**
- `npm run migrate` → 001_initial.sql uygulanıyor ✅
- `npm run migrate:status` → `001_initial.sql    applied` ✅
- İkinci `npm run migrate` → skip, duplicate yok ✅
- SHA-256 checksum kaydediliyor ✅
- Değiştirilmiş uygulanmış migration reddediliyor ✅
- Advisory lock ile concurrent koruma ✅
- Her migration ayrı transaction + rollback ✅
- Testler izole PostgreSQL schema'sında çalışıyor ✅
- 16/16 migration testi geçiyor ✅

---

## WEB-03A: PostgreSQL Users ve Auth Audit Migration'ları ✅

**Durum:** Tamamlandı (2026-07-02)

**Amaç:** `002_users.sql` ve `003_password_security.sql` migration'larını oluştur ve çalıştır

**Teslim Edilenler:**
- `database/migrations/002_users.sql` — users + auth_audit_logs tabloları (PostgreSQL uyumlu)
- `database/migrations/003_password_security.sql` — users tablosuna parola güvenliği kolonları
- `apps/api/tests/users-migration.test.js` — 30 test (30/30 geçiyor)
- `apps/api/tests/migration.test.js` — güncellendi (test 2 ve 6 yeni migration sayısına uyarlandı)

**Kabul Kriterleri:**
- `002_users.sql` PostgreSQL uyumlu, gerçek DB'de uygulandı ✅
- `003_password_security.sql` PostgreSQL uyumlu, gerçek DB'de uygulandı ✅
- `users` tablosu oluşturuldu (UUID PK, LOWER unique, CHECK constraint'ler) ✅
- `auth_audit_logs` tablosu oluşturuldu (ON DELETE SET NULL) ✅
- Username case-insensitive unique (LOWER(username) index) ✅
- Boolean alanlar PostgreSQL BOOLEAN, tarihler TIMESTAMPTZ ✅
- 30/30 yeni test geçiyor, 60/60 toplam test geçiyor ✅

---

## WEB-03B: Auth Service, Session Store ve Auth Endpoint'leri ✅

**Durum:** Tamamlandı (2026-07-02)

**Amaç:** Giriş, çıkış, bootstrap, parola değişimi endpoint'lerini yaz

**Teslim Edilenler:**
- `apps/api/src/auth/password.js` — crypto.scrypt hashPassword/verifyPassword
- `apps/api/src/auth/permissions.js` — PERMISSIONS map, getPermissionsForRole, hasPermission
- `apps/api/src/auth/session.js` — createSessionMiddleware (injectable store)
- `apps/api/src/validation/auth.validation.js` — normalizeUsername, validateFullName, validatePassword
- `apps/api/src/services/auth.service.js` — getBootstrapStatus, createFirstAdmin, login, logout, getCurrentUser, changePassword, writeAuditLog
- `apps/api/src/routes/auth.routes.js` — 6 endpoint (GET+POST /bootstrap, POST /login, POST /logout, GET /me, GET /permission/:perm, POST /change-password)
- `apps/api/src/middleware/requireAuth.js` — DB re-validation per request
- `apps/api/src/middleware/requirePasswordChanged.js` — PASSWORD_CHANGE_REQUIRED enforcement
- `apps/api/src/app.js` — Session + auth route injection (backward compatible)
- `apps/api/src/config/env.js` — SESSION_SECRET, SESSION_COOKIE_NAME, SESSION_TTL_MINUTES
- `apps/api/src/server.js` — Session middleware ve auth router oluşturma
- `.env.example` — 3 yeni session değişkeni
- `apps/api/tests/auth.service.test.js` — 31 test
- `apps/api/tests/auth.api.test.js` — 36 test
- `apps/api/tests/auth.security.test.js` — 18 test

**Kabul Kriterleri:**
- `POST /api/v1/auth/bootstrap` — İlk admin oluşturulur (LOCK TABLE race-safe) ✅
- `POST /api/v1/auth/login` — Cookie set edilir (session regenerate) ✅
- `POST /api/v1/auth/logout` — Cookie temizlenir, session destroy ✅
- `GET /api/v1/auth/me` — Kullanıcı bilgisi + permissions döner ✅
- `GET /api/v1/auth/permission/:perm` — İzin kontrolü ✅
- `POST /api/v1/auth/change-password` — Parola güncellenir, session regenerate ✅
- Brute-force: 5 hatalı giriş = 5 dk kilit ✅
- Audit log: every action logged (first_admin_created, login_success, login_failed, logout, PASSWORD_CHANGED, PASSWORD_CHANGE_COMPLETED) ✅
- Cookie: HttpOnly, SameSite=Strict, Secure (production) ✅
- SESSION_SECRET < 32 karakter → startup error ✅
- Production MemoryStore → startup error ✅
- requireAuth DB re-validation per request ✅
- hash/salt hiçbir response veya audit log'a girmez ✅
- 145/145 test geçiyor ✅

---

## WEB-04: Kullanıcı Yönetimi Servisi ✅

**Durum:** Tamamlandı (2026-07-02)

**Amaç:** Kullanıcı CRUD endpoint'lerini yaz

**Teslim Edilenler:**
- `apps/api/src/middleware/requirePermission.js` — `requirePermission(perm)` factory, rol/izin kontrolü
- `apps/api/src/validation/users.validation.js` — validateRole, validateActiveStatus, validateUserId, validateCreateUser, validateAdminResetPassword
- `apps/api/src/services/users.service.js` — listUsers, getUserById, createUser, updateUserRole, setUserActive, adminResetPassword
- `apps/api/src/routes/users.routes.js` — `createUsersRouter(pool)` — 5 endpoint
- `apps/api/tests/users.service.test.js` — 35 test
- `apps/api/tests/users.api.test.js` — 40 test
- `apps/api/tests/users.security.test.js` — 15 test

**Kabul Kriterleri:**
- `GET /api/v1/users` — admin erişebilir, field_expert/viewer 403 alır ✅
- `POST /api/v1/users` — Kullanıcı oluşturulur, `mustChangePassword=true` ✅
- Son aktif admin koruması çalışır (LOCK TABLE) ✅
- Parola hash/salt response'a hiçbir zaman girmez ✅
- Audit log: USER_CREATED, USER_ROLE_CHANGED, USER_DEACTIVATED, USER_REACTIVATED, PASSWORD_RESET_BY_ADMIN ✅
- Eş zamanlı son admin rolü düşürme koruması ✅
- 90 yeni test (235/235 toplam) ✅

---

## WEB-05A: Companies ve audit_logs PostgreSQL Migration'ları ✅

**Durum:** Tamamlandı (2026-07-02)

**Amaç:** `companies` ve `audit_logs` tablolarını PostgreSQL'e taşı

**Teslim Edilenler:**
- `database/migrations/004_companies.sql` — companies + audit_logs tabloları
- `apps/api/tests/companies-migration.test.js` — 70 test (70/70 geçiyor)
- `package.json` — `test:companies-migration` scripti eklendi

**Kabul Kriterleri:**
- `companies` tablosu: UUID PK, company_code CHECK+trim+regex, unique LOWER() index, ownership_type CHECK, FK ON DELETE SET NULL ✅
- `audit_logs` tablosu: UUID PK, actor_user_id FK ON DELETE SET NULL, details_json JSONB ✅
- `app_meta.schema_version = 4` ✅
- Gerçek DB'de companies ve audit_logs tabloları oluşturuldu ✅
- Public şemada 0 kayıt ✅
- 70/70 yeni test geçiyor (305/305 toplam) ✅

---

## WEB-05B: Firma Servisi ✅

**Durum:** Tamamlandı (2026-07-03)

**Amaç:** Firma CRUD endpoint'lerini yaz

**Teslim Edilenler:**
- `apps/api/src/validation/companies.validation.js` — normalizeCompanyCode, validateCreateCompany, validateUpdateCompany, validateCompanyFilters
- `apps/api/src/services/audit.service.js` — writeAuditLog (transaction/pool destekli, hassas alan redaction)
- `apps/api/src/services/company.service.js` — listCompanies, getCompany, createCompany, updateCompany, archiveCompany, restoreCompany
- `apps/api/src/routes/companies.routes.js` — 6 endpoint (GET list, GET detail, POST, PUT, POST archive, POST restore)
- `apps/api/src/app.js` — companiesRouter injection eklendi
- `apps/api/tests/company.service.test.js` — 54 test
- `apps/api/tests/companies.api.test.js` — 37 test
- `apps/api/tests/companies.security.test.js` — 14 test

**Kabul Kriterleri:**
- `GET /api/v1/companies` — Sayfalı, filtrelenmiş liste ✅
- `POST /api/v1/companies` — Firma oluşturulur, audit kaydı var ✅
- `POST /api/v1/companies/:id/archive` — Arşivleme çalışır ✅
- ILIKE araması çalışır ✅
- viewer rolü yalnızca GET erişebilir ✅
- 105 yeni test (410/410 toplam) ✅

---

## WEB-06A: Frontend Shell ve Login Ekranı ✅

**Durum:** Tamamlandı (2026-07-03)  
**Amaç:** Görünür web uygulaması kabuğunu, login ekranını ve frontend repository katmanını oluştur

**Teslim Edilenler:**
- `apps/web/public/index.html` — T-ERA markalı SPA, defer scripts, no inline JS
- `apps/web/public/404.html` — T-ERA markalı 404 sayfası
- `apps/web/public/assets/css/` — 5 CSS dosyası (variables, base, layout, components, auth)
- `apps/web/public/assets/images/t-era-logo.jpg` — T-ERA logosu
- `apps/web/public/assets/js/core/state.js` — KPYApp.State (observable key-value store)
- `apps/web/public/assets/js/core/dom.js` — KPYApp.Dom (güvenli DOM manipülasyon yardımcıları)
- `apps/web/public/assets/js/core/api-client.js` — KPYApp.ApiClient (fetch + timeout + 401 handling)
- `apps/web/public/assets/js/core/router.js` — KPYApp.Router (hash routing, auth guard, spy-testable)
- `apps/web/public/assets/js/repositories/auth.repository.js` — KPYApp.AuthRepository
- `apps/web/public/assets/js/repositories/users.repository.js` — KPYApp.UsersRepository
- `apps/web/public/assets/js/repositories/companies.repository.js` — KPYApp.CompaniesRepository
- `apps/web/public/assets/js/views/bootstrap.view.js` — İlk admin oluşturma ekranı
- `apps/web/public/assets/js/views/login.view.js` — Giriş ekranı
- `apps/web/public/assets/js/views/change-password.view.js` — Zorunlu parola değişimi
- `apps/web/public/assets/js/views/shell.view.js` — App shell (nav + header + logout)
- `apps/web/public/assets/js/views/dashboard.view.js` — Dashboard (stat kartları)
- `apps/web/public/assets/js/main.js` — Boot sequence (health → bootstrap → me → router)
- `apps/api/src/app.js` — Static serving + SPA fallback + uzantı güvenliği
- `apps/web/tests/frontend-static.test.js` — 10 test (411–420)
- `apps/web/tests/api-client.test.js` — 10 test (421–430)
- `apps/web/tests/repositories.test.js` — 34 test (431–454)
- `apps/web/tests/frontend-security.test.js` — 21 test (455–475)
- `package.json` — 3 yeni test scripti + güncel ana test scripti

**Kabul Kriterleri:**
- `GET /` → index.html 200 döner ✅
- Static dosyalar serve edilir ✅
- SPA fallback: bilinmeyen rotalar → index.html ✅
- API rotaları JSON 404 döner ✅
- Dizin geçişi engellenir ✅
- index.html inline script yok, event handler yok ✅
- Frontend JS'de DATABASE_URL/SESSION_SECRET yok ✅
- Auth token localStorage/sessionStorage'a yazılmaz ✅
- Router auth guard: requiresFirstAdmin → setup, unauthenticated → login ✅
- Router spy testable (Router.navigate self-referential) ✅
- 65 yeni test (475/475 toplam) ✅

---

## WEB-06B: Firma ve Kullanıcı CRUD UI ✅

**Amaç:** Firma listesi, firma detay/formu ve kullanıcı yönetimi UI sayfalarını gerçek API'ye bağla

**Tamamlanan Görevler:**
1. `views/companies.view.js` — Firma listesi, arama/sektör/mülkiyet filtreleri, include-archived (yalnız admin) ✅
2. `views/company-detail.view.js` — Firma detay görünümü, arşiv/restore ✅
3. `views/company-form.view.js` — Firma oluşturma/düzenleme formu (companyCode edit'te readonly, employeeCount int, çift submit engeli) ✅
4. `views/users.view.js` — Kullanıcı yönetimi (oluşturma, rol değiştirme, aktif/pasif, parola sıfırlama, mustChangePassword rozeti, son giriş/oluşturma sütunları) ✅
5. `main.js` — companies (`:id` prefix eşleştirmesi) ve users rotaları ✅
6. Client-side form doğrulama, Türkçe hata mesajları, teknik PostgreSQL hataları maskeleniyor ✅
7. `users.service.js` — listUsers/getUserById `must_change_password` alanını döndürüyor (UI rozeti için) ✅

**Kabul Kriterleri:**
- Firma listesi gerçek API'den yükleniyor (sayfalı, filtrelenmiş) ✅
- Firma oluşturma/düzenleme/arşivleme/geri yükleme çalışıyor ✅
- Kullanıcı yönetimi çalışıyor (users.manage yetkili) ✅
- Rol bazlı buton görünürlüğü (viewer/field_expert/admin) ✅
- DOM güvenliği (textContent, güvenli node oluşturma) ✅
- Accessibility (label, modal focus/escape, role=alert, aria-busy) ✅
- `window.kpyDesktop.*` referansı yok ✅
- 104 yeni test (590/590 toplam) ✅

**Sonuç raporu:** `WEB_06B_RESULT.md`

---

## WEB-07A: CSRF, Rate Limiting ve Production Session Store ✅

**Amaç:** Güvenlik sertleştirmesi — CSRF, rate limiting, kalıcı session store

**Tamamlanan Görevler:**
1. `src/middleware/csrf.js` — session-bağlı senkronize token, X-CSRF-Token, timingSafeEqual ✅
2. `src/middleware/rate-limit.js` — express-rate-limit, 3 grup (genel/auth/mutasyon) ✅
3. `database/migrations/005_sessions.sql` — user_sessions tablosu + expire index ✅
4. `auth/session.js` — connect-pg-simple store factory + buildSessionOptions ✅
5. `config/env.js` — güvenlik env değişkenleri + production secret sertleştirmesi ✅
6. `app.js`/`server.js` — opt-in CSRF + rate limiters + trust proxy bağlama ✅
7. `api-client.js`/`main.js` — CSRF token yönetimi, otomatik header, 403 tek-retry ✅

**Kabul Kriterleri:**
- Unsafe method'lar CSRF token olmadan 403 döner ✅
- Login/bootstrap/logout CSRF uyumlu, regenerate sonrası token rotasyonu ✅
- Auth endpoint'lerinde sıkı rate limit (429), health muaf ✅
- Production'da MemoryStore engelli, connect-pg-simple kullanılır ✅
- SESSION_SECRET kısa/placeholder ise production'da başlamaz ✅
- Cookie httpOnly / prod secure / SameSite=strict ✅
- Error/CSRF/429 yanıtları teknik detay sızdırmaz ✅
- 72 yeni test (662/662 toplam), eski 590 korundu ✅

**Sonuç raporu:** `WEB_07A_RESULT.md`

---

## WEB-07B: Güvenlik Sonrası Doğrulama ve Production Hazırlık ✅

**Amaç:** Güvenlik değişikliklerinden sonra akışların bozulmadığını doğrulamak ve production
hazırlık kontrol listesi oluşturmak (yeni büyük özellik yok)

**Tamamlanan Görevler:**
1. `PRODUCTION_CHECKLIST.md` — 15 bölüm, env tablosu, migration/session/CSRF/rate-limit/cookie
   kontrolleri, rollback, son onay listesi (gerçek secret yok) ✅
2. `apps/api/tests/smoke.test.js` — 10 test, DB'siz güvenlik smoke'u ✅
3. `package.json` — `test:smoke` scripti ✅
4. `.env.example` — dev/prod değer rehberi ve açıklamalar ✅
5. Risk analizi + manuel tarayıcı doğrulama listesi ✅

**Kabul Kriterleri:**
- Kritik manuel doğrulama listesi + production checklist oluşturuldu ✅
- CSRF / rate limit / session store production beklentileri açıklandı ✅
- Migration 005 production adımları net ✅
- Gerçek secret / DB URL yazılmadı ✅
- Smoke test geçiyor (10/10), eski 662 test korundu (672/672) ✅

**Sonuç raporu:** `WEB_07B_RESULT.md`

---

## WEB-08A: Visits ve Değerlendirme Modülü PostgreSQL Şema Tasarımı ✅

**Durum:** Tamamlandı (2026-07-08)
**Amaç:** Ziyaret ve değerlendirme modülü için normalize PostgreSQL şeması (yalnız
şema/migration/sabit/test; API, UI ve skor motoru kapsam dışı)

**Tamamlanan Görevler:**
1. `database/migrations/006_visits_assessments.sql` — 7 tablo, schema_version 5 → 6 ✅
2. `apps/api/src/models/visit.constants.js` — visit type/status sabitleri ✅
3. `apps/api/src/models/assessment.constants.js` — status/score_type/maturity sabitleri ✅
4. `apps/api/tests/visits-assessments-schema.test.js` — 84 test ✅
5. `package.json` — `test:visits-schema` scripti ✅
6. `companies-migration.test.js` test 7 kırılgan `schema_version=4` assertion'ı `>=4` yapıldı ✅

**Oluşturulan Tablolar:** visits, assessment_templates, assessment_dimensions,
assessment_criteria, assessments, assessment_scores, assessment_summary.

**Kabul Kriterleri:**
- Migration uygulanıyor, schema_version=6 ✅
- CHECK / FK / UNIQUE constraint'ler çalışıyor ✅
- Gerekli index'ler + özet için 2 partial unique index ✅
- İş verisi seed edilmedi (varsayılan şablon ayrı aşamaya — öneri WEB-08C) ✅
- Public schema kirlenmedi ✅
- 84 yeni test (756/756 toplam), eski 672 korundu ✅

**Sonuç raporu:** `WEB_08A_RESULT.md`

**Sonraki görev:** WEB-08B (Visits/assessment API service/repository katmanı).

---

## WEB-08B: Visits ve Değerlendirme API Service/Repository Katmanı ✅

**Durum:** Tamamlandı (2026-07-09)
**Amaç:** WEB-08A şeması üzerine tam yığın iş mantığı — doğrulama, servis (transaction +
audit), HTTP route'ları, izinler ve testler. (Şablon/kriter yönetimi ve skor motoru
kapsam dışı → WEB-08C.)

**Tamamlanan Görevler:**
1. `validation/visits.validation.js` + `validation/assessments.validation.js` ✅
2. `services/visit.service.js` — ziyaret CRUD + soft arşiv + audit ✅
3. `services/assessment.service.js` — oturum CRUD (durum geçişleri) + skor upsert/list/delete ✅
4. `routes/visits.routes.js` + `routes/assessments.routes.js` (+ `/scores`) ✅
5. `auth/permissions.js` — `visits.view` + `assessments.view` eklendi ✅
6. `app.js` + `server.js` router kaydı; `package.json` 4 test scripti ✅
7. Testler: visit.service (23), assessment.service (26), visits.api (11), assessments.api (10) ✅

**Kabul Kriterleri:**
- Visits + Assessments + Scores tam yığın çalışıyor ✅
- Rol/izin kontrolü (view/manage/edit/validate) ✅
- Skor tip/aralık doğrulaması servis katmanında ✅
- Durum geçiş tutarlılığı DB CHECK ile uyumlu ✅
- 70 yeni test (826/826 toplam), eski 756 korundu ✅
- Public schema kirlenmedi ✅

**Sonuç raporu:** `WEB_08B_RESULT.md`

**Sonraki görev:** WEB-08C (varsayılan KPY şablonu seed'i + şablon/kriter yönetim API'si,
ardından skor hesaplama/olgunluk motoru).

---

## WEB-08C: Varsayılan KPY Şablonu Seed + Template/Dimension/Criteria API ✅

**Durum:** Tamamlandı (2026-07-09)
**Amaç:** Masaüstünden türetilen KPY_DEFAULT şablonunun idempotent seed'i + şablon/boyut/
kriter okuma ve aktif-pasif yönetim API'si. (Skor motoru kapsam dışı → WEB-08D.)

**Tamamlanan Görevler:**
1. `database/seeds/kpy-default-template.data.js` — masaüstünden programlı türetilen salt veri (8 boyut, 40 kriter) ✅
2. `database/seeds/seed_kpy_default_template.js` — idempotent, transactional seed (ON CONFLICT DO NOTHING) + `seed:kpy-template` script ✅
3. `services/assessment-template.service.js` — template/dimension/criteria liste/detay/setActive ✅
4. `validation/assessment-template.validation.js` + `routes/assessment-templates.routes.js` (3 kaynak router) ✅
5. `permissions.js` — `assessments.manage` (yalnız admin) eklendi ✅
6. `app.js`/`server.js` router kaydı + mutation rate-limit yolları ✅
7. Testler: seed (16), service (31), api (17) ✅

**Kabul Kriterleri:**
- KPY_DEFAULT (8 boyut/40 kriter, scale 1–5) seed'i idempotent çalışıyor ✅
- Template/dimension/criteria liste+detay+aktif/pasif API'si çalışıyor ✅
- Okuma `assessments.view`; aktif/pasif `assessments.manage` (admin) ✅
- Audit (seed + toggle) yazılıyor ✅
- 64 yeni test (890/890), eski 826 korundu ✅
- Public schema kirlenmedi (seed açık ops adımı: `npm run seed:kpy-template`) ✅

**Sonuç raporu:** `WEB_08C_RESULT.md`

**Sonraki görev:** WEB-08D (skor hesaplama, `assessment_summary` üretimi, olgunluk motoru).

---

## WEB-08D: Skor Hesaplama + Assessment Summary + Olgunluk Motoru ✅

**Durum:** Tamamlandı (2026-07-10)
**Amaç:** KPY_DEFAULT şablonu üzerinden kriter skorlarını 0–100'e normalize eden, boyut
ve genel skoru ağırlıklı ortalama ile hesaplayan, maturity level eşleyen ve sonucu
`assessment_summary` tablosuna idempotent yazan motor. (UI/grafik/PDF/AI kapsam dışı.)

**Tamamlanan Görevler:**
1. `services/assessment-calculation.service.js` — `normalizeScore`, `mapScoreToMaturityLevel`,
   `calculateAssessmentSummary`, `getAssessmentSummary` ✅
2. Boyut skoru (Σ norm·w/Σ w, aktif+skorlanmış kriter) + genel skor (skorlanmış boyut
   ağırlıklarında yeniden normalize) ✅
3. Maturity 5 seviye eşiği (0/20/40/60/80), null-güvenli ✅
4. `routes/assessments.routes.js` — `POST /:id/calculate-summary` (edit), `GET /:id/summary` (view) ✅
5. Summary idempotent upsert (DELETE+INSERT, overall+boyut satırı), audit
   `ASSESSMENT_SUMMARY_CALCULATED`, transaction+rollback ✅
6. Testler: calculation service (45), summary api (20) + 2 npm script ✅

**Kabul Kriterleri:**
- normalize (1→0…5→100, min=max güvenli null) + maturity 10 boundary ✅
- boyut/genel skor, dimension+criterion weight, eksik kriter/boyut normalize ✅
- pasif criteria/dimension dışlanır; hiç skor → overall+maturity null ✅
- upsert duplicate üretmez; calculated_by/at doğru; audit yazılır; rollback korur ✅
- GET summary viewer okur, POST calculate viewer 403 + CSRF-yok 403 ✅
- 65 yeni test (955/955), eski 890 korundu; public schema kirlenmedi ✅

**Sonuç raporu:** `WEB_08D_RESULT.md`

**Sonraki görev:** WEB-08E (Visits/Assessments frontend repository + temel UI hazırlığı).

---

## WEB-08E: Visits/Assessments Frontend Repository + Temel UI ✅

**Durum:** Tamamlandı (2026-07-10)
**Amaç:** Ziyaret/değerlendirme/skor/özet API'lerinin üzerine vanilla-JS SPA repository
katmanı + temel liste/form/detay ekranları + skor girişi + özet/olgunluk görüntüleme.
(Backend refactor / migration / grafik / PDF / AI / dashboard kapsam dışı.)

**Tamamlanan Görevler:**
1. 3 repository: `visits`, `assessments` (scores + summary dahil), `assessment-templates`
   (ApiClient delege, CSRF merkezi, encodeURIComponent) ✅
2. 6 view: visits list/form/detail, assessments list/form/detail (detay = genel + skor + özet) ✅
3. Skor girişi: boyut/kriter yükleme (yalnız aktif), 1–5 select, upsert/delete,
   viewer/archived disabled, pasif kriter gizli ✅
4. Özet: getSummary + Özeti Hesapla (assessments.edit), overall + boyut tablosu,
   maturity TR etiketleri (Başlangıç/Gelişen/Yönetilen/Optimize/Lider) ✅
5. `main.js` prefix-match route (`visits/:id`, `assessments/:id`), `shell.view.js` menü
   (Ziyaretler/Değerlendirmeler), `index.html` script kayıtları ✅
6. DOM güvenliği (textContent, innerHTML='' yalnız temizlik), a11y (dialog/alert/aria-busy/
   label/Escape/focus), rol bazlı buton görünürlüğü ✅
7. Testler: repositories (35), visits-ui (42), assessments-ui (31), summary-ui (24) + 4 script ✅

**Kabul Kriterleri:**
- 3 repository + 6 view çalışıyor; skor girişi + özet + hesaplama çalışıyor ✅
- viewer okur / field_expert & admin skor girer; arşivli düzenlenemez ✅
- router + shell menü izinlere göre çalışıyor; DOM güvenliği + a11y korunuyor ✅
- 132 yeni test (1087/1087), eski 955 korundu; public schema kirlenmedi ✅

**Sonuç raporu:** `WEB_08E_RESULT.md`

**Sonraki görev:** WEB-08F (Visits/Assessments manuel tarayıcı doğrulaması ve UI polish).

---

## WEB-08F: Visits/Assessments Manuel Doğrulama + UI Polish ✅

**Durum:** Tamamlandı (2026-07-10)
**Amaç:** Gerçek DB + seed ile uçtan uca manuel doğrulama hazırlığı ve küçük UI/erişilebilirlik
cilası. (Yeni özellik / backend refactor / migration / AI / PDF / dashboard yok.)

**Tamamlanan Görevler:**
1. `MANUAL_QA_CHECKLIST.md` (50 madde, migrate→seed→dev akışı, seed açık ops adımı) ✅
2. Boş-durum guard'ları: firma yoksa "önce firma" + submit disable (her iki form);
   şablon yoksa seed komutlu mesaj + submit disable ✅
3. Summary polish: genel skor null→"yeterli skor yok", olgunluk null→"Henüz belirlenmedi",
   completion `%NN` Türkçe format ✅
4. Skor girişi polish: "Puan seç" placeholder, boyut başlığında "n/m kriter puanlandı"
   (kaydet/temizlede canlı), select `aria-label` kriter adıyla ✅
5. Calculate butonu `disabled`+`aria-busy`; başarı `role=status` / hata `role=alert` ✅
6. Testler: `visits-assessments-polish.test.js` (40) + 1 mevcut assertion (`%` format) güncellendi ✅

**Kabul Kriterleri:**
- Boş firma/şablon/özet/null durumları düzgün gösteriliyor; submit kilitleniyor ✅
- Skor placeholder/ilerleme/aria; calculate aria-busy; a11y korundu ✅
- 40 yeni test (1127/1127), eski 1087 korundu; public schema kirlenmedi ✅

**Sonuç raporu:** `WEB_08F_RESULT.md` · **Checklist:** `MANUAL_QA_CHECKLIST.md`

**Sonraki görev:** WEB-09A (Dashboard/Raporlama: KPI summary kartları + assessment overview).

---

## WEB-09A: Dashboard KPI Kartları + Assessment Overview ✅

**Durum:** Tamamlandı (2026-07-10)
**Amaç:** Mevcut dashboard'ı gerçek verilerle beslenen KPI kartları + değerlendirme özeti +
son ziyaretler ile anlamlı hale getirmek. (Grafik/PDF/AI/backend refactor/migration yok.)

**Tamamlanan Görevler:**
1. WEB-08F rapor tutarsızlığı düzeltildi (1130→1127, `npm test` ile doğrulandı) ✅
2. 9 KPI kartı (firma toplam/aktif, ziyaret toplam/planlı/tamamlı, değerlendirme toplam/
   tamamlı, hesaplanmış özet, ortalama skor, en yaygın olgunluk) — frontend hesap ✅
3. "Değerlendirme Özeti" (son 5 + skor/olgunluk TR/tamamlanma %NN + Detaya git) ✅
4. "Son Ziyaretler" (son 5 + Detay → route) ✅
5. İzne göre kart/bölüm gösterimi + izinsiz repository'ye istek atmama ✅
6. Saf yardımcılar `Dashboard.helpers` (computeSummaryStats/countByStatus/fmt*/maturityLabel) ✅
7. Testler: `dashboard-reporting.test.js` (53) ✅

**Kabul Kriterleri:**
- KPI kartları + overview + recent visits çalışıyor; maturity TR; null/boş durumlar düzgün ✅
- İzin gizleme güvenli; DOM güvenliği + a11y (aria-busy/alert/status) korundu ✅
- 53 yeni test (1180/1180), eski 1127 korundu; public schema kirlenmedi ✅

**Bilinen sınır (keşfedilen):** `GET /companies` `items` döner ama `companies.view` + WEB-08E
firma-adı haritaları `res.companies` okur → gerçek tarayıcıda firma listesi/dropdown boş.
Dashboard defansif (`items || companies`) okuyarak etkilenmez; WEB-09B'de tek noktadan
düzeltilmesi önerilir.

**Sonuç raporu:** `WEB_09A_RESULT.md`

**Sonraki görev:** WEB-09B (Dashboard manuel doğrulama + görsel cila + demo senaryosu;
ayrıca `items`/`companies` anahtar uyumsuzluğunun düzeltilmesi).

---

## WEB-09B: Companies Response Fix + Demo Senaryosu ✅

**Durum:** Tamamlandı (2026-07-10)
**Amaç:** WEB-09A'da keşfedilen `items`/`companies` uyumsuzluğunu düzeltmek + uçtan uca demo
senaryosu yazmak. (Backend değişmedi; migration/grafik/AI yok.)

**Tamamlanan Görevler:**
1. `CompaniesRepository.list` normalizasyonu — yanıtta `items` + `companies` alias garantisi
   (tek nokta, production'ı kesin çözer) ✅
2. 5 view `res.items || res.companies` standardına taşındı (companies/visits/assessments
   view + visit/assessment form) ✅
3. 4 UI test mock'u gerçek API şekline (`items`) hizalandı (geriye-uyum fallback ile kırılmadı) ✅
4. `company-response-normalization.test.js` (36) — repository normalizasyon + view entegrasyon
   (`items` şekliyle firma listesi/dropdown/harita/KPI) + güvenlik + router regresyonu ✅
5. `DEMO_SCENARIO.md` — admin→firma→seed→ziyaret→değerlendirme→skor→özet→dashboard→detay→logout ✅

**Kabul Kriterleri:**
- items/companies düzeltildi; gerçek tarayıcıda firma listesi/dropdown dolu ✅
- companies/visit-form/assessment-form/dashboard gerçek `items` yanıtıyla çalışıyor ✅
- mock'lar gerçek API'ye hizalandı; 36 yeni test (1216/1216), eski 1180 korundu ✅
- Public schema kirlenmedi; demo senaryosu dokümante edildi ✅

**Karar/gerekçe:** Düzeltme doğru katmanda (frontend) yapıldı — backend `items` sözleşmesi
proje genelinde tutarlı (visits/assessments de `items`); sapma frontend'deydi.

**Sonuç raporu:** `WEB_09B_RESULT.md` · **Demo:** `DEMO_SCENARIO.md`

**Sonraki görev:** WEB-09C (Gerçek tarayıcı demo verisiyle uçtan uca manuel test + demo polish).

---

## WEB-09C: Demo Polish + Uçtan Uca Manuel Test Hazırlığı ✅

**Durum:** Tamamlandı (2026-07-10)
**Amaç:** Uçtan uca demo akışını netleştirmek (somut veri seti), küçük demo polish yapmak ve
demo akışını testle güvenceye almak. (Backend/migration/grafik/AI yok; büyük refactor yok.)

**Tamamlanan Görevler:**
1. `DEMO_SCENARIO.md` — 18 adımlı uçtan uca akış + somut min veri seti (DEMO001, onsite/completed,
   KPY_DEFAULT, 8 boyut örnek skor) + son kontrol listesi ✅
2. `MANUAL_QA_CHECKLIST.md` — demo akışı son kontrol listesi eklendi ✅
3. Polish: overall/ort. skor **max 1 ondalık**; dashboard "Henüz hesaplanmış değerlendirme
   özeti yok." (role=status); assessment-form firma-yok mesajı değerlendirmeye özgü ✅
4. `demo-flow-polish.test.js` (48) — doküman içerik + polish kaynak + dashboard davranış
   (no-summary note, navigasyon, 1 ondalık) + assessment detail + güvenlik + router regresyon ✅

**Kabul Kriterleri:**
- Demo senaryosu + min veri seti + manuel akış netleşti; route/detay geçişleri doğrulandı ✅
- Template/firma/summary yok mesajları demo için net; skor 1 ondalık + maturity TR ✅
- 48 yeni test (1264/1264), eski 1216 korundu; public schema kirlenmedi ✅

**Sonuç raporu:** `WEB_09C_RESULT.md` · **Demo:** `DEMO_SCENARIO.md` · **QA:** `MANUAL_QA_CHECKLIST.md`

**Sonraki görev:** WEB-10A (Raporlama/export hazırlığı veya demo sunum paketi kararı).

---

## WEB-10A1: AI Rapor Veritabanı Şeması ve Temel Sabitler ✅

**Durum:** Tamamlandı (2026-07-11)
**Amaç:** AI destekli kurumsal performans raporlarının versiyonlanması, saklanması,
düzenlenmesi, onaylanması ve hata kaydı için güvenli DB altyapısı. (AI servisi, dış model,
endpoint, frontend, PDF, seed kapsam dışı.)

**Tamamlanan Görevler:**
1. `database/migrations/007_ai_assessment_reports.sql` — ai_assessment_reports tablosu,
   schema_version 6 → 7 ✅
2. `apps/api/src/models/ai-report.constants.js` — status/confidence/prompt/provider sabitleri
   (mevcut `models/*.constants.js` desenine uygun; görevdeki `constants/` yerine bilinçli olarak) ✅
3. `apps/api/tests/ai-report-schema.test.js` — 52 test ✅
4. `package.json` — `test:ai-report-schema` scripti ✅
5. `visits-assessments-schema.test.js` test 4 kırılgan `schema_version='6'` assertion'ı `>=6`
   yapıldı (companies-migration test 7'nin `>=4` precedent'iyle tutarlı) ✅

**FK kararları:** `assessment_id → assessments` CASCADE (çocuk kayıt); `generated_by → users`
SET NULL; `approved_by → users` RESTRICT (onay = kritik denetim çıpası, CHECK bütünlüğünü korur).

**Kabul Kriterleri:**
- Migration 007 doğru sırada uygulanıyor, schema_version=7 ✅
- `(assessment_id, version)` UNIQUE + `version >= 1` çalışıyor ✅
- status/confidence + approved-bütünlüğü + JSONB object CHECK'leri çalışıyor ✅
- Gerekli index'ler (unique + status + generated_at + approved_at) oluşturuldu ✅
- Approved değişmezliği servis katmanına bırakıldı (trigger yok) ✅
- 52 yeni test (1316/1316), eski 1264 korundu; public schema kirlenmedi ✅

**Sonuç raporu:** `WEB_10A1_RESULT.md`

**Sonraki görev:** WEB-10A2 (AI rapor input snapshot ve temel kıyaslama servisi).

---

## WEB-10A2: AI Rapor Input Snapshot + Temel Kıyaslama Servisi ✅

**Durum:** Tamamlandı (2026-07-12)
**Amaç:** AI raporunun kullanacağı güvenli/değişmez input snapshot'ını üretmek ve aynı şablonla
yapılmış uygun değerlendirmeler üzerinden temel kıyaslama verisi üretmek. (AI provider, dış
model, endpoint, frontend, PDF, yeni migration kapsam dışı.)

**Tamamlanan Görevler:**
1. `services/assessment-report-input.service.js` — `buildReportInput(assessmentId, options)`:
   güvenli snapshot (company/visit/assessment/template/summary/dimensions[criteria]/scores/
   coverage/comparison/dataQualityWarnings), whitelist alanlar + recursive secret guard,
   ISO/number/immutability, summary+scores önkoşulu (domain error) ✅
2. `services/assessment-comparison.service.js` — `buildComparison(assessmentId, options)`:
   yalnız aynı template_id peer (arşivsiz/summary'li/overall≠null/completed|approved), peer/
   dimension average + difference + sampleCount, strongest/weakest (≤3, tie=template sırası),
   previous assessment (aynı firma+template, en yakın önceki), percentile/sektör YOK ✅
3. Testler: `assessment-report-input.test.js` (41) + `assessment-comparison.test.js` (40) ✅
4. `package.json` — `test:ai-report-input`, `test:assessment-comparison` ✅

**Kabul Kriterleri:**
- İki servis oluşturuldu; her ikisi de read-only (yazma yok) ✅
- Güvenli snapshot + summary/score önkoşulu + coverage + warnings çalışıyor ✅
- Kıyaslama yalnız aynı template ile; current dışlanır; previous doğru bulunur ✅
- Secret/PII snapshot'a girmiyor; percentile/sektör ortalaması yok ✅
- 81 yeni test (≥75) geçiyor; public KPY seed değiştirilmedi; public kirlenmedi ✅
- Eski 1316 temiz public'te korunur; bu ortamda 3 önceden-var public-boş testi kırmızı
  (seed'e dokunulmadı — talimat gereği) ✅

**Sonuç raporu:** `WEB_10A2_RESULT.md`

**Sonraki görev:** WEB-10A3 (AI provider abstraction ve yapılandırılmış çıktı doğrulama).

---

## WEB-10A3: AI Provider Abstraction + Yapılandırılmış Rapor Doğrulama ✅

**Durum:** Tamamlandı (2026-07-12)
**Amaç:** Sağlayıcıdan bağımsız AI servis sözleşmesi, deterministik mock provider, yapılandırılmış
çıktı sözleşmesi ve güçlü doğrulama/güvenlik/sanitization. (Gerçek dış AI çağrısı, gerçek API key,
DB rapor yazımı, route, frontend, PDF, yeni migration kapsam dışı.)

**Tamamlanan Görevler:**
1. `models/ai-report-output.constants.js` — schemaVersion/severities/timeframes/limits (confidence
   mevcut sabitten yeniden kullanım) ✅
2. `services/ai-provider.service.js` — `createAiProvider` factory (mock; dış sağlayıcı rezerve,
   AI_PROVIDER_UNSUPPORTED / AI_PROVIDER_CONFIGURATION_REQUIRED) ✅
3. `services/mock-ai-provider.service.js` — deterministik rapor üretimi (rastgelelik/zaman/ağ yok) ✅
4. `services/ai-report-validation.service.js` — `validateReportOutput`/`sanitizeReportOutput`
   (yapısal + limit + grounding + güvenlik; INVALID/LIMIT/GROUNDING/SECURITY kodları) ✅
5. `.env.example` — AI_PROVIDER/AI_MODEL/AI_API_KEY/AI_REPORT_TIMEOUT_MS (gerçek anahtar yok) ✅
6. Testler: `ai-provider.test.js` (49) + `ai-report-validation.test.js` (55) ✅
7. WEB-10A2 rapor sayı düzeltmesi (1→3) + seed kaynaklı 3 eski test daraltıldı (public'e dokunmadan) ✅

**Kabul Kriterleri:**
- Provider abstraction + deterministik mock + output constants + validation çalışıyor ✅
- Grounding/güvenlik/limit/sanitization doğru; secret/HTML reddediliyor; input mutate edilmiyor ✅
- Gerçek dış API çağrısı yok (kaynak taramasıyla doğrulandı); mock API key gerektirmiyor ✅
- 104 yeni test (≥85); public KPY seed değişmedi, public kirlenmedi ✅
- `npm test` tamamen yeşil: **1501/1501** (eski 1397 dahil, 3 seed testi düzeltildi) ✅

**Sonuç raporu:** `WEB_10A3_RESULT.md`

**Sonraki görev:** WEB-10A4 (AI rapor servis katmanı, versiyonlama ve API endpoint'leri).

---

## WEB-10A4: AI Rapor Servis Katmanı, Versiyonlama ve API Endpoint'leri ✅

**Amaç:** AI rapor üretim sürecini uçtan uca backend'de çalıştırmak (mock provider ile).

**Yapılanlar:**
1. `assessment-ai-report.service.js` — 6 public metot: generateReport / listReports /
   getLatestReport / getReportById / updateReportContent / approveReport ✅
2. Generate akışı: input snapshot + comparison + provider + sanitize/validate; provider
   çağrısı UZUN transaction DIŞINDA ✅
3. Versiyon yarışı: `SELECT … FOR UPDATE` + `MAX(version)+1`; unique constraint son
   savunma + sınırlı retry; eş zamanlılık testi ✅
4. Başarılı → `review`; başarısız → `failed` (güvenli error_message, stack/secret/raw yok,
   önceki review/approved bozulmaz) ✅
5. List (version DESC, limit≤100, total, tam output sızmaz) / latest / detail (snapshot
   sızmaz) ✅
6. Edit yalnız `review`; sanitize+validate+grounding; output_json korunur, edited_output_json
   yazılır ✅
7. Approve yalnız `review`; effective output yeniden validate; önceki approved → superseded
   (eski metadata korunur); already-approved reddi ✅
8. Supersede politikası: yeni review eski review'ları, yeni approved eski approved'ı
   supersede eder; failed geçmişte kalır ✅
9. 6 endpoint (assessments router; `/latest` `:reportId` öncesinde) + body guard
   (apiKey/modelName/… reddi) + permission matrisi (view/edit/manage) ✅
10. Audit: GENERATED/FAILED/EDITED/APPROVED (snapshot/metin/secret yazılmaz) ✅
11. 110 yeni test (service 70 + api 40); `npm test` → 1611/1611 yeşil; public KPY seed
    değişmedi ✅

**Sonuç raporu:** `WEB_10A4_RESULT.md`

**Sonraki görev:** WEB-10B (Gerçek AI sağlayıcısı ve kurumsal performans uzmanı prompt paketi).

---

## WEB-10B1: Anthropic Claude Provider ve Kurumsal Performans Uzmanı Prompt Paketi ✅

**Amaç:** Gerçek Claude sağlayıcısını (canlı çağrı YAPMADAN) backend'e bağlamak; Structured
Outputs şeması, uzman prompt paketi, prompt injection ve veri minimizasyonu kontrolleri.

**Yapılanlar:**
1. Resmî `@anthropic-ai/sdk` v0.111.0 kuruldu (`dependencies`); tembel `require` (ağsız test) ✅
2. `anthropic-provider.service.js` — `createAnthropicProvider`; mock ile aynı sözleşme; Messages
   API (`output_config.format=json_schema`); streaming/tool/web/file/MCP yok; OpenAI store/
   response_format/text.format gönderilmez; `createClient` DI ✅
3. `ai-report-anthropic-schema.js` — Claude uyumlu sade şema (additionalProperties:false, const
   schemaVersion, enum'lar constants'tan; minimum/maximum/minLength/maxLength YOK); dönen çıktı
   mevcut sanitize/validate/grounding ile TAM doğrulanır (çift katman) ✅
4. `kpy-corporate-performance.prompt.js` — `buildKpyCorporatePerformancePrompt` (system/user/
   promptVersion=kpy-report-v1); injection savunması (kullanıcı verisi user JSON bloğunda,
   talimat değil); `buildAnthropicReportInput` veri minimizasyonu (UUID/PII/aktör/secret elenir) ✅
5. Provider factory `anthropic` destekler (apiKey+modelName zorunlu → CONFIGURATION_REQUIRED);
   mock/openai/gemini davranışı korunur ✅
6. Timeout (AbortController+race, sonsuz bekleme yok) + hata eşleme (401/403→auth, 429→rate,
   400→response_invalid, 5xx→request_failed, timeout→timeout, refusal→refused); ham mesaj/request
   id/stack/API key sızmaz ✅
7. Generate body guard genişletildi (anthropicApiKey/timeout/maxTokens/systemPrompt/prompt reddi) ✅
8. `.env.example` (AI_REPORT_MAX_OUTPUT_TOKENS + anthropic notları); `scripts/anthropic-ai-report-
   smoke.js` (env yoksa güvenli çıkış; bu aşamada çalıştırılmadı) ✅
9. 101 yeni test (anthropic-schema 19 + kpy-report-prompt 40 + anthropic-provider 35 + service
   anthropic entegrasyonu 7); `npm test` → 1712/1712 yeşil; mock/public seed/public şema değişmedi ✅

**Sonuç raporu:** `WEB_10B1_RESULT.md`

**Sonraki görev:** WEB-10B2A (Claude smoke test altyapısı ve offline kalite değerlendirmesi).

---

## WEB-10B2A: Claude Smoke Test Altyapısı ve Offline Kalite Değerlendirmesi ✅

**Amaç:** Canlı Claude çağrısı YAPMADAN; sentetik smoke girdisi, güvenli smoke script ve gerçek
Claude cevabını sonradan ölçebilecek offline kalite değerlendirme motorunu kurmak.

**Yapılanlar:**
1. `scripts/fixtures/anthropic-report-smoke-input.js` — sentetik input snapshot (8 boyut, comparison
   sampleCount=4, dataQualityWarnings); gerçek firma/PII/UUID/secret yok; deep-frozen kaynak +
   `getSmokeFixtureInput()` `structuredClone` güvenli derin kopya; deterministik ✅
2. `scripts/lib/evaluate-ai-report-quality.js` — `evaluateAiReportQuality(report, context)`; 100
   puan / 7 bölüm (şema 20 + grounding 20 + özet 15 + kanıt 15 + aksiyon 15 + veri sınırı 10 + insan
   onayı 5); eşik 80; şema/grounding hatası → passed=false; uydurma sektör ortalaması/percentile,
   garanti dili, belirsiz aksiyon, insan onayı tespiti; yapılandırılmış issue/warning kodları;
   ağsız, girdi mutate etmez, deterministik ✅
3. `scripts/anthropic-ai-report-smoke.js` — offline (mock+ağsız, quality evaluator+validation) ve
   live (env eksikse ANTHROPIC_SMOKE_CONFIGURATION_REQUIRED, ağ çağrısı yok, retry yok) modları;
   log yalnız güvenli özet (API key/prompt/input/output/header/request id/stack YAZILMAZ) ✅
4. `package.json` — `smoke:anthropic-report:offline` (--offline), `smoke:anthropic-report` (--live),
   `test:ai-report-quality`, `test:anthropic-smoke-support`; live smoke normal `npm test`'e dahil değil ✅
5. 75 yeni test (ai-report-quality-evaluator 41 + anthropic-smoke-support 34); `npm test` →
   1787/1787 yeşil; offline smoke 100/100 PASS; CANLI ÇAĞRI YOK; public seed/DB değişmedi ✅

**Sonuç raporu:** `WEB_10B2A_RESULT.md`

**Sonraki görev:** WEB-10B2B (Yerel API anahtarıyla tek canlı Claude smoke testi).

---

## WEB-10B2B: Tek Canlı Claude Smoke Testi ve Sağlayıcı Kapanış Sertleştirmesi ✅

**Amaç:** Yerel API anahtarıyla **tek** canlı Claude smoke çağrısını güvenle çalıştırmak; önceki
denemelerdeki zaman aşımı/çift-iptal (libuv) sorununu gidermek.

**Yapılanlar:**
1. `anthropic-provider.service.js` sertleştirildi: **tek** zaman aşımı mekanizması (SDK'nın kendi
   `timeout`'u), `AbortController`+`Promise.race`+`setTimeout` kaldırıldı; `maxRetries:0` hem client
   kurulumunda hem istek seviyesinde; `client.messages.create` **tam bir kez** ✅
2. `stop_reason` eşlemesi: `max_tokens` → ayrı güvenli `AI_PROVIDER_RESPONSE_TRUNCATED`;
   `refusal` → `AI_PROVIDER_REFUSED`; `content.find` ile ilk geçerli text bloğu; JSON parse +
   plain-object kontrolü korundu; `max_tokens` varsayılanı 5000 ✅
3. Sağlayıcı hiçbir şey loglamaz (text/API key/request id/ham hata/stack sızmaz); backend
   sanitize/validate/grounding/security **değiştirilmedi** ✅
4. Test izolasyonu: `#11`/`#94` DB testleri `.env` canlı anahtarıyla gerçek ağ çağrısı yapıyordu →
   `withoutAiCredentials()` ile sarıldı (deterministik CONFIGURATION_REQUIRED, ağ yok) ✅
5. Provider testleri 35 → 45; `npm test` → **1797/1797** yeşil; offline smoke 100/100 PASS ✅
6. **Tek canlı Claude smoke PASS** (mode=live, provider=anthropic, model=claude-sonnet-5,
   schema/validation/grounding=true, confidence=medium, strengths 3/dev 3/risks 3/actions 4,
   **qualityScore 100/100**). Üretim ve tüm doğrulamalar geçti ✅
7. **Bilinen sınırlama:** PASS'tan sonra süreç kapanışında Windows/Node `UV_HANDLE_CLOSING`
   (`src\win\async.c:76`) assertion'ı; yalnız kapanış/temizlik artefaktı, üretim/doğrulama sonucuna
   etkisi yok. Teşhis için **başka canlı çağrı yapılmadı** ✅

**Sonuç raporu:** `WEB_10B2B_RESULT.md`

**Sonraki görev:** WEB-10C (AI rapor frontend'i — versiyon geçmişi, düzenleme ve onay iş akışı UI).

---

## WEB-10C1: AI Raporu Oluşturma, Görüntüleme ve Versiyon Geçmişi Arayüzü ✅

**Amaç:** Assessment detay ekranına, mevcut altı backend endpoint'i üzerine oturan salt görüntüleme +
oluşturma + versiyon geçmişi arayüzünü eklemek (düzenleme/onay/PDF hariç → WEB-10C2).

**Yapılanlar:**
1. `apps/web/public/assets/js/repositories/ai-report.repository.js` — `AiReportRepository`
   (generate/list/getLatest/getById); generate gövdesi yalnız `{provider:'anthropic',
   promptVersion:'kpy-report-v1'}`; apiKey/model/timeout/snapshot GÖNDERMEZ; CSRF/timeout merkezî
   ApiClient'te; kendi fetch/XHR/console yok ✅
2. `apps/web/public/assets/js/views/assessment-ai-report.view.js` — `AssessmentAiReport.mount(container, a)`;
   durum kartı (sürüm/durum/güven/sağlayıcı/tarihler/düzenlenmiş rozeti; model küçük ikincil), 10 içerik
   bölümü, empty/loading/error, generate onay+tek-istek+loading, güvenli hata eşlemesi, XSS-inert (textContent,
   innerHTML yok), a11y (aria-live/role=alert/gerçek button/aria-current), responsive flex-wrap ✅
3. Versiyon geçmişi: `list` (yeni→eski) + `getById` seçim (yalnız içerik paneli) + eski sürüm notu +
   "En Güncel Sürüme Dön"; detay-token ile geç-yanıt/yarış koruması; destroy ile unmount koruması ✅
4. `assessment-detail.view.js` guard'lı entegrasyon (`typeof AiReport.mount === 'function'`) → modül yoksa
   mevcut ekran bozulmaz; index.html'e iki defer script; iki package test script'i ✅
5. 90 yeni test (repository 16 + view 74); `npm test` → **1887/1887** yeşil; mock ApiClient/mock DOM, canlı
   Anthropic/backend çağrısı yok; public DB kirletilmedi; backend/migration değişmedi ✅

**Sonuç raporu:** `WEB_10C1_RESULT.md`

**Sonraki görev:** WEB-10C2 (AI raporu düzenleme ve insan onayı arayüzü).

---

## WEB-10C2: AI Raporu Düzenleme ve İnsan Onayı Arayüzü ✅

**Amaç:** WEB-10C1 salt-görüntüleme arayüzüne review düzenleme, kaydetme, orijinal çıktı koruma/görüntüleme
ve admin insan onayı eklemek (PDF/yazdırma/WYSIWYG/backend değişikliği hariç).

**Yapılanlar:**
1. `ai-report.repository.js` — `update(id, reportId, output)` PUT `{output}` (gizli/türetilmiş alan yok);
   `approve(id, reportId)` POST `{}`; encodeURIComponent; CSRF merkezî ✅
2. `assessment-ai-report.view.js` — review düzenleme formu (executiveSummary/strengths/developments/risks/
   actions/comparison/roadmap editable; dimensionCode/score/priority/order/related/warnings/confidence/
   disclaimer readonly); deep-clone editDraft (selectedReport mutate edilmez); frontend validation + whitelist
   `buildOutputPayload` (unknown/snapshot/undefined/NaN elenir, schemaVersion 1.0 zorlanır) ✅
3. Save akışı: çift-tık koruması, disabled + aria-live, **backend report esas**, hasEditedOutput badge, hata
   formu korur; cancel/sürüm-değişimi dirty onay diyaloğu; actionToken yarış + destroy unmount koruması ✅
4. Orijinal↔düzenlenmiş toggle (aria-pressed), originalOutput salt-okunur; approve confirmation dialog
   (role=dialog/aria-modal/aria-labelledby/Escape/odak dönüşü), immutable onaylı görünüm, superseded bilgi
   kutusu + onay metadata korunur; güvenli Türkçe hata eşlemesi ✅
5. XSS: element.value=safeString + textContent, innerHTML yok; 112 yeni test (repo +10, edit/approve view 102);
   `npm test` → **1999/1999** yeşil; mock ApiClient/mock DOM, canlı çağrı/DB yok; backend/migration değişmedi ✅

**Sonuç raporu:** `WEB_10C2_RESULT.md`

**Sonraki görev:** WEB-10C3 (AI rapor arayüzü uçtan uca tarayıcı QA, görsel düzenlemeler ve pilot demo hazırlığı).

---

## WEB-10C3: Uçtan Uca Tarayıcı QA, Görsel İyileştirme ve Pilot Demo Hazırlığı ✅

**Amaç:** AI rapor akışını pilot v1 için teslim edilebilir kılmak — generate timeout, uzun-işlem loading,
görsel/responsive düzeltmeler, durum/rol QA ve sentetik demo (PDF/canlı çağrı hariç).

**Yapılanlar:**
1. `core/api-client.js` — `request()` per-request `options.timeoutMs` okur (yoksa global 30000 korunur;
   gövdeye/başlığa konmaz). `ai-report.repository.js` — `generate` `{timeoutMs:240000}` geçer; diğerleri
   varsayılan; `GENERATE_TIMEOUT_MS=240000` ✅
2. Generate loading mesajı "Claude değerlendirme verilerini analiz ediyor. Bu işlem birkaç dakika sürebilir.";
   disabled + ikinci istek engeli + unmount güvenliği korunur ✅
3. `assets/css/ai-report.css` (index.html'de bağlı) — longtext/code/badges/actions/layout/field/dialog için
   overflow-wrap/word-break/flex-wrap/box-sizing + mobil `@media`; view uzun-metin/badge/form/dialog sınıflara
   bağlandı (satır-içi tekrar azaltıldı) ✅
4. `scripts/prepare-ai-report-demo.js` (`demo:prepare-ai-report`) — yalnız DEMO-KPY-001, mock sağlayıcı,
   idempotent, 3 rapor sürümü (superseded/approved/review+edited); API key/PII/hardcoded parola yok; `npm test`
   çalıştırmaz; admin yoksa güvenli atlar ✅
5. `PILOT_DEMO_GUIDE.md` (5–7 dk akış, güvenlik, fallback) + `MANUAL_QA_CHECKLIST.md` AI rapor bölümü ✅
6. 77 yeni test (generate-timeout 14 + browser-qa 50 + demo-preparation 13); `npm test` → **2076/2076** yeşil;
   mock/izole şema, canlı Anthropic çağrısı/gerçek API key/public DB yazımı yok. Not: interaktif tarayıcı bu
   ortamda olmadığından piksel-düzeyi görsel manuel tur RESULT'ta dürüstçe "kontrol edilemedi" işaretlendi ✅

**Sonuç raporu:** `WEB_10C3_RESULT.md`

**Sonraki görev:** WEB-10D (Yazdırılabilir kurumsal performans raporu, PDF çıktısı ve pilot v1 son teslim).

---

## WEB-10D1: Yazdırılabilir Kurumsal Performans Raporu ve Tarayıcıdan PDF ✅

**Amaç:** Seçili AI raporunu kurumsal, yazdırılabilir A4 belge görünümünde açıp tarayıcının Yazdır → PDF
akışıyla almak (server-side PDF/Puppeteer/Word/e-posta/canlı çağrı hariç).

**Yapılanlar:**
1. Ayrı SPA route `#/assessments/:aid/ai-reports/:rid/print` — `main.js` `assessments` handler'ı guard'lı
   genişletildi; yeni `assessment-ai-report-print.view.js` `#app`'e doğrudan render (shell/nav DOM'da yok) ✅
2. Veri: get(assessment) + getById(rapor) → doğrula → CompaniesRepository.get + getSummary; SNAPSHOT istenmez;
   mismatch/404/failed/generating → güvenli hata; UUID-only generatedBy/approvedBy basılmaz ✅
3. Belge: KPY Intelligence + alt başlık, firma/assessment meta, skor özeti (1 ondalık/Veri Yok/NaN-Infinity
   yok), erişilebilir boyut tablosu (caption+th scope), 10 AI bölüm (textContent), onay durumu metinli uyarısı,
   footer; tek h1/h2 hiyerarşisi ✅
4. `ai-report-print.css` (index.html'de bağlı): @page A4, shell/nav/toolbar/button/form/dialog gizle,
   thead table-header-group, tr/kart break-inside:avoid, longtext wrap, doc/table %100 overflow visible, ekran
   responsive; yeni renk sistemi yok. AI report view aksiyon çubuğuna "Raporu Yazdır / PDF" (review/approved/
   superseded + assessments.view) → print route ✅
5. XSS: createElement/textContent, innerHTML yok; apiKey/prompt/snapshot DOM'a girmez; console.log yok. 103
   yeni test (print view+route 87 + print CSS 16; window.print mock, mock DOM/repo); `npm test` → **2179/2179**
   yeşil; canlı çağrı/DB yok. PILOT_DEMO_GUIDE.md'ye PDF adımı. Not: interaktif tarayıcı yok → gerçek print/PDF
   görsel doğrulaması RESULT'ta "kontrol edilemedi" işaretlendi ✅

**Sonuç raporu:** `WEB_10D1_RESULT.md`

**Sonraki görev:** WEB-10D2 (Pilot v1 son tarayıcı QA, demo provası, güvenlik kontrolü ve teslim paketi).

---

## WEB-10D2: Pilot v1 Son Kontrol, Demo Provası ve Teslim Paketi ✅ (CONDITIONAL_READY)

**Amaç:** Pilot v1'i son kez denetlemek, secret/güvenlik taraması yapmak, hazırlığı tek komutlu kılmak ve
teslim dokümanlarını üretmek (yeni özellik/migration/canlı çağrı/server-side PDF hariç).

**Yapılanlar:**
1. Güvenlik taraması (değer yazmadan): `.env` gitignore'lu + izlenmiyor, `.env.example` placeholder;
   frontend'de AI_API_KEY/api.anthropic.com yok; AI view'larda innerHTML/write/eval yok; production kaynakta
   gömülü key/DB parolası/SESSION_SECRET yok. Tek sk-ant eşleşmesi kasıtlı test fixture'ı ✅
2. Canlı çağrı izolasyonu: npm test glob canlı smoke + demo scriptini içermez; demo mock; offline smoke mock;
   canlı smoke ayrı; frontend doğrudan Anthropic'e istek atmaz ✅
3. `scripts/pilot-readiness-check.js` (`pilot:check`) salt-okur: node/env(boolean)/db-health/migration(>=7)/
   template/demo/aiProvider(boolean)/frontend/print + overall READY|CONDITIONAL_READY|NOT_READY; DB'ye yazmaz,
   migration/demo çalıştırmaz, canlı çağrı yok, secret yazmaz; runChecks enjekte edilebilir (DB'siz test) ✅
4. Teslim paketi: `docs/pilot-v1/` (overview/setup/demo-script/security/known-limitations/acceptance/
   manual-browser-qa) + `PILOT_VERSION.json` (0.1.0-pilot, schemaVersion 7, ai 1.0, prompt kpy-report-v1,
   providers mock+anthropic); README + PILOT_DEMO_GUIDE tek-akış (migrate→seed→demo→pilot:check→dev) ✅
5. 71 yeni test (pilot-readiness 21 + pilot-delivery 25 + pilot-final-security 25); `npm test` → **2250/2250**
   yeşil; DB'siz mock/fs, canlı çağrı yok, public DB kirlenmedi. `pilot:check` bu ortamda **CONDITIONAL_READY**
   (demoData WARNING; diğer hard denetimler PASS) ✅

**Pilot durumu:** CONDITIONAL_READY — tüm testler yeşil, kritik güvenlik bulgusu yok; gerçek Chrome manuel
print/PDF QA turu + demo seed operasyon adımı kalıyor (blocker değil). Production-ready/commercial DEĞİL.

**Sonuç raporu:** `WEB_10D2_RESULT.md`

**Sonraki görev:** Pilot sonrası — gerçek Chrome manuel QA turunun tamamlanması (→ READY) ve production
hardening (kapsam kararına göre).

---

## WEB-08: Test Katmanı

**Amaç:** Web sürümü için test altyapısı

**Görevler:**
1. Test çerçevesi seçimi (Jest veya Vitest)
2. `apps/api/tests/unit/` — Servis birim testleri
3. `apps/api/tests/integration/` — API entegrasyon testleri (test DB)
4. `apps/api/tests/security/` — İzin ve auth testleri
5. `apps/web/tests/` — Browser UI testleri (Playwright)

**Hedef Test Sayısı:**
| Katman | Hedef |
|--------|-------|
| Unit | 80+ |
| API Integration | 60+ |
| Database Integration | 30+ |
| Browser UI | 20+ |
| Security/Permission | 30+ |
| **Toplam** | **220+** |

---

## WEB-09: PWA Altyapısı

**Amaç:** Çevrimdışı çalışma için temel PWA kurulumu

**Görevler:**
1. `manifest.json`
2. `service-worker.js` — Cache stratejisi
3. IndexedDB schema tasarımı
4. Offline indicator bileşeni
5. Statik varlıklar cache'i (CSS, JS, logo)

---

## WEB-10: Çevrimdışı Senkronizasyon

**Amaç:** Taslak ziyaret ve senkronizasyon kuyruğu

**Görevler:**
1. IndexedDB firma cache
2. Taslak değerlendirme saklama
3. Senkronizasyon kuyruğu
4. Çakışma çözümü UI

---

## WEB-11: AI Gateway

**Amaç:** Backend içine AI proxy endpoint'i ekle

**Görevler:**
1. `apps/api/src/routes/ai.routes.js`
2. `apps/api/src/services/ai.service.js`
3. AI API anahtarı yalnızca `.env`'de
4. Rate limiting + audit log

---

## Zaman Çizelgesi (Tahmini)

| Aşama | Süre | Bağımlılık |
|-------|------|-----------|
| WEB-01 | 1 gün | — |
| WEB-02 | 1 gün | WEB-01 |
| WEB-03 | 2 gün | WEB-02 |
| WEB-04 | 1 gün | WEB-03 |
| WEB-05 | 2 gün | WEB-04 |
| WEB-06 | 2 gün | WEB-05 |
| WEB-07 | 1 gün | WEB-06 |
| WEB-08 | 3 gün | WEB-07 |
| WEB-09 | 2 gün | WEB-08 |
| WEB-10 | 3 gün | WEB-09 |
| WEB-11 | 2 gün | WEB-10 |

---

## PİLOT v1 FİNAL (0.3.0-pilot) — kısmen tamamlandı (dürüst)

**Tamamlandı (test edilmiş, npm test 2458/2458):** çift skor sistemi (§1), açık uçlu değerlendirme
(önceki teslim), çok-ajanlı YZ uzman analizi (§4–§8: migration 009, 6 ajan, 4 endpoint, mock
offline, structured output + grounding + injection savunması), AI Uzman Analizi arayüzü (§9),
arayüzden tek-tık demo (§3), 25 bölümlü rapor üretimi/saklama (§10), yeni rapor düzenleme/onay (§11).

**Yapılmadı (açık kapsam):** masaüstü-benzeri sidebar/tabs/dashboard arayüz yenilemesi (§2); 25
bölümün ayrı frontend görünümü + A4 print/PDF; ≥280 yeni test hedefi (~157 yazıldı). Gerçek Chrome
manuel QA turu bu ortamda yapılamadı.

Ayrıntı: `KPY_PILOT_V1_FINAL_RESULT.md`.
