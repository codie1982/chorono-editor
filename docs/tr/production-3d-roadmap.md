# Chorono 3D — geliştirme yol haritası

**21 Aralık 2026 · [64-03 yüz bölgeleri](../../scripts/qa/v064-ada/README.md#64-03-yüz-bölgeleri).**
Face Rig içinde statik ve iskeletli modellerde göz, ağız, kaş ve yanak seçimi, ayrı proje üretimi
ve sağ/sol ifade kontrolleri eklendi. Yeni parçalar seçilen yüzeyi izler. Kaynak doku ve topoloji korunur.

**18 Aralık 2026 · Sunucuda render pilotu.** Web ve Electron için [CPU Embree
ile sunucuda render](server-render.md) seçeneği, SSE ilerlemesi, kare indirme
ve kullanıcının son işlerine yeniden bağlanma eklendi.

**17 Aralık 2026 · [E1 · Proje düzeni](plans/v0.6.3-round4-acceptance.md#e1).**
3D proje sahnesinin klasörleri ve kaynakları Project ağacından ve MCP üzerinden yönetilir. Kaldırma önizlemesi 2D kutulardaki ortak model ve doku kullanımlarını gösterir.

**17 Aralık 2026 · [D3 · Ada](plans/v0.6.3-round4-acceptance.md#d3).**
Ada pilotunda kaynak materyalin dokusu ve Toon bantları düzenlendi. CPU Beauty ve Alpha çıktısı aynı 192 karelik dizide 2D kutuya bağlandı. 27 kanallı mevcut hareket korunuyor. Yeni rig ve hareket üretimi bu aşamaya dahil değil.

**17 Aralık 2026 · [D2 katman çıktısı](plans/v0.6.3-round4-acceptance.md#d2).**
3D Modeling → Export içinden hazır render, seçili katman veya görünür
katmanlar seçilir. Delivery bölümünde tek kare, PNG klasörü veya ZIP
ve video sunulur. MP4 ve MOV için H.264/H.265, WebM için VP9 kullanılabilir.
Sesli kompozisyon 2D'de teslim edilir. [MCP seçimi](model3d-mcp-render.md).

**17 Aralık 2026 · [D1 kutu dizisi](plans/v0.6.3-round4-acceptance.md#d1).**
Use Sequence ile kamera sırası ve uyumlu kapsam kanalı 2D kutuya
bağlanır. [MCP ve QuickJS](model3d-mcp-render.md) aynı doğrulamayı
kullanır. Canlı önizlemeye dönüş 3D sahnenin etkin kamerasını korur.

**17 Aralık 2026 · [C2 yerel mesh UV](plans/v0.6.3-round4-acceptance.md#c2)
ve [C3 malzeme çıkışı](plans/v0.6.3-round4-acceptance.md#c3).** Dikiş,
pin, LSCM ve Relax ile malzeme slotu, grafik ve CPU Toon ayarları
MCP ve Script'e açıldı. Ada'nın özgün Unlit görünümü korunur.
Cartoon Film için Material Output ile CPU / Toon seçilir.

**17 Aralık 2026 · [C1 şeffaf CPU çıktısı](plans/v0.6.3-round4-acceptance.md#c1).**
[Render Layers ve katmanlı Export](plans/v0.6.3-master-plan.md#render-katmanlari)
ile kamera, kapsam ve temel kanallar iş öncesinde seçilir. Çıktı
sonradan klip olarak düzenlenebilir. [MCP ve Script](model3d-mcp-render.md)
aynı kuyruktaki işleri kullanır. İleri motor kanalları E3 kapsamındadır.

**16 Aralık 2026 · [B2 model değişimi](plans/v0.6.3-round4-acceptance.md#b2).**
[Detay taslağını ayrı kaydetme](item-detail-editor.md), arayüzden ve
MCP üzerinden aynı kimlikle model yenileme, iptal, bellek reddi ve
yeniden açılış geçti. 128 MiB sınırında iki Ada modeli arasında geçişin
en yüksek önbellek tahmini 88,8 MiB oldu. Editor’ın WebGL2 ilk karesi,
iptali ve yeniden başlatması geçti. Bağımsız CLI düzeltmesinin dağıtımı
[RES63 altında](plans/v0.6.3-master-plan.md#res63) açık.

**16 Aralık 2026 · [B1 proje ve varlıklar](plans/v0.6.3-round4-acceptance.md#b1).**
MCP ile bağımsız 3D belge seçimi, açık taslağın korunması ve GLB kaynağının
kimliği korunarak yenilenmesi paketli Desktop’ta geçti. Ortak dokunun
malzeme bağı bellek içi sahnede sınandı. Rigli yüzde Toon görünümü C3’te ele alınacak.

**15 Aralık 2026 · v0.6.3.** [3D Preview](model3d-box-view.md) 2D katmanda
görünüm, kamera ve çıktı seçimini yönetir. Kamera seçimi modelin render
boyutunu kullanır. Perspektife dönmek kutunun önceki serbest ölçüsünü getirir.
Gerçek cihaz kontrolleri [üçüncü tur kabul kaydında](plans/v0.6.3-round3-acceptance.md) izlenir.

**14 Aralık 2026 · v0.6.3 masaüstü.** Yeni 3D sahne, açık projenin altına
eklenir. İlk belge 3D olduğunda boş uyumluluk tuvali 2D galerisinde görünmez.
GLB ve glTF içe aktarma, editör kaynağını açma işleminden ayrıdır. UV regresyonu
nokta düzenleyicisiyle atlas seçimini bağımsız olarak denetler.
[Kabul kaydı](plans/v0.6.3-editor-home-acceptance.md)

**5 Aralık 2026 · IK / Rig ve Animation çalışma alanları.** **IK / Rig**,
seçili modelde iskelet, ağırlık ve poz/yüz kurulumunu açar. **Animation**,
sahnenin kliplerini ve kayıtlı rig kontrollerini gösterir.
[Üç fazlı ayrıntılı plan](plans/3d-animation-character-plan.md)
AN-F1 editör ve Character Package teslimini [v0.6.5 / V6-A](plans/v0.6.5-master-plan.md)
kapsamına alır. Dar Game önizlemesi [v0.8.0’a](plans/3d-animation-character-plan.md#2-ana-planla-eşleme-ve-bağımlılıklar)
taşındı. AN-F2 üretim araçları ve AN-F3 uzmanlık paketleri sonraki teslimlerdir.
Bu kayıt uygulama/kabul ilanı değildir.

**6 Aralık 2026 · Simulation Studio sürüm kapsamı.**
v0.6.0 serbest 3D parçacık, çoklu kaynak, statik collider, inceleme ve
Bake/Render akışını sunar. Sıvı, kumaş, rigid body ve fracture hesaplamaları
[v0.7.0 Simulation Studio planına](plans/v0.7.0-simulation-studio-build-plan.md)
taşındı. Sayısal sözleşmeler, iki yönlü temas, bardak dolumu, dikiş ve
birleşik cam–su–örtü–top kabulü bu planın kapsamındadır. İlgili uygulama
alanları v0.6.0 arayüzünde gizlidir.
[v0.6.0 kapsam kaydı](plans/v0.6.0-simulation-studio-build-plan.md) mevcut
parçacık teslimini ve taşınan işleri belirtir.

**28 Kasım 2026 · Game3D V1 eşlemesi:** [v0.9.0](plans/v0.9.0-master-plan.md)
ortak Game2D altyapısı üzerinde 3D runtime transform/renderer/camera/physics/query
adapter'larını aşamalandırır. Bu planın modelleme/UV/rig/Render kaynakları
capability ve source revision ile tüketilir; offline render veya kaynak
modelleme desteği canlı Game3D desteği sayılmaz.

İlk kayıt 17 Kasım 2026. Son plan güncellemesi 5 Aralık 2026.
Uygulama ve kabul durumu [0.6.0 envanterinde](#21-v060-uygulama-ve-kabul-envanteri)
izlenir.
Bu plan, eski [birleşik 2D/3D sırasındaki](plans/geometry-material-boxed3d-sequence.md)
3D işleri ile [3D entegrasyon mimarisini](multi-mode-architecture.md) ve
önceden CFX10–CFX11 olarak kaydedilen compositing/kamera kapsamını tek yerde
izler. [2D ana planı](production-2d-roadmap.md) yalnız 2D üretim işlerini izler.
Game Mode eş düzey ana mod olarak [kendi ana planında](game-engine-mode-roadmap.md)
izlenir. 2D, 3D ve Game'in ortak sırası
[üç ana mod planında](product-mode-master-plan.md) izlenir. İki belgeye
ayırmak onaylanmış planlar arası uygulama önceliğini veya bir
özelliğin tamamlanma durumunu kendiliğinden değiştirmez.
[3D Mode](3d-modeling-roadmap.md), geometri/UV/material/rig-ready asset
işlerini kendi çalışma alanlarında, clip/pose/hareketi Animation'da, seçili
kamera önizlemesi ve final çıktıyı [Render çalışma alanında](render-mode-roadmap.md)
açar.

25 Kasım güncellemesi, [3D Teknik El Kitabı v1.0](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=3)
ile eksik teknik işleri, ekran sözleşmelerini ve kabul kanıtlarını eşler.
[Uygulama dizini](plans/3d-technical-handbook-index.md) her iş için mevcut
dayanağı, geliştirme aşamasını ve okunacak kitap sayfalarını verir.
[3D UI sözleşmeleri](plans/3d-ui-contracts.md) yeni alanların tasarım ve
etkileşim kurallarını tanımlar. Kitabın örnek API'leri ve başlangıç
bildirimleri bu planda doğrulanması gereken teknik referanslardır.
[Uygulama kartları](plans/3d-implementation-cards.md) Q0 ve ilk modelleme
teslimlerinin varsayılanlarını, bağımlılıklarını ve kabul testlerini kaydeder.

26 Kasım 2026. [v0.6.0 Electron planı](plans/v0.6.0-master-plan.md), Q0'da
doğrulanan ortak 3D tabanı üzerinden G3D0 Model alanını ve 3D altındaki
Render önizleme/tek kare girişini masaüstü editörüne açmayı hedefler.
28 Kasım kararı Q4 temel rig/skin/face/clip dilimini AN-F1 olarak v0.6.5’e
ekler. Q4 ileri üretim, Q5 çıktı ve 3D5/3D6 kendi kabul sıralarını izler.

**17 Kasım 2026 kullanıcı kararı:** Ayrıntılı yerel model ve pozlanabilir
karakter üretimi, **3D4'ün genişletilmiş geliştirme aşaması** olarak bu ana
plana eklendi. 3D hattındaki sıradaki ana çalışma budur; gereken mevcut temel
açıkları önce 3D4/Q0'da doğrulanır. [3D4 alt planı](plans/model-production-quality-plan.md)
araçları, üretim tariflerini, GPU kalite kabulünü ve teslim kapılarını tanımlar.
Bu kayıt bir uygulama veya görsel kalite kabulü değildir.

**28 Kasım 2026 · Texture/Video ve temasla yüzey etkileşimi.**
[Birleşik üretim planı](production-authoring-and-surface-plan.md) T1/T2'de
ortak katmanlı Texture/Image/Sprite editörünü 3D4/Q2 boyama/UV işleriyle bağlar.
D2/D3, deforme 3D mesh'in UV'sinde kalıcı contact mask, materyal tepkisi ve
isteğe bağlı gerçek displacement/collider güncellemesini ayrıca teslim eder.
Genel doku maskesi veya PBR alpha-cutout bu yeteneklerin kabulü değildir.
İlk etkileşim one-way'dir; FEM ve sınırsız iki yönlü solver coupling eklenmez.
Video Editor ortak medya/sekans çalışma alanıdır; 3D Render buna giriş/tüketici
olur, yalnız 3D'ye bağlı tek kurgu sayfası olarak sınırlandırılmaz.
Bu ek karar önceki UV/rig/geometri görevlerini yeniden yazdırmaz veya tamamlandı saymaz.

## 1. Ürün kapsamı ve sınırlar

İlk 3D ürün, **2D kompozisyon içindeki düzenlenebilir kutulu 3D katmandır**.
Model ve kamera kendi 3D uzayında değerlendirilir, şeffaf yüzeye çizilir ve
mevcut 2D katman yığınına kompozitlenir. 2D sahnenin saati, timeline'ı, kaynak
kimlikleri, komut/undo, asset ve export sözleşmeleri yeniden kullanılır. Eski
2D projeleri, 3D bağımlılığı yüklemeden açılabilmelidir.

Bu planın aktif işleri 3D Mode'un bütün bağımsız kabuğunu veya Game Mode'u,
serbest 3D rigid body/kumaş/sıvı solver'ını ve 2D sahnedeki bütün nesnelerin
ortak bir 3D dünyaya dönüştürülmesini içermez. 3D Mode ürün kararı kesindir;
ilk implementation mevcut kutulu 3D detay editörü ve ortak 3D çekirdek üzerinde
başlayabilir. Bağımsız descriptor/kabuk, serializer ve lifecycle ihtiyacı
[mimari belgede](multi-mode-architecture.md) tanımlanan kabul kapısıyla eklenir.
2D kumaşın yerel derinlikli dalgalanması ve düzlemsel sıvı/fizik işleri
[2D planında](production-2d-roadmap.md) kalır.

3D4; mevcut kutulu 3D detay editörünün Modeling, Animation, Texture/Material
ve Render alanlarında yerel üretimi genişletir. Düzenlenebilir model,
subdivision/sculpt, UV/malzeme, skin/rig/IK, corrective morph ve üretim tarifleri
bu aşamanın açık kapsamıdır. UI ve MCP aynı doğrulanmış komutları kullanır.
İlk kalite profili GPU'da stilize fiziksel görünümdür; hafif önizleme ve
ayrıntılı final aynı kaynaktan türetilir. CPU Toon korunur; ileri CPU
malzemeleri ve GI ayrı kabul alır.

## 2. Güncel durum ve planlar arası sıra

12 Kasım [3D öncesi kapı kabulünde](plans/pre3d-completion-audit.md) input
expression A1–A5, V6/E−1.7 ve dar source/frame/resource/capability sözleşmeleri
tamamlandı. Bu kabul **3D katmanı uygulamadı**. Bu tarihsel başlangıç,
sonraki geliştirme dalının tamamlanma durumu olarak kullanılmaz. 17 Kasım
incelemesinde 3D geliştirme dalında primitive/topoloji/seçim, temel PBR,
kamera/ışık ve özel 3D timeline altyapıları bulundu; bu ana plana eklenmeleri
tam ürün kabulü sayılmaz. 3D4/Q0, kod ve tarihli test/görsel kanıtlarını
eşleyerek 3D0–3D3'ün durumunu ve gereken açıkları kaydeder; var olan
uygulamalar yeniden yazılmaz.

v0.6.3’te [Window → 3D Preview](model3d-box-view.md) paneli 2D içindeki
3D katmanın görüntü kaynağını yönetir. Kamera seçiminde render çözünürlüğü,
medya seçiminde kaynağın piksel ölçüsü kutuyu kilitler. Serbest görünüme
dönüşte önceki ölçü geri gelir. Kamera ve ışık düzenleme 3D alanda kalır.

25 Kasım kaynak incelemesinde yerel 3D detay editörü, parametrik primitive,
alt nesne seçimi, gömülü glTF/GLB, temel PBR, özel 3D timeline ve yerel
servisle tek kare bağlantısı Q0 için başlangıç noktalarıdır. Ayrı
`codex/developing-3d-mode` çalışma ağacındaki sahne kamerası kanalları,
3D kutu görüntü kaynağı ve MCP tek kare işleri Q0'da ayrı ayrı uzlaştırılır.
Açık kamera bağlantısının kaybolması, eski otomatik kamera davranışı ve iş
durumunun kalıcılığı her alt teslimde kontrol edilir. İlk ölçümler kaynak
revizyonu ve fixture ile kaydedilir. [Birleşim kaydı](boolean-3d-integration.md) ·
[Q0 başvuru dizini](plans/3d-technical-handbook-index.md#q0--temel-kaynak-ve-komutlar)

Önceden onaylanan birleşik sırada ilk kutulu 3D dilimi, o günkü 2D geometri/UV
işinden önce; ileri kutulu 3D ise ondan sonra yer alıyordu. Bu ifade yalnız
tarihsel planlar arası sıradır. Güncel 2D geometri ürünü genel Poly editor değil,
`Mesh2D/spline-to-mesh` altyapısıdır ve 3D Edit Poly kapsamına dönüşmez.
Planlar arası sıra değişirse iki ana planın teslim durumu ve bağımlılıkları
birlikte güncellenir.
CFX10–CFX11, 2D CFX1–CFX9'un ilgili video/tracking/kompozisyon temeli ve
mevcut serinin birleşik kabulünden sonraki ayrı ileri fazdır.

17 Kasım kullanıcı kararı, **3D hattında** 3D4'ü sıradaki ana çalışma olarak
önceliklendirir. 3D4/Q0'da saptanan zorunlu kaynak/komut/zaman/render açıkları
kapatıldıktan sonra modelleme → ilk birleşik kalite kabulü → karakter →
hareket → üretim paketi sırası izlenir. 21 Kasım ürün kararı Game Mode'u
ürün düzeyinde öne alır; minimum ortak proje çekirdeği ve Game teknik dikeyi
3D4 ile paralel ilerleyebilir, fakat 3D hattının kendi Q0–Q5 sırasını yeniden
düzenlemez. Bu karar, 2D işlerinin güncel Mesh2D → BakeService → fizik ve
sonraki sırasını değiştirmez; Character Motion kendi karar kapılı backlog'unda
kalır. 3D4'ün dar final
render/2D katman bağlantısı, genel 2D canonical export fazının kabulü sayılmaz.

### 2.1. v0.6.0 uygulama ve kabul envanteri

Kod denetimi `codex/editor-v0.6.0` dalındaki `5da01cac` tabanına göre
yapıldı. Kayıtlı test ve paket sonuçları ilgili kaynak commit'ine aittir.
[30 Kasım entegrasyon kaydı](../acceptance/editor-v060-integration.json)
önceki tabanın sonuçlarını içerir.

| Alan | v0.6.0 kaynakta uygulanan teslim | Kayıtlı doğrulama |
| --- | --- | --- |
| Proje girişi ve 3D sahneler | Home → Image Editor → 2D Graphics & Animation → 3D Modeling & Animation. Home'da son projeler gerçek, hesap/kütüphane/sürüm/haber/blog içerikleri örnek veri. Image Editor ve 2D sahneler oluşturma sayfası ve galeriyle açılır. 3D kartından doğrudan Modeling açılır. Boş belge adı üretilir. Galerilerde yeniden adlandırma, kopyalama ve kaldırma vardır. | `e145a3e5`, `b8733617`, `85d4f501`. Masaüstü başlangıç, galeri ve sahne kartı senaryoları. [3D Mode akışı](3d-modeling-roadmap.md#2-workspaceler) |
| Modeling, seçim ve kısayollar | Add Object alt menüleri tıklamayla açılır. Box, Plane ve Rectangle tabanında `⌘` en/boyu eşitler, `Shift` başlangıç noktasını merkez alır. İkisi birlikte kullanılabilir. Edge Ring/Loop seçimi, Connect kesim sayısı ve bileşen hareketleri geri getirildi. Yerel Object Snap tek eksende grid, pivot, görünür köşe ve kenar ortasına hizalar. Nesne kopyalama, grid/line Array ve Mirror Object Tools'da çalışır. | `194da49e`, `e31f816d` ve [yerel Object Snap kabulü](../acceptance/model3d-object-snap.json). 5.291 test, iki UV setli GLB, Undo/Redo, taşınabilir kayıt ve paketli kısayol kontrolleri `e31f816d` kaydında. |
| GLB/glTF, kamera, ışık, Render | İçe aktarılan modelin kökü tüm modeli, alt düğümleri yerel dönüşümü düzenler. Kamera ve ışık gövdesi ile hedefi ayrı seçilir, Scene Explorer eşzamanlı güncellenir. Hedef X/Y/Z taşınır. Gövde döndüğünde hedef gövde çevresinde döner. Bu nesnelere Scale uygulanmaz. Render, Export'tan önce gelir. Kamerasız sahnede son viewport açısından etkin kamera oluşturulur. | `2db61b91`, `26ab497b`, `194da49e`, `85d4f501`. Paketli import, kamera/ışık hareketi, hedef seçimi ve ilk render kamerası kontrolleri. |
| Kamera ve Render Queue | Scene View’da Safe Frame dışı silik görünür. Kamera önizlemesine tıklayınca kayıtlı görüş açılır. `C` ve `Shift+C` ayarlardan değiştirilebilir. Kuyrukta aralık ve ayrı öğe seçimi, yan yana karşılaştırma, tekli/toplu Çöp Sepeti, çıktı boyutu ve geçici dosya kullanımı vardır. | `a0ef6407`. [Masaüstü Render ve doğrulama](../../packages/desktop/render/README.md#scene-view-kuyruk-seçimi-ve-teslim-süresi). |
| Kamera sekansı ve katmanlı Export | Başlangıç, bitiş ve kamera her çekimde düzenlenir. Sekans, render öncesi oynatılır ve kaydırıcıyla gezilir. Tek karelik yeni klipler kompozisyon FPS değerine göre 2 saniye sürer. Klip kenarları ve süre alanı düzenlenebilir. | `a0ef6407`. [Sekans ve Export sözleşmesi](../../packages/desktop/render/README.md). |
| 3D Modeling ve Animation MCP | Bağımsız proje sahneleri ve Model3D kaynak katmanları yerel mesh, özel klip, native Skin ve 3D Wire komutlarıyla adreslenir. Proje sahnesi oluşturma ve glTF/GLB içe aktarma ayrı iş akışını kullanır. | [3D MCP kapsamı](#22-3d-modeling-ve-animation-mcp) · [MCP araç kullanımı](../../skills/chorono/references/tool-choice.md). |
| UVW Map, Texture Preview ve Image Editor | Seçili mesh izole edilir, kadraja alınır ve orbit odağı olur. 3D ve UV Layout bölge seçimi eşzamanlıdır. UVW projeksiyon, gizmo, atlas dönüşümü, fit/pack ve tek doku tekrar görünümü mevcut. **Add Texture…** slot ve PBR kanalını seçer, gerekirse materyal oluşturur. Texture Preview kanal/karo küçük resimlerini gösterir. **Edit** seçili kaynak ve UV bağlamını Image Editor'a taşır. Desteklenen gömülü GLB görseli UV üstünde gösterilir ve düzenlenebilir kopyası üretilebilir. | `4ce57cb9`, `ebe3b35a`, `3ec5f8c1`, `194da49e`, `85d4f501`. Yerel ve içe aktarılan UV/doku gidiş-dönüş smoke senaryoları. [UV iş akışı](../../src/lib/model3d/uv/WORKFLOW.md) · [Image Editor bağlantısı](image-editor.md) |
| Material Graph ve atama | Sağdaki sabit **Material Output**, harita girişlerini doğrudan alır. **New Material** bağımsız kaynak açar. **Assign Material** açık materyali seçili model/yuvalara uygular. **Replace Material…** etkin yuvayı değiştirir. **Used By** model ve yuvayı listeler, seçim/izolasyon/freeze işlemlerini açar. Sağdaki **Node Properties**, üstte **Add Node**, bağlama göre sağ tık ve viewport sol altında yakınlaştırma/fit bulunur. İlk wire tıklaması seçer, ikincisi bağlantıyı koparır. Düğüm çift tıklamayla kadraja alınır, X veya Delete/Backspace ile kaldırılır. | `3ec5f8c1`, `364e7d4c`, `85d4f501`. Graph, slot ataması ve bağlantı regresyonları. [Material Graph sözleşmesi](../../src/lib/model3d/material/README.md) |
| Ortak Auto Layout | Material Graph, 2D/3D Particle Graph ve State Machine kartları akışa göre sıralanır. Bağlantısız kartlar sağda alt alta yerleşir. Sabit Material Output bulunduğu konumu korur. Yerleşim bir Undo adımıdır. Yoğun grafikler ve geri dönüş bağlantıları kesişim oluşturabilir. | `3ec5f8c1`. [Yerleşim algoritması ve kapsamı](../../src/lib/core/graph/README.md) |
| Animation, Curve Editor ve Dope Sheet | **C** menüsünden kamera ekleme/geçiş, gerçek kare kamera kartları, kırmızı **Auto Key** durumu, Auto Key kapalıyken konum key'lerini taşıma, düzenlenebilir konum izleri, duraklatıldığında önceki üç kareyi gösteren Ghost ve dört layout. Curve Editor Sine/Noise/Expression için önizleme ve **Bake to Keys**, tangent ve zaman araçları sağlar. Dope Sheet aralık, ripple, hold, reverse, clipboard, yumuşak seçim ve notları düzenler. | `85d4f501`. 5.341 test, MCP/desktop derlemeleri ve 10 paketli smoke senaryosu. [Animation Timeline](plans/model3d-animation-timeline-plan.md) · [Curve araçları](procedural-authoring.md) · [Dope Sheet kapsamı](../../src/lib/dope-sheet/README.md) |
| IK / Rig kurulumu | Seçili model ve grup üyeleri izole görünür. Top, Left ve Right küçük viewport'larının açıları bağımsızdır. Küçük görünüm kadrajını ana viewport'a kopyalar ve kendi pozunu korur. **Add Bone** elle zincir çizer, **W** eklem taşıma eksenlerini açar. **Link Model** düzenlenebilir yerel mesh'i Skin'e bağlar, **Bend active bone** ağırlık kontrolü için geçici poz verir. | `78ce2dd5`. 5.348 regresyon, MCP/üretim derlemesi ve paketli manuel rig, yerel Skin, içe aktarılan rig ve Animation kontrolleri. [Kurulum ve kaynak profili](plans/3d-animation-character-plan.md#0-elle-kemik-çizimi-skin-ve-bağımsız-rig-görünümleri) |
| Pose Driver ilk profili | İçe aktarılan rig'de FK veya iki kemik IK sonrasında referans açı ölçülür. **Teach Pose** tek kemik veya adlandırılmış poz örneklerini kaydeder. **Hold pose** seçili örnek konumuna karışır. Hold alanları Timeline ve 3D Wire üzerinden sürülebilir. Aynı değerlendirici viewport, raster ve Character bake'te kullanılır. | [Kullanım ve sayısal kabul](plans/3d-modular-rig-plan.md#poz-öğret-ve-ik-sonrası-ölçüm) |
| 3D Wire Parameters | Inspector ve **Graph Editors → Wire Parameters** üzerinden ilk sayısal profil. Yerel/ithal dönüşümler, yerel parametrik ölçüler, kamera ve noktasal/spot/yönlü ışık alanları desteklenir. Sahne bağlantıları ve eski Skeleton Wire aynı bağımlılık sırasıyla değerlendirilir. Tek etkin yazar, döngü tanısı, Undo ve taşınabilir kayıt vardır. | `48342740`. 5.360 test ve paketli Box → Sphere → Light örneğinde 2 → 7 → 14, kaydet/aç. [Kanal ve kabul sözleşmesi](plans/3d-wire-parameters-plan.md) |
| Simulation | Bağımsız 3D sahnede Particle Graph, viewport emitter yerleştirme, Box/Sphere/Plane ile statik temas, tick ve partikül inceleme, sınırlı JSON/CSV capture ve taşınabilir kaynak. | [Paketli 3D Simulation kabulü ve profil sınırları](plans/v0.6.6-3d-simulation-acceptance.md) · [0.6.0 entegrasyon kaydı](../acceptance/editor-v060-integration.json) |

### 2.2. 3D Modeling ve Animation MCP

`codex/editor-v0.6.0` için mevcut STDIO sunucusu ve masaüstü editör
bağlantısı kullanılır. `get_capabilities({summary:true})` yanıtındaki
`model3dAuthoring` alanı araçları listeler. Her yazımdan önce `get_scene`
ile kaynak revizyonu ve tek kullanımlık okuma yetkisi alınır. Birden çok
yerel komut `batch_actions` içinde tek Undo adımıyla uygulanabilir.

| Alan | MCP kapsamı | Sınır ve kullanıcı akışı |
| --- | --- | --- |
| 3D sahne | `create_model3d_scene` boş sahne açar. `import_asset` üzerindeki `projectSceneName` GLB veya kaynakları gömülü glTF dosyasını bağımsız sahneye alır. Dönen `addedProjectModelSceneIds` ile sonraki işlem adreslenir. | Taşınabilir proje dosyası mevcut save/load yolunu kullanır. |
| Modeling | `edit_model3d_object` yerel primitive, kamera ve ışık ekler. Primitive segmentleri, parametrik değerler ve dönüşümler düzenlenir. `get_model3d_mesh` sayfalı mantıksal bileşen kimlikleri ve topology fingerprint döndürür. Convert, Edit Poly, Modifier Stack, Attach/Detach, Copy ve Array yerel işlemleriyle aynı komutları kullanır. | Boş veya içe aktarılmış eski bir modelde primitive eklemek için önce yerel Modeling’de kaynak hazırlanır. Yeni MCP proje sahneleri hazır gelir. Viewport kısayolu, seçim bölgesi, snap imleci, UV atlası, Material Graph ve Texture Paint kendi etkileşimlerine sahiptir. |
| Animation | `get_model3d_animation` özel klipleri, keyable kanalları, tam key kayıtlarını ve yerel zamanda örneklenmiş değerleri verir. `edit_model3d_animation` klip oluşturur, düzenler, etkinleştirir ve siler. Key yazma, kimliğe göre taşıma/silme, toggle, easing ve Sine/Noise/Expression üretimi ortak Timeline/Curve Editor komutlarına gider. | Auto Key’in kırmızı çerçevesi, Ghost, viewport motion-path sürükleme, crossfade önizlemesi ve düzen seçimi oturuma aittir. Dope Sheet içindeki ileri ripple, hold, reverse ve not işlemleri ayrı destek gerektirir. |
| IK/Rig ve Skin | Çizgi noktalarından unbound kemik zinciri çizilir, eklem taşınır, dal silinir ve yerel mesh’e Skin bağlanır. Bind girdisinin vertex ID’leri, normalize ağırlıklar ve yerel statik poz düzenlenir. İçe aktarılmış modelde mevcut iki kemikli IK aracı sürer. | Boyama fırçası, test bükümü, yüz kontrolü kurulumu, Pose Driver öğretme, ikincil rig zincirleri ve Character Package üretimi masaüstü kapsamındadır. Mevcut kayıtlı yüz ve IK kanalları Timeline kataloğunda bulunuyorsa keylenebilir. |
| 3D Wire | `get_model3d_wires` mevcut sayısal uçları listeler. `edit_model3d_wire` bağlantı ekler, günceller veya siler. Hedef değeri `multiplier × source + offset` olarak değerlendirilir. | Aynı hedefin Wire, klip veya başka bir kayıtlı sürücü tarafından sahiplenilmesi ve döngüler reddedilir. State Machine’in 2D sahiplik akışı bağımsızdır. |
| Çıktı ve script | Tek kare `start_model3d_render` proje 3D sahnesinin yerel zamanını ve etkin kamerasını kullanabilir. Girdi mevcut GLB ve Render servis yoluna gider. | Render Queue, kamera sekansı ve Export kompozisyonu masaüstü işlemleridir. QuickJS SceneAPI’nin 3D alt ağacı korunur. 3D yazımları için yukarıdaki tipli MCP komutları kullanılır. |

**Sayısal ve kaynak sınırları.** 3D Teknik El Kitabı v1 §2–3, §5,
§7.2/7.7 ve §8 (s. 7–9, 16, 24, 27, 30) ile Model Edit ve Modifier
Teknik El Kitabı v1 E01, P01, O01/O02 ve §9 (s. 8–11) esas alındı.
Mevcut üretici ve mesh komutları korunur. Taşınan değerler yerel metre,
açılar kaynak sözleşmesi uyarınca derece, klip zamanı milisaniyedir.
Altı dörtgenli Box’ın yalnız X segmenti 2 olunca dört yüz ikiye
bölünür, toplam 10 mantıksal yüz oluşur. 0–1000 ms arasında 0–2 m
doğrusal konum anahtarları 500 ms’de 1 m verir. 0–800 ms’ye 10 Hz’de
eklenen 2 m, 1 Hz sinüsün 200 ms örneği
`0.5 + 2 × sin(0.4π)` m’dir. Test, kaynak yeniden açıldığında
bu değerleri ve seçilen key kimliğini doğrular.

**7 Aralık 2026 kabulü.** Paketli Electron’da 820 × 560 boyutunda 3D
çalışma alanından MCP açıldı. Standart STDIO istemcisiyle proje sahnesi ve
kamera oluşturuldu, ayrı GLB sahnesi içe aktarıldı, 500 ms’de 1 m animasyon
değeri okundu, kemik ve Wire komutları uygulandı. Undo/Redo ve taşınabilir
kaydet/aç sonrasında sonuçlar korundu. Yerel Chorono Render servisiyle
hareket halindeki küpün 64 × 64 PNG çıktısı alındı ve görüntü incelendi.
5.838 test, MCP ve Electron üretim derlemeleri, masaüstü başlangıç smoke
akışı geçti.

[MCP kullanım tarifleri](../../skills/chorono/references/tool-choice.md) ·
[Model kaynak ve Undo komutları](../../src/lib/editor/geometryAuthoring/Model3DContentCommand.ts) ·
[Kapsam regresyonları](../../src/lib/mcp/__tests__/model3dProjectAuthoring.test.ts).

## 3. Teslim aşamaları

| Aşama | Teslim | Kabul kapısı |
| --- | --- | --- |
| 3D0 — teknik deneme | Primitive ve transparent WebGL yüzeyini mevcut 2D compositor'a bağla; alpha, renk, katman sırası, maske/efekt ve kaynak maliyetini ölç. | 2D yazının altında/üstünde ve grup/maske içinde beklenen piksel; başarısız capability açık tanı. |
| 3D1 — ilk kutulu 3D katman | GLB/glTF import, ilk primitive, model hiyerarşisi, kamera/ışık/basit material, 2D kutu ve iç model dönüşü, selection/bounds, UI/MCP komutları. | Ekle/düzenle/sil, tek undo, clone/instance, portable save/load ve desteklenen raster karede gerçek görünüm; eski 2D projede regresyon yok. |
| 3D2 — zaman ve bake | Dış 2D Timeline'da kutu; özel 3D timeline'da iç model/clip kontrolleri, sabit zamanda GLB clip örnekleme, alpha görüntü dizisi bake ve stale/cancel/re-bake. | Seek, reverse ve sıra dışı kareler aynı pozu verir; kaynak ve kullanıcı düzeltmeleri korunur; editor/export aynı destek profilinde aynı kareyi üretir. |
| 3D3 — ileri kutulu sahne | Tek kutuda çoklu model, kamera animasyonu, malzeme kontrolleri, imported skeleton/clip/morph oynatma ve elle pose düzeltme. | Ortak kamera/ışık/depth, model hiyerarşisi, iki instance bağımsızlığı ve resource bütçesi gerçek sahnede doğrulanır. Yeni rig/skin ağırlığı/IK, 3D4'ün Q1-O/Q2/Q4 dilimlerinde geliştirilir. |
| 3D4 — ayrıntılı model ve karakter üretimi | [Q0–Q5 programı](plans/model-production-quality-plan.md): düzenlenebilir geometri/modifier, UV/doku, stilize fiziksel GPU malzemeleri, organik model/sculpt, rig/corrective/IK, UI–MCP üretim tarifleri ve final çıktı. | Önce amber kavanoz + fırçalanmış metal kap + kavrayan el; sonra çok açılı karakter ve hareketli üretim sahnesi. Kaynak/Undo/portable, render ve cihaz maliyeti birlikte kabul edilir. |
| 3D5 — katmanlı 3D compositing (CFX10) | Kutulu 3D çekirdeğini ortak kamera/depth kullanan 2D düzlemler ve modeller, mask/holdout ile genişlet. | Önceki 2D CFX kompozisyon/efekt temeli üzerinde timeline ve raster çıktı eşliği; yeni bağımsız renderer motoru yok. |
| 3D6 — 3D kamera çözümü (CFX11) | Kaynak video feature izlerinden kamera hareketi ve yerleştirme düzlemi/ölçek çöz; güven ve hata raporu ver. | Önce temsilî çekimlerde araştırma/prototip; sonra CFX8 izleri ve 3D5 kamera adapter'ıyla native authoring, elle düzeltme, bake ve çıktı kabulü. |

3D0 iç deneme, 3D1 ise ilk kullanıcı teslimidir. 3D3/3D4 kendi aralarında
alt dilimlere bölünebilir; bir registry kaydı veya Three.js sınıfı tamamlanmış
katman sayılmaz. 3D5 için 3D6 beklenmez. 3D6'daki tracking, 2D CFX8 kaynak
video ve iz sonuçlarını kullanır; tracking algoritması burada kopyalanmaz.

**1 Aralık 2026 · v0.6.0 viewport ve oluşturma kabulü.** Taban
`7c1a85e2` üzerindeki entegrasyon ağacında 5.167 otomatik test ile MCP ve
üretim derlemeleri geçti. Paketli 3D smoke, Space hızlı menüsünün kenar ve
merkez konumunu, C ile kamera geçişini, beş viewport görünümünü ve mevcut
modelleme/GLB akışlarını doğruladı. Görünüm pane tercihidir ve sahneye veya GLB
çıktısına yazılmaz. Edged Faces ve Wireframe yerel poligon kenarlarını
kullanır. İthal deforme mesh'te GPU üçgen kenarları kullanılır.

3D viewport, görünüm küpü veya araç çubuğu odaktayken `T`, `L`, `R` ve
`B` sırasıyla üst, sol, sağ ve alt görünüme geçer. `Z` seçimi kadraja
alır. Sol fare tuşuyla `⌘` basılıyken orbit, `Shift` basılıyken pan
yapılır. `Shift+Z` ile Dolly etkindir. Yukarı sürüklemek yaklaştırır,
aşağı sürüklemek uzaklaştırır. Araç çubuğundaki Pan, Orbit ve Dolly
düğmelerine tekrar basmak önceki düzenleme aracına döner. Frame Selection
düğmesi tek tıklamayla seçimi kadraja alır.
Paketli 3D test görünüm küpü ve araç çubuğundaki klavye odağını,
her iki Z/Shift basış sırasını ve üç kamera düğmesiyle sürüklemeyi doğruladı.

Modeling’de seçili hedefli kameranın ve ışığın gövdesi ile hedefi ayrı
tutamaçlardır. Gövde X/Y/Z boyunca taşınır ve kendi konumu etrafında hedefiyle
birlikte döner. Hedef X/Y/Z boyunca taşınır. Frame Selection iki noktayı
birlikte kadraja alır. Point Light’ın hedefi ışık görünümünü yönlendirir.
Viewport hareketleri mevcut Position, Target ve kamera Roll alanlarına yazılır.
Kamera alanları mevcut klip kanallarını kullanır. Işık hedefi proje kaynağında
saklanır. UV seçim bölgesi ile gövde ve hedef tutamacının seçimi editör durumudur.
Scene Explorer, hedefli kameraların ve ışıkların altında **Target** satırı
gösterir. Satır seçimi ile viewport’taki eksenler eşzamanlı güncellenir.
Kamera **Free** moduna geçtiğinde hedef satırı kapanır. **Move** etkinken
gövde işaretçisini doğrudan sürüklemek gövdeyi taşır.

Aynı pakette sekiz yerel nesne için fareyle oluşturma, tabanda W/L veya R,
ikinci aşamada H veya R₂, onay sonrası kılavuzun kapanması, Undo/Redo ve
kaydedilen projenin yeniden açılması doğrulandı. Kılavuzun yerel metre
değerleri oluşturma taslağından gelir ve viewport proje birimini gösterir.
Genel masaüstü smoke, 3D sahne ve UV kontrollerinden sonra Texture Set
kaynakları senaryosunda **Add files…** dosya seçicisini beklerken zaman aşımına
uğradı. Aynı senaryo 2 Aralık Bevel kabulünde geçti.

**v0.6.0 · Object Mirror kabulü.** Modeling’deki Object Tools, Tools menüsü
ve viewport nesne menüsü X/Y/Z düzlemleriyle bağımsız mesh kopyası üretir.
5.169 otomatik test, MCP derlemesi ve üretim paketi geçti. Paketli modelleme
testi önizleme, Cancel, tek Undo/Redo, üç ayrı GLB nesnesi ve taşınabilir
projenin yeniden açılmasını doğruladı. Kopyalar statik değerlendirilen
mesh olarak oluşturulur. [Teknik sözleşme ve sayısal örnekler](../../src/lib/model3d/modeling/object-tools/README.md#object-mirror).

**2 Aralık 2026 · v0.6.0 Bevel kabulü.** Taban `7c1a85e2` üzerindeki
entegrasyon ağacında Edit Poly ile köşesi taşınmış kutu Bevel modifier’ı kabul
ediyor. Üç eksende Move içeren paketli test, Element modundan modifier ekleme,
10 cm yarıçap, 3 segment, Undo/Redo, ikinci UV kanalıyla GLB ve kaydedilen
projenin yeniden açılmasını doğruladı. 5.175 otomatik test ve mevcut 1.000
parametre değişikliği kabulü geçti. Genel masaüstü testi Texture Set dosya
ekleme, Texture Edit yeniden açma, klasör projesi ve yeniden başlatma dahil
baştan sona geçti. [M06 teknik sözleşmesi](../../src/lib/model3d/modeling/README.md#m06--bevel-ilk-profil--uygulandı).

**5 Aralık 2026 · v0.6.0 primitive segment düzenleme.** Geometry Inspector
Box, Plane, Sphere, Cylinder ve Cone için şekle uygun tam sayı segment
alanları sunar. Eski varsayılan topoloji korunur. Box 2×3×4 için 52 quad,
proje Undo, yeniden açma, kopya ve GLB üçgen erişicisi otomatik testlerde
doğrulandı. [Segment ve topoloji sözleşmesi](../../src/lib/model3d/modeling/README.md#primitive-segmentleri).

**2 Aralık 2026 · v0.6.0 3D Array sayı sınırı kabulü.** Taban
`7c1a85e2` üzerindeki entegrasyon ağacında 5.176 otomatik test, MCP ve
üretim derlemesi ile paketli 3D Modeling testi geçti. Mesh Array'de yazılan
−133 ve 129 değerleri 1 ve 128'e alındı. Object Array, bir kaynak içeren
sahnede 16'da durdu. Grid'de ikinci eksen 2 iken birinci eksenin sınırı 8
oldu. Artırma düğmeleri limitte kapandı. İptal özgün değeri geri getirdi.
Genel masaüstü regresyonu aynı yerel macOS paketiyle geçti.
[Araç sınırı ve örneği](../../src/lib/model3d/modeling/object-tools/README.md#array-sayısal-girişleri).

**2 Aralık 2026 · v0.6.0 ortak kopyalama ve Object Mode Array kabulü.**
Taban `7c1a85e2` üzerindeki entegrasyon ağacında 5.178 otomatik test,
MCP ve üretim derlemesi geçti. 2D tarayıcı senaryosu 16 kontrolü, Array
yerleşimi, zaman ofseti ve Mirror dahil, gerçek editör bileşenleriyle
çalıştırdı. Paketli 3D testinde Object Mode’daki iki Modifiers girişinin
ayrı nesne ürettiği, eski mesh kaydının aynı stack’te kaldığı ve yeni
nesnenin Undo/Redo, kaydet/aç ve GLB’den geçtiği doğrulandı.
Genel masaüstü regresyonu aynı paketle geçti.
[Ortak kopyalama sözleşmesi](../../src/lib/model3d/modeling/object-tools/README.md#object-mode-ve-ortak-kopyalama-sözleşmesi).

**2 Aralık 2026 · v0.6.0 Edge Ring Connect kabulü.** Taban `7c1a85e2`
üzerindeki entegrasyon ağacında 5.180 test, MCP ve üretim derlemeleri geçti.
E01’in yerel metre uzayındaki orta nokta kuralı açık quad şeridine ve
kapalı Edge Ring’e uygulandı. Birim küpün dört kenarından yeni halka
oluşturuldu ve V/E/F sayıları 8/12/6’dan 12/20/10’a geçti. Paketli test
Inspector ve viewport menüsünü, İptal, tek Undo/Redo, kayıt sonrası açılış ve
GLB’de 20 üçgen ile ikinci UV kanalını doğruladı. İkişer kenarlı kutu ve
düzlem örnekleri her iki seçim sırasında önceki çıktıyla birebir eşleşti.
Genel masaüstü regresyonu aynı paketle geçti.
[Connect seçim ve geometri sözleşmesi](../../src/lib/model3d/modeling/inspector/README.md#edit-mesh-komut-yüzeyleri-ve-e01-connect).

**2 Aralık 2026 · v0.6.0 3D Modeling çalışma alanı kabulü.** Taban
`7c1a85e2` üzerindeki entegrasyon ağacında 722 dosyada 5.181 otomatik test,
MCP ve üretim derlemeleri geçti. Paketli uygulama üst şerit ve Toolbox üzerinden seçim alanı,
Edge Ring, Array ve Mirror komutlarını açtı. Modeling Toolbox sol, sağ ve
alt dock konumlarında çalıştı. 820 × 560 pencerede ayrı sekmeye geçti.
Modeling yerleşimi çalışma alanından çıkıp dönünce geri yüklendi.
Primitive boyutları ve Scene Placement birimleri girişin yanında gösteriliyor.
Sınırlı sayısal girişte sağ tık kaydırıcısı alanla aynı genişlikte açıldı,
1–16 sınırlarını gösterdi, 3’ten 13’e değişti ve yaklaşık 1,8 saniyede
odağı alana iade etti. Paketli 3D Modeling, sekiz nesne türünün oluşturma
ve genel masaüstü regresyonları aynı macOS paketiyle geçti.
[Toolbox ve ortak kopyalama](../../src/lib/model3d/modeling/object-tools/README.md#object-mode-ve-ortak-kopyalama-sözleşmesi).

**v0.6.0 çalışma alanı davranışları.** 3D Viewport'taki **Add Object**
kategorileri tıklamayla açılır. 3D sahne kartının sağ tık menüsünde
**Open**, **Rename…**, **Duplicate** ve **Remove…** bulunur. Kopya ayrı
sahne ve özel animasyon klipleriyle düzenlenir, ortak medya kaynaklarını
paylaşır. **Open GLB / glTF** ile açılan modelin tamamını taşımak,
döndürmek veya tekdüze ölçeklemek için Scene Explorer'da modelin ana
satırını seçin. Alt parça seçimi, o parçanın yerel değerlerini düzenler.
**Render**, **Export** sekmesinden önce gelir. Sahneye ilk kamerayı
eklemek için **Render → Camera and frame → Add Camera from View**
komutu son etkin 3D viewport kadrajını alır ve kamerayı etkin Render
kamerası olarak seçer. Kamera, sahnenin diğer düzenlemeleriyle birlikte
**Apply & return** ile projeye uygulanır.

**3D sahne oluşturma ve materyal ataması.** **New 3D scene**, otomatik bir
adla ve 1080 × 1080 başlangıç karesiyle Modeling’i açar. Çıktı boyutu
Render’da değiştirilebilir. Nesne menüsündeki **Create & Assign Material**,
varsayılan yüzey görünümünü koruyarak seçili yuvaya ayrı bir materyal
oluşturur ve grafiğini açar. Atanmış bir materyal için aynı menü **Assign
Material…** ve **Edit Material** sunar. Material Graph’ta açılan kaynak
seçili model ve yuvayı izler. **New Material** bağımsız bir kaynak oluşturur.
**Assign Material** seçili modellere açık materyali uygular.

**Kamera lensi ve kadrajı.** Kamera Inspector’ında **Lens & Framing**, perspektif
sensör ayarlarını ve aynı dikey FOV değerinin iki girişini sunar. Odak uzaklığı
milimetre cinsindendir. Etkin sensör yüksekliği sensör genişliğinin Render
en-boy oranına bölünmesiyle elde edilir. Dikey FOV, bu yüksekliğin yarısının
odak uzaklığına oranından türetilir. Sensör değiştiğinde odak uzaklığı
desteklenen FOV aralığında korunur. Eski kameralar mevcut kadrajlarını korur
ve Full Frame varsayımıyla odak uzaklığı gösterir. Ortografik kadraj sahne
birimlerine göre yüksekliği kullanır.

Kameranın **Clipping planes** değerleri kaynak belgede dünya metresi
olarak saklanır. Seçilen kamera önizlemesi, raster çıktı ve GLB aynı düzlemleri
kullanır. Bağımsız viewport limitleri oturuma aittir. **Show Safe Frame**
(varsayılan `Shift+F`) etkin pane’i Render boyutlarının oranına sığdırır. Bu
işlem etkin Render kamerası seçimini ve belgeyi değiştirmez. **PBR scene
exposure** yalnız GPU PBR profiline ait ortak sahne ayarıdır. Sensör ve kırpma
düzlemleri statik kamera kaynağıdır. Animasyon mevcut dikey FOV kanalını
kullanır. Kamera optiğinin yeni statik alanları için Wire, State Machine,
MCP ve SceneAPI düzenleyicisi tanımlı değildir. Fiziksel alan derinliği,
ISO, diyafram, enstantane ve lens kaydırma mevcut renderer kapsamının
dışındadır.
**4 Aralık 2026 · v0.6.0 Modeling etkileşimleri.** 3D primitive taban
çizimi Cmd ve Shift ile oran/merkez kontrolü, radial primitive paneli de
segment ve tel rengi ayarı kazandı. Halka menüsü nesne, kamera ve materyal
seçeneklerini viewport içinde sunuyor. Mesh ve sahne kontrolleri uygun
seçime göre açılıyor. Eksen boyunca bağımsız ve bağlı kopyalar mevcut
Copy komutuyla çalışıyor. Array, Line Clone ve Mirror formu dock ile
pencere arasında taşınabiliyor. [Etkileşim ve kaynak sözleşmesi](../../src/lib/model3d/modeling/creation/README.md#v060-modeling-etkileşimleri) · [Paketli kabul sonuçları](../acceptance/editor-v060-3d-modeling-interactions-2026-12-04.json).

### 3.1. 3D4 — onaylanan geliştirme programı

Durum: **plan kaydı; uygulama/kabul bekliyor**. Ayrıntılı sözleşmenin sahibi
[model ve karakter üretim alt planıdır](plans/model-production-quality-plan.md).
Aşağıdaki Q kimlikleri yalnız 3D4 içinde kullanılır; başka belgelerdeki eski
3D0–3D6 paket adlarıyla aynı teslimler değildir.

| Alt aşama | Teslim | Kabul kapısı |
| --- | --- | --- |
| 3D4/Q0 — temel ve ölçüm | Q0-A envanter, Q0-B kaynak/birim/topoloji ve ölçüm, Q0-C preview/commit/cancel ve ortak UI–MCP işlemi. | Kaynak revizyonu, yetenek tablosu, referans sahneler ve Q1'i engelleyen açıkların kapanış kaydı. |
| 3D4/Q1 — geometri | Q1-A editable mesh, UV0/UV1 saklama ve topoloji aktarımı. Q1-B seçim, Q1-C tek yüz Extrude, Q1-D Weld/Dissolve/Inset, Q1-E stack, Q1-F Mirror/Subdivision ile Shell/Bevel/Array. Q1-G ayrı spline üreticileri, Bend ve `DEF-PATH-001`. | İlk zincir primitive → editable mesh → Extrude → Mirror → portable → 2D/raster. Sonraki araçlar ayrı sayısal test, Undo ve kayıt kabulü alır. |
| 3D4/Q1-O — organik risk kapısı | Q1-A ve sınırlı Subdivision hazır olduğunda ortak kemik ID, rest/bind/pose, LBS, elle tanımlı ağırlık ve corrective morph ile iç deneme. | Baş kontrol kafesi ve bükülen parmakta UV/subdivision/skin birlikte doğrulanır. |
| 3D4/Q2 — ilk birleşik kalite | Q2-A [UV düzenleme](../../src/lib/model3d/uv/WORKFLOW.md), Q2-B PBR slotları, Q2-C katmanlı doku ve normal/AO bake, Q2-D Q1-O kaynaklı asgari el/bilek ve poz bağlantıları. Amber cam, anisotropic metal ve ten. | Sabit kameralı GPU sahnesinde kavanoz, kap ve el. UV0/UV1, dikiş/tangent, stroke Undo, bake, GLB çevrimi ve temas tanıları. |
| 3D4/Q3 — karakter üretimi | Sabit topolojili multires sculpt, simetri/maskeler, yüz/el modelleri, saç tutamları ve kıyafet. Topoloji değişiminde açık aktarım/yeniden bağlama. | Aynı karakter çok açılı ve düzenlenebilir kalır. Sculpt Undo, bağlı UV ve bind/morph kaynakları ile model dalı doğrulanır. |
| 3D4/Q4 — birleşik Animation ve Rig | AN-F1 v0.6.5 iskelet, LBS/ağırlık, yüz, FK/IK, klip, kopya ve Character Package bake. AN-F2 ileri kontrol, corrective, katman/Mixer ve temas. [Modüler Rig ve Pose](plans/3d-modular-rig-plan.md) genel kontrol, ölçüm ve parça yeniden kullanımını izler. | v0.6.5 A8, F1-01–05 ve F1-07 paket kısmı. v0.8.0 A7, F1-06 ve F1-07 Game oynatma kısmı. Genel model rig'i kendi kabul senaryolarıyla doğrulanır. |
| 3D4/Q5 — üretim paketi | Sürümlü tarifler, kamera/atölye, portable manifest, hedef bazında çıktı ön kontrolü, sürdürülebilir render işi ve 2D katman bağlantısı. | 1080×1920, 30 FPS, 10 saniye/300 kare. Aynı kaynaktan kare, kesinti/sürdürme, stale/re-bake ve iki 2D kutu bağımsızlığı. GLB dönüştürme/kayıp raporu. |

Sıra: **Q0 → Q1 ve onun içindeki erken Q1-O → Q2 → Q3 → Q4 → Q5**.
28 Kasım AN-F1 kararı, hazır uyumlu humanoid üzerinde temel Q4 dilimini
v0.6.5’e alır; tam Q2/Q3 model/sanat üretimini beklemez veya tamamlandı
saymaz. Q0 kaynak/komut ve Q1-O skin/bind invariants bu fixture için zorunludur.
Her alt aşamada UI, MCP, Undo/Apply/Cancel, portable kaynak ve gerçek render
birlikte tamamlanır. Araç listesi, registry veya shader alanı tek başına kalite
kabulü değildir. Modelleme altyapısı, kaliteli başlangıç modelleri/tarifler ve
render profili ayrı ayrı doğrulanır.

Q1-O, ilk Subdivision'dan itibaren Q1'in kalan araçlarıyla paralel ilerler.
Q2 asgari el rig'ini aynı kaynakla açar; Q1-O corrective ve Q2-D kavrama
iç fixture'ları genel araç teslimi değildir. Q4, Animation altında AN-F1
(temel Weight Paint/IK/clip/bake) ve AN-F2 (IK/FK geçişi, corrective, katman ve
Contact Track) olarak ayrılır. Path Deform progress kanalı mevcut ayrı Q4
kartını korur; AN-F1 karakter kabulünü bekletmez. [İş kartları ve bağımlılıklar](plans/3d-implementation-cards.md)

**27 Kasım 2026 · UV ve Texture şartnamesi.** G3D2'nin PBR/Material
Graph ve GLB materyal raporu dilimleri v0.6.0 entegrasyon dalında doğrulandı.
UV/Texture sırası P0 kalıcı UV kaynağı, P1 açılım/düzenleme, P2 kontur
pack/UDIM, P3 Texture Paint ve katmanlar, P4 bake/repaint/export, P5 ölçek
ve kalite kapıları. P0 önce yerel primitive dilimiyle başlar. İthal mesh
provenance ve mantıksal UV bağı sonraki P0 alt teslimidir. 80 senaryo ve
eş koşullu Headus karşılaştırması UV teknik planında izlenir.
[UV teknik kapsamı ve kabul](../../src/lib/model3d/uv/WORKFLOW.md)

**25 Kasım 2026 · UV planı.** Q0 mevcut primitive/glTF UV'lerini, materyal
slotlarını ve çıktı yolunu denetler. Q1, yüz köşesi kimliklerini ve topoloji
remap'ini hazırlar. Q1'de desteklenen UV0/UV1 kaynakta saklanır ve topoloji
değişiminde kanal kanal aktarılır. Q2, UV düzenlemelerini 3D detay
editörüne açar. 2D ile kanal/slot sözleşmesi ve UV düzlemi araçları uygun
olduğunda paylaşılır. 3D projeksiyon, tangent temeli, unwrap ve GLB
adaptörü 3D hattına aittir. [UV teknik kapsamı ve kabul](../../src/lib/model3d/uv/WORKFLOW.md)

### 3.1.1. Animation — üç faz ve ilerleme sırası

**IK / Rig** seçili modelde Skeleton, Skin ve Pose / Face kurulumunu
açar. **Animation** sahnenin kliplerini ve kayıtlı rig kontrollerini
düzenler. İki çalışma alanı belgeyi, seçimi ve komut geçmişini paylaşır.
Kurulum rest/bind/skin kaynağını, anahtarlama seçili klibi değiştirir.
UI/UX seçenekleri, kart bağımlılıkları,
T01–T25 eşlemesi ve kabul fixture'ları [ayrıntılı plandadır](plans/3d-animation-character-plan.md).

**İlk v0.6.0 kod denetimi · `528a68b0`.** O tarihte Rig Setup, ithal model
üzerinde geçici FK/IK/morph denemesi sunuyordu. Sonraki çalışmada
`85d4f501` ve `78ce2dd5` ile güncel **IK / Rig** ve **Animation** akışları
uygulandı. İlk kart denetimi başlangıç durumunu gösterir.
[Kart bazında kod ve test kanıtı](plans/3d-animation-character-plan.md#9-v060-kod-denetimi)

**IK ve skin işlevlerinin 3D'ye genişletilmesi.** V6-A2/A3 mevcut işlevleri
iki modun kullanacağı şekilde genişletir. Ağırlık, kilit, yumuşatma ve ortak
bağımlılık sırası paylaşılır. 2D düzlem ve affine hesabını kullanır. 3D
XYZ, pole/quaternion, 4×4 bind ve derinlikli yüzey hesabını kullanır. Önizleme
ve kalıcı rig aynı 3D çözümü çağırır. Poz koruyan IK/FK geçişi AN-F2 sırasını
izler. [İşlev eşlemesi ve kabul](plans/3d-animation-character-plan.md#101-mevcut-işlevleri-iki-boyut-için-genişletme-kararı)

v0.6.5 A1–A2 ilk dilimi içe aktarılmış örneğe varlık revizyonuna bağlı
iki kemik IK kaydı ekler. IK / Rig → Pose / Face → IK önizlemesi ve
kaydedilen rig aynı analitik XYZ çözümünü kullanır. Pozitif uniform dönüşüm
profili, sayısal IK ve skin kabulü ile Game önizlemesinin Character Package
girişi [teknik kararlarda](plans/3d-animation-character-plan.md#11-a1a2-teknik-kararları) tanımlıdır.

| Faz / sıra | İlerleme teslimi | Bağımlılık ve kapı | Durum |
| --- | --- | --- | --- |
| AN-F1 / A0 | Kod/komut/kanal envanteri, teknik kaynak ve sayısal fixture | Q0. V2 teknik kaynak ve humanoid fixture. | İlk sayısal profil ve Game paket girişi belirlendi. Snow A8 fixture'ı aşağıdaki kabulde kayıtlıdır. |
| AN-F1 / A1 | IK / Rig kurulum görevleri, tüm sahnede Animation ve sürümlü kaynak/ortak UI–MCP | A0. Kimlik, revision, Undo ve Apply/Cancel | Ayrı Rig/Animation alanları, kayıtlı IK ve yerel iskelet düzenleme çalışır. |
| AN-F1 / A2–A3 | Humanoid iskelet, FK/iki kemik IK, bind/LBS ve Weight Paint | A1 ve Q1-O temel doğrulaması. Rest/bind ve ağırlık kabulü. | İçe aktarılan 3D IK ve Q1-O yerel bind, LBS, sayısal ağırlık taşındı. Yerel Weight Paint ve kilitler eklendi. Sınırlı Snow humanoid profili A8'de doğrulandı. |
| AN-F1 / A2 · Skeleton araçları | [Loop’tan kemik zinciri ve yerel FK helper](plans/3d-animation-character-plan.md#loop-ile-iskelet-ve-fk-helper) | Yerel ve içe aktarılan GLB mesh’lerinde üç rest kesiti, tek Undo ve ortak FK/LBS. GLB Skin ve morfları korunur. | v0.6.5 A8 kabulüne dahil. |
| AN-F1 / A4 | Yedi statik yüz kanalı, içe aktarılan kemik/morph bağları, ortak önizleme ve kayıt | A2/A3 ve aynı mesh morph/skin sırası | İlk dilim uygulandı |
| AN-F1 / A5 | İthal rig poz kaydı, skaler/quaternion klip key’leri ve iki klip geçiş önizlemesi | A4, mutlak seek ve tek kanal yazarı | İlk dilim uygulandı |
| AN-F1 / A6 | Bağımsız kopya, taşınabilir Character Package ve çözümlenmiş joint/morph klipleri | A5, gömülü kaynak ve glTF revizyonu | İlk dilim uygulandı |
| AN-F1 / A7 | Character Package ile dar Game önizlemesi | A6, Game Play/Stop ve Movement. F1-06 ve F1-07 Game oynatma kısmı. | [v0.8.0’a taşındı](plans/3d-animation-character-plan.md#2-ana-planla-eşleme-ve-bağımlılıklar) |
| AN-F1 / A8 | v0.6.5 V6-A birleşik kabulü | [Snow humanoid ile F1-01–05 ve F1-07 paket kısmı](plans/v0.6.5-master-plan.md#a8-birleşik-animation-kabulü). | Snow rig ve Character Package kabulü geçti. |
| AN-F2 / A–D | İleri kontrol/rest migration, maskeli poz, katman/Mixer, Contact Track ve corrective | AN-F1; F2-01–05; sürüm atanmadı | Bekliyor |
| AN-F2 / E | Gait Designer / Footstep Planner ek paketi | Temas/klip kaynağı; F2-06 ayrı kapı | Bekliyor |
| AN-F3 | Mocap/retarget, Motion Flow, Population, poz tabanlı kas helper ve seçilirse softbody | Her uzmanlık paketi ayrı seçilir; Game/SIM10/Render adapter'ları, sürüm atanmadı | Bekliyor |

A7 dar Game önizlemesi v0.8.0’a taşındı. Genel Game3D, fizik, query,
navigasyon ve dağıtım v0.9.0 kapsamındadır. v0.6.5 A8,
AN-F2/F3 kapalıyken Character Package’ın çevrimdışı doğrulanmasını,
düzenlenebilir kaynağın açılmasını ve bake kare çizimini sınar.

### 3.1.2. Planlanan 3D genişlemeleri

| Alan | Sonraki teslim | Kabul kapısı |
| --- | --- | --- |
| Rig / Pose ve Wire | İlk Pose Driver profilinden genel IK sonrası ölçüm portlarına ve düzenlenebilir panoya geçiş. Parça paleti, rol/soket, otomatik eklem önerisi, elle düzeltme, ayna, kılavuzdan kontrol üretme, poz koruyan IK/FK, yüz panosu ve uzun zincir çözücüleri. | İki farklı modele aynı el parçası, sekiz bağımsız kol ve dokuzuncu kol ekleme. [Modüler Rig kabul sırası](plans/3d-modular-rig-plan.md#teslim-sırası-ve-kabul) |
| 3D kanal kapsamı | Sahne Wire kataloğunu materyal/graph, modifier, rig ve çözücü girişleriyle genişlet. Tür, birim, yazma sahibi, kaydet/aç, Undo, Timeline ve değerlendirme sırası her kanal için doğrulanır. State Machine, MCP, SceneAPI ve Player yetenekleri ilgili kabul adımında açılır. | Tek yazar, eski Skeleton kaydı, ters sırada değerlendirme ve kararlı adresler. [Wire teslim sırası](plans/3d-wire-parameters-plan.md#teslim-sırası) |
| Object Align ve Snap | Ayrı **Align** komutuyla nesne pivotu veya merkezi üzerinden eksen/düzlem hizalama. Yüz normali ve ithal düğüm hizalaması sahiplik ve koordinat uzayı doğrulandıktan sonra açılır. | Native ve ithal fixture, seçim ve hedef eksen kontrolü, tek Undo ve kaydet/aç. [İlk Snap profili](../../src/lib/model3d/modeling/object-tools/README.md#obj-snap-3d-001-uygulaması) |
| İçe aktarılan doku örnekleyicisi | Dönüşümlü glTF örnekleyicilerin düzenlenebilir kopyasında UV seti, offset, rotation, repeat ve wrap davranışını koru. | Aynı sahnede UV Layout, Image Editor, viewport ve desteklenen GLB çıktısının görünüm eşliği. Şimdiki düzenleme desteği kayıpsız temsil edilebilen kaynaklara bağlıdır. [Image Editor bağlantısı](image-editor.md) |
| Node yerleşimi | Mevcut Auto Layout'ı port sırası, uzun bağlantılar, sabit kartlar ve yoğun grafikler için iyileştir. | Sabit Output ve bağlantısız kart sırası korunur. Aynı girdi aynı konumları verir. Kesişim ve kart çakışması temsilî Material/Particle/State Machine grafikleriyle ölçülür. |
| Kamera ve Render optiği | Hedeften veya bağımsız netleme mesafesi, key'li odak geçişi, f-stop ve DOF, ardından pozlama/ISO/enstantane ve lens kaydırma. Kamera içinden yapılan hareketler ve görüntüyü inceleme hareketleri kendi kaynak profillerine bağlanır. Shot kesmeleri Render sekansı içinde izlenir. | İki odak düzlemi, değişmeyen kadraj, viewport ve final renderer yetenekleri, eski kamera kaynaklarının aynı görüntüsü. Yeni alanların Timeline/Wire ve çıktı destek profili kendi kabulünü alır. |
| Mekanik rig, yol ve zemin | Aynı parçalarla teker, piston ve süspansiyon. İlk profil kinematik yol takibi, statik zemin sorgusu ve teker başına temas. Yay-sönüm, lastik/çarpışma ve dinamik bake sonraki simülasyon diliminde. | Yol uzunluğu/dönüş sayısı, tek teker tümseği, geri/ileri gezinme eşliği ve desteklenen bake. [Mekanik ve zemin planı](plans/3d-modular-rig-plan.md#mekanik-parçalar-yol-ve-temas) |

### 3.2. İleri compositing ve kamera çözümü sınırları

3D5'te mevcut 2D affine transform'a z eklenmez. Kutulu 3D'nin ayrı
TRS/matrix, kamera/projection ve yerel saat sözleşmeleri kullanılır. Aynı
compositing grubundaki 3D düzlemler ve modeller ortak depth/kamerayı paylaşır;
grup şeffaf yüzey olarak 2D compositor'a girer. Ayrı kutular arasında otomatik
ortak depth, ışık veya gölge yoktur. Her gruba sınırsız WebGL context/tampon
açılmaz.

3D6 kamera takibi, videodaki hareketli bir nesnenin bağımsız 3D pose takibi
değildir; tam ortam mesh'i veya otomatik occlusion üretmez. Ön nesnenin
arkasına yerleştirme için maske/holdout veya açık depth girdisi gerekir.
Ölçek, zemin/düzlem, lens varsayımları, yetersiz parallax ve hatalı iz eleme
sonuçla birlikte gösterilir. Tek düzlem, yalnız dönüş veya zayıf dokulu
çekimde sınırlı çözüm ya da açık başarısızlık beklenir. Reprojection error
yanında eklenen nesnenin çekime oturması gerçek karelerde incelenir.

### 3.3. El kitabından uygulamaya geçiş

Kitabın F0–F9 iş paketleri mevcut Q0–Q5 sırasına eşlenir. Bağımsız 3D
Mode kabuğu [G3D0 ve ürün yaşam döngüsü](3d-modeling-roadmap.md) üzerinden
açılır. Kutulu 3D ve bağımsız kabuk aynı model komutlarını kullanır. 3D
Animation ve Render, klip zamanı ile final kuyruk işlerini taşır. Game Mode
oyun davranışını sahiplenir.
[El kitabı §22, s. 84–87](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=84) ·
[Aşama eşlemesi](plans/3d-technical-handbook-index.md)

Her iş kartı kaynak commit'i, ilgili kitap bölümü/sayfası, giriş veri alanı ve
birimler, algoritma ve sınır koşulları, UV/normal/material/skin/morph aktarımı,
UI durumları, UI–MCP komutu, kayıt/çıktı ve kabul fixture'ını taşır. İlk dikey
modelleme akışı, geniş araç listesinden önce baştan sona doğrulanır. Ardından
el kitabındaki test atlası ve gereksinim kimlikleri depo testlerine bağlanır.
[El kitabı §22.2–22.3, s. 85](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=85) ·
[§23, s. 88–89](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=88)

İlk ekran teslimleri mevcut 3D detay kabuğu üzerinde ilerler. Q1'de Modeling
ve Modifier Stack, Q2'de UV/Material/Texture, Q3'te Sculpt, Q4'te IK / Rig
kurulumu ve Animation klipleri, Q5'te Render/Package genişletilir. Her ekran açılış, boş
seçim, önizleme, hesaplama, iptal, hata ve geri alma durumlarıyla kabul edilir.
[UI uygulama sözleşmeleri](plans/3d-ui-contracts.md) ·
[El kitabı §4, s. 11–15](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=11)

## 4. Ortak veri, zaman ve sahiplik sözleşmeleri

Kaynak/kimlik, explicit zaman, command/undo, job/bake yaşam döngüsü, asset
manifest'i, topology connectivity doğrulaması, kaynak yönetimi ve çıktı
capability temelleri [2D–3D ortak temel sözleşmesine](shared-2d-3d-foundations.md)
bağlıdır. Aşağıdaki maddeler bu sözleşmenin 3D adapter ve veri anlamlarını
tanımlar; 2D transform, Mesh2D, Character Motion solver'ı veya renderer'ı
yeniden kullanılabilir 3D implementation sayılmaz.

- **Kaynak:** Sürümlü/serializable 3D asset, sabit node ID'leri, geometri,
  material ve texture/environment bağımlılıkları, içerik hash'i ve açık import
  scale/up-axis bilgisi taşır. GPU/DOM/Three.js runtime nesneleri scene JSON,
  undo snapshot veya taşınabilir kayda yazılmaz. Birden çok instance geometri
  paylaşabilir; local saat, transform ve override'lar instance'a aittir.
- **Koordinat:** 2D kutu kompozisyon pikselinde width/height ve affine
  transform kullanır. İç model position xyz/quaternion/scale xyz ve kamera
  ayrı 3D uzaydadır. Piksel ile dünya birimi otomatik eşitlenmez. Kutuyu
  taşımak iç modeli döndürmez; modeli döndürmek kutuyu taşımaz.
- **Zaman:** Chorono'nun explicit frame/timeline-local milisaniyesi tek
  otoritedir. Three.js clip saniyesine adapter'da çevrilir. Renderer geçen
  gerçek süreyle kendiliğinden ilerlemez; reverse ve random seek aynı sonucu
  verir. Playback, export ve bake aynı evaluate-frame girdisini kullanır.
  Geçmişe bağlı süreçler aynı kareye sabit adım/seed/checkpoint/bake üzerinden
  ulaşabilir; her kareyi bağımsız hesaplama şartı konmaz. Cache kaynak/ayar
  revision'ına bağlıdır ve kaynak değişince stale olur.
- **Renderer ve kaynak:** Tek kutunun 3D dünyası ortak kamera/ışık/depth ile
  çizilir; kutular arası ortak 3D gölge/depth ilk sürümün davranışı değildir.
  Renderer/decoder gerektiğinde yüklenir; GPU context, texture, render target,
  decoded asset ve staging tamponları mevcut admission/lease/bütçe ve
  dispose/cancellation ilkelerine bağlanır. Context loss ve stale sonuçlar
  görünür tanıyla ele alınır.
- **Çıktı:** Portable authoring proje ile raster/video/runtime/vektör çıktı
  farklı capability'lerdir. 3D katman desteklenmeyen hedefte sessizce
  düşürülmez; açık unsupported veya seçilmiş raster/bake fallback gerekir.
  Genel 3D sahnenin SVG/Lottie ya da bütün 2D filmin GLB karşılığı vaat
  edilmez. Her yeni 3D dilim kendi asgari raster çıktısını doğrular; geniş
  canonical export/final kalite işi [2D planındaki](production-2d-roadmap.md)
  ayrı teslimde yapılır.

3D4'te multires/skin/morph bağlanan topoloji ve bind/rest kaynak korunur.
Kararlı ID'ye ek olarak topoloji parmak izi, rest revision'ı ve üretici sürümü
doğrulanır. Yeni dal, yeniden bağlama ve tarifin üstündeki elle düzenleme
kuralları alt plandadır; güvenli eşleme yokken bağlı veri sessizce aktarılmaz.

Bu sözleşmelerin ayrıntılı veri akışı, editor davranışı, import uzantıları,
bake manifest'i ve exporter hedefleri [3D entegrasyon mimarisindedir](multi-mode-architecture.md).
Önerilen sınıf ve API adları uygulanmış public API sayılmaz.

### 4.1. Düzenleme yüzeyi ve kaynak sahibi

| İşlem | Değiştirilen kaynak | Erişim |
| --- | --- | --- |
| Mesh, modifier, UV, texture, materyal, rig rest/bind ve ağırlık | 3D varlık kaynağı. Paylaşılan düzenleme açık seçilir. Make Unique hedefe özel kaynak oluşturur. | Mesh/yüzey kendi çalışma alanlarında. Rest/bind, ağırlık ve poz denemesi **IK / Rig** altında. |
| Poz denemesi ve klip düzenleme | Önizleme geçici poz taşır. Açık Set Key veya klip düzenlemesi seçilen hareket kaynağını değiştirir. Mevcut kutu içi özel 3D klipler içerik belgesinde kalır. | Kutulu ve bağımsız 3D Animation alanı. Render'dan bir 3D kaynak klibi düzenlenirken sahip ve hedef klip görünür. |
| Shot, klip instance hızı/trim/döngü, film kamerası ve final işi | Render sekansı, klip instance zaman eşlemesi, shot override ve render manifesti. | Render Timeline, Camera/Shot ve Render Queue. |
| 3D sahne kamerası, ışık, inceleme kamerası | Sahne kamerası ve ışık 3D belgeye yazılır. İnceleme kamerası yalnız viewport oturumuna aittir. | 3D detay veya 3D Mode. Render shot kamerası, varlık kamerasını açık referansla kullanabilir. |
| Dış kutu, kutu kamerası ve görüntü kaynağı override'ı | Dış 2D katman ve kompozisyon timeline'ı. | 2D Properties/Timeline ve Render compositing. |

[Mod sahipliği](product-mode-master-plan.md) · [Arayüz sözleşmeleri](plans/3d-ui-contracts.md)

## 5. Kullanıcı akışı ve kabul örneği

İlk akış: **3D Nesne ekle → GLB/primitive seç → kutu içinde modeli çevir,
kamera ve ışığı ayarla → 2D sahnede yerleştir → açık timeline'da canlandır →
birleşik raster çıktı al.** Model dönüşü, render kamerası ve yalnız inceleme
amacıyla kullanılan çalışma görünümü ayrı kontrollerdir. Sabit açı seçimi
kendiliğinden dönüş animasyonu başlatmaz. Gizmo sürüklemesi tek undo'dur;
viewport gizmosu ve seçim çerçevesi çıktıya girmez.

İlk temsilî sahne; tek 3D kutusunda birkaç model, önünde/arkasında 2D yazı,
ses ve kısa bir GLB clip'i içerir. Opak ve saydam malzeme ayrı değerlendirilir.
Başlangıç, ara ve son geçerli kareler gerçek render preview ile incelenir;
selection/bounds, kaydet/aç, clone, mask/effect, context loss, eksik asset,
Undo/Redo, runtime capability ve raster export test edilir. Cihaz/tarayıcı/GPU,
soğuk hazırlık, sıcak kare p50/p95, triangle/draw call, texture/render target
bütçesi ve çıktı süresi raporlanır. Ölçmeden sabit FPS veya cam kalitesi
garantisi verilmez.

Q2 ve Q5 kanıtı sahne kimliği, kaynak revizyonu, kamera/kare, cihaz/renderer
profili, ölçüm/tolerans ve dosya yoluyla kaydedilir. Q2'de kavrayan el sahnesi
sabit ön/yan/üç çeyrek kameralarda incelenir. Q5'te 30 FPS ile 300 kare
**0–299** aralığında, `t(n) = n × 1000 / 30 ms` olarak örneklenir.
Son kare `9966⅔ ms`, bitiş sınırı `10000 ms`'dir.
[Fixture ve ölçüm sözleşmesi](plans/3d-implementation-cards.md#referans-sahne-ve-kabul-kaydı)

Uygulama değişikliklerinde `npm test`, `npm run mcp:build` ve `npm run build`
çalıştırılır; build öncesi Next server durdurulur. MCP/script API değişirse
`skills/chorono/` ve ilgili public dokümanlar birlikte güncellenir. Görsel
değişiklikler gerçek render kareleriyle doğrulanır.

## 6. Ayrı karar gerektiren genişlemeler

3D Mode, kaynak asset'i aynı 3D çekirdek üzerinde düzenleyen üç ana moddan
biridir. Bağımsız descriptor/kabuk teslimi aktif 3D0–3D6 teknik sırasını
kendiliğinden yeniden sıralamaz; ilk kutulu 3D ve 3D4 çekirdeği aşamalı besler.
3D4'te tanımlanan rig, skin ağırlığı, IK, corrective morph ve üretim
tarifleri bu programın kabul kapılarıyla geliştirilir. Tam kumaş/sıvı veya
genel rigid body simülasyonu, otomatik retopology/reprojection, genel 3D oyun
motoru, otomatik lightmap ve 3D4 dışındaki ileri material kapsamı ayrı karar
gerektirir. [Eski game-engine planı](../../plan/GAME_ENGINE_ROADMAP.md)
bu yol haritasının uygulama talimatı değildir.

El kitabındaki geniş deformer seti, genel 3D Boolean/loft, dinamik topoloji,
DQS ve ileri IK, retarget/root motion, prosedürel graph, UDIM ve simülasyon
ayrı kabul ve kapsam kararlarıyla izlenir. Q1 Bend ve açık yol Path Deform,
Q2 xatlas ve Q4 analitik IK kendi dar teslimleriyle ilerler. Kapalı yol
Path Deform ve ek deformasyon türleri ileri kapsamdadır. [İleri işlerin sınırları](plans/3d-technical-handbook-index.md#ileri-işler-ve-kapsam-kararları) ·
[El kitabı §18, s. 73–75](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=73) ·
[§22.6, s. 86–87](references/chorono-3d-teknik-el-kitabi-v1.pdf#page=86)

## v0.6.0 · 3D modelleme etkileşimleri

1. **Dönüşüm eksenleri.** Viewport'ta Local nesneyi, Scene sahneyi, View kamera düzlemini izler. Seyrek mesh konum düzeltmeleri mevcut Edit Poly komutundan geçer.
2. **Toolbars.** Modeling çalışma alanının mevcut araç çubuğuna Material Settings, Render Settings ve Start Render eklenir. Settings → Toolbars → 3D Modeling Toolbar, bu satırdaki komutları ekler, kaldırır, sıralar ve varsayılanlarına döndürür. Özel araç çubukları panel dock alanının dışındaki dört ekran kenarına yerleştirilir. Her iki çubuk mevcut çalışma alanı ve çıktı komutlarını kullanır.
3. **İmleçler.** Eylem, yakalanan hedef ve düzenleme evresi imleci belirler. Viewport ayarlarında hedef vurgusu, snap işaretleri, imleç boyutu ve nişangâh düzenlenir.
4. **Quick Appearance.** Edit Mesh kontrolü seçimin yanında görünür. Settings → Mesh Quick Appearance sekmesinde bileşen türü başına komutlar ve sıraları kaydedilir. Etkin araç sayısal önizleme denetimlerini aynı kaynaktan gösterir.
5. **Ring / Loop.** Edge modunda Shift ile ikinci kenara gidilir. Quad'ın karşı kenarı Ring, aynı döngüdeki kenar Loop yolunu önizler. Tıklama önizlenen yolu seçer.
6. **Soft Selection.** 2D ile ortak Falloff, Pinch, Bubble ve eğri kontrolleri kullanılır. 3D uzaklığı nesne uzayında ölçülür ve sahne biriminde gösterilir. Seçime bağlı köşelere ağırlıklı Move, Rotate ve Scale uygulanır.
7. **Bileşen dönüşümü.** Face → Edge → Vertex geçişinde bağlı bileşenler kararlı kimliklerle seçilir. Mod düğmeleri ve 1–5 aynı geçişi kullanır.
8. **Chamfer / Fillet.** Select aracındayken seçili uygun kenar üzerine başlanır. ⌘ + sürükleme Chamfer, Shift + sürükleme Fillet önizlemesini açar.
9. **Connect Edges.** Edge modunda Shift+C uygun kenar seçimi için aracı açar.
10. **Kenar araçlarının değerleri.** Connect bağlantı adedi, Chamfer genişliği ve Fillet yarıçapı/segmenti sayısal olarak ayarlanır. Etkin kenar önizlemesinde tekerlek veya yukarı/aşağı okları ilgili değeri günceller.
11. **Selection Shortcuts.** Settings → Shortcuts içindeki liste tuşları ve komutun sahip olduğu bileşen bağlamını gösterir. Pointer hareketleri ve klavye komutları etkin araç ve seçimle çözümlenir.
12. **Face Extrude / Bevel.** Shift + sürükleme normal yönündeki mesafeyi, ⌘ + sürükleme Bevel yüksekliğini belirler. Bevel'in ikinci fare hareketi yeni üst yüzü ölçekler, tıklama uygular. Quick Appearance ve Inspector aynı önizleme değerlerini düzenler.
13. **Inspector başlığı.** Edit Mesh ve Edit material nesnenin sağ tık menüsünden açılır.
14. **Sayısal sınırlar.** Subdivision Levels ve Render Levels 0–4 tam sayı, crease 0–10 aralığını kullanır. Render Levels alt sınırı viewport seviyesidir. Mirror, XForm ve render sayıları kaynak doğrulama sınırlarını takip eder. Alan, oklar, scrub ve sağ tık slider'ı aynı aralığı kullanır.
15. **Uyarılar.** Modelleme uyarı bandı 5 saniyede veya × ile kapanır. Kaynak ve işlem durumu kendi kontrollerinden yönetilir.

3D Teknik El Kitabı v1 §4 (s. 11–15), §7 (s. 24–29) ve §22–23 (s. 84–89)
ile 3D Model Edit ve Modifier Teknik El Kitabı v1 §3–9 (s. 5–11), E01,
E03, P01, P02 ve M16 kartları kullanıldı. Kaynak konumları metre, dönüş
açıları mevcut derece sözleşmesiyle çalışır. Connect için kenar üzerinde
eşit aralık, Bevel için normal boyunca yükseklik ve yeni yüzün merkezine
göre ölçek uygulanır. Araç ve önizleme kabulü
[Modeling Inspector teknik ekinde](../../src/lib/model3d/modeling/inspector/README.md) izlenir.

Viewport tercihleri, araç çubuğu ve kısayol kapsamları yerel editör
durumudur. Mesh düzenlemeleri özel taslakta Undo/Redo ve Apply/Cancel
akışına bağlıdır. Var olan Edit Poly işlemlerinin kaynak doğrulaması güncel
değerleri portable yeniden açma ve preview/export sırasında uygular.
Timeline, Wire Parameters ve State Machine için seçime bağlı viewport
kontrolleri kaynak kanalı oluşturmaz. QuickJS SceneAPI ve MCP, kendi
mevcut modelleme komutlarının doğrulamasını kullanır.

Ring ve Loop düzenli quad bağlantısında tekil bir yol gerektirir. Soft
Selection aynı bağlı parça içinde nesne-yerel Öklid uzaklığını ölçer. Sahneye
uygulanan konumlar kaydedilir. Connect dışbükey düzlemsel quad'larda 1–8
eşit aralıklı kesim üretir. Chamfer ve Fillet kapalı dışbükey ağdaki keskin,
köşe paylaşmayan iç kenarları işler. Fillet 2–8 segment kullanır. İki
aşamalı Bevel tek bir düzlemsel dışbükey yüzü işler. İçe aktarılan bir
modelde Local ile hizalanmayan tek eksenli Scale, kaynak TRS biçimine
uygun olarak orantılı ölçek uygular.

4 Aralık 2026 kabulü, `codex/editor-v0.6.0` çalışma kopyasında
`efa230c2` tabanı üzerinden yapıldı. Vitest'te 5.618, masaüstü proje
deposunda 8 test geçti. MCP derlemesi ve Next üretim derlemesini içeren
macOS arm64 paketlemesi tamamlandı. 1440×900 paketli masaüstü testinde
eksen seçici, araç çubuğu düzenleme ve dock, imleç boyutu tercihi, Quick
Appearance, Face → Edge → Vertex, gizmo üzerinden iki aşamalı Bevel,
Selection Shortcuts ve Subdivision giriş/slider sınırları doğrulandı.
Paketli modelleme regresyonunda Shift ile karşı kenarın Ring önizlemesi,
Shift+C ile Connect, iki bağlantının 16 köşe / 28 kenar / 14 yüz sonucu ve
ok tuşuyla tek bağlantıya dönüş doğrulandı. Ayrıca Cancel, Undo/Redo, iki
UV kanalını koruyan GLB çıktısı ve 3D bileşik görüntü kontrolleri geçti.
Ayarlar penceresi 1440×900, 1280×800 ve 820×560 boyutlarında, 2D Graphics,
3D Modeling, UV, Texture Edit ve Render bağlamlarında doğrulandı.

Yerleşik Modeling araç çubuğu güncellemesinde 5.619 Vitest testi, MCP
derlemesi ve arm64 paketleme geçti. Paketli uygulamada varsayılan düğmeler,
komut ekleme, kaldırma, sıralama ve sıfırlama, Material ve Render ayar
panelleri, tamamlanan render işi, özel çubuğun dock edilmesi ve 820×560
boyutunda araç çubuğunun taşmadan çalışması doğrulandı.

Mıknatıs düğmesi ve Tools → 3D Snap Settings, etkin viewport'un Snap
ayarlarını ilk kullanımda ayrı masaüstü penceresinde açar. Object Array,
Line Clone ve Object Mirror aynı pencere davranışını kullanır. Dock panel
komutu Snap ayarlarını veya açık nesne aracı önizlemesini taşır. Sonraki
açılışlar kayıtlı dock konumunu kullanır. Snap paneli ve Settings → Snap &
Grid, viewport sekmesi kapalıyken de aynı sahneye ve bölmeye ait yerel
tercihleri günceller.

Nesne aracı formları dock veya pencere belgesinde doğrudan render edilir.
Geçici değerler ve önizleme sahne çalışma alanındaki araç oturumuna aittir.
4 Aralık 2026 masaüstü kabulünde Snap penceresi, klavyeyle dock, Snap
sekmesini viewport yaprağına fareyle taşıma, viewport gövdesi kapalıyken
ayar düzenleme, native Array metin girişi ve dock sonrası değer kontrolü
geçti. Mesh Quick Appearance ayrı sekmede klavyeyle açıldı. 5.620 Vitest
testi, 8 proje deposu testi, MCP ve arm64 paket derlemeleri tamamlandı.
Geniş masaüstü modelleme testi, native Mirror ve Line Clone akışlarını,
Array sınırlarını, Undo/Redo ve GLB çıktısını da doğruladı.

3D Snap paneli ve Settings → Snap & Grid, Move, Rotate, Scale ve Options
sekmelerini paylaşır. Move; sahne orijini, görünür native geometri ve
çalışma düzlemi grid hedeflerini açıp kapatır. Rotate ve Scale mevcut
gizmo çözümleyicileri için hazır adımları ve sayısal değerleri sunar.
Options'ta viewport grid görünürlüğü bölmeye, snap işaretleri 3D görünüm
profiline aittir. Snap grid adımı bölmeye özeldir. Görsel gridin temel
aralığı ve bölüntüleri mevcut sahne taslağı üzerinden uygulanır.

4 Aralık 2026 Snap kabulünde ayrı pencerenin dört sekmesi, klavye odağı,
sahne orijini tercihi, Move hedeflerinin temizlenmesi, dönüşüm hazır
adımları, grid görünürlüğü ve Snap & Grid ayarlarına yönlendirme doğrulandı.
37 cm snap adımı görünür grid aralığını değiştirmedi. 5.624 Vitest testi,
8 proje deposu testi, MCP ve macOS arm64 derlemeleri geçti.
