# v0.6.3 · 3D mesh modelleme ve modifier planı

28 Kasım 2026 · **3D4/Q1 ve G3D1 için plan.** Dal `codex/editor-v0.6.3`,
başlangıç `codex/editor-v0.6.0` / `6b1d0a0c`. İlk hedef, mevcut kutulu 3D
detay editöründe bir primitive'in yüzünü düzenlemek, modifier sonucunu
görmek ve aynı sahneyi portable kayıttan açıp 2D raster çıktısında üretmek.
Bağımsız Model çalışma alanı aynı kaynak ve komutları kullanır.

**28 Kasım · CREATE-3D-001 uygulaması:** [mouse ile primitive ve Shape
oluşturma](creation/README.md) eklendi. Box/Cylinder/Cone taban→mouse-up→
yükseklik→ikinci tık; Sphere/Plane tek sürükleme; Rectangle/Circle tek
sürükleme ve Ellipse iki yarıçap adımı kullanır. Çalışma düzlemi ve sayısal
alternatifler aynı transaction'a bağlıdır. Native Shape kaynağı v6, curve
renderer, seçim/Inspector, Duplicate, portable ve surface snapshot adaptörü
aynı teslimdedir. Ayrı oluşturma kabul kaydı önceki modifier kabulünün yerine
geçmez; güncel kanıt [oluşturma sözleşmesinde](creation/README.md) izlenir.

## Başucu kitapları ve çalışma kartı

### Edit Mesh sürükleme ve sayısal komutları

`codex/editor-v0.6.0` başlangıç revizyonu `efa230c2`. 3D Teknik El Kitabı §7.2, §7.4 ve §7.7 (s.24–28) ile Edit ve Modifier kitabı E01, E03, P01 ve P02 (s.8–9) bu akışı tanımlar.

- Select aracında seçili Edge üzerinde `⌘` ile Chamfer, `Shift` ile Fillet sürüklenir. Chamfer mevcut düz yüzey setback'ini kullanır. Fillet, yerel metreyle yarıçap ve 2–8 profil dilimi alır. İki incident normal arasındaki `α` açıya göre kiriş düzlemleri kapalı dışbükey mesh'i keser. Yarıçap komşu köşeye ulaştığında işlem reddedilir. 1 m küpün tek kenarında 0.1 m yarıçaplı üç dilim 14 vertex, 21 edge, 9 polygon üretir. Sekiz yeni nokta, analitik çember üzerinde 1e-9 m toleransla doğrulandı.
- Edge modunda `Shift+C` Connect önizlemesini açar. Karşılıklı quad kenarlarının paylaşılan vertex'leri `i/(k+1)` oranına yerleşir. Birim küpte `count=2` seçili halka doğrultusunda −1/6 ve +1/6 m noktalarını üretir. Yeni aralık 1–8 ve ilk kayıtların varsayılanı bir orta noktadır. Materyal, UV chart ayrımı ve şerit yüzlerinin ebeveynliği korunur. Etkin Edge önizlemesinde `↑`, `↓` ve tekerlek Connect adedini, Chamfer genişliğini veya Fillet dilim sayısını ayarlar.
- Seçili Face üzerinde `Shift` sürükleme Extrude yüksekliğini belirler. `⌘` sürükleme Bevel yüksekliğini belirler. Tuş/buton bırakıldıktan sonra viewport içinde yatay hareket kapak ölçeğini değiştirir. Tıklama veya Enter önizlemeyi uygular. Her iki aşama da aynı komut ve tek Undo kullanır. Cap scale 0.01–10 aralığında boyutsuzdur ve kapak vertex'lerinin ortalaması etrafında uygulanır. 1 m Plane, 0.5 m yükseklik ve 0.75 ölçek ile 0.75 m genişliğinde bir kapak üretir. Sayısal Inspector ve Quick Appearance aynı preview değerlerini kullanır.

Kısa Shift tıklaması seçimi kullanır. Uygun bir seçili bileşen bulunmadığında gezinme kısayolları çalışır. MCP `edit_model3d_poly` aynı doğrulamayı, geri almayı ve portable yeniden oynatmayı kullanır. Gesture ve seçimin ekran durumu sahneye kaydedilmez. QuickJS SceneAPI için özel bir mesh düzenleme girişi bulunmuyor. [Komut ve sayısal doğrulamalar](poly/surfaceToolsCommands.test.ts)

| Konu | 3D Teknik El Kitabı v1 | 3D Model Edit ve Modifier Teknik El Kitabı v1 |
| --- | --- | --- |
| Model ve ölçü birimleri, mesh bağlantısı, seçim | [§§2–3, s. 6–10](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=6) · [§§5–6, s. 16–23](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=16) | [§§2–3, s. 4–5](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=4) |
| Modeling ekranı, araç ve inspector durumları | [§4, s. 11–15](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=11) | [§4, s. 6](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=6) |
| Edit Poly araçları ve sayısal tanımlar | [§7, s. 24–29](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=24) | [§§5–8, s. 7–10](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=7) |
| Stack, modifier algoritmaları ve yüzey kanalları | [§§8–10, s. 30–46](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=30) | [§§9–10, s. 11–12](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=11) · [M01–M58, s. 13–26](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=13) |
| Sayısal örnek, kaynak kaydı, limit ve kabul | [§§22–23, s. 84–89](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=84) | [§§25–28, s. 27–30](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=27) |

Sayfa bağlantıları fiziksel PDF sayfasına gider. Kitapların örnek API'leri,
ekranları ve öncelikleri teknik başvurudur. Her değişiklikte ilgili kartı ve
iki kaynaktaki karşılığını aç. İş kartına hedef commit, matematik ve giriş
uzayı, birim/tolerans, algoritma ve sınır koşulları, değişen veri alanları,
UI durumları, komut ve kayıt davranışı, sayısal fixture ve beklenen sonucu yaz.
Kitap önerisiyle dalın sözleşmesi ayrıştığında uyarlamayı ve doğrulamasını belirt.

Görseldeki mesh seçim, Edit Edges ve Subdivision kontrolleri için [Inspector teknik eki](inspector/README.md) kitap kapsamını, mevcut uygulamayı ve yeni araç sözleşmelerini kaydeder.

## Primitive segmentleri

**Modeling → Inspector → Geometry** altında Box için X, Y ve Z, Plane için
X ve Z, Sphere için boylam ve enlem, Cylinder ve Cone için çevre ve yükseklik
ayarlanır. Sayılar tam sayı aralıklardır. Metin onayı veya sayısal sürüklemenin
bırakılması tek draft komutuyla kaynak geometriyi değiştirir. Apply & return
proje Undo adımını oluşturur.

Kaynakta segment belirtilmediğinde v1 üreticinin tam yüz, köşe ve UV kayıtları
korunur. Box ve Plane eksen başına 1, Sphere 24×16, Cylinder ve Cone 24×1
başlangıç değerlerini kullanır. Bu değerlerden sapıldığında v2 üretici seçilir.
İki düz yüzün ortak Box kenarı aynı tamsayı ızgara noktalarına bağlanır. Düz
yüzlerde UV aralıkları yerel metreyle, eğri gövdelerde UV aralıkları birim
UV şeridiyle ölçülür. Sphere kutupları ve Cone tepesi tek geometrik verteks
kullanır. Silindir ve koni kapakları düz n-gon olarak kalır. Topoloji sınırı
primitive başına 4096 yüz ve eksen başına 128 aralıktır.

MeshSnapshot, UVW Map, yüz materyalleri, seçim, Convert ve PrimitiveScene
üreticinin aynı mantıksal verisini kullanır. Reference Clone kaynak objenin
segmentlerini alır. Düzenlenmiş UV, yüz materyali, bileşen seçimi, Skin,
yüz boyaması veya bake ile bağlı kaynaklarda Geometry kontrolü bağlantıyı
korumak için değişikliğin neden engellendiğini gösterir. Segment sayısı
yapısal modelleme girdisidir. MCP `edit_model3d_object` içindeki `set_segments`
aynı kaynak komutunu çağırır. Sayı değişikliği Timeline, 3D Wire, State Machine
ve QuickJS SceneAPI üzerinden sürülmez. Proje JSON segment sayılarını saklar.
GLB değerlendirilen üçgenleri taşır.

Referanslar ana 3D el kitabı §§2.3–2.6 ve §3.1, s. 7–9 ve §8.1, s. 30,
Model Edit el kitabı §§2–3, s. 4–5, O02, s. 10 ve §9, s. 11. Yerel metre,
manifold yelpazelere ve topoloji parmak izine mevcut mesh sözleşmesi sahip
çıkar. Box 2×3×4 için bağımsız hesap 2(2×3 + 3×4 + 2×4) = 52 quad ve
312 GLB üçgen köşesi verir. Otomatik kabul, v1 kaynak
eşitliğini, beş şeklin manifold ve winding kontrollerini, UV sürekliliğini,
topolojiye bağlı kaynakları, proje Undo, kopya ve GLB erişicisini kapsar.

## Mevcut taban ve yeniden kullanım

- [MeshSnapshot](poly/meshSnapshot.ts) primitive'lerden mantıksal vertex,
  edge, yüz ve köşe verisi türetir. [PrimitivePolyView](poly/PrimitivePolyView.ts)
  seçim ve ölçümü, [PrimitiveRenderGeometry](poly/PrimitiveRenderGeometry.ts)
  çizim tamponunu bağlar. Var olan topolojiyi ve seçim araçlarını genişlet.
  Konveks fan üçgenlemesini, konkav yüzlerde yüz düzlemine izdüşüm ve sağlam
  tessellation ile tamamla. Picking mantıksal kenarı seçer. Render üçgenlerinin
  iç diyagonalleri düzenleme topolojisine girmez.
- [Stack sözleşmesi](stack/contracts.ts) tanım, instance, uygulama,
  operasyon ve topoloji parmak izi için başlangıçtır. V4/modeling v1
  primitive kaynağı ve seçim katmanı çalışır. Yazılabilir Edit Poly işlemi,
  kaynakta kalıcı stack ve stack bake bu planın işleridir.
- Mesh2D'den kaynak üzerinde sıralı, tekrarlanabilir değerlendirme ve tek
  komutla yayınlama davranışını al. [Ortak yığın yürütücüsünü](../../modifiers/ModifierStack.ts)
  ilk işte saf sıralama ve prefix değerlendirmesi için incele. [Mesh2D modelleme](../../geometry/mesh2d/modeling/README.md)
  düzlemsel piksel ve delik kısıtlarıyla çalışır. 3D, metre uzayında yüz-köşe
  özniteliği ve hacim/yön kurallarını kendi adaptörlerinde uygular.
- [UV kanalları](../uv/modelUvChannels.ts), [primitive UV kaynağı](../uv/primitiveUvChannels.ts),
  [yüz materyalleri](poly/primitiveMaterialSlots.ts) ve [Texture Set](../texture/modelTextureSets.ts)
  mevcut bağları belirler. Test en az iki kanalı kullanır. Desteklenen UV0–UV3
  kanal/point kimliklerini, seam, slot ve kullanıcı normallerini, araç kartının
  açık aktarım politikasına göre koru. Güvenli eşleme yoksa işlemi tanıyla durdur
  ya da ilgili bake'i açıkça eski olarak işaretle. Yeni yüz üyeliğini üretici
  `fN` deseninden çıkarma. Güncel mantıksal yüz kimliği kullan.

## İlk teslim sırası

| Yol haritası kartı | v0.6.3 kapsamı | Çıkış koşulu |
| --- | --- | --- |
| Q1-A/B · Kaynak ve seçim | Bağlantı, nesne-yerel pozisyon, yüz-köşe kanalları ve türetilen render verisini ayır. Revizyonlu seçim ve kaynak → render provenance. İlk profil yerel primitive ve en fazla iki incident yüzlü half-edge bağlantısı. | Box 8 vertex / 12 kenar / 6 quad. Açık küpün sınırı bir döngü. UV dikişi veya flat normal kapalı küpte sınır üretmez. Konkav yüzün çizim üçgenleri geçerli, picking mantıksal yüzü döndürür. Wire ve non-manifold kaynaklar editable dönüşümde tanıyla reddedilir. |
| Q1-C · `POLY-EXTRUDE-001` ve M48 | Tek düzlemsel dışbükey yüz, tek segment. `p′ = p + d·n`, işaretli yerel metre. Son yüz kaynak yüz kimliğini taşır. Yan yüzlerde her UV kanalında U çevrenin normalize yay uzunluğu, V tabanda 0 ve uçta 1. | XZ birim Plane, +Y yönünde 2 m → 8 vertex, 12 kenar, 5 quad, dört kenarlı tek açık alt sınır. UV0/UV1, slot, seçim, no-op, self-intersection, stale revision, Commit/Cancel ve tekrar açma doğrulanır. Önceki aşamada konum değişirse replay çalışır. Hedef silinirse `Needs Rebind` verir. |
| Q1-E · `MOD-STACK-001`, M47 ve M04 | Base → sıralı uygulamalar. Edit Poly kaydı, seçim maskesi ve XForm. İlk maske kararlı vertex kimliklerinde 0/1. XForm yerel pivotta `G·T·R·S·G⁻¹`, normal `normalize((A⁻¹)ᵀ n)`. | Maskede 0 değişimsiz, 1 tam dönüşüm. Disable gelen mesh ve maskeyi geçirir. Dönüşüm ve tersi konumu geri getirir. Singular matris reddedilir. Negatif determinant, winding ve tangent işaretinde doğrulanır. |
| Q1-F · `MOD-MIRROR-001`, M01 | İlk kart yerel X ve düzlem ofseti kullanır. `p′ = p − 2n[n·(p−o)]`, `n` birim normal. Yansıyan kopyada winding, corner normal/UV ve slot aktarımını doğrula. | x=0 düzleminde (2, 3, −1) → (−2, 3, −1). İlk dikey akışta extrude edilmiş Plane, x=−1 m civarında ayrı kopya üretir. Bisect, seam weld ve çok eksen daha geniş M01 kartındadır. Orada yarım küp tek dikişli kapalı küpe dönüşür. |
| Q1-F · `MOD-SUBDIVISION-001`, M16 | Catmull–Clark, viewport/render Levels 0–4 (ileri profil aşağıda), edgeOnly/edgeAndCorner sınırı, explicit input edge'lerinde uniform semi-sharp crease. UV0–UV3 ayrı linear face-varying topolojidir. | Küp 8/12/6 → 26/48/24 → 98/192/96; Level 0 identity, boundary/corner ve crease stencil/decay, UV seam, slot, stable ID, Undo ve portable/raster. |

Çekirdek sağ elli, Y-up ve metre kullanır. Radyan hesap katmanına aittir.
Mevcut derece alanları ve `timeMs` korunur. Uzunluk, alan ve robust predicate
toleranslarını fixture ölçeğiyle kaydet. Weld eşiği ayrı araç parametresidir.
Kimlikleri storage index yerine kaynak/operasyon kimliği ve üretilen öğe rolüyle
türet. Winding, manifold, sıfır alan, tekrarlı yüz, açık sınır ve kesişmeyi
işleme uygun düzeyde doğrula. Yanlış veya eksik girdi atomik olarak reddedilir.

## Modifier yığını ve UI

