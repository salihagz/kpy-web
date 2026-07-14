# WEB_ARCHITECTURE — Hedef Web Sistemi Mimarisi

Proje: KPY Intelligence Web  
Tarih: 2026-06-29  
Durum: Planlama aşaması

---

## 1. Genel Mimari

```
┌─────────────────────────────────────────────────────────┐
│  TARAYICI                                               │
│                                                         │
│  ┌──────────────────────────────────────────────────┐  │
│  │  Vanilla JS SPA (apps/web/public/)               │  │
│  │  Router • Views • Engines • Repositories         │  │
│  └────────────────────┬─────────────────────────────┘  │
│                       │ fetch() / AJAX                  │
└───────────────────────┼─────────────────────────────────┘
                        │ HTTPS
┌───────────────────────┼─────────────────────────────────┐
│  SUNUCU (Node.js)     │                                 │
│                       ▼                                 │
│  ┌──────────────────────────────────────────────────┐  │
│  │  Express 5 API (apps/api/src/)                   │  │
│  │  Routes → Middleware → Services → Database       │  │
│  └────────────────────┬─────────────────────────────┘  │
│                       │ pg Pool                         │
│  ┌────────────────────▼─────────────────────────────┐  │
│  │  PostgreSQL 15+                                  │  │
│  └──────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Klasör Yapısı

```
KPY-Web-System/
├── apps/
│   ├── web/                        # Frontend SPA
│   │   └── public/
│   │       ├── index.html
│   │       ├── login.html
│   │       ├── css/
│   │       │   ├── variables.css
│   │       │   ├── base.css
│   │       │   ├── components.css
│   │       │   ├── layout.css
│   │       │   ├── charts.css
│   │       │   ├── login.css
│   │       │   ├── branding.css
│   │       │   ├── presentation.css
│   │       │   └── print.css
│   │       ├── branding/
│   │       │   └── t-era-logo.jpg
│   │       ├── js/
│   │       │   ├── core/
│   │       │   │   ├── app.js           # IPC çağrıları Repository'e taşınır
│   │       │   │   ├── router.js        # Olduğu gibi
│   │       │   │   ├── state.js         # Olduğu gibi
│   │       │   │   ├── utils.js         # Olduğu gibi
│   │       │   │   └── constants.js     # Olduğu gibi
│   │       │   ├── repositories/        # YENİ: IPC → fetch() adapter
│   │       │   │   ├── auth.repository.js
│   │       │   │   ├── company.repository.js
│   │       │   │   └── user.repository.js
│   │       │   ├── engines/             # Olduğu gibi (saf JS)
│   │       │   │   ├── scoring.js
│   │       │   │   ├── consistency.js
│   │       │   │   ├── dna.js
│   │       │   │   ├── recommendation.js
│   │       │   │   ├── roadmap.js
│   │       │   │   ├── benchmark.js
│   │       │   │   ├── evidence.js
│   │       │   │   ├── extraction.js
│   │       │   │   ├── similarity.js
│   │       │   │   ├── simulation.js
│   │       │   │   └── summary.js
│   │       │   ├── views/               # window.kpyDesktop.* → repository çağrısı
│   │       │   │   ├── companies.js
│   │       │   │   ├── company-detail.js
│   │       │   │   ├── company-form.js
│   │       │   │   ├── user-management.js
│   │       │   │   ├── dashboard.js
│   │       │   │   ├── assessment.js
│   │       │   │   └── ... (diğerleri olduğu gibi)
│   │       │   └── login.js             # IPC → AuthRepository
│   │       └── data/
│   │           ├── dimensions.js
│   │           ├── questions.js
│   │           ├── rules.js
│   │           ├── recommendations.js
│   │           └── practices.js
│   │
│   └── api/                        # Express 5 Backend
│       ├── src/
│       │   ├── app.js              # Express app factory
│       │   ├── server.js           # HTTP server başlatma
│       │   ├── routes/
│       │   │   ├── auth.routes.js
│       │   │   ├── users.routes.js
│       │   │   ├── companies.routes.js
│       │   │   └── health.routes.js
│       │   ├── services/
│       │   │   ├── auth.service.js       # auth-service.js → pg uyarlaması
│       │   │   ├── company.service.js    # company-service.js → pg uyarlaması
│       │   │   ├── audit.service.js      # Merkezi audit log
│       │   │   └── session.service.js    # Sunucu taraflı oturum
│       │   ├── middleware/
│       │   │   ├── requireAuth.js        # Session kontrolü
│       │   │   ├── requirePermission.js  # Rol/izin kontrolü
│       │   │   ├── rateLimiter.js        # Rate limiting
│       │   │   ├── csrfProtection.js     # CSRF koruması
│       │   │   └── errorHandler.js       # Merkezi hata yönetimi
│       │   ├── validation/
│       │   │   ├── auth.validation.js
│       │   │   ├── users.validation.js
│       │   │   └── companies.validation.js
│       │   └── database/
│       │       ├── pool.js               # pg Pool bağlantısı
│       │       └── transaction.js        # Transaction yardımcısı
│       └── tests/
│           ├── unit/
│           ├── integration/
│           └── security/
│
├── packages/
│   ├── domain/                     # İş kuralları (opsiyonel)
│   ├── shared/                     # Ortak yardımcılar
│   └── validation/                 # Paylaşılan validasyon kuralları
│
├── database/
│   └── migrations/
│       ├── 001_schema_migrations.sql
│       ├── 002_users.sql
│       ├── 003_password_security.sql
│       └── 004_companies.sql
│
└── docs/
    ├── WEB_MIGRATION_AUDIT.md
    ├── API_CONTRACT.md
    ├── DATABASE_MIGRATION_MAP.md
    └── WEB_ARCHITECTURE.md
