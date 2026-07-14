# WEB-08D — Skor Hesaplama, Assessment Summary ve Olgunluk Seviyesi Motoru (Sonuç Raporu)

Tarih: 2026-07-10
Aşama: WEB-08D — Assessment skor hesaplama motoru + `assessment_summary` üretimi +
maturity level eşleme
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

WEB-08C'de tohumlanan KPY_DEFAULT şablonu (8 boyut / 40 kriter, Likert 1–5) üzerine,
kriter skorlarını 0–100'e normalize eden, boyut ve genel (overall) skorları ağırlıklı
ortalama ile hesaplayan, olgunluk seviyesi (maturity) eşleyen ve sonucu
`assessment_summary` tablosuna **idempotent (duplicate üretmeyen)** biçimde yazan bir
hesaplama motoru eklendi. UI, grafik, PDF, AI yorum ve dashboard entegrasyonu bilinçli
olarak **kapsam dışı** tutuldu.

- Yeni kaynak dosyası: **1** → `apps/api/src/services/assessment-calculation.service.js`
- Değişen dosya: `routes/assessments.routes.js` (2 yeni endpoint), `package.json` (2 script)
- Yeni izin **yok** — mevcut `assessments.view` / `assessments.edit` yeniden kullanıldı
- Yeni migration **yok** — mevcut `assessment_summary` tablosu (WEB-08A) kullanıldı
- Yeni test: **65** (calculation service 45, summary api 20)
- Toplam: **955/955** test geçiyor (eski 890 korundu)
- Public şema: **kirlenmedi** (tüm testler izole `test_*` şemalarında)

## 2. Masaüstü Skor Mantığı Analizi

Masaüstü kaynağı (yalnız okundu, değiştirilmedi):
`src/renderer/assets/assets/js/engines/scoring.js` + `core/constants.js`.

| Konu | Masaüstü | Web (WEB-08D) |
|------|----------|----------------|
| Likert→100 | `(likert-1)*25` clamp 0–100 (1→0 … 5→100) | Genelleştirilmiş `((n-min)/(max-min))*100` clamp 0–100. KPY_DEFAULT (min=1,max=5) için **birebir aynı** sonuç |
| Boyut skoru | Soruların **basit ortalaması** (eşit ağırlık) | Kriterlerin **ağırlıklı ortalaması** (Σ norm·w / Σ w); KPY_DEFAULT'ta tüm kriter weight=1 → **basit ortalamaya eşdeğer** |
| Eksik cevap | **0 sayılır** (`entry ? … : 0`) | **Hesaba dahil edilmez** (spec kararı — §7) |
| Genel skor | Σ(dimScore·dim.weight); eksik boyut 0 | Yalnız skorlanmış boyutların ağırlıkları üzerinden **yeniden normalize** (§5) |
| Maturity | **4 seviye** (0–39 / 40–59 / 60–79 / 80–100) | **5 seviye** İngilizce (initial/developing/managed/optimized/leading), farklı eşikler (§6) |

**Önemli fark (bilinçli, spec gereği):** Masaüstü eksik cevabı 0 sayar; web eksik
kriteri/boyutu hesaptan çıkarır ve kalan ağırlıklar üzerinden yeniden normalize eder.
Bu, kısmen doldurulmuş değerlendirmelerin yapay olarak düşük skorlanmasını engeller.

## 3. Skor Normalizasyon Kararı

```text
normalized_score = ((numeric_score - min_score) / (max_score - min_score)) * 100
```

- Kriterin **kendi** `min_score`/`max_score` alanları kullanılır (hardcode değil).
- Sonuç `Math.max(0, Math.min(100, …))` ile 0–100'e clamp'lenir.
- `numeric_score` null/undefined → hesaba dahil edilmez.
- `text_value` ve `boolean_value` skora **girmez** (yalnız `score_type=scale/numeric`
  ve `numeric_score` dolu kriterler).
- `min_score >= max_score` (bozuk kriter) → `normalizeScore` **null** döner
  (division-by-zero güvenli); o kriter hesaptan çıkar.

KPY_DEFAULT için doğrulanan tablo: 1→0, 2→25, 3→50, 4→75, 5→100.

## 4. Boyut Skoru Kararı

