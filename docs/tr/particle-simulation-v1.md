# v0.6.6 / V6-S — partikül simülasyonu v1

Ana ürün konumu masaüstünde **3D Modeling → Simulation** sekmesidir; yeni sistemler
`Model3DData.simulation` içinde saklanır. 30 Kasım kullanıcı kapsam düzeltmesi
sonrasında önceki 2D entegrasyon, geriye uyumlu ek yetenek olarak korunur.
3D girişleri, sınırlar ve kabul: [3D entegrasyon kaydı](plans/v0.6.6-3d-simulation-acceptance.md).

Önceki uygulama mevcut `particleEmitter` katmanına açık `mode: 'simulation'` profili ekler.
`simple` analytical preset/RNG/pool yolu korunur; eski `flow` taslağı çalışır bir
solver sayılmaz. Faz 2 solver’ları bu teslimin parçası değildir.

2D Particle Emitter paneli standart preset ve emitter ayarlarıyla açılır.
Yeni simülasyon kurmak için masaüstünde **3D Modeling → Simulation** kullanılır.
2D projelerde zaten kayıtlı simulation katmanları kendi düzenleme ve oynatma
yolunu korur. Jobs & Bake bu katmanların partikül işini bir aday olduğunda gösterir.

## 2D Grid ve Distance to Point

2D **Particle → Use Particle Graph** ile açılan grafikte bir **Emit Burst**
düğümünün **Emission shape** alanını **Grid** yap. Grid, merkezden yerel X ve Y
aralıklarını metre olarak uygular. Parçacıklar satır öncelikli ve sütun artan
sırada tek bir burst zamanında doğar. Örneğin 10 sütun, 10 satır, X/Y aralığı
0,50 m ve 0,01 m/px ölçek 50 px aralıklı tam 100 parçacık üretir. **Count**
bağlantısını çıkar. Grid adedi satır ve sütundan türetilir. Adet, parçacık ve
olay kapasitesini aşarsa doğrulama hata verir.

Grafiğin sonunu **Age and Kill → Distance to Point → Output Particles** olarak
bağla. Düğümün özelliklerinden bir **Point Helper** veya viewport’ta
sürüklenebilen bir **2D Target** seç. **Particle appearance** içindeki
görsel boyut ve şekil her parçacığın temel görünümünü belirler. Gerçek kare
görünümü için 1:1 oranlı sahne şekli bir görünüm kaynağı olarak kullanılabilir.

Her karede hedefin güncel kompozisyon konumu `metersPerPixel` ile dünya
metresine çevrilir. Mesafe `d = hypot(px - tx, py - ty)`, boyut çarpanı
`min + (max - min) × min(1, d / range)` olur. 2 m aralık ve %18–%100
uçlarıyla 0 m, 0,50 m ve 2 m için çarpanlar sırasıyla 0,18, 0,385 ve 1’dir.
Düğüm 2D’de tek bir çizim kuralıdır. Çarpışma yarıçapı, konum, hız ve olaylar
solvere aittir. Kayıttaki fizik kareleri güncel hedefle çizilir. Hedefi
taşımak, düğümü eklemek veya görsel ölçek aralığını değiştirmek fizik
kimliğini yeniden üretmez. Silinmiş bir hedef editörde tanı ve raster
çıktıda hata verir. Portable proje bağı saklar.

Kitapçık v1.1 s.17–19, 23, 26–27 ve 37–40 temel alınmıştır. Grid, mevcut
burst zamanını ve yerel→dünya dönüşümünü kullanır. Distance to Point,
kitapçığın fizik/çizim ayrımı üzerine 2D’ye eklenen çizim düğümüdür. 3D
grafiğinin mevcut profili ve CHPTCL01 kayıt şeması korunur.
Başvuru PDF SHA-256 değeri `eb132c03f161b211bb40786179e5b5af3e9817227472808829964ae80f0357ee`.

