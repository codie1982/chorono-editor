# Mouse ile primitive ve Shape oluşturma

28 Kasım 2026 · `codex/editor-v0.6.3` · **IC-A/B/C/D tamamlandı; kabul adayı `cb097f5a`.**
İş: `CREATE-3D-001`. Bu kullanıcı isteği, kabul edilmiş mesh/modifier paketine
eklenen yeni bir etkileşim işidir. Q2 öncesinde ele alınır.

## Planın başlangıcı ve başvurular

Bu bölüm `744a151b` plan commit’indeki başlangıcı anlatır. Güncel kaynak ve
UI sözleşmesi aşağıdaki **Uygulama ve bakım** bölümündedir.

Mevcut [ModelAddMenu](../../../../components/detail/model3d/ModelAddMenu.tsx)
bir primitive seçilince doğrudan `onAddPrimitive` çağırır.
[ModelDetailWorkspace](../../../../components/detail/ModelDetailWorkspace.tsx)
`addPrimitive` ile varsayılan boyutta nesneyi hemen ekler. Menüdeki hold/hover,
alt tür açmak içindir; taban/yükseklik çizimi değildir.
[Kaynak](../poly/primitiveSource.ts) Box, Sphere, Cylinder, Cone, Plane taşır.
3D'de bağımsız Rectangle/Circle/Ellipse Shape kaydı henüz yoktur; modifier
içindeki Curve3D profili, bağımsız Scene Explorer nesnesi sayılmaz.

İncelenen kitap bölümleri:

- [Ana el kitabı](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf):
  §2.3 s.7 kaynak/cache ayrımı, §3.1–3.2 s.9 koordinat/birim/pivot,
  §4.1–4.3 s.11–12 ekran/bağlam, §5.6 s.20 atomik doğrulama/Undo.
- [Model Edit / Modifier kitabı](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf):
  §2 s.4 kalıcı kimlik ve tolerans, §3 s.5 uzay/picking,
  §4 s.6 Armed/Preview/Commit/Cancel, O02 s.10 parametrik kaynak/Convert.

Kitaplar genel sözleşme referansıdır. Aşağıdaki taban→yükseklik ve elipsin
iki eksenli çizimi kullanıcının bu isteğiyle belirlenmiştir; kitapta hazır
uygulanmış akış veya zorunlu primitive mouse reçetesi varmış gibi sunulmaz.

## Çizim davranışı

Menüde tür seçmek **çizim aracını hazırlar**, henüz nesne eklemez. Menü kapanır,
aktif viewport odaklanır, crosshair ve adım açıklaması görünür. Başarılı çizimden
sonra aynı araç yeni nesne için hazır kalır; Select veya Esc aracı kapatır.

| Tür | İlk basma / sürükleme | İlk mouse-up | Sonraki hareket / bitiş |
| --- | --- | --- | --- |
| Box | Çalışma düzleminde karşılıklı iki köşeyle taban en/boyunu çiz. | Taban sabitlenir; nesne henüz Commit olmaz. | Tuş basılı olmadan normal yönünde yüksekliği ayarla; ikinci sol tık bitirir. |
| Cylinder | Merkezden taban yarıçapını çiz. | Merkez/yarıçap sabitlenir. | Yükseklik ayarla; ikinci sol tık bitirir. |
| Cone | Merkezden taban yarıçapını çiz. | Taban sabitlenir. | Tepe yüksekliği ayarla; ikinci sol tık bitirir. Mevcut cone üst yarıçapı sıfırdır. |
| Sphere | Merkezden yarıçap çiz. | Geçerliyse tamamlanır. | Ek yükseklik adımı yoktur. |
| Plane | Düzlemde karşı köşeye sürükle. | Geçerliyse tamamlanır. | Kalınlık/yükseklik adımı yoktur. |
| Rectangle Shape | Düzlemde karşı köşeye sürükle. | Geçerliyse tamamlanır. | Kapalı, düzenlenebilir eğri oluşur. |
| Circle Shape | Merkezden yarıçap çiz. | Geçerliyse tamamlanır. | Kapalı eğri oluşur. |
| Ellipse Shape | Merkezden birinci yarı ekseni çiz. | Merkez, eksen yönü ve birinci yarıçap sabitlenir. | Aynı düzlemde birinci eksene dik ikinci yarıçapı ayarla; ikinci sol tık bitirir. |

