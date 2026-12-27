# 3D Object Mode araçları ve 2D yol altyapısının kullanımı

28 Kasım 2026 · `codex/editor-v0.6.3` · **Plan ve uygulama kaydı. Copy/Duplicate
ve Snap ilk profili, linear/radial Object Array ve M02 uygulandı; yol tüketicileri aşağıda planlıdır.** Bu kayıt Q1-F Array ve Q1-G spline/deformasyon kapsamını,
mevcut 2D araçların kodu incelenerek ayrıntılandırır. Shell/Bevel ve diğer
Q1 işlerinin kapsamı sürer. Buradaki iş kartı etiketleri plan etiketidir;
yayınlanmış API veya capability değildir.

## Sağ tık menüsü ve Reference Clone

Viewport menüsündeki View, sağ tıklanan panelin kamera presetlerini ve Frame
Selection işlemini kullanır. Hide ve Freeze sağ tıklanan nesneye uygulanır.
Isolate yakalanan seçimi gösterir. Array… mevcut doğrusal veya dairesel Object
Array önizlemesini açar.

Clone bağımsız kopyayı oluşturur. Reference Clone aynı sahnede tek bir native
mesh'in kimliğine bağlanır. Referans nesne kendi adı, konumu, dönüşü, ölçeği ve
görünürlük bayraklarını saklar. Kaynak geometri, modifier sonucu, UV, malzeme ve
texture set'leri viewport ve render sırasında ortak okunur. Geometri kaynak mesh
üzerinden düzenlenir. Bir referansı normal Clone ile kopyalamak, kaynak mesh'in
o anki girdilerinden bağımsız bir kopya oluşturur. Kaynak ve kalan referansları
aynı işlemde silmek mümkündür. Kaydet/aç ve Undo/Redo bağlantıyı korur.
GLB, o anki değerlendirilmiş geometriyi dışa aktarır.

## Tools, Grid Array ve Line Clone

Modeling alanında masaüstü Tools ve viewport Object Tools menüleri aynı Clone,
Reference Clone, Line Clone, Array ve Snap komutlarına bağlıdır. Shift+Cmd/Ctrl+A
Array'i açar. Snap seçili nesne yokken de hazır edilebilir. Izgara ve açı/ölçek
artımları 2D'deki sayısal snap çekirdeğini kullanır. 3D hedef edinme kamera
projeksiyonu, derinlik ve görünürlük üzerinden yapılır.

Grid Array, 2D satır/sütun sırasını her Y katmanında tekrar eder. X sütun, Z
satır, Y katman eksenidir. İlk hücre mevcut nesnedir. Adım değerleri metre
cinsinden world veya primary-object local eksenlere uygulanır.

Line Clone, 2D toplam mesafe bölüşümünü XYZ bileşenlerine uygular. Number of
clones değeri yeni nesneleri sayar. Draw span, XY/XZ/YZ düzleminde iki ray
örneği alır ve aralarındaki world-metre farkını toplam mesafe olarak kullanır.
Grid Snap açıksa iki uç hizalanır. Aynı ayar sayısal XYZ olarak girilebilir.
Array ve Line Clone ortak önizleme, Copy/Reference Clone sahipliği ve 16 nesne
bütçesini kullanır. Apply tek Undo komutu oluşturur. Geçici çizgi ve matrisler
projeye yazılmaz.

## Object Mode ve ortak kopyalama sözleşmesi

Modeling sekmelerinin altındaki sabit komut şeridinde Seçim Alanı, Clone,
Array ve Mirror ikonları bulunur. **Modeling Toolbox Placement** menüsü
Toolbox’ı sol, sağ veya alt dock’a taşır. Window menüsü paneli gizler veya
yeniden açar. Dar pencerede Toolbox kendi panel sekmesinde açılır. Dock
tercihi yerel Modeling yerleşiminde saklanır. Model sahnesine ve Undo
geçmişine yazılmaz.

Object Mode’da **Modifiers → Array Objects…** ve Inspector’daki **Add
modifier → Array Objects…**, Object Tools ile aynı viewport önizlemesini
açar. Apply ayrı nesneler oluşturur ve tek Undo adımı yazar. Edit Mesh
sırasında aynı listelerde **Mesh Array** bulunur. Mevcut `array` stack
kayıtları kendi ayarları ve geometri çıktısıyla açılır.

`DuplicationPreviewBasis` 2D Array/Mirror ve 3D Object Array/Mirror için
değişmez kaynak ve seçim kapsamını tutar. 2D ayrıca belge sinyali ve
authoring zamanını karşılaştırır. 3D panelde seçim sırası, yerel
eksenleri seçtiği için kapsamın parçasıdır. Kaynak veya kapsam değişince
önizleme düşer. Apply, 3D’de önizlemenin kurulduğu committed mesh kaynağını
yeniden kontrol eder. `reserveCloneId`, 2D key kopyaları ve 3D Clone,
Array ve Mirror hazırlığında mevcut kimlikleri tekrar kullanmayı engeller.

