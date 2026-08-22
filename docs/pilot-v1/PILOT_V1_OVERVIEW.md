# KPY Intelligence — Pilot v1 Genel Bakış

**Sürüm:** 0.1.0-pilot · **Aşama:** pilot-v1

## Ürün amacı

KPY Intelligence, firmaların kurumsal performans olgunluğunu KPY_DEFAULT değerlendirme
şablonu (8 boyut / 40 kriter) üzerinden ölçer; Claude (Anthropic) ile **karar destek**
amaçlı yapılandırılmış bir rapor üretir; bu raporu yetkili bir uzmanın düzenleyip
onaylamasını sağlar ve tüm sürümleri denetlenebilir biçimde saklar.

## Temel özellikler

- Kullanıcı ve rol yönetimi (viewer / field_expert / admin)
- Firma, ziyaret ve değerlendirme (assessment) yönetimi
- 8 boyut / 40 kriter skorlama, genel skor ve olgunluk seviyesi
- Aynı şablonla kıyaslama ve önceki değerlendirme karşılaştırması
- Claude ile yapılandırılmış AI raporu (sanitize / validation / grounding / security)
- AI rapor versiyonlama, uzman düzenlemesi, orijinal Claude çıktısını koruma
- İnsan uzman onayı, approved / superseded akışı, audit log
- Responsive AI rapor ekranı ve yazdırılabilir A4 rapor + tarayıcıdan PDF

## Claude'un rolü

Claude, değerlendirme skorlarını ve mevcut kıyaslama verilerini kullanarak **taslak** bir
karar-destek raporu üretir. Çıktı şema/limit/grounding/güvenlik katmanlarından geçer.
Claude **nihai karar verici değildir**.

## İnsan uzman rolü

Yetkili uzman raporu inceler, gerektiğinde düzenler (skor ve boyut bilgileri değiştirilemez)
ve onaylar. Onay sonrası rapor değişmez (immutable) hâle gelir.

## Veri akışı

Firma → Ziyaret → Değerlendirme → Skorlar → Özet → (güvenli, minimize) girdi → Claude →
yapılandırılmış çıktı → sanitize/validate/grounding → sürümlü rapor → uzman düzenleme/onay →
approved/superseded → yazdırılabilir PDF.

## Yetki rolleri

- **viewer:** görüntüler; oluşturma/düzenleme/onay yok
- **field_expert:** rapor oluşturur ve review raporunu düzenler; onaylayamaz
- **admin:** oluşturur, düzenler ve onaylar

## Audit ve versiyonlama

Her AI rapor sürümü ve durum geçişi denetim kaydı (audit) üretir; sürümler korunur;
onaylanan bir raporun yerini yeni onaylı sürüm alırsa eski sürüm `superseded` olur.

## PDF çıktısı

Seçili rapor ayrı bir A4 belge görünümünde açılır; tarayıcının Yazdır → PDF akışıyla
kaydedilir (server-side PDF yoktur).

## Pilot kapsamı

Uçtan uca akış (oluştur → görüntüle → düzenle → onayla → sürüm → PDF) + sentetik demo verisi.

## Kapsam dışı (pilot v1)

Server-side PDF, Word/e-posta/e-imza, sektör benchmark / percentile, RAG, yeni AI sağlayıcı,
rapor öğesi ekleme/silme, ticari production hardening.
