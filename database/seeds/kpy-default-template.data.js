'use strict';

/**
 * kpy-default-template.data.js — KPY Varsayılan Değerlendirme Şablonu (SALT VERİ).
 *
 * MODEL: SOCAR Türkiye "Kurumsal ve Bireysel Performans Yönetimi (Benchmarking)"
 * anketinden türetilmiş 6 bölümlü olgunluk değerlendirme modeli (Kaizen/TEİAŞ, 05.06.2026).
 *   6 boyut = anketin 6 bölümü, 39 soru.
 *
 * HİBRİT SORU MODELİ:
 *   - 30 soru SKORLU kriterdir (bu dosya): değerlendiren 1–5 olgunluk (score_type='scale')
 *     veya evet/hayır (score_type='boolean', min=0/max=1) puanı verir.
 *   - 9 soru YALNIZ açık uçludur (kapanış/kültür/tarihsel) → kriter DEĞİL; açık uçlu sette.
 *   - HER 39 sorunun ayrıca bir açık uçlu eşleniği vardır (nitel gerekçe) →
 *     kpy-open-ended-questions.data.js. Skorlu soruların açıklaması "gerekçe"dir.
 *
 * Ağırlıklar: boyut ve kriter için eşit (1.0); skor motoru göreli ağırlıkla normalize eder.
 * Bu dosya DB/servis mantığı İÇERMEZ; seed script okur.
 */

// Skorlu kriter üretici kısayolları (tekrarı azaltmak için).
function scale(dim, code, name, question, rubric, order) {
  return {
    dimension_code: dim, criterion_code: code, criterion_name: name,
    question_text: question,
    description: rubric || '1: Yok/tanımsız · 2: Başlangıç · 3: Tanımlı · 4: Yönetilen · 5: Optimize/sistematik.',
    score_type: 'scale', min_score: 1, max_score: 5, weight: 1, is_required: true, display_order: order,
  };
}
function boolean(dim, code, name, question, order) {
  return {
    dimension_code: dim, criterion_code: code, criterion_name: name,
    question_text: question,
    description: 'Evet/Hayır. Evet = uygulama mevcut; Hayır = mevcut değil. Gerekçeyi açık uçlu alanda belirtiniz.',
    score_type: 'boolean', min_score: 0, max_score: 1, weight: 1, is_required: true, display_order: order,
  };
}

var DIMENSIONS = [
  { dimension_code: '1', dimension_name: 'Kurumsal Performans Yönetimi',
    description: 'Kurumsal hedeflerin belirlenmesi, stratejiyle hizalanması, yayılımı, göstergeler, izleme ve karar süreçlerinde kullanım.',
    display_order: 0, weight: 1 },
  { dimension_code: '2', dimension_name: 'Bireysel Performans Yönetimi',
    description: 'Bireysel hedefler, değerlendirme modeli, döngü, görüşmeler, yetkinlik boyutu, çoklu değerlendirici ve kalibrasyon.',
    display_order: 1, weight: 1 },
  { dimension_code: '3', dimension_name: 'Performans Sonuçlarının Yönetimi',
    description: 'Ödül/ücret ilişkisi, prim/bonus, yüksek ve düşük performans yönetimi, kariyer ve geri bildirim.',
    display_order: 2, weight: 1 },
  { dimension_code: '4', dimension_name: 'Sistem ve Yönetişim',
    description: 'Sürecin sahipliği, İK/iş birimi rolleri, politika/standartlar, dijital sistem, eğitim/iletişim ve değişim yönetimi.',
    display_order: 3, weight: 1 },
  { dimension_code: '5', dimension_name: 'Kültür ve Uygulama Deneyimi',
    description: 'Performans yönetiminin kültürdeki rolü, yönetici rolü, benimseme ve uygulama deneyimi.',
    display_order: 4, weight: 1 },
  { dimension_code: '6', dimension_name: 'Kapanış ve Genel Değerlendirme',
    description: 'Temel prensipler, kritik başarı faktörleri ve genel öneriler (yalnız nitel).',
    display_order: 5, weight: 1 },
];

