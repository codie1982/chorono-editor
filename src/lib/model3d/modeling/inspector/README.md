# 3D Mesh Edit ve Modifier Inspector teknik eki

28 Kasım 2026 · `codex/editor-v0.6.3`

Capture.PNG’de görünen kontroller için v1 kapsam denetimi ve Chorono uygulama sözleşmesi. Uygulama durumu yerel, düzenlenebilir 3D mesh içindir. Kart bağlantıları fiziksel PDF sayfalarına gider. 2D teknik taslağın §2.4, §3.1 ve §4–6 bölümleri ortak seçim, öznitelik eşleme ve Undo ilkelerini destekler. [3D Teknik El Kitabı](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf) · [3D Model Edit ve Modifier Teknik El Kitabı](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf) · [2D Mesh Topology](../../../../../docs/tr/references/mesh2d-topology-v1.pdf)

## Edit Mode alt modları ve komut kapsamı

Viewport ve Inspector, **Vertex `1`**, **Edge `2`**, **Face `3`**, **Border `4`** ve **Element `5`** kontrollerini aynı seçim durumundan gösterir. Alt mod değişince Inspector o domain'in araç grubunu açar. Sağ tık menüsü aynı komut adlarını ve seçim önkoşullarını kullanır. Face içindeki **Select Linked**, seçili yüzlerden kenar bağlantısı üzerinden bütün adaları bulur ve Element moduna geçer. Mesh kaynağı ve Undo geçmişi seçim sırasında değişmez.

| İş | 3ds Max | Blender | Chorono alt modu ve 0.6.3 kapsamı |
| --- | --- | --- | --- |
| Yakın noktaları birleştirme | Weld | Merge by Distance | **Vertex.** Target Weld çalışır. İki vertex'te son seçilen kimliği ve konumu korur. Mesafe eşikli küme birleştirmesi V02'nin ayrı aracıdır. |
| Kenara pah açma | Chamfer | Bevel Edges | **Edge.** Nesne genelinde Bevel modifier var. Seçilen kenarların pahı, seçili/komşu kenar birleşimleri ve segment UV bandı E03 kapsamındadır. |
| Yüzü uzatma | Extrude | Extrude Faces | **Face.** Tek düzlemsel dışbükey yüzde normal boyunca Extrude çalışır. Bitişik yüz bölgesi ve individual extrusion P01'in geniş profilidir. |
| Yüz içinde çerçeve | Inset | Inset Faces | **Face.** Tek uygun polygon için kenar ofsetli Inset çalışır. Region, çoklu bağımsız yüz ve konkav bölünme P02'dedir. |
| İki sınırı bağlama | Bridge | Bridge Edge Loops | **Border ve Edge.** B02 planlı. İlk kabul, eşit sayıda köşesi olan iki sınırın winding ve çevrim kaymasıyla eşleştirilip quad şeridi üretmesidir. |
| Geometriye kesik ekleme | Cut / Slice | Knife / Bisect | **Edge ve Face.** P04 planlı. Knife yüz üzerindeki çizgiyi izler. Slice işaretli düzlem uzaklığıyla kenar kesişimlerini bulur. Yeni kesim kimliği komşu yüzlerce paylaşılır. |
| Açıklık kapatma | Cap | Fill / Grid Fill / Fill Holes | **Border.** B01 planlı. İlk Cap basit kapalı döngüyü bir polygonla kapatır. Grid Fill ayrı quad profilidir. |
| Geometrileri tek nesnede toplama | Attach | Object Mode → Join | **Object ve seçili alıcı mesh.** O01 planlı. Kaynak world→target-local dönüşümü, çakışmayan kimlikler, materyal ve UV eşleme gerekir. |
| Parçayı ayrı nesne yapma | Detach | Edit Mode → Separate | **Face ve Element.** O01 planlı. Gerekli vertex, edge ve corner bilgisi yeni nesneye taşınır. Dünya konumu korunur. |
| Bağlı parçayı seçme | Element | Select Linked | **Face ve Element.** Face araç grubundan Select Linked ve Element modunda tıklamayla bağlı ada seçimi çalışır. Yalnız bir vertex'te temas eden adalar ayrı kalır. |
| Çevredeki noktaları kademeli etkileme | Soft Selection | Proportional Editing | **Bileşen dönüşümleri.** Move, Rotate ve Scale, sert seçimin pivotunu koruyarak çevredeki bağlı vertex'leri ağırlıklı etkiler. |