1. **Kaynak.** Eski `Model3DData` v1–v4 okunur. İlk başarılı geometri Commit'i
   için öneri v5/modeling v2'dir. Parametrik base korunur, işlem seçili M48
   uygulamasına eklenir veya ilk M48 atomik oluşturulur. Açık Convert ayrı
   komutla editable base üretir. Ekleme, Undo, clone/instance ve portable kayıt
   kararlı nesne/uygulama kimlikleri taşır. Runtime tamponları türetilir.
2. **Değerlendirme.** Yürütme kaydedilen dizide base → output ilerler. Her
   katman immutable mesh ve maske alır, mesh, kimlik eşlemesi, seçim, değişen
   kanallar ve tanı döndürür. İnsert, sıralama, toggle ve silme en erken değişen
   aşama ve devamını yeniden değerlendirir. XForm ile Mirror sırası değişince
   farklı sonuç veren fixture, yürütme sırasını ve Undo'yu doğrular. Cache
   kaynak/revizyon, araç sürümü,
   parametre, maske, bağımlılık, zaman ve kaliteyle anahtarlanır. İptal ve geç
   gelen sonuç yayınlanmaz. Kaybolan hedef, ilgili ve bağlı aşamalarda
   `Needs Rebind` üretir. Editörde son geçerli preview açık tanıyla gösterilir.
   Final render/export geçersiz zinciri reddeder.
3. **Ekran.** Mevcut Modeling/Modifiers panelini genişlet. Solda seçime uygun
   araçlar, ortada Edit Cage ve Output, sağda base altta/output üstte yığın ve
   etkin satırın inspector'ı, durum alanında seçim ve V/E/P/T sayıları. Satır
   ad, etkinlik, sıra, parametre ve hata gösterir. Viewport'ta gizmo, perspektif/
   ortografik seçim ve X-ray görünür durumları kullanır. Inspector aynı şemadan
   varsayılan değer, birim, aralık ve reset üretir. Boş seçim, çalışıyor ve
   geçersiz sonuç durumları görünürdür. Triangle Inspect mantıksal yüzle
   eşleşen salt okunur teşhistir. Üretim listesi gerçek evaluator ve kaynak
   capability'si olan türleri sunar.
4. **Etkileşim.** Araç Idle → Armed → Preview → Commit/Cancel ilerler.
   Sürükleme ve sayısal giriş aynı parametreyi işlem başlangıç snapshot'ında
   değerlendirir. Enter tek yerel Undo kaydı üretir. Esc, no-op, hata veya
   stale commit kaynak ve Undo'yu korur. Apply & Return ana sahnede tek
   Undo'dur. UI ve MCP aynı doğrulanmış komuta bağlanır. Önizleme ve yerel
   seçim sahne dışında kalır. Esc önce etkin önizlemeyi iptal eder. Araç
   kullanılmıyorsa mevcut Edit Mode çıkışı çalışır.
5. **Apply Through ve Collapse.** Apply Through(i) sonucu yeni base olarak
   yayınlar, uygulanan prefix'i kaldırır ve sonraki aşamaları yeniden hesaplar.
   Collapse All tüm sonucu yeni base'e bake eder. Eski kaynak ve stack Undo
   ile geri gelir. Yalnız seçili satırı uygulama matematiksel eşdeğerlik veya
   ilk sıra gerektirir. Bu işlemler kaynak ve öznitelik bake desteğiyle ayrı
   kabul alır. Satırın açılıp kapanması salt inspector durumudur.

**Inspector düzeni.** Ana el kitabı §4.1–4.4 (s.11–13) ve Edit/Modifier
kitabı §4, §9 (s.6, 11) esas alınır. Modeling Inspector seçili mesh için
Object/Edit Mesh ve Modifiers sekmelerini gösterir. Sekmeler ok tuşları ile
gezilebilir. Beş bileşen düğmesi, X-Ray, seçim bilgisi ve vertex/edge/face sayıları
aynı karttadır. Alt modun araç grubu seçim koşullarını gösterir.
Face material, yüz seçiminde görünür. Ayrıntılı topoloji ölçümleri açılır bölümdedir.

**Viewport bağlam menüsü.** Sahnede görünür ve kilidi açık bir mesh'e sağ tıklayıp
Edit Mesh seçilir. Viewport odaktayken 1 Vertex, 2 Edge, 3 Face, 4 Border ve
5 Element seçer. Sağ tıklama bileşen altındaki seçimi günceller. Bileşen zaten
seçiliyse mevcut seçim ve Target Weld için seçim sırası korunur. Vertex
menüsünde Target Weld, Edge menüsünde Dissolve, Face menüsünde Extrude,
Inset ve Select Linked vardır. Border açık sınır kenarlarını, Element bağlı
yüz gruplarını seçer. Select Linked seçili yüzlerin adalarına genişler ve
Element moduna geçer.
Shift+F10 aynı menüyü mevcut seçimle açar. Araçlar Inspector önizlemesi ve
mevcut Undo/Redo komutları üzerinden çalışır.

Yığın mevcut descriptor kategorileriyle modifier ekler. Base alttadır ve sıra
yukarı doğru değerlendirilir. Etkinlik her satırda, sıralama ve kaldırma seçili
modifier ayarlarının yanındadır. Apply Through ve Collapse, Apply to mesh
bölümündedir. Etkin preview sırasında Inspector sekmesi ve viewport bileşeni
kilitlenir. Enter/Commit ve Esc/Cancel mevcut komut ve geçmiş sınırını kullanır.
Lathe yerel X koordinatı negatif olmayan bir profil ister. Merkezli native
Shape listesi Lathe için gösterilmez.

**Modeling araç çubuğu ve pencereler.** Object Tools ve Snap ikonları
Modeling ile UV arasında durur. Dar pencerede çalışma alanı seçicisinin
yanında yer alır. Snap hedefler, grid ve edinme ayarlarını
gösterir. Grid açıkken iş düzlemi üzerinde yakalanan nokta viewport'ta işaretlenir.
Nesne oluşturma artı imleciyle gösterilir. 3D paneller sekme çubuğundan veya
Window menüsünden Electron penceresine çıkarılır. Pencerenin başlığı
taşınabilir, Dock panel paneli kayıtlı dock konumuna döndürür.

**Işık konumu ve hedefi.** Point, Spot, Directional ve Area ışıklarında
gövdeyi ve hedefi **Move** ile ayrı ayrı taşıyabilirsin. **Rotate** gövdeyi
sabit tutup hedefi ışığın çevresinde döndürür. Inspector, **Position** ve
**Target** koordinatlarını sahnenin görüntü biriminde gösterir. Point ışığın
hedefi **View from Light** yönünü belirler. Işık her yöne yayılır. Spot ve
Directional ışıklar hedefe bakar. Area hedefi viewport’taki kapsama alanını
yönlendirir.

**Bileşen seçimi ve taşıma.** Edge Loop düzenli quad komşuluğundan devam eder;
Edge Ring quad'ın karşı kenarını izler. Select Parallel Edges son seçili
kenarın iki yönüne beş derece tolerans uygular. Vertex, Edge, Face, Border ve
Element seçimlerinin benzersiz vertex'leri aynı gizmayı kullanır. Pivot bu
vertex'lerin ortalamasıdır. XYZ tutamaçları yerel ekseni, XY/XZ/YZ tutamaçları
iki ekseni taşır. Ekrana kenardan bakan düzlemler gizlenir. M48 Move işlemleri
ardışık sürüklemeleri seyrek XYZ ofsetlerinde birleştirir ve UV/topoloji
kimliklerini korur. Her sürükleme bir Undo adımıdır.

**Edit Mesh kısayolları.** Edge modunda ilk kenarı seç ve ikinci kenara
`Shift` ile tıkla. Benzersiz en kısa Ring veya Loop güzergâhı fareyle önceden
görülebilir. Eşit uzunluktaki güzergâhlar normal eklemeli seçim davranışına
geçer. Viewport odaktayken `Shift+C` Connect önizlemesini açar. Etkin Edge
önizlemesinde `↑`, `↓` ve kaydırma tekerleği Connect adedini, Chamfer
genişliğini veya Fillet segmentini ayarlar.

Select aracıyla seçili kenarda `⌘` sürüklemesi Chamfer, `Shift` sürüklemesi
Fillet başlatır. Seçili yüzde `Shift` Extrude, `⌘` Bevel başlatır. Bevel'in
ilk sürüklemesi yüksekliği belirler. Ardından yatay fare hareketi kapağı
ölçekler, tıklama veya Enter uygular. Geometri komutları aynı önizleme ve Undo
sahibini kullanır. Kısa Shift tıklaması seçime gider. Uygun bileşenin dışında
aynı hareketler kamera gezinmesini kullanır.

Select aracı, tüm bileşen modlarında **Square**, **Circle** ve **Lasso** ile
bölge seçer. Inside bileşenin tamamını, Touching kesişmesini kullanır. Shift
seçime ekler, Alt çıkarır. X-Ray kapalıyken görünürlük düzenlenen mesh'in
uç, orta nokta ve yüz örneklerinden sorgulanır. X-Ray derinlik örtüsünü
kaldırır ve kamera kırpmasını korur. Tek tıklama mevcut bileşen seçimini kullanır.

**Texture Edit.** Ana mod çubuğundaki Texture Edit, proje görsellerini ve
katmanlı texture kaynaklarını açar. New texture / sprite çizimi başlatır.
Save as Asset, görüntü ve düzenlenebilir katman reçetesini proje varlıklarına
ekler. Sahne katmanı yalnız ayrı bir yerleştirme işlemiyle oluşur.

**3D ana menüsü.** Açık sahnede File, taslağı uygulama ve kapatma komutlarını
gösterir. Edit, seçimi ve kopyalamayı yönetir. Create, viewport oluşturma
araçlarını çağırır. Tools, Array, Line Clone, Snap ve sahne araçlarına
erişir. Views, aktif viewport'un yönünü, çerçevesini ve ayarlarını değiştirir.
Modifiers, kayıtlı modifier türlerini ve UV Editor'ü açar. Animation ve
Graph Editors, zaman çizelgesini, Curve Editor'ü, Dope Sheet'i ve rig
panellerini gösterir. Rendering, Material Graph, Material Slots, Texture
Preview, Render Settings ve 3D Export'a geçer. Kapatılmış paneller geri
açılır, ayrı penceredekiler odaklanır.

## Modifier kataloğu ve bağımlılıklar

M kimlikleri kitap kartıdır. İlk teslim yukarıdaki türlerin dar profilidir.
Q1-D'de Target Weld, Dissolve ve Inset ayrı araç olarak ilerler. Q1-F'de
ilk Catmull–Clark profili uygulandı; Shell, Bevel ve Array izler. Q1-G spline Extrude/Lathe/Sweep,
Bend ve açık yol `DEF-PATH-001` kartlarını korur. Kitaptaki P seviyesi ile
Chorono'nun Q teslim sırası ayrı kaynaklardan gelir.

**28 Kasım · 2D araçlarıyla ortak geliştirme kararı.** Q1-F Array işi,
2D'de tamamlanan Copy/Array/Snap akışlarının 3D Object Mode karşılıklarını ve
ayrı M02 stack adaptörünü içerir. Mevcut Mirror aynı nesnede mesh kopyalar;
bağımsız nesne üreten Object Mirror ayrı planlı araçtır. Q1-G, mevcut 2D
eğri/yay uzunluğu/Motion Path altyapısını uyumlu ortak çekirdekte kullanır;
3D frame, topoloji ve normal/UV adaptörleri kendi kabulünü alır.
[Kaynak taraması, iş kartları ve yeniden kullanım sınırları](object-tools/README.md).

- **P0 · temel:** M01, M04, M47, M48.
- **P1 · üretim modelleme:** M02, M05–M07, M09, M11–M13, M15–M16,
  M20–M26, M32, M40–M42, M44, M49.
- **P2 · ileri:** M03, M08, M10, M14, M17–M19, M27–M31, M33–M38,
  M43, M45–M46, M50, M54–M58.
- **P3 · ayrı motor/kapsam:** M39, M51–M53.

| Kart ve kitap sayfası | Türler ve uygulama bağı |
| --- | --- |
| [M01–M04, s. 13](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=13) | M01 Mirror, M02 Array, M03 Clone/Scatter, M04 XForm. Array kararlı kopya ID'si ve realize sınırı ister. Scatter seed ve bütçe ister. |
| [M05–M08, s. 14](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=14) | M05 Shell, M06 Bevel, M07 Extrude, M08 Sweep. Açık sınır, junction, UV ve slot politikaları önkoşuldur. M07 üretici kartı, M48 içindeki tek yüz Extrude'dan farklı kaynak alabilir. |
| [M09–M12, s. 15](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=15) | M09 Lathe, M10 Wireframe, M11 Slice/Cap, M12 Delete Mesh/Mask/Build. Profil ekseni, kesişim ve sınır onarımı ayrı kabul alır. |
| [M13–M15, s. 16](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=16) | M13 Boolean, M14 Decimate, M15 Tessellate/Triangulate. Sağlam predicate, self-intersection, seam ve kayıp tanısı gerekir. |
| [M16–M19, s. 17](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=17) | M16 Subdivision Surface, M17 OpenSubdiv/Multires, M18 Remesh/Retopology, M19 Mesh ↔ Volume. Crease, face-varying UV ve bellek bütçeleriyle başla. M16 ilk seviyede seam küpünde 26 vertex/24 quad ile sınanır. |
| [M20–M23, s. 18](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=18) | M20 Bend, M21 Twist, M22 Taper, M23 Skew/Stretch. Gizmo ekseni, sıfırda identity, Jacobian/normal ve çöken kesit sınırları. |
| [M24–M27, s. 19](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=19) | M24 Push/Displace, M25 Noise, M26 Wave/Ripple, M27 Cast/Melt. Örnekleme, seed, uzay ve deformasyon bütçesi. |
| [M28–M31, s. 20](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=20) | M28 FFD, M29 Path Deform, M30 Conform/Shrinkwrap, M31 Hook/Warp. Bağ revizyonu, döngü kontrolü. M29 Sweep ile yay uzunluğu ve rotation-minimizing frame hesabını paylaşır. |
| [M32–M35, s. 21](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=21) | M32 Relax/Smooth, M33 Corrective Smooth, M34 Laplacian Deform, M35 Mesh/Surface Deform. Öngörülebilir sınır davranışı ve rest/bind kontrolü. |
| [M36–M39, s. 22](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=22) | M36 Skin/Armature, M37 Morpher, M38 Skin Generator, M39 Hacim Koruma. Q1-O denemesi ile Q4 bind/rig ve ileri ağırlık kapsamı ayrı teslimlerdir. |
| [M40–M44, s. 23](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=23) | M40 Edit/Weighted Normal, M41 Auto Smooth/Edge Split, M42 UVW Map, M43 Unwrap UVW, M44 Material ID. Var olan UV ve materyal komutları uygun olduğunda stack adaptörüyle bağlanır. |
| [M45–M49, s. 24](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=24) | M45 Data Transfer, M46 Weight Edit/Mix, M47 Select, M48 Edit Poly, M49 UV Transform/Vertex Paint. Domain maskesi, kaynak eşleme ve attribute revizyonu açık olmalıdır. |
| [M50–M53, s. 25](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=25) | M50 Mesh Cache, M51 Procedural Graph, M52 Cloth/Soft Body, M53 Collision/Particle/Fluid/Muscle. İş zamanı, cache ve simülasyon bütçeleri ayrı kapsam kararı ister. |
| [M54–M58, s. 26](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=26) | M54 Spline Select/Normalize, M55 CrossSection/Loft, M56 Unsubdivide/MultiRes Reduction, M57 Adaptive Tessellation, M58 Substitute. Profil, dönüşüm kaybı ve 3D asset referansları ayrı kart alır. |

