# 3D Wire Parameters

Hedef, bir 3D sahnedeki sürülebilir özellikleri ortak bir kanal kataloğu
üzerinden bağlamak ve yeni özellikleri aynı sözleşmeyle sisteme eklemek.
İlk çalışma dalı `codex/editor-v0.6.0` üzerindeki `78ce2dd5` temelinden açılır.

## Teslim sırası

| Dilim | İşlev | Kabul |
| --- | --- | --- |
| 1 · Sahne kanalları | Yerel ve içe aktarılan obje dönüşümleri, yerel parametrik ölçüler, kamera konumu/hedefi ve optik alanları, noktasal, spot ve yönlü ışıkların konumu/hedefi ve yoğunluğu. Inspector üzerinden bağlantı kurma, düzenleme, devre dışı bırakma ve silme. Graph Editors üzerinden sahne listesi. | Animasyonlu Box X → Sphere Y → ışık yoğunluğu. Önizleme ve render hazırlığı aynı sonucu verir. Kaydet/aç, Undo ve kaynak silme doğrulanır. |
| 2 · Şekillendirme ve malzeme | Tür ve aralık sahibi malzeme, Material Graph ve modifier adaptörleri. | Bağlı materyal girişinde ikinci sürücü reddedilir. Bend gibi sayısal alanlar kendi geometri geçerlilik kurallarıyla değerlendirilir. |
| 3 · Rig ve simülasyon | Modelden bağımsız Rig kontrolleri, kullanıcı tanımlı roller, zincirler ve çözücü kanalları. Kemik pozu, morph ve temas gibi alanlar kendi girdilerini ve ölçümlerini yayımlar. | Aynı kontrol yapısıyla farklı sayıda zincir kurulur. Girdiler çözümden önce, ölçümler çözümden sonra değerlendirilir. Her yazılan kanalın sahibi bellidir. |
| 4 · Otomasyon ve çıktı | MCP, SceneAPI ve State Machine için sürümlü uçlar, destekleyen Player sürümleri ve GLB animasyon bake profili. | Aynı kanal kimliği ve doğrulama üzerinden düzenleme, oynatma ve çıktı kabulü. |

## Kaynak ve değerlendirme

- Sürümlü, isteğe bağlı `model3d.wires` kaydı sahnenin sahibi olan
  `Model3DData` içinde saklanır. Bağlantı kimliği, kaynak ve hedef kanal
  yolları, etkinlik, sonlu çarpan ve ofset taşır. Bir hedefin tek etkin
  sürücüsü olur. Kopyalanan 3D sahnenin kendi modeli ve bağımsız kaynak
  değerleri vardır. Tek obje kopyası sahnedeki bağlantıları kendiliğinden
  üzerine almaz.
- 3D Timeline'ın kesin kanal kataloğu, kimlik okumaları ve aralık
  doğrulamaları yeniden kullanılır. Kaynak/ hedef erişimi, değer tipi ve
  birim kanalın alan sahibi tarafından belirlenir. İlk dilim sayısaldır.
  Yerel konum metre, içe aktarılan düğüm konumu yerel glTF birimi, açılar
  derece olarak saklanır. Çarpan hedef birimi başına dönüşümü ifade eder
  ve ofset hedef birimindedir. Gömülü GLB klibine ait düğüm dönüşümleri
  ve Area Light kanalları ilk katalogda yer almaz. Topoloji, dosya
  varlıkları ve işlem komutları kendi düzenleme araçlarına aittir.
- Timeline ve sahne sürücüleri örneklendikten sonra bağlantılar aynı karede
  bağımlılık sırasıyla hesaplanır. Sonuç `source × multiplier + offset`
  ve hedefin mevcut aralığı ile sınırlanır. Kaydedilen yollar nesne
  kimliklerini taşır. Değerlendirilen kare, primitive ve kamera/ışık
  kimliklerini geçerli dizi konumlarına çevirir. Kaynak değerleri
  değişmez. Döngüler, aynı hedefe ikinci etkin Wire ve Timeline veya
  mevcut sürücüye ait hedef bağlantı kaydında reddedilir.
- Kemik Wire kayıtları eski `content.parameters` biçiminde okunmaya devam
  eder. Eski ve yeni Wire bağımlılıkları aynı 3D karede birlikte
  değerlendirilir. Tipi veya kimliği artık var olmayan kanallar, nesne
  silme veya kaynak düzenleme komutunda bağlantılarıyla birlikte kaldırılır.
- Kayıt, değişiklik ve silme modelin özel taslak geçmişinden geçer.
  Inspector kaynak/hedef seçicileri, birim ve etkinlik durumunu gösterir.
  Graph Editors girişi seçili 3D sahnenin aynı panelini açar. **Apply &
  return** taşınabilir projenin sahibi olan sahneye yazar.

## Modelden bağımsız Rig kontrolleri

[Modüler Rig ve Pose araçları planı](3d-modular-rig-plan.md) parça kütüphanesi,
Poz Öğret, IK sonrası ölçüm, pano ve araç/temas teslimlerini ayrıntılandırır.