V02, E03, B01–B02, P01–P04 ve O01 kartları algoritma ve topoloji kabulünü tanımlar. Örnekler uygulamadaki komut sınırlarıyla eşlenir. [Vertex ve Edge](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=7) · [Border, Face ve Element](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=9) · [3D mesh işlemleri §7](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=24)

## Modifier rafı ve stack

| Görseldeki kontrol | Kitapta karşılığı | Chorono durumu |
| --- | --- | --- |
| Modifier List ve Editable Poly | Tip kaydı, Editable Mesh kaynağı, Edit Poly ve modifier değerlendirmesi. [M48 ve §9](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=24) | Inspector ve ana Modifiers menüsü kayıtlı türleri sunar. Kaynak, sıra, toggle, kaldırma, Apply Through ve Collapse çalışır. |
| FFD 2×2×2, 3×3×3, 4×4×4 | M28 lattice bağlama ve Bernstein/B-spline değerlendirme. Çözünürlük hazır ayarları teknik ekte tanımlandı. [M28](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=20) | Planlı. Rest cage, nesne yerel uzayı ve bağ kimliği gerekir. |
| Edit Poly, TurboSmooth, Symmetry | Edit Poly, Catmull–Clark ve Mirror karşılıkları. [M48](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=24) · [M16](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=17) · [M01](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=13) | Var. Symmetry davranışı Mirror’ın eksen, bisect, weld ve clipping ayarlarından gelir. |
| Unwrap UVW, Chamfer, Shell | UV açma, E03/M06 pah ve M05 kalınlık. [M43](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=23) · [M05–M06](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=14) | UV Editor, Shell ve Bevel modifier çalışır. Seçili kenara uygulanan gelişmiş Chamfer iş kartı ayrıdır. |
| Push, Bend, Skin, Edit Normals | Yerel normal ofseti, bükme, skin ağırlıkları ve corner normal fanları. [M24](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=19) · [M20](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=18) · [Rig ve deformasyon](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=22) · [M40](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=23) | Bend ve ilk Skin profili var. Push ve kullanıcıya açık corner normal editörü planlı. |

FFD hazır ayarları aynı rest cage sözleşmesini kullanır. Her boyuttaki kontrol noktası sayısı değişir. Yerel konum bağlanırken `u`, `v`, `w` normalize edilir ve sonuç tensör çarpımıyla hesaplanır. `P′ = Σ Bᵢ(u)Bⱼ(v)Bₖ(w)Cᵢⱼₖ`. Düz ve sıfır kalınlıklı cage eksenine açık karar gerekir. Üç çözünürlük de rest pozunda özdeş sonuç, bütün kontrol noktaları eşit ötelenince aynı yerel öteleme ve portable açılışta aynı bağ üretmelidir. [M28](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=20)

## Subdivision Surface

