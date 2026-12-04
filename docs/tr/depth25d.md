# 2D editöründe 2.5D kartlar ve perspektif kamera

28 Kasım 2026. Bu oturumun çalışma dalı `codex/editor-v0.6.2`.
v0.6.0 entegrasyonunu diğer oturum yürütür; eski aday commit'lerinin kabul
kayıtları tarihsel sonuçlardır, yeni dalda birleşik kabul yerine geçmez.
Bu özellik mevcut 2D viewport'un seçeneğidir; bağımsız 3D çalışma alanını,
`scene.mode`, eski `Transform` veya `Matrix2D` sözleşmesini değiştirmez.
Resim bir karttır: X/Y eğimi hacimli karakter, yan/arka çizim veya per-vertex Z üretmez.

## Kullanım ve görünüm/çıktı ayrımı

1. **Viewport projection → 2.5D · Perspective** seç. Kayıtlı kamera yoksa
   editör geçici bir önizleme kamerası kullanır.
2. **Depth** panelindeki **Perspective output**, projeye kaydedilen çıktı
   kamerasını açar/kapatır ve gerekirse bir **2.5D Camera** oluşturur.
   **Viewport projection** ise yalnız editör incelemesidir;
   Undo, source revision veya JSON'a yazılmaz. Düz görünümde çalışırken çıktı
   perspektif kalabilir; perspektifte incelerken çıktı düz kalabilir.
3. **2D · Flat view** seçildiğinde **Depth** paneli kapanır. Derinlik, X/Y eğimi, kamera pozu ve bu kanalların
   anahtarlarını salt okunur yapar. Ortak editör komut ve transaction sınırı da
   kilidi uygular; Inspector/Timeline/MCP komutları kilidi aşmaz. Silme, Undo/Redo,
   açma, oynatma ve mevcut veriyi taşıyan native Copy/Instance bundan ayrıdır.
4. Perspektifte seçili nesnenin yerel Z değerini **Properties → Transform → Depth**
   üzerinden düzenle. **Depth → Layer depth range** yeni Z değerlerini ve key'leri
   sınırlar. Aralığın değiştirilmesi eski değerlere ve oynatmaya dokunmaz.
   Katman eğimleri Depth menüsündedir. Kamera için **Z**, optik **X/Y**, **X/Y/Z rotation**
   alanları vardır. Focal distance / Near clip statiktir.
5. Timeline seçip **Key** kullan. Kaynak sabit değeri değişmeden normal track
   oluşur; kimlik, easing, çakışma ve sürücü sahipliği mevcut `prepareSetKey`
   üzerinden korunur. Animasyonlu alana Apply yazmaz; aynı Timeline'da Key kullan.
6. Perspektifte gövde seçimi, serbest taşıma ve klavye nudge perspektifin tersini
   kullanır. Nokta, pivot, resize/rotate/scale gizmosu, skin boyama ve copy-drag
   için Flat view kullan. Normal Copy/Instance uzaysal kaynak değerlerini korur.

Pan/zoom inceleme araçlarıdır; optik kamerayı değiştirmez. Kamera silindiğinde
çıktı kapanır ve inceleme düzleşir. Undo kaynak kamerayı/çıktıyı geri getirir;
inceleme görünümü history dışında kaldığından gerekirse yeniden Perspective seçilir.
Kamera bağımsız boş grup olmalıdır; Instance/Group/Ungroup desteklemez.

## Kaynak, koordinatlar ve animasyon

- `composition.depth25d`: `{schemaVersion:1|2, enabled, cameraId}`. Yokluğu eski
  2D davranışıdır. V1 paralel düzlemler ve Z kamera için eski affine yolunu korur.
- `layer.depth25d`: `{z, tiltXDeg?, tiltYDeg?}`. Z piksel, eğimler derece; eksik
  eğimler sıfırdır. V1'de Z toplanır. V2'de çocuk Z'si/eğimi ebeveynin uzaysal
  dönüşümünden geçer; eğilmiş ebeveynde dünya Z'si basit bir toplama değildir.