Box, Plane ve Rectangle tabanı çizilirken **⌘** iki düzlem boyutunu eşitler,
**Shift** ilk basış noktasını merkez yapar. Birlikte tutunca kare taban
merkezden genişler. Son pointer-up örneği tabanı sabitler. Box yüksekliği
bir sonraki adımda ayarlanır.

Elipsin ikinci adımı yükseklik değildir. İlk eksenin serbest yönü elipsin düzlem
içindeki dönüşünü belirler. İkinci nokta o eksene dik doğrultuya izdüşürülür.
Tek tıkla gizli varsayılan hacim oluşturulmaz. Sayısal oluşturma/düzenleme aynı
parametrelerle erişilebilir kalır; kullanıcı mouse olmadan da ölçü girebilir.

## Çalışma düzlemi ve matematik

Çizim araçlarında açık `Taban düzlemi: XY / XZ / YZ` seçimi bulunur. Başlangıçta
aktif grid kullanılır; bugünkü grid XZ'dir. **XY seçilince yükseklik Z** olur;
XZ'de Y, YZ'de X olur. Araç düzlemi ve son tercih viewport ayarıdır.
Başlatılan hareket kendi düzlemini/kamera/pane/birim snapshot'ını sabitler.

Mevcut sahne Y-up/metre sözleşmesinde kalır. Hesap düzlemi ortonormal
`(u,v,n)` bazı ve `n=u×v` kullanır; pozitif normal seçimi açıktır:
XY için `(X,Y,Z)`, XZ için `(X,−Z,Y)`, YZ için `(Y,Z,X)`.
Sahne placement dönüşümü varsa kesişim onun açık tersiyle scene-local
metreye çevrilir; tekil/nonfinite dönüşüm çizimi başlatmaz. 2D'ye genel z alanı
eklemek veya scene/world vektörlerini cast etmek çözüm değildir.

- Ekran CSS koordinatı ve inspection camera'dan ışın üretilir. Düzlem noktası
  `o`, normal `n` için `t=n·(o−rayOrigin)/(n·rayDirection)`.
  Paralel/arkada kalan/kırpılmış kesişimde yeni örnek reddedilir; geometri sıçramaz.
- `a=(p−o)·u`, `b=(p−o)·v`. Box/Plane/Rectangle boyutları iki köşenin
  normalize min/max farkıdır; bütün sürükleme yönlerinde boyut pozitiftir.
  Kare kısıtı iki bileşenin mutlak değerini `max(|a|, |b|)` yapar ve yönlerini
  korur. Merkezden çizim, karşı köşeyi ilk snap noktasına göre yansıtır.
  Örneğin XZ düzleminde `(2, 0, −1)` metreye basıp `(−1, 0, 0)` metreye
  ⌘+Shift ile sürüklemek `(2, 0, −1)` merkezli 6×6 m taban üretir.
  Circle/Cylinder/Cone yarıçapı düzlemde merkez ile uç arasındaki mesafedir.
- Hacim yüksekliği işaretlidir. Mouse-up noktasına göre başlangıç yüksekliği
  tam sıfırdır; ilk serbest hareket eski mouse delta'sını yeniden kullanmaz.
  Normal ile kamera ışınının en yakın doğru parametresi sabit başlangıçtan
  fark alınarak çözülür. Normalin ekranda çöktüğü üst/ön görünümde,
  [projectScenePoint](../../inspection/sceneTargetProjection.ts)'in taban
  derinliğindeki metre/CSS-piksel değeriyle `h=(yRelease−y)·metresPerPixel`
  dikey sürükleme fallback'i kullanılır; görünür yükseklik etiketi bunu belirtir.
  Sayısal yükseklik her görünümde çalışır. Kamera değişimi aktif çizimi iptal eder.
- Kaynak boyutu `abs(h)`, nesne merkezi `baseCenter+n·h/2` olur. Kaynak
  primitive'in yerel +Y ekseni `sign(h)·n` yönüne rijit döndürülür; yerel
  +X ekseni u, +Z ekseni `u×(sign(h)·n)` olur. Böylece negatif yükseklikte
  **Cone tabanı yerinde kalır**, tepe aşağı gider; negatif scale gerekmez.
  Euler derece alanlarına dönüşüm mevcut XYZ placement sözleşmesine uyar.
