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

## Endpoint'ler

| Endpoint | Açıklama |
|----------|----------|
| `GET /api/v1/health` | Sunucu ve veritabanı sağlık durumu |

## Geliştirme Planı

Detaylı plan için `WEB_PLAN.md` dosyasını inceleyin.