2D ve 3D, `cloneNamedRecord`, `arraySpanStep` ve `arrayGridCells`
yardımcılarını paylaşır. 2D katman forest’ı piksel ve affine matrisle,
3D nesneler metre ve XYZ yerleşimiyle kendi adaptöründe kalır. Her modun
kaynak modeli, Undo ve seri biçimi kendi mevcut komutundan geçer.

## Array sayısal girişleri

Ana 3D Teknik El Kitabı v1 §8.5, s. 33, denklem 08.08 ve Model Edit ve
Modifier Teknik El Kitabı v1 §4, s. 6, M02, s. 13. M02 sayımı kaynak dahil
boyutsuz bir tam sayıdır. Denklem `pᵢ = Mⁱ p₀` ile `i ∈ [0, N−1]`
evaluator'da uygulanır. `N=1` yalnız kaynak, `N=128` kaynak ve 127 tekrar
anlamına gelir. Öteleme adımı kaynakta metredir.

`ModelModifierFields` sınır ve adımı alan tanımından `ModelNumber` ve
ortak `ScrubInput` bileşenine taşır. Görüntü birimine dönüştürülen metre
alanları onayda tekrar metreye çevrilir. Sayım alanı `-133 → 1` ve
`129 → 128` olarak doygunlaştırılır. Stepper uçlarda durur. Önizleme ve
kaydetme aynı kaynak doğrulayıcısından geçer. Object Array'in birleşik
nesne bütçesi ayrıca uygulanır. Girdi ve birim regresyonları
`ModelModifierStackPanel.test.tsx` içinde yer alır.

## Object Mirror

Modeling → Object Tools → Mirror… ve masaüstü Tools → Mirror… aynı viewport
panelini açar. Viewport nesne menüsü de bu komutu kullanır. X, Y ve Z
düzlemlerinden her seçilen eksen için, seçimdeki her native mesh’in ayrı bir
kopyası yapılır. Düzlem konumu World veya Primary object local koordinat
sisteminde girilir. Birim sahne ölçüm ayarına göre gösterilir. Local düzlem
orijini ilk nesnenin pivotudur. Bir metrelik yerel düzlem ofseti nesnenin
ölçek çarpanından bağımsızdır.

Ana el kitabı v1 §8.4 s. 32, denklem 08.06 ve Edit/Modifier el kitabı v1
M01/M04 s. 13. Nokta yansıması `p′ = p − 2n(n·(p − c))`. Yansıma matrisi
`F`, authored placement `M`, mesh-local eksen işareti `H` ise kopya
pozitif uniform ölçekli `F·M·H` ve yansıtılmış `H·p` ile saklanır.
`H² = I` olduğu için viewport wire önizlemesi ve sonuç aynı dünya
konumunu verir. M01’in birlikte büyüyen eksen kombinasyonları yerine burada
her seçilmiş düzlem bağımsız bir nesne üretir. XForm’un tüm mesh’e uyguladığı negatif ölçek
yolundan normal inverse transpose, face sırası ve UV winding/group dönüşümü
alınır. UV nokta/kenar/face kimlikleri nesne kapsamındadır. Native Copy
materyal ve Texture Set atamalarını taşır.

Apply değerlendirilmiş mesh’i bağımsız düzenlenebilir kaynağa dönüştürür.
Kaynak nesnelerin stack ve klipleri korunur, kopyalar statiktir. Farklı
viewport/render Subdivision seviyelerinde açık seçim gerekir. Mevcut
16 native nesne ve kaynak bütçeleri geçerlidir. Apply tek Undo adımıdır,
Redo ve proje kaydı kopya kimliklerini korur. Cancel ve Escape önizlemeyi
kaldırır. Başlangıç noktası `(2, 1, 0)` için `X=0` yansıması
`(-2, 1, 0)` olur. 90° Z dönüşlü, Y konumu 1 m olan ilk nesnenin
ölçekten bağımsız yerel `X=1 m` düzlemi, world `Y=4 m`
noktasını `Y=0 m` noktasına taşır.

## Mevcut Mirror'ın anlamı

Object Mode'da seçilen native nesnenin Modifiers panelinden eklenen M01,
**aynı nesnenin mesh'i içinde** orijinal ve ayrı yansıyan parça üretir.
Scene Explorer'da ikinci nesne yaratmaz. Yansıma object-local X düzlemindedir;
placement transform'u daha sonra uygulanır. Kabul edilmiş bu davranış korunur.

