# Betikleme

Chorono scriptleri JavaScript ile düzenlenebilir katmanlar, timeline'lar ve etkileşimler üretir. Kod üretim sırasında bir kez çalışır; oynatıcı oluşan animasyonu her karede değerlendirir.

Claude ve Codex için MCP `run_script` kullanılır. Kod izole QuickJS içinde eşzamanlı çalışır; Node, DOM, ağ, import ve dosya erişimi yoktur. Dış veriyi ajanın normal araçlarıyla hazırlayıp JSON olarak koda ekleyin; dosyaları MCP ile içe aktarın. Editördeki manuel Script Console eski tarayıcı çalıştırıcısını kullanır; MCP'nin izolasyon ve süre/bellek sınırlarına sahip değildir.

## Keşif ve çalıştırma

Önce `list_sessions`, `get_capabilities`, `chorono://scripting` ve `get_scene` okuyun. Birden fazla editör varsa `sessionId` seçin. Bağlı sürümün nesne türleri, özellik şemaları, particle presetleri ve sınırları capabilities içinde bulunur.

1. Sahneyi ve revision'ı okuyun; ilgisiz çalışmayı koruyun.
2. `get_scene` içindeki revision ve tek kullanımlık readToken ile `run_script({code,dryRun:true,expectedRevision,readToken,requestId})` çağırın.
3. Dönen nesne/timeline özetini, logları ve `planId` değerini inceleyin.
4. Planın döndürdüğü **yeni** readToken ve revision ile aynı çalışan MCP sunucusunda `apply_script_plan({planId,expectedRevision,readToken,requestId})` çağırın. Kodu tekrar çalıştırmayın; plan üretilmiş kimlikleri korur. Plan beş dakika sonra, sahne değiştiğinde veya sunucu yeniden başladığında geçersizleşir; ayrı kısa ömürlü stdio süreçleri plan paylaşmaz.
5. Gerçek `render_preview` görüntülerini inceleyin; doğrulayıp `save_project` ile kaydedin.

Hata durumunda çalışma sahnesi uygulanmaz. Başarılı uygulama tek geri alma adımıdır. Import, oynatma, çalışma zamanı olayları, önizleme, kayıt ve export ayrı MCP araçlarıdır; script içinde tarayıcı/dosya API'si açmazlar.

## Tam veri okuma ve güvenli düzenleme

`scene.snapshot()` tüm sahnenin bağımsız veri kopyasını döndürür. `scene.assets`, `assetCollections`, `parameters`, `triggers`, `bindings`, `parameterWires`, `stateMachines` ve `initialState` bağımsız veriler sunar. `scene.composition()` ve `scene.timelines` da kopya döndürür.

`scene.get(id)` ve `scene.find(name)` katman handle'ı döndürür; `scene.layers` handle listesidir. `layer.data` katmanın tüm verisini, `layer.get(path)` iç içe bir alanını okur.

```js
const hero = scene.find('Hero card');
if (!hero) throw new Error('Hero card bulunamadı');
scene.log(hero.data, hero.get('style.fill.color'));
hero.patch({style:{stroke:{color:'#ffffff',width:2}}});
scene.log(scene.snapshot().layers.length, scene.assets.length);
```

`layer.patch(partial)` nesneleri özyinelemeli birleştirir, dizileri değiştirir; belirtilmeyen alt alanları korur. `layer.set(partial)` eski davranışını korur: `audio`, `style`, `transform` gibi iç içe bir nesne verildiğinde o nesnenin tamamını değiştirir. Okunan kopyayı değiştirmek sahneyi değiştirmez; düzenleme için handle/entity komutlarını kullanın. Katmanın kimliği patch ile değiştirilemez.

`set`, `patch` ve konum/boyut/renk gibi statik kısa yollar artık ortak korumadan geçer. Katmanın veya atasının locked/frozen olması, değişen alanın herhangi bir timeline'da key/controller ile yönetilmesi ya da binding/wire/expression/path tarafından sürülmesi işlemi reddeder. Animasyonlu değeri `key` ile düzenleyin. Kilidi açmak için önce yalnızca `{locked:false}` / `{frozen:false}` yazın; kilit açmayı geometri değişikliğiyle birleştirmeyin. Mevcut formula/binding kaydını ham patch ile silip korumayı aşmak mümkün değildir.

Değişen değerler tür, sonlu sayı, tanımlı aralık/seçenek ve geometri bütünlüğü açısından doğrulanır; değerler otomatik düzeltilmez. Dokunulmayan eski alanlar korunur. `set({transform:{x:10}})` eksik bir transform bırakacağı için reddedilir; `patch({transform:{x:10}})` diğer transform alanlarını korur. Alan animasyonluysa bu ikinci çağrı da reddedilir. Ayrıntılar ve sürüm uyumluluğu: [Script kaynak korumaları](script-source-guards.md).