```

---

## 3. Frontend Mimarisi

### Repository Katmanı (YENİ)

`window.kpyDesktop.*` çağrıları bir Repository katmanıyla soyutlanır.  
View dosyaları bu katmanı kullanır — hem web hem masaüstü için aynı arayüz.

**AuthRepository:**
```js
window.KPYApp.repositories.Auth = {
  bootstrapStatus:  () => fetch('/api/v1/auth/bootstrap').then(r => r.json()),
  createFirstAdmin: (p) => fetch('/api/v1/auth/bootstrap', { method: 'POST', body: JSON.stringify(p) }).then(r => r.json()),
  login:            (p) => fetch('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(p) }).then(r => r.json()),
  logout:           () => fetch('/api/v1/auth/logout', { method: 'POST' }).then(r => r.json()),
  currentUser:      () => fetch('/api/v1/auth/me').then(r => r.json()),
  changePassword:   (p) => fetch('/api/v1/auth/change-password', { method: 'POST', body: JSON.stringify(p) }).then(r => r.json()),
}
```

**CompanyRepository:**
```js
window.KPYApp.repositories.Company = {
  list:    (f) => fetch(`/api/v1/companies?${new URLSearchParams(f)}`).then(r => r.json()),
  get:     (id) => fetch(`/api/v1/companies/${id}`).then(r => r.json()),
  create:  (p)  => fetch('/api/v1/companies', { method: 'POST', body: JSON.stringify(p) }).then(r => r.json()),
  update:  (id, p) => fetch(`/api/v1/companies/${id}`, { method: 'PUT', body: JSON.stringify(p) }).then(r => r.json()),
  archive: (id) => fetch(`/api/v1/companies/${id}/archive`, { method: 'POST' }).then(r => r.json()),
  restore: (id) => fetch(`/api/v1/companies/${id}/restore`, { method: 'POST' }).then(r => r.json()),
}
```

**UserRepository:**
```js
window.KPYApp.repositories.User = {
  list:          ()     => fetch('/api/v1/users').then(r => r.json()),
  create:        (p)    => fetch('/api/v1/users', { method: 'POST', body: JSON.stringify(p) }).then(r => r.json()),
  updateRole:    (id, role)      => fetch(`/api/v1/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }).then(r => r.json()),
  setActive:     (id, isActive)  => fetch(`/api/v1/users/${id}/active`, { method: 'PATCH', body: JSON.stringify({ isActive }) }).then(r => r.json()),
  resetPassword: (id, p)         => fetch(`/api/v1/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify(p) }).then(r => r.json()),
}
```

### View Uyum Tablosu

| Mevcut Dosya | Kullanılan IPC | Yeni Repository | Değişiklik Seviyesi |
|-------------|----------------|-----------------|-------------------|
| `login.js` | `window.kpyDesktop.auth.*` | `AuthRepository.*` | Düşük |
| `core/app.js` | `window.kpyDesktop.auth.*` | `AuthRepository.*` | Orta |
| `views/companies.js` | `window.kpyDesktop.companies.*` | `CompanyRepository.*` | Düşük |
| `views/company-detail.js` | `window.kpyDesktop.companies.get()` | `CompanyRepository.get()` | Düşük |
| `views/company-form.js` | `window.kpyDesktop.companies.create/update()` | `CompanyRepository.*` | Düşük |
| `views/user-management.js` | `window.kpyDesktop.users.*` | `UserRepository.*` | Düşük |
| `views/dashboard.js` | `data/` + `Scoring` engine | — | Değişmez |
| `views/assessment.js` | `data/` nesneleri | — | Değişmez |
| `engines/*.js` | Yalnızca `data/` | — | Değişmez |

---

## 4. Backend Mimarisi

### Express 5 Uygulama Yapısı

```
Request
  └→ CORS middleware
  └→ Rate limiter
  └→ Body parser (JSON)
  └→ CSRF protection
  └→ Route handler
       └→ requireAuth middleware
       └→ requirePermission middleware
       └→ Validation middleware
       └→ Service katmanı
            └→ Database (pg Pool)
            └→ Audit service
  └→ Error handler middleware
Response
```

### Middleware Sırası (Korumalı Route)
1. `rateLimiter` — IP başına rate limit
2. `requireAuth` — Session cookie doğrulama
3. `requirePermission('izin.adı')` — Rol tabanlı yetki
4. `validateBody(schema)` — Request body doğrulama
5. Route handler
6. `auditService.write(...)` — Audit log

---

## 5. Kimlik Doğrulama ve Oturum Mimarisi

### Session Yönetimi
- **Masaüstü:** Main process belleği (`_session` değişkeni)
- **Web:** Sunucu taraflı session store (Redis önerilir, MemoryStore geliştirme için)

### Cookie Politikası
```
Set-Cookie: kpy_session=<token>
  HttpOnly
  Secure (prod)
  SameSite=Strict
  Path=/
  MaxAge=28800  (8 saat)
```

### CSRF Koruması
- `SameSite=Strict` birincil koruma
- Çift gönderim cookie pattern (ek güvenlik katmanı)
- API endpoint'lerine `X-CSRF-Token` header kontrolü

### Parola Güvenliği
- Algoritma: `crypto.scrypt` (masaüstüyle aynı)
- Salt: `crypto.randomBytes(16).toString('hex')`
- Timing-safe karşılaştırma: `crypto.timingSafeEqual`
- Parola politikası: ≥10 karakter, ≥1 harf, ≥1 rakam, kullanıcı adıyla aynı olamaz

### Rate Limiting
| Endpoint | Limit | Pencere |
|----------|-------|---------|
| POST /auth/login | 5 istek | 5 dakika |
| POST /auth/bootstrap | 3 istek | 1 saat |
| Diğer API | 100 istek | 1 dakika |

---

## 6. Güvenlik Mimarisi

### Sunucu Taraflı Kontroller
- **Kimlik doğrulama:** Her korumalı endpoint `requireAuth` middleware'inden geçer
- **Yetkilendirme:** `requirePermission(perm)` rol/izin haritasını kontrol eder
- **Audit:** Her mutasyon işlemi audit_logs tablosuna yazar
- **Parametreli sorgular:** Tüm SQL `$1, $2...` parametresi kullanır

### HTTP Güvenlik Başlıkları
```
Content-Security-Policy: default-src 'self'; ...
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Strict-Transport-Security: max-age=31536000 (prod)
```

### Ortam Değişkenleri
```
DATABASE_URL          — PostgreSQL bağlantı URL'si
SESSION_SECRET        — Session şifreleme anahtarı (≥32 karakter)
PORT                  — Sunucu portu (varsayılan 3000)
NODE_ENV              — development | production
CORS_ORIGIN           — İzin verilen origin
```

### AI API Anahtarları
- AI Gateway yalnızca backend'de tutulur
- Frontend hiçbir zaman AI API anahtarı görmez
- Tüm AI çağrıları `/api/v1/ai/*` üzerinden proxy edilir

---

## 7. CORS Politikası

**Geliştirme:**
```js
cors({ origin: 'http://localhost:5173', credentials: true })
```

**Üretim:**
```js
cors({
  origin: process.env.CORS_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token']
})
```

---

## 8. Çevrimdışı (PWA) Mimarisi

> Bu aşamada planlama. Kod WEB-03 ve sonrasında yazılacak.

### Hangi Ekranlar Offline Açılacak?
- Dashboard (son yüklenen verilerle)
- Firma listesi (cache'lenmiş)
- Firma detayı (ziyaret edilmiş firmalar)
- Assessment / Değerlendirme ekranı (taslak ziyaret)
- Motorlar (scoring, consistency vb. — tamamen istemci taraflı)

### Hangi Veriler IndexedDB'de Tutulacak?
| Veri | TTL | Açıklama |
|------|-----|----------|
| Firma listesi | 24 saat | Sayfalı değil, tüm aktif firmalar |
| Firma detayı | 7 gün | Ziyaret edilen her firma |
| Kullanıcı profili | Session | Oturum açık olduğu süre |
| Statik veri (boyutlar, sorular, kurallar) | Kalıcı | Değişmez içerik |
| Taslak değerlendirme | Senkronize edilene kadar | Çevrimdışı girilen veriler |

### Taslak Ziyaret Saklama
```
IndexedDB.drafts = [
  { id: localId, companyId, createdAt, data: {...}, syncStatus: 'pending' }
]
```

### Senkronizasyon Kuyruğu
- Online'a geçince queue işlenir
- Çakışma: Sunucu kaydı öncelikli; taslak çakışma işaretlenir
- Kullanıcı çakışma ekranında hangi veriyi saklayacağını seçer

### Çakışma Çözümü
- **Basit strateji (ilk aşama):** Sunucu kazanır, taslak yedek olarak saklanır
- **Gelişmiş strateji:** Last-write-wins + çakışma işareti + kullanıcı kararı

### Kullanıcıya Çevrimdışı Durum Gösterimi
- Topbar'da `Çevrimdışı` rozeti
- Bekleyen senkronizasyon sayacı
- Offline'da yazılamayacak işlemler için devre dışı buton + açıklama

### Hassas Veri Saklama Politikası
| Veri | İzin |
|------|------|
| Firma adı, kodu, sektör | İzinli |
| Değerlendirme cevapları | İzinli (şifrelenmiş depolama ile) |
| Kullanıcı listesi | İzinsiz (sunucudan her seferinde alınır) |
| Parola hash/salt | Kesinlikle hayır |
| Session token | Cookie'de (HttpOnly) — IndexedDB'ye yazılmaz |
| AI API anahtarları | Kesinlikle hayır |

---

## 9. AI Gateway Mimarisi

> WEB-04 veya sonrasında eklenir. Bugün kod yok.

### Tasarım Kararları
- AI API anahtarı yalnızca backend `apps/api/` içinde tutulur
- Frontend `/api/v1/ai/analyze` gibi endpoint'ler çağırır
- Backend AI sağlayıcısına proxy eder, cevabı işler
- Rate limiting AI endpoint'lerine ekstra katman ekler
- AI cevapları audit_logs'a kayıt edilebilir

---

## 10. Dağıtım Hedefi

### Geliştirme
- API: `localhost:3000`
- Frontend: `localhost:5173` (veya doğrudan Express static)

### Üretim (Önerilen)
- Express API: Node.js process (PM2 veya benzeri)
- Frontend: Express static veya CDN
- PostgreSQL: Managed service (Railway, Supabase, veya VPS)
- SSL: Let's Encrypt

### Ortam Değişkenleri (Tüm Gizli Bilgiler)
```
DATABASE_URL=postgresql://user:pass@host:5432/kpy_web
SESSION_SECRET=<32+ karakter rastgele>
PORT=3000
NODE_ENV=production
CORS_ORIGIN=https://kpy.tera.com.tr
ANTHROPIC_API_KEY=<yalnızca backend>
```