4 Aralık 2026 kabulü, `codex/editor-v0.6.0` üzerinde baz commit
`efa230c2` ve bu çalışma ağacı değişiklikleriyle oluşturulan masaüstü paketinde
yapıldı. 100 fizik kaydı, 100 çizilen kare ve 0/50/200 px mesafelerde 6/12/32 px
görüntü genişliği doğrulandı. Fare basılıyken raster değişti ve fizik kayıtları
aynı kaldı. PNG export ve önizleme aynı piksel örneklerini verdi. Yerel Scene
JSON kaydı yeniden açıldığında 0 ms çıktısı aynı PNG hash’i verdi. Birleşik
regresyonda 795 dosya ve 5.534 test geçti. MCP ve Next üretim derlemeleri
tamamlandı. Demo, vektör görünümünün `prototype` alanını taşıdığı için
MCP dosya yükleyicisi yerine **File → Open Scene JSON** ile açıldı.

## 3D Particle Graph

Masaüstünde **3D Modeling → Simulation → Create Particle System** veya
**Load Bounce & Sparks Demo** ile başla. Grafik boşluğunda sağ tık,
`Shift+F10` ve **Add Node** düğmesi aynı kategorileri açar. Arama okunur
düğüm adlarını ve teknik kimlikleri bulur. Sağ tıkla ekleme işaretçinin
konumunu, araç çubuğu ve klavye görünür alanın merkezini kullanır.

Çıkıştan girişe sürükle veya iki portu sırayla seç. Portlar yön, tip,
birim ve varsa koordinat uzayını gösterir. Bağlı girişte `Delete`
bağlantıyı kaldırır. `Esc` devam eden bağlantıyı iptal eder. Yeni
bağlantı, önceki giriş bağını tek Undo işlemi içinde değiştirir.
Shift ile kuvvet birleştirme, **Integrate Motion** düğümünün ilgili
ivme girişinde kullanılabilir.

Düğüm seçildiğinde sağdaki **Node Settings** kendi parametrelerini ve
**Inputs and Outputs** listesini gösterir. Örneğin **Wind** için
**Target Velocity** modu hız ve sönüm girişleri açar. Kullanımdaki bir
portun imzasını değiştirmek için ilgili bağlantıyı önce kaldır.
**Inspect Particles** ID ve çarpışma ölçümlerini, **Record & Export**
tam kayıt aralığını ve JSON/CSV komutlarını gösterir. 3D kürenin
görünür yarıçapı ve çarpışma yarıçapı aynı değeri kullanır.

### 3D emitter'ı viewport'ta konumlandırma

Viewport'taki emitter işaretçisini seçince ilgili doğum düğümü ve Move
gizmosu açılır. Bir ekseni sürüklerken **Emitter Position (m)** alanında
XYZ değerleri canlı güncellenir. Tuşla ince ayar için eksen odaktayken
ok tuşlarını kullan. Bir sürükleme tek Undo adımıdır.

- **Point** tek konumdan üretir. **Place Point in Viewport** görünür
  native geometriye veya Y=0 düzlemine bir nokta yerleştirir.
- **Object** seçilen statik native nesnenin pivotundan üretir.
- **Surface** seçilen native polygon yüzeyini gerçek alanına göre örnekler.
- **Volume** konumlandırılabilir kutu veya kürenin içinden üretir.
  **Pick Volume Object** bir native kutu/kürenin hacmini bağlar.

Bağlı kaynakta XYZ, görünür emitter merkezidir. Gizmo, hedef nesnenin
kendi transformu yerine emitter'ın sahne eksenlerindeki ofsetini düzenler.
Hedefin statik transformu değişirse bağlı kaynak onu izler. Çarpıştırıcı
bağı ayrı bir ayardır. Mesh ve animasyonlu attachment profilleri ileri
3D simülasyon kapsamındadır.

## Girişler ve veri akışı

- `src/lib/particles/simulation`: source/default/schema, typed executable compiler,
  saf graph transaction, tek fixed-step state owner, 24 temel node kernel’i ve 2D çizim uzantısı.
- `src/lib/particles/graph`: ortak port/stage/DAG/attribute-writer ön ucu.
  Topoloji ön ucunun `executable: false` sonucu değişmedi; çalıştırılabilirlik
  `ParticleProgramCompiler.compile` tarafından ayrıca doğrulanır.