Script yalnızca 2D kaynağı düzenler. Mevcut `model3d` katmanının dış 2D kutusu yerleştirilebilir/key alabilir; iç `model3d` verisi, iç track'ler ve bunlara bağlı referanslar korunur. 3D içerik oluşturma, kopyalama, silme ve iç kamera/model düzenleme yerel MCP araçlarının ayrı kapsamıdır. Capabilities içindeki `scriptAuthoring` bu ayrımı bildirir.

## Kod ile birden fazla animasyon

Mevcut projede boyutları ve kimlikleri uyarlayın. Süreler milisaniye, açılar derecedir.

```js
scene.composition({width:960,height:540,durationMs:4000,frameRate:30,backgroundColor:'#0b1220'});
const intro = scene.createTimeline({id:'intro',durationMs:2000});
const idle = scene.createTimeline({id:'idle',durationMs:Math.PI*1000,loop:true});
const hero = scene.add('rect');
hero.set({name:'Hero card'});
hero.pos = [90,160];
hero.size = [300,180];
hero.fill = '#2563eb';
hero.cornerRadius = 24;
intro.key(hero,'transform.x',0,90,'easeOut').key(hero,'transform.x',1800,480);
intro.key(hero,'style.fill.color',0,'#2563eb').key(hero,'style.fill.color',1800,'#f97316');
idle.track('layers.'+hero.id+'.transform.y',{
  controller:{type:'waveform',waveform:{shape:'sine',amplitude:12,frequency:1/Math.PI,phase:0,offset:160,duty:0.5}}
});
scene.log(hero.id,intro.data,idle.data);
```

Timeline isimleri animasyonları sıraya koymaz. Kesintisiz film için tek master timeline'da mutlak zamanlar; etkileşimli geçişler için açık state machine durumları kullanın. Aynı alanı etkileyen animasyonların birleşimini önizleyin; değerlerin toplandığını varsaymayın.

`scene.useTimeline(id)`, sonraki `Layer.key`, `scene.clone` ve `scene.array` çağrılarının hedefini seçer. Script seçim yapmadıysa ilk timeline kullanılır; editörde seçili sekme script hedefini belirlemez. `Timeline.key` her zaman kendi timeline'ına yazar. Clone/array açık timeline seçimi de kabul eder; güncel imzaları scripting kaynağından okuyun. `scene.cloneTimeline(id,newId)` aynı nesneleri kullanan bağımsız track'ler ve yeni keyframe kimlikleri üretir.

## Görünüm ve animasyon değerleri

`scene.add(kind)` için capabilities içindeki gerçek türleri kullanın. Handle alanları: `pos`, `size`, `opacity`, `rotation`, `scale`, `fill`, `text`, `cornerRadius`, `blendMode`. Yardımcılar: `font`, `stroke`, `shapeParam`, `parent`, `interactive`, `followPath`, `configureParticles`, `key`.

Kare değerlendirmesi animasyon değerlerini çizimden önce katman verisine uygular. Shape parametreleri, tipografi, efektler, maskeler, repeater ve particle ayarları bu akışa dahildir. Değerler gerçek özellik şemasına uymalıdır; rastgele alan ismi yazmak yeni bir çizim özelliği oluşturmaz.

Aynı zamandaki key güncellemesi mevcut ID, tangent, segment ayarları ve belirtilmeyen easing’i korur; easing değiştirmek için açıkça verin. Yeni key varsayılanı linear’dır. Eşitlik `1e-6 ms`; yakın fractional key’ler ayrı kalır, belirsiz çakışık key’ler reddedilir. Ara değeri örnekleyerek key eklemek bütün nonlinear segmenti aynen koruma sözü vermez. Driven controller/binding için explicit bake/düzenleme akışını kullanın.

Sayılar easing ile; renk alanları kanallar üzerinden; Vec2 değerleri bileşenleri üzerinden interpolate edilir. Diğer metin ve boolean değerleri keyframe sınırında değişir. Controller/modifier'lar sayısaldır. Mevcut path/spline noktaları ve handle'ları aynı topoloji korunarak sayısal koordinat yollarıyla hareket ettirilebilir; bütün geometri nesnesini veya topolojiyi keyframe ile değiştiren genel morph sistemi yoktur.

Easing başlangıç keyframe'ine aittir: `linear`, `hold`, `easeIn`, `easeOut`, `easeInOut` veya `{type:'customBezier',bezier:{cx1:0.2,cy1:0,cx2:0.3,cy2:1}}`.

`Timeline.data` tam timeline'ı okur. `set`, `key`, `track`, `removeTrack`, `modifier`, `bake` düzenleme yapar. `key` için `transform.x` gibi katman içi yol; track metotları için `layers.<id>.transform.x` gibi tam hedef verilir. Track patch'i outOfRange, controller, timeWarp, multiplierCurve ve modifier listelerini kapsar. Sayısal track'leri örneklenmiş keyframe'e dönüştürmek için bake kullanın.

## Path, particle ve etkileşim

