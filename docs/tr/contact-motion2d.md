# Ayak teması, yüzey izi ve ikincil hareket

28 Kasım 2026 · Çalışma dalı `codex/editor-v0.6.2`.
Kullanıcının sırası F1 → D1 → W1 → Z1. Texture Mode'un kalan işleri ve
Video Editor ertelendi. Model/UV/Texture entegrasyonu diğer oturuma aittir;
bu çalışma o dalı merge etmez veya 3D çalışma alanını değiştirmez.

## F1 — açık duruş işaretleriyle planar ayak teması

İlk profil 2D ve aynı, eğilmemiş Z düzlemindeki 2.5D kartlar içindir.
Mevcut iki parçalı IK, joint limitleri ve ağırlıklı skin yeniden yazılmaz.
Kaynak/Timeline/FK → olağan rig → temas hedefleri ve sınırlı pelvis → son IK
çözümü → mevcut skin/render/bounds/picking sırası kullanılır. Temas yokken
önceki rig davranışı ve override-map kimliği korunur.

### Kullanım

1. Yere/taşa karşılık gelen bağımsız nesneyi seç. Rig → Bones → Contact support
   guide içinde receiver-local A/B koordinatlarını belirleyip Apply support
   segment kullan. Bu, seçili görselin üzerinde tanımlanan açık yürüyüş desteğidir;
   otomatik outline/collider çıkarma iddiası değildir. Flat viewport'ta seçili
   desteğin kesik cyan çizgisi görülür, çıktıya çizilmez.
2. Sabit-topolojili Mesh2D için iki gerçek kenar vertex ID'sini girip Bind support
   mesh edge kullanılabilir. Konumlar deforme olsa da aynı ID/topoloji ankrajı
   korur. Mutlak deformasyon clip'i ve döngüsel/ayağa bağlı destek reddedilir.
3. Bağımsız ayak resmi, locator veya IK üst parçasını seç. Üst parça seçilirse
   panel mevcut IK target'ını düzenler. Sole offset pivot'tan yerel piksel
   cinsindedir; ayağın tabanını işaret eder. Align foot, desteğin dönüşünü izler.
4. Bounded pelvis Y isteğe bağlıdır. Aynı gruptaki serbest pivot, IK upper'ın
   mevcut PivotLink driver'ı olmalıdır. Uzaklığın erişilebildiği sınırlı parent-Y
   telafisi yapılır; eklem limitleri/aşırı erişim mevcut IK tanısını korur.
   Aynı pelvis'i paylaşan ayaklar aynı max bound'u kullanır.
5. Destek, hold/approach/depart süreleri ve snap mesafesini seç; Plant foot at
   playhead ile **kompozisyon zamanında** duruş ekle. Başlangıçta taban destek
   segmentine Y doğrultusunda projekte edilir; kayıp/uzak/dikey destek açık
   hatayla reddedilir. İleri zamanda başka adımlar ayrı kayıt olarak eklenir.
6. Full lock [plantMs, releaseMs), yaklaşma ve ayrılma cubic smoothstep'tir.
   Bir ayağın tam influence pencereleri çakışamaz. Stance timing / sole angle
   panelinde işaretleri yeniden zamanla, kaldır veya bütün ayak temaslarını sil.
   Her kaynak işlemi tek Undo'dur; altındaki FK/Timeline anahtarları silinmez.
7. Duruş sırasında IK weight en az temas weight'ine yükseltilir; tam kilitte
   zincir hedefi çözer. Kaynak IK/FK weight ve anahtarları korunur, bırakınca
   olağan davranış geri gelir. Bu, genel full-body veya otomatik yürüyüş üreticisi
   değildir. Sprite locator'ı temas işareti taşıyabilir; sprite karesi yeniden çizilmez.

### Kaynak, uzay ve sınırlar

- `Layer.contactSurface2d` v1: yerel piksel segmenti veya topologyHash + iki
  sabit Mesh2D vertex kimliği. Mesh kenarı bağlantısı mevcut
  Mesh2DAdjacencyBuilder ile doğrulanır; konum/topoloji ayrımı korunur.
