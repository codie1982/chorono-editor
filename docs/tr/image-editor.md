# Texture View ve Texture Mode — ilk üretim profili

28 Kasım 2026 · `codex/editor-v0.10.0` geliştirme dalı. Bu bir release veya
paketlenmiş Electron kabulü değildir. T0/T1 ve T2'nin sabit-grid sprite bölümü
uygulanmıştır; 3D UV yüzey fırçası ve video editörü bekler.

## Kullanım

1. Ana editörde **Texture View** düğmesiyle doku tarayıcısını aç.
2. **New texture / sprite** ile boş Texture Mode tuvalini aç. Mode içindeki
   **New** ile 1–2048 px genişlik/yükseklik seçilebilir. Assets panelindeki bir
   image/spriteSheet nesnesine veya Texture View kartına çift tıklamak aynı
   kaynağı açar; **Edit texture** klavye erişimli alternatifidir.
3. Brush/Eraser ile çiz; Size, Color, Hardness, Opacity ve Flow kullan. Kalem
   pointer pressure değeri dab yarıçapını etkiler; farede basınç 1'dir.
   Layers içinde raster/grup ekle, sırala, grupla, kilitle, gizle, dönüştür.
4. **Add mask → Hide mask / Reveal mask** ile alpha maskesini boya.
   Invert, Enabled, Feather, Linked ve Mask view kullanılabilir. Unlink/relink
   maskenin yerleşimini korur; Move layer aktif hedef maskeyse maskeyi taşır.
5. Kare şeridinde Blank/Duplicate/Delete/Earlier/Later, Onion ve Play/FPS kullan.
   Her kare aynı tuval boyutu ve origin'i korur; çizim ve maskeler cel bazındadır.
6. **Save source** katmanlı `.choronoimage.json`, **PNG/WebP** seçili temiz kare,
   **Sprite sheet** bütün karelerin sabit-grid atlasını indirir. **Open source**
   veya Texture View'daki **Open source document** kaynağı geri açar.
7. **Apply & return** kaynak tarifini ve düz önizlemeyi sahneye tek Undo olarak
   uygular. Varsayılan yeni asset'tir. Açılmış asset için **Update shared asset**
   açıkça seçilirse bütün kullanımları güncellenir. **Add to scene** isteğe bağlı
   image veya frameSequence katmanı ekler. Yeni asset ile eski kullanımların
   değiştirilmemesi, paylaşılan kaynak düzenleme güvenliğinin varsayılanıdır.

Standalone `/texture` aynı oluştur/aç/çiz/kaydet/export ekranıdır; ana sahnenin
asset listesini veya Apply'ını taşımaz. Taslaklar otomatik diske kaydedilmez.
Back/New kirli taslağı bırakırken Keep editing/Discard sunar.

Kısayollar: B fırça, E silgi, R dikdörtgen seçim, V katman/hedef maske taşıma,
H veya orta fare pan, Cmd/Ctrl+Z Undo, Shift+Cmd/Ctrl+Z Redo, Cmd/Ctrl+S kaynak
indirme. Escape aktif stroke'u iptal eder; bir stroke tek geçmiş adımıdır.

## Sahipler ve veri akışı

- `src/lib/asset/imageDocument/types.ts`: v1 serializable belge; sabit frame ve
  layer kimlikleri, raster/group, affine Transform, cel işlem tarifleri ve
  alpha maskeleri. Piksel/GPU/DOM/decoder buffer'ı scene JSON'da tutulmaz.
- `validation.ts`, `operations.ts`: pure doğrulama ve immutable komut hesabı.
  Parent cycle, tekil olmayan matris, kayıp frame/source, yinelenen kimlik ve
  replay bütçesi ihlali yayınlanmadan reddedilir. Kaynak sırası arkadan öne;
  UI katman listesini ters gösterir. Parent seçimi local transform'u korur.
- `ImageDocumentStore.ts`: taslağın source/history sahibi. En çok 32 Undo,
  16 MiB ölçülen tarif geçmişi; Undo/Redo tam immutable snapshot döndürür.
  AssetSourceOwner URL pinleri current/past/future boyunca yaşar. start/stop
  StrictMode tekrarına dayanır. Editörün sahne Undo'sundan bağımsızdır.