| Görseldeki kontrol | Mevcut karşılığı veya teknik sözleşme |
| --- | --- |
| Smooth Result | Sonuç gölgelendirmesi corner normal fanlarından gelir. Smooth mod aynı fanın birim normallerini açı veya alan ağırlığıyla birleştirir. Flat mod yüz normalini korur. Geometrik subdivision seviyesi ve UV dikişi bundan bağımsızdır. Ayrı Smooth Result kontrolü teknik ek kapsamındadır. |
| Use NURMS Subdivision | M16’da Catmull–Clark ve düz bölme ayrı algoritma seçenekleridir. Chorono’nun mevcut seçeneği Catmull–Clark ve Refined cage/Limit vertices değerlendirmesidir. Algoritma seçicisi düz bölmeyi ayrıca sunabilir. |
| Isoline Display | Girdi kenarının alt segmentlerini provenance üzerinden göster. Topoloji, seçim kimlikleri ve export yüzleri aynı kalır. Isoline görünümü için ayrı kontrol planlı. |
| Show Cage ve iki renk | Cage ve evaluated yüzey örtüsü ayrı görünüm kontrolleri ve renkleri taşır. Picking bağlamı kaynak cage veya evaluated mesh olarak görünür olmalı. Renklere durum etiketi ve çizgi stili eşlik eder. |
| Display Iterations ve Render Iterations | Mevcut Levels ve Separate render Levels tam sayı `0–4` kullanır. Ayrı render seviyesi etkin stack ucunda çalışır. Düzey 0 özdeş sonuç verir. Verimli çıktı sınırı değerlendirmeden önce doğrulanır. |
| Display Smoothness ve Render Smoothness | Ayrı sayısal kontrol için önerilen `s∈[0,1]`, aynı düzeydeki düz ve Catmull–Clark konumlarını `P′=(1−s)P_linear+sP_smooth` ile karıştırır. `s=0`, düz bölme. `s=1`, standart stencil. UV ve çıktı kimliği her iki uçta aynı kalır. |
| Separate By Smoothing Groups ve Materials | Seçilen sınır türlerini stencil için açık sınır veya crease politikasıyla değerlendir. Slot ve normal sınırı ayrı seçeneklerdir. Aynı konumdaki ayrık corner UV’leri ayrı kalır. |
| Update Options: Always, When Rendering, Manually ve Update | Always etkileşimli önizlemeyi yeniden üretir. When Rendering final sırasında güncel kaynağı değerlendirir. Manually son doğrulanmış önizlemeyi revizyon bilgisiyle gösterir ve Update yeni değerlendirme ister. Final/export her koşulda güncel kaynağı değerlendirir. Geç sonuç daha yeni revizyonu ezemez. |

M16’nın sayısal kabulleri küpte `6→24→96` quad, boundary stencili, semi-sharp decay ve UV seam korunmasını içerir. Ek görünüm, sınır ve güncelleme seçenekleri aynı fixture’da gizmo/picking ve export ile birlikte doğrulanır. [M16–M17](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=17) · [3D Teknik El Kitabı §6.4 ve §21](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=22)

## Selection, Soft Selection ve Paint Deformation

| Görseldeki kontrol | Kitap kapsamı ve 3D sözleşmesi |
| --- | --- |
| Vertex, Edge, Border, Face, Element ve seçili öğe sayısı | Beş seviye ve sayaç var. Açık sınır tek incident yüzlü kenarlardan, Element kenardan bağlı yüz adasından gelir. Square, Circle ve Lasso aynı 2D bölge çekirdeğini kullanır. Gizmo yalnız mantıksal seçimin benzersiz vertex’lerini taşır. |
| By Vertex | Vertex modunda seçimi Edge veya Face moduna çevir. Any bir incident vertex, All iki uç ya da bütün yüz köşelerini şart koşar. Inspector’daki Vertex match ayarı Edit menüsüne ve bağlam menüsüne de uygulanır. |
| Ignore Backfacing | Inspector anahtarı viewport tıklama, bölge ve sağ tık hedefinde `n·v>0` koşulunu uygular. Perspektifte `v` göz noktasına doğru, ortografikte `v` sabit bakışın tersidir. Bir vertex veya kenar, incident mantıksal yüzlerinden en az biri öne bakıyorsa adaydır. X-Ray örtü kontrolünü ayrı yönetir. |
| By Angle ve açı | Face modunda yüz komşuluğunda iki yerel birim normal için `dot(n₀,n₁)≥cos(θ)` koşuluyla yayılır. Derece alanı 0–180, ilk değer 30’dur. Geçersiz normal geçişi durdurur. Ortak kenarı bulunan yüzler değerlendirilir. |
| Shrink, Grow ve Invert | Vertex, Edge ve Face’te `Grow(S)=S∪N(S)`. Shrink dışarıyla komşu seçili öğeleri çıkarır. Invert geçerli bileşen domain’ini tersine çevirir. Üç komut Inspector, Edit ve viewport bağlam menüsünden çalışır. |
| Ring, Loop ve adım alanları | Loop düzenli quad vertex’te karşı kenarı, Ring quad içindeki karşı kenarı izler. Edge modunda Shift ile ikinci kenara gelince benzersiz en kısa yol görünür, tık yolu seçime ekler. Pole, açılan sınır ve non-manifold girişinde durulur. |
| Preview Selection Off, SubObj, Multi | Off önizlemeyi kapatır. Current Mode yalnız etkin domain’de adayı gösterir. Multiple Components modlar arası adayları farklı işaretlerle gösterir. Hover kaynak/Undo yazmaz ve işlem başladığında kimlik kümesi sabitlenir. |
| Soft Selection | Edit Mesh, 2D ile aynı Falloff / Pinch / Bubble grafiğini ve ağırlık eğrisini kullanır. Uzaklık aynı bağlı elemanda, nesne-yerel XYZ metrelerinde en yakın seçili vertex'ten ölçülür. Viewport etkilenen noktaları ağırlıklarına göre tonlar. |
| Paint Deformation | Yerel yüzey üzerinde Push/Pull, Relax ve Revert fırçaları. Düşük seviyeli mesh için adaylar dünya yarıçapı ve falloff ile sorgulanır. Örnekler geodesic/derinlik filtresine göre sınırlanır. Tek stroke tek Undo ve seyrek vertex ofseti üretir. Bu teknik ek, mesh fırça panelinin kapsamını tanımlar. |

