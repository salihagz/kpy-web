# KPY Intelligence — Pilot v1 Kabul Tablosu

**Otomatik test durumu** ile **manuel kontrol durumu** ayrı sütunlardır. Manuel kontrol yalnız
gerçek tarayıcıda yapıldıysa işaretlenir; otomatik testler manuel kontrol yerine geçmez.

Manuel durumları: `PASS` / `FAIL` / `NOT TESTED` / `N/A`.

| # | Özellik | Durum | Test kanıtı | Manuel kontrol | Not |
|---|---------|-------|-------------|----------------|-----|
| 1 | Kullanıcı/rol yönetimi | ✅ | users.service/api/security testleri | NOT TESTED | — |
| 2 | Firma yönetimi | ✅ | company.service/api/security | NOT TESTED | — |
| 3 | Ziyaret + assessment | ✅ | visit/assessment service/api | NOT TESTED | — |
| 4 | Skor + olgunluk + kıyaslama | ✅ | assessment-calculation / comparison | NOT TESTED | — |
| 5 | Anthropic provider + prompt + structured output | ✅ | anthropic-provider / kpy-report-prompt / schema | NOT TESTED (canlı) | Canlı smoke ayrı; testler mock |
| 6 | Sanitize / validate / grounding / security | ✅ | ai-report-validation / quality-evaluator | N/A | — |
| 7 | AI rapor versiyonlama / servis / endpoint | ✅ | ai-report-service / ai-report-api | NOT TESTED | — |
| 8 | AI rapor oluşturma/görüntüleme/versiyon UI | ✅ | assessment-ai-report-view / browser-qa | NOT TESTED | Gerçek Chrome turu önerilir |
| 9 | Düzenleme + orijinal koruma | ✅ | assessment-ai-report-edit-approve | NOT TESTED | — |
| 10 | İnsan onayı + approved/superseded | ✅ | edit-approve view + ai-report-service | NOT TESTED | — |
| 11 | Yazdırılabilir A4 rapor + PDF | ✅ | print-view / print-css (window.print mock) | NOT TESTED | Gerçek print/PDF turu gerekli |
| 12 | Generate uzun timeout | ✅ | ai-report-generate-timeout | N/A | — |
| 13 | Sentetik demo scripti | ✅ | ai-report-demo-preparation (DB-gated) | NOT TESTED | `demo:prepare-ai-report` |
| 14 | Secret/güvenlik izolasyonu | ✅ | pilot-final-security | NOT TESTED | Gerçek Chrome console/network önerilir |
| 15 | Pilot readiness check | ✅ | pilot-readiness | PASS (`npm run pilot:check`) | Ortama göre READY/CONDITIONAL |

> Manuel kontrol turu için `docs/pilot-v1/PILOT_V1_MANUAL_BROWSER_QA.md` kullanılmalıdır. Tabloyu
> yalnız gerçek tarayıcıda doğrulanan maddeler için güncelleyin; otomatik testi manuel PASS saymayın.