- Elips için `e1=normalize(firstEnd−center)`, `e2=n×e1`,
  `r1=|firstEnd−center|`, `r2=abs((cursor−center)·e2)`.
  [createEllipseSpline](../../../spline/primitives/createEllipseSpline.ts)
  dört cubic Bézier yaklaşımı yeniden kullanılır; analitik elips diye sunulmaz.

Kaynak sınırları korunur: en/boy/yükseklik 0.001–1000 m, yarıçap 0.001–500 m,
native nesne bütçesi 16. Metre→cm/in/px yalnız UI dönüşümüdür. Düzlem/çizgi
önizlemesinde sıfır geçici boyut olabilir; geçersiz boyut kaynak primitive'e
yazılmaz. Eşik altı tık veya sıfır alan kaynak/Undo üretmez; hata açıklanır.

## Etkileşim, Undo ve kaynak sahipliği

`Idle → Armed → BaseDrag → SecondaryPreview → Commit → Armed`.
Tek adımlı türler BaseDrag mouse-up'ında Commit olur; hacimler/elips sadece
son tıkta Commit olur. Geçersiz ikinci ölçü aynı adımda kalır. Enter, taban
geçerliyse sonraki adıma geçer; son ölçü geçerliyse bitirir. Esc/sağ tık,
pointercancel, window blur, belge/workspace/pane değişimi veya unmount bütün
taslağı iptal eder; eski seçim/nesneler/history kalır. Kontrol alanına normal
focus geçişi window blur sayılmaz.

- Bir çizim, tek exclusive draft transaction sahibidir. Geçici taban, ölçüler,
  hayalet yüzey, snap işareti ve listener'lar scene JSON/Undo'ya girmez.
  Nesne/curve alt kimlikleri gesture başına bir kez hazırlanır; her pointer
  örneğinde yeni factory kimliği üretilmez. İptal edilen kimlik başka nesneye verilmez.
- [PointerGestureSession](../../../../components/canvas/interactions/PointerGestureSession.ts)
  yalnız basılı BaseDrag için kullanılır. Bu sınıf mouse-up/buttons=0'da biter;
  mevcut 2D drag'lerini bozacak şekilde hover'a uzatılmaz. SecondaryPreview,
  tuşsuz move ve son down için kendi bounded listener yaşamını tutar.
  Taban oluşturma oturumu tuş durumunu pointer örneğinden alır ve ilk snap
  noktasını sabit tutar. Komut mevcut geometri alanlarına boyut ve konum yazar.
  Kısayollar viewport etkileşimidir ve Inspector/Timeline/FX, Wire Parameters,
  State Machine, MCP ya da SceneAPI'ye yeni bir kaynak parametresi eklemez.
- Sadece aktif canvas'taki ikinci sol down bitirir; Inspector/menu tıkı bitiş
  değildir. Dışarı çıkınca son geçerli görüntü tutulur. Terminal up/click'in
  seçim/gizmo/tekrar oluşturma başlatması önlenir; bir fiziksel bitiş tek komuttur.
- Kaynak/bütçe başta ve Commit'te doğrulanır. Komut başlangıç source referansını
  kontrol eder; source değiştiyse explicit yeniden başlatma tanısı verir.
  Bir Commit bir local Undo; Apply & Return bir ana Undo olur. Redo, aynı nesne
  ID'si ve boyutlarla geri gelir. Başka bir pane ikinci transaction başlatamaz.
- Box'ta ilk mouse-up yalnız wire taban gösterir; 0 yüksekliğinde geçersiz bir
  kalıcı mesh eklenmez. Geçerli hacimde ghost solid + kenar önizlemesi kullanılır.
  Pointer örnekleri animation frame başına birleştirilir; son down/up örneği
  mutlaka uygulanır. İptal owner listener/cache/renderer kaynaklarını bırakır.