Object Mode Copy/Array/Mirror araçları ise bağımsız seçilebilen nesneler üretir.
M02 Array modifier, tek nesnenin stack'inde geometri tekrarlar. Object Array
ve M02 aynı tekrar/yerleşim hesabını kullanmalı; nesne oluşturma ile mesh/UV
üretimi kendi adaptörlerinde kalmalıdır. Object Copy/Array kabulü, M02'nin
tamamlandığı anlamına gelmez; tersi de geçerlidir.

## İncelenen sahipler ve yeniden kullanım sınırı

| Mevcut kaynak | 3D'deki kullanım | Gereken 3D uyarlaması |
| --- | --- | --- |
| [ArrayForestMath](../../../array/ArrayForestMath.ts), [prepareArrayForest](../../../editor/commands-array-forest.ts) | Seçim grubunu birlikte yerleştirme, active/selection pivot, local/parent/world, count/source policy, incremental/total, önizleme ve Apply planı. Güncel forest akışı esas alınır. | `Layer`/`Matrix2D` yerine 3D nesne/placement adaptörü; XYZ metre, eksen/merkez ve 4×4 dönüşümler. Eski tek-katman solver'larının açıklamalarından ürün yeteneği çıkarılmaz. |
| [CloneForestPreparation](../../../clone/CloneForestPreparation.ts), [CloneReferenceRemapper](../../../clone/CloneReferenceRemapper.ts), [CloneWorkload](../../../clone/CloneWorkload.ts) | Apply'da bir kez kimlik ayırma, exact Undo/Redo, kaynak koruması, kopya içi referans eşleme ve ayırmadan önce bütçe denetimi. | İç 3D object ID/clip hedefleri için tipli eşleme gerekir. 2D layer/track remapper'ı doğrudan iç nesne kimliklerine uygulanmaz. |
| [SnapEngine](../../../snap/SnapEngine.ts), [SnapCandidate](../../../snap/SnapCandidate.ts) | Master switch, hedef türleri, görünür geri bildirim, ekran pikseli edinme yarıçapı, açı/ölçek adımı. Boyuttan bağımsız kurallar gerçek çağrılardan ortaklaştırılır. | Kamera/ray, çalışma düzlemi, görünürlük/derinlik ve XYZ kısıtları için collector/resolver. 2D'nin bağımsız ekran X/Y sonuçları doğrudan 3D konuma çevrilmez. |
| [Bézier curves](../../../geometry/bezier/curves.ts), [adaptive arcLength](../../../geometry/bezier/arcLength.ts), [SplineArcSampler](../../../spline/modeling/parametric/SplineArcSampler.ts) | Eğri değerlendirme/bölme, bounded yay uzunluğu ve ters mesafe araması; profil/contour örneklemesi. | Mevcut Vec2/piksel sözleşmesi korunarak Vec3/metre için açık adaptör veya ortak sayısal çekirdek; eski 2D çağrılar regresyonla korunur. Scalar `parameterAtArcLength` uygun sözleşmede doğrudan kullanılır. |
| [PathSampler](../../../path/PathSampler.ts), [PathMotionResolver](../../../path/PathMotionResolver.ts), [PathArraySolver](../../../array/PathArraySolver.ts) | Yol seçimi, mesafeye göre progress, start/end offset, reverse, hizalama ve binding iş akışı. | Güncel kaynaklar XY ve tek açı taşır. 3D tangent/normal/binormal ve dönüş yönelimi açıkça eklenir; SVG/browser ölçümüne bağımlı bir 3D solver kurulmaz. |
| [PrimitiveObject](../poly/primitiveSource.ts), [mevcut Mirror](../stack/MirrorModifier.ts), [modifier stack](../stack/polyStackActions.ts) | 3D kaynak, komut, reflection/winding/normal/UV kuralları, preview ve portable kabulü. | Mevcut nesne placement'ı pozitif uniform scalar scale taşır. Object Mirror, negatif scaleX yazılarak temsil edilemez; reflect-only geometri/placement sözleşmesi gerekir. |

Ortaklaştırma, iki somut tüketicinin aynı semantiği kullandığı yerde yapılır.
Mevcut 2D API, serialized kaynak, piksel/Y-down ve affine dönüşümler korunur.
3D tarafı Y-up, metre ve açık local/world matris sözleşmesi kullanır. 2D
vektörlerine genel bir z alanı eklenmez; uyumsuz türler cast ile birleştirilmez.
Bu plan yeni bir genel framework veya tüm eski kodun taşınmasını gerektirmez.

## Q1-F Object Mode iş kartları

1. **OBJ-COPY-3D-001 — Copy / Duplicate.** İlk profil native nesnelerden başlar.
   Seçili nesneler arası yerleşim korunur; yeni object ID'leri, mesh/stack/UV
   kaynakları ve tipli iç referanslar açık kopya politikasından geçer. Materyal/
   texture varlıkları uygun mevcut scene ownership ile paylaşılır. İlk teslim
   bağımsız copy'dir. Reference Clone, aynı sahnedeki native mesh'e tek yönlü
   kaynak bağı ekler. 2D outer-layer `instanceOf` iç nesne kimliği değildir.