- `src/lib/particles/adapters`: source read-set/hash, mevcut scene evaluator,
  world affine, gerçek outline/triangle geometrisi ve açık model-root proxy.
- `src/lib/particles/collision`: geometric distance, conservative swept query,
  relative velocity response. Çizim pikseli veya AABB fizik collider’ı değildir.
- `src/lib/particles/inspection`: uint64 decimal kimlik, tam frame/event/hit,
  bounded capture ve JSON/CSV. UI pagination kayıt içeriğini azaltmaz.
- `src/lib/particles/playback`: CHPTCL01, SHA-256 doğrulama, solver-off clip ve
  bağımsız consumer pin’leri. Playback bir solver checkpoint’i değildir.
- `src/lib/particles/bake`: mevcut `BakeAdapter`/`BakeService` akışı, explicit Apply.
- `ParticlePanel` → `ParticleSimulationPanel`, Inspector ve Jobs & Bake aynı
  belge servislerini kullanır. UI/MCP komutları normal editör Undo yolundan geçer.

`particleSessionForDocument(signal)` ve `particleBakeForDocument(host)` belge
ömrüne aittir. Panel değiştirmek yeni solver veya iş oluşturmaz. Belge replace/
unmount sinyali pending hazırlığı, runtime’ları, capture’ları ve pin’leri bırakır.
Bake/track/physics/MCP servisleri `editorBakeExecutor` üzerinden aynı bounded
executor’ı paylaşır; bir ailenin dispose işlemi diğerinin işini iptal etmez.
Binary clip sahipliği `BinaryClipAssetService` içinde ortaktır; MeshDeformation
mevcut codec ve lease sözleşmesiyle bu sahibi kullanır. Particle codec ayrı kalır.

## Source, instance ve kimlik

`Layer.particleEmitter.simulation` yalnız versioned serializable source taşır:
embedded graph asset/topology/parameters/card positions, instance id/assetId/seed/
generation, settings ve object collider binding’leri. Dense frame, DOM/GPU handle,
class, capture veya checkpoint normal JSON/Undo’ya yazılmaz.

Bağımsız katman kopyası yeni asset/instance kimliği üretir ve applied binding’i
kopyalamaz. Forest clone içindeki `sourceLayerId` ve collider `objectId` mevcut
reference remapper ile taşınır. Thin layer instance source graph’ı okur; occurrence
id runtime system kimliğine katılır. Böylece iki instance state paylaşmaz. Thin
instance daima live source değerlendirir; world-space accepted cache’i kopyalayarak
sahte instance playback yapılmaz. Thin instance Bake için bağımsız copy yapılır.

Particle kimliği `(systemInstanceId, generation, particleId)`’dir. Son alan uint64
anlamlı canonical decimal string’dir; pool index veya JS Number değildir. CPU birth
sayacı güvenli tamsayı alt kümesinde çalışır ve taşmada durur; codec/lookup tüm uint64
string aralığını korur. Reset/source invalidation yeni generation oluşturur. Aynı
kaynağa normal backward seek deterministik replay’dir ve aynı ID soyunu korur.
Seçim, kamera/card taşıma ve Inspector açma RNG veya fizik state’ini değiştirmez.

## Birim, uzay ve zaman

- Çekirdek: metre, saniye, m/s, m/s², drag için 1/s.
- Plane2d: gerçek XY, canvas-down dünya eksenleri. `metersPerPixel` dönüşümü mevcut
  affine/parent/anchor sınırında bir kez yapılır; legacy Vec2’ye z eklenmez.
- World3d: Y-up XYZ metre. Point/box/sphere emission; sphere/plane/OBB proxy.
  Model-root XYZ derece rotasyonu ve uniform scale mevcut model matematiğidir.
- `source` position/extent emitter-local SI’dır. Initialize velocity world SI’dır.
  Mesh/path source zaten world position üretir; position parametresi emitter
  basis’inde bir offset’tir. `data.transform` metre vektörünü point, diğer vector
  unit’lerini direction olarak dönüştürür. Local velocity aynı fiziksel hızın
  emitter linear basis ifadesidir; hareketli referansa göre türev değildir.
