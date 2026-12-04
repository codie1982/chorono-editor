# Sahne ve içerik düzenleme

Kapsam G1–G6. Bu plan, tek Game çalışma alanındaki sahne ve içerik görevlerini tanımlar. [Ana plan](../README.md) teslim sırasını ve sözleşme testlerini, [Game Setup planı](../../setup/README.md) ilk kurulum ve genel ayarları tanımlar. Aşağıdaki kabul senaryoları küçük teknik fixture'larla yürütülür. G8/G9 örnek projeleri editör kabulünü izler.

## 1. Panel yerleşimi ve ortak kullanım

Sol Game Explorer, **Levels** ve **Scene Objects** bölümlerini açar. Orta viewport aktif bölümü ve seçimi gösterir. Sağ Inspector, seçili düzenleme bağlamının alanlarını sunar. Tam genişlikteki alt dock, **Content Library** için ayrı bir sekme açar. Timeline, Asset Details, Console ve Build Output aynı alt dock'ta kendi sekmelerini kullanır. Favoriler Content Library içindedir.

| Alan | Bugün çalışan yol | Planlanan artış |
| --- | --- | --- |
| Explorer | Levels ve Scene Objects, tekli seçim, adlandırma, çoğaltma, silme, parent sürükleme | G1 aktif bölüm ve odak kuralları. G4 çoklu seçim ve bağımlılık gösterimi. G6 büyük katalogda arama. |
| Content Library | Klasör gezinme, filtreler, görünümler, favori, native import, görsel/nesne tanımı yerleştirme | G4 tipli picker, kaynak yenileme, revision ve bağımlılık tanısı. |
| Viewport | Pan, zoom, Frame level, seçim, kompozisyon ve nesne tanımı bırakma, 2D ve izometrik önizleme | G1 hassas tekli transform. G4 çoklu seçim, ortak manipülasyon ve snap. G6 kamera/pixel-art düzenleme. |
| Inspector | Level source, Scene instance, sayısal alanlar, bileşenler, nesne tanımı ve yerel alan farkları | G1 gerekli kaynak alanları. G4 şemadan alan üretme, seçim kapsamları, prefab iş akışı. |
| Timeline / Asset Details | Bağlı kompozisyonları kaynak editöründe açma, varlık adı/türü/konumu | G4 geçersiz bağ uyarısı ve kaynak konumlama. G6 sahip editöre klip ve kanal bazında geçiş. |

[GameDock](../../../../components/desktop/game/GameDock.tsx) mevcut dock sahibi olarak kalır. Window menüsünden gösterme, gizleme ve açılan ayrı pencere davranışları dock sistemi üzerinden gelir. Varsayılan yerleşim, kayıtlı kullanıcı oranları ve sekme odağı korunarak migrate edilir. Bir paneli gizleme, sekme değiştirme, klasör gezinme ve viewport pan/zoom işlemleri workspace geçmişine aittir. Proje Undo geçmişine yalnız kaynak komutları girer.

**Genişlik ve klavye kabulü.** Gerçek editörde 1440×900 ve 1280×800 pencereyi normal ölçekte aç. 820×560 pencerede %200 editör ölçeğini ayrıca ölç. Dar düzende viewport ve sol/sağ araçlara mevcut kompakt dock sekmelerinden eriş. Content Library alt dock'ta ayrı kalır. Bir panelin yatay kırpılması veya menünün pencere dışına taşması kabul hatasıdır. Tab ile ana kontroller, ok tuşlarıyla odaklı liste, Enter ile açma, Space ile seçim ve Esc ile açılan menüden geri dönüş denenir. Ekran okuyucu seçim, salt okunur ve pasif durumun metnini duyurur. Renk ve odak için masaüstü semantik token'ları kullanılır.

## 2. Levels ve Scene Objects

### Bölüm oluştur, aç ve düzenle — G1