`scene.addPath(points,{role:'motion',name:...})` veya `scene.addSpline(kind,params,options)` ile yol oluşturun. `layer.followPath(path.id,{orientToPath:true})` bağlayıp `followPath.progress` değerini 0'dan 1'e animate edin. Spline trim/style ve particle/repeater verisinde capabilities şemalarını kullanın.

`scene.addEmitter(preset,options)` ve `configureParticles` yerel particle animasyonu üretir. Gerçek preset seçip anlamlı kareleri inceleyin. Animasyonlu emitter ayarları istenen kare için deterministik değerlendirilir; script particle callback'i kaydetmez.

## Particle, spline ve Scene Explorer erişimi

| Arayüz | Kod ile yapılan işlemler |
| --- | --- |
| `scene.particlePresets`, `layer.particles` | Bağımsız config/preset okuma; doğrulanan derin ayar birleştirme; emission, visual, animation, random ve rendering bölümleri; sayı/metin ile deterministik seed; scale/opacity/color yaşam key'leri; yerel hareket modifier'larını ekleme/düzenleme/silme |
| `layer.spline` | Tam geometri ve yerel bounds okuma; primitive/contour ekleme; nokta/handle düzenleme ve kilitleme; line/cubic/quadratic segment düzenleme/bölme; contour kapatma/ters çevirme; sub-shape silme/adlandırma; affine geometri dönüşümü; `offsetContour`, `outlineContour`, `chamferCorners`, `filletCorners` ([spline modelleme](spline-modeling.md)) |
| `scene.explorer` | Ağaç/nesne/ilişki okuma; alanlı arama; gruplama, gruptan çıkarma ve parent değiştirme; kardeşlerin çizim sırası; adlandırma ve toplu görünürlük/kilit/solo/pin bayrakları |

Yapısal düzenlemelerde domain komutlarını ve dönen kimlikleri kullanın. Spline koordinatları katmana yereldir; transform, parent ve pivot korunur. Silinen spline elemanlarının animasyon track'leri de aynı geri alınabilir işlemde temizlenir. Instance verisi okunabilir; düzenlemek için kaynak katmanı açıkça açın. Nokta/handle kilitleri ile etkilenen hiyerarşinin kilit/frozen durumu korunur.

Particle yaşam key'leri 0..1 aralığındadır; easing **hedef stop'a** aittir. `life('color',stops)` desteklenen CSS renklerini veya 0..255 RGBA verisini kabul eder. Yerel hareket türleri `noiseDrift`, `sineWave`, `spiral` şeklindedir; silme sonrası modifier indekslerini yeniden okuyun. Path/source-layer emitter mevcut geometriyi `area.pathLayerId` / `area.sourceLayerId` ile kullanır. Circle/rectangle `emitFromEdge` ve modifier phase yerel motor tarafından değerlendirilir. Flow graph ve ek `burstMarkers` henüz uygulanmadığından particle API bunları reddeder.

Explorer varsayılan olarak sahnenin kayıtlı sırasını ve script'in seçtiği (veya ilk) timeline'ı zaman 0'da okur. `node(id,{timelineId,timeMs})` tam katman verisi içerir; `nodes`, `tree`, `query` metadata döndürür. `query({search:'type:spline',includeAncestors:true})` panelle aynı arama dilini kullanır. Children/ancestors/descendants sonuçları kimlik listeleridir. Panel seçimi, collapse, sütunlar ve geçici sıralama/filtre durumu ayrıdır. Reparent/ungroup varsayılan `keepWorld:true` ile dünya konumunu korur; animasyonlu/bağlı transform, shear, tekil dönüşüm veya kayıplı grup birleşimi varsa önce bake ya da açık yerel koordinat taşıması gerekir.

Metot imzaları, dönen kimlikler ve çalışan kod düzeni için [domain API referansı ve path-emitter örneğine](../../skills/chorono/references/domains.md) bakın.

## Etkileşim tanımları

`scene.addParam`, `scene.addTrigger`, `scene.wire`, `scene.addBinding`, `scene.addStateMachine` etkileşim tanımlar. Mevcut verileri düzenlemeden önce okuyun. `scene.stateMachine(id)` mevcut makineyi açar. Machine handle bağımsız `data`, metadata/durum/geçiş düzenleme ve `setInitial` sunar. Scene entity komutları parametre, trigger, wire ve binding kayıtlarını düzenler/siler. Kesin imzalar için `chorono://scripting` okuyun.

Olayları ve çalışma zamanı parametrelerini `control_runtime` ile uygulayıp `get_runtime` ve canlı önizlemeyle doğrulayın. Authoring script'inde `scene.on`, `scene.update`, async olay dinleyicisi, makro kaydı veya her kare callback'i bulunmaz.

## Ses ve dosyalar

`scene.audioClip(assetId,{timelineId,startMs,name})` içe aktarılmış ses asset'ini kullanır. Dönen handle `audioGain`, `audioFades`, `moveAudio`, `trimAudio`, `splitAudio` sunar; bunlar editörün yerel tahribatsız ses komutlarıyla aynıdır. `splitAudio` sağ klibi döndürür. Animasyonlu gain değiştirirken key zamanı belirtin. Ham katman zamanlarını değiştirmek ses kırpma davranışını uygulamaz.