```text
dimension_score = Σ(normalized_score · criterion_weight) / Σ(criterion_weight)
```

- Yalnız **aktif** kriterler (`c.is_active = true`) JOIN'e girer.
- Yalnız **skorlanmış** kriterler (numeric_score dolu + normalize edilebilir) payda/paya
  katılır.
- **Pasif dimension** (`d.is_active = false`) hesaba hiç girmez.
- Boyutta hiç skor yoksa `dimension_score = null` (yine de summary satırı üretilir).
- Response metadata (tabloya yazılmaz, canlı hesaplanır):
  `scoredCriteriaCount`, `totalCriteriaCount`, `completionRatio`.

## 5. Genel Skor Kararı

```text
overall_score = Σ(dimension_score · dimension_weight) / Σ(dimension_weight of scored dimensions)
```

- Yalnız **skoru olan** boyutlar dahil.
- Eksik boyutlar genel skoru bozmaz; ağırlık **kalan skorlanmış boyutlar** üzerinden
  yeniden normalize edilir.
- Hiç skorlanmış boyut yoksa `overall_score = null`.
- Response metadata: `scoredDimensionsCount`, `totalDimensionsCount`, `completionRatio`.

## 6. Maturity Level Eşikleri

```text
overall_score = null       → null
0    <= score < 20         → initial
20   <= score < 40         → developing
40   <= score < 60         → managed
60   <= score < 80         → optimized
80   <= score <= 100       → leading
```

Boundary testleri: 0, 19.99, 20, 39.99, 40, 59.99, 60, 79.99, 80, 100 (test 8–18).
`assessment.constants.js` MATURITY_LEVELS ve migration CHECK ile birebir uyumlu.

## 7. Eksik Skorların Ele Alınışı

| Durum | Davranış |
|-------|----------|
| Kriter cevaplanmamış | Boyut skoruna katılmaz; `scoredCriteriaCount` artmaz |
| Boyutta hiç skor yok | `dimension_score = null`, summary satırı yine üretilir |
| Hiçbir boyut skorlanmamış | `overall_score = null`, `maturity_level = null` |
| Kısmen dolu değerlendirme | `completionRatio` (< 1) response'ta döner; skor kalan üzerinden normalize |
| Bozuk kriter (min≥max) | Normalize null → kriter çıkarılır (skoru bozmaz) |

## 8. API Endpointleri

Mevcut `createAssessmentsRouter` içine eklendi (ayrı dosya değil — aynı kaynak
altında tutarlı):

| Endpoint | İzin | Açıklama |
|----------|------|----------|
| `POST /api/v1/assessments/:id/calculate-summary` | `assessments.edit` | Hesaplar, `assessment_summary`'yi atomik yeniden yazar, audit + `data` döner |
| `GET /api/v1/assessments/:id/summary` | `assessments.view` | Kayıtlı özet (skor/maturity snapshot) + **canlı** coverage metadata; hesap yoksa `calculated:false` |

Response `{ ok, success, data }` formatında; `data` → `assessmentId`, `overall{…}`,
`dimensions[]`, `calculatedAt`, `calculatedBy`.

## 9. Permission Kararları

Yeni izin **eklenmedi** (gereksiz). WEB-08B'deki mevcut izinler yeniden kullanıldı:

| Rol | GET summary (`assessments.view`) | POST calculate (`assessments.edit`) |
|-----|:-:|:-:|
| admin | ✅ | ✅ |
| field_expert | ✅ | ✅ |
| viewer | ✅ | — (403) |

**Gerekçe:** Özet üretimi bir oturumun türev verisidir; şablon yönetimi (`assessments.manage`)
değildir. Skoru girebilen (`edit`) kullanıcı özeti de hesaplayabilmelidir; viewer okur
ama hesaplayamaz.

## 10. Audit Entegrasyonu

| Action | Ne zaman | Details |
|--------|----------|---------|
| `ASSESSMENT_SUMMARY_CALCULATED` | Başarılı hesaplama COMMIT'inden önce | overallScore, maturityLevel, scoredDimensionsCount, totalDimensionsCount |

Yazma tek transaction içinde: `DELETE` eski summary → `INSERT` overall + boyut satırları
→ audit → `COMMIT`. Hata → `ROLLBACK` (önceki summary korunur; test 39).