## Birleşik kabul

- **Sayısal:** T01 açık küp, T02 konkav plaka ve delik, T03 UV dikişli küp.
  T02'nin deliksiz konkav yüzü üçgenlenir. İç döngülü n-gon ilk editable
  profilde açık destek tanısı alır. Delik desteği sonraki teslime bağlıdır.
  Seed'i sabit en az 1000 geçerli edit adımında bağlantı, kararlı ID, kanal
  uzunluğu ve değişmez giriş kontrol edilir. Reddedilen işlemler ayrı fixture
  setinde kaynak/Undo eşitliğini doğrular.
- **Uçtan uca:** Plane → Edit Mesh → tek yüz Extrude → Mirror → Apply & Return
  → portable kaydet/aç → gerçek 2D raster. UI/MCP, pozitif/negatif/iptal/no-op,
  Undo/Redo, layer bounds, clone/instance ve eski v4 kayıtları aynı sürüm
  adayında sınanır. Çıktı profili mesh'i desteklemiyorsa açık tanı verir.
- **Ölçüm:** Kabul kaydına aday commit, fixture/seed, cihaz/GPU, görünüm ve
  kamera, tolerans, mesh sayıları, sıcak preview p50/p95, tepe bellek ve gerçek
  raster kanıtı girer. Uygulama adayında Next sunucusunu durdur, `npm test`,
  `npm run mcp:build` ve `npm run build` çalıştır. Playback desteği değişirse
  `compatibility/playback.json` ve kardeş paket kontrolünü güncelle.

## Q1-A/B uygulama kaydı · 28 Kasım 2026

İlk yerel primitive profili uygulandı. `EditableMeshSource` v1, `Model3DData`
v5 / modeling v2 içinde nesneye aittir. `geometry` ilk üreticinin dönüşüm
kökenini tutar. `editableMesh` varsa render, UV ve seçim bu kaynağı okur.
Kaynak vertex konumları ile yüz-köşe payload'ı saklanır. Half-edge bağlantısı,
render üçgenleri ve Three tamponları türetilir. Vertex/edge/face ve corner
kimlikleri Convert ve kayıt çevriminde korunur. Boyut animasyonu taşıyan
primitive'in dönüştürülmesi kanal doğrulamasında reddedilir. Kullanıcı önce
ilgili boyut animasyonunu ele alır. Sahne/nesne transform kanalları korunur.

Girişler `editableMesh.ts` içindeki `objectMeshSnapshot`, `editableMeshSnapshot`
ve ayrı `convertEditableMesh.ts` içindeki `convertPrimitiveToEditable`
fonksiyonlarıdır. UV adaptörü ve kaynak dönüşümü bu sınırla çevrimsiz kalır. `meshConnectivity`, primitive ve
editable kaynak için ortak half-edge kurucusudur. Twin, sınır ve vertex fan
kontrolü yapar. `triangulateMesh`, Newell alan vektörüyle baskın düzlemi seçer,
mevcut `closedSegmentsMeet` robust predicate'iyle yüzün basitliğini doğrular,
konveks fan sırasını korur ve konkav yüzü mevcut earcut ile üçgenler. UV
kanalları nesnenin güncel half-edge/köşe üyeliğiyle doğrulanır. Yüz materyalleri
aynı mantıksal yüz kimliklerini kullanır. Convert, implicit UV0'ı explicit
kanala çevirirken V dönüşümünün Float32 yuvarlama hatası testte `1e-7` altındadır.

Kullanım akışı Box seç → Edit Mesh → Convert to Editable Mesh → Vertex/Edge/Face
seç → Apply & Return → proje kaydet/aç şeklindedir. Shift/Ctrl ekler, Alt
çıkarır. X-Ray seçeneği viewport oturumuna aittir. `PrimitivePolyView` CSS
piksel mesafesi, ray/üçgen ve düzenlenen mesh'in yüzey derinliğini kullanır.
Kafesin mantıksal kenarları gösterilir. Render diyagonalleri seçim listesine
girmez. UI'da Convert tek yerel Undo, Apply tek ana Undo oluşturur. Açılış ve
salt seçim v4 kaynağını yükseltmez. Clone mevcut sahiplik hattını kullanır.

İlk düzenleme profili tek dış çevrimli, düzlemsel, yönlü manifold polygonları
kabul eder. Konkav yüzler desteklenir. Wire, izole vertex, 3+ incident yüz,
kopuk vertex fanı, iç döngü ve kendini kesen yüz açık tanıyla reddedilir.
Farklı yüzler arasındaki genel self-intersection analizi sonraki geometri
operasyonunun kabulüne bağlıdır. Picking CPU referans aramasıdır. Sahnedeki
başka nesnelerle occlusion ve near düzlemini kesen kenarların kırpılması
ayrı seçim genişlemeleridir. Büyük mesh için BVH ve worker değerlendirmesi
sonraki performans sınırıdır. Kaynak sınırları 8192 vertex, 8192 yüz, 32768
corner, yüz başına 256 corner ve toplam 2M contour-pair işidir.

Native portable, GLB geometri adaptörü ve raster aynı mesh'i tüketir.
Yayınlanmış Player/runtime paketleri için `editable-poly-3d` özelliği
`compatibility/playback.json` içinde sürüm bazında unsupported kaydedildi.
Web export gereksinimi bu kimliği taşır. Native editör/raster yeteneği kendi
v5 okuyucusuyla çalışır.

Doğrulama `editableMesh.test.ts`, `meshSnapshot.test.ts` ve
`PrimitivePolyView.test.ts` üzerinden yürür. Beş primitive'in konum/UV ve
sınır korunumu, dört UV kanalı, portable/clone/draft Undo, konkav yüz,
kimlik üyeliği, geçersiz kaynak ve 1000 seed'li konum snapshot'ı kapsanır.
Üretim detay editörü için `node scripts/model3d/prepare-mesh-browser.mjs` ve
`node scripts/perf/serve.mjs /private/tmp/chorono-editable-mesh-browser 4327`
komutları izole kabul ekranını açar. Gerçek UI'da Box dönüşümü, v6 vertex,
e1 edge, f0 face, 8/12/6 sayımı, Apply, Undo/Redo ve portable v5'ten raster
üretimi incelendi.

Q1-A/B'nin kabul sonucu `edf7175b` uygulama commit'ine bağlandı. Tam 647 dosya /
4529 test, MCP build, production build ve kardeş paket compatibility kontrolü
geçti. Profil sınırları ve gerçek UI/raster gözlemleri
[kabul kaydında](../../../../docs/acceptance/model3d-q1-ab.json) tutulur.

## Q1-C uygulama kaydı · 28 Kasım 2026

`POLY-EXTRUDE-001` tek düzlemsel, kesin dışbükey yüz ve tek segment için
uygulandı. Dayanaklar ana el kitabı §7.1–7.2 (s. 24–25) ve Edit Model /
Modifier el kitabı P01, işlem yığını ve attribute aktarımı (s. 9–12).
`extrudeFace.ts` saf hesap katmanıdır. `appendFaceExtrude` retained base'i
koruyarak nesneye `editPoly: EditPolySource` v1 ekler. İlk başarılı Commit
v5/modeling v2 üretir. Her M48 kaydı sırayla en fazla 32 `extrude-face`
işlemi tutar. Kaynakta GPU tamponu, preview veya seçim oturumu tutulmaz.
Genel modifier ekleme, sıralama, toggle ve Collapse Q1-E kapsamında kalır.

Örnek kullanım `appendFaceExtrude(data, 'plane', 'f0', 2, 'ext_first')`
şeklindedir. `evaluatePolyObject(object)` retained base → sıralı Extrude →
aşama UV/material override verisini değerlendirir ve `PolySurface` döndürür.
`objectMeshSnapshot` seçim ve renderer için aynı sonucu verir. `extrudeFace`
normalini mevcut `triangulateMesh` üçgenlerinin alan vektörleri toplamından
hesaplar. Bağlantı mevcut `meshConnectivity` ile kurulur ve
`editableMeshSnapshot` ile doğrulanır. Kesişim denetimi `extrudeCollision.ts`
içinde değişen yüzleri tutulan yüzlerle karşılaştırır. Ortak topolojik
vertex/kenar temasına izin verir, çaprazlama ve pozitif alanlı çakışmayı
reddeder. Robust planar işaret için mevcut `robust-predicates` kullanılır.
Senkron denetim en fazla 2M üçgen çifti işler.

Yerel uzunluk metre, normal sağ elli/Y-up sözleşmesindedir. No-op eşiği
`max(1e-9 m, yüz başlangıcından en uzak köşe mesafesi × 1e-8)` olarak alınır.
Mesafe ±1000 m ile sınırlıdır. Sıfır veya eşik altı mesafe aynı kaynağı
döndürür. Yüzün son kapağı aynı `fN` ve corner kimliklerini taşır. Yeni öğeler
mevcut mantıksal `vN/fN/hN/eN/pN` namespace'lerinin en büyük değerinden
sonra atanır. Bu yalnız ekleyen ilk profilde deterministiktir. Her işlem
input topology fingerprint'i ile korunur, storage sırası kimlik üretmez.
Silme/yeniden bağlama araçları eklenirken namespace yaşam döngüsü ayrıca
kabul edilmelidir. Konum değişikliği aynı bağlantıda replay edilir. Bağlantı
veya hedef değişirse `Needs Rebind` tanısıyla atomik olarak reddedilir.
Açık Convert, M48 sonucunu iki kez uygulamamak için retained base'i dondurur.

Kapakta her UV0–UV3 kanalının değerleri ve corner pinleri korunur, yeni cap
point sahipliği ayrılır. Yan yüzlerde U normalize çevre yay uzunluğu, V 0–1
yükseklik kullanır. Cap çevresi ve ilk dikey kenar seam olarak işaretlenir.
Yan yüz materyali seçili yüzün slot'undan gelir. Sonradan UV ve materyal
üzerinden yapılan değişiklikler son M48 işlemine override olarak yazılır ve
sonraki Extrude sırasında korunur. Düşük seviyeli UV doğrulama ve varsayılan
UV üretimi `primitiveUvValidation.ts` / `meshUvSource.ts` içine ayrıldı,
eski public import yolları korunur. Renderer, selection, UV, Texture Set ve
raster adaptörleri değerlendirilmiş mesh/UV/slot verisini tüketir.

UI akışı Plane → Edit Mesh → Face → tek yüz seç → Extrude face → Distance →
Commit Extrude şeklindedir. Sayısal giriş ve scrub aynı başlangıç snapshot'ını
kullanır. `useFaceExtrude` mevcut draft transaction lease'ini tutar, preview
kaynağa veya Undo'ya yazılmaz. Enter Commit, Esc/Cancel iptal eder. Birim
kontrolü mevcut `ModelNumber` ve metre dönüştürücülerini kullanır. Commit tek
yerel Undo, Apply & Return tek ana Undo üretir. Kaydet/aç v5'i korur.
Viewport overlay, yeni topolojiye ait projeksiyon hazır olana kadar eski
projeksiyonu çizmez. UI/MCP ortak `makeFaceExtrudeCommand` komutunu kullanır.
`extrude_model3d_face` native tool'u `layerId`, `objectId`, `faceId`,
`distanceMeters` alır ve mevcut readToken/expectedRevision kapısından geçer.

Testler `extrudeFace.test.ts`, `model3dExtrudeActions.test.ts` ve
`ModelPolyOverlay.test.tsx` dosyalarındadır. Plane ±2 m 8/12/5 ve dört açık
kenar üretir. Box dışa Extrude kapalı manifold kalır. İçe duvar çakışması,
no-op, stale kaynak, topology değişikliği, UV0/UV1, pin/slot aktarımı,
aşama sonrası UV/material düzenlemesi, ikinci Extrude, portable kayıt,
detached clone, renderer tamponları ve yeniden açılan detail draft sınanır.
İzole gerçek UI kabul ekranı `prepare-mesh-browser.mjs` ile hazırlanır,
`?shape=plane` Q1-C fixture'ını seçer. Save & reopen source normal portable
parse hattından yeni editör kaynağı açar. Verify portable raster aynı kaydı
üretim raster hattıyla çizer. Önceki v5 editable base'in detay editöründe
v4'e düşürülmesi de bu akışta düzeltilmiştir.

Bu profil, düzenlenen nesnenin retained yüzleriyle kesişimi kontrol eder.
Başka nesnelerle collision, çoklu yüz/region Extrude, segment sayısı, taper,
concave yüz Extrude ve editable operasyon yeniden sıralaması sonraki
kartlardır. Yayınlanmış Player/runtime desteği önceki `editable-poly-3d`
özelliğinin unsupported durumunu korur. Native portable ve raster v5'i okur.

Q1-C kabulü `5100e1a7` uygulama commit'ine bağlandı. Tam regresyon
650 dosya / 4540 test, MCP build, production build ve kardeş paket
compatibility kontrolü geçti. Gerçek UI'da preview/iptal, Enter Commit,
yerel ve ana Undo/Redo, kaydet/aç ve yeniden açılan kayıttan uyarısız
8812 bayt raster doğrulandı. Ayrıntılar [Q1-C kabul kaydında](../../../../docs/acceptance/model3d-q1-c.json).

## Q1-E uygulama kaydı · 28 Kasım 2026

`MOD-STACK-001`, M48 Edit Poly, M47 Select ve M04 XForm uygulandı.
Ana el kitabı §8.1 s. 30–31, deformer uzayı §9.1 s. 35 ve Modifier el kitabı
§9–10 s. 11–12, M04 s. 13, M47/M48 s. 24 incelendi. Kitabın genel katalog
sözleşmesi ilk statik nesne-yerel profile uyarlandı. Storage sırası base →
output, görünür panel sırası output → base'dir. `enabled` viewport/raster için
ortaktır. Ayrı kalite/viewport/render etkinliği, animasyon, dış bağımlılık ve
soft mask bu profilin kapsamı değildir.

`PrimitiveObject.modifierStack` v1 yalnız `modifiers`, isteğe bağlı `baseMask`
ve aşama kimliğine bağlı `outputs` UV/face-slot override'larını saklar.
Retained base nesnenin mevcut `geometry` / `editableMesh` alanıdır. Aynı
base iki defa saklanmaz. Her satır mevcut ortak `ModifierRecord` biçimindedir:
`{id,type,version:1,enabled,settings}`. İlk stack Commit'i v5/modeling v2
üretir. Q1-C `editPoly` kayıtları salt okunurken adapter ile değerlendirilir;
yalnız açık düzenlemede aynı operasyon ve stage kimlikleri genel yığına
alınır. İki biçimin aynı nesnede birlikte bulunması reddedilir.