2. **OBJ-SNAP-3D-001 — Snap.** Copy ve normal Move aynı çözümleyiciye bağlanır.
   İlk profil çalışma grid/düzlemi, pivot/origin ve desteklenen native mesh
   vertex/edge-midpoint hedeflerini kapsar. Gizmo eksen/düzlem kısıtları snap
   sonrasında da korunur. Açı/ölçek adımları, master switch ve hedef göstergesi
   aynı ayar sahibinden gelir. Yüz/normal hizalama ve gizli yüz edinme ayrı
   capability olarak tanımlanır. Snap konumsal hizalamadır; weld/topoloji değişimi
   üretmez. Perspektif/ortografik görünüm ve zoom'da ekran eşiği sınanır.
3. **OBJ-ARRAY-3D-001 — Array Tool.** Object Mode'da linear, radial ve grid uygulanır.
   Path Array ayrı yol tüketicisidir. Count'un kaynağı içerip içermediği açık olur.
   XYZ adımı, local/world uzay, pivot/eksen/merkez ve incremental/total
   yorumu 2D'deki davranışla aynı kullanıcı dilini kullanır. Çoklu seçim
   tek grup olarak yerleşir. 360° dizide bitiş başlangıcı tekrarlamaz.
   Preview kaynak geometri + transform kullanır; her ayar değişiminde yeni
   sahne nesnesi/ID yaratmaz. Apply'da tek komut, kalıcı ID ve yeni seçim üretilir.
4. **OBJ-MIRROR-3D-001 — Ayrı nesneye yansıtma.** Mevcut M01'den ayrı Object
   Mode aracı olarak uygulandı. Surface/UV verileri bağımsız kopyaya gider.
   İlk profil statik evaluated mesh üretir ve panel bunu Apply öncesinde
   gösterir. Recipe bağını koruyan kopya ileride ayrıca tasarlanabilir.
5. **M02 Array modifier adaptörü.** Aynı pattern yerleşimlerini stack'te
   değerlendirir. Source/occurrence/rol üzerinden kararlı mesh kimlikleri,
   UV0–UV3 ve materyal aktarımı, toplam geometri bütçesi ve Collapse gerekir.
   Merge/weld, object tool'un Copy seçeneğinden bağımsız açık geometri işlemidir.

Array işinin bağımlılık sırası Copy/Snap temeli → Object Array → M02 adaptörüdür.
Object Mirror aynı temeli kullanır ve mevcut Mirror kabulünü değiştirmez.
İlk sürüm mevcut **16 native nesne** ve mesh/kaynak byte bütçesini korur;
2D'deki 5000 layer sınırı 3D'ye taşınmaz. Instance preview ile gerçek nesne
Apply farklı maliyetlerdir; toplam çıktı ayırmadan önce denetlenir. Daha büyük
sayım ancak ölçülen kaynak/çizim maliyeti ve ayrı kabul ile açılır.

## Q1-G yol tüketicileri

Önce sürümlü 3D spline kaynağı ve profil/yol binding'i tanımlanır. 2D profil
alınıyorsa plane basis ve px→m ölçek kullanıcıya açık dönüşüm olur. Kalıcı
eğri/topoloji ID'leri saklanır; yoğun örnekler ve frame tabloları türetilir.
Mevcut adaptive örnekleme/ters uzunluk hesabı, 3D için uyumlu ortak çekirdeğe
bağlanır. Sweep, Path Array, Follow Path ve Path Deform aynı 3D örnekleme ve
rotation-minimizing frame hesabını kullanır. Cusp/sıfır tangent, kapalı yol frame
dikişi, kaynak revizyonu ve cache iptali açık sözleşmedir.

| Tüketici | 3D teslim |
| --- | --- |
| Follow Path / Motion Path | Nesnenin tamamını yol üzerinde taşır ve isteğe bağlı yönlendirir. `progress` ve mevcut `timeMs` anlamı korunur. |
| Path Array | Ayrı nesneleri yay uzunluğu boyunca yerleştirir; Copy/Array politikasını ve ortak frame'i kullanır. |
| Spline Extrude | 2D profil/contour ve cap triangulation yardımcıları üzerinden yeni 3D yan yüz/cap, delik winding'i, UV ve slot üretir. Mevcut tek-yüz Extrude farklı araç olarak kalır. |
| Lathe | Profili 3D eksen etrafında döndürür; eksendeki noktalar, tam tur position/UV seam ayrımı ve kısmi cap kendi topoloji kabulünü alır. |
| Sweep | Kesiti ortak yol frame'i üzerinde yeni mesh'e dönüştürür; düz yolda Spline Extrude eşdeğerliği aranır. |
| Path Deform | Mevcut mesh vertex'lerini yol frame'ine taşır; topoloji sabit, normal/bounds/picking güncel kalır. |
| Bend | Ortak deformer-local uzay, maske ve normal/bounds hazırlığını kullanır; 3D eğrilik/limit hesabı kitap kartına göre uygulanır. |