- [useModelCommandPreview](../../../../components/detail/model3d/useModelCommandPreview.ts)
  lease/last-good/Commit/Cancel sözleşmesi kullanılır. Gereken küçük ortak
  lifecycle davranışı mevcut eski Extrude/modifier çağıranları korunarak çıkarılır;
  ikinci bir history/scene store kurulmaz.

UI: mevcut Add menüsü ve Create menüsü aracı hazırlar. Sağ Inspector'da tür,
düzlem, en/boy/yarıçap/yükseklik, elipsin iki yarıçapı ve Bitir/Vazgeç bulunur.
Adım metni örnekleri: "1/2 · Tabanı sürükle", "2/2 · Yüksekliği ayarla, tıkla",
"2/2 · İkinci yarıçapı ayarla, tıkla". Birim, eksen ve snap göstergesi görünürdür.
Mevcut lacivert/mavi tema ve numeric kontroller kullanılır. Kamera pan/orbit
ve transform/picking ancak creation owner'ı kullanmadığında devreye girer.

## 2D ve 3D ortak kullanım, Shape kaynağı

- [useShapeCreationTool](../../../../components/canvas/placement/useShapeCreationTool.ts)
  araç hazırlama/tekrarlı çizme ve scope kapanışını;
  [shapePlacement](../../../editor/placement/shapePlacement.ts) ters yönde bbox
  ve Shift kare kuralını sağlar. 2D piksel/1 px minimum/default-click semantiği
  3D metre/minimuma doğrudan uygulanmaz. Aynı normalize bbox hesabı gerekiyorsa
  iki gerçek çağıranla dar matematik helper'ı çıkarılır.
- [createCircleSpline](../../../spline/primitives/createCircleSpline.ts),
  [createRectangleSpline](../../../spline/primitives/createRectangleSpline.ts),
  [createEllipseSpline](../../../spline/primitives/createEllipseSpline.ts) ve
  [spline2DTo3D](../spline/spline3dSource.ts) curve üretimi/dönüşümünün sahibidir.
  Mevcut 2D ellipse'in tek sürükleme davranışı bu 3D planıyla değişmez.
- Snap master/grid/increment mevcut ayarlara ve ortak
  [snapIncrement](../../../snap/snapIncrement.ts)'e bağlanır. Origin/vertex/edge
  hedefleri collector'ın görünürlük/CSS-piksel bütçesini kullanır; creation'a
  düzlem-kısıtlı resolver eklenir. Tek eksenli `modelAxisSnap`, bağımsız XYZ
  sonuçlarını birleştirerek düzlem snapping'i yapılmış gibi kullanılmaz.
- Box/Cylinder/Cone/Sphere/Plane mevcut parametrik primitive kaynaklarıdır;
  üretici ID/topoloji/UV/material/clone/render adaptörleri yeniden kullanılır.
  Gesture yalnız başlangıç boyutu, placement ve tek ekleme komutunu hazırlar.
- Shape tesliminde **bağımsız parametrik curve nesnesi** gerekir: Rectangle,
  Circle, Ellipse parametreleri ve object placement authoritative kaynak olur;
  türetilen Curve3D kontrol/sampling tamponu onun yerine ikinci kaynak olmaz.
  Boyut değişiminde contour/segment kimlikleri source role'lerinden kararlı
  üretilir; 2D factory matematiği yeniden kullanılırken global sayaç tekrarları
  eğrinin her örnekte farklı topolojiymiş gibi görünmesine yol açmaz.
  Önerilen shape envelope ve gerekli source version, bu teslimde validator ve
  migration notuyla birlikte uygulanır; mevcut PrimitiveGeometry'ye sahte
  sıfır kalınlıklı Box eklenmez. Bunlar henüz yayınlanmış source/API değildir.
- Shape seçimi/bounds/picking, Scene Explorer/Inspector, clone/Duplicate,
  portable/Undo, curve viewport ve 2D raster stroke adaptörü aynı teslimde
  tamamlanır. GLB line profile destekleniyorsa gerçek roundtrip testi gerekir;
  desteklenmeyen curve export'u açık preflight tanısı verir. Extrude/Sweep'in
  profil snapshot adaptörü bu Shape'i mevcut Curve3D sözleşmesiyle alır.
  Face UV/skin verisi üçgensiz eğriye varmış gibi yazılmaz; üretilen mesh'in
  UV/material aktarımı mevcut spline generator politikasından geçer.

