# KPY Intelligence — Pilot v1 Kurulum

> Bu belge **gerçek parola / API anahtarı / bağlantı metni içermez**. Tüm değerler
> `.env` dosyasında tutulur; `.env` git tarafından yok sayılır. Yalnız placeholder kullanın.

## Gereksinimler

- Node.js **>= 20**
- PostgreSQL (yerel veya erişilebilir)

## Kurulum

```powershell
cd C:\KPY-Web-System
npm install
```

## Ortam (.env)

`.env.example` dosyasını `.env` olarak kopyalayın ve **placeholder** değerleri kendi yerel
değerlerinizle doldurun (gerçek değerleri bu belgeye YAZMAYIN):

- `DATABASE_URL` — PostgreSQL bağlantısı (ör. `postgresql://<user>:<password>@localhost:5432/kpy_web`)
- `SESSION_SECRET` — en az 32 karakter, güçlü rastgele bir değer
- `AI_PROVIDER` — `mock` (varsayılan, demo için yeterli) veya `anthropic`
- `AI_API_KEY`, `AI_MODEL` — yalnız `AI_PROVIDER=anthropic` ise gereklidir (anahtar backend'de kalır)

## Veritabanı ve şablon

```powershell
npm run migrate            # şema (schema_version 7)
npm run seed:kpy-template  # KPY_DEFAULT (8 boyut / 40 kriter), idempotent
```

## Demo verisi (opsiyonel, sentetik, mock)

```powershell
npm run demo:prepare-ai-report   # yalnız DEMO-KPY-001; mock provider; canlı çağrı yok
```

> İlk açılışta bir **admin** hesabı bootstrap edin (parolayı kendiniz belirleyin). Demo scripti
> sahibi olarak mevcut admin'i kullanır; admin yoksa güvenli biçimde atlar.

## Pilot hazırlık denetimi

```powershell
npm run pilot:check
```

Çıktı bir JSON durumu üretir (`READY` / `CONDITIONAL_READY` / `NOT_READY`). Secret değeri
yazdırmaz. `CONDITIONAL_READY`, ör. demo verisi henüz hazırlanmadıysa normaldir.

## Başlatma

```powershell
npm run dev
```

Tarayıcı: <http://localhost:3000/>

## Sorun giderme

- `pilot:check` → `database: FAIL`: `DATABASE_URL` tanımlı mı, PostgreSQL çalışıyor mu?
- `migrations: FAIL`: `npm run migrate` çalıştırın.
- `templateSeed: WARNING`: `npm run seed:kpy-template`.
- `demoData: WARNING`: `npm run demo:prepare-ai-report` (opsiyonel).
- `aiProvider: WARNING` (anthropic): `AI_API_KEY` / `AI_MODEL` `.env`'de tanımlı mı?
- Testler: `npm test` (tümü yeşil olmalı; canlı Anthropic çağrısı yapmaz).