- `originTimeMs` composition başlangıcıdır; frame/event/hit zamanı simülasyon
  başlangıcına göre saniyedir. Eski diagnostic identity’de origin yoksa sıfırdır.
- Tek `SimulationClock`: 1–240 Hz, en fazla 36.000 tick. Request iki tick
  arasındaysa önceki tam tick tutulur. Capture ve Bake sınırları inclusive’dır.
  Export FPS fizik dt veya doğum sayısını değiştirmez.
- Semi-implicit Euler: `v*=v+h*a`, `x*=x+h*v*`. `force-then-drag` kuvvetten sonra
  exponential damping uygular. Target wind: `v'=u+(v-u)*exp(-gamma*h)`.
- Rate `A+=R*h; B=floor(A); A-=B`; her yeni birth yalnız doğduğu andan tick sonuna
  kadar ilerler. Source RNG kanalları seed/node/stable birth ordinal ile adreslenir.

Bütün kaynaklar aynı initialize → integrate → lifetime → output owner zincirine
katılır. Read/selection/event dalları ikinci state owner oluşturmaz. İkincil birth
sonraki ortak tick’e gider, initializer tarafından tekrar yazılmaz; aynı owner’da
hareket eder, yaşlanır ve ölür. Normal same-tick feedback reddedilir.
`output.debug.limit` Inspector sayfa sınırıdır (UI en fazla 200 satır); fizik hash’ini
ve exact ID lookup’u değiştirmez. `age` derived/read-only’dir; lifetime düzenlenir.

## Collider ve geometri profili

2D shape/path/spline/Mesh2D gerçek contours/triangles kullanır. Even-odd delikler
korunur; açık çizgi iki taraflı outline, solid fill ayrı profildir. Kalınlık world
metredir; `hidden` render bayrağı physics activity değildir. Curves 0.25 local px,
2048 vertices / 64 contours sınırıyla flatten edilir; ölçek fizik dünyasında uygulanır.

Text profili tek normal glyph + açık imported TTF/OTF/WOFF veya Geist’tir. Native
font-metric placement ve gerçek glyph outline kullanılır; uppercase korunur. Styled,
multi-character, multiline, letter spacing, vertical veya animated glyph içeriği
önce native Text→Spline dönüşümü ister. Font/bounds tahmini collider sayılmaz.

CCD girdisi continuous, physics-tick-aligned piecewise-linear translating geometry’dir.
Nonlinear controller/easing/time warp, discontinuous loop, state-machine-owned collider
clock ve animated rotation/scale açıkça reddedilir: önce aligned linear keys’e Bake
veya compatible Mesh2D clip gerekir. Deformed collider non-looping sample’ları physics
tick’lerine hizalı olmalıdır. Sabit mesh’in translation key’leri desteklenir. 2D midpoint
chord kontrolü ek tanıdır; kendi başına nonlinear hareket güvenlik kanıtı değildir.
3D imported mesh surface/BVH/SDF veya independent 3D workspace bu profil değildir.

Canlı Skin bağlı Mesh2D, collider veya emisyon geometrisi olarak seçildiğinde
referans profil kaynak hazırlığında tanı verir. Bağlı instance da aynı denetimden
geçer. Fizik girdisi olarak Skin bağlantısı olmayan bir mesh veya değerlendirilmiş
bir Mesh2D deformasyon klibi kullanılabilir.

S6-3 için Simülasyon ve Deformasyon Teknik Kitapçığı v1.1 s. 6–9,
23, 26–28, 37, 44 ve 48 incelendi. SHA-256
`eb132c03f161b211bb40786179e5b5af3e9817227472808829964ae80f0357ee`.
CPU referans profilinde doğrulama, canlı önizleme, Bake ve cache
kimliğinin kullandığı `particleSceneReadSet` girişinde yapılır.
Görsel Skin değerlendirmesi ve dünya metresi cinsinden sürekli çarpışma
hesabı kendi mevcut sahiplerinde kalır. Bağımsız testte ağırlığı 1 olan
kemiğin 25 px hareketi, görünür tepeyi 25 px taşır. Varsayılan
0,01 m/px ölçeğinde karşılığı 0,25 m’dir. Test hem doğrudan collider’ın
hem de bağlı instance emisyonunun fizik girdisi olarak reddedildiğini
ve simülasyon kaynak bütçesinden 0 bayt ayırdığını doğruladı.

