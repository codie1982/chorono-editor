# S3A — 2D viewport içinde katman derinliği ve Z kamera

28 Kasım 2026. Entegrasyon dalı `codex/editor-v0.10.0`.
Bu dilim S3'ün paralel 2D katmanlar + yalnız Z kamera bölümüdür. Bağımsız
3D Modeling çalışma alanını açmaz, `scene.mode` değiştirmez ve eski
`Transform`/`Matrix2D` veri sözleşmesine z eklemez.

## Aday kabul kaydı

Uygulama adayı: `8262841f9e13a62c3c61acdd8c8986e3404acba8`.
Bu kaydı ekleyen sonraki commit yalnız dokümantasyon değiştirir.

| Kontrol | Sonuç |
| --- | --- |
| `npm test -- --maxWorkers=4` | 605 dosya / 4.328 test geçti, 79.48 s. |
| `npm run build` | Geçti; production çıktı, lint ve TypeScript tamamlandı. |
| `npm run mcp:build` | Geçti. |
| `npm run compat:check -- --workspace ..` | Geçti; yeni `depth-25d` özelliği yayınlanmış paketlerde `unsupported`. |
| `git diff --check` | Geçti. |
| Gerçek SceneCanvas + native raster | Opt-in/off, camera Apply/Key, layer Z, sürükleme/Undo, yakın düzlem/gizmo, portable round-trip, 1000/2000 ms PNG ve dar popover/Escape kontrol edildi. |

MCP build, değiştirilmemiş Chamfer/Fillet/Outline worker CJS `import.meta`
uyarılarını; production build, değiştirilmemiş `applicationBuildInfo.ts` named
JSON import uyarısını içeriyor. Bu uyarılar giderilmiş gibi raporlanmaz.
Kabul özel kaynak fixture'ında yapıldı; paketli Electron ve yayınlanmış SDK
kabulü değildir. Geçici HTTP sunucusu ve test sekmesi kapatıldı.

## Kullanım

1. 2D viewport'un sağ üstünde **Viewport projection → 2.5D · Z camera** seç.
   Kamera yoksa tek bir boş grup kontrolü, **2.5D Camera**, oluşturulur.
2. Yanındaki **Depth** düğmesini aç. **Camera Z (px)** değerini değiştir ve
   Apply kullan. Kamera merkezde sabit doğrultuda +Z'ye bakar; XY/orbit yoktur.
3. Normal bir nesne/grup seç; **Layer Z (px)** ile derinliğini değiştir.
   Pozitif Z uzaklaşır, negatif Z yaklaşır. Grup derinliği çocuklarına eklenir.
4. Timeline seç ve mevcut zamanda **Key Camera Z (px)** veya **Key Layer Z (px)**
   kullan. Normal Timeline kanalı `layers.<id>.depth25d.z` oluşur. Mevcut
   anahtarın kimliği/easing'i korunur. Literal Apply, animasyonlu veya sürülen
   kanalı ezmez; ilgili Timeline'da Key kullanılmalıdır.
5. **2D** seçimi düz görünümü geri getirir. Katman derinliği, kamera ve anahtarlar
   korunur. Zoom/Pan ayrı viewport araçlarıdır; kamera Z'sini değiştirmezler.

Focal distance ve Near clip statik piksel ayarlarıdır. Varsayılan kamera
Z=-1000, focal=1000, near=1; Z=0 düzlemi 1:1 görünür. Kamera silinirse aktif
görünüm atomik olarak 2D'ye döner; Undo kamerayı ve görünümü birlikte geri getirir.
Kamera bağımsız boş grup kalmalıdır; Copy desteklenir, Instance/Group/Ungroup
kameraya uygulanmaz. Scene Explorer üzerinden seçilebilir; görünür sahne gövdesi
ve XY gizmosu yoktur.

## Veri ve matematik sözleşmesi

- `composition.depth25d`: `{schemaVersion:1, enabled, cameraId}`. Alanın yokluğu
  eski düz 2D anlamını birebir korur.