Ortak yürütme `src/lib/modifiers/Modifier`, `ModifierRegistry` ve
`ModifierStack` üzerinden yeniden kullanıldı. 2D converter/renderer'ı 3D
mesh'e zorlanmadı. 3D stratejiler `stack/polyModifiers.ts` içinde kayıtlıdır.
`PolyModifier` ortak stage attribute sınırıdır. `evaluatePolyObject(object,
stopBefore?)` mesh, UV, slot ve hard mask içeren `PolyStage` döndürür.
`PolyStackEvaluator` değişmeyen prefix checkpoint'lerini tekrar kullanır.
Base field referansları ve her satırın kanonik settings/output kaydı anahtarı
oluşturur. Bir değişiklik o aşama ve devamını geçersiz kılar. En fazla sekiz
base girdisi ve konservatif 16 MiB CPU payload tahmini tutulur. Büyük sonuç
cache'e alınmaz. `clear()` referansları bırakır. Kaynak immutable kabul edilir;
GPU, zaman örneği veya harici bağımlılık bu cache'te bulunmaz. Sonuçlar sahne
JSON'una ve Undo snapshot'larına yazılmaz.

M48 mevcut `extrudeFace` çekirdeğini kullanır. Boş Edit Poly satırı eklenebilir.
Extrude, etkin tail M48'e eklenir veya output'a yeni M48 oluşturur. Her işlem
input fingerprint'i ile replay edilir. Kaybolan hedefte index tahmini yapılmaz.
Üretilen cap vertex'leri seçili parent vertex'lerin hard mask durumunu devralır;
retained boundary ID'leri maskede kalır. Sonraki UV/material değişiklikleri
son etkin aşamanın `outputs` alanına yazılır. Kapalı satırın override'ı da
atlanır. JSON şekli kapalı satırlarda da doğrulanır; geometri üyeliği satır
etkinleştiğinde denetlenir. Geçersiz sıra değişikliği atomik reddedilir.

M47 ilk profili `settings: {vertexIds, inputFingerprint}` kullanır. `null`
runtime mask tüm vertex'leri, `[]` hiçbir vertex'i seçer. Select, gelen maskeyi
yeni kararlı vertex kümesiyle değiştirir. Disable gelen mesh ve maskeyi aynen
geçirir. UI Capture mesh selection ile vertex, edge/border uçları veya
face/element köşeleri yakalanır. Select all/none, seçili satırın input'una
bağlanır. Volume select, grow/shrink ve kesirli ağırlıklar sonraki araçlardır.

M04 settings alanları `translation`, `rotation`, `scale`, `pivot` ve
`gizmoRotation` XYZ vektörleridir. Translation/pivot metre, UI mevcut sahne
ölçü birimini kullanır. Rotation/gizmoRotation mevcut editör sözleşmesine
uygun XYZ derecedir; hesapta quaternion'a çevrilir. `G` rijit pivot frame'i,
`A = G·T·R·S·G⁻¹` ile nokta ve `normalize((A⁻¹)ᵀ n)` ile normal dönüştürülür.
Installed Three yalnız saf matris/quaternion hesabı için kullanılır; renderer
ve GPU bağı yoktur. Scale büyüklüğü 1e-6–1000 aralığındadır. Diğer vektörler
sonlu ve ±1e5 ile sınırlıdır. Son konumlar mevcut editable kaynak sınırından
geçer. Dejenere veya düzlemselliğini kaybeden polygon reddedilir.

Maskede 0 değişmez, 1 tam dönüşüm alır. Tam seçili yüzlerin custom normalleri
inverse transpose ile taşınır. Kısmi seçili yüzde deforme polygonun flat normali
ortak `meshFaceAreaVector` ile yeniden hesaplanır; aynı alan vektörü mevcut
triangulation ve Extrude tarafından da kullanılır. Tüm nesnede negatif
determinant loop sırasını çevirir, vertex/face/corner/edge kimlikleri ve UV
corner sahipliği korunur. Açık UV winding niyeti loop dönüşüyle birlikte işaret değiştirir; koordinatlar
ve point sahipliği korunur. Böylece UV kalite denetimi geçerli yansımayı
fold olarak işaretlemez. Renderer Mikk tangent'larını son geometri/UV'den
üretir; işaret testi negatife dönüşü doğrular. Kısmi maskede negatif determinant
bu profilde açıkça reddedilir. Kısmi deformasyonda yüzler arası genel collision
analizi ayrı geometri denetimi olarak kalır.

`editPolyModifierStack(data,objectId,edit)` add/update/select/toggle/move/remove,
Apply Through ve Collapse işlemlerini atomik hazırlar. Prefix bake aynı ID'lerle
editable base üretir, UV/slot'ları taşır ve kalan stack için maskeyi saklar.
Collapse tüm sonucu bake edip stack'i kaldırır. `meshSnapshotToEditableSource`
Convert ve bake için ortak dönüştürücüdür. Private klip veya diğer source
bağımlılıklarını geçersiz kılan bir sonuç ortak model/ownership doğrulamasından
geçmeden Commit edilmez. Undo önceki kaynağı bire bir geri getirir.

UI girişleri `ModelModifierStackPanel`, `usePolyStackEditor` ve ortak
`useModelCommandPreview` hook'udur. Sayısal preview her seferinde işlem
başlangıç kaynağından hazırlanır; son geçerli geometri tutulur. Commit tek yerel
Undo, Apply & Return tek ana Undo'dur. Enter ilk sayısal girişin blur'unu da
flush eder. Esc/Cancel ve stale/selection/workspace değişimi lease'i bırakır.
Extrude aynı hook'a taşındı ve eski akışı yeniden sınandı. Add, reorder,
toggle, remove ve bake doğrudan birer doğrulanmış komuttur.

UI/MCP ortak `makeModel3DStackCommand` ve `makeModel3DContentCommand` kullanır.
`edit_model3d_modifier_stack({layerId,objectId,edit})` mevcut fresh source
readToken/expectedRevision kapısından geçer. `edit.kind` ve alanları tool
şemasında keşfedilebilir; tek-tool capabilities XForm varsayılanlarını ve
birimleri verir. Örnek: `edit: {kind:'add',type:'xform',id:'xf_first'}` ardından
`edit: {kind:'update',id:'xf_first',settings:{translation:{x:1,y:0,z:0}}}`.
`direction:-1` base'e, `+1` output'a taşır. Kayıt, clone, renderer, UV,
Texture Set ve raster aynı değerlendirilen kaynağı tüketir. Yayınlanmış
Player/runtime için mevcut `editable-poly-3d` unsupported sözleşmesi sürer.

Sayısal kabul `stack/polyStack.test.ts`, MCP kabulü
`model3dStackActions.test.ts`, önizleme/Enter/Esc/geçersiz Commit kabulü
`useModelCommandPreview.test.tsx` içindedir. Gerçek üretim detay editörü için
`prepare-mesh-browser.mjs` kabul ekranında `?shape=plane&framed=1` kullanılır.
Sabit output kamerası yükseltilmiş mesh'i de kadraja alır. Gerçek UI'da üç
modifier, sayısal Commit/Cancel, local/main Undo/Redo, geçersiz sıra,
Apply Through, Collapse/Undo, portable yeniden açma ve raster incelendi.

Fingerprint corner winding'i de içerir. Bu yüzden bağlı bir downstream aşamanın
önündeki XForm yansımasını değiştirmek explicit yeniden bağlama gerektirebilir;
kimlikler aynı kalsa da fingerprint sessizce yenilenmez. İlk Select profilinde
kullanıcı Capture/Select all/none ile mevcut input'a açıkça bağlanır.

Q1-E birleşik kabulü `4e76963b` kaynak commit'ine bağlandı. Tam 653 dosya /
4554 test, TypeScript, MCP build, production build ve kardeş paket compatibility
kontrolü geçti. Browser üretim bileşenleriyle UI/Undo/portable/raster kabulü
geçti. Electron smoke bu checkout'ta Playwright ve paket uygulama bulunmadığı
için çalışmadı. Ayrıntılar [Q1-E kabul kaydında](../../../../docs/acceptance/model3d-q1-e.json).

## Q1-F · Mirror ilk profili · 28 Kasım 2026

`MOD-MIRROR-001` / M01 için yerel X düzlemi ve işaretli ofset uygulandı.
Dayanaklar ana el kitabı §8.4 s. 32 ve Modifier el kitabı M01 s. 13'tür.
Kitaplar kesme/kaynaklama ve çok ekseni de tarif eder. Bu teslim planın ilk
ayrı kopya profilidir. Bisect, merge/weld, clipping, UV-coordinate flip,
çok eksen ve sonraki Subdivision/Shell/Bevel/Array teslimleri planlı kalır.

`MirrorModifier` mevcut `PolyModifier` üzerinden ortak registry, yürütücü,
checkpoint, attribute override ve bake hattına eklenir. Kaynak JSON'u mevcut
v5/modeling v2 ve `ModifierRecord` v1 biçimini kullanır. Tek settings alanı
`{offset}` signed object-local metre birimindedir, sonlu ±1e5 sınırı vardır.
Düzlem `x = offset`, nokta dönüşümü `x′ = 2·offset − x, y′ = y, z′ = z` olur.
Ofset mesh'ten sonraki object placement/rotation/scale'den önce uygulanır.
Varsayılan ofset −1 m'dir; merkezi x=0 olan birim mesh'in kopyası x=−2 m'ye
aktarılır. Kaynak mesh ve parametrik base korunur.

Yansıyan yüzler ters corner sırasıyla üretilir. Normal `(-nx, ny, nz)` olur;
X yansımasının inverse transpose'u aynı reflection matrisidir. Orijinal
vertex/edge/face/corner kimlikleri ve payload'ları aynen kalır. `mirroredIds`
yeni kimlikleri stage ID, domain ve kaynak ID'den mevcut `hashCanonicalRecords`
ile türetir. Mevcut canonical numeric namespace'ler korunur. Hash sonucu alt
500000 slota yerleştirilir; kaynak ID'leri rezerve edilir ve collision'da
sıralı kaynak kimlikleriyle deterministik linear probe yapılır. Böylece mevcut
Extrude'un artan numeric ID ayırmasına alan kalır. Konum/ofset değişimi kimlik
üretimini etkilemez, input array sırası kimlik değildir. Discrete topoloji
ve collision probe değişimi downstream yeniden bağlama gerektirebilir.

`duplicateUvSource` UV0–UV3 kanal kimliğini ve source koordinatlarını korur.
Kopya için bağımsız point/corner sahipliği ayırır. Seam/cut kenarları,
corner pinleri, face winding niyeti, pack rule ve grupları aynı kaynak
kimlik eşlemesiyle çoğalır. Açık winding işareti kopyada terslenir. Pack stack
match shift'i, iki polygon sırası da döndüğü için `(-shift) mod arity`
olur. Bu dönüşüm `reverseUvPackGroupWinding` ile Mirror ve negatif XForm
arasında paylaşılır; Mirror → negatif XForm zinciri regresyonla korunur.
Orijinal ve yansıyan pack grupları ayrı kalır. UV koordinatları
çevrilmez; son geometri/UV üzerinden Mikk tangent işareti yeniden üretilir.
Materyal slot'ları yeni yüzlere kategorik olarak aktarılır. Gelen Select
maskesi orijinal ID'leri tutar, yansıyan vertex seçili parent durumunu devralır.
Mirror maskeyle geometriyi kırpmaz; boş maskede de bütün mesh kopyalanır.

Bağlantı mevcut `meshConnectivity`, kaynak dönüşümü mevcut
`editableMeshSnapshot`, UV üyeliği mevcut `assertPrimitiveUvSource` ile
kontrol edilir. 8192 vertex/yüz, 32768 corner ve 2M polygon iş sınırı iki
kopyanın toplamına uygulanır; sayım bütçesi aşımı ayırmadan önce reddedilir.
Son vertex koordinatları mevcut ±1e5 editable sınırından geçer. Yeni kaynak
bütün doğrulamalar geçmeden yayınlanmaz. İki kopya geometrik olarak üst üste
gelebilir; bu profilde aralarında collision onarımı veya otomatik weld yoktur.
Düzlemdeki coincident noktalar da farklı mantıksal vertex olarak kalır.

UI Modifiers → Add modifier → Mirror ile aynı nesneye eklenir. Plane offset X
mevcut sahne uzunluk birimini gösterir ve metreye yalnız bir kez çevrilir.
Mevcut `useModelCommandPreview` ofset preview, son geçerli geometri,
Enter/Commit ve Esc/Cancel davranışını yönetir. Disable input mesh/maskeyi
geçirir. Yerel Undo/Redo satır/ofset ve stable ID'leri geri getirir; Apply &
Return tek ana Undo oluşturur. Apply Through/Collapse, clone, seçim/bounds,
portable, UV/material ve raster mevcut stack adaptörlerini kullanır.

MCP yeni tool eklemez. `edit_model3d_modifier_stack` içindeki
`edit:{kind:'add',type:'mirror',id:'mirror_left'}` ve
`edit:{kind:'update',id:'mirror_left',settings:{offset:-1.25}}` aynı native
komuta gider. Tek-tool ve boxed3D capabilities axis/space/defaultOffset,
keepOriginal ve weld/bisect sınırlarını verir. Fresh readToken ve
expectedRevision kapısı sürer. Kanonik Chorono skill başvuruları güncellendi.
Yayınlanmış Player/runtime için `editable-poly-3d` unsupported durumu değişmez.

`stack/mirror.test.ts` analitik nokta ve involution, beş native primitive,
Extrude → Mirror 16/24/10, iki connected element, sekiz açık kenar, kapalı
Box, normal/tangent, iki UV kanalı ve metadata, collision-free ID ayırma,
storage order bağımsızlığı, maskeler, XForm sırası, upstream boyut replay,
Mirror sonrası Extrude, bütçe/pozisyon hataları, kaynak değişmezliği,
Undo/Redo, clone, detail yeniden açma, bake ve render tamponlarını sınar.
MCP action testi Mirror dispatch/portable/Undo'yu ve capability sözleşmesini
kapsar. Gerçek UI kabulü aynı üretim detay editörü fixture'ında yapıldı.

Q1-F ilk Mirror kabulü `bfef8409` kaynak commit'ine bağlandı. Tam 654 dosya /
4567 test, TypeScript, MCP build, production build ve kardeş paket compatibility
kontrolü geçti. Gerçek UI'da ofset preview/Enter/Esc, disable, Collapse,
yerel/ana Undo/Redo, portable kaydet/aç ve yeniden açılan kaynaktan 8485 bayt
raster incelendi. Electron smoke eksik Playwright bağımlılığı nedeniyle
çalışmadı; checkout'ta paket uygulama da bulunmuyor. Ayrıntılar
[Mirror kabul kaydında](../../../../docs/acceptance/model3d-q1-f-mirror.json).

## Q1-F · Subdivision ilk profili · 28 Kasım 2026

`MOD-SUBDIVISION-001` / M16, ana el kitabı §8.3 fiziksel s. 31–32 ve
Modifier el kitabı M16 fiziksel s. 17 temelinde uygulandı. Bu profil uniform
Catmull–Clark kontrol kafesi refinement'ıdır. Exact limit patch, adaptive
tessellation, ayrı viewport/render seviyesi, simple/bilinear geometri şeması,
vertex sharpness, Chaikin crease ve M17 sculpt/multires ayrı teslimdir.
Viewport ve final raster aynı kaynaktan aynı `levels` sayısını değerlendirir.

