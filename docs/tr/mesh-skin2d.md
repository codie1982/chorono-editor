# Ağırlıklı Mesh2D skin, esnek nesneler ve 2.5D

27 Kasım 2026. Kullanıcı onaylı programın uygulama kaydı.
Bu oturumun çalışma dalı: `codex/editor-v0.6.2`; başlangıç: `7d0bebe0`.
v0.6.0 entegrasyonunu diğer oturum yürütür; aşağıdaki eski aday/dal kayıtları
tarihsel doğrulama bilgisidir ve yeni hedef sürüm ilan etmez.
v0.6.0 ve v0.7.0–v0.9.0 kapsamları bu çalışmayla değiştirilmez.

## 28 Kasım kapsam düzeltmesi — sprite/skin ve üretim araçları

Kalan yazılım işleri ve yeni Texture/Image/Sprite, Video Editor, ayak teması,
otomatik rüzgâr, vertex Z ve kalıcı yüzey maskesi/deformasyon teslimlerinin
**güncel uygulama sırası** [birleşik üretim ve yüzey planındadır](production-authoring-and-surface-plan.md).
Aşağıdaki S0–S7 kimlikleri tarihsel dilimleri izler; yeni sırayla karıştırılmaz.
Sprite veya mevcut skin/key ile yapılabilen baş/yüz/saç/eklem hareketleri
motor eksiği değildir. Karakter çizimleri ve ağırlık/poz hazırlığı üretim işidir.
Corrective/pose authoring ve genel full-body araçları, bu üretim yönteminin
zorunlu önkoşulu olarak tutulmaz.

## Durum ve teslim sırası

| Dilim | Durum | Kabul / kalan iş |
| --- | --- | --- |
| S0 — durum düzeltmesi | Uygulandı | Mevcut Link & IK ve Mesh2D/cache temelleri yeniden yapılacak iş değildir. |
| S1 — planar skin çekirdeği | Uygulandı; skin dilimi kabulü geçti | Inverse bind, dört etki, envelope, UV/topoloji korunumu, ortak render/bounds/picking, clone/save/load ve tanılar. |
| S2 — ağırlık authoring | Uygulandı; skin dilimi kabulü geçti | Sayısal vertex ağırlıkları, Add/Subtract/Replace/Smooth viewport fırçası, kilitler, otomatik başlangıç dağılımı, tek Undo ve native MCP/Script. |
| S3 — 2.5D | Paralel Z + eğimli kart/kamera uygulandı; vertex XYZ/Bend/Twist bekliyor | [Görünüm/çıktı ayrımı, depth kilidi, X/Y eğim ve kamera pozu](depth25d.md). Kart renderer perspektif UV/depth test kullanır; per-vertex hacim üretmez. |
| S4 — kumaş ve sıvı | Mevcut V10-3/V10-4/V10-5 planları | Solver/backend kapıları, pin/field/collider, farklı typed cache'ler ve uçtan uca bake. |
| S5 — karakter/temas | F1 bekliyor; genel ileri rig ayrı | Mevcut IK korunur. Ayak plant/lock/release ve sınırlı pelvis telafisi geliştirmedir. Sprite/skin ile yüz/poz hazırlığı üretim işidir; corrective/ileri full-body ayrı isteğe bağlı araçtır. |
| S6 — esnek zincirler | Bekliyor | Rüzgârla sürülen açısal esneklik, sönüm, hareketli kök, collider ve deterministik bake. Bütün kumaş solver'ına bağımlı değildir. |
| S7 — birleşik üretim kabulü | Bekliyor | Ada/Piko sprite+skin üretimi, çim/saç/kol, temas/iz, Texture/Sprite ve Video Editor iş akışı, paket sürümlü Player/SDK ve final render kanıtı. |

Son skin adayında 604 test dosyası / 4.316 test geçti. Production build (lint ve
TypeScript dahil), MCP build ve workspace compatibility kontrolü de geçti.
Özel tarayıcı fixture'ında 0/1000/2000/4000 ms dokulu çiçek, sayısal ağırlık
değişimi, tek stroke/tek Undo ve portable round-trip gözlendi. Animasyon
anahtarlı kemik pozlarıdır; rüzgâr fiziği veya iki hikâyenin üretim kabulü olarak
sunulmaz. S0–S2 dışındaki programın tamamlandığı anlamına gelmez.

