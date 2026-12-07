# 3D Animation Timeline, Dope Sheet ve Curve Editor planı

**5 Aralık 2026 görünüm güncellemesi.** Kurulum için **IK / Rig** ayrı
çalışma alanıdır ve **Animation** öncesinde görünür. Skeleton, Skin ve
Pose / Face seçili yerel modeli veya içe aktarılmış örneği odaklar. Animation
tüm sahneyi gösterir ve seçili klipte kayıtlı karakter kontrollerini, kameraları
ve ışıkları düzenler. Bu belge özel timeline ve kanal sözleşmesinin sahibidir.
[Birleşik karakter planı](3d-animation-character-plan.md)

**5 Aralık 2026 belge uzlaştırması.** Yerel kopyadaki eski tek Animation
alanı önerisi, yukarıdaki güncel kurulum/klip ayrımıyla güncellenmiştir.
Auto Key, Motion Paths, Dope Sheet ve Curve Editor uygulama kayıtları
korunur. [Karşılaştırma ve geri alınabilir eski metinler](../../acceptance/editor-v060-local-documents-2026-12-05.json)

**Durum:** ilk uygulama, 16 Kasım 2026. Özel 3D klip, kanal sahipliği,
Timeline/Dope Sheet/Curve Editor ve aşağıdaki kayıtlı kanallar çalışır. Son
bölümdeki ileri kabul maddeleri ayrıca izlenir.

Q4 kapsamındaki yeni rig, klip ve constraint düzenleyicileri için
[el kitabı uygulama dizini](3d-technical-handbook-index.md) ve
[3D UI sözleşmeleri](3d-ui-contracts.md) kullanılır. İlgili zaman, key/clip
ve bağımlılık örnekleri [el kitabı §§16–17, s. 66–72](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=66)
içindedir. Kodlama mevcut `timeMs` değerlendirme sınırına bağlanır.

**16 Kasım görünüm güncellemesi:** Animation dock, seçili 3D nesnenin kendi
özellik ve anahtarlarını gösterir; seçimsiz durumda 3D sahne özeti gösterilir.
Timeline nesne özeti, Dope Sheet nesne → özellik grubu → kanal satırları ve
Curve Editor aynı nesnenin sayısal kanallarını kullanır. Sol eğri listesinde
görünürlük seçimi yalnız UI durumudur; renk/boolean anahtarları Dope Sheet'te
kalır. `modelTrackScope.ts` kararlı primitive/node ID'lerine göre kapsamı
belirler; dış 2D `transform` yolu kabul edilmez. `ModelCurveEditor.tsx`, ortak
`CurveEditor`'ın sayısal algoritmalarını yeniden yazmadan tam hedef filtresi ve
kompakt grafik yerleşimi sağlar. Seçim veya panel düzeni sahne JSON'una girmez.
Kullanım: nesneyi Scene Explorer/viewport'ta seç, Animation'da özel klibi aç,
Properties'te bir kanalın key düğmesine veya Set Key'e bas, Dope Sheet'te
özellikleri aç ve Curve Editor'da sayısal eğrileri düzenle. Panel ayırıcıyla
timeline yüksekliği ayarlanabilir.

## Animation çalışma alanı ve düzenleme davranışı

- **Layout** dört düzen sunar. Timeline ve Dope Sheet, viewport altında
  açılır. Curve Editor viewport'un sağında açılır. Timeline + Curves bu
  yerleşimleri aynı anda gösterir. Dört düzen aynı seçili nesneyi, klibi,
  playhead'i ve anahtar seçimini kullanır. Panel ölçüleri ve düzen tercihi
  yerel görünüm ayarıdır.
- Bir klip seçildiğinde **Auto Key** açılabilir. Başlangıç durumu kapalıdır.
  Açıkken viewport çerçevesi kırmızı ve düğme etkin görünür. Kayıt, değişen
  geçerli kanallara klibin yerel `timeMs` değerinde anahtar yazar veya
  aynı zamandaki anahtarı günceller. Sürükleme ve sayısal alan hareketleri
  tamamlandığında bir Undo adımı oluşur. Inspector elmasları ve Set Key
  her iki durumda da kullanılabilir. İlk anahtar mevcut klip tutma
  davranışına tabidir.