- `Layer.footContact2d` v1: soleOffset, align, optional pelvis ve en çok 256
  stable-ID stance; sahne toplamı en çok 2048. Yoğun kare/pose buffer'ı JSON
  veya Undo'ya yazılmaz. Step kimliği ayak layer ID'si altında scope edilir.
- Duruş, receiver'ın segmentinde normalize t saklar. Hareketli/rotasyonlu destek
  ile aynı nokta takip edilir; eski dünya koordinatına kilitlenmez. Fizik hesabı
  kamera/zoomdan bağımsız unprojected kompozisyon px, Y aşağı, açılar derecedir.
- Farklı Z düzlemleri, X/Y eğimli hiyerarşi, 3D mesh/ray teması, mutlak mesh
  clip'i, path-driven destek ve character→support geri beslemesi desteklenmez.
  Bütün mesh/scene tipleri aynı surface API'ye cast edilmez. Canlı skin ile
  deforme olan bağımsız planar kenar, aynı topolojiyle sorgulanabilir.
- Pelvis tek parent-Y serbestlik derecesidir. Ağırlıklı reach-interval hatası
  sınır içinde deterministik çözülür; iki ayağın çelişkili hedefi genel vücut
  dengesi gibi sunulmaz. Tam erişim sağlanamazsa mevcut IK residual/limit tanısı
  görünür kalır. Duruş girişinde ikinci ayağın influence'ı yumuşak geçer.
- Otomatik foot-strike algılama, otomatik adım döngüsü, heel/toe roll rig'i ve
  full-body denge sonraki ayrı yeteneklerdir. Burada açık işaret/sole orientation
  vardır; karakter çizimleri/rig'i animatör tarafından hazırlanır.
- Kopyalanan rig ormanında surface/pelvis referansları remap edilir. Receiver
  silinince bağlı duruşlar temizlenir, Undo geri getirir. Kayıp/stale kaynak
  düzenlenebilir; aktif geçersiz temas diagnostic ve raster output hatası verir.
  Instance yerine bağımsız Copy kullanılır.

### Girişler ve sahiplik

`src/lib/rig2d/contact2d/index.ts` public native girişidir: tipler, saf phase
weight, yüzey sorgusu, makeFootContactCommand ve kaynak doğrulama. Pose/IK
matematiği mevcut `rig2d/pose.ts` ve `applyPivotLinks` üzerinden gelir.
`evaluateRigFrame` stance hedeflerini son rig çözümüne bağlar; SceneFrameResult
isteğe bağlı footContacts/contactIssues taşır. Frame durumu runtime'a aittir.

Native komut UI ve test fixture'ı tarafından kullanılır. Bu teslimde yeni
MCP/Script tool adı eklenmedi; UI'da Link & IK'ye yerleştirildi. Scene parse ve
atomic authoring sınırı kayıtları doğrular. Mesh/Canvas/GPU kaynağı bu sayısal
sisteme ait değildir; bir render clock'u veya gizli event kuyruğu başlatılmaz.

`foot-contact-2d` playback gereksinimi portable web deklarasyonuna eklenir.
Manifest'teki mevcut Player/runtime/SDK sürümleri için destek **unsupported**
olarak kaydedilir; editor raster yolu desteklenir. Basic runtime ve animated
SVG bu hareketi sessizce atmak yerine reddeder. Static SVG seçili frame'i çözer.

### F1 doğrulama kaydı

Kaynak commit: `eedc8b38`.

- Odaklı rig testleri: 6 dosya / 46 test geçti; contact çekirdeğinin 6 testi
  explicit phase, random seek, receiver motion/rotation, sole offset, pelvis,
  portable parse, clone, delete/Undo ve yanlış depth/degenerate support kapsar.
- Birleşik `npm test -- --maxWorkers=4`: 610 dosya / 4358 test geçti.
- `npm run mcp:build` ve `npm run build`: geçti. Mevcut worker import.meta,
  package named-export ve Browserslist uyarıları yeni özellikten bağımsızdır.