- `layer.camera25d`: `{schemaVersion:1|2, focalLength, near, positionX?, positionY?,
  rotationXDeg?, rotationYDeg?, rotationZDeg?}`. Aynı grubun `depth25d.z` alanı
  mutlak optik Z'dir. Optik XY kompozisyon merkezinden ofsettir; eksik alanlar 0.
  **Eski kamera grubu `transform.x/y/rotationDeg` optik değildir.** Bu alanları
  okumaya başlamak eski projelerin çerçevesini kaydırır; v2 de bunları yok sayar.
- Ek eğim/optik kaynak veya track ilk yazıldığında komut yayını v2'ye yükseltir.
  Portable dosya bunu açıkça v2 olarak taşır; v1'e eklenmiş eğim sessizce yutulmaz.
- Scalar yollar: `depth25d.z`, `depth25d.tiltXDeg`, `depth25d.tiltYDeg`,
  `camera25d.positionX/Y`, `camera25d.rotationXDeg/YDeg/ZDeg`.
  Kamera kontrolünde yalnız Z ve optik yollar geçerlidir. Focal/near anahtarlanmaz.

X sağ, Y aşağı, +Z uzağa; zaman kompozisyon/Timeline ms'dir. Kamera varsayılanı
Z=-1000, focal=1000, near=1; Z=0 görüntüsü 1:1'dir. Katman matrisi
`T(x+anchorX,y+anchorY,z) × Rz × Ry × Rx × Sxy × T(-anchorX,-anchorY,0)`.
Kamera `T(centerX+positionX,centerY+positionY,z) × Rz × Ry × Rx`;
view bunun tersidir. Kamera uzayında `screen = center + focal*XY/Z`.
Yalnız pozitif, near önündeki noktalar görünür. V2 yakın düzlemi çokgeni bölmeden
önce kırpar; kısmen geçen kartın tamamını gizlemez veya arka noktaları aynalamaz.

Kaynak/key scalar sınırı ±1.000.000, focal/near 1..1.000.000. Runtime
scalar overshoot aynı sınıra kırpılır; kaynak ve anahtarlar değiştirilmez. Eski 2D IK/link/path
ve Mesh2D skin önce planar hesaplanır; sonuç kart dokusuna çizilir. Kart eğimi
kemik solver'ını veya skin inverse bind'ini 3D hale getirmez.

## Modül sahipleri ve yaşam döngüsü

- `depth25d/SpatialFrame.ts`: saf 4x4 model/view/projection, homografi tersi,
  near clipping ve ebeveyn XY düzleminde taşıma. Three yalnız matematik türleri
  burada kullanılır; DOM/GPU yoktur. Kaynak ve override immutable, matris memo'su
  tek kareye aittir. Matris dönüşleri borrowed; değiştirilmemelidir.
- `render/depth25d/SpatialFrameAdapter.ts`: mevcut `resolvePlanarDisplayTransform`
  ile path/rig/animasyon hesabını bağlar. Weak scene/override cache zamanı da içerir.
- `render/depth25d/SpatialCards.ts`: coplanar grupları bir kartta izole eder;
  yalın transform gruplarındaki bağımsız düzlemleri ayırır. Desteklenmeyen birleşimi
  açık hata ile reddeder; görüntüyü sessizce düzleştirmez.
- `render/depth25d/SpatialCardRenderer.ts`: mevcut `CanvasRenderer.renderSingleLayer`
  görünümünü yönetilen Canvas yüzeyine çizer; düzlem geometrisini bağımsız WebGL
  adapter ile perspektif UV/depth test kullanarak çizer. ModelComposition veya
  3D workspace açılmaz. Canvas leases ve kare texture/material/geometry'leri
  senkron bırakılır. `GpuStorageOwner`/ortak bütçe tahsisten önce giriş yapar;
  idle/pressure/context loss/dispose aynı temizliği kullanır. Donanım/bütçe/texture
  boyutu hatasında kaliteyi sessizce düşüren affine fallback yoktur.
