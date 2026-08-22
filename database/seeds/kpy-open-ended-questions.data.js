'use strict';

/**
 * kpy-open-ended-questions.data.js — KPY_DEFAULT (benchmarking) açık uçlu soru seti (SALT VERİ).
 *
 * MODEL: SOCAR Türkiye Kurumsal ve Bireysel Performans Yönetimi (Benchmarking) — 6 bölüm, 39 soru.
 * HER 39 sorunun bir açık uçlu (nitel) eşleniği vardır; question_code skorlu kriter koduyla aynıdır.
 *   - scored=true  → soru ayrıca skorlu kriterdir; buradaki açık uçlu alan "puan gerekçesi"dir.
 *   - scored=false → soru YALNIZ açık uçludur (kapanış/kültür/tarihsel); asıl yanıt buradadır.
 * dimension_code = bölüm kodu ('1'..'6'). Seed script bunu okur.
 */

// [dimension_code, question_code, question_text, scored]
var Q = [
  // 1. Kurumsal Performans Yönetimi
  ['1', '1.1', 'Organizasyonda kurumsal performans hedefleri nasıl belirlenmektedir?', true],
  ['1', '1.2', 'Stratejik plan ile performans hedefleri arasında nasıl bir ilişki kurulmaktadır?', true],
  ['1', '1.3', 'Kurumsal hedefler organizasyon geneline nasıl yayılmaktadır?', true],
  ['1', '1.4', 'Kurumsal performans göstergeleri nasıl yapılandırılmaktadır?', true],
  ['1', '1.5', 'Kurumsal performans ne sıklıkla izlenmekte ve raporlanmaktadır?', true],
  ['1', '1.6', 'Üst yönetim kurumsal performansı hangi mekanizmalarla takip etmektedir?', true],
  ['1', '1.7', 'Kurumsal performans sonuçları karar süreçlerinde nasıl kullanılmaktadır?', true],
  // 2. Bireysel Performans Yönetimi
  ['2', '2.1', 'Çalışanlar için bireysel performans hedefleri nasıl belirlenmektedir?', true],
  ['2', '2.2', 'Hedefler belirlenirken kurumsal/birim hedefleriyle hizalama nasıl sağlanmaktadır?', true],
  ['2', '2.3', 'Bireysel performans değerlendirme modelinizin temel bileşenleri nelerdir?', true],
  ['2', '2.4', 'Performans değerlendirme döngüsü ve periyodu nasıldır?', true],
  ['2', '2.5', 'Yönetici–çalışan performans görüşmeleri nasıl yapılandırılmaktadır?', true],
  ['2', '2.6', 'Davranışsal/yetkinlik boyutu performans değerlendirmesine nasıl dahil edilmektedir?', true],
  ['2', '2.7', 'Çoklu değerlendirici (360° vb.) uygulaması bulunmakta mıdır? Kapsamını açıklayınız.', true],
  ['2', '2.8', 'Değerlendirme sonuçlarının tutarlılığı nasıl sağlanmaktadır (kalibrasyon)?', true],
  // 3. Performans Sonuçlarının Yönetimi
  ['3', '3.1', 'Performans sonuçları ödül veya ücret kararlarıyla nasıl ilişkilendirilmektedir?', true],
  ['3', '3.2', 'Prim/bonus yaklaşımınızın genel prensipleri nelerdir?', true],
  ['3', '3.3', 'Yüksek performanslı çalışanlar nasıl tanımlanmakta ve yönetilmektedir?', true],
  ['3', '3.4', 'Düşük performanslı çalışanlar için nasıl bir yaklaşım uygulanmaktadır?', true],
  ['3', '3.5', 'Performans sonuçları kariyer veya gelişim süreçlerini nasıl etkilemektedir?', true],
  ['3', '3.6', 'Performans geri bildirimi çalışan gelişiminde nasıl kullanılmaktadır?', true],
  // 4. Sistem ve Yönetişim
  ['4', '4.1', 'Performans yönetimi sürecinin organizasyon içindeki sahipliği nasıldır?', true],
  ['4', '4.2', 'İK ve iş birimleri arasındaki rol paylaşımı nasıl tanımlanmıştır?', true],
  ['4', '4.3', 'Performans yönetimi politikaları ve standartları nasıl oluşturulmaktadır?', true],
  ['4', '4.4', 'Performans yönetiminde dijital sistem veya araçlar kullanılmakta mıdır? Hangileri?', true],
  ['4', '4.5', 'Sistem kullanıcılarına yönelik eğitim ve iletişim nasıl yürütülmektedir?', true],
  ['4', '4.6', 'Performans sisteminde son yıllarda önemli bir değişim yapıldıysa, temel motivasyon neydi?', false],
  ['4', '4.7', 'Değişim sürecinde organizasyonel uyum nasıl sağlanmaktadır?', true],
  // 5. Kültür ve Uygulama Deneyimi
  ['5', '5.1', 'Performans yönetimi organizasyon kültürünüzde nasıl bir rol oynamaktadır?', true],
  ['5', '5.2', 'Yöneticilerin performans yönetimindeki rolü nasıl tanımlanmaktadır?', true],
  ['5', '5.3', 'Çalışanların sistemi benimsemesi nasıl sağlanmaktadır?', true],
  ['5', '5.4', 'Performans görüşmelerinde odak daha çok sonuç mu gelişim midir? Açıklayınız.', false],
  ['5', '5.5', 'Sistemin en güçlü yönleri nelerdir?', false],
  ['5', '5.6', 'Uygulamada karşılaşılan zorluklar nelerdir?', false],
  ['5', '5.7', 'Bugün yeniden tasarlasanız farklı yapacağınız bir unsur olur muydu?', false],
  // 6. Kapanış ve Genel Değerlendirme
  ['6', '6.1', 'Performans yönetimi yaklaşımınızı tanımlayan temel prensipler nelerdir?', false],
  ['6', '6.2', 'Sisteminizin başarısını sağlayan kritik faktörler nelerdir?', false],
  ['6', '6.3', 'Benchmark çalışması açısından özellikle dikkat edilmesini önerdiğiniz noktalar var mıdır?', false],
  ['6', '6.4', 'Paylaşmak istediğiniz ek bir deneyim veya öneri bulunmakta mıdır?', false],
];

function buildQuestions() {
  return Q.map(function (row, i) {
    var dim = row[0], code = row[1], text = row[2], scored = row[3];
    return {
      question_code: code,
      dimension_code: dim,
      question_text: text,
      help_text: scored
        ? 'Verdiğiniz puanın gerekçesini somut örneklerle kısaca açıklayınız.'
        : 'Somut, açıklayıcı ve örnekli yanıt veriniz.',
      is_required: !scored,          // nitel sorular zorunlu; skorlu gerekçeler opsiyonel
      display_order: i,
      max_length: 2000,
    };
  });
}

module.exports = Object.freeze({
  templateCode: 'KPY_DEFAULT',
  questions: Object.freeze(buildQuestions()),
});