### Aday kabul kaydı — 28 Kasım 2026

Kaynak aday: `976166f614090e0a145642f5ef2664779bf2e6c9`,
`codex/editor-v0.10.0`. İlk uygulama: `246af19f`; sonraki düzeltme çıktı
karelerindeki animasyonlu singular kemik/mesh matrislerini de reddeder.
Aşağıdaki kontroller bu adayın kaynak ağacında çalıştırıldı; bu kaydı ekleyen
sonraki commit yalnız bu belgeyi değiştirir.

| Kontrol | Sonuç |
| --- | --- |
| `npm test -- --maxWorkers=4` | 604 dosya / 4.316 test geçti, 61.39 s. |
| `npm run build` | Geçti; lint, TypeScript ve production çıktı tamamlandı. |
| `npm run mcp:build` | Geçti. |
| `npm run compat:check -- --workspace ..` | Geçti; yayınlanmış paketlerde skin desteği `unsupported`, kayıt dışı sibling'lar `unverified`. |
| `git diff --check` | Geçti. |
| Production renderer/panel/fırça fixture | 0/1000/2000/4000 ms, numeric edit, paint/Undo, portable round-trip ve console kontrol edildi. |

Build uyarıları: bu dilimde değiştirilmemiş `applicationBuildInfo.ts` named
JSON import uyarısı; MCP CJS bundle'da Chamfer/Fillet/Outline worker'larının
`import.meta` uyarıları. Bunlar giderilmiş gibi raporlanmaz.
Bağlı kullanıcı projesinde canlı MCP/ana dock kabulü, gerçek final-film render'ı,
SDK paket kabulü ve S3–S7 tamamlanmış değildir. Özel test sunucusu/sekmesi kabul
sonunda kapatıldı; tekrar üretim komutu aşağıdadır.

## Skin sözleşmesi ve girişler

Public domain girişi `src/lib/mesh2d/skin2d/index.ts`; native command ve MCP
metadata sahibi `src/lib/editor/geometryAuthoring/MeshSkinActions.ts`.
Edit dock içindeki `MeshSkinPanel` ve canvas `SkinWeightOverlay` aynı authoring
hesaplarını kullanır. Var olan `pivotLink2d` ve `twoBoneIK2d` anlamları değişmez.

`Mesh2DData.skin` v1; topology hash, rest identity, bone layer ID'leri,
mesh→bone inverse bind matrisleri, vertex ID başına en fazla dört göreli etki,
vertex/genel envelope ve kilitli bone ID'lerini saklar. Per-frame pozisyonlar,
GPU nesneleri ve UI fırça durumu ordinary scene JSON/Undo içinde tutulmaz.

Mesh ve kemikler, Link & IK gibi, **aynı üst grubun bağımsız katmanlarıdır**.
Kemikler normal şekil veya boş grup olabilir. Path motion sahibi kontroller,
live instance'lar, Boolean kaynakları ve başka bir skin sahibi mesh kemik
olarak kabul edilmez. Ortak parent'ın dönüşü bir kez uygulanır. Yeni global
skeleton ağacı veya 3D rig oluşturulmaz.

X sağa / Y aşağı; local konumlar px, açılar saat yönünde derece; bind zamanı
composition-ms. UI bind işlemi görünen runtime/isolation override'larını
kullanır. Native/offline bind, açık composition zamanında bütün authored
timeline'ları ve authored parametre varsayılanlarını örnekler.

Bone bind matrisi `Cj = inverse(Bj_bind) × M_bind`; current mesh-local palette
`Pj = inverse(M_current) × Bj_current × Cj`. LBS sonucu
`q = Σ(weight_j × Pj × restPoint)`; son konum
`restPoint + meshEnvelope × vertexEnvelope × (q − restPoint)`.
Bağsız vertex rest pozunda kalır. Göreli ağırlıklar 0..1 ve toplamları 1'dir
(kaynak doğrulama toleransı 1e-6). Envelope, tek kemiğe %30 göreli ağırlık
yazıp normalize etmeyi beklemenin yerine kullanılan bağımsız etkidir.
Doğrusal karışım büyük eklem açılarında hacmi otomatik korumaz; sonuç ağırlık
dağılımına ve topolojiye bağlıdır. Dirsek/yanak için corrective morph ve derinlik
boyunca gerçek Twist bu dilimin uygulanmış yetenekleri değildir.