- `planLayerSurfaceRegion` mevcut native stroke/effect halo hesabını yeniden
  kullanır; kart yakalama için artboard dışına taşan açık `unclipped` seçeneği
  vardır. Sertifikalı bounds olmayan procedural çizimler pre-projection
  kompozisyon alanında yakalanır; boş kontrol grupları kart tahsis etmez.
  Normal 2D effect yüzeyleri eski kırpma davranışını korur.
- `geometry/resolveLayerWorldBounds` ve `renderer.hitTestLayersAt`: aynı uzaysal
  kareyle near kırpılmış muhafazakâr bounds ve ters homografi body picking.
  Opaque kartlarda hit noktası yakınlığına göre seçim; eşitlikte kaynak sıra.
- `canvas/math/perspectiveMove`: seçim kökü, lock/driver admission için mevcut
  planar hazırlığı kullanır; ayrı uzaysal taşıma hedefi yakalar. Perspektif hiçbir
  zaman Matrix2D gibi sunulmaz. Ekran delta'sı sabit local Z'de **ebeveyn XY**
  düzlemine geri çözülür; projected scale/XY kaynak olarak kaydedilmez.
- `depth25d/authoringView` + `useEditorState`: geçici inceleme, ortak edit kilidi,
  komut/preview/commit admission. PNG/video kaynağı asıl composition ayarıdır.
- `editor/depth25d/Depth25DActions`: UI/native MCP aynı atomik komut ve key yolunu
  kullanır. `SpatialFrame` bir keyframe evaluator veya solver alternatifi değildir.

Eski S3A girişleri `depth25dFrame`, `resolvePlanarLayerWorldMatrix` korunur;
legacy düz/parallel çizim yolu çalışmaya devam eder. Aktif depth'te eski group
LOD kullanılmaz. JSON/Undo matris, DOM, yoğun GPU buffer veya runtime sınıf tutmaz.

## Native API örneği

`configure_depth25d` için fresh `get_scene`, revision/readToken ve batch/plan
kuralları aynen geçerlidir. `viewportMode` geçici inceleme; `enabled` çıktı ayarıdır.
İlk kamera oluşturma açık `enabled:true` ile yapılır. Exact şema capabilities'ten okunur.

```json
{"enabled":true,"viewportMode":"perspective","cameraZ":-1000}
{"layerId":"character-id","tiltYDeg":25,"tiltXDeg":-8}
{"cameraX":0,"cameraRotationYDeg":0,"timelineId":"shot-id","timeMs":0}
{"cameraX":100,"cameraRotationYDeg":-8,"timelineId":"shot-id","timeMs":2000}
{"viewportMode":"flat2d"}
```

Son satır çıktı kamerasını ve kaynak revision/history'yi değiştirmez.

QuickJS içinde `scene.configureDepth25D({layerId:'character-id',z:50})`
aynı kaynak komutunu kullanır. `viewportMode` için önce native araçla
Perspective görünümüne geçilir. Script değişiklikleri kaynak planına girer.

## Çıktı ve açık sınırlar

Portable save/load, native raster PNG/video güncel kaynak renderer'ını kullanır.
Basic runtime/SVG aktif perspektifi reddeder. Web JSON v2 için `depth-25d` ve
`spatial-cards-25d` gereksinimlerini bildirir; yayınlanmış Player/runtime/SDK
sürümleri manifestte hâlâ `unsupported`. Kaynak kodda çizilebilmesi yayınlanmış
paket kabulü değildir. Bağlı 3D modun davranışı değişmez.

- Kartlar per-vertex XYZ, kalınlık, hacim, arka/yan çizim, Bend/Twist veya 3D IK üretmez.
- Opaque kesişimler depth testlidir; yarı saydam kesişen düzlemler standart sıralı
  alpha blending kullanır. Order-independent transparency uygulanmadı.