1. Kullanıcı sol **Levels** bölümünde **Create level** ya da alt Content Library'de **Add → Level** seçer. İki giriş mevcut adlandırma diyaloğunu ve aynı Game komutunu kullanır. Library girişinde aktif Game klasörü seçiliyse hedef klasör gösterilir.
2. Diyalog açıkken ad alanı odaklanır. Boş veya geçersiz ad, alan yanında görünür. Başarılı oluşturma yeni level kimliğini üretir, level satırını görünür kılar ve viewport'u açar. Odağı açılan satıra taşır. Vazgeçme odağı çağıran kontrole döndürür.
3. Explorer satırı, Library level kartı ve Project dalı aynı level kimliğini açar. Inspector, level adını, boyutunu, başlangıç sağlığını ve tanımlı spawn/exit kayıtlarını gösterir. Oyuncu veya spawn gerektirmeyen boş level, geçerli bir açılış ve düzenleme durumudur.
4. F2 veya bağlam menüsünden yeniden adlandırma level kimliğini korur. Çoğaltma yeni level kimliği ve yerel varış kimlikleri üretir. Dışarıya giden başvurular korunur. Kaynağı silme öncesi EntryFlow, spawn ve çıkış başvurularının etkisi gösterilir. Zorunlu başvuru için hedefi düzeltme veya iptal sunulur. Başarılı silmeden sonra en yakın geçerli satır seçilir.

**Sahip ve Undo.** [GameExplorer](../../../../components/desktop/game/GameExplorer.tsx), [DesktopGameWorkspace](../../../../components/desktop/DesktopGameWorkspace.tsx) ve [GameWorkspace](../../../editor/session/GameWorkspace.ts) mevcut seçme ve kaynak komutu sınırlarını kullanır. Bölüm seçimi workspace state, oluşturma/ad/çoğaltma/silme kaynak komutudur. Tek kaynak eylemi bir Undo kaydı üretir. Kalıcı level kimliği görünür ad ve klasör konumundan ayrı tutulur.

**Kabul.** G1'de klavyeyle aynı level'ı oluştur, adını değiştir, kaydet ve yeniden aç. Levels ve Library aynı kimliği gösterir. G4'te bir bağlı çıkış ve bir dış başvuru içeren level çoğaltmasını aç. Yeni yerel hedefin kopya kimliği, dış hedefin eski kimliği ve bir Undo kaydı kalır. Reddedilen girişte geçmiş ve etkin level korunur. AT-004/006/031/034.

### Nesne seç, bağla ve düzenle — G1/G4

- **G1.** Scene Objects yalnız aktif level'ın instance'larını hiyerarşik sırayla gösterir. Boş level'da mevcut **Add empty object** eylemi erişilebilir kalır. Explorer satırı ve viewport seçimi aynı stable ID'yi kullanır. **Level properties**, boş tuval ve Esc seçimden çıkış yollarıdır. F2, Delete ve mevcut duplicate kısayolu odaklı nesneye uygulanır. Metin/sayı düzenleyicisi odağında bu kısayollar alanın kontrolündedir.
- **G4.** Çoklu seçimde seçilen sayısı ve birincil nesne görünür. Aralık seçimi Explorer sırasını kullanır. Bir üst ve alt nesne birlikte taşındığında delta hiyerarşinin seçilen köklerine bir kez uygulanır. Kapatılan bir dalın içindeki seçili nesne, **Reveal in Scene Objects** eylemiyle tekrar görünür olur.
- Parent hedefi sürükleme ve Inspector'daki tipli Parent seçicisi üzerinden değişir. Kök hedefi için **Move to level root** eylemi kullanılır. Döngü, başka level'dan nesne, silinmiş hedef, tekil dönüşüm veya temsil edilemeyen shear açıklanır. Commit reddinde kaynak ve seçili satır korunur. Açık parent kaldırma komutu, hesaplanabilir dünya pozunu taşır.
- Silme yalnız onu çağıran bağlamın seçimini etkiler. Silinen bağlı kaynak için geçerli geri alma veya yeniden bağlama sunulur. Aktif level değişince önceki level'ın nesne seçimi yeni level'a taşınmaz. Yükleme hatasında önceki geçerli viewport seçili kalır ve Console ilgili level'a bağlantı verir.

**Kabul.** AT-017, AT-019 ve AT-031–034. Bir ebeveyn ve çocuğu seç. Dünya uzayında +10 birim x taşı. İkisinin de dünya konumu tam +10 artar. Çocuğun yerel konumu korunur. Esc, ilk pozları geri getirir ve Undo geçmişi aynı kalır. Kök taşıma ve görünür farklı parent denemesinde dünya pozu sabit kalır. Uyumsuz dönüşüm her iki girişten aynı tanıyı verir. Menü ve viewport aynı validator ile sonuçlanır.

## 3. Content Library ve Asset Details

### Bul, seç ve sahneye yerleştir — G1/G4

