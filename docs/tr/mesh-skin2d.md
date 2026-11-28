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
2. Mesh ile aynı grupta kontrol katmanlarını kur; gerekiyorsa pivot link/IK bağla.
3. Edit → Skin weights: kemikleri seç; **Bind and initialize weights**.
4. Active bone seç; Vertex/Edge/Face seçimiyle sayısal ağırlık uygula veya
   **Paint and show weights** ile viewport'ta boya. Escape taslağı iptal eder.
5. Kemik rotasyon/hedef kanallarını mevcut Timeline üzerinden animasyonla.

Otomatik ağırlık, bind uzayındaki segmentlere uzaklıktan en yakın dört etkiyi
önerir. Düzenleme yarıçapı en uzun segmentin %20'si, en az 1 local px'dir;
düzenlenmiş inverse-square dağılım normalize edilir. Bu bir anatomik veya
kök-pin solver'ı değildir: sabit kök bölgesini ilgili kemiğe %100 bağla.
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