- Ayrı uzaysal çocukları olan grupta ortak maske/efekt/opacity izolasyonu,
  source-over dışı card blend ve canlı temporal motion blur açıkça reddedilir.
  Çocuk local Z/eğim değerleri sıfır kalan grup, aynı 2D kompozit yolu ile
  maskelerini/efektlerini korur. Eşit fakat sıfır olmayan çocuk Z
  değerlerinin ortak kartta birleştirilmesi bu sürümde yapılmaz.
- Eğimli hiyerarşinin keep-world reparent/ungroup işlemi uzaysal bake olmadan
  reddedilir. Script `keepWorld:false` kasıtlı local taşıma içindir. Eğim veya
  animasyon sessizce kaybedilmez. Statik paralel toplam Z korunması sürer.
- Perspektifte düşük seviyeli affine geometri/gizmo düzenlemesi için Flat view
  gerekir. Seçim çerçevesi muhafazakâr AABB'dir; eğimli quad handle değildir.

## Kabul kayıtları

S3A geçmiş adayı: `8262841f9e13a62c3c61acdd8c8986e3404acba8`;
605 dosya / 4.328 test, build, MCP build ve uyumluluk kontrolü geçmişti.
Güncel kart/kamera adayının kabulü aşağıya commit'e bağlı olarak eklenir.
Kaynak fixture kabulü paketli Electron/SDK dağıtım kabulü değildir.

### Kart/kamera kabulü — 28 Kasım 2026

Uygulama adayı: `bc710e82d64708268f689dfbda956e68a5eb95c7`.
Bu kaydı ekleyen sonraki commit yalnız dokümantasyonu değiştirir.

| Kontrol | Sonuç |
| --- | --- |
| `npm test -- --maxWorkers=4` | 607 dosya / 4.338 test geçti; 70.28 s. |
| `npm run build` | Geçti; production çıktı, lint ve TypeScript tamamlandı. |
| `npm run mcp:build` | Geçti. |
| `npm run compat:check -- --workspace ..` | Geçti; `spatial-cards-25d` yayınlanmış paketlerde `unsupported`. |
| `npx tsc --noEmit --pretty false` | Geçti. |
| `git diff --check` | Geçti. |
| Gerçek SceneCanvas / native PNG | X/Y kart eğimleri, optik kamera XY ve XYZ dönüş anahtarları; 0/1000/2000 ms; gövde seçimi, sürükleme ve Undo; portable round-trip; flat panel kilidi kontrol edildi. |
| Görünüm/çıktı karşıt durumları | Flat incelemeden perspektif PNG ve perspektif incelemeden flat PNG: 800×500, iki çıktı da 0 exporter uyarısı. |

Birim kontrolleri v1→v2 paralel çerçeve eşitliği, homografi tersi, near geçişi,
edge-on ret, nonuniform/eğimli ebeveynde tam ekran delta'sı, eksik optional
kanala key, enterpolasyon, kaynak/anahtar round-trip, clone ve komut/transaction
kilidini kapsar. Native batched kamera oluşturma, salt görünüm komutunun
revision/history değiştirmemesi ve flat görünümde değişmeden kopyalanan depth
kabulü de doğrulandı. Testler tam karakter/yüz/saç filmi üretim kabulü değildir.

Production build'deki mevcut `applicationBuildInfo.ts` named JSON import ve
MCP build'deki Chamfer/Fillet/Outline worker CJS `import.meta` uyarıları sürer.
Yeni production/MCP hata yoktur. Paketli Electron smoke komutu bu checkout'ta
bulunmadığından paketli masaüstü kabulü iddia edilmez. Yayınlanmış SDK/Player
kabulü de yapılmadı. Özel fixture sekmeleri ve HTTP sunucusu kapatıldı.