Sıra: statik geometry modifier stack → typed Timeline/parametre/link/IK
materyalizasyonu → live skin → mevcut object/parent render dönüşümü.
Skin, statik modifier evaluator'ına per-frame state sokmaz. Mutlak pozisyonlu
deformation clip ile live skin birlikte uygulanmaz. Gelecekteki bake yolu,
nihai konum klibini tekrar skin'lememelidir.

`materializeRenderScene` skin'i render, world bounds, hit-test ve Player'ın
ortak geometri yoluna uygular. Transient frame WeakSet'i tekrar skin'lemeyi
önler; kaynak ve evaluated pozlar birbirine yazılmaz. Bone silinmesi, parent
değişmesi, singular matris ve stale topoloji/rest açık tanı verir. Viewport
rest görünümünü koruyabilir; final raster admission bozuk skin'i reddeder.

## Düzenleme ve native API

1. Mesh'e yeterli Grid/Delaunay bölünmesi ekle ve topolojiyi sabitle.
2. Mesh seçiliyken **Add → Rigging → Bone** ile kökten başlayarak viewport'ta eklemleri işaretle.
   **Bind mesh** alanı seçili Mesh'i alır. **Preview weights** bütün sahne verisini koruyarak
   ilk kemiğin başlangıç ağırlıklarını gösterir.
3. İki veya daha çok segment için komşu **IK pair** ve **IK target** seçilebilir.
   Yeni hedef çizilen ucun başlangıç konumuna gelir. Var olan hedef seçilirse çizilen
   uç alt kemiğin yerel ofseti olarak kalır. **Create bone chain**, oluşturma ve
   otomatik bağlamayı tek Undo adımında uygular. Mevcut kontrol katmanlarını
   kullanmak için Edit → **Bind Bones** altında kemikleri seç.
4. Active bone seç; Vertex/Edge/Face seçimiyle sayısal ağırlık uygula veya
   **Paint and show weights** ile viewport'ta boya. Escape taslağı iptal eder.
5. **Pins** altında seçili vertex'leri veya bir sınır grubunu sabitle.
   Geçerli pinler Skin hareketi sırasında Mesh'in yerel rest konumunda kalır.
6. Kemik rotasyon/hedef kanallarını ve Skin Influence değerini mevcut Timeline
   üzerinden animasyonla. Kemik ve hedef işaretleri viewport rehberidir.

Otomatik ağırlık, bind uzayındaki segmentlere uzaklıktan en yakın dört etkiyi
önerir. Düzenleme yarıçapı en uzun segmentin %20'si, en az 1 local px'dir;
düzenlenmiş inverse-square dağılım normalize edilir. Sabit pinler, LBS
sonucunun yerine yerel rest konumunu kullanır. Bu, Mesh topoloji kitapçığının
§10.1, s.23'teki local LBS birleşimine uygulanır. Simülasyon kitapçığının
§XPBD, s.34–36'daki kinematik veya ters kütleli pin çözümü fizik ailesine aittir.
10 px yalnız bir kemiğe verildiğinde, o kemiğe %50 bağlı pinsiz komşu
5 px ilerler ve pinli vertex aynı yerel koordinatı korur.
Birbirine yakın bağımsız uzuvlar manuel bölge/ağırlık düzeltmesi gerektirebilir.

Fırça bir stroke boyunca her vertex için en büyük falloff'u bir kez uygular;
pointer event frekansı gücü katlamaz. Smooth, mevcut one-ring adjacency ile
değişmeyen giriş snapshot'ından hesaplanır. Kilitli ağırlıklar aynen korunur;
kalan etkiler normalize edilir. Beşinci etki sessizce atılmaz. Sahne stroke
sırasında değişirse taslak iptal edilir. Boyama ortasında kaynak/history
yazılmaz; pointer-up tek komuttur. Numeric kontroller fırçanın klavye alternatifidir.