- `node scripts/perf/contact2d.mjs /tmp/chorono-contact-qa`: gerçek kontrol paneli
  ve CanvasRenderer ile support seçimi, pelvis, Plant, 500/800 ms hold,
  950 ms %50 depart, Undo/Redo ve JSON roundtrip kontrol edildi. Hareketli
  destek üzerinde hold tip hatası yaklaşık 3.5e-8 px idi. Normal raster yolu
  360×240 PNG üretti, warning 0. Bu bir tam Ada karakteri/film kabulü değildir.
- Bağımsız destek, global kompozisyon zamanlı duruşlar ve constrained iki-bone
  rig ilk profildir; yukarıdaki açık sınırlar kaldırılmış sayılmaz.

## D1 — alıcıya ait dinamik ayak izi maskesi

`src/lib/animation/surfaceInk2d/index.ts` kaynak, olay türetme ve native komut
sınırıdır. `Layer.surfaceInk2d` v1 yalnız tarifi saklar: şekil, boyut, renk,
coverage strength, fade, zamanlı reset ve ayak/adım kimlikli erase işaretleri.
Her F1 `plantMs` bir damga üretir; hold boyunca tekrar eklenmez. Maske bir
receiver'a aittir, paylaşılan image asset'ini veya başka receiver'ı boyamaz.

Kullanım: segment contact support nesnesini seç → Rig → Bones → Dynamic
footprints → Enable dynamic footprints. Sole/ellipse, boyut, normal offset,
renk, strength ve fade ayarla; Apply tek Undo'dur. Siyah paneldeki beyaz
coverage preview gerçek maskeyi gösterir. Reset traces at playhead ve Erase
last footprint yalnız kendi zamanından sonraki kareleri etkiler. Geçmişe seek,
Undo ve portable kaydet/aç önceki sonucu geri getirir. Fade 0 kalıcıdır.

Kaynak damgalar plantMs, foot ID ve step ID ile deterministik sıralanır. Receiver
local segment t'si kullanılır; zemin taşınınca geçmiş izler onunla taşınır.
Adımı silmek/yeniden zamanlamak türetilen izi de değiştirir; bağımsız donmuş
stamp bake bu profile dahil değildir. Reset ile aynı anda yeni plant varsa yeni
iz korunur. Önceki erasure zamanından sonraya taşınan plant yeniden görünür.

`SurfaceInkRenderer` yalnız ayrılmış receiver yüzeyini boyar. Paylaşılan bütçeli
CanvasSurfacePool'dan geçici alpha alanı alır, damgaları beyaz çizer, rengi
source-in ile maskeye uygular ve receiver'a source-atop karıştırır. Receiver
alpha'sı korunur; olağan effect/mask zinciri sonra uygulanır. Native kaynakta
ve Undo'da per-frame piksel buffer'ı, yeni decal layer'ı veya event kuyruğu yoktur.
Açık coverage varken timestamp içermeyen static-group LOD kullanılmaz.

İlk profil segment kılavuzlu planar receiver içindir. Canlı skin, deformasyon
clip'i veya etkin modifier içeren receiver açıkça reddedilir: D2 UV taşıma ve
D3 fiziksel çökme tamamlanmış sayılmaz. Coverage renk değişimidir; PBR
roughness/height veya basınç hesabı değildir. Bağımsız uzaysal çocukları olan
izolasyonlu group de reddedilir. Kaynak parse, authoring ve raster sınırları
aynı kabul kontrolünü kullanır. `surface-ink-2d` mevcut sürümlerde unsupported
olarak playback manifest'ine girer; SVG/basic runtime sessizce izi atmaz.

D1 kontrolleri: 4 çekirdek test (tek damga, release sonrası kalıcılık,
seek sırası, fade/reset/erase, retime, Undo, portable parse, clone ve unsupported
receiver); gerçek tarayıcıda 35404 piksel invariantı (alpha, başka receiver,
iz dışı pikseller, tekrar/backward seek, frozen opacity, gerçek white-alpha).
Native panelle Plant → Enable → 800 ms kalıcı iz → Reset → Undo → JSON
roundtrip → PNG 360×240, warning 0 doğrulandı. Görsel kabul basit rig fixture'ıdır;
iki hikâyenin tamamının görsel kalite kabulü değildir.

