'use strict';

/**
 * kpy-open-ended-questions.data.js — KPY_DEFAULT şablonu için açık uçlu soru seti (SALT VERİ).
 *
 * 20 soru: 4 genel + 8 boyut × 2 (mevcut/uygulama + sorun/kök-neden). Sorular kurumsal Türkçe,
 * somut, açıklama isteyen ve evet/hayır ile geçiştirilemeyen niteliktedir. Seed script bunu okur.
 * dimension_code NULL → genel soru; dolu → KPY_DEFAULT boyut koduna (A–H) ait.
 */

var GENERAL = [
  {
    question_code: 'GEN1', is_required: true, max_length: 2000,
    question_text: 'Kurumsal performansı en fazla etkileyen üç temel problem nedir? Her problem için somut bir örnek veriniz.',
    help_text: 'Öncelik sırasına göre yazın; her problemi kısa bir örnekle somutlaştırın.',
  },
  {
    question_code: 'GEN2', is_required: true, max_length: 2000,
    question_text: 'Son bir yıl içinde performans kaybına neden olan önemli olaylar, darboğazlar veya tekrar eden sorunlar nelerdir?',
    help_text: 'Tek seferlik olaylar ile tekrar eden yapısal sorunları ayırmaya çalışın.',
  },
  {
    question_code: 'GEN3', is_required: false, max_length: 2000,
    question_text: 'Yönetimin öncelikli olarak iyileştirmek istediği alanlar nelerdir ve bu alanların öncelikli görülme nedeni nedir?',
    help_text: 'Her alan için "neden öncelikli" gerekçesini belirtin.',
  },
  {
    question_code: 'GEN4', is_required: false, max_length: 2000,
    question_text: 'Eğitim, danışmanlık, teknoloji, üniversite iş birliği veya dış uzman desteğine ihtiyaç duyulan konular nelerdir?',
    help_text: 'İhtiyaç türünü (eğitim/danışmanlık/teknoloji/iş birliği) ve konusunu belirtin.',
  },
];

// Her boyut için: [mevcut uygulama/süreç], [sorun/neden/kanıt/iyileştirme].
var DIM_QUESTIONS = {
  A: ['Strateji ve vizyonun kuruma nasıl aktarıldığını, hedeflerin ölçülebilir KPI\'lara nasıl bağlandığını ve strateji revizyon sürecinin nasıl işlediğini açıklayınız.',
      'Stratejik hizalama açısından hangi kopukluklar, uygulamada aksayan noktalar veya performans kaybına yol açan darboğazlar gözlemleniyor? Somut örnek veriniz.'],
  B: ['Finansal performans yönetiminde kullanılan sistemleri (ERP/MIS), bütçe takibi, maliyet merkezi ve ROI ölçüm yaklaşımını açıklayınız.',
      'Finansal yönetimde hangi sorunlar (gecikmeli/eksik veri, maliyet görünürlüğü, bütçe sapmaları) yaşanıyor ve bunların temel nedenleri nelerdir?'],
  C: ['Operasyonel süreçlerin nasıl yönetildiğini, hangi KPI\'ların (verimlilik, kapasite/OEE, bakım) izlendiğini ve iyileştirme yöntemlerini (Lean/kaizen) açıklayınız.',
      'Operasyonel mükemmellik açısından en önemli darboğazlar, tekrar eden hatalar veya kayıplar nelerdir? Kök nedenleriyle birlikte açıklayınız.'],
  D: ['İnsan kaynakları yönetimini (performans değerlendirme, yetkinlik çerçevesi, eğitim, yedekleme) ve çalışan bağlılığı yaklaşımını açıklayınız.',
      'İnsan kaynağı ve yetkinlik alanında hangi sorunlar (yetkinlik açığı, işten ayrılma, eğitim eksikliği) performansı etkiliyor ve nedenleri nelerdir?'],
  E: ['Müşteri ve paydaş yönetimini (memnuniyet ölçümü, şikayet yönetimi, şeffaflık, regülatör ilişkisi) nasıl yürüttüğünüzü açıklayınız.',
      'Müşteri/paydaş yönetiminde hangi sorunlar (memnuniyet düşüşü, çözülmeyen şikayetler, iletişim kopuklukları) yaşanıyor ve temel nedenleri nedir?'],
  F: ['Sürdürülebilirlik ve ESG konularını (çevresel/sosyal/yönetişim uygulamaları, raporlama, hedefler) nasıl ele aldığınızı açıklayınız.',
      'Sürdürülebilirlik/ESG alanında hangi eksikler, riskler veya baskılar bulunuyor ve bunların iş performansına etkisi nedir? Somut örnek veriniz.'],
  G: ['Dijital dönüşüm ve veri yönetimini (kullanılan sistemler, veri kalitesi, otomasyon, analitik) nasıl konumlandırdığınızı açıklayınız.',
      'Dijital dönüşüm ve veri yönetiminde hangi darboğazlar (parçalı sistemler, veri kalitesi sorunları, manuel süreçler) performansı sınırlıyor ve nedenleri nelerdir?'],
  H: ['Risk ve uyum yönetimini (risk tanımlama, iç kontrol, mevzuata uyum, denetim) nasıl yürüttüğünüzü açıklayınız.',
      'Risk ve uyum açısından hangi açıklar, geçmiş olaylar veya potansiyel riskler öne çıkıyor ve bunların kök nedenleri nelerdir?'],
};

function buildQuestions() {
  var out = [];
  var order = 0;
  GENERAL.forEach(function (g) {
    out.push({
      question_code: g.question_code, dimension_code: null, question_text: g.question_text,
      help_text: g.help_text, is_required: g.is_required, display_order: order++, max_length: g.max_length,
    });
  });
  Object.keys(DIM_QUESTIONS).forEach(function (code) {
    var qs = DIM_QUESTIONS[code];
    qs.forEach(function (text, i) {
      out.push({
        question_code: code + '_Q' + (i + 1), dimension_code: code, question_text: text,
        help_text: null, is_required: i === 1, display_order: order++, max_length: 2000,
      });
    });
  });
  return out;
}

module.exports = Object.freeze({
  templateCode: 'KPY_DEFAULT',
  questions: Object.freeze(buildQuestions()),
});
