# Chorono — kalan üretim araçları, hareket ve yüzey etkileşimi

**28 Kasım üretim önceliği:** Kullanıcı D2 deforme yüzeye UV bağlı dinamik ayak
izini [v0.8.0 G8-D2](plans/v0.8.0-master-plan.md#31-d2--deforme-yüzeyde-uvye-bağlı-dinamik-ayak-izi)
hedefine erteledi. Teknik ayrıntılar daha sonra eklenecek. D3 fiziksel çökme
ayrı açık kapsamdır.

**5 Aralık ortak simülasyon kararı.** [v0.6.0 Simulation Studio yapım planı](plans/v0.6.0-simulation-studio-build-plan.md)
üç Simulation ekranını, ortak Bake akışını ve ileri fizik ailelerini v0.6.0
dalına alır. Önce mevcut 3D parçacık Bake ve Render’a bağlanır. F1/D1/W1/Z1
kanıtları mevcut profillerini korur. D2/D3 ve ileri corrective/full-body kendi
kabul kapsamlarında ilerler.

28 Kasım 2026 · Kullanıcının sprite/skin, yüzey izi, Texture ve Video editörü
kararlarına göre güncellenmiş **geliştirme planı**. Aşağıdaki yeni teslimler
için durum aşağıda ayrılmıştır. Mevcut uygulama kaydı
[Mesh2D skin](mesh-skin2d.md), kart/kamera kabulü [2.5D](depth25d.md).
Bu belge sürüm tarihi atamaz, v0.6.0 release kapsamını geriye dönük değiştirmez.

**Uygulama kaydı — 28 Kasım:** Texture View/Mode, yeni tuval, katmanlı
çizim/maske, kaynak kaydet/aç ve T2 sabit-grid sprite authoring uygulandı.
[Destek profili ve kabul](image-editor.md). T1'in bağımsız araçları ve T2'nin
3D UV/material yüzey fırçası ayrı kabul adımlarıyla ilerler.

**Oturum ayrımı — 28 Kasım:** Bu oturum `codex/editor-v0.6.1` tabanından
`codex/editor-v0.6.2` çalışma dalına devam eder. Materyalden Edit Texture,
Base Color/UV kılavuzu/canlı 3D sonuç ve iki kapılı GLB ile kaynak ayırma kabulü
v0.6.0 üzerindeki diğer oturuma aittir. Diğer oturum bu dalın değişikliklerini
kendi entegrasyonuna alır; burada karşılıklı merge veya ikinci UV/boyama motoru
kurulmaz. [Devralma sınırları](image-editor.md#paralel-çalışma-ve-devralma--28-kasım-2026).

**v0.6.2 seçimi — 28 Kasım:** Bu oturum önce bağımsız Texture Mode'un dikdörtgen
seçim, seçili raster piksel taşıma/kopyalama/silme ve tek işlem Undo akışını
ilerletir. Video Editor sonraki bağımsız teslim olarak bekler. Kaynak şeması
yeni piksel işlemiyle v2'ye yükselir; eski v1 okuma korunur.

**Hareket ve yüzey teslimleri — 28 Kasım:** `codex/editor-v0.6.2` sırası **F1 ayak teması → D1
dinamik ayak izi → W1 otomatik saç/rüzgâr → Z1 vertex Z** olarak değişti.
F1'in açık duruş işaretli planar ilk profili ve D1 coverage maskesi teslim edildi.
W1 planar kemik/skin rüzgâr profili ve Z1'in dokulu XYZ yüzey profili de uygulandı.
Z1 native görsel ve birleşik kabulü `1a3b702b` kaynak commit'inde geçti:
614 dosya / 4383 test, TypeScript, MCP/Next ve sibling compatibility.
D2 deforme UV izi ve D3 fiziksel çökme ayrı geliştirmeler
olarak kalır. [Kaynak ve kabul profili](contact-motion2d.md).

**v0.6.0 çalışma ağacı:** D2'nin düz Mesh2D için zamanlı UV maskesi profili
[Mesh2D dinamik yüzey maskesi](mesh-skin2d.md#mesh2d-dinamik-yüzey-maskesi) kaydında açıklanır.

**Bağımsız Texture Mode.** `codex/editor-v0.6.2` tabanından açılan Texture
çalışma ağacında pano (katman/kare/belge) ve seçili piksel dönüşümlerinin
ardından Lasso, Magic Wand ve Flood Fill uygulandı. Lasso örnekleme, 2D
kompozisyon seçimiyle ortak kullanılır.
[Texture Mode kullanım ve kabulü](image-editor.md#v062-seçili-piksel-düzenleme-profili).

## TODO — Kompozisyon siluet maskeleri

- [ ] Quick Appearance'ın **Masks** ve Properties'in **Use text as mask for…**
  kontrollerini sonraki maske geliştirmesinde doğrula ve yeniden aç.
  v0.6.0'da bu panellerden kompozisyon maskesi düzenleme kapalı.
  Kaydedilmiş sahneler mevcut `layer.masks` verisini kullanarak açılır ve çizilir.
- [ ] Basic Shape, text, kapalı spline, Mesh2D ve görsel kaynaklarıyla
  Add, Subtract, Intersect ve birden fazla maskenin sıra davranışını doğrula.
  Hareket eden ve iç içe gruplardaki kaynaklar için Invert, Feather ve
  Opacity kontrollerini aynı fixture ile önizleme ve raster çıktısında karşılaştır.
- [ ] Maskeyi ekleme, düzenleme ve kaldırma için Undo/Redo'yu, maskeli sahnenin
  kaydedilip yeniden açılmasını ve maske kaynağı silindiğindeki davranışı test et.

## 1. Düzeltilmiş kapsam

- Sprite/frame switching ile baş açısı, göz/ağız/kaş, yanak ve önceden çizilmiş
  saç/kıyafet hareketleri üretilebilir. Skin ile esnetme ve elle anahtarlanan
  bükülme de mevcuttur. Bu hareketleri genel olarak **yazılım eksiği sayma**.
- Karakter çizimleri, sprite kareleri, mesh/topoloji, ağırlıklar ve pozların
  hazırlanması **üretim işidir**. Yeni Texture/Sprite editörü bunları uygulamanın
  içinde hazırlamayı sağlar; mevcut sprite oynatmayı yeniden icat etmez.
- Corrective/poz editörü, gelişmiş yüz rig'i ve pose-driven otomasyon isteğe
  bağlı ileri authoring araçlarıdır. İki hikâyenin sprite/skin yöntemiyle
  üretilebilmesi bunların tamamlanmasına bağlanmaz. Mevcut IK tekrar yazılmaz.
- Gerçek geliştirme açıkları: otomatik saç/rüzgâr tepkisi; vertex bazında Z ve
  bükülme; ayak teması; temasla oluşan kalıcı yüzey izi ve bağlı deformasyon;
  katmanlı Texture/Image/Sprite authoring; somut Video Editor çalışma alanı.
- Mevcut cloth/liquid/particle işleri kendi kabul kayıtlarıyla değerlendirilir.
  Ağırlıklı skin fiziksel sertlik değildir; sprite savrulması da otomatik
  dinamik solver kabulü sayılmaz. Genel fluid/cloth'u tekrar kurmak bu planın işi değildir.

## 2. Mevcut temeller ve doğru ayrımlar

Bu checkout'ta doğrulanan girişler:

| Dayanak | Yeniden kullanılacak davranış | Tamamlanmış sayılmayacak ek yetenek |
| --- | --- | --- |
| `src/lib/frameSequence/frameMath.ts`, `spriteGrid.ts`, FrameSequenceDefinition/Renderer, SpriteSheetImportModal | Sprite-sheet import, sabit grid/FPS, deterministik kare seçimi | Katmanlı sprite çizim editörü, değişken kare süresi veya düzensiz atlas authoring |
| `src/lib/mesh2d/skin2d/` | Inverse bind, dört kemik etkisi, envelope, weight paint ve planar skin | Otomatik saç/rüzgâr, temas kilidi, uzaysal skin/deformasyon |
| `src/lib/depth25d/`, `src/lib/render/depth25d/` | Katman Z, X/Y kart eğimi, perspektif kamera, görünüm/çıktı ayrımı | Kartın kendi vertex'lerinde Z bükülmesi |
| `src/lib/types/mask.ts`, `src/lib/mask/MaskRenderer.ts` | Siluet tabanlı add/subtract/intersect, feather/opacity ve yönetilen scratch | UV üstünde kalıcı contact paint veya materyal alanı |
| `src/lib/mesh2d/Mesh2DTextureMapping.ts` | Rest UV ve texture placement'ın deformasyon pozisyonundan ayrılması | Çok kanallı dinamik maske alanı, temas birikimi, maske kaynaklı çökme |
| `src/lib/model3d/material/pbrSurface.ts` | PBR yüzey seçenekleri ve alpha mask/blend | `alphaMode:mask` temasla yazılan doku değildir; renk/kir/ıslaklık alanı veya deformasyon üretmez |
| `src/lib/bake/BakeService.ts`, asset/media/render sahipleri | Job, iptal/stale/apply, yönetilen kaynaklar, medya saati ve çıktı | Yeni veri türlerinin adapter/format/kabulü |

[UV planı](plans/uv-channel-texture-plan.md) UV setleri, slotlar, katmanlı boyama
ve maskeleri; [3D4/Q2](plans/model-production-quality-plan.md) doku belge/katman/
maske ve bake'i zaten hedefliyor. [Animation AN5](animation-roadmap.md) ile
[Render](render-mode-roadmap.md) Video/Sequencer'ı içeriyor. Bunlar aşağıdaki
uçtan uca teslimlere bağlanır; aynı özellik için ikinci motor yapılmaz.
Planlardaki başka branch/WORKFLOW yolları uygulamaya başlamadan yeniden doğrulanır;
bu checkout'ta olmayan dosya veya kabul başka sürümden varmış gibi kullanılmaz.

### Ayak izi: maske, materyal ve deformasyon

Bir ayak izi ayrı çizim/decal ile de gösterilebilir. Materyal kullanmak yanlış
bir yöntem değildir. İstenen otomatik etkileşim için **dinamik yüzey boyama**
eklenir: maske izin *nerede/ne kadar* olduğunu, materyal ise *nasıl göründüğünü*
belirler. Maske çoğunlukla çalışma anında güncellenen bir texture/field'dır;
texture veya materyalin alternatifi değildir. Tekrarlanan statik zemin dokusu,
temasla yeni iz biriktiren sistem sayılmaz.

Üç ayrı çıktı korunur:

1. **Görünüm:** Kir/renk/ıslaklık/pürüzlülük değişimi. Maske albedo, roughness
   veya uygun 2D çizim katmanlarını karıştırır; zeminin alpha'sını kesmek şart değildir.
2. **Yüzey detayı:** Normal/bump ya da height'tan türetilen ışık tepkisi.
   Mesh silueti ve collider tek başına bundan değişmez.
3. **Gerçek çökme:** Sınırlandırılmış konum/displacement hesabı vertex'leri
   değiştirir. Normal/bounds/picking ve gerektiğinde collision adapter'ı da
   güncellenir. Maske bu hesabın girdisidir; kendi başına solver değildir.

Maske ile bükülmeyi **sınırlamak** (deformasyon etki ağırlığı), bükülen yüzeyde
maskeyi **taşımak** (UV'ye bağlı görünüm) ve maske ile bükülmeyi **sürmek**
(height/kuvvet girdisi) ayrı, açıkça seçilen bağlardır. Photoshop katman maskesi,
kompozisyon siluet maskesi, PBR alpha-cutout ve dinamik yüzey alanı aynı şemaya
zorlanmaz; uygun compositor/asset/numeric hesapları sözleşmelerle paylaşılır.

## 3. Çalışma alanları ve kaynak sahipliği

**Texture / Image / Sprite Editor:** boş tuval veya mevcut görsel/doku kaynağını
açar; serbest çizim, katman, maske ve sprite kareleri üretir. Assets/Project
Browser üzerinden, 2D/3D/Game tüketicisinden `Edit Source` ile erişilebilir.
3D UV görünümü aynı doku belgesinin yüzeye bağlı girişidir; ikinci paint motoru değildir.

**Video Editor / Sequencer:** kaynak medya, image sequence, sprite veya Chorono
shot/clip referanslarını kurgular. Kendi düzenleme sayfası vardır; 2D medya
kurgusu için 3D modele girme zorunluluğu yoktur. 3D Render bu ortak sequencer'ın
bir tüketicisi/girişidir. Bu karar yeni bir dördüncü ana mod veya Game engine açmaz.
Önceki yalnız 3D Render içine bağlayan navigasyon kısıtı bu planla genişletilir.

Doku belgesi, sprite klibi ve video sekansı farklı kaynak türleridir. Scene'ler
bunları kalıcı ID/revizyonla referanslar. Shared/Make Unique/Duplicate açık
olur. Bir zeminin izi aynı materyali kullanan bütün nesnelere kendiliğinden
bulaşmaz; varsayılan etkileşim durumu alıcı nesne örneğine aittir. Paylaşılan
texture kaynağını boyamak ise kullanıcıya görünen ayrı kaynak düzenlemesidir.

## 4. Teslim sırası, bağımlılıklar ve kabul

Bu sıra yeni çalışmanın varsayılan sırasıdır. Mevcut bir temelin başka sürümde
kabul edildiği doğrulanırsa yeniden yazılmadan adapter/kabul adımına geçilir.
Video kolu T0'dan sonra bağımsız yürüyebilir; dinamik fizik bitene kadar beklemez.

| Sıra | Teslim | Önkoşul | Zorunlu kabul örneği |
| --- | --- | --- | --- |
| **T0** | Ortak belge/asset/zaman ve mevcut kod envanteri | Mevcut proje/asset/history/çıktı sahipleri | Eski sahne açılır; yeni belge kaynakları bağımsız kaydedilir; capability ve kaynak revizyonu açık |
| **T1** | Texture/Image editörü: serbest çizim, katman ve maske | T0 | Boş tuvalde çiz, maskele, katman taşı, tek stroke Undo; kaydet/aç ve PNG aynı |
| **T2** | Sprite authoring ve UV/material bağı | T1 + mevcut frameSequence/UV adapter'ları | Aynı başın ön/üç çeyrek/yan karelerini oluştur, onion skin ile düzenle, sprite-sheet üret ve mevcut sahnede oynat |
| **V1 → V2** | Video Editor sayfası; kurgu ve maske/efekt/çıktı | T0; katmanlı görsel düzenleme için T1/T2 | İki video + sprite/animasyon + ses kurgula; kes/trim/geçiş ve rastgele seek; gerçek video çıktı |
| **F1** | Ayak teması ve sınırlı pelvis/erişim koordinasyonu | Mevcut IK + ilk surface query adapter'ı | Düz zemin ve hareketli taş üstünde foot plant/lock/release; kayma ve erişim hataları ölçülür |
| **D1** | 2D/2.5D alıcı yüzeyde dinamik maske/kalıcı iz | T1/T2 kaynak/maske bağı + F1 contact olayları | Ada yürür; her basış bir iz, ayak havadayken iz yok; geri sarma/kaydet/aç/çıktı aynı |
| **W1** | Otomatik saç/dal/çim zinciri ve rüzgâr | Mevcut skin + desteklenen collider/field adapter'ları | Baş döner/durur, saç kökü sabit kalır; uçlar gecikir/sönümlenir; rüzgârda çiçek/çim farklı esneklik gösterir |
| **Z1** | Sabit topolojide vertex bazında Z, Bend/Twist | Mevcut mesh topology/UV/skin + perspektif backend | Kol kameraya uzanır, sap derinliğe bükülür; UV, seçim ve örtüşme doğru; flat viewport'ta Z düzenleme kilitli |
| **D2** | Deforme 2.5D/3D mesh UV'sinde maske ve malzeme tepkisi | D1 + Z1; gerçek 3D hedef için kendi UV/skin/material adapter'ı | Bükülen zeminde iz yüzeyde kalır; UV seam/ayna/overlap ve Make Unique kontrol edilir |
| **D3** | Maskeden gerçek yüzey deformasyonu ve nesne etkileşimi | D2 + desteklenen geometry/collision backend'i | Yumuşak zeminde çukur; sonraki ayak/cisim güncel yüzeyi örnekler; sert zeminde geometri çökmez |
| **A1** | Birleşik üretim, export ve sürüm kabulü | Kullanılan bütün teslimler | Sprite+skin karakter, dinamik saç, ayak izi ve video kurgu; portable, cold cache, random seek ve final render |

### T0 — ortak temeller

- Her yeni kaynak için versioned belge, asset manifest'i, dependency/revision
  ve owner sözleşmesi; ortalama sahne JSON/Undo içinde yoğun piksel/kare buffer'ı yok.
- Tuval pikseli, UV (boyutsuz), 2D/2.5D local px ve 3D model metre uzayları
  açık adapter'larla dönüştürülür. Legacy 2D Transform'a z eklenmez.
- Medya zamanı: source trim/in-out, proje zamanı, FPS/timebase ve oynatma hızı
  ayrı. Mevcut frameSequence/video saat yardımcıları ve native decoder/export
  girişleri okunur; aynı kare seçimi için ikinci formül yazılmaz.
- Doku rengi/sRGB ile mask/height/roughness veri kanalları ayrılır. Alpha,
  premultiplication ve desteklenen renk/precision profilleri açık tanımlanır.
- UI/native MCP aynı doğrulama, command/Undo ve job/apply/cancel yoluna bağlanır.
  Aşağıdaki veri isimleri tasarım kavramıdır; henüz yeni public API değildir.

### T1 — Texture/Image editörü

- Gerçek düzenleme sayfası: tuval, pan/zoom, araçlar, renk/fırça ayarları,
  Layers paneli, maske thumbnail'i ve görünür seçili kaynak/revizyon.
- Fırça, silgi, renk/dolgu, seçili alan ve taşıma/ölçek/dönme; boyut, sertlik,
  opacity/flow; basınç destekliyse açık capability. İlk set çalışan küçük bir
  üretim akışı olur; Photoshop'un bütün araçları veya PSD eşdeğerliği vaat edilmez.
- Raster katman ekle/sil/yeniden adlandır/sırala/grupla; görünürlük/kilit/opacity,
  desteklenen blend ve transform. Görsel içe aktar; orijinal asset'i koru.
- Her katmanda tahribatsız boyanabilir maske; maskeyi göster/gizle, ters çevir,
  feather ve katmana bağla/ayır. Aktif hedefin görsel mi maske mi olduğu görünür.
- Stroke tek Undo, Escape iptal. Değişen tile/delta veya sürümlü asset ile history
  bütçesi; her pointer hareketinde tam çözünürlük sahne snapshot'ı yok.
- Katmanlı yerel belge/portable; düz PNG/WebP export. Ortak belge compositor'ı
  tuval, doku önizlemesi ve export'ta aynı sonucu verir. PSD import/export ayrı kapsam.

### T2 — Sprite ve UV bağı

- Aynı tuvalde kare/cel şeridi, kare ekle/kopyala/sil/sırala, önceki/sonraki
  kareyi onion skin gösterme, katman/maskelerle kare çizimi; play/stop ve FPS.
- Pivot/registration ve tuval boyutu sabit tutulur; baş/yüz/parça çizimleri
  kare değiştirirken sıçramaz. Sprite, skin ve mevcut parameter/Timeline bağları
  birlikte kullanılabilir; otomatik kafa hacmi üretildiği iddia edilmez.
- İlk export mevcut runtime'ın **sabit grid + sabit FPS** sprite-sheet/image
  sequence profilidir. Değişken kare süreleri veya düzensiz atlas gerekiyorsa
  sürümlü frame-rect/zaman adapter'ı ve ayrı Player/SDK kabulü yapılır.
- Doku belgesi revizyonu texture asset/view ve material slotlarına bağlanır;
  2D/3D alıcılar kopyalanmış bitmap yerine kaynak referansı kullanabilir.
- 3D UV'de brush hit deforme geometri üstünde bulunur, face/corner UV'ye çevrilir;
  seam boyunca yazım tek stroke/Undo'dur. UV1 gibi ayrı maske kanalı seçilebilir;
  temel UV0 sessizce değiştirilmez. İlk 2D/3D destek profilleri ayrı açıklanır.

### V1/V2 — Video Editor

**Ortak efekt akışı:** [v0.7.0 FX0–FX8](plans/v0.7.0-effects-flow-plan.md),
2D ile Video için aynı stack/typed graph/kernel ve kitap rehberli matematik
sözleşmesini sağlar. V1 gerekli temel alt kümeyi tüketir; üç fazın 78 kartı
v0.7.0 birleşik kabulünde tamamlanır.

**28 Kasım sürüm kararı:** V1/V2, [v0.7.0 ana planına](plans/v0.7.0-master-plan.md)
bağlandı. Güncel kapsam V1 temel mask/efekt/başlık/geçiş ve ses kontrollerini
içerir; V2 gelişmiş kurgu/kompozisyonu tamamlar. Her ikisi v0.7.0 hedefidir.
Aşağıdaki ilk ayrımın aşama eşlemesi için v0.7.0 planı esas alınır.

- V1 gerçek sayfa: Media bin, preview monitor, çoklu video/image ve ses track'i,
  transport/zaman cetveli, waveform/thumbnail, inspector ve export girişi.
- Import/ref, klibi yerleştir/taşı, split/cut/trim, in/out, duplicate, snap,
  track lock/mute ve ses unlink/relink. Ripple davranışı ayrı açık seçenek.
  Kurgu source videoyu veya kaynak 2D/3D animasyonu tahrip etmez.
- Kaynak/proje zamanı eşlemesi, source FPS/PTS ve VFR, rate değişimi, audio sync,
  proxy/original değişimi ve frame-accurate seek; yalnız HTML video play/stop
  kontrolü Video Editor teslimi sayılmaz.
- V2: görüntü transformu/crop/opacity, kısa dissolve/crossfade, ses fade/level,
  desteklenen temel renk/efekt ve başlık/altyazı; klip/track maskesi ve maskenin
  zamanla değişmesi. Serbest maskenin resmi T1'de düzenlenebilir; sequencer
  bunun kaynak referansı ve zamanlamasını yönetir. Video karesi üstüne serbest
  çizim/manuel maskeleme ayrı overlay/cel katmanında, açık süreyle saklanır;
  kaynak video korunur. Otomatik tracking/AI rotoscoping bu ilk teslimin şartı değildir.
- 2D kompozisyon, sprite ve 3D shot kaynaklarına Edit Source/dönüş akışı;
  source değişikliği review/stale tanısı verir. Aynı Timeline'ı video diye
  yeniden adlandırmak, native kurgu davranışlarının yerine geçmez.
- İptal edilebilir proxy/render/export işleri, yönetilen decoder/frame/audio
  cache. Proje/sequence portable; desteklenen mevcut codec/encoder profilleriyle
  gerçek video export. Preview ile finalde aynı trim/geçiş/mask/sample zamanı.

### F1 — ayak teması

- Mevcut two-bone IK/FK ve limitleri genişlet: her ayak için plant/hold/release
  aralıkları, sole/pivot yönü ve alıcı yüzey. İlk güvenilir giriş explicit
  Timeline/contact işaretidir; otomatik algılama ayrı capability'dir. Sprite-only
  yürüyüşte ayrı ayak locator/contact track kullanılabilir; piksel resme gizlice
  kemik/IK eklenmez. Fiziksel foot lock yalnız desteklenen rig/placement adapter'ında
  çözülür; sprite karelerini otomatik yeniden çizme vaadi verilmez.
- İlk surface sorgusu gerçek tüketici olan ayak/zemin için kurulur: hedef ID,
  evaluated konum/normal, desteklenen local bağ ve zaman. 2D kontur, 2.5D
  üçgen ve gerçek 3D ray/mesh adapter'ları aynı uzaymış gibi cast edilmez.
- Plant ankrajı alıcı yüzeye göre saklanır. Hareketli/deforme taşla birlikte
  güncellenir; eski dünya noktasında kilitlenip taşın içinden geçmez.
- Erişim hatası tanısı, ayak açısı/heel-toe geçişi ve sınırlı pelvis telafisi;
  ağırlık/IK geçişinde sıçrama yok. Bu dilim genel full-body optimizer değildir.
- Contact enter/stay/exit ve foot/step kimlikleri D1'e giriş olur. Havada ve
  kaymadan sabit duran ayakta her render yeni bir ayak izi üretmez.

### D1/D2 — dinamik maske ve kalıcı yüzey izi

- Ayak/taban veya seçilen başka nesne **iz yazıcı**, zemin/mesh **alıcı yüzey**
  olarak açık seçilir. Brush şekli T1'de çizilmiş alpha/sprite veya doğrulanmış
  footprint alanı olabilir. Geçmiş damgalar kaynak brush revizyonuna bağlanır.
- Temas noktası ve footprint, evaluated yüzeyden local/face-barycentric/UV
  uzayına dönüştürülür. Bir UV noktası bulmak yeterli değildir: tabanın yönü,
  alanı, dünya ölçüsü, texel density ve seam geçişi hesaba katılır.
- Coverage/kir, wetness ve height ayrı anlam/kanallardır. İlk D1 coverage ile
  zemin/iz görünümünü karıştırır; D2 desteklenen roughness/normal/height
  slotlarını genişletir. Her 2D backend PBR destekliyor gibi sunulmaz.
- Stamp, kalıcı birikim, isterse fade/kuruma, erase/reset ve sürümlü maske
  katmanları. Ayak beklerken tek stamp; sürüklenme seçildiyse aralıklı sürekli
  iz, kuvvet girdisi varsa açık kaynaktan şiddet. Maskeden basınç tahmin edilmez.
- UV'ye bağlı iz sabit topolojide skin/Bend/Twist ile taşınır; yeni temas güncel
  deforme mesh'te bulunur. Maske etkisini source/rest veya evaluated uzayda
  hesaplama seçimi açık olur; deformasyonla UV her kare yeniden projekte edilmez.
- UV seam/padding, aynalı ve üst üste adalar test edilir. Overlap'ta izin başka
  yerde tekrarlanması varsayılan olarak kabul edilmez: tanı + ayrı atlas/kanal
  veya açık paylaşımlı boyama seçimi. UV/topoloji değişiminde stale/reproject
  veya transfer gerekir; sessiz rastgele yeniden bağlama yapılmaz.
- Dünya/ekran uzayındaki geçici decal ile kalıcı UV alanı farklı saklanır.
  D2'de sadece projeksiyon decal'i eklemek deforme yüzeye bağlanma kabulü değildir.

### W1 — otomatik ikincil hareket

- Saç/dal/çim zincirleri: sabit/hareketli kök, segment açısı/uzunluğu, esneklik,
  damping, uç gecikmesi, bend limit ve farklılaştırılabilir wind/gust girdisi.
- Kök mevcut rig/skin/attachment'tan gelir. Hesaplanan poz authored key'leri
  ezmez; mevcut driver/override sahipliği üzerinden değerlendirilir.
- Desteklenen kafa/gövde/zemin collider'ları; planar çarpışma ile uzaysal
  çarpışma açık profillerdir. Z1 sonrası uzaysal salınım adapter'ı eklenir.
- Sabit tick, kararlı parametreler/seed, checkpoint/bake ve aynı zamanda aynı
  sonuç. Başı durdurunca salınım söner; kamera hareketi sahte rüzgâr üretmez.
- Islaklık görüntüsü D2 materyal tepkisidir. Islaklığın kütle/sertliği fiziksel
  değiştirmesi ayrıca kabul edilen tek yönlü bir alan→solver bağı ister.

### Z1 — vertex bazında derinlik

- Sabit bağlantı/vertex ID ve UV korunur; XYZ konum payload'ı eski XY'den ayrı,
  versioned adapter'la tanımlanır. Eksik Z'nin legacy karşılığı sıfırdır.
- Planar skin sonrasında açık bir uzaysal Bend/Twist/displacement aşaması;
  sırası ve rest kaynağı kaydedilir. Mutlak bake pozlarına tekrar skin uygulanmaz.
- Doğrudan üçgen XYZ/UV çizimi ve perspektif enterpolasyonu; eski kartın bütününü
  döndürmekle ikame edilmez. Normal/tangent, near clip, bounds ve ray picking
  deforme geometriyi izler. Flat inspection Z'yi korur ve düzenlemeyi kilitler.
- Gerçek 3D skin/rig kaynakları kendi 3D4 adapter'ında kalır. Bu çalışma tüm
  2D Transform'ları 3D yapmaz; eski Canvas2D ve 3D workspace davranışı korunur.

### D3 — gerçek deformasyon ve etkileşim

- Yumuşak zemin için mask/height alanından sınırlandırılmış çökme, deformasyon
  etki maskesi, etki yarıçapı/limit ve isteğe bağlı toparlanma; rest ile evaluated
  konumlar ayrı. Sert yüzey profili geometriyi çökertmez.
- UV/bump/normal yalnız görünüm tepkisidir. Gerçek çökmede normals/tangents,
  bounds/picking ve desteklenen collider/refit güncellenir. Collision'ın source
  mu evaluated geometri mi kullandığı görünür capability'dir.
- İlk etkileşim one-way: ayak/cisim alanı yazar, alıcı görünüm/deformasyon üretir.
  Yalnız desteklenen sonraki sorgular güncel yüzeyi okur. Aynı tick'te karşılıklı
  fizik kuvveti, sıvı-kumaş coupling, FEM, remesh/yırtılma veya sınırsız hasar
  bu dar teslimin tamamlanmış özelliği sayılmaz.
- Yağmur/ıslaklık, sürtünme izi, cisim baskısı ve benzeri yazıcılar aynı yüzey
  kontratına ayrı adapter olabilir; her biri için gerçek contact/field girdisi
  ve ayrı kabul gerekir. Her nesnenin otomatik her nesneyle etkileşmesi yoktur.

## 5. Kalıcılık, deterministik oynatma ve kaynak bütçesi

- T1 kaynak katman maskesi ile D1 simülasyon maskesi ayrı writer/lifecycle
  taşır. Dynamic writer paylaşılan orijinal bitmap'i tahrip etmez.
- Tarihe bağlı alan/dinamik sonuç her render çağrısında birikmez. Sabit zaman
  adımı, olay sırası, seed ve bounded checkpoint/yeniden simülasyon kullanılır.
  Doğrudan 2. saniyeye seek, 0→2 oynatmak ve geriye gidip tekrar 2'ye gelmek
  aynı sonucu vermeli; gelecek karelerin izleri geçmişe sızmamalıdır.
- Recipe/source olayları ve manifest scene'de; yoğun piksel/vertex/kare verileri
  yönetilen tile/typed cache asset'lerinde. Undo'ya her kare texture kopyası yok.
- Kaynak/brush/UV/topoloji/solver değişince hash bazlı stale; BakeService ile
  preview/cancel/apply/discard, tek Undo ve açık replace/yeniden sürümleme.
- Decode, GPU upload/readback, tile/checkpoint, proxy ve render işlerinin ortak
  bütçeleri ve acquire/release/dispose sahipleri belli olur. Bütçe aşıldığında
  sessiz düşük çözünürlük/boş maske yok; açık tanı veya kullanıcı seçimi vardır.
- Viewport, native render ve desteklenen Player aynı alanı/zamanı örnekler.
  Yeni paket desteği sürüm bazında `compatibility/playback.json` ile kabul edilir.
  Statik GLB materyal bake'i ile animasyonlu maske/solver aktarımı ayrı profildir;
  desteklenmeyen hedefte sessizce tek kareye dondurma yapılmaz.

## 6. Tamamlanma ve ilk birleşik kabul

Her dilim schema/defaults, native command ve property/UI, clone/instance,
selection/bounds, renderer, portable save/load ve desteklenen export/runtime
ile biter. Yalnız panel çizimi, registry kaydı veya shader demosu teslim değildir.

Kabul paketi:

1. Texture editöründe katmanlı zemin + ayrı iz maskesi ve çok kareli yüz sprite'ı.
2. Sprite/skin karakter yürür; F1 ayak basışını kilitler, D1 yalnız basışta iz yazar.
3. W1 saç/dal gecikmesini otomatik hesaplar. Elle çizilmiş savrulma bunun testini geçirmez.
4. Z1 çiçek sapını derinliğe büker; D2'de boyalı işaret UV'yle aynı yüzeyde kalır.
5. D3 yumuşak zemini çökertir; sonraki desteklenen ayak/cisim sorgusu bu yüzeyi okur.
6. Video editöründe iki shot + sprite + ses birleştirilir, trim/geçiş/maskeyle gerçek video alınır.
7. Undo/Redo, yeniden açma, shared/unique kaynak, seam/overlap, random/reverse seek,
   FPS değişimi, cold cache, stale/cancel ve çıktı parity raporu aynı source commit'e bağlanır.

## 7. Birincil teknik başvurular

- [Blender Dynamic Paint Canvas](https://docs.blender.org/manual/en/4.1/physics/dynamic_paint/canvas.html):
  UV image sequence/vertex alanları, paint/wetness ile displacement çıktılarının
  ayrılması için referans; Chorono'ya Blender API veya solver'ı ekleme kararı değildir.
- [Three.js DecalGeometry](https://threejs.org/docs/pages/DecalGeometry.html):
  projeksiyon decal'inin ayrı geometri oluşu ve köşelerde bozulma sınırı.
  Kalıcı/deforme UV alanının yerine bütün decal'lerin uygun olduğu varsayılmaz.