- Auto Key kapalıyken Move, düzenlenen nesnenin seçili klipteki mevcut
  konum değerlerine `istenen − örneklenen` farkını ekler. Aynı fark kayıtlı
  taban konumuna uygulanır. Anahtar kimliği, zaman, easing ve diğer kanallar
  korunur. Örneğin taban 2, örnek 5, yeni konum 6 ise 2 ve 8 konum
  anahtarları 3 ve 9 olur. Anahtarlanmış dönme gibi diğer kanallar Inspector
  elması, Timeline veya Auto Key ile düzenlenir.
- **C** menüsü kameraları listeler ve **Add Camera** ile
  **Create Camera from View** sunar. Kamera kartı etkin kareyi çizdirir ve
  seçildiğinde viewport bakışını değiştirir. Render kamera ataması
  Inspector'daki mevcut sahne ayarından yapılır.
- **Motion Paths** etkin klipteki konumu örnekler. Ekranda görünen anahtar
  zamanında bir noktayı sürüklemek XYZ konumunu aynı yerel zamanda
  günceller. Örneğin 90° Y dönüşü ve 2 ölçek altında `(1, 0, 0)` yerel
  konumu `(10, 0, 0)` sahne ötelemesiyle dünya uzayında `(10, 0, −2)`
  olur. Yerel nesne, kamera, ışık ve içe aktarılmış örnekler desteklenir.
  glTF düğümünde düzenleme farkı örneklenen parent dönüşümüyle yerel
  uzaya çevrilir. Normalizasyon, kalibrasyon ve hareketli parent dikkate
  alınır. Kilitli düğümün anahtarına gidilebilir. **Ghost** duraklatılmış karede
  seçili geometrinin önceki üç kare örneğini geçici olarak çizer.
  Hareket izi, hayalet kareler ve kamera küçük resimleri kaynak JSON'a girmez.
- Rig kurulumu statik kaynak pozu üzerinden çalışır. Animation kayıtlı
  Face Rig rolleri ile IK target/pole ofsetlerini ve influence değerini
  kullanır. Kameranın veya ışığın sahneden silinmesi ve IK eşlemesinin
  kaldırılması, o kaynağa ait özel anahtarları aynı Undo adımında kaldırır.
  Kayıtlı anahtarlar ortak kare değerlendirmesinden geçer. Auto Key, layout
  ve overlay için MCP, SceneAPI veya dışa aktarma komutu eklenmez.
- **Curve Editor** sayısal aralığa Sine, seed'li Noise ve Expression
  uygular. Önizleme ardından **Bake to Keys** sonucu bir Undo adımında
  klibin anahtarlarına yazar. Tangent profilleri, sayısal anahtar araçları
  ve desteklenen Out of Range ayarları özel 3D klipte açılır.
  [Curve araçlarının kapsamı](../procedural-authoring.md)
- **Dope Sheet** Insert, Insert Hold, Delete, Reverse, Scale Time ve
  aralık kopyala/yapıştır işlemlerini klibin kanallarında çalıştırır.
  Yumuşak seçim, range tutamaçları ve zaman notları yerel zaman
  sözleşmesini kullanır. Ortak 2D panelin ses satırları 3D özel klibin
  kaynak şemasına girmez. [Dope Sheet sözleşmesi](../../../src/lib/dope-sheet/README.md)

3D teknik el kitabı §16.1 ve §16.2 ortak veri ve etkin Auto Key durumunu,
§16.6 ise dünya uzayındaki hareket izini tarif eder. Buradaki portabl kaynak
mevcut milisaniye sözleşmesini kullanır. [3D teknik el kitabı, s. 66–70](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=66)

## Uygulanan giriş noktaları

- `src/components/detail/ModelContentTimeline.tsx` üç 3D görünümü, ortak
  playhead'i ve kapsamlı Set Key eylemini sunar. `ModelContentKeys.tsx` 3D
  nesne/özellik ağacını ortak timeline sürükleme ve key komutlarına bağlar.
  `ModelAnimationKeyContext.tsx` yalnız Animation alanında, seçili klip varken
  Properties alanının tek kanallı key düğmelerini açar.