Giriş `stack/SubdivisionModifier.ts` ve mevcut `polyModifierRegistry`'dir.
`PolyModifier` / ortak `ModifierStack`, immutable `PolyStage` ve CPU checkpoint
cache kullanılır. `stack/subdivision/catmullClark.ts` sadece eski bağlantı ve
yerel metre pozisyonlarından F/edge/vertex stencillerini hesaplar. Face point
köşelerin ortalaması, iç edge point `(P0+P1+F0+F1)/4`, valence n iç vertex
`(F̄+2R̄+(n−3)P)/n` olur. R̄ eski edge orta noktalarının ortalamasıdır.
Boundary edge orta noktaya, boundary vertex `(6P+Pprev+Pnext)/8` noktasına gider.
`edgeAndCorner`, yalnız bir incident yüzlü boundary vertex'i sabit tutar;
`edgeOnly` düzgün sınır eğrisini kullanır. Y-up/metre ve sağ elli winding sürer.

Settings `{levels,boundary,crease,edgeIds,inputFingerprint}` v1 record içinde
saklanır. Varsayılan `1, edgeAndCorner, 0, [], ""`'dir. Levels integer 0–4,
crease 0–10 aralığındadır. Crease hedefleri input mesh'e bağlanır; tek scalar
sharpness yalnız bu edge kümesine uygulanır. 0 etkisiz, 10 sonsuz keskinliktir.
Diğer değerler her seviyede 1 azalır. İç edge, düzgün konumla midpoint arasında
`min(1,s)` oranında karışır. Vertex dart (1 edge), crease (2 edge), corner
(3+ edge) kuralını kullanır. Crease vertex stencil'i `3P/4+(Pprev+Pnext)/8`,
corner stencil'i P'dir. Kural değişirken s≤1 olan ve kaybolan sharpness'lerin
ortalaması parent/child stencil karışımını belirler. Sınırlar sonsuz sharp
sayılır. Bu uniform kurallar ve boundary/FVar adları için birincil başvuru
[OpenSubdiv](https://opensubdiv.org/docs/subdivision_surfaces.html), fractional
transition için [Sdc crease](https://github.com/PixarAnimationStudios/OpenSubdiv/blob/release/opensubdiv/sdc/crease.cpp)'tır.

`subdivisionTopology` eski her corner için `[old vertex, outgoing edge point,
face point, incoming edge point]` quad'ını üretir. Eski vertex ID'si korunur.
Yeni V/E/F/H ve UV point ID'leri stage/seviye/semantik parent rolünden,
`generatedPolyIds` ile üretilir. Bu yardımcı Mirror'ın eski hash namespace ve
çıktılarını değiştirmeden aynı bounded allocator'ı paylaşır. Input storage
sırası, koordinat, boundary ve sharpness ID değildir. Sıralama code-unit
karşılaştırması kullanır; sistem locale'i sonucu değiştirmez. Discrete
topoloji/probe değişimi yeniden bağlama isteyebilir. Crease edge kümesi için
input fingerprint kontrolü, yanlış parent üzerinde sessiz replay'i önler.

Her seviye başlamadan V′=V+E+F, E′=2E+C, F′=C, C′=4C sayımları bütün istenen
seviyeler için hesaplanır. 8192 vertex/yüz, 32768 corner, mevcut 2M doğrulama
işi ve ±1e5 m koordinat sınırları aşılırsa kaynak yayınlanmaz. Non-manifold
input mevcut editable admission tarafından reddedilir; otomatik split yoktur.
Kaynakta Level 0 veya disabled kimlik geçişidir. Gelen hard maske geometriyi
kırpmaz. Eski vertex üyeliği kalır; yeni edge/face point ancak bütün endpoint/
corner parent'ları seçiliyse seçilir. null tümü, [] hiçbiri anlamını korur.

`subdividedUvSource` UV0–UV3'ü position stencil'inden bağımsız
`FVAR_LINEAR_ALL` ile böler. Eski UV değerleri sabit, face center ortalama,
edge değerleri iki uç ortalamasıdır. UV midpoint yalnız aynı mesh edge'inde
ve zaten aynı iki endpoint point ID'sini paylaşan taraflarda ortak olur.
Explicit seam/cut iki tarafı ayırır; geometrik edge point ortak kalır.
Pins eski corner'ın old-vertex descendant'ına, winding/policy/face slot'ları
parent'ın bütün child yüzlerine gider. Stack pack eşleşmesinde parent corner
j, member corner `(j+shift) mod n` child yüzüne eşlenir; child quad shift'i
0 olur. Grup ID'si ve UV koordinat niyeti korunur. Her kanal mevcut
`assertPrimitiveUvSource` ile doğrulanır. Yeni projeksiyon/pack yapılmaz.

`subdivisionNormals` rafine kafesin alan ağırlıklı corner fan normallerini
üretir; residual sharp crease fan'ı ayırır, UV seam normal'i bölmez. Kaynak
custom normal bu aşamada yeniden hesaplanır; limit-surface türevi değildir.
Final geometri/UV üzerinden mevcut Mikk tangent hattı kullanılır. Yeni
quad'lar düzlemsel olmayabilir. Ortak `triangulateMesh` bu quad'ları basit
dominant-plane projection ve deterministik diyagonal ile iki triangle olarak
kabul eder. Edit topolojisine diyagonal eklenmez. Self-contact, sıfır alan ve
düzlemsel olmayan diğer n-gon'lar hâlâ reddedilir. Extrude ve partial-mask
XForm kendi planar-only önkoşulunu explicit korur. Render, picking, ölçüm ve
portable/bake aynı quad sözleşmesini kullanır; kaynak formatı v5/modeling v2,
editable v1 ve modifier record v1 kalır.

UI Modifiers → Add modifier → Subdivision ve `ModelSubdivisionSettings`
Levels, Boundary ve Crease sharpness kontrollerini sunar. Sayısal ve enum
alanları mevcut `useModelCommandPreview` ile preview/Enter/Esc/Commit/Cancel
kullanır. Levels 0'da input edge seçimi Capture crease edges ile bağlanır;
Crease all input edges ve Clear crease edges refinemente de çalışır. Değişen
input'ta açık recapture gerekir. Registry default/source komutu ve MCP
`edit_model3d_modifier_stack` aynı evaluator'a gider. Yeni tool eklenmedi;
capability/schema ve kanonik skill başvuruları güncellendi. Örnek:
`edit:{kind:'add',type:'subdivision',id:'smooth'}` ve
`edit:{kind:'update',id:'smooth',settings:{levels:2,boundary:'edgeOnly'}}`.
Clone, Apply Through/Collapse ve Undo mevcut kaynak komutlarından geçer.
Yayınlanmış Player/runtime için `editable-poly-3d` unsupported durumu sürer.

`stack/subdivision.test.ts` analitik cube/boundary/crease stencillerini,
beş native primitive'i, iki UV kanalı/ownership/seam/metadata/slot aktarımını,
stable ID, dart/crease/corner, uniform decay, maskeyi, upstream/Needs Rebind,
Mirror zincirini, bütçe/şema, nonplanar quad/planar-only edit koşulunu,
portable/clone/Undo/bake/bounds/render ve Mikk tangent'lerini sınar. MCP action
testi beşinci türün capability/dispatch/Undo/portable sözleşmesini doğrular.
Üretim detay editörü fixture'ında preview/iptal/geçersiz fractional level,
local/main Undo/Redo, crease capture/sharpness, disable, Collapse/Undo,
refined face picking, kaydet/aç ve 18799 bayt uyarısız raster incelendi.

Q1-F ilk Subdivision kabulü `f36aa852` kaynak commit'ine bağlandı. Tam 655
dosya / 4583 test, TypeScript, MCP build, production build ve kardeş paket
compatibility kontrolü geçti. Gerçek UI/Undo/portable/raster kabulü tamamlandı.
Electron smoke eksik Playwright bağımlılığı nedeniyle uygulama açılmadan
durdu; bu checkout'ta paket uygulama da yok. Functional kabul p50/p95 veya
heap/GPU benchmark içermez. Ayrıntılar
[Subdivision kabul kaydında](../../../../docs/acceptance/model3d-q1-f-subdivision.json).


## Q1-F · Shell ilk profili · 28 Kasım 2026

M05, ana el kitabı §8.4 s. 32–33 ve Modifier el kitabı M05 s. 14
incelenerek uygulandı. `ShellModifier` nesne-local metre iç/dış ofseti,
Even/Normal kalınlık ve açık sınır rim quad'larını üretir. Varsayılanlar
`{inner:.05,outer:.05,mode:'even',rim:true,miterLimit:4}`; sıfır toplam
kalınlık kimliktir. Segments=1, rim materyali incident yüz slot'udur.

`shellOffsets` eski yüz unit normallerinden Normal modda birim ortalama
veya Even modda `min Σ(n·d−1)²` çözer. Row-space basis ve en fazla 3×3
partial-pivot çözüm, açık düzlem/rank-2 crease için minimum-norm ofset verir.
1e-8 basis / 1e-10 pivot toleransı boyutsuzdur. Miter oranı 1–20 kullanıcı
sınırıdır; aşım geometriyi sessizce kırpmaz, açık tanıyla reddedilir.

`meshBoundaryLoops` manifold half-edge fan'ından yönlü sınır döngülerini
çıkarır. Outer orijinal ID'leri tutar, inner ve rim kimlikleri stage/parent/rol
ile `generatedPolyIds` üzerinden üretilir. İç loop ve normal terslenir.
`duplicateUvSource`, Mirror'ın eski kimliklerini değiştirmeden ortak
UV0–UV3/pin/winding/pack converter'ı olarak kullanılır. `shellRimUv`, her
sınırda U=normalize yay uzunluğu, V=outer 1 / inner 0 olan ayrı chart üretir.
Yüz slot'ları kategorik aktarılır. Maske geometriyi kırpmaz; inner vertex
parent'ın hard seçimini devralır. Kaynak custom corner normalleri surface'lerde
korunur/inner'da terslenir; rim normalleri yeni yüzlerden türetilir.

Count/work/position/UV bütçelerine ek olarak kapalı component'in signed volume
işareti ve paylaşılan Extrude triangle predicate'leriyle tam self-intersection
kabulü uygulanır. Uzunluk epsilon=max(1e-9 m, çap·1e-8); volume epsilon³.
2M raw triangle-pair sınırı ayırmadan sayılır; yoğun sonuçta kalınlığı/mesh
yoğunluğunu düşürme veya farklı sıra gerekir. Otomatik intersection repair,
clamp ve weld yoktur. Orta/ileri konkav corner ve yoğun subdivision kabukları
ilk CPU bütçesinde tanıyla reddedilebilir.

Registry/stack/native komut, `ModelModifierFields` descriptor kontrolleri,
preview/Enter/Esc, Undo, Apply/Collapse, clone, portable ve raster aynı mevcut
hattı kullanır. MCP yeni tool açmaz; mevcut stack aracı `type:'shell'` alır.
Kaynak formatı ve yayınlanmış Player/runtime uyumluluk durumu değişmedi.
`shell.test.ts` tek quad .2 m / 6 yüz / kapalı .2 m³ hacim, beş primitive,
rank-one döndürülmüş düzlem, even corner, no-rim/no-op, maskeler, iki UV kanalı,
pin/pack/slot, stable ID, inversion/bütçe ve Undo/portable/bake kabulünü içerir.

## M06 / Bevel ilk profil · uygulandı

Başvuru: ana kitap §7.4 fiziksel s. 26; modifier kitabı E03 s. 8 ve M06 s. 14.
Giriş dışa dönük, kapalı ve dışbükey bir polyhedron’dur. Bütün keskin
kenarlar işlenir. Düzlemsel yüzlerin önceki algoritması korunur. Bir
vertex Move sonrası düzlem dışına çıkan basit quad, iki üçgeni de dıştan
destek düzlemi olan köşegen boyunca değerlendirme sırasında bölünür.
Açık/içbükey yüzeyler, eşdüzlemli kenarlar ve çöken ofset topolojisi tanıyla
reddedilir. Seçime göre kısmi pah farklı bir araçtır.

`BevelModifier`, var olan stack/preview/Undo/portable/render bağlarını kullanır.
`bevel/bevelGeometry.ts` Shell'in incident düzlem least-squares çözümünü
kullanır: `C_v = P_v − width*d_v`, `P_vf = C_v + width*n_f`. Width dairesel
profilin **yarıçapıdır**, metre. Kenarlarda birim normal küresel interpolasyonu
1–8 eşit açılı segment üretir. Tek segmentte köşe düzlemsel polygon, çok
segmentte radyal normal taşıyan üçgen fan ile kapanır. Segment değişimi ana
yüz temaslarını yerinden oynatmaz. Width=0 ve disable identity'dir. Komşu
merkezlerin ters sırası, UV örnek noktasının eski yüzün dışına çıkması, geçersiz
topoloji ve tam yüzey kesişimi yayın öncesi reddedilir; gizli clamp yapılmaz.

Düzlem dışı quad yolu, her paneli birim normal `nᵢ` ve yerel metre
uzaklığı `bᵢ` ile temsil eder. Yarıçap `r` için top merkezleri
`nᵢ·C ≤ bᵢ−r` eşitsizliklerinin ortak çekirdeğindedir. Üç kaydırılmış
düzlemin kesişimleri Cramer kuralıyla çözülür. Boyutsuz determinant
eşiği `1e−10`, kabul uzaklığı `max(1e−10 m, çap × 1e−9)` değeridir.
Dört veya daha fazla düzlemin birleştiği bir kaynak köşe, aynı kaynak
köşeden gelen birden fazla geçerli top merkezi üretebilir. Facet kaybı,
ilgisiz köşelerin birleşmesi veya pin kaybı genişliğin küçültülmesini
ister. En fazla 2 milyon düzlem/kesişim denetimi yapılır. Son temas
noktası `C+r·nᵢ` ve şeritler §7.4’teki (07.04) dairesel profil ile
birleştirilir. Kaynak Edit Poly ve normal düzlemsel Bevel dizileri aynı
kalır.

UV0–UV3 eski yüzlerde barycentric parçalı doğrusal örneklenir. Yeni şeritler
normalize kenar/yay uzunluğu, köşeler ayrı disk chart kullanır; bütün yeni
kenarlar explicit seam'dir. Eski yüz/corner kimlikleriyle pin, winding ve pack
kuralları korunur; ada sınırı değişen packing grubu UV editöründe rebind
gerektirebilir. Bölünen quad’ın yeni facet’i kaynak yüzün UV köşelerini,
winding ve pack kuralını devralır. Kategorik slotlar incident ana yüzden gelir. Normaller yeni
geometriye göre düz/radyal yeniden üretilir; eski özel split normal alanı
yeniden kullanılmaz. Maske topolojiyi kırpmaz, ana vertex üyeliği alt vertexlere
geçer. 8192 vertex/yüz, 32768 corner ve 2M collision çifti sınırı geçerlidir.

Küp, tek segmentte 24/48/26 kapalı topoloji ve
`V = 1 − 6r² + (16/3)r³` hacmi verir. İki/üç/sekiz segment, sabit temas,
manifold/Euler, sıfır-genişlik, UV seam/pin/slot, atomik reddetme, Undo/Redo,
portable, clone, draft ve Collapse testleri `stack/bevel.test.ts` içindedir.
Bir metrelik kutunun üst köşesi ±20 cm taşındığında, alt karşı köşenin
10 cm yarıçaplı üç teması `(−.5,−.4,−.4)` ve eksen permütasyonlarıdır.
Testler bu koordinatları, bir/üç segmentte kapalı Euler 2 topolojiyi,
üç eksende Move ile iki UV kanalını, pin/slot/maskeyi ve atomik içbükey
reddini doğrular.


## UVW Map ve modifier alt modları

`stack/UvMapModifier.ts`, M42'nin yüz köşesi başına eşleme sözleşmesini
mevcut `PolyModifier` yığınına bağlar. `uvProjectionFrame.ts` içindeki
ortak çerçeve, sayısal alanları ve 3D tutamaçları aynı Project işlemiyle
birleştirir. Native kayıtta gizmo nesneye göre metre, XYZ Euler derece ve
tam boyutlarla tanımlanır. Fit boyutu açıkça hesaplar. Planar, Box ve
Cylindrical ayrı fiziksel tekrar boyutları kabul eder. U/V Tile ve Offset
oluşan UV değerlerine uygulanır. UDIM karo adresi, Texture Edit ve atlas
kaynağının seçimidir.

**Gizmo** alt modunda 3D araç çubuğu ve W/E/R, taşıma, döndürme ve
ölçeklemeyi projeksiyon çerçevesine uygular. Geçersiz Planar önizlemede
Inspector denenen yöntemi ve ekseni gösterir. Box her yüz için baskın
normal eksenini kullanır. Alt mod geçişleri aynı Commit/Cancel önizlemesine bağlıdır.
Önizleme, taslak modifier ayarlarını playhead'deki model karesine uygular.
Animasyonla örneklenen nesne ve sahne dönüşümleri sürükleme boyunca korunur.

Bir 40 × 30 × 20 cm kutuya 10 cm desen ölçeği verildiğinde ön, yan ve üst
yüzlerin tekrar sayıları 4 × 2, 3 × 2 ve 4 × 3'tür. Cylindrical'da yeni Cap
seçeneği açıkça kapak adalarını seçer. Eski seçenek değeri bulunmayan
reçeteler yan şeridin 2/3 yüksekliğini korur. Küre ve Shrink Wrap
seçeneklerinde boylam dalı her yüzün köşelerinde süreklilik gözetir.
Shrink Wrap pozitif eksen kutbunu karonun merkezine, karşı kutbu kare
çevresine yerleştirir. Face bir mantıksal dörtgeni tam kareye ve tek
üçgeni üçgensel yarıya eşler. Seçili yüz kapsamı girdi topolojisi
parmak iziyle doğrulanır. Modifier gizmosu tekrar uygulandığında aynı
kanalın doku bağlantıları ve kapsam dışındaki düzenlemeleri korunur.

XYZ to UVW native yığınında rest-space Vec3 koordinatlarını damalı
prosedürel materyale taşır. Gizmo alt modundaki U/V Tile ve Offset
bu koordinatları, Mapping alt modundaki Checker Cells ise tekrar
frekansını ayarlar. Yığın satırından sonraki XForm, Bend, Path Deform ve
Skin gibi topolojiyi koruyan aşamalar damayı yüzeyle birlikte taşır.
Topoloji değiştiren aşamalar XYZ to UVW satırının önüne yerleştirilir.
WebGL görünümü ve raster sahne, aynı Vec3 örnekleyicisini kullanır.
GLB, tüm yüzleri kaplayan tek opak materyali ve tek karoda çakışmasız
bake UV kanalını doğrular. Bu profilde damayı 256–1024 px sRGB Base
Color dokusu olarak dışa aktarma kopyasına işler. Katmanlı kaynak,
UVW Map ve sahnenin canlı materyali yerinde kalır. Geometri kapsamı,
materyal veya UV düzeni profili aştığında tanı gösterilir. Collapse
işlemi hâlâ sahne içinde uygulanmış bir 2D doku bake'i gerektirir.

Native Inspector ve MCP `edit_model3d_modifier_stack` aynı doğrulama
ve Undo komutuna bağlıdır. Inspector sayısal ve gizmo değişikliklerini
uygulamadan önce önizler. Yeni parametreler bu profilde statiktir. Timeline, Wire Parameters, State Machine ve SceneAPI için
UVW Map düzenleme girişi kapsam dışıdır. Sürüm uyumluluğu ve GPU
örnekleme yüzeyi kabul kaydında ayrı izlenir. Kaynak ayarları portable
projede korunur. Çizim Vec3'ü ve gizmo etkileşim durumu runtime'a aittir.

Sayısal kaynaklar M42/M43 s.23 ve UV Texture Teknik Kitapçık v2 §4.1–4.5,
§8.1, §12.3'tür. Eski el kitabındaki Z-yukarı örnek, yerel seçilebilir
eksenler ve Y-yukarı sahne sözleşmesine uyarlanır. Doğrulama örnekleri
[UVW Map testlerinde](stack/uvMap.test.ts) ve
[projeksiyon testlerinde](../uv/uvProjectionFrame.test.ts) bulunur.

**UV Layout** tuvalinde Vertex, Edge, Face ve Island seçimleri U/V eksenleriyle
birlikte çerçevelenir. Move serbest veya eksen boyunca taşır. Rotate çerçeve
merkezini, Scale eksen ve köşe tutamaçlarını kullanır. Sürükleme canlı önizleme,
fareyi bırakma tek taslak Undo adımı üretir. Esc önizlemeyi iptal eder.
Aynı bileşen düğmesine yeniden basmak modu ve seçimi kapatır.

Seçili yüz projeksiyonunda Apply, yeni UV sınırını ve yüz seçimini birlikte
hazırlar. Sınırdaki UV koordinatları aynı olsa bile yüz bağımsız taşınabilir.
Elle yapılan affine dönüşüm kaynakta zaten örtüşen yüzleri birbirinden
ayırmaya izin verir. Yeni örtüşmeler, katlanan yüzler ve sabit pin ihlalleri
doğrulamada reddedilir. Mevcut köşe, UV kanalı ve dikiş kayıtları taşınabilir
projede saklanır.

## Q1-D / Inset, Target Weld ve Dissolve · uygulandı

Başvuru: ana kitap §7.3 s.25–26, §7.6 s.27, §7.8 s.28; modifier
kitabı V02 s.7, E02 s.8, P02 s.9. `poly/editPolySource.ts` v1 kaydı artık
`inset-face`, `target-weld`, `dissolve-edge` işlemlerini de taşır. Eski Extrude
API ve kayıtları korunur. `appendPolyEdit` / `makePolyEditCommand` UI ve MCP
`edit_model3d_poly` için ortak immutable hesap, kesin kaynak CAS ve tek Undo
sınırıdır. Stable operation ID yalnız komut hazırlanırken ayrılır. Sıfır Inset
ve aynı vertex Weld no-op'tur. Geçersiz işlem kaynak/Undo'yu değiştirmez.

Inset tek basit düzlemsel yüzde eşit kenar ofsetidir; centroid ölçekleme değildir.
Yüzün ortonormal düzlemindeki mevcut 2D ofset join matematiği
`geometry/planar/offsetJoin.ts` ortak modülüne alındı. 2D spline adapter'ı aynı
`tolerancePx` API, piksel ve Y-down işaretini korur; 3D metre ve yüz CCW
uzayına açık adapter kullanır. Legacy `spline/modeling/offsetOutline` farklı
cusp/epsilon politikası nedeniyle bu değişiklikte taşınmadı. İç cap eski yüz ve
corner ID'lerini taşır; sınır boyunca yeni quad çerçeve oluşur. Miter limiti8,
ilk collapse/split, taşan köşe ve kesişim tanıyla durur. Küçük konkav L destekli;
4×2 m yüz .1 m Inset sonrası 3.8×1.8 m cap verir.

Target Weld seçim sırasındaki ilk vertex'i son hedefe taşır; hedef ID/koordinatı
korunur. 2D spline endpoint weld ilk noktayı korur, handle transfer eder ve piksel
mesafesi kullanır; bu sözleşme 3D manifold hedef weld ile uyumsuz olduğundan
çağrılmadı. Ardışık tekrarlar/çöken üçgenler kaldırılır; ters yüz, kopuk fan,
karşı köşe ve self-intersection atomik reddedilir. Geometrik weld UV weld yapmaz.
Dissolve tek iç kenarı paylaşan iki coplanar yüzü birleştirir; iki quad örneği
6 vertex/6 edge/tek altıgen ve4 render üçgenidir. UV seam/cut, materyal,
winding veya özel normal süreksizliğinde durur. İç delik/çoklu ortak kenar yoktur.

`retainPolyUvCorners` bütün UV0–UV3 alanlarını corner kimliğinde korur;
kaldırılan pin/packing hedefleri sessizce silinmez. Inset ve Bevel ortak
`meshFaceSamples` ile eski üçgen alanından barycentric UV örnekler. Yeni çerçeve
slot ve hard mask üyeliğini parent'tan alır. Tüm araçlarda kaynak topoloji,
UV ve collision kontrolü yayın öncesidir;8192 V/F,32768 corner,2M çalışma bütçesi.

Edit Mesh inspector seçime göre araçları sunar; Weld kaynağı ve son hedef açıkça
gösterilir. Önizleme aynı exclusive `useModelCommandPreview` hattında, Enter
Commit/Esc Cancel ile çalışır; kaynak seçim ve ana Apply kilitlenir. Modifier
Edit Poly satırlarında Inset mesafesi düzenlenir; Weld/Dissolve hedefi salt okunur.
`editPolyTools.test.ts` ve `editPolyCommands.test.ts` iki UV, pin/pack/slot,
kapalı küp, kimlik, giriş değişmezliği, native Undo/Redo, portable, draft, clone,
Collapse ve tangent kabulünü içerir. Yayınlanmış Player/runtime desteği değişmedi.

## Edit Mesh · Edge, Face, Border ve Element işlemleri

Teknik kaynaklar [3D ana kitap, s. 24–27 ve 29](../../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=24)
ve [Model Edit/Modifier kitabı, s. 8–10 ve 24](../../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=8).
E03, P02/P03, B01/B02, O01 ve M48 kartları seçim alanını, matematiği, yüz
yönünü ve kararlı kimlikleri tarif eder. Bu profil şu girişleri uygular.

| Araç | Seçim ve hesap | Bağımsız kabul örneği |
| --- | --- | --- |
| Edge Chamfer | Kapalı, dışbükey, dışa yönlü ve düzlemsel yüzlü mesh. Keskin kenarlar ortak köşe paylaşmaz. Bir şerit için komşu dış normallerin açıortayı kullanılır. Yüz üzerindeki `w` metre ofsetinin destek düzlemine izdüşümü `w × sqrt((1 − n₀·n₁)/2)` olur. Komşu köşeye ulaşan kesim reddedilir. | Birim küpte X=Z=0,5 kenarı 0,1 m ile kesildiğinde yeni köşelerde X+Z=0,9 ve kapalı V/E/F=10/15/7. |
| Edge Fillet | Chamfer ile aynı dışbükey girdi. Yerel metreyle yarıçap `r`. Incident normallerin oluşturduğu `α` açısında 2–8 kiriş, uçları sabit kalan dairesel profili örnekler. Düzlem izdüşümü `r × cos(α/(2s))`. Komşu köşeye ulaşan bir kesim atomik olarak reddedilir. | Birim küpün tek kenarında 0,1 m yarıçap ve üç segment için V/E/F=14/21/9. Yeni noktalar 1e−9 m toleransla aynı çemberdedir. |
| Edge Connect | Tek quad, açık şerit veya kapalı halka. `count` değeri 1–8. Kesimler `i/(count+1)` oranında, her mantıksal kenarda bir kez üretilir. | Birim küpün dört kenarlı halkasında iki kesim V/E/F=16/28/14. Sekiz yeni köşenin kesim koordinatları ±1/6 m. |
| Edge ve Border Extrude | Edge modunda tek ardışık açık kenar zinciri, Border modunda tam açık döngü. Her köşe için `p′ = p + d × u`. `d` işaretli yerel metre ve `u` otomatik normal veya birim yerel eksen. | Düzlemden tek kenar 0,5 m yukarı extrude edilince iki köşe Y=0,5 ve V/E/F=6/7/2. Tam döngüde V/E/F=8/12/5 ve dört açık kenar kalır. |
| Face Bevel | Tek düzlemsel dışbükey yüz. Önce onaylı düzlemsel miter inset/outset, ardından işaretli yerel metrelerle yüz normali boyunca aynı kapak kimliği taşınır. | 1 m düzlemde 0,1 m inward inset ve 0,5 m yükseklik sonrası kapak genişliği 0,8 m. |
| Border Cap | Tek tam düzlemsel açık döngü. Yeni yüzün sırası, ortak yarım kenar yönünü tersleyecek biçimde kurulur. | Dört açık kenarlı extrude kapatılınca V/E/F=8/12/6. |
| Edge, Face ve Border Bridge | İki ayrı açık kenar, eşit köşeli iki iç yüz veya eşit köşeli iki tam açık döngü. Tek şerit sabit yönle dikilir. Döngülerde toplam eşleşme mesafesinin karesini azaltan döngüsel sıra ve bütün köşe adımı cinsinden Twist kullanılır. | Paralel dört köşe döngüsü tek bağlı kapalı V/E/F=8/12/6, iki küpün karşılıklı iç yüzleri V/E/F=16/28/14. |
| Element Attach ve Detach | Attach statik ikinci objeyi `M_target⁻¹ × M_source` ile hedefin yerel uzayına aktarır. Corner normali ters transpoz ile dönüşür. Detach kaynak üzerinde en az bir ada bırakarak seçili tam adaları yeni objeye taşır. | Dönük ve farklı ölçekli iki küp birleştiğinde taşınan her köşenin sahne konumu, iki UV seti ve materyali korunur. Detach sonrası iki obje de altı yüzde kalır. |

Chamfer ve Mirror `clipConvexPolyStage` ile ortak kesim, UV ve kimlik iletimini
kullanır. Chamfer ve M06 Bevel ortak `convexPolyhedronFrame` ile düzlemsellik,
dışbükeylik ve yön kontrolü yapar. Face Bevel `planarFaceOffset` ve var olan
`extrudeFace` hattını kullanır. Cap, Bridge ve boundary Extrude
`meshSurfacePatch` ile yeni topoloji, düz normal, explicit UV ve yüz materyali
üretir. Yeni köşeler, kenarlar ve yüzler kararlı kimlikler alır. Var olan UV
kısıtları geçersizleşirse işlem tanıyla durur. 8192 köşe/yüz, 32768 corner ve
2M kesişim çifti bütçesi geçerlidir.

Edit Mesh Inspector, Mesh Tools ve viewport sağ tık menüsü aynı seçim
önkoşullarını kullanır. Üretilen geometri yalnız önizlemede görünür. Escape
iptal eder, Enter veya Commit tek draft Undo yazar. Metrik alanlar proje
birimini gösterir. Face Bevel için sıfır yükseklik ve Chamfer için sıfır
genişlik identity'dir. `edit_model3d_poly` kayıtları v1 olarak Edit Poly
kaynağına eklenir. Örneğin açık tek kenar için
`{kind:'extrude-boundary',mode:'edge',selectionIds:[edgeId],parameters:{distance:0.5,direction:'y'}}`.
Önceki Connect ve Bevel kayıtları sırasıyla bir kesim ve kapak ölçeği 1 ile
yürütülür. E01 ve E03 geometri başvuruları ana kitap s. 26–27 ve Model Edit
kitabı s. 8'dir. `edit_model3d_poly` UI ile aynı portable kayıt ve Undo
sözleşmesini kullanır. Bu kısa yollar viewport'a aittir. Timeline, Wire,
State Machine ve QuickJS SceneAPI için ayrı mesh etkileşimi eklenmedi.

Attach ve Detach `transfer_model3d_mesh` üzerinden aynı atomik edit komutuna
girer. Örneğin `{layerId,objectId,edit:{kind:'attach-object',sourceId}}`.
İşlem değerlendirilen mesh'i editable base olarak kaydeder. Attach kaynak
objeyi tüketir. Animasyon, dış parametre, referans klonu, atanmış texture set,
skin, simülasyon bağı ve UV packing sahipliği önce ilgili editörde ele
alınmalıdır. İki objenin UV setleri numarayla eşleşir, eksik set UV0'ı alır ve
çakışan UV görüntü rehberleri reddedilir. Standalone Player uyumluluğu önceki
editable mesh profiline tabidir.

`poly/surfaceToolsCommands.test.ts` ölçü, Euler/veri bütünlüğü, geçersiz
seçim ve aralıklar, Undo/Redo, portable replay ve MCP okuma kapısını doğrular.
Mirror ve M06 Bevel'in mevcut regresyonları ortak geometri değişikliklerini
kapsar.

1 Aralık 2026 kabulü, `codex/editor-v0.6.0` tabanı `7c1a85e2` üzerindeki
entegrasyon çalışma ağacında tamamlandı. 719 test dosyasında 5.162 test,
MCP ve üretim derlemeleri, CPU modelleme kabulü ve paketli 3D smoke geçti.
Ayrı macOS profiliyle Edge Extrude önizleme ve iptal, Face Bevel Undo/Redo,
Attach/Detach ve portable proje kaydı doğrulandı. Inspector ve Mesh Tools
yerleşimi 1440×900 ve 820×900 boyutlarında incelendi.

## Q1-G / Spline üreticileri ve deformasyon · ilk profil

Başvuru: ana kitap§8.6 s.33,§9.1–9.6 s.35–39; modifier kitabı
M07/M08 s.14,M09 s.15,M20 s.18,M29 s.20. Kaynak girişi
`spline/spline3dSource.ts`: Curve3D v1/id/closed ve kararlı segment id'li
2–4 XYZ kontrol noktaları. Yerel metre, sağ elli; bir segmentin sonu sonraki
başlangıcına tam eşittir. En fazla64 segment/eğri,8 profil,256 profil örneği.
Yoğun yay uzunluğu tablosu, frame ve mesh sahne JSON'una yazılmaz.

2D'nin `geometry/bezier/curves` affine De Casteljau hesabı ve
`arcLength` adaptive chord/control-polygon metriği ortak generic matematikte
çalışır. Var olan2D API/birim/kalite/bütçe davranışı korunur. Curve3DSampler
aynı metrik ve binary inverse üzerinden orijinal3D polinomu değerlendirir;
2D Motion Path'ın tek açı/Vec2 renderer'ı3D'ye cast edilmez. Legacy animasyon
PathSampler'ın sabit örnek politikası bu işte değiştirilmedi.
`spline2DTo3D` normalized spline'ın segment/contour ID ve exact kontrol
poligonunu snapshot alır; pozitif px→m ölçeği, XY/XZ/YZ düzlemi ve Y flip
explicit'tir. Layer transform/animasyon/modifier/combine/fill görünümü bake
edilmez. 3D kapalı profillerde nested even-odd delik politikası kullanılır.

M07 `splineExtrude`, M08 `sweep`, M09 `lathe` aynı mevcut PolyModifier
registry/komut/Undo/portable/render hattında üreticidir. Var olan native
primitive bir taşıyıcı/provenance base'dir; üretici mesh'i değiştirir. Disable
base'i geçirir; kaynak primitive ölçüleri eğriyi değiştirmez. Profil düzlemi XY,
Extrude yönü Z ve işaretli amount'tur. Sıfır amount identity; negatif amount
orijinal XY profili korur ve dış winding üretir. Kapalı nested konturların
cap'i mevcut earcut ile ayrı triangle yüzlerdir; açık profil yalnız duvar verir.
Sweep `P=C+xN+yB`, U profil yay uzunluğu / V path yay uzunluğu, cap ortak
profil bbox'ında0–1 chart'tır. Generator önceki UV alanını curve kaynağı
saymaz; bütün UV0–UV3 header'larıyla yeni chart üretir. Önceki pin/pack grubu
ve çoklu face materyali korumasız kaybolmaz, explicit sonraki aşama/bake tanısı
verir. Tek slot yeni yüzlere aktarılır; output UV/material override her zamanki
stage output sahibinde kalır. Generator hard mask'i yeni all-vertex domain'e alır.

Lathe Y etrafında `(r cosθ,h,r sinθ)` üretir; radius≥0. Tam±360° son ring'i
tekrarlamaz, pozisyon seam'i ortak/UV corner ayrıdır. Axis noktaları yalnız aynı
profil rolünde ortaklaşır, farklı yükseklikler weld olmaz. Kısmi cap ilk profilde
açık ve iki ucu eksende olan meridian ister. Pitch/screw ve çoklu meridian
sonraki profildir. Steps3–256, sıfır açı reddedilir. Lathe axis Y sabittir;
sonraki XForm/nesne rotation başka eksene taşır.

Frame algoritması ana kitap§9.6'daki minimal tangent quaternion dönüşümüdür;
double-reflection yöntemi diye sunulmaz. Başlangıç N=+X'in tangent'e dik
bileşeni, paralelse deterministik başka eksendir. B=T×N. Kapalı yolda residual
roll yay boyunca dağıtılır; seam için tam tur twist ve tangent sürekliliği
zorunludur. Örneklenen sıfır/ters tangent ve kaba frame tanıyla durur; exact
polynomial cusp-root çözümü/analytic limit frame ilk profil değildir.

M20 `bend`, modifier kitabının Z-longitudinal/XZ işaretini kullanır. Ana kitabın
X-longitudinal/XY profiliyle parametre eşdeğeri sayılmaz. Rigid gizmo center/
XYZ rotation kendi local metre/derece alanlarıdır. `k=θ/L`,
`x′=(R+x)cos(kq)−R`, `z′=z0+(R+x)sin(kq)` sinc/cosm1 ile küçük açıda kararlıdır.
Limit dışında endpoint tangent rigid continuation vardır; `1+k*x≤1e−6`
fold reddedilir. Sıfır açı identity; yeni segment eklemez.
M29 `pathDeform` aynı path sampler/frame'i kullanır; sourceZ limits ve stretch
explicit, offset metre, closed wrap explicit; açık uç dışı tangent continuation.
N/B interpolasyonu exact sampled tangent'e dikleştirilir; frameSteps4–256.
`deformPolyStage` Bend/Path'te input/rest pozisyonlarını bir kez örnekler;
IDs/topoloji/UV/slot aynıdır. Hard maske0/1, normaller deforme yüzeyden flat
kurulur (özel normaller korunmaz); tangent/bounds/picking final mesh'i kullanır.
Nonplanar n-gon, çöken/kesişen yüz ve2M collision bütçesi tanıyla durur.
Daha düzgün sonuç için üretici segmentlerini veya önceki Subdivision'ı artır.

UI mevcut Modifiers listesine beş türü ekler. Sayısal profile/path anchor ve
handle kontrolleri, ortak metre gösterimi, 2D spline snapshot seçimi ve
Enter/Esc exclusive preview kullanılır. Sürekli pozisyon değişiminde rol ID'leri
aynıdır; sampling/steps değişimi topology rebind gerektirebilir. `SplineSurfaceBuilder`
8192V/F,32768corner ve tam mesh/UV/collision kabulünü yayın öncesi uygular.
`splineModeling.test.ts` kare hacim2, delikli hacim1.5, açık duvar, signed Lathe,
axis/seam, circular closed frame/Euler0, straight identity, Sweep/Path eşdeğeri,
mask/immutability/bütçe testlerini; `splineCommands.test.ts` bütün beş araçta iki
UV/material, Undo/Redo, portable/draft/clone/Collapse ve tangent testlerini taşır.
Yayınlanmış Player/runtime desteği değişmedi; native/rendered source profilidir.

## Q1-O / Native organik deneme · deneysel ilk profil

Başvuru: ana kitap§14.1–14.3 s.58–59,§15.1–15.6 s.62–65; modifier kitabı
M36/M37 s.22. Q1-O tam Q4 rig/animasyon paketi değildir. Native mesh üstünde
static rest/bind/pose, LBS ağırlık ve bind-space corrective denemesidir. İçe
aktarılmış glTF'nin revision-bound skeleton/morph ve inverse bind verisi eski
adaptöründe kalır; bu deneme onları yeniden hesaplamaz.

Giriş `organic/nativeSkinSource.ts` içindeki NativeSkinSource v1'dir. `skin`
modifier settings yalnız `{source}` taşır. Bone ID nesne+bone kapsamında kalıcı;
name/storage sırası bağ değildir. Bone rigid restLocal ve poseDelta(position m,
XYZ Euler degrees), parentId, deform ve displayLength taşır. FK
`J=Jparent·Rest·Delta`; mevcut native `modelPlacementMatrix` positive uniform
TRS matematiği scale1 ile kullanılır. 2D rigid artwork rig'i piksel/tek açı ve
follower offset taşır; LBS/3D IBM sözleşmesi yoktur, bu yüzden Vec2 cast edilmez.

Bind, ayrı `inputFingerprint`, locale bağımsız `restFingerprint` ve bone ID→
column-major16 sayı inverseBind kaydıdır. İlk bağ rest'te yapılır; read bind'i
asla yeniden üretmez. Nesneye ait skeleton ile mesh aynı yerel placement'ı
paylaşır; `S=Jpose·inverseBind`, renderer ortak object/scene/world matrisini bir
kez uygular. Bağımsız world-parent skeleton bu ilk profilin dışındadır. Rest
veya parent değişince Needs Rebind gelir; **Rebind to Rest · reset pose** açık
komutla pose delta'ları sıfırlar ve bind'i yakalar. Topoloji değişimi eski
indeksleri çalıştırmaz. Rebind kayıp vertex weight/morph hedefini tahmin etmez;
explicit temizleme/transfer gerekir. Bone rename/reorder bağları korur.

Ağırlıklar mantıksal vertex ID'sindedir; UV seam render kopyaları aynı pozisyonu
alır. Her entry pozitif, sonlu, toplam1±1e−8 ve en fazla4 deform influence'tur.
Eksik entry rest/morph pozisyonunda kalır. Auto distance weights rest head-tail
segmentlerine inverse squared distance ile en yakın4 kemiği kullanır; anatomik
binding garantisi yoktur. Numeric replace kalan bütçeyi orantılı dağıtır,
en güçlü3 diğer influence ve ID tie sırası korunur. Weight lock/brush/DQ/IK ve
weight transfer Q4 kapsamındadır; mevcut kilit varmış gibi davranılmaz.

CorrectiveMorph max8 adet id/name/space:'bind'/weight ve sparse vertex delta
kaydıdır; toplam8192 delta. `p_morph=p+ΣαΔp`, ardından LBS uygulanır. İsteğe
bağlı driver boneId/local pose Euler axis/from/to aralığını clamp ederek target
weight ile çarpar. Pose-space delta veya otomatik anatomik corrective değildir.
Aynı vertex sayısı yeterli sayılmaz; topoloji/ID fingerprint zorunludur.

`deformPolyStage` immutable input üzerinde tek hesap, hard0/1 maske, sabit
vertex/edge/face/corner IDs, UV0–UV3 ve slot aktarımını sağlar. Normaller final
yüzeyden flat yeniden kurulur; özel normal alanı korunmaz. Ortak
`meshSignedVolume` Shell ve deform kapalı-component yön/çökme kabulünde kullanılır;
mesh/UV ve2M collision bütçesi yayın öncesi geçer. Rest skin matrisleri identity'ye
1e−12 içinde eşitse input pozisyonu aynen döner. Runtime matris/normal ve preview
sonuçları scene JSON/Undo kaydında tutulmaz.

Rig Setup native nesnede aynı stack preview/command hattını açar. Mevcut Skeleton
paneli typed native rest-node adapter'ıyla kullanılır; projected joint head/tail
guide'ları actual posed object matrix/camera ile çizilir ve çıktıdan ayrıdır.
Mode, seçili kemik/vertex ve highlight sahne dışıdır. Undo ile silinen seçimin
fallback'i inspector/tree/viewport'ta tek `resolveNativeBone` politikasındadır.
Add organic Skin iki bone rest oluşturur; child oluşturma explicit rest bind ve
pose reset içerir. Pose/Rest sayıları, normalized weights, corrective ve local
angle driver aynı Enter/Esc / Commit rig / Cancel rig lease'inde düzenlenir.
Modeling'deki Skin inspector aynı kontrolleri kullanır. Apply tek ana Undo'dur.

Portable kaynak bones/weights/IBM/morph tarifini korur; clone bağımsız kopyalar.
Collapse final mesh'i bake eder, Undo eski tarifi getirir. GLB current-pose
profilinde native skeleton/weights/morph asset'i oluşturulmaz; CPU sonucu posed
mesh olarak gider. Export preflight bunu açık geometry conversion notuyla
bildirir. Yayınlanmış Player/runtime uyumluluğu değişmedi; bu native/static
rendered denemedir. `nativeSkin.test.ts` rest identity, rigid pose, ortak world
TRS'nin tek uygulanması, normalized weights, rest/topoloji rebind, independent
IBM, bind-before-Skin ve angle driver testlerini taşır.
`nativeSkinCommands.test.ts` Subdivision→Skin, iki UV/material, native Undo/Redo,
portable/draft/clone/Collapse/tangent, projected skeleton ve export notunu sınar.

**Skin Bend Test.** Ana kitap §8 (s. 30–31) ve §9 (s. 41), Model Edit kitabı
§9 (s. 11–12) ve M36 (s. 22) uyarınca LBS, yerel metre ve bağ matrisi korunur.
Geçici açı yerel Euler derecesidir. Bir worker yalnız son istenen açı için
viewport yığınını hesaplar. Dört görünüm aynı geçici mesh sonucunu kullanır.
Testi bitirme veya hedef değiştirme bekleyen işi iptal eder. Sınır aşıldığında
geçerli sahne pozu ve neden gösterilir. Test pozu geçmişe, Wire, Timeline,
MCP veya export kaynağına yazılmaz. Kaynak Skin düzenlemesi preview ve render
yığınlarını doğrulamaya devam eder.

Skin çarpışma sorgusu, elenmesi kesin olan X sınır kutusu çiftlerini atlar.
Kalan adaylarda aynı 1e−8 m temas toleransı, robust üçgen sorgusu ve 2M işlem
sınırı uygulanır. 2.976 üçgenli Subdivision → Skin regresyonu, merkezdeki Z
ekseninde 90° için `(x, y, z) → (−y, x, z)` sonucunu, UV ve kenar kimliklerini
doğrular. Worker zamanlaması testi en fazla bir eşzamanlı örnek, son açı ve
iptal sonrası durumun korunmasını kontrol eder.


## İleri Mirror / Subdivision profili · 28 Kasım 2026

Başvuru: ana kitap8.3/8.4 s.31–32; modifier M01 s.13,M16/M17 s.17.
Yukarıdaki ilk kabul kayıtları tarihseldir; bu bölüm güncel ek sözleşmedir.

M01 giriş `MirrorModifier`, sorumluluklar `stack/mirror` içindedir. Eski
`{offset}` kaynakları aynı X kopya ID'leriyle aynen çalışır. Optional axes(x/y/z,
benzersiz), offsetY/Z(m), bisect, flipAxes, merge, mergeThreshold(default1e−5m,
0–1m) eklenir. Tüm kaynak kesimleri önce X/Y/Z sırasında, sonra her eksende
bir yansıma yapılır;2/4/8 kombinasyon oluşur. Düzlemde kalan yüzler kesimde
çıkarılır, kaynak yüz/slot kimliği korunur. Kesilen planar convex polygon için
Sutherland–Hodgman kullanılır; concave crossing yüzleri önceden bölmek gerekir.
2D FractureRegionClipper'ın piksel/üçgen-component/topoloji-hash sözleşmesi
source polygon/edge/corner-ID kesimine uymaz; o public çağıran değiştirilmedi.
Mevcut meshConnectivity, triangulator, generatedPolyIds, UV retain/duplicate ve
collision guard ortak kullanılır. Yeni ID'ler stage/axis/source-edge rollerinden
çıkar, ofset koordinatı ID değildir. Konum değişiminde cut topology değişirse
sonraki bağlı işlemler explicit Rebind ister.

Weld yalnız source boundary vertex ile kendi reflected counterpart'ını eşler;
eşik içinde ikisi düzleme snap olur. Yakın bağımsız yüzeyler aday değildir.
Geometric seam tek vertex olur, UV seam ayrı corner/point sahipliği taşır.
UV0–UV3 cut-edge interpolasyonu, reflected winding/custom normal, seam/cut,
pin/packing/slot ve conservative hard mask korunur. Silinen pin veya kesimden
etkilenen packing hedefi açık rebind ister. Clipping source alanı null veya
`{inputFingerprint,vertices:{x/y/z:[IDs]}}` olur. Capture input boundary ID'lerini
bir kez alır; upstream pozisyonu düzlemi geçse bile aynı ID düzlemde kalır.
Bisect intersections zaten düzlemdedir;0 captured vertex bunu saklamaz.
UI shared stack preview/Undo hattını, Capture/Clear komutlarını kullanır.
Bisect+merge final yüzey2M intersection bütçesinde denetlenir; arbitrary repair yok.

M16 optional renderLevels viewport levels'dan küçük olamaz,0–4 sınırındadır.
Eski kaynaklarda absent olduğunda aynı level kullanılır. Ayrı kalite bu ilk
profilde yalnız enabled tail Subdivision'da çalışır; Skin/Select/EditPoly gibi
bağlı işlemler önce yerleştirilir veya equal Levels kullanılır. Kaynak admission
ve komut preflight iki kaliteyi de değerlendirir. Render budget/rebind hatası
önceki belgeyi değiştirmez. Bake için equal Levels açıkça seçilir; yanlış çözünürlük
ve texture face-domain kaybı sessizce kabul edilmez.

`evaluatePolyObject(object,stopBefore?,quality='viewport')` CPU kalite sözleşmesidir.
`PolyStackContext.quality` cache kimliğine girer. PrimitiveScene inspection viewport,
output/render/GLB render kullanır. Subdivision UV/material override'ı viewport
prefix'inde uygulanır; daha yüksek render refinement mevcut converter ile
bunu devralır. Runtime-only PolyFaceDomain son face→viewport face haritasını
taşır; texture face-ID mask aynı authored topology'de kalır, child UV triangle
bölgesiyle raster edilir. Harita/source mesh snapshot'ı cache belleğine dahildir;
source/Undo JSON'a girmez. GPU allocation/dispose eski PrimitiveScene sahibindedir.

`surface:'cage'|'limit'` cage default'tur. Limit bütün son quad one-ring vertex
konumlarını Catmark limit stencil ile hesaplar: smooth n valence için
`(n²P+4ΣedgeNeighbor+Σopposite)/(n(n+5))`; crease/boundary için
`(4P+A+B)/6`; corner sabit. Finite crease seçili seviyede tamamen decay etmelidir;
10 infinite kalır. Ana kaynak [OpenSubdiv Sdc Catmark limit masks](https://github.com/PixarAnimationStudios/OpenSubdiv/blob/release/opensubdiv/sdc/catmarkScheme.h).
UV domain linear-all kalır; normaller son mesh'ten yeniden kurulur. Bu exact limit
vertex konumudur, analytic patch derivative, adaptive tessellation veya M17 sculpt
multires değildir. Örnek: cube levels1/renderLevels2/surface limit, viewport24 ve
render96 quad; aynı original v0 her seviyede(-.25,-.25,-.25)m limitine gelir.

`advancedMirror`, `advancedSubdivision`, `advancedCommands` testleri analitik hacim,
2/4/8 kombinasyon, clipping/rebind, independent boundary candidate, UV0–1,
limit stencils/convergence, separate cache/render topology, viewport-authored
UV/slot/face-mask descendant ve native Undo/portable/clone/bake sınırlarını sınar.

## Tekrarlanabilir birleşik kabul ve paketli masaüstü

`npm run model3d:acceptance` Node CPU harness'ını derleyip çalıştırır. Seed
0x63c0ffee ile10 fixture'da100'er geçerli commit, toplam1000 edit yapılır.
Mirror/Shell/Bevel/Array, Extrude→Bend/Path, Sweep/Lathe, Subdivision→Skin ve
Inset iki UV/material taşır. Her adımda immutable source, stable connectivity,
exact native Undo/Redo kontrol edilir;100 portable roundtrip ve100 finite
normal/tangent buffer hazırlığı ayrıca sınanır. Olumsuz/rebind/bütçe örnekleri
araç testlerindedir ve1000 geçerli sayısına katılmaz. Çıktı
`test-results/modeling/benchmark.json` commit/Node/CPU/RAM/seed/mesh boyutları,
CPU command hazırlama p50/p95, cold evaluation ve render buffer hazırlığını
taşır. Heap/RSS Node+harness içindir, GPU belleği veya browser FPS değildir.
Cache temizliği ve forced-GC uçları açık kaydedilir; outlier atılmaz.

Aynı harness gerçek asset SHA-256 revision'ı olan portable
`modeling.chorono.json` üretir.10 araç fixture'ına ayrı viewport1/render2 limit
Subdivision ve2D boxed composite eklenir. Bu disposable kabul projesi kullanıcı
belgesi değildir. `npm run desktop:smoke:modeling -- <fixturePath>` mevcut
paketli app'i izole user profile/loopback portuyla açar. Native menü/filechooser,
Copy/Undo/Redo,11 workspace'te numeric Undo/Redo, UV1/material GLB, Apply,
ana Undo/Redo, JSON kaydet/aç ve gerçek2D final raster'ı test eder. Ortak
download/menu/GLB yardımcıları `packages/desktop/smoke.mjs`'den kullanılır;
normal geniş desktop smoke akışı korunur. Capture'lar, GLB'ler, JSON ve GPU
cihaz bilgisi `CHORONO_DESKTOP_OUTPUT_ROOT` altına gider. Paket
`npm run desktop:build` ile aynı source candidate'tan üretilmelidir. Package
version0.6.3 yalnız yerel adaydır; release/tag/publish işlemi yapılmaz.

Worktree'de shared node_modules, Next tracing root'unun dışında olabilir.
`packages/desktop/standaloneResources.mjs` npm runtime bağımlılıklarını yalnız
NFT trace dosyalarından owned staging dizinine alır; Next bootstrap entry/pkg
dosyalarını ve kendi kurulu NFT tracer'ıyla bootstrap dependency closure'ını
ekler; npm package descriptor/type/exports bilgisi korunur. Paylaşılan dependency ağacı değiştirilmez, absolute
symlink pakete girmez. `.chorono`(MCP token/audit), `.mcp.json`, `.env*` ve `.bin`
çalışma dosyaları her kopya sınırında dışarıda kalır; dependency512MiB bütçesi ve
staging içinden Next resolve kontrolü vardır. İzole fake shared-worktree
fixture testi `node --test packages/desktop/standaloneResources.test.mjs` ile
çalışır. Asıl paket testi çalışma dizini dışındaki app'te başlar; eksik module
host checkout'a fallback ederek geçemez. Başlatma native error dialog'unda
kalırsa test yalnız kendi child process'ini bounded cleanup ile kapatır.

Birleşik kapanış `f64b7663` kaynak adayında kabul edildi:671 dosya/4668 test,
TypeScript, MCP build, workspace compatibility ve production build geçti.
Seed0x63c0ffee ile1000 geçerli edit,100 portable roundtrip ve100 render-buffer
kontrolü geçti. Paketli Electron0.6.3'te11 sahne, native Copy, yerel/ana Undo/Redo,
gerçek filechooser kaydet/aç, UV1/material GLB ve480×360 final PNG doğrulandı;
eleven viewport capture ve complete PNG görsel olarak incelendi. Bu native/
rendered authoring kabulüdür; yukarıdaki sayısal/topoloji/organik profil sınırları
sürer. [Birleşik kabul](../../../../docs/acceptance/model3d-v063-combined.json),
[ölçümler](../../../../docs/acceptance/model3d-v063-performance.json) ve
[paket kanıtları](../../../../docs/acceptance/model3d-v063-electron.json) source
commit, fiziksel cihaz, gerçek dosya boyutu/hash ve kapsam ayrımlarını taşır.

### Viewport hızlı menüsü ve kamera taşıma

Viewport'ta **Space** tuşu, imlecin yakınında segmentli hızlı menüyü açar.
Ok tuşları segmentler arasında geçer. **Add object…** ve **Scene cameras**
aynı menü içinde kendi seçeneklerini açar. **Escape** önce üst menüye,
ardından viewport'a döner. Dar bölmeler aynı eylemleri kaydırılabilir bir
listede gösterir.

Seçili kamerayı X/Y/Z eksenlerinden veya mavi gövde tutamacından taşı.
Gövde tutamacı, kameranın o anki derinliğinde viewport'a paralel hareket
eder. **Targeted** modunda sarı hedef noktası bağımsızdır. **Free** modunda
gövde hareketi yönünü korur. Editör pozisyonu metre olarak saklar ve
Inspector'da etkin görüntü birimini kullanır. Bir sürükleme tek Undo adımıdır.

## M14 · Mesh Optimize v1

Model Edit v1 s.11–12, 16, 27 ve 3D v1 §8.7 s.34 denklem 08.11, A.3 s.93.
[Garland ve Heckbert](https://www.cs.cmu.edu/~garland/Papers/quadrics.pdf)
düzlem matrisleri ve [meshoptimizer](https://meshoptimizer.org/#simplification)
aynı hata birimini kullanmaz. İki giriş yolu da kaynak veriyi korur.

### Düzenlenebilir nesne

Modeling → Modifier Stack → Mesh Optimize. `stack/OptimizeModifier.ts`
Edit Poly girdisini `optimize/native.ts` ile değerlendirir. Oran kalan
üçgen yüzdesidir. 100 kimliktir. Count 1…N, error sonlu ve negatif olamaz.
Aşağıdaki komut her çağrıda yeniden okunan belge yetkisiyle gönderilir.

```js
scene.model.stack({layerId:"model",objectId:"Grid",edit:{kind:"add",type:"optimize",id:"lod"}})
```

Ayrı çağrıda `edit:{kind:"update",id:"lod",settings:{mode:"percent",target:60,error:.04}}`.
`scene.model.mesh({ownerId:"model",objectId:"Grid"})` yanıtının content JSON
alanında optimizations satırlarını inceleyin. Yalnız seçili yüzleri işlemek
için yüzde 100'de giriş poligonlarını seçip Use selected faces ile bağlayın.
`faceIds` ve `inputFingerprint` aynı girişe ait olmalıdır. Boş liste nesne
kapsamıdır. Select sert maskesi ayrıca uygulanır. Hedef tüm nesne içindir.

`quadrics.ts` homojen düzlemleri yerel metrede toplar. z=0 için z=0,1
m noktasında tek düzlemin maliyeti 0,01 m² olur. Sürekli referans çözümde
tekil sistem uçlar ve orta nokta ile sınanır. Ürün yalnız mevcut uçları
seçer. Böylece köşenin UV0–3 ve normali yeniden kestirilmez. Hata
karekök maliyetin en uzun kutu kenarına oranıdır. `collapse.ts` maliyet
ve kimlik sıralı kuyrukta eski komşulukları eler. Ortak bağlantı, yön,
tekrar, alan ve manifold denetimleri uygulanır. Dikişler, keskin normal,
açık veya slot sınırı, pin ve seçim dışı bölge kilitlidir. Değişen bölge
üçgenleşir. Ayrık parçalar arasında kenar üretilmez. 8192 üçgen ve
100000 kuyruk girdisi sınırıdır. Önce Optimize, sonra Skin. Geçersiz
bağlarda yeniden seçim gerekir. Apply Through tek geri alma ile pişirir.
Timeline, FX, Wire ve durum eylemleri topolojiyi sürmez. Oynatıcı için
değerlendirilmiş GLB ya da render kullanılır.

### Yoğun GLB

3D galerisinde File → Import → Optimize and Import GLB veya 16 MiB üstü
Open GLB / glTF. İşçi boyut ve başlık kontrolünden sonra tek BIN, en fazla
8 milyon accessor öğesi kabul eder. Girdi ve çalışma belleği üst sınırları
Standart profilinde 64/384 MiB, Medium profilinde 160/576 MiB, Studio
profilinde 320/1152 MiB olur. Kullanılabilir ortak bütçe yetersizse işlem
başlatılmaz. Üretilen türev ayrıca normal içe alma denetiminden geçer. Bu tahmin süreç RSS sınırı değildir. Yalnız sıkı paketlenmiş bağımsız
indeksli üçgen akışları desteklenir. Harici, sparse, sıkıştırılmış,
interleaved ve ortak accessor'lar reddedilir. Doku boyutu varsayılan olarak
korunur. İsteğe bağlı temel renk küçültme, veri kanallarıyla paylaşılmayan
görüntüleri en fazla 1024 px PNG'ye dönüştürür. Bu dönüşüm kayıplıdır.

Three r187 MeshoptSimplifier 1.1 RegularizeLight ve LockBorder, float
normal ağırlığı 0,06, UV 0,62. Dönen hata bağıl ve öznitelik ağırlıklıdır.
Her primitive ayrı işlenir. Sınır veya tolerans hedefi engelleyebilir.
Aynı yönlü yinelenen kenarlarda komşuları kilitli yeniden deneme yapılır.
Korunan satırlar artan kaynak sırasındadır. Dört etkili normalize skin,
tangent işareti, renk ve morph aynı eşlemeyi kullanır. Eklem budanmaz.
Hareketli pozda topoloji değişmez. Her LOD asıl dosyadan hesaplanır.
İptal worker'ı sonlandırır. Yalnız kabul edilen sonuç normal 16 MiB,
96 MiB tahmini kaynak kontrolüyle içe alınır. `asset.extras.choronoOptimize`
kaynak SHA-256, sürüm, ayarlar ve sonucu tutar. Daha yüksek ayrıntı için
özgün dosyayı seçin. Dosya seçici masaüstüne özeldir. MCP dosya yoluyla
bütçe aşımı yapamaz. `scripts/qa/v063-mesh-accuracy.mjs` yerel Ada klasörü
ile üç tekrar ve örneklenmiş çift yönlü mesafe ölçer.