Kabul fixture’ları kapalı küp, açık Plane, vertex’te değen iki ayrı ada, konkav lasso ve katmanlı occlusion içerir. Katmanlı fixture’da X-Ray açık/kapalı ve backface filtresi ayrı ölçülür. Grow/Shrink deterministik kimlik kümesi üretir. Soft Selection kopuk adaya sızmadan çalışır ve sabit vertex’i korur. [Seçim ve atama](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=5) · [3D Teknik El Kitabı §6](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=22)

### v0.6.0 bileşen seçimi ve Soft Selection kabulü

Başlangıç `efa230c2`. 3D Teknik El Kitabı §6.3–6.5 (s. 22–23), 3D Model Edit/Modifier §3–4 (s. 5–6) ve Mesh2D Topology §4.4 (s. 10) esas alındı. Edge adayları mevcut viewport görünürlük kurallarından gelir. Shift ile görünür bir kenara gelince son seçili kenar ile aday arasında topolojik yol aranır. Yolun iki ucu aynı quad'ın karşı kenarlarıysa Ring, düzenli valence-four vertex'te karşı yönlerse Loop oluşur. Eşit uzunlukta alternatifler önizleme oluşturmaz. Seçim modu değişiminde Face → Edge mantıksal yüz kenarlarını, Edge → Vertex benzersiz uçları korur. Inspector, viewport ve `1`–`5` aynı seçim dönüşümünü kullanır.

Nötr eğride `t=d/r`, `w=(1−t²)²` ve `d≥r` için `w=0`. 3D kitabının smoothstep örneği yerine kullanıcı arayüzü ve dönüşümler 2D ile aynı quartic / Pinch / Bubble profilini kullanır. Birimler yerel metre, varsayılan yarıçap `0,4 m`. Ayrı yüz bağlantısı adaları aynı konumda dahi ağırlık paylaşmaz. Soft Rotate yerel pivot çevresindeki tam dönüşümle başlangıç konumunu `p′=p+w(D(p)−p)` ile karıştırır. Move ve Scale aynı karışımı kullanır. Mevcut `move-vertices` M48 işlemi yalnız sonuç ofsetlerini kaydeder ve tek hareket tek Undo adımıdır. Önizleme, ağırlık ayarları ve alt nesne seçimi geçici editör durumlarıdır. Kaydedilen ofsetler mevcut sahne, raster çıktı ve komut tüketicilerinden geçer. Geodesic mesafe ile vertex pin ayarı ayrı yetenekler olarak kalır.

`polySelectionInteraction.test.ts`, açık quad'da karşı kenar Ring'ini, valence-four sphere Loop'unu ve Face → dört Edge → dört Vertex dönüşümünü doğruladı. `r=2 m` ve `d=√2 m` için `w=0,25`. `4 m` öteleme `1 m` üretti. Yarıçap sınırında ve kopuk adada etki oluşmadı. Y çevresinde `90°` ve `w=0,5` için `(1,0,−0,5)` noktasının ofseti `(−0,75,0,−0,25)` ölçüldü. Bileşen işlemleri, kısayollar ve 2D regresyonlarıyla birlikte 5 dosyada 25 test geçti.