Birleşik D1 kabulü: `npm test -- --maxWorkers=4` 611 dosya / 4362 test;
`npm run mcp:build`, `npm run build`, bağımsız TypeScript ve sibling
`compat:check -- --workspace ..` geçti.

## W1 — mevcut kemikleri süren planar saç/rüzgâr

Public native giriş `src/lib/rig2d/strand2d/index.ts`; `validation.ts` ayrıca
hafif kaynak kabul/prune sözleşmesidir. Parse/clone kaynak yolları sayısal
frame/history veya render bağımlılığını yüklemez. `frame.ts` verilen saf kaynak
sampler'ını kullanır, `sampling.ts` mevcut evaluatedWorldMatrix hesabını yeniden
kullanarak kaynak rig'i dünya XY'sine taşır. Mevcut `stepSpring` mass/damper
hesabı, `readJoint`, PivotLink ve weighted skin korunur.

Rig → Bones → Automatic hair / wind bones içinde root → bones → terminal locator
sırasını kur; Bind automatic strand kullan. Kontroller aynı parent içindeki
bağımsız, skinned olmayan kemiklerdir. Root mevcut head/pelvis driver'ını izler.
Saç çiziminin mesh'ini olağan Skin panelinde bu kemiklere bağla. Kök vertex
bölgesini baş kemiğine ağırlıklandır; uçlara doğru hareketli kemik ağırlıklarını
artır. Bu, yeni skin sistemi değildir. Kemikleri kontrolör sürerken aynı
kemiklere ikinci bir IK/contact writer'ı atanmaz; IK ile poz hazırlama ve
source-pose eşleme mevcut araçların işidir.

Frequency Hz, damping ratio, tip flexibility, bend limit, root inertia ve
collision radius'u Apply ile tek Undo'da değiştir. Wind X/Y dünya px/s²,
gust/frequency/seed deterministik alan, start/end global composition-ms'dir.
Bunlar v1'de statik tarif parametreleridir; start/end dış kuvvetin zaman
aralığıdır. Root hareketi authored Timeline anahtarlarından gelir. Rebind için
önce Enabled'ı kapatıp Apply yap; source poz görünürken tekrar bind et.

Kök noktası sabittir; dünya uzunluğu korunarak segmentler yeniden kurulur.
Farklı doğal frekanslar uç gecikmesini üretir; kök açısı/ivmesi ve rüzgâr torku
sönümlü tepkiye girer. 120 Hz mutlak grid, en çok dört saniyelik warmup ve
kısmi son adım kullanılır. Bu sınırlı hafızalı çizgi-film controller'ıdır:
uzak geçmişin serbest tepkisi yaklaşık kesilir, sonsuz geçmişin tam fiziksel
çözümü iddia edilmez. Parametre aralıkları frequency 1–8 Hz, damping .5–1.5,
en çok 8 zincir × 16 kontrol, her zincirde en çok 8 circle collider'dır.

Renderer hangi kareleri ziyaret etmiş olursa olsun seek aynı sonucu verir.
Kaynak-only sample cache'i yalnız son sorgulanan immutable scene'e weak bağlıdır;
en çok 512 zaman, 8 root / 64 circle tutar, DOM/GPU veya per-frame scene JSON
yoktur. Belge/source kimliği değişince eski sample'lar temizlenir; Undo'nun eski
sahneyi tutması eski history cache'lerini biriktirmez. SM/stateful spring
curve geçmişi desteklenmez; authored key bake gerekir. Host'un o andaki root
veya collider'ı kaynak geçmişinden farklıysa açık diagnostic verilir.