- `src/lib/model3d/animation/modelChannels.ts` mevcut kaynak için açık kanal
  listesidir; `modelPrimitiveChannels.ts` primitive ID yolunu okur, yazar ve
  yalnız render karesinde dizi indeksine çevirir. `ModelClipDraft` bu özel
  yolları `model3d.animation.version: 2` ile kaydeder; eski v1 klipleri aynı
  anlamda okur. Scene JSON ve Undo'da UI seçimi veya örneklenmiş kare tutulmaz.
- Ana 2D Timeline `model3d` alanını dışlamayı sürdürür. 3D dock yalnız modelin
  özel klibini açar; aynı sahnede 2D transform ve 3D Z keyleri birlikte
  değerlendirilir. Box silindiğinde ona ait özel trackler aynı yerel işlemde
  kaldırılır. Mevcut geometri sahibi en çok 16 primitive tutar ve her türetilmiş
  mesh için kaynak bütçesi lease'i kullanır; geometri değişince eski mesh
  bırakılır.

**Kalan sınırlar:** Çok sayıda hareketli ölçüde frame başına mesh yeniden
üretimi için performans profili ve çoklu frame önbelleği yoktur. Imported asset
revizyonunu yeniden bağlama arayüzü ve primitive kopyasında key kopyalama eylemi
ayrı çalışmadır. Curve Editor boolean/renk keylerini sayısal eğriye dönüştürmez;
bu keyler Timeline ve Dope Sheet'te düzenlenir. Animasyonlu topoloji,
modifier parametreleri ve native glTF kemik key dönüşümü kapsam dışıdır.

## Amaç ve mevcut temel

Animation çalışma alanındaki alt panel, seçili 3D sahnenin **özel içerik klibini**
düzenleyecek. X/Y yanında **Z** konum, dönüş ve uygun node ölçek kanalları
görünür ve keylenebilir olacak. 3D sahnenin dışındaki 2D kutu transform/opacity
keyleri bu panelde görünmeyecek; onlar ana 2D Timeline'da kalacak. İki klibin
değeri aynı çıktı karesinde mevcut frame değerlendirme sırasıyla birleşecek.

Mevcut `ModelContentTimeline` özel klip, seçili nesnenin kanal ağacı,
Set Key, Dope Sheet ve Curve görünümünü sunar. `MODEL_CONTENT_PATHS`
sahne yerleşimi ve çıktı kamerasını, `modelContentPaths` imported
instance/node için XYZ kanallarını tanır. Yerel primitive kanalları
kararlı nesne adresleriyle çözülür. `ModelClipDraft` iç klipleri ana
Timeline'dan ayrı sahiplenir.

## Görünüm ve etkileşim

- Animation alanının alt dock paneli **Timeline / Dope Sheet / Curve Editor**
  sekmelerini, tek klip seçimini, playhead'i ve seçili key kümesini paylaşır.
  Viewport, Scene Explorer ve Properties aynı nesne seçimini kullanır; timeline
  satırına tıklamak 3D nesneyi seçer. Panel düzeni yalnız yerel görünüm durumudur.
- Sol hiyerarşi `Scene > object/instance > node > Transform/Geometry/Camera/
  Light/Material > property > X/Y/Z` biçimindedir. Yalnız mevcut 3D kaynak
  nesneleri ve seçili özel klibin kanalları listelenir. Boş key satırı, key
  eklenebilen seçili özellik için gösterilebilir. Nesne adı değişince etiket
  değişir; key hedefi kararlı ID ile aynı kalır.
- X kırmızı, Y yeşil, Z mavi kullanılır. Dope Sheet grup satırında özet elmas,
  alt satırlarda gerçek keyler; Curve Editor'da sayısal kanalların eğrileri ve
  birimleri görünür. Farklı birimli değerlerde eksen/normalize seçeneği
  belirtilir. Boolean ve renk keyleri Dope Sheet'te görünür; eğri editöründe
  sayısal Y değerleri gibi gösterilmez. 2D ana şerit/renkler 3D dock'a taşınmaz.
- Properties'te keylenebilir alanın yanında mevcut zamanda key var/yok durumu
  ve tek kanallı **Set Key** eylemi bulunur. Üst Set Key seçili nesnenin veya
  seçili kanal grubunun uygun alanlarına uygulanır; `All` bütün 3D sahneye
  sessizce key basmaz. Seçili klipte **Auto Key** açıkken değişen uygun alanlar
  yerel zamanda key yazar. Kapalıyken yukarıdaki taban poz ve konum key'i
  taşıma davranışı geçerlidir. Klip yokken alan statik kaynağı düzenler.
  İnceleme kamerası ve viewport gezinmesi key yazmaz.