Q1-G statik/geometri kabulünü ve kaynak bağını tamamlar. İç 3D progress track,
clip, IK/rig ve animasyon bake'i ilgili Q4 kartıyla aynı kaynak üzerinden
ilerler; outer 2D layer timeline'a iç model alanı eklenmez. Motion Path'in
2D'de hazır olması, yeni 3D mesh üreticilerinin topoloji/normal/UV kabulü yerine
geçmez. Bu kaynak taramasında mevcut dalda 3D Lathe/Sweep/Bend/Path Deform
uygulaması bulunmadı; bunlar planlıdır.

## Kaynaklar ve ortak kabul

Ana el kitabı §8.5–8.6 s. 33 ve §9.1–9.2 s. 35–36; Modifier el kitabı M02–M03
s. 13, M07–M08 s. 14, M09 s. 15, M20 s. 18, M29 s. 20 okundu. Bölümdeki
Bend eksen parametrizasyonları farklıdır; uygulama kartı tek gizmo/eksen
sözleşmesini seçip diğerine dönüşümü ve birimi kaydeder.

Her araçta UI ve MCP aynı native komutu kullanır. Esc/Cancel/no-op sahne ve
Undo'yu korur; Enter/Apply tek Undo üretir. Stale source/selection/document
planı yayınlanmaz. Preview/runtime buffer'ları sıradan JSON ve Undo'ya girmez.
Copy/Array: yeni kimlikler Redo ve portable açılışta aynı; kaynak ve kopya
düzenlemeleri seçilen kopya politikasına uygun; iç bağlar doğru kalmalıdır.
Linear count 5/step 2 m için origin'ler 0/2/4/6/8 m; count 1 no-op; radial
360° son/ilk çakışmaması ve local/world eksenleri sınanır. Snap gizmo kısıtı,
görünür hedef kimliği ve kamera/zoom eşiğiyle doğrulanır. Yol tüketicilerinde
doğru mesafe, frame sürekliliği, UV/normal, bounds/picking, kaynak silme/cycle,
kayıt/aç ve gerçek raster kabulü alınır. Paylaşılan yardımcı değiştiğinde eski
2D Array/Copy/Snap/Path testleri de çalıştırılır.

## OBJ-COPY-3D-001 uygulaması

Ana el kitabı §3.1–3.3 s. 9, §4.3 s. 12 ve §8.5 s. 33; Modifier el kitabı
§4 s. 6 ve M02–M03 s. 13 incelendi. Copy seçili görünür/unfrozen native
nesneleri sahne-local metre ofsetiyle çoğaltır; sıfır ofset yerinde Duplicate'tır.
Imported node, kamera/ışık, linked object instance ve exposed-input tarafından
sürülen nesne ilk profile dahil değildir. Kaynak v4/v5 biçimi korunur.

2D `cloneLayerForDuplicate` ve 3D `copyModelObjects`, `lib/clone` sahibindeki
`cloneNamedRecord` JSON copy çekirdeğini paylaşır. Eski 2D isim/ID/undefined
semantiği ve Mesh2D source-layer remap'i korunur. Sentetik 2D Layer veya Vec2
cast kullanılmaz. 3D object/mesh/stack/UV ve texture-set payload'ları bağımsız,
scene materyal ve image/document varlık kimlikleri paylaşımlıdır. Aynı paylaşılan
materyali veya görüntü varlığını düzenleme, mevcut shared-asset politikasını izler.
Bake fingerprint kopyalanır; yeni hedefte stale kontrolü atlanmaz.

`makeModelObjectCopyCommand` tek native UI/MCP girişidir. Object ID'leri bir
kez hazırlanır; `copyModelTracks` mevcut 2D track-target codec'i/key allocator'ı
ile özel klipleri ve detail Timeline'ını kopyalar. Object hedefleri kendi typed
`remapPrimitiveChannel` adaptöründen geçer. Key zaman/easing korunur, absolute
position key'lerine ofset bir kez eklenir. Parametrik base, stack ve yerel
topoloji ID'leri nesneye özgü kalır. Exact source/timeline CAS, yeni kimliklerin
Redo'da tekrar üretilmesini ve stale planın yayınlanmasını önler.

16 native nesne, 8192 native key ve mevcut model/texture-set kaynak bütçeleri
korunur. Borrowed copy occurrence'ları detached payload ayırmadan ölçülür.
Kaynakta ve kopyada isim uzunluğu en fazla 80'dir. Copy sonrası UI yalnız yeni
nesneleri seçer; isolation içinde kopyalar görünür kalır. Viewport Duplicate,
Cmd/Ctrl+D ve Scene Explorer/viewport context menu aynı komuta gider. Edit Mesh
ve metin girdileri object shortcut'ını tetiklemez. Geçersiz işlem Undo oluşturmaz.

