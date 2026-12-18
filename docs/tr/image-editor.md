# Texture View ve Texture Mode — ilk üretim profili

## v0.6.3 · Klasör projesinde görsel kaydetme

Image Editor'da **Save** veya ⌘S, açık görselin düzenlenebilir kaynağını ve
önizlemesini aynı varlık kimliğiyle günceller. İlk kayıt bu kimliği oluşturur.
**Save As…** veya ⇧⌘S yeni bir kimlik verir ve sonraki düzenleme kopyada sürer.
Bağlı katmanlar özgün görseli kullanmaya devam eder.

**Save options** ile **File** aynı komutları sunar. PNG, WebP ve sprite atlası
çıktıları ile bağımsız `.choronoimage.json` indirmesi proje kaydından ayrıdır.
**Exit without saving** sonrasında taslağı silmek için **Discard draft** seçilir.

**Close Project** açık klasör projesini kapatır. Bağımsız görselde bekleyen
düzenleme varsa **Save and Close** görseli ve projeyi birlikte kaydeder.
Başarısız bir yazma işleminde taslak açık kalır. **Don’t Save** yalnızca
kaydedilmemiş çalışmayı bırakır. **Cancel** ve **Esc** düzenlemeye döner.
Bağlı doku ve maske düzenlemelerinde önce uygulama veya iptal adımını tamamlayın.
Başka bir moda veya Home'a geçerken değişiklik varsa önce yerel kayıt beklenir.
Diskteki sürüm değişmişse geçiş durur. Image, Sprite ve Texture geçişleri aynı
belgenin görünümünü değiştirir.

[Kaynak şeması, sınırlamalar ve kabul kaydı](plans/v0.6.3-editor-home-acceptance.md)

## v0.6.0 Texture F1 · Float SDR görüntü belgesi

Texture Edit kütüphanesi ortak Görsel, Sprite ve Doku görünümünü açar. Sprite
görünümü katman/kare matrisini, Doku görünümü ortası düzenlenebilir 3×3 önizlemeyi
sunar. Sekiz komşu karo birleşik kareyi gösterir. Mesh2D Inspector, bağlı resim
için editörü açabilir. Apply yeni varlık
oluşturabilir, paylaşılan varlığı güncelleyebilir veya kopyayı yalnız seçili
mesh'e bağlayabilir. 3D Base Color ve UV/UDIM kendi tek kare kopya komutlarını
kullanır ve işi başlatmadan önce ve tamamladıktan sonra hedefi doğrular.

Yeni belgeler iç şema v5 ve SDR sRGB RGBA8 giriş/çıkış kullanır. Portable
`chorono-image` paket sürümü 1'dir. v1–v4 Canvas2D görünümüyle açılır. F1'e
geçiş önizlemesi kullanıcı onayında bir kaynak Undo adımı olarak kaydedilir.
Eski katman, kare, işlem ve varlık kimlikleri sürer.

### Prototip yerleşimi

Tasarım referansı `Chorono_Image_Editor_Prototype.html`, SHA-256
`7c4236656c691c616d7e19aa6df70964317479dc3085b0d415b53cf7ee835377`.
Image Editor başlığının altında Dosya–Görünüm komut satırı ve etkin aracın
seçenekleri bulunur. Gruplu araç sütunu soldadır. Ortadaki belge sekmesini
cetvelli tuval ve görünüm seçenekleri izler. Sağda Renk/Palet/Gezgin,
Özellikler/Maske/Efektler ve Katmanlar/Kanallar/Yollar sıralanır. Katman
karışımı, opaklığı ve dolgusu yığının üstünde, katman işlemleri altındadır.
Dar pencerelerde Inspector düğmesi aynı dock'u açar.

Texture Edit masaüstü kabuğunda açıldığında Chorono kimliği ve mod seçici
uygulama başlığındadır. Altındaki Texture çubuğu, belge menülerini,
**Image**, **Sprite** ve **Texture** sekmelerini ve çıktı komutlarını bir araya getirir.
**Document** menüsü kaynak işlemleriyle Undo/Redo'yu içerir. **Back to library**
aynı taslak korumasını kullanır.
Tek başlık düzeni `800b3587` paketinde doğrulandı. Birleşik 5.152 test ve
paketli Texture Home ile Base Color/UV/UDIM kontrolleri geçti.

Araç grubunu sağ tık veya Aşağı ok açar. Space sürükleme sırasında kaydırır,
Alt ile fırça üzerinde tıklamak renk örnekler. Sprite tablosunda hücre
seçmek etkin kare ve katmanı değiştirir. Dolu hücre, kaynak cel'inde kayıtlı
işlem bulunduğunu gösterir. Kanallar yalnız tuval görünümünü değiştirir.
Gezgin, 3D ve çıktı hattı temiz RGBA birleşimini kullanır. Prototipteki
Yollar bölümü F1'de etkin seçime bağlanır.

### Sprite süresi ve hücre işlemleri

Dolu bir hücre seçin. **To** listesinden aynı katmandaki boş bir kareyi seçip
**Copy cel** veya **Move cel** kullanın. Maske kendi karesinde kalır. **Hold**
bir karenin kaç FPS aralığı boyunca görüneceğini belirler. 20 FPS'te 3 aralık
150 ms sürer. Aralık sayısı kare başına 1–60, belge başına en çok 256 olur.
Eski dosyalarda her kare bir aralık sürer. Katman ve kare kimlikleri sıralamadan
etkilenmez. Belgedeki tek cel, sabit hızlı sprite atlasına süre kadar yazılır.
Bu nedenle uzun süreler atlasın piksel sınırına daha erken ulaşabilir. Oyun
karosu içe aktarma her kaynak kare için tek hücre gerektirir.