Yeni dosyaları MCP `import_asset` ile alın. `render_preview` PNG; ses önizleme/export WAV üretir. Doğrulama sonrasında `save_project` ile taşınabilir proje kaydedip gerçek yolu ve uyarıları raporlayın. Three.js/modelleme API'si bu script yüzeyinin dışındadır.

## Sınırlar

Güncel MCP sınırları: script başına 128 KiB kod, 2 saniye, 32 MiB QuickJS belleği ve 20.000 komut; sahne toplamında 5.000 katman, 100 timeline ve 50.000 keyframe. Bağlı sürümün kesin sınırlarını capabilities'ten okuyun. Bunlar işlem kotalarıdır, oynatma FPS garantisi değildir.

Kurulum ve tüm araçlar için [MCP rehberine](mcp.md), ajan akışı için [authoring skill'ine](../../skills/chorono/SKILL.md) bakın.


## Prosedürel eğri, expression ve bake

Yukarıdaki waveform `160 + 12*sin(2*tSec)` üretir; frekans Hz, phase radyandır. Katmana ait `Timeline.track` üyeliği de tamamlar. Sıfır key'li numeric controller Curve Editor'da hesaplanmış aralık ve sınırlı sayıda graph örneğiyle görünür; bunlar source key değildir. Track'in **Bake…** düğmesi kaynak/bake eğrisini ve sample/midpoint hatalarını önizletir; Apply tek undo olur.

`timeline.bake(target,60,0.005,{startMs:0,endMs:1000})` ve native `bake_track` optional `startMs`/`endMs` timeline-local ms kullanır; bounds atlanırsa tam timeline seçilir. FPS pozitif ve en fazla 240, örnek sayısı en fazla 20.000, tolerance 0..1 örneklerde normalize dikey sadeleştirme hatasıdır. Pencere dışı eski key'ler ve ilgisiz metadata korunur; controller/OOR/modifier/time remapping global olarak kaldırılır. Dışarıda kalan key'ler/constant uçlar çalışır. Örnekleme hatası FPS'e bağlıdır; tolerance sürekli matematiksel eşlik garantisi değildir. Geçersiz/non-finite/stale kaynak reddedilir; Cancel source değiştirmez.

Wire önizlemesi ve runtime aynı güvenli parser/evaluator'ı kullanır. `source`/`s` o anki pre-wire evaluated input'tur; örtük zaman/çarpma yoktur. `2+3`, scientific notation ve açık çarpma çalışır; `^` sağdan birleşir ve unary işaretten önceliklidir (`-2^2=-4`, `(-2)^2=4`). Yanlış argüman sayısı, bilinmeyen isim, non-finite/domain hatası ve çevrim açıklanır; hedefin pre-wire değeri korunur. Wires aynı input frame'i okur; iterative feedback yapmaz. Kanal tipi kayıtlı kaynaktan belirlenir. Eski sayısal Wire’larda Boolean ve sayısal scene string dönüşümü korunur. Sınırlar 4096 karakter, 1024 token/node ve 64 nesting seviyesidir. Serbest zaman expression controller'ı ayrı özelliktir.

## 2D geometri ve Link & IK

`scene.addRigBone` kompozisyon pikselinde başlangıç ve bitiş noktalarını alır ve düzenlenebilir bir katman döndürür. Uçtan zincir uzatmak için `driverId` ver. `scene.addRigIKTarget` iki ardışık kemiğin kimliğini alıp alt uçta IK hedefini yaratır ve hedef katmanını döndürür. `timelineId` ve `timeMs` isteğe bağlıdır. Geçerli timeline varsayılan olarak seçilir ve yerel zamanda örneklenir. Bir timeline bulunmuyorsa zaman kompozisyon milisaniyesidir. `layer.get('bone2d')` kaynak uzunluğunu yerel pikselde okur.

```javascript
const upper = scene.addRigBone({start:{x:80,y:100}, end:{x:160,y:100}});
const lower = scene.addRigBone({start:{x:160,y:100}, end:{x:210,y:145}, driverId:upper.id});
const target = scene.addRigIKTarget({boneIds:[upper.id, lower.id]});
```

`layer.geometry2d(toolName, options?)` aynı adlı MCP komutunun seçeneklerini alır. Katman kimliğini receiver sağlar. Dönüş değeri etkilenen katman kimliğidir. `create_mesh2d_from_source` bağımsız bir katman üretip onun kimliğini döndürür. Örneğin `layer.geometry2d('convert_layer_to_mesh2d')` aynı katmanı dönüştürür. Ardından `layer.geometry2d('edit_2d_modifier_stack',{operation:{kind:'add',type:'meshSmooth'}})` Smooth ekler. Satır kimliği `layer.data.modifierStack.modifiers` üzerinden okunur.

`layer.rig2d(action, {timelineId?, timeMs?, autoKey?})` geçerli script taslağını örnekler. Varsayılan zaman 0 ms, timeline scriptin seçtiği veya ilk timeline, Auto Key kapalıdır. Yazma sonucu `null`, tanı sonucu ilgili zincirin çözülen kaydıdır. Var olan ağırlık anahtarları Manual modunda da güncellenir. `setWeight` 0–1 aralığında harmanlar. `matchFK` ve `matchIK` poz koruyarak geçiş yapar.

```javascript
const upper = scene.get('upper'), lower = scene.get('lower');
lower.rig2d({kind:'link', driverId:upper.id});
upper.rig2d({kind:'ik', lowerId:lower.id, targetId:'target'});
const frame = {timelineId:'walk', timeMs:600, autoKey:true};
upper.rig2d({kind:'setWeight', weight:0.4}, frame);
upper.rig2d({kind:'matchFK'}, frame);
scene.log(JSON.stringify(upper.rig2d({kind:'diagnostics'}, frame)));
```

Örnek üç bağımsız kardeş katman, ayrı pivot konumları ve mevcut bir `walk` timeline’ı kullanır. `unlinkKeepPose` takipçi katmana uygulanır. Ağırlık kanalı `twoBoneIK2d.weight` olarak anahtarlanır. Tam işlem listeleri `get_capabilities({summary:true}).scriptAuthoring` altında bulunur.

## v0.6.6 SI partikül profili

`layer.particles.simulation("plane2d" | "world3d")` ve `editGraph(edit)` native source/Undo işlemleridir. Exact ID/capture/Bake async host araçlarında yürür. Birim, stage, lifecycle, codec ve örnekler: [Partikül simülasyonu v1](particle-simulation-v1.md). Legacy analytical preset pixel/ms davranışı korunur.

## Ağırlıklı Mesh2D skin

`layer.geometry2d('bind_mesh2d_skin', {boneIds, timeMs:0, autoWeight:true})`
ordinary kardeş kontrol katmanlarına inverse bind ve vertex ağırlıkları ekler.
`edit_mesh2d_skin` configure/replaceVertices/paint/autoWeight/clear işlemlerini,
`get_mesh2d_skin` native salt-okunur tanıyı sunar. Bunlar rijit `pivotLink2d`
veya IK/FK ağırlığıyla aynı şey değildir. Script bind zamanı composition-ms;
örnekleme bütün authored timeline'lar ve authored parametre varsayılanlarıdır.
Şemalar capabilities'ten okunur; [kontrat ve örnekler](mesh-skin2d.md).

## 2.5D kartlar ve perspektif kamera

Native `configure_depth25d` için `enabled` kaydedilmiş çıktı, `viewportMode`
geçici editör incelemesidir. Flat görünüm spatial alan/key düzenlemelerini kilitler.
Katman `z/tiltXDeg/tiltYDeg`, kamera `cameraZ/cameraX/cameraY` ve
`cameraRotationXDeg/YDeg/ZDeg` değerleri `timelineId/timeMs` ile normal Timeline'da
anahtarlanır. `depth25d`/`camera25d` planar `transform` alanından ayrıdır;
`transform.z` yoktur. Mevcut kamera grubu XY/TRS alanları optik değildir.
[Kullanım, sürüm geçişi, örnek ve açık sınırlar](depth25d.md).

## Masaüstü 2D araçları

MCP yazma komutlarından önce `get_scene` ile güncel `expectedRevision` ve `readToken` alın. `get_capabilities({toolName})` komutun güncel şemasını verir. QuickJS örneğindeki `hero`, `guide`, `mask` ve `assetId` mevcut sahne referanslarıdır.

```javascript
hero.followPath(guide.id, { seedIfEmpty: true, timelineId: "main" });
hero.editEffect({ kind: "add", id: "soften", type: "blur", params: { radius: 6 } });
hero.editMask({ kind: "add", id: "cutout", maskLayerId: mask.id, mode: "subtract" });
hero.assignImage(assetId);
const copies = scene.array([hero.id], { pattern: "path", pathLayerId: guide.id, count: 4, orientation: "normal" });
const mirrored = scene.mirror([hero.id], [{ axis: "x", x: 240, y: 0 }]);
const result = scene.measure({ kind: "distance", points: [{ x: 0, y: 0 }, { x: 30, y: 40 }] });
```

| İşlem | MCP | QuickJS |
| --- | --- | --- |
| Motion Path bağla | `assign_motion_path` | `layer.followPath(pathId, options)` |
| Görüntü efekti ve siluet maskesi | `edit_2d_effect_stack`, `edit_2d_masks` | `layer.editEffect(operation)`, `layer.editMask(operation)` |
| Geometri modifier | `edit_2d_modifier_stack` | `layer.geometry2d('edit_2d_modifier_stack', settings)` |
| Çoklu Clone, Array, Mirror | `clone_layers`, `array_layer`, `mirror_layers` | `scene.cloneLayers(ids, options)`, `scene.array(ids, layout, options)`, `scene.mirror(ids, axes, options)` |
| Image ve gradient | `assign_layer_image`, `replace_layer_fields` | `layer.assignImage(assetId)`, `layer.patch({style: ...})` |
| Ölçüm ve yardımcı nesneler | `measure_2d`, `edit_viewport_helpers` | `scene.measure(query)`, `scene.editViewportHelpers(operation)` |
| Spline boyutu | `set_spline_dimension` | `layer.setSplineDimension({dimension, value, unit?, segmentId?, timeMs?})` |

En az bir segmenti olan mevcut Path, Spline veya Path Stroke katmanının kimliğini kullanın. İlk bağlantıda veya yol değiştiğinde takip eden katmanın pivotu yolun üzerine yerleşir. `attachment` alanı bulunmayan eski bağlantılarda aynı yolun ayarlarını değiştirirken önceki konumlandırma korunur. Yeniden bağlarken mevcut progress keyframe’leri ve belirtilmeyen ayarlar korunur. `seedIfEmpty` yalnızca belirtilen veya varsayılan timeline’da boş progress kanalını doldurur.

`layer.followPath(guide.id, {offsetX:12, offsetY:-4})` yolu değiştirmeden nesneyi kompozisyonda 12 piksel sağa ve 4 piksel yukarı kaydırır. `assign_motion_path` aynı alanları kabul eder. İki değer de sonlu sayı olmalıdır ve varsayılanları sıfırdır. Yola dik uzaklığı belirleyen `perpendicularOffset` ayrıca uygulanır. X ve Y kaymalarını `followPath.offsetX` ve `followPath.offsetY` kanallarında bağımsız olarak canlandırabilirsiniz.

`{orientToPath:true, orientToNormal:false}` nesneyi teğet yönüne hizalar. `{orientToNormal:true}` normal yönüne hizalamayı açar ve teğet açısından 90° çıkarır. `rotationOffset` bu açıya derece cinsinden eklenir. `orientToPath:false` iki hizalama seçeneğini de kapatır. Dönüş, X ve Y kaymalarının eksenlerini değiştirmez.

Efekt ve maskeler kalıcı satır kimliği kullanır. Mevcut indeks tabanlı animasyon adreslerini kaydıracak yığın düzenlemeleri hata verir. Geometri modifier komutları Basic Shape, Spline ve Mesh2D üzerinde kaynağa uygun modifier’ları gösterir.

Path Array’in varsayılan `count` değeri yeni kopyaları sayar. Linear ve Radial’da sayı kaynağı içerir. Grid’de toplam `columns × rows` yerleşim vardır. `sourcePolicy` bu varsayılanı değiştirir. Path yönü `fixed`, `tangent` veya `normal` olabilir. Çoklu seçim komutları varsayılan olarak tüm timeline’ları kopyalar. `timelineIds` bu kapsamı daraltır. `timeMs` yerleşim hesabında kompozisyon zamanıdır. Mirror’da `x` düşey doğru üzerinden X koordinatını, `y` yatay doğru üzerinden Y koordinatını yansıtır.

Image ataması mevcut ve paylaşılabilir asset kimliği kullanır. Gradient duraklarının `offset` değeri 0–1, `opacity` değeri 0–100 ve isteğe bağlı `midpoint` değeri 0 ile 1 arasındadır. MCP’de `replace_layer_fields` iç içe kayıtları bütün olarak değiştirir. Aynı `style` içindeki diğer alanları gönderdiğiniz kayda dahil edin.

Yardımcı nesne noktaları kompozisyon pikseliyle saklanır. Kalibrasyon fiziksel inç başına piksel cinsindendir ve ölçüm çıktısı piksel ile seçilen px/cm/in değerini verir. Tek noktalı teğet sorgusu hedef katman kimliğiyle birlikte kullanılır. Spline ölçüsü ayarlarken `segmentLength` sabit segment kimliği ister. Yay uzunluğu mevcut Bézier toleransını kullanır. Dekoratif yuvarlatılmış köşelerin tek eksende ölçeklenmesi eğriyi düzenlenebilir geometriye dönüştürür.

Circle veya eşit eksenli Ellipse için `scene.measure({kind:'tangent',layerId:circle.id,points:[{x:250,y:150}]})` sorgusu temas noktalarını kompozisyon pikseliyle `contacts` dizisinde döndürür. Dışarıdaki nokta için iki, çember üzerindeki nokta için bir temas vardır. İçerideki nokta için dizi boştur. Sorgu sahneyi değiştirmez.

Tipli kaynakları ve hedefleri `scene.wireParameters(layerId)` ile okuyun. MCP’de karşılığı `list_wire_parameters` aracıdır. [Wire Parameters](../../src/lib/wiring/README.md)

## MCP QuickJS ile Desktop render

WebGL2 Toon PNG için tam ayar nesnesinde `device:"gpu"`, `shader:"toon"`
ve `toonProfile:"material"` veya `"ramp"` seçin. Alpha için
`background:"transparent"`, Mask için ayrıca `target.mode:"only"` gerekir.
Bu seçenekler render işine aittir. QuickJS dosya yazamaz. 2D filmi
betik dışında MCP `render_2d` ile alın. `encodingMethod:"saved"` kareleri
saklar. `"direct"` seçilirse kesinti sonrasında aralığı yeniden kodlamak gerekir.

Her betikte tek bir [render isteği](model3d-mcp-render.md) çalıştırın.
`scene.render.capabilities(input)` temel PNG kanallarını kontrol eder.
`scene.render.start(input)` bir iş başlatır. `status`, `outputs`, `preview`,
`composition` ve `cancel` aynı bağlantıdaki bir işin kimliğini alır.
`scene.render.edit({jobId,operation:'use_sequence',maskPass:'mask'})` üretilmiş izole maskeyle tüm diziyi kutuya bağlar. Yalnız Beauty için maskPass alanını çıkarın. `scene.render.edit(input)` ayrıca kutuya tek kare bağlar, canlı kameraya döner
veya çıktı kliplerini düzenler. Yetkiyi dış çağrıya verin. Sonuç da
dış yanıtta gelir. Kuru çalıştırma `pendingRender` alanında isteği bildirir.
`apply_script_plan` planın okuma belirteciyle çalışır.

## Masaüstü görsel, UV ve materyal istekleri

MCP QuickJS içinde betik başına tek masaüstü işlemi gönderilir. Yanıt dış çağrıya gelir. Sahne düzenlemesi ayrı betikte yapılır. Oturum ve yetki alanları yalnız dış çağrıya aittir. Dry run yanıtında `pendingOperation` ve `apply_script_plan` için yeni yetki döner. Piksel veya UV önizlemesi için aracın kendi önizleme alanını kullanın.

| QuickJS | Yerel araçlar |
| --- | --- |
| `scene.image.open/read/edit/apply/discard` | open/get/edit/apply/discard_image_document |
| `scene.uv.read/edit` | get/edit_model3d_uv |
| `scene.material.read/edit` | get/edit_model3d_material |
| `scene.model.face` | inspect_model3d_face (salt okunur) |

Destekleyen Desktop sürümünde gerçek kaynak katmanı veya proje sahnesi kimliğiyle
`scene.model.face({ownerId:"box",instanceId:"primary",timeMs:750})` çağırın.
Süre sahne saatinde 0–3.600.000 ms aralığındadır ve varsayılanı 0'dır. Her
rolün hedefini, durumunu, değer kaynağını ve normalize değerini okuyun.
Kaş ve yanak için `browRaise.L`, `browRaise.R`, `cheekPuff.L` ve `cheekPuff.R`
0–1 aralığındadır. `scene.model.editCharacter` ile bağlanmış hedeflere poz verilir.
Yüzey seçimi ve yeni geometri üretimi Face Rig arayüzünde yapılır.
`nextOffset` boş değilse aynı `assetRevision` ile bir sonraki isteğin
`offset` alanına aktarın. Sayfa başına 1–100 envanter satırı alınabilir,
varsayılan 40'tır. Her sayfada roller tam döner. Sahneye poz yazılmaz.

Örneğin `scene.image.open({name:"Mürekkep",width:256,height:256})` sonucundan draftId, draftRevision ve ilk katmanın kimliğini alın. İkinci betikte bu değerlerle `scene.image.edit({draftId,draftRevision,edit:{kind:"fill",layerId,color:"#663399"}})` kullanın. Son revizyonla `scene.image.apply({draftId,draftRevision,mode:"saveAs",addLayer:true})` çağırın. Her betikte gerçek kimlikleri yeniden verin. Açık taslağı kullanmayacaksanız discard ile bırakın. Sınırlar [MCP kılavuzunda](mcp.md) açıklanmıştır.

## Tuval koleksiyonları ve Scene Explorer

**Project → Dependency Viewer** ile bir varlıktan onu kullanan kayda ve
kaydın diğer kaynaklarına gidin. **Find References** seçili varlıktan başlar.
**Select Unused Assets** açık ve kapalı tuvalleri, arka planı, 3D kayıtları,
görsel kaynaklarını ve korunan simülasyon ve oyun kaynaklarını tarar.
Koleksiyon üyeliği kullanım sayılmaz. Arama listeyi daraltır. İşlem için
işaretlenen satırlar ile inceleme için vurgulanan satır bağımsızdır.

`get_project_dependencies({assetId})` tüketicileri ve kaynak kimliklerini verir.
Kimlik verilmezse etkin kitaplık ve koleksiyonlar listelenir. Silme öncesi
`unusedOnly` ile inceleyin. `edit_project_assets` tek bir `edit` ve güncel
sahne yetkisi alır. `remove` tüm tüketicileri yeniden denetler. Yalnız etkin
tuvalin kullanılmayan kayıtlarını kaldırır. Diğer tuval kopyaları ve dosyalar
korunur. Bu silme ve 3D proje düzeni Desktop MCP üzerinden yönetilir.

QuickJS ve MCP aynı koleksiyon işlemlerini destekler. Örnek, en az bir
varlık ile benzersiz bir koleksiyon adı gerektirir.

```js
const assetIds = [scene.assets[0].id]
const collectionId = scene.editAssetCollection({operation:'create', name:'Dekor', assetIds})
scene.log(collectionId, scene.assetCollections)
```

`add` ve `detach` için `collectionId`, `move` için `fromId` ve hedef
`collectionId` verin. `assetIds` birbirinden farklı kimlikler içermelidir.
Mevcut üyelik yinelenmez. Üyelikler tuvalin Undo geçmişinde tutulur.
Animasyon kanalını, oynatıcıyı ve dışa aktarılan görüntüyü etkilemez.

`query_scene_explorer({search:'type:rect',includeAncestors:true})` sahne
sırasını korur. Kök için `parentId:null`, alt ağaç için `recursive:true`,
değerlendirme için `timelineId` ve `timeMs` kullanın. Yanıt `total`,
`offset` ve `nodes` içerir. Sayfa boyutu 1–200 satırdır. Script içinde
`scene.explorer.query` kullanılır. `rename`, `reorder` veya `reparent`
öncesi kimlikleri inceleyin. Kilitli hiyerarşi, döngü ve geçersiz sıra
reddedilir. Dünya dönüşümü korunamıyorsa önce bake yapın. Yalnız yerel
taşıma isteniyorsa `keepWorld:false` seçin.

## Zaman çizelgesinde seçim ve anahtara dönüştürme

Önce hedef zaman çizelgesini ve anahtar kimliklerini okuyun. Zamanlar kesirli olabilen yerel milisaniyelerdir. Örneğin `scene.timeline('intro').editKeys({operation:'scale',pivotMs:0,factor:1.5,keys:[{target:'layers.card.transform.x',keyId:'k1'}]})` anahtarın zamanını 1,5 ile çarpar. MCP üzerinden aynı düzenlemeyi `edit_timeline_keys({timelineId,edit})` ile gönderin.

- `stagger` için `offsetMs` ile `forward` veya `backward` yönünü `direction` alanında verin. Sıralama zamana göre yapılır. Eşitlikte giriş sırası korunur. `alignToFrame` en yakın kareye yuvarlar. `mirrorTiming` zamanları seçimin orta noktasına göre yansıtır.
- `reverseValues` sayısal değerleri aralığın ortasına göre yansıtır. `flatten` aynı sayısal izdeki ardışık iki anahtardan ilkinin değerini ikinciye yazar.
- `paste` mevcut anahtar kimliklerini, ilk kopyanın hedefi için `timeMs` ve isteğe bağlı `sourceTimelineId` alır. Kopyalar yeni kimliklerle aralık ve eğrileri korur. Zaman düzenleme ve yapıştırma dolu hedefi varsayılan olarak reddeder. Yalnız gözden geçirdiğiniz seçilmemiş hedeflerin üzerine yazmak için `collisionPolicy:'overwrite'` kullanın.
- `scene.timeline('intro').editItem({kind:'marker',operation:'add',id:'cut',timeMs:125.5,label:'Kesme'})` tek işaret ekler. Olay için `kind:'event'`, `name` ve gerekirse `payload` verin. Aynı kimlik ve türle `operation:'update'` yalnız verilen alanları düzenler, `operation:'remove'` kaydı kaldırır. MCP karşılığı `edit_timeline_item({timelineId,edit})`.

Canlı Motion Blur açıkken `scene.editMotionBlurBake('card','bake')` izleri düzenlenebilir katmanlara çevirir. Aynı kaynak kimliği ve `'unbake'` ile yalnız doğrulanmış grup temizlenir. Sahipliği bilinmeyen veya üyeleri değişmiş gruplar korunur. MCP karşılığı `edit_motion_blur_bake({layerId,operation})`.

Inspector formülü için `const p = scene.previewExpressionBake({layerId:'card',path:'size.width',startMs:0,endMs:1000,fps:24,tolerance:0})` ile türü ve örnekleme raporunu alın. `p.resultType` ve `p.report` uygun olduğunda aynı betikte başka değişiklik yapmadan `scene.applyExpressionBake(p.previewId)` çağırın. QuickJS kayıtlı parametre varsayılanlarını kullanır. Önce kuru çalıştırmanın sonucunu inceleyin. Canlı değerler için MCP'de `preview_expression_bake` sonrasında yeni kaynak okuması ve önizleme kimliğiyle `apply_expression_bake` çağırın. Son önizleme beş dakika geçerli ve tek kullanımlıktır. Kaynak veya parametreler değişirse yeniden önizleyin. Durum makinesine bağlı ifadeler duruma özgü kayıt gerektirir.