1. Kullanıcı alt dock'taki **Content Library** sekmesine gelir. Sol kaynak ağacında Game ve proje klasörleri, sağda içerik gösterilir. Breadcrumb ve geri/ileri konumu değiştirir. Arama ve tür filtresi birlikte uygulanır. Tiles, List ve Columns aynı sıralamayı ve seçili ID'yi kullanır. Kart önizlemesi görünüm alanına girdikçe yüklenir.
2. Tıklama ya da Space, varlığı seçer ve **Asset Details** bağlamını doldurur. Enter veya çift tıklama kaynağa gider. Level aktif sahneyi değiştirir. Kompozisyon ve model mevcut kaynak editöründe açılır. Favoriye ekleme kimlik tabanlı bir gezinme kısayoludur. Görünüm ve arama değişince seçili varlık sonuç dışında kalabilir. Ayrıntı paneli görünür seçimi takip eder, bir seçim üretmez.
3. Kullanılabilir kompozisyon veya nesne tanımı viewport'a sürüklenir. Geçerli alan ve yerleşim önizlemesi görünür. Klavyede kartı seçip **Place in level** ile aynı factory çağrılır. Klavye yerleştirmesi etkin viewport'un dünya merkezini kullanır. Yerleştirilen instance sahne seçiminde işaretlenir ve Library varlık seçimi ayrı kalır. Unsupported asset kartı türünü ve izin verilen düzenleme yolunu gösterir.
4. Boş klasör, filtre sonucu bulunmayan klasör, kaynak yüklenirken bekleme ve okunamayan önizleme ayrı durumlardır. Filtre sonucu yoksa **Clear filters**, mevcut klasör boşsa **Add** önerilir. Önizleme hatası yalnız thumbnail'i düşürür. Gerçek kaynak eksikse kart ve Inspector referansın durumunu metinle gösterir. **Locate source** veya tipli yeniden bağlama komutu, kullanıcıya aynı ID'yi koruyacak yolu öncelikli sunar.

**Sahip ve Undo.** [GameContentLibrary](../../../../components/desktop/game/GameContentLibrary.tsx) ile [katalog görünümü](../../../../components/desktop/game/gameLibraryCatalog.ts) mevcut [AssetRegistry](../../../asset/AssetRegistry.ts) ve proje ağaçlarını okur. Workspace favori, görünüm, filtre ve gezinme geçmişini tutar. Proje varlık ve yerleştirme ilişkisini saklar. Scene Objects instance ID, Library ise türüyle beraber source ID taşır. Yerleştirme kaynak kimliğini kullanan tek Game komutudur.

**Kabul.** AT-007/010/024/031/032. Levels kartı ve Explorer aynı kaynağı açar. Filtre araması ve List/Tiles değişimi sırasında odak geçerli kartta ya da filtre girişinde kalır. Bir kompozisyonu sürükleyerek ve **Place in level** ile iki kez yerleştir. İki instance, tek kaynak ID ve ayrı Undo kayıtları görülür. Asset Details sekmesine geçip geri dönünce klasör ve kart seçimi korunur. Thumbnail hatası başka kartın önizlemesini değiştirmez.

### İçe aktar, kaynağı güncelle ve referansı onar — G4

