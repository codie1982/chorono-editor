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

1. Yere/taşa karşılık gelen bağımsız nesneyi seç. Link & IK → Contact support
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

## Sonraki sıralı teslimler

- **D1:** Temas ID'sinden tek damga, alıcıya ait coverage maskesi, fade/reset,
  deterministik seek, kaynak kaydet/aç ve maskeyi kullanan 2D görünüm.
- **W1:** Kökü sabit, sönümlü ve gecikmeli saç/dal/çim zinciri; rüzgâr, desteklenen
  collider profili ve deterministik frame/bake davranışı.
- **Z1:** Sabit topolojili mesh vertex Z, Bend/Twist, perspektif çizim,
  selection/bounds/picking ve flat görünümde Z düzenleme kilidi.

Bu üç satır geliştirme hedefidir, uygulanmış özellik listesi değildir.
