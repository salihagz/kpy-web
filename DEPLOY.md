# KPY Intelligence — Paylaşılabilir Demo Deploy Rehberi (Render)

Bu rehber, uygulamayı **kalıcı bir public link** olarak yayına almanı sağlar; böylece
başka biri (senin bilgisayarın kapalıyken) girip kullanabilir ve sunabilir.

> **Gizlilik:** Public URL tam gizli değildir; asıl koruma uygulamanın **girişidir**.
> Demo parolalarını yalnız güvendiğin kişilerle paylaş. `robots.txt` arama motorlarını
> engeller. İstersen linki paylaştıktan sonra parolaları değiştir.

> **AI/maliyet:** Bu kurulum `AI_PROVIDER=mock` ile gelir → host'ta gerçek Anthropic
> anahtarı YOKTUR, tanımadığın kullanıcılar canlı çağrı (maliyet) tetikleyemez.
> Aşağıdaki **Seçenek B** ile gerçek (canlı üretilmiş) raporları — sektör bölümü dahil —
> veritabanına taşırsın; yine de host mock kalır, ek maliyet olmaz.

---

## 1) Kodu GitHub'a gönder (bir kez)

Render, GitHub deposundan deploy eder.

```bash
# GitHub'da boş bir repo aç (ör. kpy-web). Sonra:
git remote add origin https://github.com/<KULLANICI>/<REPO>.git
git branch -M main
git push -u origin main
```

> `.env`, `memory/`, `scratchpad/` zaten `.gitignore`'da — gizli anahtar gitmez.

## 2) Render'da Blueprint ile deploy

1. https://render.com → GitHub ile giriş yap.
2. **New +** → **Blueprint** → depoyu seç. Render `render.yaml`'i okur:
   web servisi **kpy-web** + PostgreSQL **kpy-db** oluşturur, env değişkenlerini kurar.
3. **Apply** → ilk deploy başlar. Bitince URL: `https://kpy-web-XXXX.onrender.com`.

## 3) Veritabanını doldur

Deploy sonrası DB boştur. İki seçenek:

### Seçenek A — Sıfırdan seed (mock raporlar; sektör bölümü GÖRÜNMEZ)
Render → **kpy-web** servisi → **Shell** sekmesi:
```bash
npm run migrate
npm run demo:prepare-portfolio
npm run demo:prepare-kpy-pilot
```
Kokpit, portal, radar, emsal, PDF çalışır; AI raporları mock (sektör bölümü yok).

### Seçenek B — Mevcut demoyu taşı (GERÇEK raporlar + sektör bölümü) — ÖNERİLEN
Yerelde bu repo klasöründe demo dump'ı üret:
```bash
# Windows PowerShell / Git Bash (pg_dump PostgreSQL ile gelir):
pg_dump "%DATABASE_URL%" --no-owner --no-privileges --clean --if-exists > demo-seed.sql
```
> `DATABASE_URL` yerel `.env`'indeki değer. Bu dosyada gizli anahtar YOKTUR
> (yalnız şema + demo veri + hash'li parolalar + gerçek rapor metinleri).

Sonra Render Postgres'e yükle (Render → **kpy-db** → **Connect** → "External Connection"
string'ini al):
```bash
psql "<RENDER_EXTERNAL_DATABASE_URL>" -f demo-seed.sql
```
Artık kokpit + portalda **gerçek AI raporları ve tıklanabilir sektör kaynakları** görünür;
host mock kaldığı için ek maliyet yoktur.

## 4) Hand-off (karşı tarafa vereceklerin)

- **Link:** `https://kpy-web-XXXX.onrender.com`
- **Yönetici girişi:** `t-era_center1` / `KpyDemo!2026`
- **Firma girişi:** `firma_anadolu` / `FirmaPortal!2026`
- **Uyarı:** AI mock modda. "Rapor Üret" / "Uzman Analizi" tekrar çalıştırılırsa
  mevcut gerçek rapor mock ile değişir → sunumdan önce **yeniden üretme**.

## Notlar / Kısıtlar
- **Render ücretsiz katman:** servis ~15 dk boştaysa uyur; ilk istek ~30-60 sn "soğuk açılış"
  yaşatır. Sunumdan birkaç dk önce linki bir aç (ısınsın). Ücretsiz Postgres ~30 gün sonra
  dolar; kalıcı istersen ücretli katmana geç.
- **Canlı AI göstermek istersen** (opsiyonel): Render env'de `AI_PROVIDER=anthropic`,
  `AI_API_KEY=<gizli>`, `AI_MODEL=claude-sonnet-5`, `AI_REPORT_MAX_OUTPUT_TOKENS=16000`,
  `AI_SECTOR_RESEARCH=true` ekle. Anahtarı **yalnız Render'ın gizli env alanına** koy,
  koda/gite ASLA yazma. (Maliyet: giriş yapan herkes canlı çağrı tetikleyebilir.)