- `coordinates.ts`: document/layer/parent/mask uzayı affine dönüşümleri;
  `brush.ts`: olay sıklığından bağımsız dab aralığı ve pressure yarıçapı.
  Bütün konumlar tuval pikseli, Y aşağı; açı derece. Legacy 2D sözleşmesi korunur.
- `ImageDocumentRenderer.ts`: tek Canvas2D compositor. Tuval, thumbnail ve çıktı
  aynı hesapla çizilir. Katman/grup opacity, normal/multiply/screen, source-local
  seçim ve alpha maskeleri izole scratch üzerinde hesaplanır. RenderSurfacePool
  lease'leri hata dahil bırakılır. Mask alpha inversion mevcut MaskRenderer ile
  `mask/invertMaskAlpha.ts` üzerinden paylaşılır.
- `output.ts`: VisualAssetService decode lease'leri, AssetSourcePool pinleri ve
  ortak OutputResources/encoder/BoundedTextReader. İptal native encode bitmeden
  buffer'ı serbest bırakmaz; stale sonuç tüketilmez. Portable kaynak, sahnenin
  `embedAssetSourcesInScope` dönüştürücüsünü kullanarak orijinal görüntüyü gömer.
- `sceneAdapter.ts`: sıradan bitmap'i immutable ayrı source asset'e çevirir;
  önizleme yeniden kaynak olarak kendi kendisini boyamaz. Apply kaynak, bağımlı
  asset'ler, önizleme ve isteğe bağlı katmanı atomik yayınlar. Karşı sahne/revizyon
  değişirse UI taslağı koruyup Apply'ı reddeder. Preview üretimi tamamlanmadan
  kaynak değiştirilmez. Shared image/sprite tür değişimi veya atlas boyutu
  değişimi mevcut kullanımları bozmak yerine yeni asset gerektirir.
- `src/components/imageEditor/`: Texture View tarayıcısı, Mode orkestrasyonu,
  tuval pointer capture, Layers ve frame şeridi. Ana editör mode/scene değişmez.
  Genel image/sprite kaynakları Assets panelinden aynı ekrana girer.
- `Asset.editableImage` additive kaynak alanıdır. Scene parse ve atomic authoring
  boundary doğrular. AssetIndex gizli kare kaynaklarını ve frameSequence asset'ini
  sayar; cleanup kullanılan kaynakları orphan saymaz. Clone/instance katmanları
  mevcut asset referansını paylaşır; yeni asset Apply ile bağımsız kaynak üretilir.

Örnek native kaynak hesabı (yeni MCP aracı değildir):

```ts
import { newImageDocument, editImageDocument, imageId } from '@/lib/asset/imageDocument'
const source = newImageDocument(256, 256, 'Leaf')
const painted = editImageDocument(source, {
  kind: 'operation', id: source.layers[0].id, frame: source.frames[0], mask: false,
  operation: { kind: 'stroke', id: imageId(), mode: 'paint', color: '#22aa66',
    size: 16, opacity: 1, flow: 1, hardness: .7,
    points: [{ x: 40, y: 40, pressure: 1 }, { x: 100, y: 80, pressure: 1 }] },
})
```

## Destek profili ve sınırlar

- Canvas2D platform renk/premultiplication ve 8-bit alpha profili; bağımsız
  linear/HDR/CMYK veya height/normal/roughness kanal editor'ü yok.
- Maksimum 2048×2048 tuval, 64 layer, 64 frame, 10.000 işlem, 100.000 toplam
  kaynak noktası, stroke başına 4096 nokta. Replay 100.000 dab/stroke ve
  250.000 dab/frame sınırını aşarsa açık tanı verir. Uzun üretimlerde raster
  tile checkpoint altyapısı ayrı çalışma gerektirir; sessiz kalite düşürülmez.