- `bind_mesh2d_skin({layerId, boneIds, timeMs?, autoWeight?})`
- `edit_mesh2d_skin({layerId, operation, ...})`: `clear`, `autoWeight`,
  `replaceVertices`, `paint`, `configure`.
- `get_mesh2d_skin({layerId, timeMs?})`: source binding ve örneklenen tanı.

`replaceVertices` kayıtları `{vertexId, envelope, influences:[{boneId,weight}]}`
biçimindedir; eksik vertex'ler korunur. `paint` için `boneId`, `vertexIds`,
`mode`, `value` ve isteğe bağlı aynı sırada `falloffs` kullanılır.
`configure`, `envelope` ve `lockedBoneIds` düzenler. Kemik değiştirme için
görünen karede açık Rebind kullanılır; mevcut ağırlıklar yeniden başlatılır.

Isolated MCP script örneği; `stem`, `root` ve `tip` mevcut kardeş layer ID'leridir:

```js
const stem = scene.get('stem');
stem.geometry2d('bind_mesh2d_skin', {
  boneIds: ['root', 'tip'], timeMs: 0, autoWeight: true
});
stem.geometry2d('edit_mesh2d_skin', {
  operation: 'paint', boneId: 'root', vertexIds: ['grid:0:0'],
  mode: 'replace', value: 1
});
```

Native yazmalar mevcut revision/readToken/batch/dry-run guard'larını kullanır.
Script örneği yalnız QuickJS `run_script` üzerinden çalıştırılır. Source
geometry/topoloji değişince açık rebind gerekir; skin weight'ler yeni indislere
sessizce taşınmaz. Rig grubunu bağımsız Copy ile çoğaltmak kemik ve etki
referanslarını birlikte yeniden eşler; live Instance henüz desteklenmez.

## Uyumluluk, kabul ve kalan program

Portable scene kaydı binding'i korur. Güncellenmiş kaynak renderer/Player
yolunda skin değerlendirilir. Basic runtime export skin'i açıkça reddeder;
SVG adapter Mesh2D desteği sunmaz ve mevcut unsupported uyarısını verir.
Web export `mesh-skin-2d` gereksinimini bildirir. Yayınlanmış Player/Runtime/SDK
sürümleri için destek henüz doğrulanmadığından compatibility kaydı
`unsupported` olarak tutulur. Yeni paket sürümleriyle ayrı kabul gerekir.

Teknik testler: bind identity, karışık dönüşüm, envelope, çözülen IK pozu,
parent dönüşümünün bir kez uygulanması, lock/normalizasyon, stale/missing
bone, clone ID remap ve portable round-trip. Kaynak geometri ve UV immutable
kalmalıdır. Native kalite ve source authorization kontrolleri yeni araçları da kapsar.

Görsel fixture hazırlama: `node scripts/perf/mesh-skin.mjs /tmp/chorono-mesh-skin-qa`.
Gerçek production renderer/panel/brush kullanılır; bağlı kullanıcı belgesini
yüklemez/değiştirmez. 0, 1000, 2000 ve 4000 ms; paint/Undo ve portable round-trip
karşılaştırıldı. Kök kayması her örnekte 0.00000 px; 1000 ms bounds 248.9 × 279.4,
2000 ms 229.6 × 299.3, döngü sonunda başlangıçtaki 100 × 300 px. Paint sürüklemesi
tek Undo kaydı oluşturdu; Undo kaydı ve önceki ağırlıkları geri getirdi. Tarayıcı
console error kaydı boştu. Escape handler uygulanmıştır; stroke ortasında Escape
otomasyonu bu kabulde ayrıca ölçülmedi. Bu fixture karakter filmi kalitesi iddiası
değildir; gerçek ana editor dock etkileşimi ve Ada/Piko sahneleri S7'de kalır.

