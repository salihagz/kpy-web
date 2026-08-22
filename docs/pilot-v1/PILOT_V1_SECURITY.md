# KPY Intelligence — Pilot v1 Güvenlik Özeti

> Bu belge **gerçek secret / API anahtarı / parola / SESSION_SECRET / DATABASE_URL değeri
> içermez**. Yapılandırma değerleri yalnız `.env`'de tutulur (git tarafından yok sayılır).

## API anahtarı yalnız backend

Anthropic API anahtarı **yalnız backend** yapılandırmasındadır (`.env`). Frontend'e gönderilmez,
kaynak koda yazılmaz, istek/yanıt loglarına düşmez. Tarayıcı **doğrudan Anthropic'e istek atmaz**;
yalnız kendi `/api/v1/...` backend'ine gider.

## Prompt injection koruması

Sistem promptu sabittir; kullanıcı/firma verisi ayrı bir `json` bloğunda taşınır (talimat
değil). Girdi minimize edilir (UUID/`*By`/secret alanları elenir).

## Yapılandırılmış çıktı + doğrulama

Claude çıktısı Structured Outputs şemasıyla alınır; ardından backend sanitize + validate +
grounding katmanlarından geçer (skor/boyut tutarlılığı, limit, yasak alan/HTML/kontrol karakteri).

## XSS koruması

Frontend AI/kullanıcı metnini **yalnız `textContent`** ile DOM'a yazar; `innerHTML` /
`insertAdjacentHTML` / `document.write` / markdown kullanılmaz (AI rapor, düzenleme ve yazdırma
görünümlerinde). Kullanıcı düzenlemesi düz metindir; zararlı içerik backend güvenlik doğrulamasında
reddedilir.

## Rol / izin

`assessments.view` (görüntüle), `assessments.edit` (oluştur/düzenle), `assessments.manage`
(onayla). Frontend buton görünürlüğü kolaylıktır; **asıl savunma backend yetki kontrolüdür (403)**.

## CSRF / Rate limit / Session

Session-bağlı CSRF token'ı (unsafe metotlarda zorunlu), express-rate-limit (genel/auth/mutasyon
grupları), production'da PostgreSQL session store (connect-pg-simple), HttpOnly cookie.

## Audit

AI rapor üretim/düzenleme/onay ve durum geçişleri denetim kaydı üretir.

## Secret yönetimi

`.env` git tarafından yok sayılır (`.env` ve `.env.*` gitignore'da). `.env.example` yalnız
placeholder içerir. `npm run pilot:check` env'i **boolean** olarak denetler; değer yazdırmaz.

## Bilinen sınırlamalar (güvenlik bağlamı)

- Ticari production hardening (secret rotasyonu, WAF, gelişmiş oran sınırlama vb.) tamamlanmadı.
- Canlı Claude smoke normal test paketine dahil değildir; testler gerçek ağ çağrısı yapmaz.
- Gerçek tarayıcıda son bir güvenlik turu (console/network) pilot öncesi önerilir.