## Uygulama sırası ve çıkış koşulları

| İş kartı | Kapsam | Bitiş kanıtı |
| --- | --- | --- |
| IC-A | Ortak çalışma düzlemi/projection + creation owner + **Box iki adım**, Inspector/numeric, snap ve tek komut. | İlk mouse-up kaynak/history'yi değiştirmez; tuşsuz yükseklik hareketi görünür; ikinci tık tek nesne/Undo; negatif yükseklik, XY/XZ/YZ ve üst bakış fallback'i. |
| IC-B | **Cylinder/Cone iki adım; Sphere/Plane tek adım** aynı owner üzerinde. | Tür matrisi, bütün sürükleme yönleri, min/max, Cone base/apex, final pointer örneği, iptal ve kaynak bütçesi; geometri algoritması kopyalanmaz. |
| IC-C | Native Shape kaynak/renderer/seçim slice'ı, **Rectangle/Circle tek adım; Ellipse iki adım**; spline profile bağlantısı. | Döndürülmüş elips iki yarıçapı ayrı tutar; circle özel hali; IDs/Undo/portable/Duplicate, curve raster, export capability ve Shape→Extrude/Sweep. |
| IC-D | Ortak kabul, eski hızlı-ekleme testlerinin yeni gesture/numeric akışına uyarlanması, performance ve paketli Electron. | Aynı adayda tüm testler ve gerçek render; 2D creation/selection/pan/orbit/UV/modifier çizimleri korunur. |

Önerilen kod sahipliği (henüz oluşturulmuş API değildir): domain hesapları ve
tipler `model3d/modeling/creation`, UI owner ve inspector mevcut
`components/detail/model3d`, camera/point dönüşümü `model3d/inspection`;
ekleme komutu mevcut `editor/geometryAuthoring` sınırında. Native Shape kendi
source/converter/render sorumluluğunda büyür; ModelDetailWorkspace'in büyük
orchestrator'ına bütün state/math/listener mantığı eklenmez.

Doğrulama: pure ölçü/projection/state-transition invariants; 2D ortak çağıran
regresyonu; gerçek pointer mouse-down/move/up, **buttons=0 hover**, ikinci
down/up/click, kayıp capture, sağ tık, Esc, blur, stale source, iki pane,
cm/in/px, zoom/ortografik/perspektif/HiDPI. UI testleri source değeri kadar
görünür preview ve adım etiketini de denetler. Her türde local/main Undo/Redo,
kaydet/aç, Duplicate, bounds/picking, UV/material veya curve capability,
GLB/preflight ve2D raster incelenir. `npm test`, `npm run mcp:build`, TypeScript,
compat ve production build; ardından aynı adayın paketli Electron testi yapılır.
Preview p50/p95, commit süresi ve resource cleanup ölçülür. Şu an bu yeni
akış için geliştirme/test yapılmış sayılmaz; önceki kabul kayıtları korunur.


## Uygulama ve bakım

Kaynak girişleri:

- `constructionGeometry.ts`: renderer/DOM tutmayan kamera ışını, sahne TRS
  dönüşümü, düzlem kesişimi, doğru yönlü Euler ve yükseklik hesabı.
- `creationSource.ts`: aynı primitive factory ve validator ile hazırlanmış
  kaynağı tek eklemeye dönüştürür. Geçersiz taban/yükseklik yalnız runtime wire
  önizlemesidir; sahneye sıfır kalınlıkta bir Box yazılmaz.
- `components/detail/model3d/creation/useModelCreation.ts`: tek gesture’ın
  transaction, RAF örnek birleştirme, basılı pointer ve ikinci hover ömrü.
  `ModelViewport` sonuç verisini yalnız çizim için ödünç alır; yayın yalnız
  `makeModel3DCreationCommand` + mevcut `commitTransaction` ile yapılır.
  Yeni bir history/store yoktur. Pointer/ghost sampled TRS ve content time kullanır;
  structural Commit yalnız committed source’u kullanıp mevcut private key’leri
  ve authored fallback’leri korur. Timeline/playhead değişimi taslağı iptal eder. Begin/finish/cancel host’a busy bildirir;
  Inspector/diğer pane kaynak eylemleri ve Apply bu lease boyunca kilitlenir.