Yeni `duplicate_model3d_objects({layerId,objectIds,offset?})` native MCP aracı
fresh source-read kapısından geçer; standard catalog 85, legacy 122 araçtır.
Kanonik skill başvuruları güncellendi. Kaynak yine native portable/raster
hattındadır; yayınlanmış Player/runtime editable-poly-3d desteği değişmedi.

Sayısal kabul `copyModelObjects.test.ts`, eski 2D Copy/Array regresyonları ve
menü testleriyle doğrulanır. Gerçek production component fixture'ında iki küp,
multi-selection Cmd+D, yerel/ana Undo/Redo, bağımsız 200 cm taşıma, portable
kaydet/aç ve kamera (1,2,6) m → hedef (1,0,0) m ile 6211 bayt uyarısız raster
incelendi. İşletim sistemi File dialog'u bu browser fixture'ının kapsamı değildir.

## OBJ-SNAP-3D-001 uygulaması

Başvuru: ana kitap §6.2–6.4 fiziksel s. 21–22 ve modifier kitabı UI s. 6.
Snap, Object Mode'da seçili native nesnenin origin'ini tek scene-local eksende
taşır. Kamera ve gerçek mesh-world matrisi inspector adaptöründen alınır; root
placement ve turntable hesaba katılır. Ekrandaki hem edinme hem düzeltme farkı
10 CSS piksel içinde kalır. Grid, measurement `gridBaseMeters` adımıdır;
perspektif/ortografik zoom metre eşiğini değiştirmez. Hedefler native origin,
görünür mantıksal vertex ve kenar ortasıdır; midpoint render diyagonali değildir.
Self-occlusion `PrimitivePolyView`, başka nesne occlusion'ı inspector pick ile
elendi. Görünmez/izole dışı nesneler alınmaz; frozen hedef kullanılabilir.
Snap topoloji birleştirmez. Target'ın yalnız kısıtlı koordinatı hizalanır, diğer
iki koordinat değişmez; gösterge bu yüzden “axis alignment” der.

`SnapEngine` ve 3D adaptörleri ortak `lib/snap/snapIncrement.ts` kullanır;
eski 2D pixel/angle/scale semantiği korunur. Native Rotate 15° gesture adımı,
uniform Scale %5 gesture katsayısı aynı yardımcıdan geçer. Numeric inspector
girdisi kesin kalır. Imported node/kamera/ışık snap ilk profile dahil değildir.
4096 hedef ve 2M visibility triangle işi sınırı gesture başlamadan tanı verir.
Viewport tercihleri ve hedef tablosu runtime-only'dir; source JSON/Undo yalnız
son konumu taşır. Tek pointer transaction Commit/Cancel/stale korumasını
korur. Pointer-active popover üst overlay'in pointer-events:none politikasını
açıkça geçersiz kılar; tıklamalar canvas'a sızmaz.

Sayısal testler `modelAxisSnap.test.ts`: iki kamerada iki zoom, 9/11 px eşiği,
eksen kısıtı, stable tie, clipping/collapsed axis, grid ve ortak adımlar, görünür
topoloji/placement, occlusion ve preflight budget. Browser fixture'ında gerçek
X sürüklemesi 3 cm→20 cm, Y/Z=0; yerel Undo/Redo, tek ana Apply, portable
reopen ve 8043 bayt raster gözlendi. Daha geniş çoklu eksen/düzlem sürüklemesi
ve yüz/normal hizalama bu profile ait değildir.

**v0.6.0 · Snap ayarları.** §6.2 ve §6.4 (ana kitap s. 21–22) ile Model Edit
kitabı s. 5–6 uygulanan ekseni, piksel eşiğini ve gerçek komut girişini
tanımlar. Move anahtarı konum hedeflerini ve grid edinmesini durdurur,
saklanan hedefleri korur. Scene origin isteğe bağlı sahne-yerel `(0, 0, 0) m`
referansıdır. Obje gizmosunun kısıtlı koordinatına ve oluşturma düzlemine
mevcut kamera projeksiyonuyla girer. Hedef mesh gerektirmez ve obje örtülme
testine girmez. Eşit ekran uzaklığında obje origin → vertex → edge midpoint →
scene origin → grid sırası kullanılır. Ayarlar viewport tercihinde kalır.
Yüz/normal edinme ayrı yetenektir.

