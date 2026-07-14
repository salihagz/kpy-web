# WEB_05B_RESULT — Company Service, Audit Service ve Companies Endpoint'leri

Aşama: WEB-05B  
Tarih: 2026-07-03  
Durum: ✅ Tamamlandı

---

## 1. Genel Sonuç

Masaüstü `company-service.js` (SQLite) PostgreSQL ve Express mimarisine taşındı. Merkezi audit service, firma validasyonu, firma service ve 6 company endpoint'i oluşturuldu. 105 yeni test yazıldı. Toplam test sayısı 305 → 410. Masaüstü proje değiştirilmedi. Public şema temiz kaldı.

---

## 2. İncelenen Masaüstü Kaynakları

| Dosya | Amaç |
|-------|------|
| `src/services/company-service.js` | Firma CRUD mantığı, audit yazımı, validasyon yardımcıları |
| `docs/API_CONTRACT.md` | Endpoint URL, HTTP metotları, izin gereksinimleri |
| `apps/api/src/auth/permissions.js` | Rol-izin haritası (companies.view, companies.manage, companies.archive) |

**Masaüstü gözlemleri:**
- `companyCode` UPDATE'te değiştirilebilir (readonly değil) — web versiyonunda korundu.
- Archive: zaten arşivliyse `{ ok: true, alreadyArchived: true }` — idempotent.
- Restore: zaten aktifse `{ ok: true, alreadyActive: true }` — idempotent.
- Sıralama: `ORDER BY company_name ASC` — web versiyonunda `company_name ASC, company_code ASC` (deterministik).
- Audit: SQLite'da hata yutulur (`catch(() => {})`); web versiyonunda transaction içinde audit başarısız olursa işlem rollback olur.

---

## 3. Oluşturulan Dosyalar

### Yeni Dosyalar

| Dosya | Açıklama |
|-------|----------|
| `apps/api/src/validation/companies.validation.js` | normalizeCompanyCode, validateCreateCompany, validateUpdateCompany, validateCompanyFilters |
| `apps/api/src/services/audit.service.js` | writeAuditLog (executor: client veya pool) |
| `apps/api/src/services/company.service.js` | 6 servis fonksiyonu |
| `apps/api/src/routes/companies.routes.js` | `createCompaniesRouter(pool)` — 6 endpoint |
| `apps/api/tests/company.service.test.js` | 54 test (validation + servis) |
| `apps/api/tests/companies.api.test.js` | 37 test (HTTP entegrasyon) |
| `apps/api/tests/companies.security.test.js` | 14 test (güvenlik, audit, race condition) |

### Güncellenen Dosyalar

| Dosya | Değişiklik |
|-------|-----------|
| `apps/api/src/app.js` | `companiesRouter` injection eklendi |
| `package.json` | 3 yeni test scripti (test:company-service, test:companies-api, test:companies-security) |
| `WEB_05A_RESULT.md` | Kabul kriterlerinde "7 company index" → "6 company index" düzeltmesi |
| `WEB_STATUS.md` | WEB-05B tamamlandı, 410/410 test |
| `WEB_PLAN.md` | WEB-05B tamamlandı, WEB-06A planlandı |

---

## 4. Permission Modeli

| Rol | `companies.view` | `companies.manage` | `companies.archive` |
|-----|:----:|:----:|:----:|
| admin | ✅ | ✅ | ✅ |
| field_expert | ✅ | ✅ | ❌ |
| viewer | ✅ | ❌ | ❌ |

Middleware zinciri her endpoint için: `requireAuth → requirePasswordChanged → requirePermission(...) → handler`

Servis katmanı da `hasPermission(actor.role, ...)` ile izni doğrular.

---

## 5. Company Validation

```javascript
normalizeCompanyCode(value)
// trim().toUpperCase() → /^[A-Z0-9_-]{2,30}$/ testi → null veya normalize edilmiş kod

validateCompanyId(value)
// UUID regex testi → hata mesajı veya null

validateCreateCompany(input)
// Tüm zorunlu alanlar + opsiyonel alanlar → hata dizisi

validateUpdateCompany(input)
// Yalnızca girilen alanlar doğrulanır (kısmi güncelleme) → hata dizisi

validateCompanyFilters(query)
// search, sector, ownershipType, includeArchived (strict boolean), limit, offset → { errors, filters }
```