- `layer.depth25d`: `{z}`. Değer local derinliktir; XY ölçeğinden bağımsız,
  kompozisyon pikseli olarak tüm ataların Z'siyle toplanır.
- `layer.camera25d`: `{schemaVersion:1, focalLength, near}`; yalnız bağımsız
  boş grup kontrolünde bulunur. Aynı katmanın `depth25d.z` kanalı kameranın
  mutlak Z konumudur. 3D model/camera referansı taşımaz.

X sağa, Y aşağı, Z kameradan uzağa; zaman mevcut Timeline/kompozisyon-ms
sözleşmesidir. Kamera ana noktası `(composition.width/2, composition.height/2)`.
Bir düzlemin uzaklığı `d = sum(layer/ancestor Z) − cameraZ`; `d > near` ise
perspektif ölçeği `s = focalLength / d` ve `screen = center + s*(planarWorld−center)`.
`d <= near` düzlemin tamamını kırpar; ters çevirme veya sınırsız yakınlaştırma
ile düzlem uydurulmaz. Kırpılan grup kompozit dalını da kırpar.

Her düzlem paralel olduğundan bu aşamada projeksiyon bir 2D affine'e indirgenir;
yerel mesh XY/UV/topoloji değiştirilmez. Parent'ın unprojected dünya matrisi W
ve parent/child projeksiyonları Pp/Pc için yerel düzeltme
`W⁻¹ × Pp⁻¹ × Pc × W` olarak hesaplanır. Uniform perspektif oranı, döndürülmüş
ve nonuniform ölçekli parent altında da yeni shear üretmez. Legacy singular
parent sıfır alan davranışını korur.

Sıra: mevcut planar animation/path/link/IK → Mesh2D skin → katman projeksiyonu.
Rig hesabı ve skin inverse bind'i planar kalır. Bir rig'in bütün çizim/kontrolleri
aynı derinlikte hareket edecekse ortak rig grubunun Z'sini düzenle; kemiklere
ayrı Z vermek vertex'lerde 3D bükülme üretmez.

Z kaynak/anahtar sınırı ±1.000.000 px; focal ve near 1..1.000.000 px.
Runtime procedural Z overshoot aynı aralıkta örneklenir, kaynak yeniden yazılmaz.
Yakın düzlem kırpması görünüm, bounds, body/region picking ve gizmolarda aynıdır.
Transient clipping işareti, animasyonlu `hidden:false` tarafından aşılamaz.

## Sahipler, veri akışı ve yaşam döngüsü

- `src/lib/depth25d/index.ts`: public veri, frame ve admission girişleri.
  `Depth25DFrame` bir immutable scene/override çifti için lookup/depth memo tutar;
  WeakMap anahtarları ile eski kareler serbest kalır. GPU/DOM/buffer sahiplenmez.
- `render/resolveDisplayTransform.ts`: planar hesap ayrı public fonksiyondur;
  display wrapper yalnız görüntüye projeksiyon ekler. Renderer/world matrix
  aynı yolu paylaşır. `materializeRenderScene` transient sıralama/kırpmayı uygular.
- `canvas/math/preparedTransforms.ts`: sürükleme/ölçek/dönme kaynak planar
  dönüşümünü, projeksiyon düzeltilmiş parent basis ile birlikte yakalar.
  Kamera büyütmesi X/Y/scale anahtarlarına veya source'a yazılmaz.
- `geometry/resolveLayerWorldMatrix.ts`: source/hierarchy dönüşümleri için ayrı
  `resolvePlanarLayerWorldMatrix` sunar. Keep-world reparent planar affine ve
  toplam Z'yi birlikte korur. Statik ungroup grup Z'sini çocuklara taşır;
  animasyonlu derinlik rebasing'i açık bake gerektirir.