Closest geometric distance + bounded conservative advancement (1e-9 m / 96 iterations)
ve kanıtlı separating cases kullanılır. Bir tick’te en fazla 8 response contact.
Çözülemeyen sweep/numerical/capacity koşulu generation’ı durdurur ve son tam frame’i
korur; tunneling veya event drop ile başarı sayılmaz. Önizleme son tam tick’i belirtir.
Bounce/slide/kill relative collider velocity üzerinde uygulanır. Friction sanatsal
tangential damping’dir; massless VFX impulse sonucu `unavailable: massless-vfx`’dir.

3D viewport, seçim/bounds ve primitive wire gizmos aynı açık isometric fizik
projeksiyonunu kullanır: `(x+.5z, -y+.25z)/metersPerPixel`. Bu bir model output camera
adaptörü/depth renderer değildir. Proxy fizik görünümü model kutusunun kamerasıyla
örtük eşleştirilmez. Final particle output aynı versioned projection’ı kullanır.

## İnceleme, kayıt ve bütçe

Frame bütün canlı/yeni ölmüş partikülleri ve o tick’in bütün event/hit’lerini taşır.
ID satırı ile viewport seçimi aynı view selection’ı kullanır. Hız oku 0.1 s vektörü,
hit point/normal ve 3D primitive gizmos yalnız editor overlay’idir. Kayıtlı tick seçmek
viewport’u da o tam snapshot’a geçirir; Step/seek recorded aralıkta çalışır. Live query
bu tanılama view’ından ayrı ilerleyebilir. Eksik tick fabricate/interpolate edilmez.

8 active system, 4096 live particle, 32768 event/tick, 256 node/2048 link, 256 collider
hard profile sınırlarıdır. Runtime, geometry, captured strings ve clip/preview/decode
çalışma kümeleri mevcut 512 MiB editor ledger’a admission yapar. Bunlar native/process
RAM garantisi değildir. Live seek en fazla 32 tick’lik parçalar arasında event loop’a
kontrol verir; Bake safe tick sınırında yield/cancel yapar.

En fazla 8 capture; pencere en fazla 36.000 tick/64 MiB/1.000.000 event. Capture admission
her tam tick’ten önce yapılır; bütçe dolunca son tam tick ve `missingFromTick` görünür.
Recorded viewport snapshot için bir belge-level 64 MiB worst-case copy charge vardır.
JSON/CSV source/seed/profile/backend/kernel/units/origin/generation/range/completion
metadata taşır; CSV empty capture’da dahi metadata row üretir. Export ayrı output
lifetime’ında admission/Blob handoff sahibini kullanır.

### Geometri ölçümü ve kare kimliği

**Particle inspection** içinde tam ondalık **Exact ID** seçildikten sonra
**Measurement target** menüsünden collider bağı veya desteklenen 2D sahne
nesnesi seçilir. Ölçüm, gösterilen sabit adımın kompozisyon zamanı ve dünya
metreleriyle hesaplanır. **Center to boundary** merkezin gerçek sınırla
arasındaki mesafedir. **Surface clearance** işaretli sınır mesafesinden parçacık
yarıçapını ve collider kalınlığının yarısını düşer. Boşluğun sıfır veya daha
küçük olması anlık **Intersection** olarak gösterilir. 1 nm tolerans, solver'ın
geometrik sorgusuyla ortaktır. Solver'ın ek temas payı ve daha önceki swept
temas **Events / hits** içinde kendi zamanıyla okunur.

