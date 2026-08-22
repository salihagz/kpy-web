# KPY Intelligence — Web Sistemi

KPY Field System masaüstü uygulamasının Express 5 + PostgreSQL web sürümü.

## Hızlı Başlangıç

```bash
# 1. Bağımlılıkları kur
npm install

# 2. Ortam değişkenlerini ayarla
cp .env.example .env
# .env içinde DATABASE_URL'yi kendi PostgreSQL bağlantınıza göre düzenleyin

# 3. Geliştirme sunucusunu başlat
npm run dev

# 4. Testleri çalıştır
npm test
```

## Pilot v1 — Tek Akışlı Hazırlık ve Demo

```bash
# İlk hazırlık
npm install
npm run migrate                 # şema (schema_version 9)
npm run seed:kpy-template       # KPY_DEFAULT (8 boyut / 40 kriter), idempotent
npm run seed:kpy-open-ended     # 20 açık uçlu soru, idempotent
npm run demo:prepare-kpy-pilot  # DEMO-KPY-001: skor+açık uçlu+uzman analizi+rapor; mock; canlı çağrı yok

# Hazırlık denetimi (secret yazdırmaz; READY / CONDITIONAL_READY / NOT_READY)
npm run pilot:check

# Başlat
npm run dev                     # → http://localhost:3000/
```

### 0.3.0-pilot yeni özellikler

- **Çift skor:** her değerlendirmede 5 ve 100 üzerinden genel skor + Türkçe olgunluk
  (Başlangıç/Gelişmekte/Tanımlı/Yönetilen/Optimize) + kriter/boyut/açık uçlu tamamlanma + önceki
  dönem değişimi. Endpoint: `GET /assessments/:id/dual-score`.
- **AI Uzman Analizi (çok-ajanlı):** `POST /assessments/:id/expert-analyses` (analiz türü + ek
  talimat) → 6 mantıksal uzman ajan (veri kalitesi/performans/kök neden/risk/yol haritası/sentez);
  sayısal + açık uçlu birlikte; çelişkiler raporlanır. Mock offline; Claude opsiyonel (yalnız
  backend). Analizden 25 bölümlü rapor: `.../expert-analyses/:runId/create-report`.
- **Tek-tık demo:** admin panelinden veya `npm run demo:prepare-kpy-pilot` /
  `POST /api/v1/admin/demo/prepare-kpy-pilot` (yalnız DEMO-KPY-001; idempotent; mock).

- **Canlı Claude gerekmeden** demo: DEMO-KPY-001 + önceden hazırlanmış mock AI raporları
  (edit/onay/versiyon/PDF akışı). Canlı Claude göstermek için yerel `.env`'de
  `AI_PROVIDER=anthropic` + `AI_API_KEY` + `AI_MODEL` (anahtar backend'de kalır; gereksiz
  tekrar çağrısı yapmayın). Gerçek secret/anahtarı dokümana yazmayın.
- Pilot teslim belgeleri: `docs/pilot-v1/` · Sunum akışı: `docs/pilot-v1/PILOT_V1_DEMO_SCRIPT.md`
  · Gerçek tarayıcı QA: `docs/pilot-v1/PILOT_V1_MANUAL_BROWSER_QA.md` · Sürüm: `PILOT_VERSION.json`.

## Endpoint'ler

| Endpoint | Açıklama |
|----------|----------|
| `GET /api/v1/health` | Sunucu ve veritabanı sağlık durumu |

## Geliştirme Planı

Detaylı plan için `WEB_PLAN.md` dosyasını inceleyin.