- Kaynak girişi 128 asset / metadata'da 64 MiB encoded input ve ölçülen JSON
  sınırıyla kabul edilir. Portable package en çok 48 MiB input, 32 Mi karakter;
  tek embed edilen dosya ortak 16 MiB sınırındadır. Fiziksel process RAM tavanı
  iddia edilmez. Kullanılmayan geçmişler URL pinlerini bırakır.
- Dikdörtgen seçim boyama/silme/dolgu sınırıdır. Move katmanı veya maskeyi
  taşır; seçili piksel parçasını kes/kopyala/warp, lasso, flood-fill ve PSD yok.
- Katman ve grup scratch alanı tuval boyutuyla sınırlı; dışarıdaki pikseli sonra
  geri getiren sonsuz tuval veya sınır dışı group içerik tutulmaz.
- PNG/JPEG/WebP/AVIF içe aktarılır; alfa maskesi kıvrım çizim kaynağıdır.
  Sıradan spriteSheet dosyası grid bilinmeden tek bitmap olarak açılır;
  bu ekranda üretilmiş editable sprite'lar kareleriyle yeniden açılır.
- Sprite çıktı sabit grid ve FPS; image sequence/trimmed atlas, değişken kare
  süresi ve ayrı pivot authoring yok. Tuval origin'i registration'dır.
- 2D mesh mevcut texture asset atama yoluyla düz çıktıyı tüketir. Deforme 3D
  yüzeyde UV brush/seam/UV1, material kanal katmanları ve bake henüz teslim
  değildir. Video Editor, otomatik rüzgâr/saç, contact/ayak izi ve vertex Z ayrı
  plan teslimleridir. Dinamik yüzey maskesi bu alpha editörle tamamlanmış sayılmaz.
- Yeni MCP/Script image-drawing aracı eklenmedi. Editör UI native hesaplarını
  kullanır; normal image/frameSequence playback sözleşmesi değişmez. Bu kayıt
  Player/SDK sürümlerine yeni bir destek iddiası getirmez; authoring tarifini
  tüketiciler yok sayabilir, düz preview standart asset olarak kalır.

## Kabul ve tekrar çalıştırma

Doğrulanan entegre kaynak adayı: `31d9c2e3`
(`codex/editor-v0.10.0`). Aşağıdaki kontroller bu adayın koduna aittir.

- `npm test -- --maxWorkers=4`: 608 dosya / 4347 test geçti.
- `npm run compat:check -- --workspace ..`: geçti; mevcut package sürüm ve
  capability kayıtları değişmedi. Bu yalnız deklarasyon audit'idir;
  Player/SDK üzerinde yeni görüntü kabulü yapılmış değildir.
- `npm run mcp:build`: geçti; mevcut CJS worker `import.meta` uyarıları sürer.
- `npm run build`: geçti; mevcut package.json named-export/Browserslist
  uyarıları sürer. Bu checkout'ta Next server kapalıyken çalıştırıldı.
- `node scripts/perf/texture.mjs /tmp/chorono-texture-qa` ve yerel statik host:
  gerçek UI'da fırça, tek Undo/Redo, maskede gizleme, frame duplicate ve farklı
  frame çizimi, onion, play/stop, source Save/Open, Apply/scene Undo/Redo,
  portable sahne roundtrip, çift tıklamayla kaynağı açma, Mode içinde yeni
  128×96 tuval ve PNG indirme doğrulandı. Mevcut normal sahne raster export'u
  sprite'ı çizdi, çıktı uyarısı 0. Varsayılan tuval açılışta Fit yapar.
- Özel acceptance ekranındaki **Pixel acceptance** gerçek native Canvas üzerinde
  mask hide/invert, blank frame bağımsızlığı, ilk karenin korunması, group opacity,
  seçim clip'i ve encode edilmiş atlas kare/mask pixel kontrollerinin 7'sini geçti.
  Bu kontroller normal unit suite'i taklit etmez; gerçek Canvas+encoder kullanır.
- Yalnız bu checkout'un browser/native Canvas profili doğrulandı. Paketlenmiş
  Electron, donanım kalem sürücüsü ve farklı Player/SDK uygulamaları denenmedi.

Plan: [kalan üretim ve yüzey etkileşimi](production-authoring-and-surface-plan.md).