Canlı karede bir Shape, Image quad, açık Path/Spline, uygun Mesh2D veya
hazırlanabilir Text seçilebilir. Bu salt okunur sorgu nesneyi solver'a eklemez.
Kayıt ve uygulanmış bake, ilgili collider'ın bağımlılık hash'i güncel sahneyle
eşleştiğinde geçmiş geometriyi ölçer. Kayda bağlı olmayan nesneler canlı karede
ölçülür. Eski karede solver'dan gelen konum, ölüm ve Hit verileri korunur.
Parçacık seçimi sistem, source hash ve nesil ile eşleşir. Capture ve bake ölüm
satırının tam tick'ini saklar. Geri sarma gelecekteki ölüm bilgisini gizler.

Kitapçık v1.1 s.19, 27–28 ve 52 esas alındı. Sabit adımda radius 0,1 m ve
duvar x=1 m fixture'ında ID 501'in x konumu 0,5 s'de 0,849 m. Merkez mesafesi
0,151 m ve açıklık 0,051 m. Anlık kesişim yok. Swept Hit 0,45 s ve normal
(−1, 0). Sonuçlar aynı native frame'den doğrulanır.

## Bake, portable ve çıktı

Prepare source snapshot/hash ve önceki accepted generation’ı sabitler. Preview PNG’si
aynı raster/media hazırlık yolunda **solver kapalı** candidate clip’ten çizilir; source
ve Undo değişmez. Candidate view bağımsız pin’i, discard/stale sırasında başlamış native
hazırlık/encode gerçekten bitene kadar bytes’ı korur. Apply tek command’dir; source veya
accepted-generation değişmişse reddedilir. Undo eski binding/assets/source’a döner.
Re-bake eski sonucu Apply’a kadar korur. Clear/replacement paylaşılmayan eski typed asset’i
current source’tan çıkarır; Undo history kendi URL pin’ini korur, shared asset silinmez.

CHPTCL01: 8-byte magic + LE uint32 payload length + SHA-256 + bounded UTF-8 JSON kanal
payload’u. Float64 JSON sayıları ve decimal IDs korunur. Complete contiguous ticks,
identity/time/normal/event-hit ilişkisi doğrulanır; sıkıştırma/SoA/streaming bu codec’te
iddia edilmez. Dense parse öncesi depth/token admission vardır. Encoded limit 64 MiB;
managed peak admission ayrıca daha küçük dosyayı reddedebilir. Bake bütçesi 1 KiB–32 MiB,
varsayılan 16 MiB; conservative peak 24×budget + 64 KiB’dir, runtime/source ücretleri ayrıdır.

Portable editor JSON mevcut Blob embed/source-strip sahibini kullanır. Reopen exact
ID/time/hit ile solver-off applied playback yapar. Missing/corrupt/out-of-range clip açık
hata, source değişmiş accepted result `stale` etiketi üretir; sessiz solver fallback yoktur.
Prepared raster preview/PNG/sequence/Render transfer desteklenir. SVG, standalone HTML ve
basic/native runtime bu profili sessiz analytical emitter’a çevirmez: açık capability
hatası verir. Dış Player/SDK paketleri bu branch ile yayınlanmış sayılmaz;
`compatibility/playback.json` yeni feature için mevcut paket sürümlerini unsupported
kaydeder. Web source export requirement taşır; eski consumer reddeder.

## 2D Particle Graph Timeline kanalları

Parçacık hızı, ilk ömür aralığı ve bağlı kaynak tarafından sürülmeyen kuvvet
alanları katman, düğüm kimliği ve sayısal alan bileşenine göre anahtar alır.
Başka bir bağlantıya verilen alan ve kapalı Graph kipi eski anahtarlarını
korur. Yeni Graph çalıştırıldığında taşıdığı uygun anahtarlar etkinleşir.
Ömür aralığında boş uçlar özgün sabit ömür değerini kullanır. Ömür doğumda
ayrı bir seed kanalıyla seçilir ve o parçacık için sabit kalır.