S3A'da 2.5D, eski Transform/Matrix2D'ye Z eklemeden [ayrı projeksiyon sözleşmesiyle](depth25d.md)
uygulandı. O ilk dilimde kamera yalnız Z'de hareket ediyordu. Güncel kart/kamera
dilimi ayrıca X/Y eğim, optik kamera XY/XYZ dönüş animasyonu ve ayrı inceleme/çıktı
sunar; v1 sahnelerin kardeş sırası/çerçevesi korunur.
Eğimli kartlar perspektif UV/GPU depth kullanır; yerel XYZ yüzey ve Bend/Twist hâlâ ayrı kabul kapısındadır.
Yeni F1/D1–D3/W1 dilimlerinde ayak teması, yüzey izi ve gerçek esnek zincir
hesabı geliştirilir. Corrective/ileri yüz rig'i ayrı authoring kapsamıdır; skin ağırlığı fiziksel sertlik olarak yeniden yorumlanmaz.
Çiçek/16 çim/kol/saç ile Ada/Piko provaları birleşik kabulün zorunlu parçalarıdır.

## Mesh2D dinamik yüzey maskesi

Dinamik Yüzey, bir Mesh2D katmanının görünümünü hareket veya partikül temasına göre
değiştirir. Zaman damgalı fırça olayları mesh dokusunun UV alanında saklanır.
Oynatma maskeyi kompozisyon zamanından örnekler. Bükülen vertex konumları
değişirken aynı UV üzerindeki iz yüzeyle birlikte hareket eder.

### Kullanım

1. 2D Graphics'te bir **Mesh2D Grid** ile bir hareket kaynağı oluşturun.
   Örneğin bir dikdörtgeni gridin üstünde 0 ile 1.000 ms arasında hareket ettirin.
2. Mesh'i seçin, **Properties → Dynamic Surface** bölümünü açın. **Paint**
   ön ayarını uygulayın ve dikdörtgeni listeden veya **Pick source in Canvas**
   ile seçin. **Tire Track** daha dar bir fırçayla yönlü iz üretir. Boyut ve
   mesafe kompozisyon pikseli, fırça kaydırmaları yönlü fırça eksenlerindeki pikseli,
   kuruma yarı ömrü milisaniye cinsindendir.
3. **Prepare Mask Preview** ile damgaları üretin ve zaman çizgisinde sonucu
   kontrol edin. **Apply Mask Bake** maskeyi tek bir geri alınabilir işlemde
   Mesh2D'ye bağlar. **Jobs & Bake** işin durumunu ve iptal seçeneklerini gösterir.
4. **Open UV Mask** sonucu Texture Mode'da açar. Bu görünümde zamana göre
   maskeyi inceleyebilir ve geçerli kareyi bağımsız bir PNG asset'i olarak
   kaydedebilirsiniz. Mesh üzerinde **Baked mask** ile sonucu açıp kapatabilirsiniz.

**Rain** ön ayarı, mevcut bir planar partikül playback bake'i ile ilk mesh
içi partikül örneğini kullanır. Doğrudan çarpışma verisini kullanmak için
**Particle hit** kuralını seçin ve simülasyonda bu Mesh2D'yi etkileşim hedefi
yapın. Emitter'ın uygulanan playback bake'i seçilen zaman aralığını
kapsamalıdır. Canlı Skin kullanan çarpışma hedeflerinde partikül solver'ı
önceden değerlendirilmiş bir Mesh2D deformasyon klibi gerektirir. **Follow source** seçilen anda tek damga gösterir. **Distance
trail** kat edilen mesafeye göre damgaları biriktirir.

### Veri ve çalışma süresi

- `src/lib/mesh2d/surfaceMask` kaynak tarifi, projeksiyon, bake, doğrulama,
  serileştirme ve maskenin sayısal oynatımına sahip. Geometri ve zaman
  değerlendirmesinde mevcut planar mesh, keyframe, skin ve partikül playback
  yollarını kullanır. Partikül solver'ı yüzey bake işi tarafından yürütülmez.
- Hareket yolu 60 Hz örneklerden oluşur. Mesafe kuralı ara damga zamanı ve
  konumunu örnekler arasında hesaplar. Damganın merkezi ve yön vektörleri
  o andaki deforme üçgenden barycentric ağırlıklarla rest UV'ye taşınır.
  Normalize UV sağa ve aşağı artar. Partikül playback zamanı yayına
  başlangıçla birleştirilir ve metre koordinatları kompozisyon pikseline çevrilir.