// 30 SKORLU kriter (28 scale + 2 boolean). display_order boyut içinde sıralıdır.
var CRITERIA = [
  // ── 1. Kurumsal Performans Yönetimi (7 scale) ──
  scale('1', '1.1', 'Kurumsal hedef belirleme', 'Organizasyonda kurumsal performans hedefleri nasıl belirlenmektedir?',
    '1: Hedefler tanımsız/ad-hoc · 3: Belgeli ama kısmi · 5: Yönetim kurulu düzeyinde, bütçe/stratejiyle sistematik.', 0),
  scale('1', '1.2', 'Strateji–hedef bağlantısı', 'Stratejik plan ile performans hedefleri arasında nasıl bir ilişki kurulmaktadır?',
    '1: Bağ yok · 3: Kısmi bağ · 5: Balanced Scorecard vb. ile tam ve ölçülebilir bağ.', 1),
  scale('1', '1.3', 'Hedef yayılımı (cascading)', 'Kurumsal hedefler organizasyon geneline nasıl yayılmaktadır?',
    '1: Yayılım yok · 3: Bazı birimlere · 5: Tüm kademelere sistematik (top-down) kaskad.', 2),
  scale('1', '1.4', 'Gösterge yapısı', 'Kurumsal performans göstergeleri nasıl yapılandırılmaktadır?',
    '1: Gösterge tanımsız · 3: Temel KPI seti · 5: Kritik/dengeli KPI seti, sahiplik ve hedeflerle.', 3),
  scale('1', '1.5', 'İzleme ve raporlama sıklığı', 'Kurumsal performans ne sıklıkla izlenmekte ve raporlanmaktadır?',
    '1: Düzensiz · 3: Periyodik ama manuel · 5: Aylık izleme + düzenli üst yönetim raporlaması.', 4),
  scale('1', '1.6', 'Üst yönetim takibi', 'Üst yönetim kurumsal performansı hangi mekanizmalarla takip etmektedir?',
    '1: Yapısal takip yok · 3: Periyodik toplantı · 5: Gerçek zamanlı gösterge panelleri + komiteler.', 5),
  scale('1', '1.7', 'Kararlarda kullanım', 'Kurumsal performans sonuçları karar süreçlerinde nasıl kullanılmaktadır?',
    '1: Kullanılmıyor · 3: Kısmen · 5: Bütçe/yatırım/aksiyon kararlarında sistematik (KPI-KRI entegre).', 6),

  // ── 2. Bireysel Performans Yönetimi (7 scale + 1 boolean) ──
  scale('2', '2.1', 'Bireysel hedef belirleme', 'Çalışanlar için bireysel performans hedefleri nasıl belirlenmektedir?',
    '1: Tanımsız · 3: Amir inisiyatifi · 5: Görev tanımı + kurumsal hedef + mutabakatla, dijital.', 0),
  scale('2', '2.2', 'Kurumsal/birim hizalama', 'Hedefler belirlenirken kurumsal/birim hedefleriyle hizalama nasıl sağlanmaktadır?',
    '1: Hizalama yok · 3: Manuel/kısmi · 5: Sistemsel dikey hizalama (hedef onay akışı).', 1),
  scale('2', '2.3', 'Değerlendirme modeli bileşenleri', 'Bireysel performans değerlendirme modelinizin temel bileşenleri nelerdir?',
    '1: Tek boyutlu/belirsiz · 3: İş sonuçları ağırlıklı · 5: İş sonuçları + yetkinlik ağırlıklı denge.', 2),
  scale('2', '2.4', 'Değerlendirme döngüsü', 'Performans değerlendirme döngüsü ve periyodu nasıldır?',
    '1: Düzensiz · 3: Yıllık · 5: Yıllık + resmi yıl ortası gözden geçirme.', 3),
  scale('2', '2.5', 'Yönetici–çalışan görüşmeleri', 'Yönetici–çalışan performans görüşmeleri nasıl yapılandırılmaktadır?',
    '1: Yapısal görüşme yok · 3: Yıl sonu görüşmesi · 5: Somut veriye dayalı, çift yönlü, düzenli.', 4),
  scale('2', '2.6', 'Yetkinlik boyutu', 'Davranışsal/yetkinlik boyutu performans değerlendirmesine nasıl dahil edilmektedir?',
    '1: Dahil değil · 3: Genel değerlendirme · 5: Tanımlı yetkinlik modeli + davranış göstergeleri.', 5),
  boolean('2', '2.7', 'Çoklu değerlendirici (360°)', 'Çoklu değerlendirici (360° vb.) uygulaması bulunmakta mıdır?', 6),
  scale('2', '2.8', 'Kalibrasyon/tutarlılık', 'Değerlendirme sonuçlarının tutarlılığı nasıl sağlanmaktadır (kalibrasyon)?',
    '1: Kalibrasyon yok · 3: İnformal denge · 5: Norm eğrisi + kalibrasyon komiteleri.', 7),

  // ── 3. Performans Sonuçlarının Yönetimi (6 scale) ──
  scale('3', '3.1', 'Ödül/ücret ilişkisi', 'Performans sonuçları ödül veya ücret kararlarıyla nasıl ilişkilendirilmektedir?',
    '1: İlişki yok · 3: İnformal etki · 5: Skor → ücret artış matrisi, sistematik.', 0),
  scale('3', '3.2', 'Prim/bonus prensipleri', 'Prim/bonus yaklaşımınızın genel prensipleri nelerdir?',
    '1: Tanımsız · 3: Tek çarpan · 5: Şirket + bireysel + ESG çarpanları, liyakat odaklı.', 1),
  scale('3', '3.3', 'Yüksek performans yönetimi', 'Yüksek performanslı çalışanlar nasıl tanımlanmakta ve yönetilmektedir?',
    '1: Tanımlanmıyor · 3: İnformal takdir · 5: HiPo tanımı + yetenek havuzu + yedekleme.', 2),
  scale('3', '3.4', 'Düşük performans yaklaşımı', 'Düşük performanslı çalışanlar için nasıl bir yaklaşım uygulanmaktadır?',
    '1: Yaklaşım yok/ceza odaklı · 3: Uyarı · 5: Gelişim planı (PIP/IDP) + rotasyon, gelişim odaklı.', 3),
  scale('3', '3.5', 'Kariyer/gelişim etkisi', 'Performans sonuçları kariyer veya gelişim süreçlerini nasıl etkilemektedir?',
    '1: Etkisiz · 3: Kısmen · 5: Terfi/rotasyon için zorunlu ön koşul (eşik + geçmiş).', 4),
  scale('3', '3.6', 'Geri bildirimin gelişimde kullanımı', 'Performans geri bildirimi çalışan gelişiminde nasıl kullanılmaktadır?',
    '1: Kullanılmıyor · 3: Görüşmede sözlü · 5: IDP + eğitim ataması + boşluk analizi ile sistematik.', 5),

  // ── 4. Sistem ve Yönetişim (5 scale + 1 boolean; 4.6 yalnız açık uçlu) ──
  scale('4', '4.1', 'Sürecin sahipliği', 'Performans yönetimi sürecinin organizasyon içindeki sahipliği nasıldır?',
    '1: Belirsiz · 3: İK sahipliği · 5: İK metodoloji sahibi + hat yöneticisi saha sahibi (net).', 0),
  scale('4', '4.2', 'İK–iş birimi rol paylaşımı', 'İK ve iş birimleri arasındaki rol paylaşımı nasıl tanımlanmıştır?',
    '1: Tanımsız · 3: Kısmi · 5: HRBP (İK iş ortaklığı) modeliyle net roller.', 1),
  scale('4', '4.3', 'Politika ve standartlar', 'Performans yönetimi politikaları ve standartları nasıl oluşturulmaktadır?',
    '1: Yazılı yok · 3: Kısmi · 5: Global vizyon + yerel + best practice sentezi, onaylı.', 2),
  boolean('4', '4.4', 'Dijital sistem kullanımı', 'Performans yönetiminde dijital sistem veya araçlar kullanılmakta mıdır?', 3),
  scale('4', '4.5', 'Eğitim ve iletişim', 'Sistem kullanıcılarına yönelik eğitim ve iletişim nasıl yürütülmektedir?',
    '1: Yok · 3: Ara sıra · 5: Her aşamada webinar/rehber + yönetici tazeleme eğitimleri.', 4),
  scale('4', '4.7', 'Değişimde organizasyonel uyum', 'Değişim sürecinde organizasyonel uyum nasıl sağlanmaktadır?',
    '1: Planlı değişim yönetimi yok · 3: Kısmi · 5: HRBP liderliği + yoğun iletişim/eğitim seferberliği.', 5),

  // ── 5. Kültür ve Uygulama Deneyimi (3 scale; 5.4–5.7 yalnız açık uçlu) ──
  scale('5', '5.1', 'Kültürdeki rol', 'Performans yönetimi organizasyon kültürünüzde nasıl bir rol oynamaktadır?',
    '1: Kültürel rol zayıf · 3: Kısmen · 5: Yüksek performans/liyakat kültürünün merkezinde.', 0),
  scale('5', '5.2', 'Yöneticilerin rolü', 'Yöneticilerin performans yönetimindeki rolü nasıl tanımlanmaktadır?',
    '1: Yalnız not veren denetçi · 3: Karma · 5: Performans koçu/mentor; ekip geliştirme karnede.', 1),
  scale('5', '5.3', 'Çalışanların benimsemesi', 'Çalışanların sistemi benimsemesi nasıl sağlanmaktadır?',
    '1: Direnç/benimsenmemiş · 3: Kısmi · 5: Adalet/şeffaflık algısı + gelişim aracı olarak içselleştirilmiş.', 2),
];

module.exports = Object.freeze({
  template: {
    template_code: 'KPY_DEFAULT',
    template_name: 'KPY Performans Yönetimi Olgunluk Değerlendirmesi',
    version: 2,
    description: 'SOCAR Türkiye Kurumsal ve Bireysel Performans Yönetimi (Benchmarking) anketinden türetilen 6 bölümlü, 39 soruluk olgunluk değerlendirme şablonu. 30 skorlu (28 ölçek + 2 evet/hayır) + 9 açık uçlu; her sorunun nitel gerekçe eşleniği vardır.',
    is_active: true,
  },
  dimensions: DIMENSIONS,
  criteria: CRITERIA,
});