Particle panelinde sayısal alanın elması aktif Timeline'ın yerel zamanında
anahtar ekler. Aynı zamanda anahtar varsa elma onu siler. Sağ tık menüsü önceki
ve sonraki anahtara gitme ve mevcut anahtarı silme seçeneklerini sunar. Manual
modunda anahtarsız alan temel değeri düzenler, anahtarlı alan Set Key için
geçici değer tutar. Auto ve oynayan REC, değer onaylandığında tek Undo
adımında anahtarı yazar. Düğüm silindiğinde kendi kanalları bütün Timeline'lardan
aynı Undo adımında kaldırılır.

Canlı çözüm ve bake, fizik anahtarlarını her sabit aralığın başında aynı
Timeline örnekleyicisiyle okur. Bu zaman, emitter başlangıç milisaniyesi ile
yerel fizik zamanının toplamıdır. Aynı hedef yazıldığında Timeline sırasındaki
son sayısal örnek kullanılır. Parçacık boyutu ve katman opaklığı çizim zamanında
değerlendirilir. Yalnız kullanılan fizik izleri bake kaynak kimliğine katılır.
Kabul edilmiş eski sonuç fizik anahtarları değiştiğinde eskimiş olarak görünür.
Başka bir emitter bu kaydı fizik girdisi olarak kullanıyorsa yeniden bake
ister. Önceki anahtarsız kayıtlar kendi özgün kimlikleriyle açılır.

