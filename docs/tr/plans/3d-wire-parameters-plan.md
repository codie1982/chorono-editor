# 3D Wire Parameters

Hedef, bir 3D sahnedeki sürülebilir özellikleri ortak bir kanal kataloğu
üzerinden bağlamak ve yeni özellikleri aynı sözleşmeyle sisteme eklemek.
İlk çalışma dalı `codex/editor-v0.6.0` üzerindeki `78ce2dd5` temelinden açılır.

## Teslim sırası

| Dilim | İşlev | Kabul |
| --- | --- | --- |
| 1 · Sahne kanalları | Yerel ve içe aktarılan obje dönüşümleri, yerel parametrik ölçüler, kamera konumu/hedefi ve optik alanları, noktasal, spot ve yönlü ışıkların konumu/hedefi ve yoğunluğu. Inspector üzerinden bağlantı kurma, düzenleme, devre dışı bırakma ve silme. Graph Editors üzerinden sahne listesi. | Animasyonlu Box X → Sphere Y → ışık yoğunluğu. Önizleme ve render hazırlığı aynı sonucu verir. Kaydet/aç, Undo ve kaynak silme doğrulanır. |
| 2 · Şekillendirme ve malzeme | Tür ve aralık sahibi malzeme, Material Graph ve modifier adaptörleri. | Bağlı materyal girişinde ikinci sürücü reddedilir. Bend gibi sayısal alanlar kendi geometri geçerlilik kurallarıyla değerlendirilir. |
| 3 · Rig ve simülasyon | Yerel kemik pozları, IK hedefleri, morph ağırlıkları ve alanın yayımladığı temas/süspansiyon kontrolleri. | Rig çözümünden önce kontrol girdileri, çözümden sonra ayrı tanısal çıktılar. Zaman, topoloji ve solver sahipliği her kanal için belirlenir. |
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