## 11. Test Sonuçları

| Komut | Sonuç |
|-------|-------|
| `npm run test:assessment-calculation` | **45/45** ✅ |
| `npm run test:assessment-summary-api` | **20/20** ✅ |
| `npm test` (tümü) | **955/955** ✅ (eski 890 + yeni 65) |

Kapsam: normalizeScore (1→0…5→100, genel formül, min=max güvenli null, aralık dışı);
maturity 10 boundary; assessment yok 404; archived calculate 409; draft/in_progress/
completed/approved hesaplanabilir; tek/çok boyut; dimension weight; criterion weight;
eksik kriter dışlanır; eksik boyut yeniden normalize; hiç skor → null; pasif criteria/
dimension dışlanır; summary upsert duplicate üretmez; calculated_by actor; calculated_at
ilerler; audit yazılır; rollback korur; get summary (viewer + calculated:false); API:
401/403/CSRF-yok-403/doğru-CSRF/viewer-403/field_expert/admin; geçersiz UUID 400;
archived summary okunabilir; stack-trace/DATABASE_URL/SESSION_SECRET/password_hash
sızmaz; uçtan uca regresyon (WEB-08B+08D); recalculate satır sayısı sabit.

## 12. Public Veritabanı Durumu

Tüm yeni testler izole `test_*` şemalarında çalışır ve sonunda DROP edilir. Test 44
(`public.assessment_summary izolasyon`) ve API test 15 doğrudan `public` şemasının
**değişmediğini** doğrular. Public `assessment_summary` **0 kayıt** korunur.

## 13. Bilinen Sınırlar

- **Coverage tabloya yazılmaz:** `scoredCriteriaCount/totalCriteriaCount/completionRatio`
  yalnız response'ta hesaplanır (kolon yok → migration yazılmadı — spec kararı).
- **Self/validated ayrımı yok:** Masaüstü `s`/`v` (öz-beyan / doğrulanmış) ikili skorunu
  web tek `numeric_score` alanına indirger; gap analizi bu aşamada yok.
- **Kriter ağırlığı eşit (1.0):** KPY_DEFAULT'ta soru bazlı ağırlık yok; motor genel
  ağırlıklı formülü destekler ama şu an tüm ağırlıklar eşit.
- **Yeniden hesaplama manuel:** Skor upsert'te otomatik tetiklenmez; `calculate-summary`
  açık çağrı gerektirir (canlı coverage GET summary'de yine güncel gösterilir).
- UI / grafik / PDF / dashboard yok (sonraki aşamalar).

## 14. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Skor normalizasyon helper'ı çalışıyor | ✅ (`normalizeScore`) |
| Maturity level eşleme çalışıyor | ✅ (`mapScoreToMaturityLevel`, 10 boundary) |
| Assessment summary hesaplanıyor | ✅ |
| Dimension summary kayıtları üretiliyor | ✅ |
| Overall summary kaydı üretiliyor (dimension_id NULL) | ✅ |
| Summary upsert duplicate üretmiyor | ✅ (DELETE+INSERT, test 35, api 20) |
| Eksik skorlar güvenli ele alınıyor | ✅ (§7) |
| Pasif criteria/dimension dahil edilmiyor | ✅ (test 32, 33) |
| Audit yazılıyor | ✅ (`ASSESSMENT_SUMMARY_CALCULATED`) |
| GET summary endpoint çalışıyor | ✅ |
| POST calculate-summary endpoint çalışıyor | ✅ |
| Permission ve CSRF korunuyor | ✅ (viewer 403, CSRF-yok 403) |
| Yeni testler geçiyor (65 ≥ 65) | ✅ |
| Eski 890 test geçiyor | ✅ (955/955) |
| Public schema kirlenmiyor | ✅ |
| WEB_08D_RESULT.md oluşturuldu | ✅ |
| WEB_STATUS.md ve WEB_PLAN.md güncellendi | ✅ |

## 15. Sonraki Görev

**WEB-08E:** Visits/Assessments frontend repository ve temel UI hazırlığı — ziyaret ve
değerlendirme listelerini, oturum detayını ve skor girişini SPA'ya bağlama; hesaplanan
`assessment_summary`'yi (skor/maturity/coverage) okuma arayüzü.