- `nativeShapeSource.ts`: v1 parametrik curve kaynağı ve paylaşılan2D rectangle/
  ellipse factory’sinden kararlı segment rollerine Curve3D dönüştürücü.
  `NativeShapeScene.ts` bunun çizim tamponunu/materialini ve budget lease’ini
  sahiplenir; değişim/silme/dispose sırasında bırakır.
- `nativeShapeSnapshot.ts`: Extrude/Sweep profil snapshot’ı. Yerel XY kontrolleri
  metre olarak alır; Shape placement/animation bake edilmez ve canlı bağ yoktur.
  Mevcut256 profil örneği bütçesine sığmak için gerekirse tolerance ikiye katlanır,
  en çok0.1m. Dönen tolerance recipe/Inspector’da açıkça görünür. Collision ve
  yüzey üretim bütçeleri aynen korunur; yoğun bir Sweep’te Path segments’i
  azaltmak gerekebilir. Kabulde kapalı eğriler düz Sweep/steps1 ile de sınanır.

UI uyarlaması: çizim sırasında sayısal alanlar viewport içindeki creation
panelindedir; biten nesnenin kalıcı değerleri sağ Inspector’dadır. Böylece
başlangıçta henüz source nesnesi olmayan taban aynı kontrollerle ayarlanabilir.
Her iki panel mevcut `ModelNumber`/ScrubInput’u kullanır. Add menüsü ayrı
**Shape curves** grubunu gösterir. Başarılı çizim aynı türü tekrar çizmek için
Armed kalır; Select veya Esc çıkar. Y-up korunur: varsayılan XZ zemininde
normal Y’dir; kullanıcının XY alanı/Z yüksekliği **XY** seçeneğidir.

Yükseklik baseline’ı ilk bırakmada sabitlenir. Kamera bakış ekseni ile dünya
normalinin |dot| değeri>.995 ise perspektifte ekran merkezinden uzakta da
sabit piksel→metre ölçeğiyle dikey hareket kullanılır. Diğer durumlarda ray/
normal-axis closest-parameter farkı alınır; denominator<.005 geçersizdir.
Düzlem kesişiminde |denominator|<1e-8, arka ışın ve near/far dışı örnekler
reddedilir. Son down/up örneği RAF beklemeden uygulanır. Sayısal Enter önce
bekleyen örnek ve blur değerini işler. Negatif yükseklikte proper rigid rotation
kullanılır; Cone tabanı yerinde kalır, apex normalin eksi yönüne gider.

Snap, mevcut görünür native vertex/origin/logical midpoint collector’ını
kullanır.10 CSS px yakınlık, yalnız çalışma düzlemine1e-6m içinde eşdüzlemli
hedeflere tam hizalanır. Diğer yüzeydeki vertex düzleme indirilip sahte bir
surface hit gibi sunulmaz. Grid aynı `snapIncrement` ile düzlemin iki koordinatını
ayrı yuvarlar. Shape anchor/curve snap henüz bu hedef collector’ında yoktur.

### Kaynak biçimi ve uyumluluk

```ts
// inventory mevcut prepared primary asset lease’inden ödünç alınır.
// id gesture başında bir kez ayrılır; her pointer örneğinde yeniden üretilmez.
const next = commitCreation(data, inventory, {
  id: 'box_create_a', kind: 'box', plane: 'xy',
  start: { x: 0, y: 0, z: 0 }, end: { x: 1, y: 2, z: 0 },
  height: .5, secondRadius: 0,
})
// next:1×2m XY taban, +Z yönünde0.5m; mevcut source/history değişmez.
```

`Model3DData.version:6`, isteğe bağlı `shapes:{version:1,objects:[...]}` taşır.
Shape alanları `id,name,kind,width,height,position,rotation,scale,color` ve
isteğe bağlı `visible/frozen/renderable`dır. Width/height yerel XY çaplarıdır;
Circle’da eşittir. Metre/degrees/pozitif uniform scale sözleşmesi primitive ile
aynıdır. Curve kimliği nesne kimliğidir; `s0..s3` segment rolleri nesne içinde
yereldir. Mutable class, geometry buffer ve cache JSON’da yoktur. Boyutlar
0.001–1000m, scale0.001–1000 ve placement bileşenleri ±1e5’tir. Primitive
radius0.001–500m sınırı korunur. Mesh+Shape toplamı16’dır; bütün ekleme,
Copy/Array ve yükleme sınırları aynı bütçeyi sayar.

