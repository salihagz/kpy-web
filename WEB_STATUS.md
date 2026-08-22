# WEB_STATUS — Web Geçiş Durum Tablosu

Son güncelleme: 2026-07-16 (Pilot v1 final 0.3.0-pilot — çift skor + çok-ajanlı YZ uzman analizi + tek-tık demo + 25 bölümlü rapor + edit/approve; CONDITIONAL_READY)

## 0.3.0-pilot eklentileri (özet)

| Özellik | Durum | Not |
|---------|-------|-----|
| Çift skor (5+100/olgunluk/tamamlanma/kıyaslama) | ✅ Tamamlandı | service+route+view; 26+15 test |
| Çok-ajanlı YZ uzman analizi (6 ajan, 4 endpoint) | ✅ Tamamlandı | migration 009; mock offline; 62+18 test |
| Structured output + validation/grounding/security | ✅ Tamamlandı | bilinmeyen boyut/yanlış skor reddi |
| Kullanıcı ek talimatı + injection savunması | ✅ Tamamlandı | veri olarak taşınır; audit'e tam metin yazılmaz |
| AI Uzman Analizi arayüzü | ✅ Tamamlandı | repo+view; 30 test; innerHTML yok |
| Arayüzden tek-tık demo (admin endpoint + CLI) | ✅ Tamamlandı | DEMO-KPY-001; idempotent; mock; 6 test |
| 25 bölümlü nihai rapor (schema '2.0') | ✅ Tamamlandı (backend) | create-report; eski '1.0' korunur |
| Yeni rapor düzenleme/onay | ✅ Tamamlandı | skor/yapı/uyarı/disclaimer immutable; 4 test |
| Masaüstü-benzeri sidebar/tabs/dashboard yenileme | ❌ Yapılmadı | yeni özellikler detay ekranına entegre |
| 25 bölüm ayrı frontend görünümü + A4 PDF | ❌ Yapılmadı | server-side PDF kapsam dışı; print CSS yok |
| ≥280 yeni test | ❌ Karşılanmadı | ~157 yeni test yazıldı |


---