- **Bugünkü yol.** **Import** ve **New folder**, yazılabilir native proje klasörüyle çalışır. **Save All**, mevcut Project kaydını çağırır. 2D composition ve 3D scene üretim eylemleri, kendi üretim editörüne gider. 3D kaynağın kütüphanede bulunması dosya/üretim erişimini sağlar. Game runtime uygunluğu capability'de ayrı görünür.
- **İçe aktarma.** Kullanıcı aktif klasörü görür ve **Import** ile dosyaları seçer. Dosya okuma, doğrulama ve hazırlama sırasında bekleyen kayıtlar gösterilir. Başarılı kayıtlar import transaction'ından sonra ortaya çıkar. Grup hatasında dosya günlüğü neden ve tekrar denenecek satırları gösterir. İptal görünümü son geçerli kayıtları korur, staging kaynakları bırakılır. Yazılabilir konum eksikse mevcut Project kaydetme yoluna bağlantı verilir.
- **Asset Details.** Seçili öğe için ad, tür, konum, kaynak revision'ı ve varsa eksik bağlı varlık bilgisi gösterilir. **Open source** ve mevcut **Reveal in Finder**, kaynak sahibi izin verdiğinde açılır. Mevcut varlık yenilemeye uygunsa **Reimport** dosya ilişkisinden çalışır. Yeni revision açık sahne taslağına transaction sonucuyla görünür. Devam eden Play/build, sabitlendiği revision'ı kullanır.
- **Varlık seçici.** Inspector ve Game Settings, alanın kabul ettiği tür ve capability ile aynı katalog indeksini açar. Arama ile tür ve ad seçilir. Geçerli kartın adı, tipi ve konumu görünür. Başvuruyu silme isteğe bağlı alan için mümkündür. Bozuk kayıt silinip gizlenmeden konumu ve onarım eylemi gösterilir. Yanlış tür, eski revision ve başka projeden drag validator'da reddedilir.
- **Onarım.** Klasör/varlık adı değişiminde bağlı sahne satırları aynı ID ile güncellenir. Bir kaynak artık bulunamıyorsa aktif kayıt korunur, bağımlı alanlar işaretlenir. Kullanıcı doğru varlığı eşlediğinde önceki bağ seçeneği tek Undo adımıyla geri gelir. Diskteki dosya kopyalama ve kaynak bağını geri alma kapsamı native proje akışında açıkça belirtilir.

**Sahip ve kabul.** [ImportManager](../../../import/ImportManager.ts), [AssetSourcePool](../../../asset/sources/AssetSourcePool.ts) ve [native ProjectStore](../../../../../packages/desktop/project/store.cjs) tekrar kullanılır. AST-001–008 ve AT-007–011/040/041. Aynı resmi iki instance'a bağla. Yeniden adlandır, taşı ve yeniden içe aktar. İki instance aynı asset ID'yi çözer, revision değişir, instance world pozları korunur. Yarım yenileme önceki geçerli revizyonu korur. Play sırasında yenileme aktif session revision'ını değiştirmez. Capability engelinde picker, Inspector ve build aynı gerekçeyi gösterir.

## 4. Viewport, transform ve kamera

### Düzenleme alanı — G1/G4

- Viewport başlığı aktif level, düzenleme/önizleme bağlamı ve aktif cihaz preset'ini görünür kılar. Var olan **Viewport Settings** yerel görünüm ve overlay ayarını açar. **Game Preview** cihaz preset'i ve geçici ölçeklemeyi açar. Game Settings'te tasarım çözünürlüğü ve kalıcı Camera2D değerleri düzenlenir.
- **G1.** Seçili öğe sınırı ve sayısal Transform 2D alanı aynı kaynak pozu okur. Mevcut [ScrubInput](../../../../components/inputs/ScrubInput.tsx) üzerinden birim, adım, min/max ve varsayılan reset davranışı korunur. Sayı girme ve sahne işaretçisi aynı transform komutuna bağlanır. Tuval içinde seçim erişilemiyorsa Explorer satırı ve Inspector alanı eşdeğer düzenleme yoludur.
- **G4.** Mevcut seçim/pan ve manipülasyon yaklaşımıyla taşıma, döndürme ve ölçekleme. Sürükleme başında kaynak revision ve pozlar tutulur. Geçici konum sadece viewport ve Inspector taslağında görünür. Pointer up bir komut commit eder. Esc, pointer capture kaybı veya belge değişimi ilk pozu geri getirir. Yerel/dünya uzayı ve grid/pixel/tile snap ayrımı mevcut araç yüzeyinde görünür. Panel daraldığında araç erişimi menü veya odak döngüsü üzerinden sürer.
- DPI, pan/zoom, cihaz çerçevesi ve letterbox dönüşümleri görselle aynı ters matrisi kullanır. Fit ve Integer boş şeritleri bırakma dışı tutar. Fill kırpılmış bölgeyi hesapla, Stretch iki ekseni bağımsız çevir. Geçersiz sahne veya letterbox'a bırakma instance üretmez. Üzerinde çalışılan level yüklenemediğinde geçerli önceki görünüm ve uygun retry yolu kalır.

**Kabul.** AT-019/024/031/033. Aynı dünya noktası 16:9 ve 9:16 önizlemede, %100 ve %200 editör ölçeğinde aynı kayıtlı koordinata dönüşür. Fit ve Integer boş şeridinde drop işlem üretmez. 10 birim grid ile 14 birimden bırakılan konum seçili snap tanımına göre 10 birime gider. Klavye veya Inspector ile eşdeğer hareket aynı alanları değiştirir. Undo ve Redo birer adımda kaynak pozunu geri yükler. Mevcut [geometri testlerini](../../../../components/desktop/game/gameViewportGeometry.test.ts) genişlet ve gerçek viewport smoke ile eşle.