## Edit Edges ve Edit Geometry

| Görseldeki kontrol | Kart ve uygulama sözleşmesi |
| --- | --- |
| Insert Vertex, Split | E01 ortak kenarı `p(t)=(1−t)a+tb` ile bölüp bütün incident döngülere tek yeni ID ekler. E02 Split yüz komşuluğunu ayırır. İki araç ayrı işlemlerdir. Corner UV iki yüz tarafında bağımsız taşınır. Planlı. |
| Remove | E02 Dissolve var. Ortak kenarı silip iki yüz çevrimini bir geçerli n-gon olarak birleştirir. Delete ve Collapse için ayrı komut politikası gerekir. |
| Edge Extrude | B02 açık kenar veya zincirden başlangıç uçlarını koruyup yeni quad şeridi üretir. İşaretli yerel mesafe ve yön ekseni açık parametre olmalı. Mevcut Extrude tek polygon odaklıdır. Edge profili planlı. |
| Weld ve Target Weld | V02’nin Target Weld’i iki vertex aktarımıyla var. Edge eşleme iki uç çifti ve yön seçimi gerektirir. Toleranslı toplu Weld ayrı bir seçim ve remap profili olarak planlı. |
| Chamfer | E03 miter, segment, width, overlap ve yeni slot/UV kurallarını kapsar. Bevel modifier var. Seçili edge’de yerel işlem ve köşe seçenekleri planlı. |
| Bridge, Connect | E01 planar dışbükey quad şeritlerinde karşı kenar orta noktalarını bağlar. Edge Ring ile açık şerit veya kapalı halka seçilir. Mevcut B02 Bridge ayrı bir açık sınır/eş yüz komutudur. |
| Create Shape From Selection | E05 edge grafiğinden sıralı açık/kapalı spline üretir. Dal noktaları ayrı curve segmentlerine ayrılır. Esas mesh kimlikleri değişmeden yeni Shape bir komutla oluşur. 3D eğri kaynağı ve düzlem dışı girdi davranışı planlı. |
| Edge Weight ve Crease | M16 seçili input edge’lerinde `0–10` sharpness ve decay profili var. Genel Edge Weight bağımsız boyutsuz özniteliktir. Hangi modifier’ın ağırlığı tükettiği açıkça belirtilir. Per-edge farklı değer ve öznitelik taşıma planlı. |
| Hard, Smooth ve Display Hard Edges | E05/M40 hard sınır normal fanını böler. Smooth komşu fanlara izin verir. Viewport renk katmanı normal durumunu gösterir. Renk ve normal ağırlıkları kaynak pozisyonu veya UV seam’i değiştirmez. Ayrı kontrol ve overlay planlı. |
| Edit Triangulation ve Turn | E04 konveks, geçerli bir quad çiftinde diyagonali değiştirir. Face-corner UV, materyal ve kaynak polygon kimliği korunur. Mevcut Triangle Inspect teknik tasarımda read-only varsayılan. Diyagonal authoring ve yön değiştirme planlı. |
| Repeat Last | Son doğrulanmış tekrar edilebilir komutun parametreleri, güncel uyumlu seçimde yeniden çözülür. Önceki öğe ID’leri ve geçici preview taşınmaz. İşlem yeniden normalize edilir ve bir Undo adımı oluşturur. |
| Constraints | Component Move için None, Edge ve Face doğrultuları seçim uzayına uygulanır. Edge komşu segment izler, Face teğet düzlemine iz düşürür. Tekli ve çoklu hareketin sınır davranışı tanımlanır. Mevcut XYZ/düzlem gizmosu var. Yüzey kısıtları planlı. |

Başarı ölçütleri bir ortak edge split’inde T-junction oluşmaması, Weld’de hedefin korunması, Bridge’de yüz yönünün doğru olması, Chamfer’de yeni strip UV’lerinin taşınması ve Turn’de yüz kimliğinin sabit kalmasıdır. Her topoloji aracı yeni/korunan/silinen ID sözlüğü ve köşe öznitelik aktarımını üretir. [Vertex ve Edge kartları](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=7) · [Border ve Polygon kartları](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=9)

## Edit Mesh komut yüzeyleri ve E01 Connect