Bağımsız beklenti: X=0.4 m, Y=0.03 m, Z=−0.02 m başlangıcından −0.35 m X
hareketi, 100 CSS px/m ve 10 px radyusta X=0 m noktasını edinir. Y ile Z aynı
kalır. Scale adımı başlangıç çarpanı 1'e göre hesaplanır. %30 adımda
1.11→1.0, 1.21→1.3 ve 0.79→0.7 elde edilir. Move kapalıken bu ölçek
ve açı adımları kendi anahtarlarıyla çalışır. Kamera, profil decode ve
bağlantı doğrulamaları `modelAxisSnap.test.ts` ile `modelSnapEdit.test.ts`
üzerinden çalıştırılır.

## OBJ-ARRAY-3D-001 ve M02 uygulaması

Başvuru: ana kitap §8.5 fiziksel s.33; modifier kitabı M02/M03 s.13 ve UI s.6.
Ortak `lib/array/ArrayDistribution.ts`, 2D'nin güncel forest akışının kullandığı
Linear/Radial solver'larına ve native 3D `modelArrayPattern.ts` içine bağlandı.
Açık toplam span `count−1`, kapalı arc `count` aralığına bölünür. Eski 2D
piksel/Y-down kaynakları ve TRS davranışı değişmedi; 3D Vec3/metre ve 4×4
matris adaptörleri sentetik Layer/Vec2 kullanmaz. Source index0'dır; count1
no-op, radial360° son eleman başlangıcı yinelemez.

Object Array, seçili native nesneleri grup olarak aynı conjugated işlemle
yerleştirir. World frame authored scene TRS/turntable content zamanına bağlı,
Local frame ilk seçili nesnenin uniform TRS'idir. Yerel birim/ölçek anlamı 2D
forest yerleşim kuralıyla aynıdır. `prepareModelObjectArray` yalnız küçük
placement/matrix planı üretir; source geometry/ID kopyalamaz. Viewport'ta cyan
wire bounds önizlemesi vardır. Cancel/Escape ve source/selection değişimi
planı atar. Apply `makeModelObjectArrayCommand` üzerinden tek native Undo'dur;
kimlikler bir kez hazırlanır, Redo/portable'da aynıdır. Yeni nesneler seçilir
ve isolation içinde görünür. Özel hareket klipleri linear ofsetle korunur;
radial position/rotation/scale key'leri Euler/easing kaybı yaratabileceğinden
explicit bake ister. Diğer kanallar kopyalanır. Typed Copy payload/track/texture
helpers aynen kullanılır; kaynak/draft clip CAS ve 16 nesne/8192 native key,
8MiB source/256 Texture Set sınırları korunur.

3D Object Array ve Line Clone, `modelObjectArrayCountLimit` ile seçili grubun
sahneye kaç kez sığdığını hesaplar. Grup boyutu N ve boş yer sayısı F için,
kaynağı içeren üst sınır `1 + floor(F / N)` olur. Örneğin üç kayıtlı nesneden
ikisi seçilince 13 boş yere altı kopya grup sığar ve Count 7'de durur.
Grid'de düzenlenen eksenin sınırı, grup kapasitesi diğer iki eksenin
çarpımına bölünerek bulunur. Yazılı sayı onayda sınıra alınır. Ok ve sağ tık
kaydırıcısı aynı sınırı kullanır. Line Clone sayısı yalnız yeni grupları
gösterir. M02 Count ayrı olarak 1–128 aralığını kullanır.

M02 aynı solver'ı mesh-local uzayda kullanır. Object Array ayrı nesne yaratırken
M02 tek nesnenin PolyStage mesh'inde bağımsız bileşenler üretir. Geometri IDs
stage/index/source-rol'den türetilir; count büyüdüğünde önceki occurrence IDs
kalır. UV0–UV3 point/seam/cut/pin/winding/packing kuralları ve grup eşlemeleri
her occurrence'a ayrı namespace ile geçer. Eski Mirror/Shell UV converter'ı
`duplicateUvSource` olarak genişletildi: ters yüzeyde eski winding/shift
davranışı aynı, forward Array'de işaret/shift değişmez. Her kopya değişmeyen
girdiden bir kez eklenir; üstel çoğaltma yoktur. Slot ve maske üyeliği ana
öğeden gelir. Sayım/validation işi ayırmadan önce denetlenir: 8192 vertex/yüz,
32768 corner, 2M face validation işi. Count en fazla128'dir; geometri bütçesi
daha önce sınırlayabilir. Kopyalar isteyerek örtüşebilir; merge/weld/caps,
relative-bounds, grid/path ve lazy PolyStage instance'ları bu ilk profilde
sunulmaz. Mevcut mesh contract'ı bounded realization gerektirir.

Parametre paneli iki akışta aynı `ModelArrayFields` kullanır. Ortak stack
panelindeki preview patch birleşimi düzeltildi: bir lease içinde Pattern,
Count ve Center birikir, Enter tek Commit, Cancel tüm önizlemeyi geri alır.
Gerçek editor/history kullanan `ModelModifierStackPanel.test.tsx` regresyonu
bunu doğrular. MCP `array_model3d_objects` aynı komuta gider; standard86 /
legacy123 araçtır. M02 genel stack aracındaki `array` stratejisidir.