### Camera2D ve cihaz önizlemesi — G1/G6

- **G1.** Kamera oluşturma ve **Frame level**, boş level da dahil geçerli sahneyi açar. Geçici viewport kamerasının zoom ve pan değeri workspace'e aittir. Game Preview'daki cihaz ve scaling değişimi önceki düzenleme seçimlerini korur.
- **G6.** Camera2D Inspector'da ortografik kapsam, PPU, pixel snap, bounds, tipli takip hedefi ve ilgili background görünür. Hedef bulunmadığında kaynak hata ve yeniden seçme sunulur. Play sırasında authored değerler kilitlenir ve görüntüleme bağlamı metinle okunur. Mevcut izometrik editör önizlemesi ve pasif 3D seçeneği capability açıklamasını sürdürür.
- Frame / tick bilgisi ayrı okunur. Realtime açıkken ölçülen sunum FPS'si gösterilir. Play, Pause, Step ve Stop davranışı runtime sahibiyle çalışır. Step bir paused tick, zoom ve pan ise workspace etkileşimidir. Stop eski seçimin ve kamera görünümünün editör bağlamına dönüşünü taşır.

**Kabul.** AT-012/013/024/025. 9:16 cihaz görünümünde bir collider'ın sahnedeki kayıtlı boyutunu ölç. Kamera zoom'u ve pixel snap değişince collider boyutu aynı kalır. Editör kamerası ve Camera2D farklı pozlar alır. Kaydet/aç sonrası Camera2D proje değerinden, editör görünümü workspace tercihinden çözülür. Boş level, sprite ve Letterbox senaryolarında Play ve bağımsız test paketinin kamera örnekleri ayrı ölçülür.

## 5. Inspector, nesne tanımı ve prefab

| Kullanıcı odağı | Panel ve alan davranışı | Sahibin yazma sınırı |
| --- | --- | --- |
| Level | **Level source**, ad, boyut, spawn, exit ve Camera2D ile ilişkili alanlar | Aktif level ID ve proje revision. |
| Scene object | **Scene instance**, Transform 2D, parent, nesne tanımı ve bileşenler | Doğrudan kaynak alanı veya tipli yerel override. |
| Library asset | **Asset Details**, kaynak adı, tür, konum, revision ve kaynak açma | Asset seçiminin sahne nesnesi seçimine etkisi yoktur. Kaynak düzenleme kendi editör komutuna gider. |
| Running entity | G4 **Runtime instance**, live değerler, component authority ve tick | Read-only teşhis. Runtime handle world ve nesil kapsamıyla geçerlidir. |

- **G1.** [GameInspector](../../../../components/desktop/game/GameInspector.tsx) ve mevcut bileşen kayıt alanları sayı, enum, varlık referansı, varsayılan ve validasyon metnini ortak kaynaktan alır. Geçersiz giriş alanın yanında kalır. Kullanıcı Esc veya **Reset** ile taslağı terk edebilir. Bir bileşenin zorunlu sağlayıcısı aynı transaction'da eklenir. Çakışan tür veya read-only authority, nedeni ve düzenleme kapsamıyla görünür. Alan commit'i sırasında seçim değişmişse eski seçimin taslağı yeni nesneye gitmez.
- **G4 prefab.** Bugün **Create definition from object** bileşen varsayılanlarını paylaştırır. Linked scene module, bağlı hiyerarşi yerleştirme için mevcut temeldir. Prefab işi, bu sahipleri değerlendirip gerekli stable iç node/component eşlemesini ekler. **Create prefab** Library'de bir kaynak hazırlar. Sahneye bırakma veya **Place in level**, bağımsız instance kimliği üretir. Inspector kaynak değer, instance farkı ve değişikliğin hedefini görünür kılar.
- **Revert**, seçili override'ı kaynak değerine döndürür. **Apply to source**, değişen alan ve etkilenecek instance sayısını gösterir. Kullanıcı onaylarsa revision karşılaştırması yapıp tek işlemle uygular. Kaynak düzenli bir şekilde güncellenirken diğer instance'ların yerel override'ları korunur. **Unpack** kaynak tanımını tutar ve seçili instance bağını ayırır. Bunlar ortak Undo üzerinden geri alınır.
- Şema alanı veya kaynak asset kaybolduğunda Inspector önceki kimliği ve çözümlenemeyen nedeni gösterir. Yeniden bağlama geçerli seçimle tek komut üretir. Eski revision ile Apply başlamışsa ekran güncel kaynak ve kullanıcının taslağını gösterir. Kullanıcı yeniden çözümler ya da vazgeçer. Prefab varyantında kullanıcı seçili node/alan bağlamını ve değişiklik sayısını görür.

