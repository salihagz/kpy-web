'use strict';

/**
 * kpy-default-template.data.js — Varsayilan KPY Degerlendirme Sablonu (SALT VERI).
 *
 * KAYNAK: Masaustu KPY-Field-System referans projesinden BIREBIR turetildi:
 *   src/renderer/assets/data/dimensions.js  (8 boyut A-H, her biri weight 0.125)
 *   src/renderer/assets/data/questions.js   (40 kriter, boyut basina 5, Likert 1-5)
 *
 * Bu dosya DB/servis mantigi icermez; seed script bunu okur.
 *   dimension.weight -> masaustunden birebir (0.125)
 *   criterion.weight -> masaustunde soru bazli agirlik YOK; esit agirlik (1.0)
 *   criterion_name=subTopic, question_text=tam soru, description=1-5 rubrik
 *   score_type=scale, min=1, max=5
 */

module.exports = Object.freeze({
  "template": {
    "template_code": "KPY_DEFAULT",
    "template_name": "KPY Varsayılan Değerlendirme Şablonu",
    "version": 1,
    "description": "Masaüstü KPY-Field-System referans modelinden türetilen 8 boyutlu, 40 kriterli varsayılan kurumsal performans olgunluk değerlendirme şablonu.",
    "is_active": true
  },
  "dimensions": [
    {
      "dimension_code": "A",
      "dimension_name": "Strateji & Vizyon Hizalaması",
      "description": "Stratejik planın varlığı, kaskad mekanizması, KPI-strateji bağlantısı ve revizyon süreci.",
      "display_order": 0,
      "weight": 0.125
    },
    {
      "dimension_code": "B",
      "dimension_name": "Finansal Performans Yönetimi",
      "description": "ERP/MIS kullanımı, bütçe takibi, maliyet merkezi yönetimi, ROI metrikleri.",
      "display_order": 1,
      "weight": 0.125
    },
    {
      "dimension_code": "C",
      "dimension_name": "Operasyonel Mükemmellik",
      "description": "Süreç KPI, OEE/kapasite, Lean/kaizen, bakım metrikleri, tedarik zinciri.",
      "display_order": 2,
      "weight": 0.125
    },
    {
      "dimension_code": "D",
      "dimension_name": "İnsan Kaynakları & Yetkinlik",
      "description": "Performans değerlendirme, yetkinlik çerçevesi, eğitim KPI, bağlılık, yedekleme.",
      "display_order": 3,
      "weight": 0.125
    },
    {
      "dimension_code": "E",
      "dimension_name": "Müşteri & Paydaş Yönetimi",
      "description": "Paydaş memnuniyeti, şikayet yönetimi, regülatör bağlantısı, şeffaflık.",
      "display_order": 4,
      "weight": 0.125
    },
    {
      "dimension_code": "F",
      "dimension_name": "Sürdürülebilirlik & ESG",
      "description": "Emisyon hedefleri, ESG raporlama, enerji verimliliği, iklim taahhütleri.",
      "display_order": 5,
      "weight": 0.125
    },
    {
      "dimension_code": "G",
      "dimension_name": "Dijital Dönüşüm & Veri Yönetimi",
      "description": "Veri yönetişimi, gerçek zamanlı dashboard, sistem entegrasyonu, AI/ML.",
      "display_order": 6,
      "weight": 0.125
    },
    {
      "dimension_code": "H",
      "dimension_name": "Risk & Uyum Yönetimi",
      "description": "Risk haritası, iş sürekliliği, regülatör uyum KPI, siber güvenlik, denetim.",
      "display_order": 7,
      "weight": 0.125
    }
  ],
  "criteria": [
    {
      "dimension_code": "A",
      "criterion_code": "A1",
      "criterion_name": "Stratejik Plan",
      "question_text": "Kurumun 3-5 yıllık stratejik planı yazılı ve güncel midir?",
      "description": "1) Yazılı stratejik plan bulunmuyor.\n2) Plan var ancak eski veya güncellenmemiş.\n3) Belgelenmiş plan var; bazı birimlere iletilmiş.\n4) Güncel, onaylı plan; çoğu birime kaskad edilmiş.\n5) Güncel, onaylı, tüm birimlere kaskad edilmiş ve düzenli revize edilen plan.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "A",
      "criterion_code": "A2",
      "criterion_name": "Hedef Kaskadı",
      "question_text": "Stratejik hedefler tüm birimlere kaskad edilmiş mi?",
      "description": "1) Kaskad mekanizması yok.\n2) Sadece üst yönetim düzeyinde hedefler var.\n3) Bazı birimler stratejik hedeflere bağlı.\n4) Çoğu birimde KPI-strateji bağlantısı kurulmuş.\n5) Kurumsal hedeflerden bireysel hedeflere tam kaskad uygulanmış.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "A",
      "criterion_code": "A3",
      "criterion_name": "Strateji-KPI Bağlantısı",
      "question_text": "KPI'lar strateji haritasıyla bağlantılı mı?",
      "description": "1) KPI ve strateji bağlantısı yok.\n2) KPI'lar var ama stratejiden bağımsız.\n3) Kısmi bağlantı; bazı KPI'lar stratejiyle ilişkili.\n4) Çoğu KPI strateji haritasına bağlı.\n5) Tüm KPI'lar BSC strateji haritasıyla tam hizalı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "A",
      "criterion_code": "A4",
      "criterion_name": "Strateji Revizyonu",
      "question_text": "Strateji revizyonu belirli aralıklarla yapılıyor mu?",
      "description": "1) Strateji hiç revize edilmiyor.\n2) Ad hoc revizyon; sistematik değil.\n3) Yıllık revizyon yapılıyor.\n4) Çeyreklik gözden geçirme var.\n5) Dinamik revizyon; KPI sapması tetikleyince otomatik gündeme geliyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "A",
      "criterion_code": "A5",
      "criterion_name": "Üst Yönetim Takibi",
      "question_text": "Üst yönetim strateji performansını aylık izliyor mu?",
      "description": "1) Üst yönetim performans toplantısı yok.\n2) Yıllık değerlendirme var.\n3) Dönemsel toplantı; düzenli değil.\n4) Aylık düzenli performans review toplantısı.\n5) Aylık toplantı + aksiyon takip sistemi; kapanmayan aksiyonlar takip ediliyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "B",
      "criterion_code": "B1",
      "criterion_name": "ERP/MIS",
      "question_text": "Finansal performans izleme sistemi (ERP/MIS) etkin kullanılıyor mu?",
      "description": "1) ERP veya MIS yok.\n2) Sistem var ama sınırlı kullanım.\n3) ERP kullanılıyor; bazı modüller aktif.\n4) ERP kapsamlı kullanılıyor; çoğu süreç entegre.\n5) ERP tam entegre; gerçek zamanlı finansal raporlama aktif.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "B",
      "criterion_code": "B2",
      "criterion_name": "Bütçe Takibi",
      "question_text": "Bütçe sapmaları aylık raporlanıyor mu?",
      "description": "1) Bütçe takibi yok.\n2) Yıllık bütçe karşılaştırması yapılıyor.\n3) Çeyreklik sapma raporlaması var.\n4) Aylık sapma raporlanıyor.\n5) Aylık sapma + kök neden analizi + aksiyon planı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "B",
      "criterion_code": "B3",
      "criterion_name": "Maliyet Merkezi",
      "question_text": "Maliyet merkezi bazlı performans takibi var mı?",
      "description": "1) Maliyet merkezi yok.\n2) Sadece genel maliyet takibi.\n3) Bazı birimlerde maliyet merkezi uygulanmış.\n4) Çoğu birimde maliyet merkezi aktif.\n5) Tüm birimlerde maliyet merkezi; gerçek zamanlı izleme.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "B",
      "criterion_code": "B4",
      "criterion_name": "Nakit/Likidite",
      "question_text": "Nakit akışı ve likidite KPI'ları tanımlanmış mı?",
      "description": "1) Nakit akışı KPI'ı yok.\n2) Genel nakit takibi var.\n3) Temel likidite oranları izleniyor.\n4) Kapsamlı nakit akışı KPI seti var.\n5) Nakit KPI'ları gerçek zamanlı; otomatik uyarı mekanizması var.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "B",
      "criterion_code": "B5",
      "criterion_name": "ROI/ROIC",
      "question_text": "Yatırım geri dönüş (ROI/ROIC) metrikleri ölçülüyor mu?",
      "description": "1) ROI ölçülmüyor.\n2) Büyük yatırımlar için ad hoc ROI hesabı.\n3) Tanımlanmış ROI metodolojisi var.\n4) Tüm yatırımlar için ROI takibi.\n5) ROI + ROIC + payback; yatırım kararlarına entegre.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "C",
      "criterion_code": "C1",
      "criterion_name": "Süreç KPI",
      "question_text": "Süreç bazlı performans göstergeleri tanımlı mı?",
      "description": "1) Süreç KPI tanımlanmamış.\n2) Birkaç temel süreç göstergesi var.\n3) Önemli süreçler için KPI setleri oluşturulmuş.\n4) Çoğu süreç için kapsamlı KPI var.\n5) Tüm kritik süreçler için SMART KPI; süreç sahipleri tanımlı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "C",
      "criterion_code": "C2",
      "criterion_name": "OEE/Kapasite",
      "question_text": "OEE, kapasite kullanımı izleniyor mu?",
      "description": "1) OEE veya kapasite ölçülmüyor.\n2) Genel kapasite takibi var.\n3) Periyodik OEE hesaplanıyor.\n4) OEE düzenli izleniyor; iyileştirme hedefleri var.\n5) Gerçek zamanlı OEE; otomatik uyarı; sürekli iyileştirme döngüsü.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "C",
      "criterion_code": "C3",
      "criterion_name": "Lean/İsraf",
      "question_text": "Kayıp analizi (Lean 8 israf) uygulanıyor mu?",
      "description": "1) Kayıp analizi yok.\n2) Farkındalık var; sistematik değil.\n3) Bazı süreçlerde uygulanan kayıp analizi.\n4) Lean metodolojisi yaygın; düzenli analiz.\n5) Lean + Kaizen döngüsü; tüm süreçlerde israf azaltma.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "C",
      "criterion_code": "C4",
      "criterion_name": "Bakım KPI",
      "question_text": "Bakım-onarım KPI'ları (MTBF, MTTR) takip ediliyor mu?",
      "description": "1) Bakım KPI yok.\n2) Arıza sayısı takibi var.\n3) MTTR veya MTBF biri izleniyor.\n4) MTBF ve MTTR her ikisi de izleniyor.\n5) MTBF, MTTR + OEE entegre; tahmine dayalı bakım başlatılmış.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "C",
      "criterion_code": "C5",
      "criterion_name": "Tedarik Zinciri",
      "question_text": "Tedarik zinciri performans metrikleri var mı?",
      "description": "1) Tedarikçi performans ölçümü yok.\n2) Temel tedarikçi değerlendirmesi var.\n3) OTIF veya tedarikçi kalite metrikleri uygulanıyor.\n4) Kapsamlı tedarik zinciri KPI seti var.\n5) Tedarik zinciri KPI entegre; gerçek zamanlı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "D",
      "criterion_code": "D1",
      "criterion_name": "Performans Değerlendirme",
      "question_text": "Çalışan performans değerlendirmesi sistematik mi?",
      "description": "1) Formal değerlendirme sistemi yok.\n2) Yıllık genel değerlendirme form doldurma.\n3) Hedef bazlı değerlendirme var; kısmi.\n4) OKR veya KPI bağlantılı sistematik değerlendirme.\n5) OKR + yetkinlik + gelişim boyutları; kalibrasyonlu; bireysel-kurumsal KPI bağlantılı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "D",
      "criterion_code": "D2",
      "criterion_name": "Yetkinlik",
      "question_text": "Yetkinlik çerçevesi tanımlanmış ve güncel mi?",
      "description": "1) Yetkinlik çerçevesi yok.\n2) Genel yetkinlik listesi var; güncel değil.\n3) Pozisyon bazlı yetkinlikler tanımlı.\n4) Güncel yetkinlik çerçevesi; değerlendirmeye entegre.\n5) Kapsamlı yetkinlik çerçevesi + kariyer yolları + portföy kanıtı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "D",
      "criterion_code": "D3",
      "criterion_name": "Eğitim KPI",
      "question_text": "Eğitim-gelişim yatırımı KPI ile ölçülüyor mu?",
      "description": "1) Eğitim KPI yok.\n2) Eğitim saati takibi var.\n3) Eğitim saati + maliyet KPI ölçülüyor.\n4) Eğitim etkinliği ve transferi ölçülüyor.\n5) Eğitim yatırımı ROI; yetkinlik artışı ve iş sonuçlarına etkisi ölçülüyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "D",
      "criterion_code": "D4",
      "criterion_name": "Çalışan Bağlılığı",
      "question_text": "Çalışan bağlılığı (engagement) düzenli ölçülüyor mu?",
      "description": "1) Bağlılık ölçümü yok.\n2) Gayri resmi değerlendirme var.\n3) Yıllık anket yapılıyor.\n4) Yıllık anket + aksiyon planı.\n5) Sürekli feedback + NPS + aksiyon takibi; kurumsal karta dahil.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "D",
      "criterion_code": "D5",
      "criterion_name": "Yedekleme/Pipeline",
      "question_text": "Liderlik pipeline ve yedekleme planı var mı?",
      "description": "1) Yedekleme planı yok.\n2) Kritik pozisyonlar için gayri resmi yedek belirleme.\n3) Yazılı yedekleme planı var.\n4) Liderlik gelişim programı ve yedekleme entegre.\n5) 9-Box grid + bant bazlı kariyer gelişim + yıllık kalibrasyon.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "E",
      "criterion_code": "E1",
      "criterion_name": "Paydaş Memnuniyeti",
      "question_text": "Paydaş memnuniyeti düzenli ölçülüyor mu?",
      "description": "1) Paydaş ölçümü yok.\n2) Ad hoc memnuniyet araştırması.\n3) Yıllık sistematik anket var.\n4) Periyodik NPS/CSAT; sonuçlar yönetimle paylaşılıyor.\n5) Sürekli paydaş geri bildirimi; NPS + aksiyon takibi + kurumsal karta dahil.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "E",
      "criterion_code": "E2",
      "criterion_name": "Şikayet Çözüm",
      "question_text": "Şikâyet/talep çözüm süresi KPI'ı var mı?",
      "description": "1) Şikayet takibi yok.\n2) Manuel şikayet kaydı var.\n3) Şikayet sayısı takibi yapılıyor.\n4) Çözüm süresi KPI ölçülüyor.\n5) Çözüm süresi KPI + kök neden analizi + müşteri kapatma onayı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "E",
      "criterion_code": "E3",
      "criterion_name": "Regülatör Uyum",
      "question_text": "Regülatör beklentileri stratejik plana yansıtılmış mı?",
      "description": "1) Regülatör beklentileri stratejiye yansımıyor.\n2) Uyum raporları var; stratejiyle bağlantı zayıf.\n3) Temel regülatör gereksinimleri plana dahil.\n4) Regülatör beklentileri BSC perspektifine dahil.\n5) Regülatör değişiklikleri stratejiyi otomatik tetikliyor; erken uyarı sistemi.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "E",
      "criterion_code": "E4",
      "criterion_name": "Sosyal Sorumluluk",
      "question_text": "Sosyal sorumluluk faaliyetleri raporlanıyor mu?",
      "description": "1) Sosyal sorumluluk raporu yok.\n2) Ad hoc faaliyetler var; raporlanmıyor.\n3) Yıllık özet rapor yayınlanıyor.\n4) GRI veya benzeri çerçeve kullanılıyor.\n5) Kapsamlı sürdürülebilirlik raporu; paydaşlara sunuluyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "E",
      "criterion_code": "E5",
      "criterion_name": "Şeffaflık",
      "question_text": "İletişim ve şeffaflık indeksi takip ediliyor mu?",
      "description": "1) Şeffaflık ölçümü yok.\n2) Gayri resmi iletişim değerlendirmesi.\n3) Paydaş iletişim planı var.\n4) İletişim etkinliği ölçülüyor.\n5) Şeffaflık endeksi kurumsal karta dahil; kamuoyu raporları yayınlanıyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "F",
      "criterion_code": "F1",
      "criterion_name": "Emisyon Hedefi",
      "question_text": "Çevresel hedefler (Kapsam 1-2-3 emisyon) tanımlı mı?",
      "description": "1) Emisyon hedefi yok.\n2) Kapsam 1 emisyon takibi başlatılmış.\n3) Kapsam 1-2 emisyon envanteri var.\n4) Kapsam 1-2-3 envanteri; azaltma hedefleri tanımlı.\n5) SBTi onaylı hedefler; yıllık GHG raporu; karbonsuzlaştırma yol haritası.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "F",
      "criterion_code": "F2",
      "criterion_name": "ESG Raporlama",
      "question_text": "ESG raporu yayınlanıyor mu?",
      "description": "1) ESG raporu yok.\n2) İç çevresel raporlama var.\n3) Yıllık ESG özeti yayınlanıyor.\n4) GRI çerçevesiyle uyumlu rapor yayınlanıyor.\n5) GRI + TCFD + SASB bütünleşik rapor; dış doğrulama.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "F",
      "criterion_code": "F3",
      "criterion_name": "Enerji Verimliliği",
      "question_text": "Enerji verimliliği KPI'ı var ve izleniyor mu?",
      "description": "1) Enerji KPI yok.\n2) Genel enerji tüketim takibi.\n3) Enerji yoğunluğu KPI tanımlı.\n4) Enerji verimliliği hedefi var; düzenli izleniyor.\n5) Enerji KPI + yenilenebilir oran + ISO 50001; otomatik izleme.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "F",
      "criterion_code": "F4",
      "criterion_name": "Tedarikçi ESG",
      "question_text": "Tedarik zinciri sürdürülebilirlik kriterleri uygulanıyor mu?",
      "description": "1) Tedarikçi ESG değerlendirmesi yok.\n2) Farkındalık var; sistematik değil.\n3) Tedarikçi ESG anketi uygulanıyor.\n4) ESG kriterleri tedarikçi seçiminde yer alıyor.\n5) ESG skoru ihale kriterlerine dahil; yüksek risk tedarikçileri için aksiyon planı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "F",
      "criterion_code": "F5",
      "criterion_name": "İklim Taahhüdü",
      "question_text": "SBTi veya benzer iklim taahhüdü var mı?",
      "description": "1) İklim taahhüdü yok.\n2) Genel karbon nötr beyanı var.\n3) İklim eylem planı hazırlanıyor.\n4) Net sıfır veya karbon nötr hedefi açıklandı.\n5) SBTi onaylı; Paris Anlaşması uyumlu; yıllık ilerleme raporu.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "G",
      "criterion_code": "G1",
      "criterion_name": "Veri Yönetişimi",
      "question_text": "Veri yönetişim politikası belgelenmiş mi?",
      "description": "1) Veri yönetişim politikası yok.\n2) Gayri resmi veri yönetim uygulamaları var.\n3) Temel veri yönetişim politikası belgelenmiş.\n4) Veri sahipliği, kalitesi ve güvenliği tanımlı.\n5) Kapsamlı veri yönetişim çerçevesi; veri kataloğu; data steward atanmış.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "G",
      "criterion_code": "G2",
      "criterion_name": "KPI Dashboard",
      "question_text": "Gerçek zamanlı KPI dashboard kullanılıyor mu?",
      "description": "1) Dashboard veya düzenli dijital takip bulunmuyor.\n2) Excel veya manuel raporlama kullanılıyor.\n3) Dashboard var ancak veri manuel ve dönemsel aktarılıyor.\n4) Dashboard büyük ölçüde sistemlerle entegre.\n5) Gerçek zamanlı, otomatik uyarılı ve karar süreçlerine bağlı.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "G",
      "criterion_code": "G3",
      "criterion_name": "Dijital Yol Haritası",
      "question_text": "Dijital dönüşüm yol haritası mevcut mu?",
      "description": "1) Dijital dönüşüm yol haritası yok.\n2) Genel dijitalleşme arzusu var; plan belirsiz.\n3) Yol haritası taslak halinde.\n4) Onaylı ve kaynaklı yol haritası var.\n5) Yol haritası hayata geçiyor; dijital olgunluk KPI ile ölçülüyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "G",
      "criterion_code": "G4",
      "criterion_name": "Sistem Entegrasyonu",
      "question_text": "ERP/SCADA/MES sistemleri entegre mi?",
      "description": "1) Sistemler arasında entegrasyon yok.\n2) Birkaç sistem entegre; çoğunlukla manuel veri aktarımı.\n3) Temel entegrasyon sağlanmış; veri siloları mevcut.\n4) Çoğu sistem entegre; otomatik veri akışı var.\n5) Tam entegrasyon; gerçek zamanlı veri; API bağlantıları.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "G",
      "criterion_code": "G5",
      "criterion_name": "AI/ML Kullanımı",
      "question_text": "Yapay zekâ/ML araçları karar süreçlerine dahil mi?",
      "description": "1) Yapay zekâ veya ML kullanılmıyor.\n2) Pilot AI proje var; operasyonel değil.\n3) Bazı süreçlerde AI/ML kullanılıyor.\n4) AI araçları birden fazla kritik süreçte kullanılıyor.\n5) AI destekli tahminleme, anomali tespiti ve otomatik karar desteği.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    },
    {
      "dimension_code": "H",
      "criterion_code": "H1",
      "criterion_name": "Risk Haritası",
      "question_text": "Kurumsal risk haritası güncel ve yönetim onaylı mı?",
      "description": "1) Risk haritası yok.\n2) Gayri resmi risk listesi var.\n3) Risk haritası var; yıllık güncelleniyor.\n4) Güncel ve yönetim onaylı risk haritası.\n5) Dinamik risk haritası; KPI sapmaları riski otomatik güncelliyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 0
    },
    {
      "dimension_code": "H",
      "criterion_code": "H2",
      "criterion_name": "İş Sürekliliği",
      "question_text": "İş sürekliliği planı (BCP) test edilmiş mi?",
      "description": "1) BCP yok.\n2) BCP belgesi var; test edilmemiş.\n3) BCP var; kısmen test edilmiş.\n4) BCP yıllık test ediliyor.\n5) BCP yıllık tatbikat + sonuç KPI + iyileştirme döngüsü.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 1
    },
    {
      "dimension_code": "H",
      "criterion_code": "H3",
      "criterion_name": "Uyum KPI",
      "question_text": "Regülatör uyum ihlalleri KPI ile izleniyor mu?",
      "description": "1) Uyum KPI yok.\n2) İhlaller kayıt altına alınıyor.\n3) İhlal sayısı KPI olarak takip ediliyor.\n4) İhlal KPI + kök neden + aksiyon planı.\n5) Proaktif uyum sistemi; ihlal öncesi erken uyarı; sıfır ihlal hedefi.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 2
    },
    {
      "dimension_code": "H",
      "criterion_code": "H4",
      "criterion_name": "Siber Güvenlik",
      "question_text": "Siber güvenlik risk skoru takip ediliyor mu?",
      "description": "1) Siber güvenlik riski ölçülmüyor.\n2) Genel BT güvenlik önlemleri var.\n3) Siber güvenlik değerlendirmesi yapılıyor.\n4) Siber risk skoru düzenli güncelleniyor.\n5) Siber risk skoru kurumsal karta dahil; anlık izleme; tatbikat.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 3
    },
    {
      "dimension_code": "H",
      "criterion_code": "H5",
      "criterion_name": "İç Denetim",
      "question_text": "İç denetim bulguları performans kart sistemine yansıyor mu?",
      "description": "1) Denetim bulgular karta yansımıyor.\n2) Denetim var; performans bağlantısı yok.\n3) Kritik bulgular karta alınıyor.\n4) Denetim bulguları sistematik olarak karta dahil.\n5) Denetim + risk + KPI bütünleşik; kapanmayan bulgular yönetim gündemine alınıyor.",
      "score_type": "scale",
      "min_score": 1,
      "max_score": 5,
      "weight": 1,
      "is_required": true,
      "display_order": 4
    }
  ]
});