V1–V5 kaynak yüklemesi değişmez; bir Shape ekleme v6’ya yükseltir. Editable
conversion, stack/mesh edit, measurement ve private clip Apply v6’yı korur;
curve silmek kaynağı geriye indirmez. Player requirements v6 için
`native-shapes-3d`, modeling v2 için ayrıca `editable-poly-3d` bildirir.
`compatibility/playback.json` mevcut Player/runtime/SDK sürümlerinde bunları
unsupported olarak kaydeder; destek varsayılmaz.

Curve stroke Classic WebGL2 viewport ve2D raster çıktısında gerçek LineLoop’tur.
Rectangle dört doğru, ellipse/circle paylaşılan dört cubic’in segment başına32
örneğidir; tam cubic snapshot farklıdır. İlk GLB curve profili desteklenmez:
preflight ve doğrudan exporter açık hata verir. Surface modifier snapshot’ı
kullanıp curve render’ını kapatmak/silmek mevcut UV/material mesh GLB yolunu
açar. Curve’a yüz/UV/skin verisi uydurulmaz. Deneysel clustered renderer,
authored curve görünürken Classic’e açık fallback verir; grid helper’ları
etkilenmez. Bu mevcut renderer sınırının bilinçli dar uyarlamasıdır.

### Kabul ve tekrar çalıştırma

- `creation.test.ts`: her tür × üç düzlem × signed height × dört sürükleme
  yönü; fiziksel min/max, proper transform, Cone tabanı, strict source/portable,
  v6 private Apply/Copy/delete, surface snapshot, renderer resource cleanup,
  Player guard, axial/parallel/clipped rays.
- `scripts/model3d/prepare-mesh-browser.mjs` üretim detail fixture’ını hazırlar;
  `scripts/model3d/creation-browser.mjs <url> <output>` gerçek Chromium mouse,
  source/history, sekiz tür, iptal sınırları, top-view signed-height, raster ve
  save/reopen karşılaştırmalarını çalıştırır. Desktop’ın pinned Playwright’ı
  kullanılır; fixture kullanıcı projelerine erişmez.
- `scripts/model3d/benchmark-creation.mjs <output>`1000 source/buffer örneği ve
  dispose sonrası managed byte/entry sıfırlanmasını ölçer. Bu CPU hazırlığıdır;
  GPU render veya pointer automation+screenshot gecikmesiyle karıştırılmaz.
- `packages/desktop/creation-smoke.mjs` paketli Electron0.6.3’te sekiz türü
  mouse ile üretir; yerel Undo/Redo, curve Duplicate, mesh UV/material GLB,
  curve preflight, gerçek dosya kaydet/aç ve kendi server kapanışını doğrular.
  Önceki smoke setup’ları artık açık Numeric creation alternatifi kullanır.
- Kabul JSON’u ve aday commit: `docs/acceptance/model3d-v063-creation.json`.
  Önceki `model3d-v063-*` modifier kabul dosyaları bu işle değiştirilmez.

Kabul:672 test dosyası /4870 test; TypeScript, MCP, CLI skill dağıtımı,
compat ve production/Electron build geçti.17 gerçek tarayıcı senaryosu ve
paketli0.6.3’te sekiz tür + numeric/portable roundtrip geçti.1000 CPU hazırlık/
buffer örneği sonrası managed byte/entry sayısı başlangıca(0) döndü.
GPU süre ölçümü yapılmadı. Ayrıntı ve sınırlamalar yukarıdaki kabul JSON’undadır.


## v0.6.0 Modeling etkileşimleri