- Key sürükleme, çoklu seçim, silme, easing, numerik değer düzenleme, Undo,
  Cancel/Apply ve tek ana Undo adımı mevcut ortak Timeline komutlarıyla çalışır.
  Clip seçimi, panel açık/kapalı durumu ve seçili keyler kaynakta tutulmaz.

## Kanal sözleşmesi

Yalnız açık kayıtlı kanallar keylenir; herhangi bir `model3d.*` yolunu kabul
eden genel wildcard eklenmez. Kaynak değerleri metre (imported node yerel glTF
birimi), dönüşler XYZ Euler derece, ölçek boyutsuzdur. UI cm/in/px gösterebilir;
key değeri kaynak biriminde saklanır. Mevcut derece keyleri bileşen bazında
enterpole edilir; açı sarması otomatik değiştirilmez, tam tur için açık değer
kullanılır. Eski kliplerin anlamı korunur.

| Hedef | Planlanan keylenebilir alanlar | Değer türü / sınır |
| --- | --- | --- |
| 3D sahne ve imported instance | Position XYZ, Rotation XYZ, Scale | Sayı; mevcut güvenli aralık ve birimler |
| Imported node | Position/Rotation/Scale XYZ, Visible | Sayı veya kesikli boolean; native clip'in sahip olduğu TRS kanalı ayrıca keylenemez |
| Authored Box/Sphere/Cylinder/Cone/Plane | Position XYZ, Rotation XYZ, Scale, Visible | Kararlı `object.id` hedefi; ilk genişletme |
| Çıktı kamerası | Yaw, Pitch, Roll, Distance, FOV, Target XYZ, ortho height | Sayı; kamera sınırları; inspection kamera hariç |
| Primitive geometri | Width/Height/Depth/Radius | Topolojiyi koruyan pozitif sayı; frame başına türetilmiş mesh ve bütçe kontrolü |
| Işık ve ortam | Işık Position XYZ, ambient/key intensity, environment intensity/exposure ve renkler | Sayı veya türlenmiş renk |
| Materyal | Color, roughness, metalness, opacity | Türlenmiş renk veya [0,1] sayı; mevcut materyal/asset revizyonuna bağlı |
| Native animasyon | Desteklenen `native.timeMs` | Mevcut sayı kanalı; klip seçimi, trim, speed ve loop yapısal ayar kalır |

Nesne adı, asset/texture seçimi, primitive türü ve segment/topoloji sayısı,
freeze, editör hide/izolasyon, render-exclude ayarı, viewport/grid tercihi,
modifier sırası ve bilinmeyen PBR alanları keylenmez. İleride modifier
parametresi eklenecekse kendi kayıtlı kanal tanımı, sahiplik ve değerlendirme
adaptörüyle açılır; eksik algoritma için çalışan key düğmesi gösterilmez.

## Kimlik, sahiplik ve frame akışı

- Primitive key hedefi dizi indeksi değil **kararlı `object.id`** taşır.
  `modeling.objects[]` kaynağı değiştirilmeden, model kanalı okuma/yazma ve
  render-frame projection için ID çözümleyen ayrı adaptör kullanılır. Generic
  `readPropertyPath`/`writePropertyPath` veya ana 2D key komutları dizinin
  sırasına bağlanmaz. Silinen hedef açık tanı verir; başka primitive'e geçmez.
- `modelChannels`, validator, `modelEditBase`, `useModelClipEditor`,
  `modelContentFrame` ve render materialization aynı kayıtlı kanal tanımına
  dayanır. Inspector değişimi yalnız gerçekten düzenlenen leaf'e key yazar;
  örneklenmiş kardeş değerleri static base'e geri koyar. `sampleModelChannel`
  sayı/boolean/renk için türlenmiş doğrulama yapar; renk enterpolasyonunda
  mevcut ortak typed-value algoritması kullanılır.