Kitapçık v1.1 s.27 ve s.44–49 temel alınır. Her aralıkta doğum sayacı
\(A'=A+Rh\), \(B=\lfloor A'\rfloor\) hesaplar. Hız \(v'=v+ha\), konum
\(x'=x+hv'\) güncellemesini izler. 100 ms emitter başlangıcı ve 10 Hz fizik
adımında hız 10→20 parçacık/s, 0,5 ve 1 s'de sırasıyla 5 ve 15 doğum üretir.
Aynı iki bölümde 2→4 m/s² ivme kullanan sıfır zamanlı parçacığın 1 s'deki
konumu 1,4 m ve hızı 3 m/s olur. Odak testi canlı kareyi çözümlenen bake
karesiyle karşılaştırır. Görsel poz ve etkin olmayan kaynak anahtarı fizik
kimliğini korur.

## 2D parçacık görünümü

Particle Graph panelindeki **Particle appearance** alanı mevcut parçacık şekillerini,
uyumlu bir sahne vektörünü veya bir Image asset'ini çizim kaynağı seçer. Vektör profili
solid fill veya ortalanmış solid stroke kullanan Basic Shape, görsel Path ve Spline
geometrisini kabul eder. Vektör efektleri, maskeler, bağımsız spline boyaları ve trim
bu profile girmez. Gizlenen vektör kaynak olarak kullanılabilir. Kendi sahne konumu
ve dönüşümü kopyalanmaz. Kaynak geometrisi, renkleri ve opaklığı aktif çizim anında
okunur. Görsel asset kaynak renk ve alpha değerlerini korur. Her iki prototipin
sınır kutusunun köşegeni parçacığın yerel piksel çapına sığar. Parçacık konumu,
dönüşü, yaşam ölçeği ve opaklığı ortak Canvas2D uygulamasından gelir.

**Viewport draw limit** ve **Final draw limit**, 2D Particle Graph emitter'ı başına
0–4096 canlı örnek gönderir. Varsayılan 4096 eski kaynakların tüm fiziksel
parçacıklarını çizer. Sıfır yalnız çizimi gizler. Düşürülen örnekler, kararlı
uint64 ID ve fizik karesinin seed'i üzerinden ayrı bir sıralama ile belirlenir.
Kalan örnekler eski kare sırasıyla boyanır. Fizik kapasitesi, tam fizik karesi,
Inspector, temaslar, Capture ve Bake kimliği bu tercihlerden bağımsızdır.
Örneğin 8 canlı parçacık, limitler 3 ve 8 iken viewport'a 3, hazırlanan PNG
çıktısına 8 çizim gönderir. Fiziksel sayıyı değiştirmek yeni bake gerektirir.

`Layer.particleEmitter.rendering.prototype` ve `displayLimits` taşınabilir
görünüm kaynaklarıdır. Ölçüm ve bake kaydı aynı sahiplerde kalır. Image asset,
mevcut kayıt ve medya hazırlığı üzerinden çözülür. Kaynak silinirse editörde uyarı
çıkar ve final çıktı açık hata verir. Önceki analitik preset ve 3D Graph çizim
profilleri bu 2D denetimleri kullanmaz. Kitapçık v1.1 s.39'daki fizik çözünürlüğü
ve görüntü örnekleme ayrımı burada uygulanır. Bu sprite profili görünüm örneği
çoğaltma ve hacimsel optik ağırlık ölçekleme uygulamaz.

## MCP / script örneği

Önce `list_sessions`, `get_capabilities({summary:true})`, `chorono://scripting` ve güncel
`get_scene` okunur. Source edit’lerinde revision ve one-use token gerekir.

```js
const emitter = scene.addEmitter('magicDust', { name: 'SI particles' });
emitter.particles.simulation('plane2d').seed(17);
emitter.particles.editGraph({kind:'parameters', nodeId:'emit', patch:{rate:12}});
emitter.particles.editGraph({kind:'parameters', nodeId:'initialize',
  patch:{velocity:[1,0], lifetimeSeconds:3, radiusMeters:0.02}});
```

Node keşfi için `get_particle_node_catalog`, graph düzenleme için
`edit_particle_graph` kullanılır. 2D görünüm ve çizim limitleri
`set_particle_appearance` veya `layer.particles.appearance()` üzerinden düzenlenir.
`inspect_particle_simulation` kararlı parçacık kimliğiyle canlı veya kayıtlı
durumu okur. `measure_particle_geometry` hedef sınırına mesafeyi, imzalı yüzey
boşluğunu ve kesişimi döndürür.

QuickJS, `scene.inspectParticleSimulation`, `scene.measureParticleGeometry`,
`scene.controlParticleCapture` ve `scene.prepareParticleBake` üzerinden
yetkilendirilmiş editör belgesinde bir host işlemi ister. Dry run isteği saklar.
`apply_script_plan` bunu aynı kaynak revizyonunda yürütür. Kayıt başlatma,
durdurma ve sıfırlama için MCP karşılığı `control_particle_capture` komutudur.
JSON ve CSV çıktısı `export_particle_capture` ile alınır.

`prepare_particle_bake` ve `commit_particle_bake` güncel kaynak okuması ister.
`get_particle_bake` adayın durumunu, gözden geçirilen kimliğini ve örneklenen
tick verisini gösterir. `commit_particle_bake` onaylanan playback bağlantısını
tek bir geri alma adımında uygular. Tam parametre şemaları `get_capabilities`
ile alınabilir.

## Referans / doğrulama

Kitapçık iç v1.1 / 59 sayfa; SHA-256
`eb132c03f161b211bb40786179e5b5af3e9817227472808829964ae80f0357ee`.
Yeniden okunan bölümler: s.6–11 source/time/ownership; s.15–19 graph/inspection;
s.23, 26–28 SI/emission/Euler/damping/CCD; s.37–40 görünüm; s.40–50 Bake/cache/resource.
S.27 denklem sayfası ayrıca render edilerek incelendi. Handbook arayüzleri/performans
hedefleri proposal’dır; mevcut üç editor modu ve Render’ın 3D workspace anlamı korunur.

Bağımsız expected: 2.5 birth/s → 1 s sonunda 2 birth + .5 remainder; statik duvar x=1 m,
r=.1 m, v=2 m/s → TOI=.45 s; e=.5 → v'=-1 m/s ve .001 m skin ile x(.5)=.849 m.
1 m/s hareketli duvarda relative incoming=1, outgoing=-.5, world outgoing=.5 m/s.
3D sphere/box r=.5 m → TOI=.7 s; plane → .95 s, normal=(-1,0,0).
Damping gamma=2/h=.1: `v'=exp(-.2)`; wind target=3: `v'=3-2*exp(-.2)`.
Bu beklentiler uygulama kodunun kopyasıyla hesaplanmaz; test/gerçek browser sonuçları
[aday kabul kaydında](plans/v0.6.6-s6-integration-acceptance.md) tutulur.