Pose alanında kullanıcı boş bir kontrol grubundan başlayabilir veya bir şablon
uygulayabilir. Sayı, aç/kapat, XY ve konum/dönüş kontrolleri gerektiğinde
sürgü, pad veya viewport tutamacı olarak gösterilir. Inspector, Timeline ve
Wire aynı tür, birim, koordinat uzayı ve kimliği kullanır. Kontrol grupları,
roller ve isimler kullanıcı tarafından düzenlenir. Şablon, rolleri modele
uygularken kullanıcı seçilen kemikleri, mesh'leri ve yardımcıları eşler.
Bir rol, bağımsız kimlikleri olan birden fazla zincire bağlanabilir.
Yeniden adlandırma ve sıralama bağlantıları değiştirmez. Eksik rol eşlemesi
arayüzde görünür kalır. Etkilenen bağlantı yeniden eşleme beklerken hedef,
alanın tanımladığı taban değeri kullanır.

Çözücü zincir başına seçilir. FK, iki segmentli IK, Aim ve Parent gibi
işlemler kendi girdi ve uygunluk kurallarını yayımlar. Ortak kök birden
fazla zincirin referansı olabilir. Aynı kemik kanalına birden fazla etki,
açık bir karıştırıcıda birleşir ve sonucu tek kanal sahibi yazar. Wire
çözümden önce kontrol hedeflerini ve karışım ağırlıklarını sürer.
Çözümden sonraki temas ve mesafe gibi ölçümler salt okunur kaynaklardır.
Aynı karede kendi girdisini etkileyen bir bağımlılık döngüsü tanıyla
reddedilir. Rig'de kullanılabilen zincir adedini model profilinin kapasitesi
belirler. Zincirin segment ve dönüşüm sınırlarını seçilen çözücü belirler.
İlk çoklu zincir dilimi, mevcut tek kayıtlı iki kemik
zinciri profilini genişletir. Daha uzun zincirlerin ilk kurulumu FK ile
doğrulanır. Uzun zincir IK'si kendi çözücü ve kabul adımını gerektirir.

| Örnek şablon | Ortak kontrollerle kurulan akış |
| --- | --- |
| El | Kavrama sürgüsü parmak zincirlerini sürer. Her parmağın kendi ofseti ve pozu vardır. |
| Araç | Direksiyon, teker rolleriyle eşlenen dönüşleri sürer. Süspansiyon, profilin yayımladığı temas mesafesini okur ve hareket sınırını uygular. |
| Sekiz kollu ahtapot | Ortak gövde altında bağımsız kol zincirleri kurulur. Kıvrılma kontrolü tüm kolları sürer. Her kolun ayrı ofseti ve varsa kendi IK hedefi bulunur. |

Çoklu zincir kabulünde aynı kurulum bir, iki ve sekiz zincirle açılır.
Sekiz kollu örnekte ortak kıvrılma `0,5`, üçüncü kolun ofseti `+0,2`
olduğunda poz eşlemesine giren değerler üçüncü kol için `0,7`, diğer yedi
kol için `0,5` olur. Ayrı IK denemesinde bir kolun hedefi tutamaçla, başka
bir kolunki Wire ile sürülür. Diğer altı kol sabit kalır.
Dokuzuncu kol ekleme, yeniden sıralama, yeniden adlandırma, Undo/Redo ve
kaydet/aç akışlarında mevcut kimlikler ve bağlantılar korunur. İkinci rig
örneği bağımsız değerlendirilir. Farklı uzunlukta FK zincirleri ve iki
segmentli IK zincirlerinin erişim sınırları ayrı doğrulanır. İki birimlik
toplam erişime sahip test kolu, üç birim ötedeki hedefe iki birimde
durur ve erişim sınırına ulaştığını bildirir.

## İlk dilimin yüzeyleri

| Yüzey | Kabul |
| --- | --- |
| Inspector ve Graph Editors | Liste, kaynak ve hedef seçimi, açık/kapalı durum, çarpan/ofset, silme. |
| Timeline ve ifadeler | Key'li kaynak değeri okunur. Etkin Wire hedefi tek sürücü olarak korunur. |
| 3D viewport, raster ve GLB | Ortak örneklenmiş kareden okunur. GLB mevcut kare geometrisini ve dönüştürülmüş değerlerini dışarı verir. |
| Portable JSON ve Undo/Redo | Kararlı yollar ve kaynak değerleri korunur. Aynı dosyadaki eski rig bağlantıları açılır. |
| MCP, SceneAPI, State Machine ve Web Player | Sahne içi bağlantı yazma ve bağımsız oynatma sözleşmeleri dördüncü dilimde yayımlanır. |

Sayısal kabul örneği metre biriminde X=2 olan bir objeden
`Y = 3 × X + 1` ile Y=7 ve buradan `intensity = 2 × Y` ile 14 üretir.
Kamerada/ışıkta kayıtlı dizi sırası, wire uçlarının kimliğini değiştirmez.

### İlk dilimin doğrulama komutları

- `npm test` ile kanal kataloğu, karma Wire sırası, tek sürücü, sahne
  kaydet/aç, kaynak silme ve özel taslak geçmişi.
- `npm run desktop:smoke -- --scene-wire` ile Inspector ve Graph Editors
  girişleri, Box → Sphere → Light zinciri, Undo/Redo, kaydet/aç ve
  bağlantıyı devre dışı bırakma veya kaldırma.
- `npm run desktop:smoke -- --animation` ile eski Skeleton Wire,
  bağlantı değerinin korunması ve animasyon düzenleme akışı.