- `BakeService` ve mevcut executor kuyruğu hazırlık, iptal, eski sonuç tespiti
  ve Apply yaşam döngüsünü yönetir. Önizleme editör belgesine yazılmaz.
  Apply, değişmez v1 `meshSurfaceMask` asset'ini ve mesh bağını birlikte
  yazar. Undo önceki bağı ve asset listesini geri yükler. Sahne JSON'u
  damgaları tek taşınabilir asset içinde saklar. Atlas ve ara kareler
  kaynak belgeye veya undo kayıtlarına yazılmaz.
- Damgalar zaman sırasıyla uygulanır. Birikim `A + (1 − A) × a` ve kuruma
  `A × 2^(−Δt / yarıÖmür)` ile hesaplanır. Kuruma devre dışıyken
  kalıcı iz oluşur. Aynı zaman ve kaynak aynı sonucu üretir. Geriye
  aramada önceki bir ara durumdan veya boş maskeden yeniden örneklenir.
- Mesh renderer maskeyi mevcut UV üçgenleriyle Canvas2D yüzeyine çizer.
  Seçilen renk ya da görsel, mesh'in mevcut alfasını koruyarak temel görünümü
  kaplar. Bu işlem katman efektlerinden önce yapılır. Editör raster çıktısı
  aynı yolu kullanır. Dokunun mevcut konum/fit/flip ayarları maske UV'lerini
  değiştirmez.

### Destek ve kabul

İlk profil düz Mesh2D ve üretilmiş planar, örtüşmeyen, normalize UV
düzenlerini destekler. Uygulanabilir UV boyutları 128, 256 ve 512'dir.
Damga, örnek ve piksel işi için sınırlar vardır. Özel UV adaları, 2.5D ve
3D malzeme tepkisi, yükseklik/normal haritası ve maskeden fiziksel
deformasyon bu profilin kapsamı dışındadır. Yerleşik Player, Runtime
ve vektör çıktısı için destek durumu [uyumluluk matrisinde](../../compatibility/playback.json)
kayıtlıdır.

[Chorono Simülasyon ve Deformasyon Teknik Kitapçığı](references/Chorono_Simulasyon_ve_Deformasyon_Teknik_Kitapcik_v1.pdf),
iç sürüm 1.1, s. 24–26, 28–29, 47–49 ve 51–53.
Üçgen projeksiyonu ve rest UV örnekleme s. 24–25 ile, sabit örnek saatleri
ve geri arama s. 26 ve 28–29 ile, türetilmiş veri sahipliği ve kaynak
doğrulaması s. 47–49 ile, iş sınırları s. 51–53 ile eşlendi. Bu profil
yüzey görünümü için Canvas2D kullanır. Kitapçıktaki diğer solver ve
malzeme profilleri mevcut kabulün parçası değildir.

Bağımsız kontroller `surfaceMask.test.ts` içindedir. UV `(.3, .2)`,
örnek üçgen büküldüğünde `(30, 20)` konumundan `(50, 22)` konumuna taşınır.
Aynı texelde 0,4 ve 0,5 alfa birikimi 0,7'dir. Bir yarı ömür sonra 0,35
elde edilir. Sekiz bit alfa örnekleri sırasıyla 178 ve 89'dur.

v0.6.0 çalışma ağacında 719 dosyada 5.162 test, TypeScript denetimi, MCP ve
Next derlemesi, sibling uyumluluk denetimi ve macOS ARM64 Electron paketlemesi
geçti. Paketli editörün deneme sahnesinde 13 hareket damgası üretildi.
Canvas ve Final Native PNG örneği aynı RGBA değerini verdi (196, 98, 74, 255).
Skin ağırlıkları uygulandığında aynı örnek kompozisyonda (55, 78)
noktasından (125, 78) noktasına taşındı. Texture Mode zaman taraması, PNG
asset'i, Discard, Undo ve taşınabilir sahneyi yeniden açma denendi.
Ayrı sayısal testte 2 m/s hız, 0,1 m partikül yarıçapı ve 0,02 m collider
kalınlığı 445 ms temas üretti. Temas gövde kenarına geri taşındığında
damga UV (0, 0,5) konumuna düştü.