Inspector aktif bileşen modunda Geometri, Seçim ve seçim filtrelerini ayrı
gruplarda açar. Üst şeritteki **Mesh Commands**, Modeling Toolbox ve
masaüstü Edit menüsü aktif moda göre aynı komutları sunar. Viewport sağ tık
menüsü ve Inspector aynı seçim önkoşullarını kullanır. Edge modunda bir
kenar seçip **Mesh Commands → Edge Ring** yoluyla halkayı genişletin.
Topoloji sayıları Inspector’ın açılır ayrıntısındadır.
Klavye ile mod düğmeleri arasında yatay oklarla gezinilir. Inspector'dan
başlatılan önizleme Onayla/İptal düğmelerine odak verir ve uygun olduğunda
çağıran düğmeye döner.

Ana 3D Teknik El Kitabı v1 §4 s. 11–15, §6.1 s. 21, §7.1 s. 24 ve
Model Edit ve Modifier Teknik El Kitabı v1 §4 s. 6, E01 s. 8, M48 s. 24
temel alındı. E01'in `p(t)=(1−t)a+tb` bağıntısı, `t=0,5` ile nesne yerel
metre uzayında uygulanır. Edge modunda iki karşı kenar seçilebilir veya
bir kenardan **Edge Ring** ile açık quad şeridi ya da kapalı halka seçilebilir.
Her hedef yüz dışbükey ve düzlemsel dörtgen olmalı. Her seçili kenarın bir
geçerli karşı çifti bulunmalı. Aynı yüzde ek seçili kenar veya kesişen iki
bağlantı reddedilir. Planarlık mevcut `triangulateMesh` toleransını kullanır.

Kenar başına tek yeni vertex ve hedef quad başına tek bağlantı eklenir.
Komşular aynı vertex kimliğini paylaşır. UV ve normal her köşenin kendi
yüzünde hesaplanır. Mevcut UV dönüştürücüsü seam ve cut değerlerini bölünmüş
kenarlara, winding ve materyal slotunu yeni yüze aktarır. Etkilenen UV packing,
geçersiz geometri ve mesh bütçesi ihlali tüm işlemi durdurur. Bu profil her
hedef quad için bir segment üretir. Pinch ve Slide sonraki E01 kontrolleridir.
Önizleme ve iptal taslağa yazmaz. Onay tek Undo üretir. İki kenarlı kayıtlar
eski kimlikleri ve aynı geometriyi korur.

Bağımsız beklentiler tek quad için `4/4/1 → 6/7/2`, iki yüzlü açık şerit
için `6/7/2 → 9/12/4` ve birim küpte dört halkalı kenar için
`8/12/6 → 12/20/10` V/E/F'dir. Kapalı küpte Euler 2 kalır ve dört yeni
bağlantı kapalı bir halka oluşturur. Açık şeritte birim alan dört eşit yüze
bölünür. `editPolyCommands.test.ts` bu değişmezleri, UV ve slot aktarımını,
portable açılışı ve Undo/Redo'yu doğrular.

## Görselin ötesindeki kitap kapsamı

- **Seçim ve inceleme** · Named selection sets, domain çevirisi, Select Similar, topoloji ve UV tanıları, referans bağları. Kimlik setleri stage parmak izi ve kaynak revizyonuyla tutulur. [3D Teknik El Kitabı §6 ve Ek A](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=22)
- **Yüz ve sınır** · Region Extrude, Inset/Outset, Cap/Fill, Knife ve Loop Cut. Açık sınır, konkavlık, self-intersection, materyal ve corner UV kuralları araç başına belirlenir. [Model Edit el kitabı §7–8](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=9)
- **Düzenlenebilir kalite** · Edit Cage/Output, viewport/render ayrımı, stable-ID öznitelik remap, yeniden bağlama tanısı, sayısal giriş ve işlem açıklaması. [Model Edit el kitabı §9–10 ve §25–28](../../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=11)
- **Kapanış kabulü** · Geometri invariants, UV/material/skin/morph eşleme, Undo/Redo, portable kaydı açma, gerçek viewport ve final render, yoğun mesh performansı. [3D Teknik El Kitabı §22–23](../../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=84) · [3D modelleme iş kartları](../README.md)