**Önemli kararlar:**
- `employeeCount`: integer ZORUNLU, `"100"` string reddedilir
- `website`: `new URL()` ile doğrulama, yalnızca `http:` ve `https:` protokolü
- `includeArchived`: yalnızca `"true"` veya `"false"` string değerleri kabul edilir
- `ownershipType` boş ise default `'private'`
- `country` boş ise default `'Türkiye'`
- `subSector`, `city`, `website`, `notes`: boş string → NULL

---

## 6. Audit Service

```javascript
// apps/api/src/services/audit.service.js

async function writeAuditLog(executor, { actorUserId, action, entityType, entityId, details }) {
  // executor: transaction içinde pg.Client, dışında pool
  // details: JSON.stringify ile safeJsonReplacer'dan geçirilir
  // Hassas key'ler (password, hash, salt, token, secret, cookie, session) → '[REDACTED]'
  // Circular reference → { error: 'details_serialization_failed' }
}
```

**Desteklenen olaylar:**
- `COMPANY_CREATED`
- `COMPANY_UPDATED`
- `COMPANY_ARCHIVED`
- `COMPANY_RESTORED`
- `COMPANY_ACCESS_DENIED` (gelecekte kullanılabilir)

---

## 7. Company Service

```javascript
listCompanies(filters, actor, pool)    // Sayfalı liste, ILIKE arama, filtreler
getCompany(companyId, actor, pool)     // Tekil detay, arşiv erişimi rol bazlı
createCompany(input, actor, pool)      // Transaction: INSERT + audit
updateCompany(companyId, input, actor, pool)  // Transaction: SELECT FOR UPDATE + UPDATE + audit
archiveCompany(companyId, actor, pool) // Transaction: SELECT FOR UPDATE + UPDATE + audit
restoreCompany(companyId, actor, pool) // Transaction: SELECT FOR UPDATE + UPDATE + audit
```

---

## 8. Firma Listeleme

- Varsayılan: `is_archived = false` filtresi
- Admin `includeArchived=true` ile arşivli firmayı görebilir
- Viewer ve field_expert `includeArchived=true` ile arşivli firma göremez
- Arama: `company_code ILIKE $N OR company_name ILIKE $N`
- Sektör filtresi: tam eşleşme
- Sahiplik tipi filtresi
- Sıralama: `ORDER BY company_name ASC, company_code ASC`
- Pagination: limit (max 200, default 50) + offset

---

## 9. Firma Detayı

- UUID doğrulaması route seviyesinde
- Arşivli firmaya non-admin erişim → 404 (güvenlik — arşiv varlığını sızdırmaz)
- Admin arşivli firmaya erişebilir
- mapCompany ile sadece iş alanları döner

---

## 10. Firma Oluşturma

- `companies.manage` izni gerekli
- Validation → kod normalize → INSERT (companies) + INSERT (audit_logs) tek transaction
- Duplicate code (case-insensitive): `23505` → 409
- `created_by = updated_by = actor.id`
- `is_archived = false`
- Response: `{ ok: true, id: uuid }` — 201
- Transaction başarısız olursa her iki INSERT rollback olur

---

## 11. Firma Güncelleme