- Ana 2D Timeline'ın `model3d` dışlama kuralı korunur. 3D paneli yalnız bound
  owner ve seçili iç klibi okur; 2D `transform`, opacity ve diğer katman keyleri
  çizilmez veya toplu işlemlere alınmaz. Curve Editor'ın mevcut content context'i
  korunur; Dope Sheet'e aynı context/owner/clip kapısı eklenir. Görünüm filtresi
  tek başına yetki sayılmaz; her komut kaynak tarafında tekrar doğrulanır.
- Parametre/Wire, turntable, native TRS ve dış key çakışmaları mevcut tek-yazar
  kuralıyla reddedilir. Primitive silme ilgili keyleri aynı yerel Undo adımında
  kaldırır; Undo geri getirir. Kopyalama yeni nesne ID'sine keyleri yalnız açık
  kopyalama eylemiyle yeniden hedefler. Imported asset revizyonu değişirse
  node/material hedefi isimle otomatik bağlanmaz; tanı gösterilir.
- Yeni hedef/tür kayıtları için `model3d.animation.version: 2` kullanılır;
  v1 klipleri doğrudan okunur ve ilk yeni kanal keylenene dek yeniden yazılmaz.
  `Model3DData.version: 4` ve mevcut dış sahne Timeline biçimi korunabilir.
  Runtime/GPU nesneleri, örneklenmiş frame ve UI seçimi JSON'a girmez.

## Uygulama sırası

1. **Görünüm ve mevcut XYZ:** Alt panelde üç sekme, ortak transport/key seçimi,
   3D nesne/kanal ağacı, eksen renkleri ve gerçek content-context Dope Sheet.
   Önce mevcut sahne, kamera ve imported node XYZ keyleriyle uçtan uca doğrula.
   Bu aşamada kaynak biçimi değişmez.
2. **Primitive TRS ve görünürlük:** ID tabanlı kanal adaptörü, inspector key
   göstergesi, playback/render/export, silme/kopyalama ve v2 klip validasyonu.
3. **Diğer özellikler:** Topolojiyi koruyan primitive ölçüleri, ışık/ortam ve
   materyal sayı/renk kanalları. Değişen geometri için bounded cache/lease ve
   modifier girdisi değişirse açık yeniden bağlama tanısı. Sayısal olmayan
   kanallar yalnız desteklendiği editör görünümünde açılır.

## Kabul

- Aynı sahnede dış 2D `transform.x` ve iç 3D `position.z` keyi: 2D panel yalnız
  dışı, 3D Timeline/Dope/Curve yalnız içi gösterir; çıktı ikisini birlikte
  değerlendirir. Başka 2D katman keyleri 3D seçim/toplu silmeye girmez.
- Box ve imported node için X/Y/Z ayrı key, çoklu key taşıma, tek Undo; kamera
  Target Z ve Rotation Z keyleri scrub, loop, geriye seek, iki projection ve
  kaydet/aç sonrasında aynı kareyi üretir. Eksen etiketleri ve birimler doğrudur.
- Seçili primitive silinince hayalet key kalmaz; Undo geri getirir. ID değişimi,
  asset revizyonu veya sürücü çakışması yanlış hedefe yazmak yerine tanı verir.
- Ölçü/rengi animasyonlu nesnede viewport, raster ve export aynı frame'i verir;
  CPU/GPU kaynakları seek/loop/Cancel sonrasında bırakılır. Eski v1 klip ve
  ana 2D Timeline keyleri byte/semantik olarak korunur.
- Her aşamadan sonra ilgili invariant ve adapter testleri, gerçek tarayıcıda
  Timeline/Dope/Curve görünümü, `npm test`, `npm run mcp:build` ve sunucu kapalıyken
  `npm run build` çalıştırılır.

**Kapsam sınırı:** Native glTF bone keylerini Chorono keylerine topluca dönüştürme,
animasyonlu topoloji ve yeni 2D katman türü bu timeline alt planında yoktur.
Rig ve weight kurulumu **IK / Rig** çalışma alanında görünür. Karakter
geliştirme kapsamı birleşik planda AN-F1 olarak izlenir.
AN-F1 scalar/quaternion skeleton/face kanalları ve basit crossfade ekler;
eski Euler derece keyleri korunur. Genel Motion Layer Manager, maskeli
Mixer ve time-warp editörü AN-F2’dir. Mevcut Curve Editor kaldırılmaz.