Circle collider center'i kendi layer local px, radius local px'dir; strand
radius'u dünya ölçüsüne eklenir. Bütün segment-circle uzaklığı sınanır; en
yakın izinli tangent/endpoint yönüne projekte edilir. Kök içerdeyse veya bend
limitleriyle çakışmasız şekil yoksa uydurma pose üretilmez; diagnostic ve raster
hatası döner. Bu, skin vertex/silhouette collision garantisi değildir; radius
çizilmiş tutamı kapsayacak proxy olarak ayarlanır. Self collision, impulse/friction,
elliptic/sheared/reflected/tilted metric ve Z'de çarpışma ayrı adapter ister.
Rüzgârın sürdüğü yüzey/collider, IK veya başka zincir root'unda feedback reddedilir.

Sıra: authored input → F1 → planar secondary → raw contact input üzerinde
fixed-bone kayıtlarıyla son PivotLink. Önceden çözülmüş rig ikinci kez FK'ya
uygulanmaz. Skin/render/bounds aynı son map'i alır. Clone ormanındaki node ve
collider kimlikleri remap edilir; kemik silinirse controller kaldırılır, Undo
kaynağı geri getirir. Native kaynak/portable sınırları aynı doğrulamayı kullanır.

`bone-strands-2d` mevcut playback sürümlerinde unsupported'tır. Basic runtime
ve animated SVG reddeder; static SVG seçili kareyi çözer, raster desteklenir.
Yeni MCP tool veya otomatik dense bake komutu bu profilin parçası değildir.

Görsel kabul: `scripts/perf/strand2d.mjs` gerçek StrandControls, Editor Undo,
CanvasRenderer ve dokulu weighted mesh kullanır. Rüzgâr X=2500'de 700 ms:
root (180,40), üç segment 30 px, kök vertex drift 0; tutamın en büyük vertex
hareketi yaklaşık 42.29 px. Kaynak saç hareket anahtarı yoktur. Wind pulse
1000 ms'de bittiğinde 6000 ms'de başlangıç pozuna sönümlenir. Apply/Undo/Redo,
JSON roundtrip ve PNG 360×240 warning 0 doğrulandı. Bu tam karakter/film kabulü
veya uzaysal saç fiziği değildir.

W1 doğrulama: birleşik `npm test -- --maxWorkers=2` 612 dosya / 4368 test
geçti; son eklenen parent-metric/driver-plane kontrolüyle odaklı 7 strand +
3 gerçek GLB loader testi de geçti. Önceki eşzamanlı kontrolün zaman aşımı
kayıtları başarı sayılmadı; hafif source-validation bağımlılığı ayrıldı ve
yeniden doğrulandı. MCP/Next derlemeleri ve sibling compatibility kontrolü geçti.

## Z1 — sabit topolojide gerçek vertex Z ve uzaysal Bend/Twist

Public kaynak/komut girişi `src/lib/mesh2d/spatial25d/index.ts`; hafif kabul
ve kanal sınırı `validation.ts`, `channels.ts` dosyalarıdır. `Mesh2DData.spatial`
v1 yalnız sıralı stable vertex ID, topology hash, yerel Z piksel değerleri ve
üç envelope taşır. Topoloji, eski XY positions ve UV buffer'ları değişmez.
Sıralama/hash değişirse açık clear/rebind gerekir; aynı vertex sayısı yeterli
değildir. En çok 65536 vertex, ±100000 px kaynak Z ve 32 uzaysal işlem vardır.

Edit → Vertex depth · 2.5D içinde Enable vertex Z controls kullan. Bu panel
Perspective inspection ve mevcut kamera ister; eski optik kamera native komut
yayınında v2'ye yükselir, sıfır derinlik framing'i korunur. Output perspective
ayarından bağımsızdır: Flat inspection Z'yi silmez, düzenlemeyi kilitler ve
çıktı kamerayı kullanmaya devam eder. Generic authoring kabulü de spatial
kaynak/anahtar/driver değişimini Flat'te reddeder; yalnız disabled input değildir.