Sayısal testler `stack/array.test.ts` ve `object-tools/modelObjectArray.test.ts`:
linear0/2/4/6/8, total span eşdeğerliği, her radial eksen/arc, local/world
conjugation, grup mesafeleri, büyüyen count'ta stable IDs, UV/pin/pack/slot/mask,
atomik budget/red, exact Undo/Redo, private keys, portable/draft/Collapse.
Chrome'da Object Array3 ayrı Explorer kaydı tek Undo, preview/Cancel no-op ve
count17 red; yeniden açılan raster8416 bayt. M02 radial4, merkezX−2m:
32/48/24, sıfır border, çok alanlı tek Undo, Collapse/Undo, main Undo/Redo,
portable ve dört tam küpü gösteren uyarısız7234 bayt raster doğrulandı.

## v0.6.4 · A1 · Düzenlenebilir model çoğaltma

**Modeling → Object Tools → Clone options…** açılır. Edit menüsü, sağ tık,
özelleştirilebilir araç çubuğu ve Rig içindeki karakter aracı aynı paneli
kullanır. Panel yerleştirilebilir. Yeni bir pencereye geçiş ayarları bozmaz.
Bir içe aktarılan modelin alt düğümleri seçilince sahip model bir kez alınır.
Yerli nesne ve içe aktarılan model seçimini ayrı işlemlerde çoğaltın.

| Girdi | Davranış |
| --- | --- |
| ⌘D veya Ctrl+D | Son aralıkla bir grup oluşturur. |
| ⇧⌘D veya Ctrl+Shift+D | Adet ve adımlar için paneli açar. |
| ⌥⌘D veya Ctrl+Alt+D | İşletim sistemi tuşları yakalamıyorsa paneldeki adedi tekrarlar. |
| Shift ve Move ekseniyle sürükleme | Tek nesnenin veya model kökünün aralığını belirler. Bırakınca bu yön ve mesafe sonraki adıma geçer. Döndürme ve ölçek adımı sıfırlanır. |
| Create copies | Tek Undo kaydı oluşturur. Son grubu seçer, panel açık kalır. |
| Repeat while holding | Panel açıkken D kısayolunun otomatik tekrarına izin verir. En erken 350 ms arayla tekrar eder. Varsayılanı kapalıdır. |
| Reset ve Close | Reset araç ayarlarını başlangıca getirir. Close kapanışta sürekli tekrarı kapatır. İkisi de sahnedeki kayıtları korur. |

New copies seçili her öğe başına **ek** sayıdır. Örneğin iki seçim, üç
tekrar ve X adımı 0,5 m ile altı öğe eklenir. Tekrar Create copies
yapıldığında altı öğe daha eklenir. İlk yerleşime göre k numaralı kopyanın
konumu p + k Δp, yerel XYZ açıları r + k Δr ve ölçeği s f^k olur.
Grubun aralığı kendi çevresinde dönmez. Adım sıfırsa nesneler çakışabilir.
Panel kalan tam grup sayısını gösterir. Yerli mesh ve şekiller toplam 16,
ithal modeller etkin bellek profili kadar yuva kullanır. Kimlikler bir kez
ayrılır. Donuk, görünmez veya bütçeyi aşan işlemde yarım grup yayımlanmaz.

`repeatCopies.ts` seçimi ve dönüşümleri, `Model3DObjectCopyActions.ts`
tek komutu ve eski kaynak denetimini, `characterSource.ts` bağımlılıkları
yönetir. Model başına iskelet ayarları, yüz alanları, Wire uçları, kaplama
atamaları ve anahtarlar ayrılır. Seçili iki model arasındaki Look At
hedefi yeni eşine gider. Dış hedef ortak kalır. Yerli mesh için bağlı
geometri seçeneği vardır. İthal model aynı GLB ve görüntü baytlarına
bakar. Haricî bir modelleme uygulamasında açılacak yeni GLB üretmez.

Başvuru olarak 3D teknik el kitabı s. 6–8 ve §8.5 s. 33 ile modifier
kitapçığı s. 13 M02/M03 kullanıldı. Mevcut Array ve Reference Clone
sözleşmeleri korunur. Adet, adım ve tuş tekrarı araç ayarıdır. Timeline,
Wire, FX ve State Machine sadece sonuç nesnesinin kayıtlı kanallarını
görür. MCP ve QuickJS örnekleri dağıtılan becerideki media-and-output
başvurusundadır. Kabul testleri copyModelObjects.test.ts,
characterPackage.test.ts, modelRigAuthoring.test.ts ve ModelClonePanel.test.tsx.