MCP ve QuickJS'te aynı taslakta `stroke`, `flood`, `levels`, `gainOffsetGamma`,
`hsl` ve `exposure` kullanılabilir. Renk düzeltmeleri F1 profili gerektirir.
`scene.image.edit({draftId,draftRevision,edit:{kind:"setFrameDuration",frameId,ticks:3}})`
seçili kare süresini değiştirir. Her çağrıda önceki yanıtın taslak revizyonunu
kullanın. `scene.image.read` ile kareye göre PNG alın. Yalnızca Apply işlemi
sahneye yazar. Ayrıntılar [araç başvurusunda](../../skills/chorono/references/media-and-output.md#editable-images-and-3d-surfaces).

Katman ve tuval menüleri sağ tık veya Shift+F10 ile açılır. Esc menüyü
kapatıp odağı çağıran denetime döndürür. Katman listesi kompozit sırasını
alttan üste gösterir. Opaklık sürgüsü katman katkısını tuvalde önizler ve
bırakınca tek Undo adımı kaydeder.

Maske küçük resmini seçmek tuvalde siyah-beyaz maske görünümünü açar.
Maske devre dışıyken düzenleme görünümü ham kapsamı gösterir. Tuval altındaki
**Siyah-beyaz maske** kutusu birleşik kareye dönerek maske etkisini renkli
görüntüde denetlemeyi sağlar. PNG, atlas ve bağlı 3D önizlemesi birleşik
kareyi kullanır.

Seçim kenarı belge piksellerinin gerçek kapsamasını izler. Kesikli sınır
%50 ve üstündeki kapsamı, yarı saydam seçim örtüsü yumuşak kenarları gösterir.
Karmaşık sınır çizim bütçesini aşarsa seçim örtüsü görünür kalır. **Dönüştür**
(`T`) seçilmiş pikseller için ölçek ve açı tutamaçlarını açar. Sayısal alanlar
aynı taslağı değiştirir. Uygula tek Undo adımı kaydeder ve birleşik kareyi
kayıtlı kapsama varlığıyla yeniden çizer. Esc taslağı kapatır.

Bu etkileşimlerin paketli Electron testi, boş katmanda elips merkezinin
dolduğunu ve köşenin şeffaf kaldığını piksel okuyarak doğrular. Opaklık
önizlemesi %50 için alfa 128 üretir. %50 yatay ölçekleme seçili içeriğin
genişliğini yarıya indirir ve katman maskesinin siyah örneği konumunu korur.
Tek Undo önceki tuval pikselini getirir. Kış Gezgini, prototipin dört piksel
katmanı ve sekiz karesiyle karşılaştırma kaynağı olarak açıldı.

Arayüz adayı `611b60dd`, prototipin örnek katman ve kareleriyle 1440×900,
1280×800 ve 820×560 ölçülerinde karşılaştırıldı. Chrome'da sol araç sütunu,
sağ panel sırası, renk gradyanı, Alt araçlar klavye akışı, Palet, Alfa
görünümü, Sprite hücre seçimi, 3×3 tekrar ve menüden Undo doğrulandı.
Üretim derlemesi, MCP derlemesi ve 5.152 test geçti. Paketli arm64 Electron'da
`desktop:smoke`, `--texture-home --screenshot` ve
`--texture-bindings --screenshot` geçti. Ev ekranının testi Levels
damlalığından sonra Düzen menüsündeki Undo'yu da kapsar.

- **Kaynak.** `ImageDocumentStore` düzenleme ve Undo sahibidir.
  `sourceReferences` katman/cel görüntülerini ve R8 maske/kapsama asset
  bağımlılıklarını AssetIndex, çakışma eşlemesi ve portable yazıma taşır.
- **Hesap.** `imageDocument/f1` içindeki saf CPU çekirdekleri RGBA8'i
  lineer premultiplied float'a çevirir. Cel, ata matrisiyle belge pikseline
  örneklenir. Canlı efekt yığını → Fill → maske ve Opacity → blend sırası
  kullanılır. Gruplar izole birleşir. Blend seçimi hem blend denkleminin hem
  source-over'un uzayıdır. Tuval Y aşağı, merkez `(x+.5,y+.5)`, pozitif yön
  saat yönünde, blur ve feather uzaklığı belge px birimindedir.
- **Levels.** Master düzeltme R/G/B düzeltmesinden önce çalışır. Efektin
  girişindeki SDR baytlar 256 alfa ağırlıklı histogram kutusuna yazılır.
  Master histogramı ağırlığı üç kanala böler. Master damlalık düz RGB
  ortalamasını, kanal damlalığı kendi baytını kullanır. Auto %1 ve %99
  yüzdeliklerini giriş uçlarına yazar. Gri damlalık normalize `x` için
  `gamma=ln(x)/ln(.5)` uygular. Sıralama veya gamma sınırı ihlalinde
  mevcut ayar korunur. Motion örnek sayısı açık değer girilene kadar
  `max(2,ceil(L)+1)` ile türetilir.
- **Yaşam döngüsü.** `ImageDocumentRenderer` v5 görünümü için 256×256
  çıktı bölgeli CPU işine bağlanır. Filtre halosunun sınırı belgeye aittir.
  Görünüm en son bekleyen isteği korur ve kapanış/eski kimlikte işi iptal eder.
  Kapsamlı hareket önizlemesinin backing'i en fazla 512 px'tir. Tam kare
  ve PNG atlas çıktısı tam çözünürlükte değerlendirilir. PNG kodlayıcı
  straight RGBA byte'larını native premultiplication çevrimi olmadan saklar.
  WebP mevcut native kayıplı profili kullanır.
- **Maske.** Seçim float kapsama taşır. Sayısal maskeyi kullanan kaynak
  işlemi değişmez R8 alfa snapshot referansı kaydeder. Maskede ham kapsam,
  tersleme, Gaussian feather ve density sırasıyla değerlendirilir. Maske
  tüm karelere veya kare kimliğine bağlı olabilir. Canvas kılavuzu, seçim
  örtüsü, repeat ve onion skin sunuma aittir. Pano/Wand/Flood ham cel'i okur.

Algoritma referansı *Chorono Image Editor – Algoritma Sözleşmesi V2*,
1 Aralık 2026, §1–5 ve §7–11, SHA-256
`0cd8bb51d83256d9fc7688b362e416bc3a62af16014ef4716037752ad8d7bcc4`.
2D Efekt Teknik Kitapçığı v1.0 ile §1 s.7–16, B01 s.85–86, B02 s.87–88,
G08 s.163–164 ve §12 s.174–179 üzerinden eşleme yapıldı. Texture V2 Motion
uç noktalarını örnekler ve L=4, N=4 impulse merkezinde 1/6 verir. B02
orta noktalarında bu değer h=1 için 1/4'tür. Operatörler aynı bilinear
örnekleme ilkesini ve ayrı sürümlü tap dizilerini kullanır. Gaussian σ=1
2D impulse merkez referansı 0.15924113, maskeli Multiply referansı 0.38'dir.

### v5 kullanım örneği

```ts
const document = newImageDocument(64, 64, 'Label')
const layerId = document.layers[0].id
const effect = createImageEffect('exposure', imageId())
const next = editImageDocument(document, {
  kind: 'patchLayer',
  id: layerId,
  patch: { effects: [{ ...effect, params: { ...effect.params, ev: 1 } }] },
})
```

F2, [v0.7.0 ana planı](plans/v0.7.0-master-plan.md) ve
[FX0–FX8](plans/v0.7.0-effects-flow-plan.md) içinde CPU/GPU eşliği, efekt
maskesi, Curves, ayar katmanları ve metin/stil ile izlenir. F3, [v0.8.0 ana
planında](plans/v0.8.0-master-plan.md) ICC/HDR, ileri maske, metin ve tile/GPU
işleriyle yer alır. F1 scene oynatımı standart düzleştirilmiş asset'i kullanır.

### F1 kabul kaydı · 1 Aralık 2026

Paketlenen uygulama adayı `7b95455a`, `codex/editor-v0.6.0-texture-f1`.
Birleşik Vitest koşusu `npm test -- --maxWorkers=3` ile 717 dosyada
5.152 test geçti. Üretim Next derlemesi, MCP paketi ve yerel arm64 Electron
paketlemesi tamamlandı.

- Chrome Texture fixture'ında 15 piksel kontrolü ve 2048² worker iptali
  geçti. İptal sonrası bütçe farkı 0 bayt, kalan Texture worker sayısı 0.
  Eski maskeler, piksel taşıma, v5 Exposure ve PNG–atlas kare ofsetleri
  karşılaştırıldı. 1440×900, 1280×800 ve 820×560 ölçülerinde klavye odağı
  ve görünüm geçişi incelendi. Merkez karoya uygulanan fırçanın sekiz
  komşu karo pikseli, Levels Auto ve gri damlalık pikselleri doğrulandı.
- Mesh2D yayınlama testi kopyada hedef mesh'in yerleşim ve örneklemesini,
  geometri ve UV referansını ve diğer mesh'in özgün varlığa bağını
  doğruladı. Paylaşılan güncellemede iki mesh aynı varlık kimliğini korudu.
- Genel `npm run desktop:smoke` koşusu geçti. Masaüstü 3D/UV kontrolleri,
  proje klasörü kaydetme ve portable yeniden açma doğrulandı.
- Paketli `--texture-home --screenshot` kütüphane, taslak koruması, Apply,
  varlığa çift tıklama, Levels doğrulaması ve tek Undo'yu doğruladı.
  `--texture-bindings --screenshot`
  canlı fırça önizlemesini, atamaya özel kopyayı, portable yeniden açmayı,
  UV dikişindeki iki UDIM tile'ını ve GLB piksellerini doğruladı.

## Önceki üretim profili · 28 Kasım 2026

**Bağımsız Texture Mode araçları `codex/editor-v0.6.2`
entegrasyon dalına aittir.** Model ve UV bağlantısının teslim sırası
[v0.6.0 ana planı](plans/v0.6.0-master-plan.md) ve
[UV/Texture planıyla](plans/uv-channel-texture-plan.md) birlikte yürütülür.

Bu çalışma ağacındaki ilk kaynak uygulamasında T0/T1 ve T2'nin sabit-grid sprite
bölümü vardır. Aşağıdaki kullanım bu uygulamaya aittir; v0.6.0 dalına entegrasyon,
release veya paketlenmiş Electron kabulü anlamına gelmez. Modele bağlı düzenleme
bağlamı, canlı model önizlemesi ve doğrudan 3D UV yüzey boyama aşağıda ayrı
geliştirme adımları olarak tanımlanmıştır. Video editörü ayrı teslimdir.

## Paralel çalışma ve devralma — 28 Kasım 2026

- `codex/editor-v0.6.2`, `codex/editor-v0.6.1` dalının `cc20338a` commit'inden
  açıldı. v0.6.1 tabanı korunur; bu oturumun sonraki değişiklikleri v0.6.2'de
  tutulur. Dal adı tek başına yayınlanmış ürün sürümü anlamına gelmez.
- Bu dal ortak bağımsız Texture/Image/Sprite kaynağını, compositor'ını ve taslak
  geçmişini içerir. Mevcut public girişler aşağıdaki Sahipler bölümündedir.
- **Diğer oturumun işi:** v0.6.0'daki mesh, materyal slotu ve UV kanal bağlarını
  bu kaynak editörüne bağlamak; materyalden Edit Texture girişi, Base Color için
  UV kılavuzlu tuval ve canlı 3D sonuç, shared/Make Unique ve iki kapılı GLB kabulü.
  Bu oturum o bağlantıyı veya v0.6.0'daki normal-bake/mesh-map işlerini tekrarlamaz.
- **Birleştirme sahibi diğer oturumdur.** Bu dal kendiliğinden v0.6.0'ı merge
  etmez veya v0.6.0 çalışma ağacına değişiklik yazmaz. Diğer oturum v0.6.2
  değişikliklerini kendi dalına seçici taşıyabilir/birleştirebilir; ilgili ortak
  dosyaların uyarlaması ve birleşik kabul o aday commit'e karşı yapılır.
- Devralırken kaynak belge sürümü, canvas-piksel/Y-down koordinatı, bir stroke
  bir Undo, asset/source lease'leri ve Apply'ın revizyon sınırı korunur. Yeni
  model bağlamı veya PBR kanalları bu sözleşmelere sessizce eklenmez; paylaşılan
  API değişikliği varsa bu belgede ve ilgili testlerde ayrıca kaydedilir.

## v0.6.2 seçili piksel düzenleme profili

Bağımsız Texture Mode'da dikdörtgen seçim ve taşıma üzerine önce pano, sonra
seçili pikselleri döndürme ve ölçekleme uygulanır. Model/UV bağlantısı kendi
tesliminde ilerler.

- **Select (R)** sürüklerken dikdörtgen sınırı gösterir; tuval sınırına kırpıp
  piksel kenarlarına yuvarlar. **Select all** veya tuval odaklı Cmd/Ctrl+A bütün
  tuvali seçer. **Deselect** veya Escape seçimi kaldırır.
- **Move pixels (M)** seçili raster katmanın yalnız seçili cel piksellerini taşır.
  **Move layer (V)** bütün katmanı veya aktif hedef maskeyi taşımayı sürdürür.
  İşlem layer/parent affine'inden geçirilir; döndürülmüş/ölçeklenmiş katmanda da
  seçim ve hareket document-piksel uzayındadır. Maske/katman transform'u değişmez.
- Alt ile sürükleme kopyalar. **Duplicate pixels** seçimi document uzayında
  16 px sağa/aşağı kopyalar. Tuval odaklı ok tuşları 1 px, Shift+ok 10 px taşır;
  Alt+ok aynı kopyalama sözleşmesini kullanır. Seçim sınırı yeni konumu takip eder.
- **Delete pixels** veya Delete/Backspace seçili raster alanını saydamlaştırır.
  Maske hedefinde aynı işlem **Hide selection** olarak alpha'yı siler. Maskenin
  içindeki piksel parçasını taşıma/kopyalama bu profilin dışında; maske için
  bütün maskeyi taşıma ve seçime sınırlı Hide/Reveal kullanılabilir.
- Yakalama kaynak alan silinmeden önce yapılır; örtüşen kaynak/hedef kaybolmaz.
  Hedef source-over ile birleştirilir; yakalanan saydam delikler hedefteki mevcut
  pikselleri silmez. Aktif katmanın ham cel içeriği taşınır; grup birleşimi,
  komşu katmanlar ve katman maskesi piksel parçasına bake edilmez.
- Bir sürükleme tek Undo'dur; preview kaynak veriyi değiştirmez. Escape,
  pointercancel veya değişen kaynak/frame taslağı iptal eder. Undo/Redo kaynak
  görüntüyü geri getirir; seçim çerçevesi geçici UI durumudur ve Undo'ya yazılmaz.
- **Cut pixels**, **Copy pixels** ve **Paste pixels** düğmelerini veya Texture
  Mode içindeki Cmd/Ctrl+X, C, V kısayollarını kullan. Seçili raster cel'i
  kopyala, hedef katmana/kareye geç ya da başka bir kaynak aç ve yapıştır.
  Pano aynı editör oturumunda belgeler arasında tek PNG parçasını saklar.
  Kesme önce parçayı yakalar ve işlem başarılı olduğunda panoyu günceller.
  Kesme ve yapıştırma ayrı ayrı bir Undo adımıdır. Yapıştırma kaynak konumunu
  korur. Parça sığmıyorsa başlangıç konumunu hedef tuvale göre ayarlar.
  Hedefte fazla kalan pikseller raster sınırında kırpılır.
- **Transform pixels** ile seçimin merkezinden döndür veya X/Y ölçeğini yüzde
  olarak ayrı ayrı gir. Pozitif açı saat yönündedir. Önizlemeyi **Apply
  transform** ile tek adımda uygula. **Cancel transform** veya Escape önizlemeyi
  iptal eder. Dönüşümden sonra dikdörtgen seçim, dönen parçanın tuval içindeki
  sınır kutusunu kapsar. Katman ve grup transform'ları ile maskeler korunur.
- **Lasso (L)** serbest çizilen alanı kapatır. Seçimin içbükey çizgileri fırça,
  dolgu, silme, pano ve seçili piksel dönüşümlerinde korunur. 2D ve Texture
  Mode aynı `LassoPath` örnekleyicisini ve ortak nokta-içeride testini kullanır.
- **Magic Wand (W)** tıklanan pikselden başlayarak aynı veya tolerans içindeki
  rengi paylaşan dört yönlü komşuları seçer. Delikler ve ayrı adalar korunur.
- **Flood Fill (G)** aynı bağlı bölgeyi geçerli Color ve Opacity ile doldurur.
  Etkin seçim varsa sadece seçim içinden ulaşılabilen pikselleri doldurur.
  Bir dolgu bir Undo adımıdır.
- Magic Wand ve Flood Fill seçili raster katmanın o sprite karesindeki ham
  RGBA piksellerini örnekler. Tolerans her renk ve alpha kanalı için 0–255
  aralığındadır. Grup birleşimi, komşu katmanlar, maskeler ve onion skin
  örneklemeye katılmaz. Bir seçim sınırı varsa Flood Fill piksel kapsamının
  en az yarısını seçili kabul eder.

**Kaynak sürümü ve devralma.** Düz seçili piksel taşıma belgeyi v2'ye,
afin yapıştırma ve dönüşüm gerektiğinde v3'e, bileşik seçim sınırı
kullanan düzenlemeler v4'e yükseltir. Okuyucu v1–v4 belgeleri kabul eder.
Standalone paket zarfı v1'dir ve yapıştırılmış PNG'leri gömülü kaynak
varlığı olarak içerir. Texture Mode panosu tarayıcı sayfası yenilenince
boşalır. Sahne playback'i düz image/sprite varlığını kullanır.

`selection.ts` belge seçimini local clip, delta ve gerekirse matrise
dönüştürür. `renderPixelMove.ts` ortak yüzey havuzuyla yakalama, silme ve
birleştirme yapar. `clipboard.ts` aynı compositor ve çıktı bütçesiyle seçili
bölgeyi PNG olarak kodlar. `sampleRasterRegion.ts` aktif cel'i geçici bir
yüzeye açar. Sınır izleme ve renk eşleşmesi `connectedPixels.ts` içindedir.
Kaydedilen tarif, seçili bölgenin halkalarını saklar. Magic Wand seçimi ve
örnekleme buffer'ları geçici kalır.


## Kullanım

1. Masaüstü başlığındaki **Image Editor**, projenin kayıtlı görüntü ve
   sprite çalışmalarını galeride açar. Mevcut bir kartı seç veya **New
   image** ile tam sayfa oluşturma formuna geç. Belge adını boş bırakırsan
   mevcut adlarla çakışmayan bir örnek ad atanır. Tuval boyutunu ve
   **Animated sprite** için kare sayısı ile FPS'yi seç.
2. **Create image** ayarları düzenleme tuvaline taşır. Statik görüntüler
   en fazla 4096 × 4096 px, sprite kareleri 2048 × 2048 px olabilir.
   **Save as Asset** belgeyi projeye kaydeder ve galeriye döner.
   Kartın **…** düğmesi, sağ tık menüsü ve **Shift+F10** kısayolu
   **Rename…**, **Duplicate** ve **Delete…** seçeneklerini açar. Kopya yeni
   varlık ve belge kimlikleriyle açılır. Görüntüyü sahne, arka plan, başka
   bir belge veya 3D materyal kullanıyorsa önce bağlantıyı kaldırın.
   Silme işlemini galerideki **Undo** düğmesiyle veya **Cmd/Ctrl+Z** ile geri alın.
   Tarayıcıdaki **Texture View** alanında **New texture / sprite** ile boş
   bir belge oluşturabilirsin. Assets panelindeki bir image/spriteSheet
   nesnesine çift tıklamak veya **Edit texture** eylemini kullanmak aynı
   kaynağı açar.
3. Brush/Eraser ile çiz; Size, Color, Hardness, Opacity ve Flow kullan. Kalem
   pointer pressure değeri dab yarıçapını etkiler; farede basınç 1'dir.
   Layers içinde raster/grup ekle, sırala, grupla, kilitle, gizle, dönüştür.
4. **Add mask → Hide mask / Reveal mask** ile alpha maskesini boya.
   Invert, Enabled, Feather, Linked ve Mask view kullanılabilir. Unlink/relink
   maskenin yerleşimini korur; Move layer aktif hedef maskeyse maskeyi taşır.
5. Kare şeridinde Blank/Duplicate/Delete/Earlier/Later, Onion ve Play/FPS kullan.
   Her kare aynı tuval boyutu ve origin'i korur; çizim ve maskeler cel bazındadır.
6. **Save source** katmanlı `.choronoimage.json`, **PNG/WebP** seçili temiz kare,
   **Sprite sheet** bütün karelerin sabit-grid atlasını indirir. **Open source**
   veya Texture View'daki **Open source document** kaynağı geri açar.
7. **Apply & return** kaynak tarifini ve düz önizlemeyi sahneye tek Undo olarak
   uygular. Varsayılan yeni asset'tir. Açılmış asset için **Update shared asset**
   açıkça seçilirse bütün kullanımları güncellenir. **Add to scene** isteğe bağlı
   image veya frameSequence katmanı ekler. Yeni asset ile eski kullanımların
   değiştirilmemesi, paylaşılan kaynak düzenleme güvenliğinin varsayılanıdır.

Yatay ve dikey cetveller belge pikselini gösterir. Cetvel şeritleri viewport
kenarında sabittir. Zoom, Pan ve kaydırma tuvali hareket ettirdiğinde işaretler
tuvalin ekrandaki konumunu izler. **Fit** yakınlaştırmayı sığdırır ve kaydırma
konumunu tuvalin başlangıcına getirir.

- Üst cetvelden dikey, sol cetvelden yatay kılavuz çek. Kılavuz konumu tam
  belge pikseline yuvarlanır. Sürüklerken Escape işlemi iptal eder. Bırakılan
  kılavuz tek Undo adımı olarak kaydedilir.
- Cetvel köşesindeki **+**, ortak Guide controls panelini açar. Buradan
  konum, görünürlük ve kilidi düzenle veya bir kılavuzu sil. Panel açıkken
  kilitsiz çizgiyi doğrudan sürükleyebilirsin.
- **Snap to guides**, dikdörtgen seçim uçlarını, Lasso örneklerini ve
  sürüklenen piksel seçiminin kenarlarını görünür kılavuzlara yaklaştırır.
  Ortak 2D snap motoru 12 CSS pikseli tolerans olarak kullanır. Kilitli
  kılavuz yakalama hedefi olarak kalır. Yakalanan çizgi sarı görünür.
- **Grid settings** ile ızgarayı göster, tam belge pikseli cinsinden aralığını
  ayarla ve katmanların önüne ya da arkasına al. **Snap to grid** ızgara
  görünürken seçim uçlarını ve taşınan seçimin sol üst köşesini hizalar.
  **Snap to pixel**, her eksende kılavuz veya ızgara yakalaması olmadığı
  durumda en yakın piksel kenarına yuvarlar. Grid görünümü ve aralığı
  Texture Mode tercihleri olarak saklanır; bu tercihler kaynak ve PNG
  çıktısının içeriğine girmez.
- Kılavuzlar `editorGuides` alanında Texture Mode belgesine kaydedilir.
  Sprite kareleri aynı kılavuzları paylaşır. PNG ve sprite sheet çıktıları
  belgenin raster içeriğinden üretilir.
  2D ve Texture Mode cetveli, çizgi ve yönetim bileşenlerini, native
  pointer sahipliğini ve snap çözümünü paylaşır.

Standalone `/texture` aynı oluştur/aç/çiz/kaydet/export ekranıdır; ana sahnenin
asset listesini veya Apply'ını taşımaz. Taslaklar otomatik diske kaydedilmez.
Back/New kirli taslağı bırakırken Keep editing/Discard sunar.

Kısayollar: B fırça, E silgi, R dikdörtgen seçim, V katman/hedef maske taşıma,
M seçili pikselleri taşı, Alt-sürükle kopyala, H veya orta fare pan, Cmd/Ctrl+Z Undo, Shift+Cmd/Ctrl+Z Redo, Cmd/Ctrl+S kaynak
indirme. Escape aktif stroke'u iptal eder; bir stroke tek geçmiş adımıdır.

## Düzenleme bağlamları — v0.6.0 geliştirme kararı

**Bağımsız doku** ve **modele bağlı doku**, aynı Texture Mode'un iki düzenleme
bağlamıdır. İkinci bir katman/boyama motoru veya ayrı texture asset türü
oluşturulmaz. Bir doku birden fazla modelde kullanılabildiğinden, kaynak belgeye
tek bir `modelId` veya `isModelTexture` bayrağı eklenmez. Materyal bağlantısı
tüketiciye aittir; editör açılırken seçili kullanım bağlamı ayrıca taşınır.
**UVW Map** (`⌘2`) aynı çalışma alanında **UV Layout** tuvalini ve
Inspector’daki **Textures** bölümünü barındırır. `⌘3` bu bölümü gösterir.
Önizleme ve atlas paneli aynı UV kanalını ve karoyu izler. **Show texture in UV
Layout**, görüntünün tuvaldeki görünürlüğünü değiştirir. UV çizgileri görünür
kalır ve 3D yüzey materyali kendi grafiğinden örneklenir.

- **Textures** bölümünde bir materyal yuvası ve **Base Color**, **Normal**,
  **Roughness**, **Metallic**, **Occlusion**, **Emission** girişlerinden biri
  seçilebilir. Atanmış görüntüler satırda materyal ve giriş adıyla gösterilir.
  **Open in Material** ilgili yuvayı açar ve çıkışın tam girişine odaklanır.
  Materyal girdisi görüntüleri tile 1001’de kayıtlıdır. **Atlas Reference**
  diğer karolardaki veya aynı karodaki bağımsız UV referansları için kullanılır.
- Görüntü satırındaki **Edit**, uygulamanın ana **Texture Edit** modunu
  açar. 3D önizleme yalnızca seçili modeli gösterir. UV çizgileri yardımcı
  katmandır. **Save & return**, görüntü kopyasını ve seçili bağlantısını tek
  sahne taslak adımında yayınlar, ardından aynı UVW Map bağlamına döner.
- İçe aktarılan GLB/glTF modelinin ilgili UV kanalında doğrudan kullanılan
  görüntüler **Embedded image** olarak görünür. Görüntü satırını seçerek
  UV çizgilerinin altında görüntüleyin veya **Edit Texture** ile özgün
  çözünürlüğünde açın. Kaydedilen düzenleme, seçili materyal girişine ait
  bir proje kopyasıdır. Kaynak model dosyası ve aynı görüntüyü kullanan diğer
  materyal yuvaları kendi görüntülerini korur. Düzenlenebilir görüntü boyutu
  en fazla 4096 × 4096 pikseldir. Örneklemesi kaydırılmış, ölçeklenmiş veya
  döndürülmüş girişlerde (örneğin `KHR_texture_transform`) atlas özgün
  görüntüyü gösterir ve **Edit Texture** devre dışı kalır. Kaydedilen kopya
  Texture Set’in karo ve örnekleme kurallarını kullanır. GLB/glTF kaynağının
  unit tile dışındaki sarma ve filtre ayarları kopyaya aktarılmaz.
- Önizleme etkin viewport kamerasından başlar. Sürükleme orbit, Shift veya orta
  tuşla sürükleme pan ve tekerlek zoom yapar. Reset view açılış kamerasına döner.
- Texture Edit'in **3D Preview** paneli bir sekme olarak sürüklenebilir.
  **Open 3D Preview in Window** ayrı bir masaüstü penceresi açar. **Dock panel**
  paneli kayıtlı yerine getirir. **Dock as tab…** ile **Image viewport** veya
  **Inspector** grubuna eklenir. Kamera ve boyama taslağı panel yerleşiminden ayrıdır.
- **UV Layout → Add texture…** içinde yuva ve giriş seçilir. Girişte başka
  bir görüntü bağlıysa adı kaynak seçiminden önce gösterilir. **Create Texture**
  etkin karonun ölçülerinde Image Editor taslağı açar, **Asset Library…**
  projedeki bir görüntüyü bağlar ve **Import Image…** yerel dosya ekler.
  Varsayılan yüzeyle açılan bir yerel ya da içe aktarılmış yuvada materyal
  ve görüntü ataması tek geri alma adımında oluşturulur. GLB’deki mevcut
  açık materyal yuvalarının adresleri korunur.
- Atama sonrası **Texture Preview** seçilir. Üstteki küçük önizlemeler etkin
  UV kanalındaki yuva ve girişleri, gömülü görüntüleri ve seçili karonun atlas
  referanslarını gösterir. **Edit Texture** seçili kaynağı, izole model ve mevcut
  UV seçimiyle açar. **Save & return** aynı görüntünün önizlemesine döner.
- **Material → Base Color image → Asset Library…** seçili materyal yuvasına
  statik bir proje görüntüsü bağlar. **Import Image…**, yerel görüntüyü alıp
  aynı adımda yuvaya bağlar. Kütüphaneden 3D Viewport'a sürükleme,
  imleç altındaki görünür yüzeyin materyal yuvasını hedefler. Bağ görüntü
  varlığını paylaşabilir. **Edit Texture**, düzenlemeyi bu yuvaya özel bir
  kopya olarak uygular. Yüzey eşlemesi 1001 karosunu kullanır.
- Atlas dokusunda Apply, düzenlenebilir bir kopyayı hedef karo bağlantısına
  tek bir 3D taslak Undo adımında yazar. Material Texture Set içinden açılan
  Base Color belgesi, kendi materyal slotunun bağlantısını aynı kayıt akışıyla
  günceller. Her iki işlemde proje kaynağı **Apply & return** ile uygulanır.
- Atlas önizlemesinin geçici örnekleyicisi editöre aittir. Inspector, Timeline,
  Wire Parameters, State Machine, MCP ve SceneAPI için yeni alan veya işlem
  eklenmez. Player ve export mevcut materyal ve Texture Set kaynaklarını
  kullanır. Atlas bağlantısı ve yeni düzenlenebilir görüntü normal taşınabilir
  proje kaydıyla geri açılır.

Önizleme, UV atlasıyla aynı `uvTileOrigin` hesabını kullanır. Örneğin 1013
karosunun başlangıcı U=2, V=1'dir. Render adaptörü glTF’nin aşağı yönlü V
koordinatını atlasın yukarı yönlü V koordinatına çevirir ve bu karonun içindeki
pikselleri canlı tuvalden okur. Diğer karolar mevcut materyali örnekler.
[3D Teknik El Kitabı, §10.7–10.8 ve §11.1](references/chorono-3d-teknik-el-kitabi-v1.pdf)

**UV Layout araçları.** Klavye odağı atlas içindeyken W, E ve R hareket,
döndürme ve ölçek araçlarını açar. 1–4 ile Vertex, Edge, Face ve Island seçilir.
V seçim, B kutu seçim, Esc temizleme, G görünüm seçenekleri ve T doku
görünürlüğüdür. P ve Shift+P pin ekler ve kaldırır. L Live Unwrap, C Cut,
S Stitch ve Shift+S Weld işlemlerini açar. Araç ipuçları ve Keyboard Shortcuts
penceresinin UV Layout bölümü aynı kayıtları kullanır.

UV Layout’ta **Select UVs** ile tıklayarak tek bileşen, kutu sürükleyerek
birden fazla bileşen seçilir. **Circle select UV** ve **Lasso select UV** alan
seçiminin şeklini değiştirir. Shift veya ⌘ seçime ekler, Alt çıkarır.
**Sync UV selection** açıkken UV Layout ve 3D Viewport seçimleri birbirini izler.
UVW Map, etkin modeli ayrı bir görünümde kadraja alır ve orbit merkezini
modelin sınırlarından hesaplar. 3D Viewport’ta **Square**, **Circle** ve
**Lasso** etkin UV bileşenini öne bakan yüzlerin üzerinden seçer.

Face, Vertex, Edge ve Island seçimlerinde Move,
Rotate ve Scale tutamaçları U/V düzleminde görünür. Etkin bileşen modu
düğmesine tekrar tıklamak seçimi temizler. Sync Selection açıkken 3D yüzey
seçimi UV karşılığını, atlas seçimi model karşılığını vurgular. Texture Edit
3D önizlemesi atlas seçimini gösterir. Inspector tek yüzeyde Face ID, çoklu
seçimde adet gösterir. Pin, Cut, Stitch ve Weld aynı mesh ve kanalı kullanır.
Tek karolu atlas, UV'ler birim karonun dışına taşındığında ızgarayı ve
etkin checker desenini komşu tekrar alanlarına uzatır. Seçili yüz kendi
U/V koordinatında görünür. Sürükleme boyunca görünüm ölçeği sabit kalır.
İşlem bitince atlas yeni sınırları çerçeveler. UDIM karo listesi yalnızca
proje kaynağında tanımlı karoları gösterir.

**Checker ve paketleme.** Checker background, sekiz hücreli deseni atlasın
altında gösterir. Show on Model aynı deseni seçili modelin etkin UV kanalında
tekrarlar. Bu örnekleyici viewport'a aittir. Pack UV Islands, seçili veya
uygun adaları karonun piksel boyutu, ada aralığı ve kenar payına göre sınar.
Fit to Tile gerektiğinde serbest adaları aynı oranda küçültür.
Preserve Texel Density seçili hedefte mevcut ölçekte arama yapar.

**Projeksiyon ve içe aktarılan mesh.** Project, 3D Viewport'ta görünen
gizmo çerçevesinden etkin UV kanalına önizleme üretir. Apply tek taslak
Undo adımıdır. Projeksiyondan sonra seçili yüz atlas üzerinde düzenlenebilir.
Modifiers içindeki UVW Map, eşleme ve gizmo ayarlarını
portable projede saklar. Bir glTF mesh'i için bu profil mevcut UV
özniteliğini ve en fazla 8.192 vertex ile 8.192 üçgeni kullanır. Gizmo
hareketleri modelin kaynak koordinatlarına göre saklanır ve projeksiyon
çerçevesini değiştirir. Real-world size
ve üç bileşenli XYZ checker native mesh profilinde sunulur.

Aşağıdaki geliştirme hedefleri, mevcut girişlere ek olarak planlanan davranışları açıklar.

| Bağlam | Çalışma alanı | Kaynak ve tüketici |
| --- | --- | --- |
| **Bağımsız doku** | Mevcut 2D çizim tuvali, Layers, maske ve sprite kareleri | Model zorunluluğu olmadan oluşturulan/açılan ortak doku belgesi |
| **Modele bağlı doku** | Yan yana 3D model önizlemesi ve UV çizgileri gösterilen 2D doku tuvali | Aynı belge + seçili model/mesh, materyal slotu ve UV kanalının kullanım bağlamı |

### Giriş, görünüm ve kaynak paylaşımı

- Texture View/Assets üzerinden açılan kaynak bağımsız düzenlenebilir. Bilinen
  model kullanımları listelenir; kullanıcı ilgili kullanımı seçerek modele bağlı
  bağlama geçebilir. Birden fazla kullanım varsa rastgele model seçilmez.
- 3D modelin materyal slotundaki **Edit texture** girişi doğru model, materyal,
  doku ve UV bağlamıyla aynı Texture Mode'u açar. Bağlı doku yoksa yeni kaynak
  oluşturma/var olanı seçme ve geçerli UV bağı kurma açık işlemlerdir.
- Model önizlemesi orbit/pan/zoom ve mesh çizgisi gösterimini desteklemelidir.
  2D tuvalde boyarken seçili materyalde sonuç canlı görünmelidir. Etkin model,
  mesh, materyal kanalı ve UV seti görünür olmalı; önizleme kamerası modelin
  kayıtlı kamerasını veya geometrisini değiştirmemelidir.
- UV çizgileri açılıp kapatılan yardımcı katmandır; boyama kaynağına, PNG/WebP'ye
  veya sprite-sheet çıktısına işlenmez. UV'si eksik/geçersiz hedefte bağlama ve
  yüzey boyama açık tanıyla engellenir; bağımsız doku düzenleme kullanılabilir.
- **Paylaşılan kaynağı güncelle** bütün kullanımları etkiler. **Bu kullanım için
  kopya oluştur** belge/asset'i ayırır ve yalnız seçili materyal slotunu yeniden
  bağlar. Her iki işlem de kapsamını göstermeli; varsayılan kaynak koruması
  mevcut yeni-asset Apply davranışıyla uyumlu kalmalıdır.
- Taslak önizleme geçicidir. Apply, kaynak/preview ile gerekli materyal bağını
  tek atomik Undo adımında yayınlar; vazgeçmek taslak GPU kaynağını bırakır ve
  kayıtlı materyali değiştirmez. Model, asset veya UV revizyonu değişmişse eski
  taslak sessizce uygulanmaz. Katmanlı kaynak bağımsız kaydedilebilir; model
  kullanım bağları sahne/proje verisinde saklanır.

### Geliştirme sırası ve sorumluluklar

1. **Materyal–doku bağlantısı:** Bu çalışma ağacındaki `ModelMaterial` gömülü
   doku indeksleri kullanır. v0.6.0 entegrasyonunda mevcut UV/slot sözleşmeleri
   yeniden okunup ortak image asset/belge referansı için uygun adaptör eklenir;
   eski glTF kaynakları ve UV anlamı korunur. Model/mesh kimliği, model asset
   revizyonu, materyal/slot, doku asset'i ve UV kanal kimliği/revizyonu açık
   çözümlenir. Bunlar önerilen sorumluluklardır; burada yeni public API ilan edilmez.
2. **2D boyama + canlı 3D sonuç:** `ImageDocumentStore` ve compositor ortak kalır.
   `src/components/imageEditor/` bağlam seçimi ve bölünmüş görünümü yönetir;
   model/UV domain'i geometri ve UV sorgusunu, render adaptörü önizleme doku
   yükleme/güncellemeyi üstlenir. Modeli her fırça hareketinde tekrar import etme
   veya PNG encode etme yolu kurulmaz. Geçici canvas/GPU kaynakları scene JSON
   ve Undo dışında, bütçeli lease/dispose yaşam döngüsünde tutulur.
3. **Doğrudan model yüzeyine boyama:** Görünen/deforme yüzeyde hit → face/corner
   UV → tuval pikseli dönüşümü, seam, overlap/mirror, wrap ve padding politikaları
   eklenir. Aynı stroke/maske/Undo motoruna giriş sağlar. Yalnız canlı model
   önizlemesinin eklenmesi bu aşamanın tamamlandığı anlamına gelmez.

İlk model bağlantısının kabulü base-color doku üzerinden yapılır. Normal,
roughness, metalness ve diğer veri kanalları renk uzayı/precision sözleşmeleri
ve ayrı kabul gerektirir; RGB boyama desteğinden otomatik türetilmez. Sprite
karelerinin 3D materyalde animasyonla oynatılması da ayrı tüketici yeteneğidir.

### Yeni bağlam için kabul kapıları — henüz çalıştırılmadı

- Aynı kaynağı bağımsız açma ve materyal slotundan bağlamlı açma; 2D görünüm,
  katmanlar, maskeler ve kaynak kimliği korunur.
- UV kılavuzu altında boyanan işaretin doğru model yüzeyinde canlı görünmesi;
  orbit sırasında doğrulanması ve kılavuzun dışa aktarılan görüntüye karışmaması.
- Aynı dokuyu kullanan iki modelde shared güncelleme ve yalnız bir kullanım için
  kopyalama; Apply/Undo/Redo, vazgeçme, portable kaydet/aç ve normal render çıktısı.
- Eksik UV, değişen topoloji/UV/asset revizyonu, silinen hedef, iptal ve geç gelen
  decode/render sonucu; yanlış modele uygulama veya kaynak sızıntısı olmaması.
- Doğrudan yüzey fırçası tesliminde ayrıca seam geçişi, mirrored/overlap UV ve
  deforme geometri üzerinde doğru hit/UV kabulü. v0.6.0 birleşik adayında eski
  bağımsız doku ve 2D sahne regresyonları da çalıştırılır.

## Sahipler ve veri akışı

- `src/lib/asset/imageDocument/types.ts`: v1/v2 serializable belge; sabit frame ve
  layer kimlikleri, raster/group, affine Transform, cel işlem tarifleri ve
  alpha maskeleri. Piksel/GPU/DOM/decoder buffer'ı scene JSON'da tutulmaz.
- `validation.ts`, `operations.ts`: pure doğrulama ve immutable komut hesabı.
  Parent cycle, tekil olmayan matris, kayıp frame/source, yinelenen kimlik ve
  replay bütçesi ihlali yayınlanmadan reddedilir. Kaynak sırası arkadan öne;
  Katman paneli ve Sprite cel satırları aynı alttan üste kaynak sırasını
  kullanır. Öne al ve Arkaya al, katmanı kendi grubundaki komşusuyla değiştirir.
  Parent seçimi local transform'u korur.
- `ImageDocumentStore.ts`: taslağın source/history sahibi. En çok 32 Undo,
  16 MiB ölçülen tarif geçmişi; Undo/Redo tam immutable snapshot döndürür.
  AssetSourceOwner URL pinleri current/past/future boyunca yaşar. start/stop
  StrictMode tekrarına dayanır. Editörün sahne Undo'sundan bağımsızdır.
- `coordinates.ts`: document/layer/parent/mask uzayı affine dönüşümleri;
  `brush.ts`: olay sıklığından bağımsız dab aralığı ve pressure yarıçapı.
  Bütün konumlar tuval pikseli, Y aşağı; açı derece. Legacy 2D sözleşmesi korunur.
- `ImageDocumentRenderer.ts`: tek Canvas2D compositor. Tuval, thumbnail ve çıktı
  aynı hesapla çizilir. Katman/grup opacity, normal/multiply/screen, source-local
  seçim ve alpha maskeleri izole scratch üzerinde hesaplanır. RenderSurfacePool
  lease'leri hata dahil bırakılır. Mask alpha inversion mevcut MaskRenderer ile
  `mask/invertMaskAlpha.ts` üzerinden paylaşılır.
- `output.ts`: VisualAssetService decode lease'leri, AssetSourcePool pinleri ve
  ortak OutputResources/encoder/BoundedTextReader. İptal native encode bitmeden
  buffer'ı serbest bırakmaz; stale sonuç tüketilmez. Portable kaynak, sahnenin
  `embedAssetSourcesInScope` dönüştürücüsünü kullanarak orijinal görüntüyü gömer.
- `sceneAdapter.ts`: sıradan bitmap'i immutable ayrı source asset'e çevirir;
  önizleme yeniden kaynak olarak kendi kendisini boyamaz. Apply kaynak, bağımlı
  asset'ler, önizleme ve isteğe bağlı katmanı atomik yayınlar. Karşı sahne/revizyon
  değişirse UI taslağı koruyup Apply'ı reddeder. Preview üretimi tamamlanmadan
  kaynak değiştirilmez. Shared image/sprite tür değişimi veya atlas boyutu
  değişimi mevcut kullanımları bozmak yerine yeni asset gerektirir.
- `src/components/imageEditor/`: Texture View tarayıcısı, Mode orkestrasyonu,
  tuval pointer capture, Layers ve frame şeridi. Ana editör mode/scene değişmez.
  Genel image/sprite kaynakları Assets panelinden aynı ekrana girer.
- `Asset.editableImage` additive kaynak alanıdır. Scene parse ve atomic authoring
  boundary doğrular. AssetIndex gizli kare kaynaklarını ve frameSequence asset'ini
  sayar; cleanup kullanılan kaynakları orphan saymaz. Clone/instance katmanları
  mevcut asset referansını paylaşır; yeni asset Apply ile bağımsız kaynak üretilir.

Örnek native kaynak hesabı (yeni MCP aracı değildir):

```ts
import { newImageDocument, editImageDocument, imageId } from '@/lib/asset/imageDocument'
const source = newImageDocument(256, 256, 'Leaf')
const painted = editImageDocument(source, {
  kind: 'operation', id: source.layers[0].id, frame: source.frames[0], mask: false,
  operation: { kind: 'stroke', id: imageId(), mode: 'paint', color: '#22aa66',
    size: 16, opacity: 1, flow: 1, hardness: .7,
    points: [{ x: 40, y: 40, pressure: 1 }, { x: 100, y: 80, pressure: 1 }] },
})
```

## Destek profili ve sınırlar

- Canvas2D platform renk/premultiplication ve 8-bit alpha profili; bağımsız
  linear/HDR/CMYK veya height/normal/roughness kanal editor'ü yok.
- Maksimum 2048×2048 tuval, 64 layer, 64 frame, 10.000 işlem, 100.000 toplam
  kaynak noktası, stroke başına 4096 nokta. Replay 100.000 dab/stroke ve
  250.000 dab/frame sınırını aşarsa açık tanı verir. Uzun üretimlerde raster
  tile checkpoint altyapısı ayrı çalışma gerektirir; sessiz kalite düşürülmez.
- Kaynak girişi 128 asset / metadata'da 64 MiB encoded input ve ölçülen JSON
  sınırıyla kabul edilir. Portable package en çok 48 MiB input, 32 Mi karakter;
  tek embed edilen dosya ortak 16 MiB sınırındadır. Fiziksel process RAM tavanı
  iddia edilmez. Kullanılmayan geçmişler URL pinlerini bırakır.
- Dikdörtgen, Lasso ve Magic Wand seçim sınırları fırça, silgi, dolgu ve
  seçili piksel işlemlerinde kullanılabilir. Move layer bütün katmanı veya
  maskeyi taşır. Bileşik sınırlar işlem başına 32.768 ve kaynak belge başına
  100.000 köşe ile sınırlıdır. Warp ve PSD ayrı teslimlerdir.
- Katman ve grup scratch alanı tuval boyutuyla sınırlı; dışarıdaki pikseli sonra
  geri getiren sonsuz tuval veya sınır dışı group içerik tutulmaz.
- PNG/JPEG/WebP/AVIF içe aktarılır; alfa maskesi kıvrım çizim kaynağıdır.
  Sıradan spriteSheet dosyası grid bilinmeden tek bitmap olarak açılır;
  bu ekranda üretilmiş editable sprite'lar kareleriyle yeniden açılır.
- Sprite çıktı sabit grid ve FPS; image sequence/trimmed atlas, değişken kare
  süresi ve ayrı pivot authoring yok. Tuval origin'i registration'dır.
- 2D mesh mevcut texture asset atama yoluyla düz çıktıyı tüketir. Modele bağlı
  bağlam seçimi, model–materyal–belge adaptörü ve canlı 3D doku önizlemesi bu
  ilk uygulamada yoktur; yukarıdaki v0.6.0 geliştirme adımlarıdır. Deforme 3D
  yüzeyde UV brush/seam/UV1, material kanal katmanları ve bake henüz teslim
  değildir. Video Editor, otomatik rüzgâr/saç, contact/ayak izi ve vertex Z ayrı
  plan teslimleridir. Dinamik yüzey maskesi bu alpha editörle tamamlanmış sayılmaz.
- Yeni MCP/Script image-drawing aracı eklenmedi. Editör UI native hesaplarını
  kullanır; normal image/frameSequence playback sözleşmesi değişmez. Bu kayıt
  Player/SDK sürümlerine yeni bir destek iddiası getirmez; authoring tarifini
  tüketiciler yok sayabilir, düz preview standart asset olarak kalır.

## Kabul ve tekrar çalıştırma

### v0.6.2 — Texture Mode grid ve piksel snap

Doğrulanan kaynak `c76c450d` (`codex/editor-v0.6.2-texture-tools`).

- Üretim `/texture` ekranında Chrome ile 32 px ızgara, katman önü/arkası,
  Fit ve 850 px kompakt görünüm denetlendi. Artboard ve ızgara ölçümleri,
  167 × 140 CSS px çift eksenli pan ve yüksek zoom sonrasında aynı kaldı.
- Dikdörtgen seçim ve seçili pikselleri taşıma grid'e oturdu. Lasso ve
  dikdörtgen uçları piksel snap ile tam belge piksellerine yuvarlandı.
  Yakın/uzak grid hedefleri, kılavuzun eşit mesafedeki önceliği ve
  grid görünürlüğünün snap üzerindeki etkisi doğrulandı.
- Grid ayarları yeni belge açıldığında korundu. PNG'de beklenen saydam ve
  boyalı pikseller bulundu. Kaynak paketinde kılavuz verisi doğrulandı.
  Önceki kılavuz ve snap akışı ile gerçek 2D viewport kabulündeki 19
  kontrol geçti.
- `npm test -- --maxWorkers=4 --testTimeout=15000` **615 dosya ve 4386 test**
  ile geçti. `npm run mcp:build` ve `npm run build` tamamlandı.

### v0.6.2 — Texture Mode kılavuzları ve snap

Doğrulanan kaynak `6016e3dd` (`codex/editor-v0.6.2-texture-tools`).

- Üretim `/texture` ekranında Chrome ile iki cetvelden kılavuz ekleme,
  Escape ile iptal, mevcut kılavuzu sürükleme, kilit ve görünürlük,
  tek adım Undo/Redo ve kalıcı kimlikler doğrulandı.
- Dikdörtgen ve Lasso seçimi ile seçili piksel taşıma kılavuzlara yapıştı.
  Yakalama işareti, kapatma düğmesi, gizli ve kilitli kılavuzların davranışı
  ve zoom/pan sonrası sabit ekran toleransı denetlendi.
- Kılavuzlar iki sprite karesinde ortak kaldı. Kaynak kaydet/aç sonrası çizgiler
  ve kimlikler korundu. PNG pikselleri ve 850 px genişlikte görünüm kontrol
  edildi.
- 2D editörün seçim, cetvel ve kılavuz kabulündeki **19 kontrol** geçti.
  Texture Mode Lasso, Wand, Flood Fill, pano ve sprite akışları tekrar
  çalıştırıldı. `npm test -- --maxWorkers=4 --testTimeout=15000` **615 dosya
  ve 4385 test** ile geçti. `npm run mcp:build` ve `npm run build` tamamlandı.

### v0.6.2 — Texture Mode cetvelleri

Doğrulanan kaynak `5110716c` (`codex/editor-v0.6.2-texture-tools`).

- Üretim `/texture` ekranında 1440 ve 850 px genişlikte, DPR 2 ile
  karşılaştırma yapıldı. Zoom in/out, çift eksenli sürükleme ve tekerlek
  kaydırması, Fit ve 960 × 320 piksel yeni belge dahil 10 durumda yatay ve
  dikey işaretlerin tuvalden farkı 0,02 CSS pikselin altında kaldı.
- Cetveller viewport kenarlarında sabit kaldı. Pan sırasında 280 × 170 CSS
  piksel sürükleme aynı kaydırma mesafesini verdi. Cetveldeki iki işaretin
  kesişimine çizilen fırça izi beklenen belge pikselinde doğrulandı. Fit
  düğmesi yatay kaydırmada erişilebildi ve kaydırma konumunu sıfırladı.
- `node scripts/perf/layout-interactions.mjs /tmp/chorono-2d-layout-qa` ile
  hazırlanan 2D editör kabulünde seçim, viewport, cetvel ve kılavuz
  davranışları için **19 kontrol** geçti. Texture Mode Lasso, Magic Wand,
  Flood Fill, pano ve sprite kareleri de tekrar denetlendi.
- `npm test -- --maxWorkers=4 --testTimeout=15000` **613 dosya ve 4375 test**
  ile geçti. `npm run mcp:build` ve `npm run build` tamamlandı.

### v0.6.2 — Lasso, Magic Wand ve Flood Fill kabulü

Doğrulanan kaynak `0233e385` (`codex/editor-v0.6.2-texture-tools`).

- Üretim derlemesinin `/texture` ekranında Chrome ile içbükey Lasso seçimi
  dolduruldu. Kopya öteleme uygulanmış katmana ve boş sprite karesine
  yapıştırıldı. Kesme sonrasında girintideki pikseller ve Undo denetlendi.
- Magic Wand 0 ve 5 toleransta aynı ve yakın rengi ayırdı. İç boşluk, aynı
  renkte ayrı ada ve üst katmandaki görsel örneklemeye katılmadı. Kopya
  iki sprite karesinde ayrı ayrı denetlendi.
- Flood Fill bir karede renk değiştirirken başka kareyi, ayrı adayı ve üst
  katmanı korudu. Etkin Lasso sınırının dışında tıklama işlemsiz kaldı.
  Undo/Redo, v4 kaynak açma ve PNG pikselleri yeniden kontrol edildi.
- 850 px arayüzde Lasso, Magic Wand, Flood Fill ve tolerans görünür kaldı.
  Önceki pano/dönüşüm akışları ve 13 Canvas kontrolü geçti.
- `npm test -- --maxWorkers=4 --testTimeout=15000` **613 dosya ve 4375 test**
  ile geçti. Odaklı dört dosya, 25 test geçti. `npm run mcp:build` ve
  `npm run build` tamamlandı.

### v0.6.2 — pano ve dönüşüm kabulü

Doğrulanan kaynak `7d2ef9e9`. Çalışma ağacı `codex/editor-v0.6.2` tabanından
açılan `codex/editor-v0.6.2-texture-tools` dalıdır.

- Üretim derlemesinin `/texture` ekranında Chrome ile bir raster cel'den
  kopyalandı. X konumu değiştirilmiş başka katmana, boş sprite karesine ve
  yeniden açılan ayrı belgeye yapıştırıldı. Kaynak kare, hedef konum, saydamlık,
  kesme ve Undo/Redo örnek piksellerle denetlendi.
- Bir seçimin saat yönünde 90° dönüşü önizlendi ve Escape ile iptal edildi.
  X %200/Y %50 ölçek uygulandı. Tek Undo/Redo, v3 kaynak dosyasını kaydet/aç
  ve 850 px genişlikte Apply/Cancel doğrulandı.
- Yapıştırılan PNG kaynak paketinde gömülü olarak açıldı. İki PNG çıktısında
  renk ve alpha örnekleri karşılaştırıldı. Aynı işlemler
  `node scripts/perf/texture.mjs /tmp/chorono-texture-qa` ile hazırlanan gerçek
  editör test ekranında da geçti. Önceki yerel Canvas kontrolleri 13/13 geçti.
- `npm test -- --maxWorkers=4 --testTimeout=15000` **612 dosya ve 4371 test**
  ile geçti. Tam koşuda yerel render köprüsü testine 127.0.0.1 erişimi verildi.
  `npm run mcp:build` ve `npm run build` geçti. Paketli Electron ve 3D UV
  bağlamı kendi kabul akışlarını kullanır.

### v0.6.2 — seçili piksel düzenleme kabulü

Doğrulanan kaynak adayı: `45eb57a6` (`codex/editor-v0.6.2`).

- `npm test -- --maxWorkers=4`: **609 dosya / 4352 test geçti**.
  `imageDocument` odaklı kaynak testleri ayrıca 2 dosya / 14 test geçti;
  seçim normalleştirme, tam parent/layer affine dönüşümü, atomik Undo, v1/v2
  ayrımı, kilit/grup/maske reddi ve portable kaynak roundtrip kapsanır.
- `npm run mcp:build` ve `npm run build`: geçti. Var olan CJS worker
  `import.meta`, package.json named-export ve Browserslist uyarıları sürer.
  İlk denemede dolan diskin yalnız bu çalışma ağacındaki yeniden üretilebilir
  `.next/cache` alanı temizlendi; sonuçlar temizleme sonrası başarılı koşuya aittir.
- `node scripts/perf/texture.mjs /tmp/chorono-v062-texture-qa` ile gerçek UI'da
  çizim, dikdörtgen seçim çerçevesi, seçili parça sürükleme, Undo/Redo,
  Shift+ok taşıma, Duplicate pixels, Delete pixels ve silmeyi Undo doğrulandı.
  v2 kaynak dosyası indirildi/yeniden açıldı, sahneye uygulandı ve portable sahne
  roundtrip sonrası normal sahne PNG çıktısı üretildi; çıktı uyarısı 0.
- Aynı acceptance ekranındaki native Canvas kontrolleri **13/13** geçti.
  Önceki 7 kontrole ek olarak parçayı taşırken geri kalan cel'i koruma, kopyada
  kaynağı koruma, örtüşen alanı silmeden önce yakalama, Undo/Redo pixel eşitliği
  ve encode edilmiş frame'de taşımanın korunması doğrulandı.
- Bu kabul bağımsız Texture Mode'a aittir. Diğer oturumun model/UV bağlamı,
  paketlenmiş Electron ve farklı Player/SDK tüketicileri için kabul yapılmadı.

### İlk uygulamanın tarihsel kabulü

İlk uygulamanın tarihsel kaynak adayı: `31d9c2e3`; o tarihte
`codex/editor-v0.10.0` çalışma dalında doğrulandı. Bu eski dal adı hedef sürüm
değildir. Aşağıdaki sonuçlar yalnız o commit'in koduna aittir; modele bağlı
düzenlemenin veya `codex/editor-v0.6.0` birleşik sürüm adayının kabulü sayılmaz.
v0.6.0 entegrasyonundan sonra kontroller ilgili yeni commit'e karşı kaydedilir.

- `npm test -- --maxWorkers=4`: 608 dosya / 4347 test geçti.
- `npm run compat:check -- --workspace ..`: geçti; mevcut package sürüm ve
  capability kayıtları değişmedi. Bu yalnız deklarasyon audit'idir;
  Player/SDK üzerinde yeni görüntü kabulü yapılmış değildir.
- `npm run mcp:build`: geçti; mevcut CJS worker `import.meta` uyarıları sürer.
- `npm run build`: geçti; mevcut package.json named-export/Browserslist
  uyarıları sürer. Bu checkout'ta Next server kapalıyken çalıştırıldı.
- `node scripts/perf/texture.mjs /tmp/chorono-texture-qa` ve yerel statik host:
  gerçek UI'da fırça, tek Undo/Redo, maskede gizleme, frame duplicate ve farklı
  frame çizimi, onion, play/stop, source Save/Open, Apply/scene Undo/Redo,
  portable sahne roundtrip, çift tıklamayla kaynağı açma, Mode içinde yeni
  128×96 tuval ve PNG indirme doğrulandı. Mevcut normal sahne raster export'u
  sprite'ı çizdi, çıktı uyarısı 0. Varsayılan tuval açılışta Fit yapar.
- Özel acceptance ekranındaki **Pixel acceptance** gerçek native Canvas üzerinde
  mask hide/invert, blank frame bağımsızlığı, ilk karenin korunması, group opacity,
  seçim clip'i ve encode edilmiş atlas kare/mask pixel kontrollerinin 7'sini geçti.
  Bu kontroller normal unit suite'i taklit etmez; gerçek Canvas+encoder kullanır.
- Yalnız bu checkout'un browser/native Canvas profili doğrulandı. Paketlenmiş
  Electron, donanım kalem sürücüsü ve farklı Player/SDK uygulamaları denenmedi.

Plan: [kalan üretim ve yüzey etkileşimi](production-authoring-and-surface-plan.md).