Point edit modunda izdüşen vertex'e tıkla veya ID filtresinden seç. Shift/Ctrl
seçime ekler/çıkarır; Cmd/Ctrl+A tüm stable vertex'leri seçer. Bu kontroller
katlanmış/arka vertex'leri de gösteren **x-ray** editor chrome'dur, render'a
girmez. Near düzleminin arkasındaki noktalar gösterilmez. Local vertex Z ile
Apply selected Z tek Undo kaynak değişikliğidir. Z sürükleme gizmo'su yoktur;
XY/pivot/affine araçları Flat'te çalışır. Çoklu seçim aynı Z değerini atar.

Modifier stack'in mevcut Add Mesh modifiers menüsündeki Bend · 2.5D veya
Twist · 2.5D kullanılır. Axis, local origin X/Y, signed extent ve maximum angle
statik tarif ayarlarıdır; Execute mevcut modifier komutunu çalıştırır. Signed
extent yön seçer, mutlak değeri en az .01 px'dir; açı ±720 dereceyle sınırlıdır.
Bend XZ/YZ'de dairesel merkez çizgisi ve normal, Twist gerçek eksensel XYZ
dönüşüdür. Aralık dışı Bend terminal teğeti sürdürür, Twist son açıyı korur.
Bu matematik teknik Mesh2D referansının §8.4 merkez çizgisi yaklaşımını kullanır;
planar radial twist yerine açık uzaysal adaptördür. Küçük açılarda series
hesabı sıfıra bölünmeyi ve çıkarma hassasiyet kaybını önler.

Bu iki modifier genel registry/ModifierStackService içindedir; ayrı bir ikinci
runner yoktur. Sayısal sıra: planar modifier sonucu → mevcut weighted skin →
vertex Z × global envelope → sıralı uzaysal recipe → layer model → kamera.
Planar Edit Mesh işlemleri uzaysal suffix'ten önce yerleştirilir. Suffix'ten
sonra başka planar modifier açıkça reddedilir; planar Bake XYZ'yi silmek yerine
hata verir. Uzaysal recipe kaynak/Undo içinde küçük düz veridir; runtime nesnesi,
Three matrix'i veya frame buffer'ı scene JSON'a yazılmaz.

Set selected Z key ve Key envelope mevcut Timeline key identity/ownership
yolunu kullanır. Z vertex kanalı `mesh2d.spatial.z.<index>` yalnız exact stable-ID
binding içinde geçerlidir. Global `envelope` 0–1, `bendEnvelope`/`twistEnvelope`
−1–1; açı/offset ağırlıklandırılır. Per-vertex ve üç envelope numeric expression
kabul eder; metadata/recipe animasyon kanalı değildir. Bir işlemde en çok 4096
vertex key eklenir; bütün yüzey animasyonu için envelope kullanılabilir.
Anahtar zamanı seçilen Timeline'ın local ms değeridir. Animated/driven kanalın
Apply ile ezilmesi ve driver/key varken binding'in kaldırılması reddedilir.

Minimal native kullanım (bağlı camera + independent Mesh2D sahnesinde):

```ts
import { makeMeshDepthCommand } from '@/lib/mesh2d/spatial25d'
const bind = makeMeshDepthCommand(scene, meshId, { kind: 'bind' }, 'perspective')
const bound = bind.execute(scene)
const vertex = bound.layers.find(l => l.id === meshId)!.mesh2d!.geometry.topology.vertexIds[0]
const edit = makeMeshDepthCommand(bound, meshId,
  { kind: 'setZ', vertexIds: [vertex], z: -80 }, 'perspective')
const next = edit.execute(bound) // native editor'da dispatchCommand(edit)
```

`SpatialMesh` borrowed immutable kaynaktan local XYZ hesaplar; kendi dense cache'i
yoktur. `projection.ts` ve SpatialFrame gerçek üçgenlerle near-clipped bounds
ve nearest double-sided ray hit hesaplar. Renderer aynı XYZ/indices ile gerçek
BufferGeometry çizer; düz kartın ters homography'si kullanılmaz. UV placement,
fit/offset/flip ve skin rest bounds mevcut `Mesh2DTextureMapping` yardımcılarından
gelir; eski Canvas UV yolu da aynı source-point/triangle-basis sözleşmesini kullanır.
Tek-pixel saydam image border dış UV'lerin transparent kalmasını sağlar.
Canvas surface ve GPU XYZ/UV/index/texture bütçeleri allocation öncesi kabul
edilir; texture/material/geometry/lease başarıda ve hatada dispose edilir.