- `PUT /api/v1/companies/:id` (API contract'a uygun — PATCH değil)
- Kısmi güncelleme: yalnızca gönderilen alanlar değişir
- Boş body → 400
- `SELECT ... FOR UPDATE` ile satır kilitleme
- Company code değiştirilebilir (desktop servisi de destekliyor)
- `updated_by = actor.id`, `updated_at = CURRENT_TIMESTAMP`
- Audit details: `{ companyCode: eskiKod, changedFields: [sütunlar] }`

---

## 12. Arşivleme

- `companies.archive` izni (yalnızca admin)
- `SELECT FOR UPDATE` ile race condition önlemi
- Zaten arşivliyse: `{ ok: true, alreadyArchived: true }` — idempotent
- Güncelleme: `is_archived = true`, `archived_by = actor.id`, `archived_at = NOW()`, `updated_by = actor.id`
- Transaction: UPDATE + audit

---

## 13. Geri Alma

- `companies.archive` izni (yalnızca admin)
- `SELECT FOR UPDATE` ile race condition önlemi
- Zaten aktifse: `{ ok: true, alreadyActive: true }` — idempotent
- Güncelleme: `is_archived = false`, `archived_by = NULL`, `archived_at = NULL`, `updated_by = actor.id`
- Transaction: UPDATE + audit

---

## 14. Transaction ve Race-Condition Yönetimi

| İşlem | Kilit | Davranış |
|-------|-------|---------|
| createCompany | — | INSERT tek transaction |
| updateCompany | `SELECT FOR UPDATE` | Satır kilitleme |
| archiveCompany | `SELECT FOR UPDATE` | İdempotent; 2 eş zamanlı istek → biri `alreadyArchived` alır |
| restoreCompany | `SELECT FOR UPDATE` | İdempotent; 2 eş zamanlı istek → biri `alreadyActive` alır |

---

## 15. Audit Kayıtları

| Olay | Detaylar |
|------|---------|
| `COMPANY_CREATED` | `{ companyCode }` |
| `COMPANY_UPDATED` | `{ companyCode: eskiKod, changedFields: [...] }` |
| `COMPANY_ARCHIVED` | `{ companyCode }` |
| `COMPANY_RESTORED` | `{ companyCode }` |

Audit log password, hash, salt, cookie, session bilgisi içermez.

---

## 16. Endpoint'ler

| Method | Path | İzin | Durum |
|--------|------|------|-------|
| GET | `/api/v1/companies` | `companies.view` | ✅ |
| GET | `/api/v1/companies/:id` | `companies.view` | ✅ |
| POST | `/api/v1/companies` | `companies.manage` | ✅ |
| PUT | `/api/v1/companies/:id` | `companies.manage` | ✅ |
| POST | `/api/v1/companies/:id/archive` | `companies.archive` | ✅ |
| POST | `/api/v1/companies/:id/restore` | `companies.archive` | ✅ |

**Not:** API contract'ta 6 endpoint var (IPC→HTTP tablosunda 6 companies satırı). "8 endpoint" ifadesi API contract'a dahil olmayan ziyaret/değerlendirme endpoint'lerini kastetmektedir — bu aşamada kapsam dışı.

---

## 17. Test İzolasyonu

Her test suitinin benzersiz schema ön eki:
- `company.service.test.js` → `test_csr_*`
- `companies.api.test.js` → `test_cap_*`
- `companies.security.test.js` → `test_css_*`

Her test: schema oluştur → 4 migration uygula → test çalıştır → `DROP SCHEMA CASCADE`.

`npm test --test-concurrency=1` yaklaşımı korundu (advisory lock çakışmasını önler).

---

## 18. Test Sonuçları

```
tests 410 | pass 410 | fail 0 | skip 0
```

| Test Dosyası | Test Sayısı | Geçen |
|-------------|-------------|-------|
| health.test.js | 8 | 8 |
| database.test.js | 6 | 6 |
| migration.test.js | 16 | 16 |
| users-migration.test.js | 30 | 30 |
| auth.service.test.js | 31 | 31 |
| auth.api.test.js | 36 | 36 |
| auth.security.test.js | 18 | 18 |
| users.service.test.js | 35 | 35 |
| users.api.test.js | 40 | 40 |
| users.security.test.js | 15 | 15 |
| companies-migration.test.js | 70 | 70 |
| company.service.test.js | 54 | 54 |
| companies.api.test.js | 37 | 37 |
| companies.security.test.js | 14 | 14 |
| **Toplam** | **410** | **410** |

---

## 19. Gerçek Veritabanı Durumu

```sql
SELECT COUNT(*) FROM public.companies;    -- 0
SELECT COUNT(*) FROM public.audit_logs;   -- 0
```

Testler izole şemalar kullandı. Public şema kirlenmedi.

---

## 20. Güvenlik Kontrolü

| Kontrol | Durum |
|---------|-------|
| SQL injection: search parametreli sorgu | ✅ (test 267) |
| SQL injection: code validation reddediyor | ✅ (test 268) |
| DATABASE_URL response'a sızmıyor | ✅ (test 269) |
| SESSION_SECRET response'a sızmıyor | ✅ (test 270) |
| password_hash/salt response'a sızmıyor | ✅ (test 271) |
| PostgreSQL hata mesajı response'a sızmıyor | ✅ (test 272) |
| Audit log session ID içermiyor | ✅ (test 273) |
| Audit log password/hash/salt REDACTED | ✅ (test 274) |
| Audit serializasyon hatası gracefully | ✅ (test 275) |
| Pasif kullanıcı mevcut session erişemiyor | ✅ (test 276) |
| Race condition (eş zamanlı archive) | ✅ (test 277) |

---

## 21. Bilinen Sorunlar

Yok.

**SQLite → PostgreSQL farkı (audit):** Masaüstü audit hatalarını yutarken (`catch(() => {})`) web versiyonu audit başarısızlığında transaction'ı rollback eder. Bu **daha güvenli** bir tasarım tercihidir — audit kaydı olmayan bir işlem kabul edilemez.

---

## 22. Kabul Kriterleri

| Kriter | Durum |
|--------|-------|
| Masaüstü proje değiştirilmedi | ✅ |
| `004_companies.sql` değiştirilmedi | ✅ |
| Yeni runtime paketi kurulmadı | ✅ |
| Company validation oluşturuldu | ✅ |
| Audit service oluşturuldu | ✅ |
| Company service oluşturuldu | ✅ |
| Firma listeleme çalışıyor | ✅ (test 197-202, 230-237) |
| Firma detayı çalışıyor | ✅ (test 203-207, 238-242) |
| Firma oluşturma çalışıyor | ✅ (test 208-214, 243-250) |
| Firma güncelleme çalışıyor | ✅ (test 215-220, 251-257) |
| Firma arşivleme çalışıyor | ✅ (test 221-224, 258-262) |
| Firma geri alma çalışıyor | ✅ (test 225-228, 263-266) |
| Viewer yalnızca görüntüleyebiliyor | ✅ (test 209, 216, 222, 226, 245, 253, 260, 264) |
| Field expert oluşturma/güncelleme yapabiliyor | ✅ (test 244, 252) |
| Field expert arşivleyemiyor | ✅ (test 222, 259) |
| Admin tüm firma işlemlerini yapabiliyor | ✅ |
| Firma kodu normalize ediliyor (büyük harf) | ✅ (test 176, 210, 246) |
| Duplicate code 409 dönüyor | ✅ (test 211, 247) |
| Company code değişikliği izin veriliyor (desktop davranışı) | ✅ |
| PostgreSQL ILIKE araması çalışıyor | ✅ (test 201, 235) |
| Varsayılan listede arşivliler görünmüyor | ✅ (test 198, 233) |
| Arşivli kayıt görünürlüğü rol bazlı | ✅ (test 199-200, 206-207) |
| Create/update/archive/restore transaction içinde | ✅ |
| Audit kayıtları aynı transaction içinde yazılıyor | ✅ (test 212, 219, 224, 228) |
| Audit hatası ana işlemi rollback ediyor | ✅ (test 213) |
| Audit kayıtlarında hassas bilgi yok | ✅ (test 273-275) |
| PostgreSQL hata mesajları response'a sızmıyor | ✅ (test 272) |
| Testler izole PostgreSQL schema kullanıyor | ✅ |
| Public companies tablosu 0 kayıt kalıyor | ✅ (test 278) |
| Public audit_logs tablosu 0 kayıt kalıyor | ✅ (test 279) |
| Eski 305 test geçiyor | ✅ (410/410 toplam) |
| Yeni company testleri geçiyor | ✅ (105 yeni test) |
| WEB_05A_RESULT index sayısı düzeltildi (6, 7 değil) | ✅ |
| WEB_STATUS ve WEB_PLAN güncellendi | ✅ |
| WEB_05B_RESULT.md oluşturuldu | ✅ |
| Frontend, visits, assessments geliştirme yapılmadı | ✅ |

---

## 23. Sonraki Tek Görev

```
WEB-06A: Görünür web uygulaması kabuğunu, login ekranını
         ve frontend repository katmanını oluştur.
```