- Box, Plane ve Rectangle tabanında **⌘** iki yerel düzlem boyutunu büyük
  mutlak bileşene eşitler. **Shift** ikinci köşeyi ilk basış noktasına göre
  yansıtır. İşaretler sürükleme yönünü korur. Cylinder, Cone, Sphere, Circle
  ve Ellipse ilk noktayı merkez alır. Örnek olarak XZ'de merkez `(2,0,-1)`
  ve imleç `(-1,0,0)` metre, ⌘+Shift ile 6×6 metre taban üretir.
- Oluşturma panelinde boyut, tel kafes önizleme rengi ve Sphere, Cylinder,
  Cone için tam sayı **Radial segments** ayarı bulunur. 3–64 aralığı geçerlidir.
  Eski dosyalar 24 segmentle aynı mesh ve kimlikleri üretir. 8 segmentli
  Cylinder 16 köşe, 24 kenar ve 10 mantıksal yüz üretir. Farklı sayı `geometry.segments.radial`
  olarak v5/v6, modeling v2 profiline kaydedilir. Viewport, UV, yüz materyali
  ve mesh tabanlı çıktılar aynı topolojiyi kullanır. Web Player/Runtime
  `editable-poly-3d` uyumluluk kontrolü, yeni topolojiyi desteklemeyen
  paketlere JSON oynatma çıktısı vermeyi engeller. Önizleme rengi araç tercihidir. Oluşturma komutu tek
  Undo kaydıdır. Segment sayısı topoloji parametresidir ve Timeline, FX, Wire
  Parameters veya State Machine kanalı değildir. MCP bildirimi desteklenen
  okuma biçimini gösterir. QuickJS ve MCP'de primitive oluşturma bu sürümde
  editör aracına aittir.
- **Space** halka menüsünü açar. Ekleme, kamera ve materyal seçenekleri kendi alt
  menülerinden seçilir. **Esc** önce bir menü seviyesi geri döner. Dar
  viewport aynı komutları iki sütunda gösterir.
- Modeling viewport'unda **W/E/S** Move/Rotate/Scale açar. Sağ görünüm
  View Cube'da bulunur. Uygun mesh seçiliyken **1–5** Vertex, Edge, Face,
  Border ve Element arasında geçiş yapar. **⌘1–⌘5** Modeling, UV, Texture,
  Material ve Animation alanlarını açar. Scene Placement kontrollerine
  Modeling'de Scene Explorer'daki sahne adı üzerinden erişilir.
- Object Mode Move gizmosunda **Shift** bağımsız kopya, **⌘+Shift** bağlı
  native mesh referansı oluşturur. Eksen ofseti sahne-yerel metredir. Bir
  sürükleme, mevcut kopyalama komutuyla tek Undo kaydıdır ve orijinali
  yerinde bırakır. Boş viewport'ta kamera jestleri geçerlidir. MCP
  `duplicate_model3d_objects` aynı komutta `cloneMode: "copy" | "reference"`
  ve isteğe bağlı XYZ ofseti kabul eder. QuickJS 3D kaynak düzenlemesini
  desteklemez.
- Object Array, Line Clone ve Object Mirror, Modeling'de ortak dock paneli
  kullanır. İlk açılış masaüstünde yüzer paneldir. **Dock panel** düğmesi
  tıklanabilir veya başka bir grubun merkezine ya da kenarına sürüklenebilir.
  Panel sekmesindeki pencere düğmesi native pencere açar. Ayar ve önizleme
  aynı araç oturumuna aittir.

3D Teknik El Kitabı v1 §4.1–4.6 (s. 11–14) ve §6.3–6.4 (s. 22) ile
Model Edit ve Modifier Teknik El Kitabı v1.0 §3–4 (s. 5–6) başvuru olarak kullanıldı. Dalın W/E/S
ve Face/Border sırası ürün davranışını izler.

5 Aralık entegrasyonu: `geometry.radialSegments` kullanan eski v5/v6 kayıtlar v1 üreticiyle, aynı vertex/edge/face kimlikleri ve UV köşeleriyle açılır. Yeni oluşturma `geometry.segments.radial` kullanır. Tek primitive iki tarifi karıştıramaz. Eski tarifte yalnız 3–64 radyal sayı düzenlenebilir; mevcut segment komutu source biçimini korur. `legacyRadialSegments.test.ts`, e117d605 üreticisinin üç sabit mesh özetini ve portable yeniden açmayı doğrular.