İlk görünüm profili unlit, çift taraflı **mesh UV texture veya solid fill**'dir.
Ekran maskesi/effect izolasyonu ve binary XY clip ayrı adapter ister ve açıkça
reddedilir. Normals/tangents veya ışıklı PBR kalitesi bu unlit profile dahil
değildir. Opaque/cutout depth test uygulanır; yarı saydam kesişimlerde mevcut
sorted-alpha sınırlaması sürer. Kaynak çizim hâlâ kalınlıksız yüzeydir. Z skin'i
gerçek hacimli 3D rig'e çevirmez; planar kemikler de XYZ collider olmaz.

Independent Copy kaynak Z/recipe'yi korur; Instance açıkça reddedilir. Portable
JSON kaynak kabulünü yeniden çalıştırır, komut Undo layers/composition referanslarını
geri getirir. Raster çıktı desteklenir. `vertex-depth-25d` yayımlanmış Player/runtime/
SDK sürümlerinde unsupported olarak manifest'e kaydedildi. Basic runtime ve
perspektif SVG sessiz düzleştirme yapmaz. Yeni MCP tool ismi eklenmedi.

Görsel kabul: `scripts/perf/spatial-mesh.mjs` gerçek SceneCanvas, native seçim,
MeshSpatialControls, ModifierStackPanel ve Editor Undo kullanır. 195 vertex'li
UV çiçek üzerinde zero-Z eski/yeni backend 24 interior/alpha pixel kanalında
eşleşti. Y ekseninde bottom-origin −140 px extent / 70° Bend çiçeği derinliğe
büktü; 80° Twist ve 1→0 envelope anahtarları 500 ms'de .5 verdi. Vertex Z
0→−300 anahtarı 500 ms'de −150 ve kamera derinliği 850 px verdi. Gerçek
izdüşen vertex tıklama, Apply/Undo/Redo, portable roundtrip, Flat Z/recipe kilidi
ve Flat inspection sürerken perspective PNG 400×300 / warning 0 doğrulandı.
Bu fixture bütün Ada/Piko karakterlerinin üretim kalite kabulü değildir.

Z1 birleşik kabulünün kaynak commit'i **`1a3b702b`** (`codex/editor-v0.6.2`):
`npm test -- --maxWorkers=2` **614 dosya / 4383 test**, `npx tsc --noEmit`,
`npm run mcp:build`, `npm run build` ve `npm run compat:check -- --workspace ..`
geçti. Bunlar F1/D1/W1 ve mevcut Texture değişikliklerini içeren entegre ağaçta
çalıştırıldı. Spatial testler eski planar modifier/UV/kamera davranışına ek olarak
otomatik strand → skin → XYZ sırasını ve immutable kaynak korumasını doğrular.
MCP'nin mevcut CJS `import.meta` worker uyarıları, Next'in mevcut application
version export ve eski Browserslist veri uyarıları sürer; derlemeler exit 0'dır.
Player/SDK'da yeni capability unsupported kaydı bir oynatma kabulü sayılmaz.

## Açık kalan kapsam

- **D2:** Deforme yüzeyin UV'sine bağlı dinamik iz ve malzeme tepkisi;
  seam/overlap/ayna/shared/unique kabulü.
- **D3:** Maskeden fiziksel çökme ve güncel yüzeyi kullanan contact/collider.
- W1'in uzaysal collider/saç salınımı, tam vücut/heel-toe çözümü ve bütün film
  A1 birleşik üretim kabulü mevcut sınırlı profillere dahil değildir.
- Video Editor ve ertelenmiş Texture Mode işleri bu teslimde ilerletilmedi.