| Modül | Masaüstü Durumu | Web Durumu | Yeniden Kullanım | Sonraki İş |
|-------|----------------|-----------|-----------------|-----------|
| **Auth Service** | ✅ Çalışıyor (20 test) | ✅ Tamamlandı | Backend'e taşındı (pg) | — |
| **Company Service** | ✅ Çalışıyor (40 test) | ✅ Tamamlandı | Backend'e taşındı (pg) | — |
| **Audit Service** | — | ✅ Tamamlandı | Yeni (merkezi audit log) | — |
| **User Management** | ✅ Çalışıyor (25 test) | ✅ Tamamlandı | Backend'e taşındı (pg) | — |
| **Password Management** | ✅ Çalışıyor (30 test) | ✅ Tamamlandı | Backend'e taşındı (pg) | — |
| **IPC / Electron Bridge** | ✅ Çalışıyor | 🚫 Kaldırıldı | HTTP repository katmanıyla değiştirildi | ✅ WEB-06A |
| **Login Ekranı** | ✅ Çalışıyor | ✅ Tamamlandı | IIFE, HttpOnly cookie, session tabanlı | ✅ WEB-06A |
| **Bootstrap Ekranı** | — | ✅ Tamamlandı | İlk admin oluşturma formu | ✅ WEB-06A |
| **Change Password Ekranı** | — | ✅ Tamamlandı | Zorunlu parola değişimi ekranı | ✅ WEB-06A |
| **App Shell (Nav+Header)** | ✅ Çalışıyor | ✅ Tamamlandı | SPA shell, role-based nav | ✅ WEB-06A |
| **Dashboard View** | ✅ Çalışıyor | ✅ Tamamlandı | Stat kartları, merhaba ekranı | ✅ WEB-06A |
| **Company List View** | ✅ Çalışıyor | ✅ Tamamlandı | Firma listesi + arama/filtre/arşiv UI | ✅ WEB-06B |
| **Company Detail View** | ✅ Çalışıyor | ✅ Tamamlandı | Firma detay + form + arşiv/restore UI | ✅ WEB-06B |
| **User Management View** | ✅ Çalışıyor | ✅ Tamamlandı | Kullanıcı yönetimi + rol/aktiflik/parola UI | ✅ WEB-06B |
| **Scoring Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Consistency Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **DNA Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Recommendation Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Roadmap Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Benchmark Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Evidence Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Simulation Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Summary Engine** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **CSS / T-ERA Tasarım** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **Router** | ✅ Çalışıyor | ✅ Hazır | Doğrudan kopyalanacak | — |
| **State / Storage** | ✅ Çalışıyor | ✅ Hazır | Minimal değişiklik | WEB-06 |
| **SQLite + Migrations** | ✅ Çalışıyor | 🚫 Kullanılmayacak | PostgreSQL migration'ları yazıldı | ✅ WEB-03A |
| **Express 5 API** | — | ✅ Hazır | Yeni | — |
| **PostgreSQL Bağlantısı** | — | ✅ Hazır (pool + health) | Yeni | — |
| **Migration Runner** | — | ✅ Hazır | Yeni | — |
| **001_initial.sql** | — | ✅ Uygulandı | Yeni (PostgreSQL) | — |
| **002_users.sql** | — | ✅ Uygulandı | Masaüstü → PostgreSQL uyarlaması | — |
| **003_password_security.sql** | — | ✅ Uygulandı | Masaüstü → PostgreSQL uyarlaması | — |
| **004_companies.sql** | — | ✅ Uygulandı | Masaüstü → PostgreSQL uyarlaması | — |
| **users tablosu** | — | ✅ Oluşturuldu | Yeni (PostgreSQL) | — |
| **auth_audit_logs tablosu** | — | ✅ Oluşturuldu | Yeni (PostgreSQL) | — |
| **companies tablosu** | — | ✅ Oluşturuldu | Yeni (PostgreSQL) | — |
| **audit_logs tablosu** | — | ✅ Oluşturuldu | Yeni (PostgreSQL) | — |
| **Repository Katmanı** | — | ✅ Tamamlandı | Vanilla JS IIFE, HTTP fetch, credentials:include | ✅ WEB-06A |
| **Rate Limiter** | — | ✅ Tamamlandı | express-rate-limit, 3 grup (genel/auth/mutasyon) | ✅ WEB-07A |
| **CSRF Koruması** | — | ✅ Tamamlandı | Session-bağlı token, X-CSRF-Token, opt-in | ✅ WEB-07A |
| **Session Store** | — | ✅ Tamamlandı | connect-pg-simple (prod), MemoryStore (dev/test) | ✅ WEB-07A |
| **005_sessions.sql** | — | ✅ Uygulandı | user_sessions tablosu + expire index | ✅ WEB-07A |
| **user_sessions tablosu** | — | ✅ Oluşturuldu | connect-pg-simple session deposu | ✅ WEB-07A |
| **006_visits_assessments.sql** | — | ✅ Uygulandı | visits + assessment 7 tablo (schema_version=6) | ✅ WEB-08A |
| **visits tablosu** | — (masaüstünde yok) | ✅ Oluşturuldu | Yeni kavram (firma ziyaretleri) | ✅ WEB-08A |
| **assessment_templates tablosu** | — | ✅ Oluşturuldu | Versiyonlanabilir şablon | ✅ WEB-08A |
| **assessment_dimensions tablosu** | ✅ dimensions.js | ✅ Oluşturuldu | Boyutlar (normalize) | ✅ WEB-08A |
| **assessment_criteria tablosu** | ✅ questions.js | ✅ Oluşturuldu | Kriter/soru (normalize) | ✅ WEB-08A |
| **assessments tablosu** | — | ✅ Oluşturuldu | Değerlendirme oturumu | ✅ WEB-08A |
| **assessment_scores tablosu** | ✅ assessments.js | ✅ Oluşturuldu | Kriter bazlı skor (normalize) | ✅ WEB-08A |
| **assessment_summary tablosu** | ✅ scoring.js | ✅ Oluşturuldu | Özet skor saklama zemini | ✅ WEB-08A |
| **Visit/Assessment Constants** | — | ✅ Tamamlandı | visit/assessment.constants.js (sabitler) | ✅ WEB-08A |
| **Visit Service/Validation/Routes** | — (masaüstünde yok) | ✅ Tamamlandı | CRUD + soft arşiv + audit, /api/v1/visits | ✅ WEB-08B |
| **Assessment Service (oturum)** | — | ✅ Tamamlandı | Oturum CRUD + durum geçiş kuralları + audit | ✅ WEB-08B |
| **Assessment Scores (upsert)** | ✅ assessments.js | ✅ Tamamlandı | Kriter skoru upsert/list/delete + tip/aralık doğrulaması | ✅ WEB-08B |
| **visits.view / assessments.view izinleri** | — | ✅ Eklendi | permissions.js (admin/field_expert/viewer) | ✅ WEB-08B |
| **KPY Varsayılan Şablon Seed** | ✅ dimensions/questions.js | ✅ Tamamlandı | seed_kpy_default_template.js (idempotent, 8 boyut/40 kriter) | ✅ WEB-08C |
| **Template/Dimension/Criteria API** | ✅ dimensions/questions.js | ✅ Tamamlandı | Liste/detay + aktif-pasif (assessments.manage) | ✅ WEB-08C |
| **assessments.manage izni (admin)** | — | ✅ Eklendi | Şablon/boyut/kriter yönetimi admin'e özel | ✅ WEB-08C |
| **Skor Hesaplama/Olgunluk Motoru** | ✅ scoring.js | ✅ Tamamlandı | assessment-calculation.service.js (normalize/boyut/genel skor + maturity) | ✅ WEB-08D |
| **Assessment Summary Üretimi** | ✅ scoring.js | ✅ Tamamlandı | calculate-summary + summary API (idempotent upsert, audit, coverage) | ✅ WEB-08D |
| **Visits/Assessments/Templates Repository (FE)** | — | ✅ Tamamlandı | 3 repository (ApiClient delege, CSRF merkezi) | ✅ WEB-08E |
| **Visits UI (liste/form/detay)** | — | ✅ Tamamlandı | visits.view + visit-form + visit-detail, rol bazlı butonlar | ✅ WEB-08E |
| **Assessments UI (liste/form/detay)** | — | ✅ Tamamlandı | assessments.view + form + detail (3 bölüm) | ✅ WEB-08E |
| **Skor Girişi UI** | ✅ assessments.js | ✅ Tamamlandı | Kriter 1–5 select, upsert/delete, viewer/archived disabled | ✅ WEB-08E |
| **Özet/Olgunluk Görüntüleme UI** | ✅ scoring.js | ✅ Tamamlandı | Overall + boyut tablosu, maturity TR, Özeti Hesapla | ✅ WEB-08E |
| **Shell menü: Ziyaretler/Değerlendirmeler** | — | ✅ Tamamlandı | visits.view / assessments.view izinleriyle | ✅ WEB-08E |
| **Visits/Assessments UI Polish** | — | ✅ Tamamlandı | Boş-durum guard, %NN format, placeholder, boyut ilerleme, aria-busy | ✅ WEB-08F |
| **Manuel QA Checklist** | — | ✅ Tamamlandı | MANUAL_QA_CHECKLIST.md (50 madde, gerçek DB+seed akışı) | ✅ WEB-08F |
| **Dashboard KPI Kartları** | — | ✅ Tamamlandı | 9 KPI (firma/ziyaret/değerlendirme/özet), frontend hesap | ✅ WEB-09A |
| **Assessment Overview** | ✅ scoring.js | ✅ Tamamlandı | Son 5 değerlendirme + skor/olgunluk/tamamlanma | ✅ WEB-09A |
| **Recent Visits (dashboard)** | — | ✅ Tamamlandı | Son 5 ziyaret + route navigasyonu | ✅ WEB-09A |
| **Companies items/companies Fix** | — | ✅ Tamamlandı | Repository normalizasyon + view items standardı (firma dropdown/liste dolu) | ✅ WEB-09B |
| **Demo Senaryosu** | — | ✅ Tamamlandı | DEMO_SCENARIO.md (uçtan uca firma→skor→dashboard) | ✅ WEB-09B |
| **Demo Polish + Uçtan Uca Test** | — | ✅ Tamamlandı | 18 adım demo + min veri seti, skor 1 ondalık, dashboard no-summary notu | ✅ WEB-09C |
| **007_ai_assessment_reports.sql** | — | ✅ Uygulandı | AI rapor tablosu (schema_version=7) | ✅ WEB-10A1 |
| **ai_assessment_reports tablosu** | — | ✅ Oluşturuldu | Versiyonlu AI rapor saklama (CASCADE/SET NULL/RESTRICT) | ✅ WEB-10A1 |
| **AI Report Constants** | — | ✅ Tamamlandı | ai-report.constants.js (status/confidence/prompt/provider) | ✅ WEB-10A1 |
| **AI Rapor Input Snapshot Servisi** | — | ✅ Tamamlandı | assessment-report-input.service.js (güvenli/değişmez snapshot + coverage + warnings) | ✅ WEB-10A2 |
| **Temel Kıyaslama Servisi** | — | ✅ Tamamlandı | assessment-comparison.service.js (aynı template peer + previous, percentile yok) | ✅ WEB-10A2 |
| **AI Provider Abstraction** | — | ✅ Tamamlandı | ai-provider.service.js (factory) + mock-ai-provider (deterministik, ağ yok) | ✅ WEB-10A3 |
| **AI Rapor Çıktı Doğrulama** | — | ✅ Tamamlandı | ai-report-validation.service.js (yapısal+grounding+güvenlik+sanitize) + output constants | ✅ WEB-10A3 |
| **AI Rapor Servis Katmanı + Endpoint'ler** | — | ✅ Tamamlandı | assessment-ai-report.service.js (generate/list/latest/detail/edit/approve; versiyon lock; supersede; failed güvenli) + 6 endpoint + audit | ✅ WEB-10A4 |
| **Anthropic Claude Provider** | — | ✅ Tamamlandı | anthropic-provider.service.js (Messages API, output_config.format, timeout/hata eşleme, createClient DI, ağsız test) + factory `anthropic` | ✅ WEB-10B1 |
| **Claude Uyumlu Rapor Şeması** | — | ✅ Tamamlandı | ai-report-anthropic-schema.js (sade Structured Outputs; min/max yok; çift doğrulama) | ✅ WEB-10B1 |
| **Kurumsal Performans Uzmanı Promptu** | — | ✅ Tamamlandı | kpy-corporate-performance.prompt.js (system/user/promptVersion; injection savunması; veri minimizasyonu) | ✅ WEB-10B1 |
| **Sentetik Smoke Fixture** | — | ✅ Tamamlandı | scripts/fixtures/anthropic-report-smoke-input.js (deep-frozen, structuredClone, PII/UUID/secret yok) | ✅ WEB-10B2A |
| **AI Rapor Kalite Değerlendirme Motoru** | — | ✅ Tamamlandı | scripts/lib/evaluate-ai-report-quality.js (100 puan/7 bölüm, eşik 80; grounding/uydurma/garanti/insan onayı; ağsız) | ✅ WEB-10B2A |
| **Anthropic Smoke Script (offline/live)** | — | ✅ Tamamlandı | scripts/anthropic-ai-report-smoke.js (offline=mock+ağsız, live=env eksikse güvenli çıkış; log-güvenli) | ✅ WEB-10B2A |
| **Sağlayıcı Kapanış/Zaman Aşımı Sertleştirmesi** | — | ✅ Tamamlandı | Tek zaman aşımı (SDK timeout), maxRetries:0 (client+istek), tek çağrı; max_tokens→RESPONSE_TRUNCATED, refusal→REFUSED; ilk text bloğu | ✅ WEB-10B2B |
| **Tek Canlı Claude Smoke** | — | ✅ Tamamlandı | Yerel anahtarla tek canlı çağrı PASS (100/100, model claude-sonnet-5); UV_HANDLE_CLOSING kapanış artefaktı bilinen sınırlama | ✅ WEB-10B2B |
| **Test İzolasyonu (AI env sızıntısı)** | — | ✅ Tamamlandı | withoutAiCredentials() → #11/#94 testleri canlı anahtarla bile ağ çağrısı yapmaz | ✅ WEB-10B2B |
| **AI Rapor Frontend Repository** | — | ✅ Tamamlandı | ai-report.repository.js (generate/list/getLatest/getById; CSRF merkezî; gizli alan göndermez) | ✅ WEB-10C1 |
| **AI Rapor Görüntüleme UI** | — | ✅ Tamamlandı | assessment-ai-report.view.js (detay içine gömülü; oluşturma+onay paneli, empty/loading/error, 10 içerik bölümü, textContent/XSS-inert) | ✅ WEB-10C1 |
| **AI Rapor Versiyon Geçmişi UI** | — | ✅ Tamamlandı | list (yeni→eski) + getById seçim + eski sürüm notu + En Güncel Sürüme Dön; aria-current | ✅ WEB-10C1 |
| **AI Rapor Düzenleme UI** | — | ✅ Tamamlandı | review düzenleme formu (score/dimension readonly), whitelist output kaydetme (update), validation, dirty/cancel koruması, orijinal↔düzenlenmiş toggle | ✅ WEB-10C2 |
| **AI Rapor İnsan Onayı UI** | — | ✅ Tamamlandı | admin approve confirmation dialog (role=dialog/aria-modal/Escape/odak), immutable onaylı görünüm, superseded metadata korunur | ✅ WEB-10C2 |
| **AI Generate Uzun Timeout** | — | ✅ Tamamlandı | ApiClient per-request timeoutMs; generate 240000ms (gövdeye gitmez), diğer istekler 30000ms | ✅ WEB-10C3 |
| **AI Rapor Görsel/Responsive CSS** | — | ✅ Tamamlandı | ai-report.css (longtext/code/actions/layout/field/dialog wrap+overflow+@media); view sınıflara bağlandı | ✅ WEB-10C3 |
| **Pilot Demo Hazırlama (sentetik)** | — | ✅ Tamamlandı | scripts/prepare-ai-report-demo.js (DEMO-KPY-001, mock, idempotent, 3 rapor sürümü); PILOT_DEMO_GUIDE.md | ✅ WEB-10C3 |
| **Yazdırılabilir AI Rapor + PDF** | — | ✅ Tamamlandı | assessment-ai-report-print.view.js (#app'e ayrı print route; KPY Intelligence A4 belge; firma/skor/boyut/10 bölüm/onay durumu) + ai-report-print.css (@page A4, nav/button gizle, break-inside) + Yazdır/PDF butonu | ✅ WEB-10D1 |
| **Pilot Readiness Check** | — | ✅ Tamamlandı | scripts/pilot-readiness-check.js (salt-okur; node/env/db/migration/seed/demo/frontend/print; secret yazmaz; READY/CONDITIONAL/NOT_READY) | ✅ WEB-10D2 |
| **Pilot v1 Teslim Paketi** | — | ✅ Tamamlandı | docs/pilot-v1/ (overview/setup/demo/security/limitations/acceptance/manual-qa) + PILOT_VERSION.json; secret/güvenlik taraması temiz | ✅ WEB-10D2 |
| **Trust Proxy / Cookie Güvenliği** | — | ✅ Tamamlandı | TRUST_PROXY env, prod secure cookie | ✅ WEB-07A |
| **Auth Endpoints** | — | ✅ Tamamlandı | Yeni (7 endpoint) | — |
| **requireAuth** | — | ✅ Tamamlandı | Yeni (DB re-validation) | — |
| **requirePasswordChanged** | — | ✅ Tamamlandı | Yeni | — |
| **requirePermission** | — | ✅ Tamamlandı | Yeni (rol/izin kontrolü) | — |
| **Users Endpoints** | — | ✅ Tamamlandı | Yeni (5 endpoint) | — |
| **Companies Endpoints** | — | ✅ Tamamlandı | Yeni (6 endpoint) | — |
| **PWA / Service Worker** | — | ⏳ Planlandı | Yeni | WEB-09 |
| **IndexedDB / Offline** | — | ⏳ Planlandı | Yeni | WEB-10 |
| **AI Rapor DB Şeması** | — | ✅ Tamamlandı | ai_assessment_reports (migration 007) | ✅ WEB-10A1 |
| **AI Gateway** | — | ⏳ Planlandı | Yeni | WEB-11 |

---

## Aşama Durumu

| Aşama | Durum | Tamamlanma |
|-------|-------|-----------|
| WEB-01: Envanter ve belgeler | ✅ Tamamlandı | 2026-06-29 |
| WEB-02A: API iskeleti ve health endpoint | ✅ Tamamlandı | 2026-06-29 |
| WEB-02B: Migration runner ve 001 migration | ✅ Tamamlandı | 2026-06-30 |
| WEB-03A: Users ve auth audit migration'ları | ✅ Tamamlandı | 2026-07-02 |
| WEB-03B: Auth service, session ve auth endpoint'leri | ✅ Tamamlandı | 2026-07-02 |
| WEB-04: Kullanıcı yönetimi | ✅ Tamamlandı | 2026-07-02 |
| WEB-05A: Companies ve audit_logs migration'ları | ✅ Tamamlandı | 2026-07-02 |
| WEB-05B: Firma servisi, audit service, companies API | ✅ Tamamlandı | 2026-07-03 |
| WEB-06A: Frontend shell, login ekranı, repository katmanı | ✅ Tamamlandı | 2026-07-03 |
| WEB-06B: Firma ve kullanıcı CRUD UI | ✅ Tamamlandı | 2026-07-07 |
| WEB-07A: CSRF, rate limiting, production session store | ✅ Tamamlandı | 2026-07-07 |
| WEB-07B: Manuel tarayıcı doğrulaması + production hazırlık | ✅ Tamamlandı | 2026-07-07 |
| WEB-08A: Visits/değerlendirme PostgreSQL şema tasarımı | ✅ Tamamlandı | 2026-07-08 |
| WEB-08B: Visits/assessment API service/repository | ⏳ Planlandı | — |
| WEB-08: Test katmanı | ⏳ Planlandı | — |
| WEB-09: PWA altyapısı | ⏳ Planlandı | — |
| WEB-10: Çevrimdışı sync | ⏳ Planlandı | — |
| WEB-11: AI Gateway | ⏳ Planlandı | — |

---

## Test Temeli

| Sürüm | Test Sayısı | Durum |
|-------|-------------|-------|
| Masaüstü v0.3.0 | 221/221 | ✅ Tüm testler geçiyor |
| Web v0.1.0 (WEB-02A) | 14/14 | ✅ 14 geçiyor, 0 skip (PostgreSQL bağlı) |
| Web v0.2.0 (WEB-02B) | 30/30 | ✅ 14 mevcut + 16 migration testi |
| Web v0.3.0 (WEB-03A) | 60/60 | ✅ 30 mevcut + 30 users migration testi |
| Web v0.4.0 (WEB-03B) | 145/145 | ✅ 60 mevcut + 85 auth testi (31 servis + 36 API + 18 güvenlik) |
| Web v0.5.0 (WEB-04) | 235/235 | ✅ 145 mevcut + 90 users testi (35 servis + 40 API + 15 güvenlik) |
| Web v0.6.0 (WEB-05A) | 305/305 | ✅ 235 mevcut + 70 companies-migration testi |
| Web v0.7.0 (WEB-05B) | 410/410 | ✅ 305 mevcut + 105 company/audit testi (54 servis + 37 API + 14 güvenlik) |
| Web v0.8.0 (WEB-06A) | 475/475 | ✅ 410 mevcut + 65 frontend testi (10 static + 34 repository + 21 security) |
| Web v0.8.1 (WEB-06A düzeltme) | 486/486 | ✅ +11 database-adapter (pool.connect regresyon) |
| Web v0.9.0 (WEB-06B) | 590/590 | ✅ 486 mevcut + 104 CRUD UI testi (43 companies-ui + 35 users-ui + 26 crud-security) |
| Web v0.10.0 (WEB-07A) | 662/662 | ✅ 590 mevcut + 72 güvenlik testi (15 csrf + 10 rate-limit + 17 session-store + 12 web-csrf + 18 security-hardening) |
| Web v0.10.1 (WEB-07B) | 672/672 | ✅ 662 mevcut + 10 smoke testi (production hazırlık doğrulaması) |
| Web v0.11.0 (WEB-08A) | 756/756 | ✅ 672 mevcut + 84 visits/assessment şema testi |
| Web (WEB-09C) | 1264/1264 | ✅ Demo polish + uçtan uca akış testleri dahil |
| Web (WEB-10A1) | 1316/1316 | ✅ 1264 mevcut + 52 AI rapor şema testi (temiz public) |
| Web (WEB-10A2) | 1397 (1394✅/3 ortamsal) | ✅ 1316 + 81 (input 41 + comparison 40); 3 fail yalnız önceden-var public-boş testleri (seed'e dokunulmadı) |
| Web (WEB-10A3) | 1501/1501 ✅ | 1397 + 104 (ai-provider 49 + ai-report-validation 55); 3 public-boş testi resmi KPY_DEFAULT seed'i dışlayacak şekilde daraltıldı → tamamen yeşil |
| Web (WEB-10A4) | 1611/1611 ✅ | 1501 + 110 (ai-report-service 70 + ai-report-api 40); generate/versiyon/lock/supersede/failed + 6 endpoint + CSRF + audit; public seed değişmedi → tamamen yeşil |
| Web (WEB-10B1) | 1712/1712 ✅ | 1611 + 101 (anthropic-schema 19 + kpy-report-prompt 40 + anthropic-provider 35 + ai-report-service anthropic entegrasyonu 7); Anthropic SDK v0.111.0; ağsız (createClient DI); mock/public seed/public şema değişmedi → tamamen yeşil |
| Web (WEB-10B2A) | 1787/1787 ✅ | 1712 + 75 (ai-report-quality-evaluator 41 + anthropic-smoke-support 34); sentetik fixture + offline kalite motoru (100/7 bölüm, eşik 80) + offline/live smoke; CANLI ÇAĞRI YOK, mock ağsız; public seed/DB değişmedi → tamamen yeşil |
| Web (WEB-10B2B) | 1797/1797 ✅ | 1787 + 10 (anthropic-provider 35→45: tek-timeout/maxRetries:0/tek-çağrı/geç-resolve/RESPONSE_TRUNCATED/ilk-text/log güvenliği) + #11/#94 withoutAiCredentials izolasyonu; **tek canlı Claude smoke PASS (100/100, model claude-sonnet-5)**; UV_HANDLE_CLOSING yalnız süreç kapanış artefaktı (üretim/doğrulama etkilenmez); public seed/DB değişmedi → tamamen yeşil |
| Web (WEB-10C1) | 1887/1887 ✅ | 1797 + 90 (ai-report web repository 16 + assessment-ai-report view 74); AI rapor oluşturma/görüntüleme/versiyon geçmişi UI; mock ApiClient/mock DOM, canlı çağrı/DB yok; assessment-detail guard'lı entegrasyon mevcut testleri bozmadı → tamamen yeşil |
| Web (WEB-10C2) | 1999/1999 ✅ | 1887 + 112 (ai-report repository +10 update/approve + assessment-ai-report-edit-approve view 102); AI rapor düzenleme + insan onayı UI; whitelist output/immutable onay/superseded/dialog a11y; mock ApiClient/mock DOM, canlı çağrı/DB yok → tamamen yeşil |
| Web (WEB-10C3) | 2076/2076 ✅ | 1999 + 77 (generate-timeout 14 + browser-qa 50 + demo-preparation 13 DB-gated); generate uzun timeout + görsel/responsive CSS + durum/rol matrisi + sentetik pilot demo; mock/izole şema, canlı çağrı yok → tamamen yeşil |
| Web (WEB-10D1) | 2179/2179 ✅ | 2076 + 103 (print view+route 87 + print CSS 16); yazdırılabilir AI rapor (ayrı print route, A4 print CSS, window.print mock) + Yazdır/PDF butonu; mock DOM/repo, canlı çağrı/DB yok → tamamen yeşil |
| Web (WEB-10D2) | 2250/2250 ✅ | 2179 + 71 (pilot-readiness 21 + pilot-delivery 25 + pilot-final-security 25); pilot readiness scripti + teslim paketi + secret/güvenlik taraması (temiz); DB'siz mock, canlı çağrı yok; pilot CONDITIONAL_READY → tamamen yeşil |

---

## PostgreSQL Şeması (public)

WEB-03A tamamlandıktan sonra `kpy_web.public` şemasındaki tablolar:

| Tablo | Durum |
|-------|-------|
| `schema_migrations` | ✅ Oluşturuldu (WEB-02B) |
| `app_meta` | ✅ Oluşturuldu (WEB-02B) |
| `users` | ✅ Oluşturuldu (WEB-03A) |
| `auth_audit_logs` | ✅ Oluşturuldu (WEB-03A) |
| `companies` | ✅ Oluşturuldu (WEB-05A) |
| `audit_logs` | ✅ Oluşturuldu (WEB-05A) |
| `user_sessions` | ✅ Oluşturuldu (WEB-07A) |
| `visits` | ✅ Oluşturuldu (WEB-08A) |
| `assessment_templates` | ✅ Oluşturuldu (WEB-08A) |
| `assessment_dimensions` | ✅ Oluşturuldu (WEB-08A) |
| `assessment_criteria` | ✅ Oluşturuldu (WEB-08A) |
| `assessments` | ✅ Oluşturuldu (WEB-08A) |
| `assessment_scores` | ✅ Oluşturuldu (WEB-08A) |
| `assessment_summary` | ✅ Oluşturuldu (WEB-08A) |
| `ai_assessment_reports` | ✅ Oluşturuldu (WEB-10A1) |

### users Tablosu Kolonları

| Kolon | Tip | Nullable | Default |
|-------|-----|----------|---------|
| id | UUID | NO | — (uygulama üretir) |
| username | TEXT | NO | — |
| full_name | TEXT | NO | — |
| password_hash | TEXT | NO | — |
| password_salt | TEXT | NO | — |
| password_algorithm | TEXT | NO | 'scrypt' |
| role | TEXT | NO | — (CHECK constraint) |
| is_active | BOOLEAN | NO | TRUE |
| failed_login_count | INTEGER | NO | 0 |
| locked_until | TIMESTAMPTZ | YES | — |
| last_login_at | TIMESTAMPTZ | YES | — |
| created_at | TIMESTAMPTZ | NO | CURRENT_TIMESTAMP |
| updated_at | TIMESTAMPTZ | NO | CURRENT_TIMESTAMP |
| must_change_password | BOOLEAN | NO | FALSE |
| password_changed_at | TIMESTAMPTZ | YES | — |
| password_reset_at | TIMESTAMPTZ | YES | — |
| password_reset_by | UUID | YES | — (FK → users.id) |