## v0.6.0 Mesh2D düzenleme ve modifier akışları

**Add → Mesh & Surface → Structured Grid** ile çizim aracını açın.
Viewport'ta iki köşe arasında sürükleyerek en ve boyu belirleyin. Shift kare
çizer. Snap iki köşeye uygulanır. Bıraktığınızda tek işlem kaydedilir. Tek
tıklama 240 × 160 px grid yerleştirir. Esc taslağı iptal eder ve çizimden çıkar.

Yeni grid bir yatay ve bir dikey bölümle başlar. Bölüm sayıları **Properties → Transform** içinde X/Y değerlerinin altındaki
**Horizontal Segments** ve **Vertical Segments** alanlarından düzenlenir.
Kaydedilmiş bölüm sayıları yüklemede korunur. Geçerli bir değişiklik grid
tarifini ve varsa modifier sonucunu aynı kaynak düzenlemesi içinde yeniler.
Pin, skin, deformasyon veya vertex Z bağıyla kullanılan rest geometri
yeniden bölümlendirme öncesinde bağın kaldırılmasını gerektirir.

### Mesh Edit

| Kısayol | Mod | Seçim |
| --- | --- | --- |
| 1 | Vertex | Tekil vertex veya çoklu seçim |
| 2 | Edge | Tekil kenar, Ring veya Loop |
| 3 | Face | Tekil yüz veya düz quad sırası |
| 4 | Border | Dış sınır ya da kapalı iç sınır (delik) |
| 5 | Object | Mesh'in tamamı |

Edge ve Face modlarında iki öğe arasında seçim yapmak için ilk öğeyi seçip
ikinciye Shift ile tıklayın. Edge modunda quad topolojisi yolu belirler.
En kısa iki yol eşitse **Edge Ring** veya **Edge Loop** seçimini açıkça
yapın. Ctrl/Cmd ile tek tek öğe ekleyip çıkarabilirsiniz. Vertex, Edge,
Face ve Border modlarında **Soft Selection** grafiği komşuların dönüşüm
ağırlığını gösterir. Falloff uzaklığı yerel piksel cinsindedir. Pinch ve
Bubble eğriyi değiştirir.

Vertex modunda **Weld**, eşik içindeki grupları ayrı ayrı ortalar.
**Target Weld** için önce taşınacak vertex'i, sonra yerinde kalacak hedefi
seçin. **Extrude** sınır köşesini dışa uzatır ve **Chamfer** dışbükey sınır
köşesini iki kenar boyunca keser. Her işlem mevcut **Edit Mesh** tarifine
tek Undo adımı olarak girer. Kaynak ve doku koordinatları, geçerli
geometri güncellemesiyle birlikte serileştirilir.

Grid, sınır sırası ve vertex işlemlerinin sayısal sözleşmesi
[Mesh2D Topology v1](references/mesh2d-topology-v1.pdf) s. 6–7, 9–14, 25,
28 ve 32 ile eşlendi. İşlemler `MeshFaceTopology`,
`Mesh2DBoundaryRingExtractor` ve `MeshModelingTopology` üzerinden
yürür. 40 × 40 px karede 10 px Chamfer 50 px² alan çıkarır. Köşeyi
`(-5, -5)` konumuna uzatan Extrude 200 px² alan ekler. Bu değerler
`topologyEdit.test.ts` içinde üçgenlerin bağımsız alan hesabıyla doğrulanır.

### UV Map ve Dinamik Mesh

**Edit & Modifiers → Add modifiers → UV Map** ile planar doku
yerleşimini ekleyin. Seçili modifier üzerinde yerel piksel cinsinden
Offset, ölçek, derece cinsinden dönüş, normalize pivot ve Flip alanları
bulunur. UV gizmosunu seçip yerleşimi tuvalden düzenleyebilir, örnek
checker desenini açabilirsiniz. Gizmo ve gerçek doku aynı örnekleme
dönüşümüne dayanır. Önceden kaydedilmiş doku yerleşimi yeni UV'ler
örneklendikten sonra uygulanmaya devam eder.