- `editor/depth25d/Depth25DActions.ts`: UI ve native MCP aynı atomik command'i
  kullanır. Z key ekleme, track/membership/collision/ownership için mevcut
  `prepareSetKey` yolunu yeniden kullanır; ikinci keyframe evaluator'ı yoktur.
- `Depth25DViewportControls` ve `Depth25DSettingsPopover`: geçici numeric draft,
  odak/dış tıklama/resize yaşam döngüsü. Menü mevcut `placeContextMenu` hesabıyla
  portal içinde sınırlandırılır; kısa viewport'un overflow'una kesilmez.

Far-to-near sıralama **her kardeş kapsamı içinde** stabildir. Eşit Z'de authored
sıra korunur. Gruplar, maskeler ve efektler kendi kompozit sınırlarında kalır;
farklı grupların alt nesneleri global olarak birbirlerinin arasına sokulmaz.
Aktif 2.5D'de eski viewport group LOD kullanılmaz: alt düzlem perspektifi kamera
Z'sine bağlı olduğundan eski proxy cache anahtarı bu sonucu temsil edemez.
Source JSON/Undo'da runtime matrisler veya frame buffer'ları bulunmaz.

## Native MCP ve örnek

Yeni mutator `configure_depth25d`; normal fresh `get_scene`, revision/readToken,
batch/dry-run ve source attribution kuralları geçerlidir. Exact şemayı capabilities
üzerinden keşfet. Katman kimlikleri isim değildir.

```json
{"enabled":true,"cameraZ":-1000,"focalLength":1000,"near":1}
```

Seçili düzlemi uzaklaştırma ve ardından açık Timeline zamanı için Z anahtarı:

```json
{"layerId":"background-id","z":600}
{"cameraZ":-650,"timelineId":"dolly-id","timeMs":2000}
```

## Kayıt, çıktı, kabul ve sınırlar

Portable save/open source ayarlarını, kamera referansını ve Z anahtarlarını
korur. Güncellenmiş kaynak renderer/Player ve raster çıktısı projeksiyonu
değerlendirir. Web export `depth-25d` gereksinimini bildirir. Yayınlanmış
Player/SDK paketleri için kabul yapılmadığından manifest `unsupported` kalır.
Basic/native runtime ve SVG, aktif 2.5D'yi sessiz düzleştirmek yerine reddeder;
kapalı 2D sahnelerinin mevcut exporter davranışı korunur.

Sayısal testler: opt-in/off, analitik perspektif, kamera XY'nin optiği etkilememesi,
rotated/nonuniform parent, scoped sıralama/picking, near clip, hidden override,
unprojected gesture commit, Timeline key ownership/Undo, keep-world reparent,
statik ungroup, clone/instance ve portable/export admission, skin+depth bileşimi.

Gerçek `SceneCanvas`, editor history, snap ve Z kontrolleriyle özel acceptance
fixture'ı: `node scripts/perf/depth25d.mjs /tmp/chorono-depth25d-qa`.
Bu fixture bağlı kullanıcı belgesini açmaz/değiştirmez. 2D/2.5D geçişi, camera
Z Apply ve Key, nesne sürükleme/Undo, 1000/2000 ms kamera animasyonu, portable
round-trip ve yakın düzlemde gizmonun kaybolması gözlendi. 800×500 native PNG
1000/2000 ms'de 0 exporter uyarısıyla üretildi ve görsel olarak incelendi.
Dar viewport ayarında alt Layer Z alanına kaydırarak erişim ve Escape ile
Depth düğmesine odak dönüşü kontrol edildi; console error kaydı boştu.
Bu dalda `desktop:smoke` npm komutu bulunmuyor; paketli Electron kabuğu kabulü
yapılmış gibi raporlanmaz.

S3B henüz uygulanmadı: mesh vertex başına yerel Z, perspektif UV, GPU depth buffer,
gerçek Bend/Twist ve yüzeylerin birbirini kesmesi. Bu dilim paralel katman
perspektifidir; tam 3D modelleme/kumaş solver'ı veya iki hikâyenin film kabulü değildir.