**Sahip ve kabul.** [componentAuthoring](../../componentAuthoring.ts), [componentRegistry](../../componentRegistry.ts) ve [scene modules](../../presentation/sceneModules.ts). AT-004/006/019/032–034. Aynı kaynaktan iki instance oluştur. Birinde tek yerel alan değiştir. Diğerinde kaynak güncellemesi ve önceki override alanının durumu ayrı ayrı doğrulanır. Revert ve Unpack için Undo/Redo ve kayıt/aç test edilir. Koşullu bölümde eksik dependency mesajı, geçerli işlemde bir Undo kaydı ve stale revision durumunda sıfır mutasyon gözlenir.

## 6. Timeline ve kaynak editörüne dönüş

- **G1.** Alt dock'taki Timeline sekmesi aktif level'ın kullandığı 2D composition ve timeline bağlantılarını gösterir. Bağ yoksa hangi nesneye kompozisyon atanabileceği anlaşılır. Kullanıcı **Open source** ile ilgili 2D dokümanı açar. Game nesnesinin seçimi ve level workspace geçmişinde saklanır.
- **G4.** Asset Details, Inspector ve Timeline aynı composition/clip ID ve revision'ı çözer. Silinen veya değiştirilemeyen bağ için tanı kaynağın satırına gider. Reimport sonrası doğru revision kullanılır. Kaynak editörü açılmadığında geçerli Game deneyimi sürer ve yeniden deneme seçeneği gösterilir.
- **G6.** Var olan Timeline/Animation Controller sahiplerini kullan. Game Timeline, seçili nesne veya level'ın ilişkili klibini ilgili üretim editöründe hedefler. Kanal açma, scrub ve anahtar taşıma mevcut Timeline komutlarını kullanır. Reveal eylemi kanal ve seçim oluşturmaya gerek kalmadan konuma gider. Önizleme scrub pose'u Play runtime'ına kaynak mutasyonu olarak yazmaz.
- **Kabul.** AT-007/026/031/032. Level içindeki bir instance'dan bağlı klibi aç. 2D kaynakta tek anahtar düzenle ve Undo doğrula. Game'e dönünce aynı level, seçili instance kimliği ve bağlantı görünür. İsim değişiminde bağ sürer. Oturum kapanınca Timeline/thumbnail kaynak lease'i bırakılır.

## Teslim sırası

| Kapı | İlk kullanıcı işi | Başarı kaydı |
| --- | --- | --- |
| G1 | Boş level oluştur, tek varlık veya nesne yerleştir, alan düzenle, Undo, kaydet ve yeniden aç. | Editör ve minimal bağımsız sahne aynı ID/revision setini kullanır. Klavye rotası, seçim ve gerçek render doğrulanır. |
| G4 | Asset'i import/reimport et, bağını onar, prefab düzenle, çoklu seçim ve snap kullan. | Ortak owner ve komut, kaynak kimliği, revision, işlem geçmişi ve capability hatası gözlenir. |
| G6 | Camera2D ve pixel-art ayarla, TileMap düzenle, klip ve Logic editörlerine git, önceki sahne bağlamına dön. | 1440×900, 1280×800, 820×560/%200 QA kaydı. Başarılı, iptal ve hatalı akışlar hem klavye hem fareyle denenir. |

Test kanıtı olarak komut, fixture/revision, hedef ve commit kaydedilir. Mevcut [masaüstü Game smoke](../../../../../packages/desktop/game/smoke.mjs), [catalog](../../../../components/desktop/game/gameLibraryCatalog.test.ts), [authoring](../../../../components/desktop/game/gameAuthoring.test.ts) ve [geometri testleri](../../../../components/desktop/game/gameViewportGeometry.test.ts) bu senaryoların başlangıç noktasıdır.