**Tile** açıkken doku U ve V yönlerinde tekrarlanır. Bir UV bileşeninde
tekrar, örnekleme sırasında `u − floor(u)` ile aynı periyodik konuma karşılık
gelir. Örneğin −0,25 ve 0,75 aynı texel'i adresler. **Tile** kapalıyken
görüntü dışı alan saydam kalır. Örnek checker da aynı seçeneği izler.
Temas maskeleri kendi [0, 1] UV atlasını bir kez örnekler. Tile değişikliği konum, tepe kimliği, bağlantı ve UV sayılarını
değiştirmez. Canvas2D çizimi bir tekrar deseni kullanır. WebGL2 ve desteklenen
WebGL1 dokuları yerel repeat örnekleyicisini kullanır. Eni veya boyu ikinin kuvveti olmayan WebGL1 görüntüleri Canvas2D yoluna geçer. [Teknik referans](references/mesh2d-topology-v1.pdf) (s.19, 27).

**Dynamic Mesh** modifier'ını izi alacak mesh'e ekleyin. **Contact
targets** listesinden sahnedeki nesneleri ve playback bake'i uygulanmış
2D partikül sistemlerini seçin. **Contact pattern** için alfa kanallı
bir görsel seçildiğinde hedefin teması bu desenle çarpılır. **Prepare
contact map** önizleme üretir, **Apply contact bake** zamanlı maskeyi
sahneye bağlar. **Save contact map as PNG asset** o andaki gri tonlu
maskeyi kaydeder. Beyaz bölgeler Texture A'yı, siyah bölgeler Texture
B'yi gösterir.

Dynamic Mesh, `src/lib/mesh2d/surfaceMask` altında mevcut BakeService
yaşam döngüsünü kullanır. Değerlendirilmiş alıcı üçgenleri UV atlasına
yazılır. Atlas texel merkezleri üçgenin barycentric ağırlıklarıyla
güncel kompozisyon XY konumuna taşınır. Nesne hedefleri 60 Hz
örneklenir. Uygulanmış partikül kaydının aradaki geçerli tick'leri de
temas zaman sırasına eklenir. Ortak zamanlar tek örnek işlenir ve
partikül pozisyonu playback ile aynı önceki-tick kuralından okunur.
Temas örnekleri en büyük alfa değeriyle birikir ve v2 maske asset'ine
kaydedilir. Önceki Dynamic
Surface v1 kayıtları kendi oynatım yolundan okunur. İlk profil düz
Mesh2D üzerinde 128, 256 veya 512 texel atlası destekler. Bake boyunca
geometri deforme olabilir. UV düzeninin veya topolojinin değişmesi
yeniden bake gerektirir. Gerçek zamanlı renderer ve yerel raster
çıktısı aynı maskeyi örnekler.

Tarayıcı kabulünde 240 px genişliğinde bir alıcıya 48 px UV Map kaydırması
verildi. 400 ms'de kompozisyon (80, 100) px konumundaki partikül izi
128 × 128 atlasın (17, 80) texeline yazıldı. Temas öncesi, temas anı,
kaydırılmamış texel ve geri arama örnekleri sırasıyla 255, 0, 255 ve
255'ti. Sahne yeniden açıldığında UV kimliği korundu. Kaydırma 24 px'e
değiştirildiğinde raster çıktı maskenin yeniden bake edilmesini istedi.

Partikül içeren eski temas haritaları oynatılmaya devam eder. Yeni
örnekleme kuralını kullanmak için yeniden hazırlayıp uygulayın. İş
iptal edildiğinde veya temas girdileri değiştiğinde daha önce uygulanan
harita korunur. Aynı haritada farklı hızlarda partikül kayıtları varsa ara
tick'lerde yalnızca o anda ilerleyen kayıtlar okunur.
Örnekleme ve Apply yaşam döngüsü için [simülasyon kitapçığı](references/Chorono_Simulasyon_ve_Deformasyon_Teknik_Kitapcik_v1.pdf) s. 9, 24–26 ve 44–46.
