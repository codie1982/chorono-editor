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

### Actor oluştur, seç ve düzenle — G1/G4

**G1 · Oluşturma ve yerleştirme.** **Scene Objects > Add Actor > Empty** mevcut boş nesne komutuyla aktif level'a bir Actor ekler. **Player**, **Wall** ve **Sensor** mevcut hazır ekleme seçenekleridir. **Content Library > Add > Object Definition** yeniden kullanılabilir varsayılanları kütüphanede oluşturur. Kaynak kartındaki **Place in level** veya viewport'a bırakma, o tanıma bağlı bir Actor yerleştirir. Her yerleştirme kendi `SceneEntity.id` değerini alır ve ortak `definitionId` değerini taşır. Başarılı komuttan sonra ağaç yeni satırı seçer ve viewport seçimi gösterir.

**Sağ Inspector taslağı**

    Actor adı                 Scene instance
    Bağlı Nesne Tanımı        Open Source
    ▾ Transform               Parent · X · Y · Rotation · Scale
    ▾ Components              Add Component
    ▸ Behavior                Bağlı graph / New Behavior
    ▸ Overrides               Değiştirilen alanlar

- **Seçim.** Scene Objects aktif level'ın Actor'larını ve parent ilişkilerini gösterir. Explorer satırı ve viewport aynı instance kimliğini seçer. Library kendi kaynak seçimini saklar. Boş tuval, **Level properties** veya ilgili bağlamda Esc, Level Inspector'a döner. F2 yeniden adlandırır. Delete ve mevcut duplicate kısayolu odaklı Actor'a uygulanır. Alan düzenlenirken klavye girdisi alanda kalır. Silme veya çoğaltma sonrası odak ilgili geçerli ağaç satırına gider.
- **Kaynak ve kapsam.** Actor başlığı düzenlenebilir adı, **Scene instance** kapsamını ve varsa bağlı tanımı gösterir. **Open Source** aynı tanımı Library'de seçer ve tanım kapsamını açar. Bağ yoksa **Create definition from object** mevcut bileşen değerlerinden kaynak oluşturma yoludur. Tanımdan geri dönüldüğünde level, Actor ve viewport konumu korunur. Hedef tanım eksikse referans ve **Relink…** görünür. **Behavior** bağlı graph'ı gösterir. G5'te **New Behavior** Library ile aynı graph oluşturma komutunu kullanır. **Overrides** bağlı örneğin değiştirdiği alanları listeler.
- **G4.** Çoklu seçimde seçilen sayısı ve birincil nesne görünür. Aralık seçimi Explorer sırasını kullanır. Bir üst ve alt nesne birlikte taşındığında delta hiyerarşinin seçilen köklerine bir kez uygulanır. Kapatılan bir dalın içindeki seçili nesne, **Reveal in Scene Objects** eylemiyle tekrar görünür olur.
- Parent hedefi sürükleme ve Inspector'daki tipli Parent seçicisi üzerinden değişir. Kök hedefi için **Move to level root** eylemi kullanılır. Döngü, başka level'dan nesne, silinmiş hedef, tekil dönüşüm veya temsil edilemeyen shear açıklanır. Commit reddinde kaynak ve seçili satır korunur. Açık parent kaldırma komutu, hesaplanabilir dünya pozunu taşır.
- Silme yalnız onu çağıran bağlamın seçimini etkiler. Silinen bağlı kaynak için geçerli geri alma veya yeniden bağlama sunulur. Aktif level değişince önceki level'ın nesne seçimi yeni level'a taşınmaz. Yükleme hatasında önceki geçerli viewport seçili kalır ve Console ilgili level'a bağlantı verir.

**Kabul.** AT-004/006/017/019/031–034. Boş Actor'ı klavyeyle oluştur, adlandır ve viewport'tan tekrar seç. Tek tanımdan iki Actor yerleştir. İki farklı instance kimliği ve aynı tanım kimliği kaydet/aç sonrasında korunur. Bir Actor'ı seçince Library kart seçimi korunur. Bir ebeveyn ve çocuğu dünya uzayında +10 birim x taşı. İkisinin de dünya konumu +10 artar ve çocuğun yerel konumu korunur. Esc ilk pozları ve önceki Undo geçmişini korur. Kök taşıma ve geçerli reparent denemesinde dünya pozu sabit kalır. Uyumsuz dönüşüm, menü ve viewport girişlerinde aynı tanıyı verir.

## 3. Content Library ve Asset Details

### Bul, seç ve sahneye yerleştir — G1/G4

1. Kullanıcı alt dock'taki **Content Library** sekmesine gelir. Sol kaynak ağacında Game ve proje klasörleri, sağda içerik gösterilir. Breadcrumb ve geri/ileri konumu değiştirir. Arama ve tür filtresi birlikte uygulanır. Tiles, List ve Columns aynı sıralamayı ve seçili ID'yi kullanır. Kart önizlemesi görünüm alanına girdikçe yüklenir.
2. Tıklama ya da Space, varlığı seçer ve **Asset Details** bağlamını doldurur. Enter veya çift tıklama kaynağa gider. Level aktif sahneyi değiştirir. Kompozisyon ve model mevcut kaynak editöründe açılır. Favoriye ekleme kimlik tabanlı bir gezinme kısayoludur. Görünüm ve arama değişince seçili varlık sonuç dışında kalabilir. Ayrıntı paneli görünür seçimi takip eder, bir seçim üretmez.
3. Kullanılabilir kompozisyon veya nesne tanımı viewport'a sürüklenir. Geçerli alan ve yerleşim önizlemesi görünür. Klavyede kartı seçip **Place in level** ile aynı factory çağrılır. Klavye yerleştirmesi etkin viewport'un dünya merkezini kullanır. Yerleştirilen instance sahne seçiminde işaretlenir ve Library varlık seçimi ayrı kalır. Unsupported asset kartı türünü ve izin verilen düzenleme yolunu gösterir.
4. Boş klasör, filtre sonucu bulunmayan klasör, kaynak yüklenirken bekleme ve okunamayan önizleme ayrı durumlardır. Filtre sonucu yoksa **Clear filters**, mevcut klasör boşsa **Add** önerilir. Önizleme hatası yalnız thumbnail'i düşürür. Gerçek kaynak eksikse kart ve Inspector referansın durumunu metinle gösterir. **Locate source** veya tipli yeniden bağlama komutu, kullanıcıya aynı ID'yi koruyacak yolu öncelikli sunar.

**Sahip ve Undo.** [GameContentLibrary](../../../../components/desktop/game/GameContentLibrary.tsx) ile [katalog görünümü](../../../../components/desktop/game/gameLibraryCatalog.ts) mevcut [AssetRegistry](../../../asset/AssetRegistry.ts) ve proje ağaçlarını okur. Workspace favori, görünüm, filtre ve gezinme geçmişini tutar. Proje varlık ve yerleştirme ilişkisini saklar. Scene Objects instance ID, Library ise türüyle beraber source ID taşır. Yerleştirme kaynak kimliğini kullanan tek Game komutudur.

**Kabul.** AT-007/010/024/031/032. Levels kartı ve Explorer aynı kaynağı açar. Filtre araması ve List/Tiles değişimi sırasında odak geçerli kartta ya da filtre girişinde kalır. Bir kompozisyonu sürükleyerek ve **Place in level** ile iki kez yerleştir. İki instance, tek kaynak ID ve ayrı Undo kayıtları görülür. Asset Details sekmesine geçip geri dönünce klasör ve kart seçimi korunur. Thumbnail hatası başka kartın önizlemesini değiştirmez.

### Add menüsü, kaynak oluşturma ve kayıt — G1/G4/G5/G6

| Add girişi | Çalışan kapsam |
| --- | --- |
| **Level** | Game bölümü oluşturur. Bölüm kaydedilip yeniden açılabilir. |
| **Object definition** | Paylaşılan Nesne Tanımı oluşturur. Object Workshop'ta üyeler ve mevcut Construction menteşe alanları düzenlenir. **Place in level** bağlı Actor ekler. |
| **Behavior Graph** | Visual Code'da açılabilen ve Actor'a bağlanabilen düğüm kaynağı oluşturur. |
| **Code Component** | TypeScript kaynağı oluşturur. Actor Inspector'da girişler tipli parametrelere bağlanır. |
| **Setup Flow** | Üye şablonları ve girişleri ayrı bir varlıkta saklar. Nesne Atölyesi'nin Construction alanı varlığı bağlar ve üretilen hiyerarşiyi gösterir. |
| **Logic & Animation → Animation Controller** | Var olan 2D kompozisyonda paylaşılan Animation Controller oluşturur. Klip ve Speed Blend bağları düzenlenebilir. |
| **UI Screen** | Düzenlenebilir ekran belgesi oluşturur. Atanmış HUD, Pause ve Main Menu ekranları Play'de çalışır. Result Flow bağlantısı planlandı. |
| **Production assets → 2D Scene** | 2D Graphics kaynak sahnesi oluşturur ve karttan tekrar açılır. Kaynak Game Actor'ına bağlanabilir. |
| **Production assets → 3D Scene** | 3D Modeling kaynak sahnesi oluşturur ve karttan tekrar açılır. Bağlı görsel 3D Scene görünümüne yerleştirilebilir. Tam 3D Game yürütme profili açık. |
| **Production assets → Image…** | Görseli içe alır. Kaynak Texture Edit'te açılabilir ve **Use as Sprite** ile Actor'a bağlanabilir. |
| **Get content → Import 2D Composition…** | Desteklenen Chorono Scene JSON dosyasının etkin 2D sahnesini alır. Bağlı Actor yerleştirme ve uyumlu Reimport çalışır. |
| **Get content → Import files** ve **New folder** | Kaydedilmiş ve yazılabilir Project klasöründe dosya ekler veya klasör oluşturur. |

**Prefab ve TileMap girişleri.** **Prefab…** seçili Actor hiyerarşisini Library’ye kaydeder. **Import Sprite Sheet…** ve **Import Tileset…** dosyadan atlas oluşturur. Texture Edit’te kaydedilmiş Sprite kartında **Use as Sprite Sheet** ve **Use as Tileset** mevcut ızgara ve kareleri kullanır. Game kartındaki **Refresh from Texture** yeni görseli tek Undo adımında alır. **TileMap…** veya Tileset kartındaki **Create TileMap**, Level’a düzenlenebilir karo ve çarpışma katmanları ekler. Yeniden kullanılabilir **Material**, **Effect**, ses ve **Scene Sequence** kaynakları planlıdır. [Prefab](../../prefab/README.md) · [TileMap](../../tilemap/README.md) · [Güncel geliştirme sırası](../README.md#editörün-hemen-sonraki-işleri)

1. **Hedefi seç.** Alt dock'ta sol ağaçtan klasör seçilir. **Add** açıkken hedef breadcrumb görünür. Düzenlenebilir Game klasörü seçiliyse Game kaynağı oraya yazılır. Game kökünde türün varsayılan klasörü kullanılır ve onay öncesi gösterilir. Dosya aktarımı ve klasör oluşturma yazılabilir kayıtlı proje gerektirir. Uygun olmayan konum, devam eden dosya işlemi veya Play kilidi, ilgili engeli ve mümkünse düzeltme yolunu gösterir.
2. **Oluştur.** Level ve Object Definition mevcut adlandırma diyaloğunu açar. İlk odak ad alanındadır. Diğer kaynaklar ilgili üretim sahibinin oluşturma komutunu açar. Onay anında hedef, ad ve proje revizyonu tekrar doğrulanır. Kaynak kimliği ve klasör bağı tek proje komutuyla kaydedilir. Geçersiz ad veya değişen hedef diyaloğu, yazılan adı ve düzeltme yolunu görünür tutar. Bekleyen işlemde ikinci onay pasiftir.
3. **Bul ve aç.** Başarılı işlem yeni kartı görünür kılar. Etkin filtre kartı gizlerse **Reveal** kartı bulma yoludur. Level aktif bölümü açar. Object Definition kartında Enter, tanımın Inspector kapsamını açar. 2D Composition ve 3D Scene kendi üretim editörlerine gider. 3D Scene ayrıntısında Modeling bağlantısı ve Game runtime uygunluğu ayrı gösterilir. Yerleştirilebilir kartta **Place in level** ayrı Actor kimliği ve ayrı Undo kaydı üretir.
4. **Kaydet veya vazgeç.** **Save All** mevcut Project kaydını çağırır. Game kaynak komutu Undo/Redo'ya girer. Diskteki klasör ve dosya işlemlerinin kapsamını Project sahibi gösterir. Klavyede Enter veya Space Add menüsünü açar, ok tuşları öğe ve alt menülerde gezinir, Enter komutu çağırır. Esc menüyü kapatıp odağı Add'e döndürür. Adlandırma iptalinde açan kontrole dönülür. %200 ölçekte menü ve diyalog odaklı öğeyi görünür tutar.

**Üretim kaynağını aç.** Kartta çift tıklama ve Enter aynı komutu çağırır. 2D Scene **2D Graphics**, 3D Scene **3D Modeling**, Image **Texture Edit** içinde açılır. **Image…** mevcut import doğrulamasını kullanır ve PNG, JPEG, WebP veya AVIF dosyasını 4096 × 4096 piksele kadar Project'in **Assets → 2D Mode → Images** koleksiyonuna ekler. Game kartı görünür ve seçili olur. İçe alma komutu yalnız görsel kaynağı kaydeder.

**Kabul.** AT-004/006/007/010/031/032. Klavyeyle bir Game klasörüne Level ve Object Definition ekle. Her birinin doğru hedefte ve tek Undo kaydıyla oluştuğunu doğrula. Save All ve yeniden açma sonrası aynı klasör ve kaynak kimliği görünür. Geçersiz hedef ve iptal kaynak geçmişini korur. Object Definition kartı kaynak Inspector'ını açar. Aynı karttan iki yerleştirme farklı Actor kimlikleri ve tek kaynak kimliği üretir.

### İçe aktar, kaynağı güncelle ve referansı onar — G4

**Content Library kaynak işlemleri.** Image kartında veya harici GLB/glTF ile oluşturulan 3D kartta **Reimport…** ile güncellenmiş dosyayı seç. Proje mevcut varlık kimliğini ve kart adını kullanır. Dosya türü ve çözümleme tamamlandıktan sonra kaynak sahibi tek komutla yeni revizyonu yayımlar. Hatalı dosyada önceki revizyon çizilmeye devam eder. Tek bitmap kaynağı olan Texture Edit belgesi yeni bitmap ile tekrar işlenir ve düzenlenebilir katmanlarını saklar. Revizyona bağlı 3D düzenlemelerde yeni dosya ayrı bir Modeling kaynağı olarak açılabilir ve Game bağı **Relink** ile taşınabilir.

**Eksik veya değiştirilecek bağ.** Content Library'de **Game → Missing Sources** eksik görsel bağları kart olarak gösterir. Bağlı kaynak kartındaki **Relink…** ile mevcut projeden aynı türde bir Texture, 3D sahne/model, 2D kompozisyon veya katman seçilir. Dialog, etkilenen Actor sayısını gösterir. Onay, görsel adresleri tek bir Game Undo adımında değiştirir. Actor kimliği, konumu, ölçeği, Collider, Trigger ve kaynak dışındaki bileşenler Game sahibinde kalır. Harici 2D kompozisyonu dosyadan yenilemek, ayrı 2D proje aktarım akışının kapsamındadır. Bu dilim Mimari Sözleşme v1 sayfa 10–11, AST-001–008'e dayanır.

- **İçe aktarma.** Kullanıcı aktif klasörü görür ve **Import** ile dosyaları seçer. Dosya okuma, doğrulama ve hazırlama sırasında bekleyen kayıtlar gösterilir. Başarılı kayıtlar import transaction'ından sonra ortaya çıkar. Grup hatasında dosya günlüğü neden ve tekrar denenecek satırları gösterir. İptal görünümü son geçerli kayıtları korur, staging kaynakları bırakılır. Yazılabilir konum eksikse mevcut Project kaydetme yoluna bağlantı verilir.
- **Asset Details.** Seçili öğe için ad, tür, konum, kaynak revision'ı ve varsa eksik bağlı varlık bilgisi gösterilir. **Open source** ve mevcut **Reveal in Finder**, kaynak sahibi izin verdiğinde açılır. Mevcut varlık yenilemeye uygunsa **Reimport** dosya ilişkisinden çalışır. Yeni revision açık sahne taslağına transaction sonucuyla görünür. Devam eden Play/build, sabitlendiği revision'ı kullanır.
- **Varlık seçici.** Inspector ve Game Settings, alanın kabul ettiği tür ve capability ile aynı katalog indeksini açar. Arama ile tür ve ad seçilir. Geçerli kartın adı, tipi ve konumu görünür. Başvuruyu silme isteğe bağlı alan için mümkündür. Bozuk kayıt silinip gizlenmeden konumu ve onarım eylemi gösterilir. Yanlış tür, eski revision ve başka projeden drag validator'da reddedilir.
- **Onarım.** Klasör/varlık adı değişiminde bağlı sahne satırları aynı ID ile güncellenir. Bir kaynak artık bulunamıyorsa aktif kayıt korunur, bağımlı alanlar işaretlenir. Kullanıcı doğru varlığı eşlediğinde önceki bağ seçeneği tek Undo adımıyla geri gelir. Diskteki dosya kopyalama ve kaynak bağını geri alma kapsamı native proje akışında açıkça belirtilir.

**Sahip ve kabul.** [ImportManager](../../../import/ImportManager.ts), [AssetSourcePool](../../../asset/sources/AssetSourcePool.ts) ve [native ProjectStore](../../../../../packages/desktop/project/store.cjs) tekrar kullanılır. AST-001–008 ve AT-007–011/040/041. Aynı resmi iki instance'a bağla. Yeniden adlandır, taşı ve yeniden içe aktar. İki instance aynı asset ID'yi çözer, revision değişir, instance world pozları korunur. Yarım yenileme önceki geçerli revizyonu korur. Play sırasında yenileme aktif session revision'ını değiştirmez. Capability engelinde picker, Inspector ve build aynı gerekçeyi gösterir.

### 2D sahneyi bağla veya aktar · G1/G4

1. **G1/G4 · Aynı Project.** 2D Scene kartındaki **Import to Game** kompozisyonun mevcut kimliğini **Game → GameObjects** altında bir kartla bağlar. Kaynak ve birden fazla yerleştirme aynı kompozisyonu paylaşır. Bağ için bir Game Undo adımı yazılır. Kartın **Place in level** eylemi veya sürükle bırak, kompozisyona bağlı yeni **2D Visual** Actor yerleştirir. **Open Source** kompozisyonu ve timeline'larını 2D editörde açar. Game'e dönünce önceki bölüm ve Actor seçimi korunur. Actor klibi Animation Controller seçicisinden bağlanır. 2D'de çizilmiş menü ve HUD parçaları, [Game içe aktarma ve UI Screen yerleştirme planında](play-and-logic/README.md#2d-motion-içe-aktarma-ve-game-etkileşimi) izlenir.
2. **G4 · Harici kaynak.** **Add > Get content > Import 2D Composition…** Chorono sahne kaynağını önizlemeye okur. Ad, hedef klasör, tasarım boyutu, timeline'lar ve bağlı medya görünür. Özgün kompozisyonu yeni bir Project sahnesi olarak hazırlamak için mevcut sahne çözümleyicisini ve Project2DWorkspace'i kullan. Eski **Open Scene JSON** proje açma, mevcut 2D **Import File** ise katman birleştirme yoludur. [2D JSON çözümleyicisi](../../../import/handlers/document/ChoronoSceneHandler.ts) · [Project2DWorkspace](../../../editor/session/Project2DWorkspace.ts)
3. **Doğrula ve ekle.** İçe aktarma taslağı, desteklenen katman, timeline, State Machine bağı ve bağımlı medyayı gösterir. Ad çakışmasında kullanıcı yeni adı seçer. İç kimlik çakışması ve kopyalanan medya bağları doğrulanan ID eşlemesiyle çözülür. Eksik zorunlu medya ve çözülemeyen referans, kaynak konumunu gösterir. **Import** yeni kompozisyon, klasör bağı ve gerekli kayıtları tek Project işleminde ekler. İptal taslağı bırakır. Yeni kart seçilir. **Place in level** ayrı Actor ve ayrı Undo üretir.
4. **Çalıştır.** Kompozisyon görsel ve zaman çizelgesi kaynağı taşır. Level'ın collider, trigger, spawn ve davranışları Actor ve bölüm komutlarıyla tanımlanır. Uyumsuz medya veya efekt için [oynatma doğrulayıcısı](../../../player/PlaybackCompatibility.ts) hedefteki nedeni gösterir. Desteklenen bake profili varsa açık dönüşüm seçimi sunulur. Play ve Build, çözülmüş kaynak revizyonunu sabitler. Katmanları ayrı Actor'lara dönüştürme işi kendi eşleme ve önizleme sözleşmesini gerektirir.

**Kabul.** AST-001–008, AT-004/006–010/023/024/026/031/040/041. İki timeline ve paylaşılan görseli olan bir 2D kompozisyonu iki Actor'a yerleştir. İki Actor ve tek kompozisyon kimliği oluşur. Kaydet/aç ve kaynak adını değiştirme bağlantıyı korur. Harici belgede mevcut kaynakla çakışan kimlik ve eksik medya senaryolarını çalıştır. Geçerli aktarım tek Undo ile kaldırılır. Eksik zorunlu medya ve iptalde Project revizyonu, etkin level ve katalog korunur. Uyumlu kaynağın başlangıç ve hareketli karesini 2D editör, Game Play ve bağımsız hedefte incele. Uyumsuz özellik aynı kaynak konumuyla editör ve build'de raporlanır.

**Uygulanan harici kaynak akışı.** Content Library'de **Add → Get content → Import 2D Composition…** ile gömülü medyalı Chorono Scene JSON dosyasını seç. Dosyanın etkin 2D sahnesi seçili Game klasörüne eklenir. Game klasörü seçili değilse kart **GameObjects** altında açılır. Ad çakışmasında yerel kopyaya numara eklenir. **Open source** kompozisyonu 2D Motion'da açar. **Place in level** aynı kaynağa bağlı Actor oluşturur.

Karttaki **Reimport…** güncellenmiş dosyayı seçtirir. Project sahne kimliği ve yerel adı korunur. Yeni dosya mevcut Timeline ve State Machine kimliklerini taşır ve etkin Actor animasyon bağlarını çözebilmelidir. Eksik gömülü medya veya bozulan bağ işlemi durdurur. Uyumlu güncelleme 2D sahnenin Undo geçmişine girer ve Game Actor kayıtlarını değiştirmez. G4'teki ad ve içerik önizlemesi ayrı bir düzenleme adımı olarak planlanıyor.

### 2D Motion varlığını Game ekranına al · G4/G6

Alt Content Library'deki **2D Motion** bölümü mevcut Project'in 2D kaynaklarını kart olarak gösterir. Kartın **Import to Game** eyleminde hedef Game klasörü seçilir. Eklenen Game varlığı kendi kimliğini ve özgün 2D kaynak referansını taşır.

**UI Screen akışı.** UI Screen'de **Add Imported Button** düğmesine bas, içe alınmış varlığı seç ve **Place as Button** kullan. Her yerleştirme bağımsız ekran örneği oluşturur. Inspector'daki konum, etiket ve eylem örneğe yazılır. **Open 2D Source** özgün çizimi açar. Aynı varlık Start Game ve Continue düğmelerinde ayrı eylemlerle kullanılabilir. [Main Menu kabulü](../play-and-logic/README.md#main-menu-start-ve-continue)

**Scene'e yerleştirme.** 2D Motion bileşeni, Texture çıktısı ve 3D model, bağlı Game kartından Scene viewport'a Actor olarak yerleştirilebilir. Fizik, collision ve diğer Game bileşenleri sağ Inspector'da düzenlenir. [Kaynak türleri, profil kuralları ve kabul](../spatial-authoring/README.md#3-content-libraryden-bağlı-kaynak-yerleştir)

## 4. Viewport, transform ve kamera

[Sahne profili ve araçlar](../spatial-authoring/README.md) profil seçimi, Shape/Primitive paleti, Clone/Array/Mirror ve bağlı model yerleştirme için ortak akışı tanımlar.

### 2D oyun kompozisyonu ve kamera çerçevesi — G1/G6

2D çalışma alanındaki kompozisyon çerçevesi yaklaşımını **Scene** viewport'una taşı. Scene, bölümün tamamında pan, zoom, seçim ve yerleştirme sunar. **Game Frame**, etkin Camera2D'nin o anda göreceği dünya alanını bir dikdörtgenle işaretler. Başlıkta oran, tasarım boyutu ve aktif kamera okunur. Çerçevenin dışındaki zemin, dekor, çarpışma ve Actor'lar kısık görünür ve düzenlenebilir. **Frame Level** tüm bölüm sınırlarına, **Frame Game Camera** etkin kamera çerçevesine odaklanır. **Game Preview**, dünya çizimini kamera çerçevesine kırpar ve ekran koordinatındaki HUD ile birlikte hedef cihaza sunar.

| Kontrol | Kullanıcının tanımladığı alan |
| --- | --- |
| **Game Setup / Display & Window** | Kaydedilen tasarım kompozisyonu. **16:9** 1920×1080, **9:16** 1080×1920, **1:1** 1080×1080 veya özel boyut. Bu değer render ve ekran koordinatındaki UI için kaynak olur. |
| **Scene / Camera2D** | Etkin kamera pozu, kadrajı ve PPU/ortografik kapsamı. **Frame Game Camera** editör gezinmesini kadraja getirir. Kamera çerçevesi, dünya ızgarası ve seçili collider kendi işaretleriyle görünür. |
| **Level Inspector / Level Bounds** | Bölümün düzenlenebilir dünya dikdörtgeni. Actor ve collider konumları bu dünya koordinatında çözülür. Kamera takibi bu sınırı veya açıkça düzenlenmiş daha dar kamera sınırını kullanır. |
| **Game Preview / Device** | Geçici hedef ekran ölçüsü ve ölçekleme. Tasarım profili, panel oranı ve cihaz preset'i bağımsız seçilir. HUD safe area ve dokunmatik hit alanı burada görülür. |

**Sıra.** G1'de mevcut [Display ayarını](../../setup/gameSettings.ts), [Game viewport geometrisini](../../../../components/desktop/game/gameViewportGeometry.ts) ve [Preview cihaz seçicisini](../../../../components/desktop/game/GameViewportSettings.tsx) tek kamera çerçevesine bağla. **Set as Design Resolution** eylemi yalnız açık kaynak düzenlemesiyle Game Settings'e yazar. G6'da aynı oyun için farklı yönlerde ayrı kadraj veya UI düzen gerektiğinde kayıtlı display profili ilgili Camera2D ve UI layout bağını taşır. Build seçili hedefin kayıtlı değerini çözer.

**Kabul.** AT-011/024/025/031/040/041. 1920×1080, 1080×1920 ve 1080×1080 tasarım değerleri Scene'de doğru oranla çizilir. Dünya zemini başlangıç kadrajının solunda ve sağında görünür. Sağdaki kadraj dışı Actor'ı viewport'tan seç, taşı ve Undo yap. **Frame Level** iki ucu birlikte, **Frame Game Camera** etkin kadrajı gösterir. Pan/zoom hem dünya çizimini hem çerçeveyi taşır. 16:9 tasarımdan 9:16 cihaz önizlemesine geçmek kayıtlı tasarım çözünürlüğünü, Actor pozunu, collider'ı ve Undo geçmişini korur. Game Preview'da Fit ile oluşan boş şeritler oyun girdisi üretmez. 9:16 açıkça tasarım çözünürlüğü olarak uygulandığında Save/Undo, yeniden açma ve bağımsız paket aynı kayıtlı çerçeveyi çözer.

### Düzenleme alanı — G1/G4

- Viewport başlığı aktif level, düzenleme/önizleme bağlamı ve aktif cihaz preset'ini görünür kılar. Var olan **Viewport Settings** yerel görünüm ve overlay ayarını açar. **Game Preview** cihaz preset'i ve geçici ölçeklemeyi açar. Game Settings'te tasarım çözünürlüğü ve kalıcı Camera2D değerleri düzenlenir.
- **G1.** Seçili öğe sınırı ve sayısal Transform 2D alanı aynı kaynak pozu okur. Mevcut [ScrubInput](../../../../components/inputs/ScrubInput.tsx) üzerinden birim, adım, min/max ve varsayılan reset davranışı korunur. Sayı girme ve sahne işaretçisi aynı transform komutuna bağlanır. Tuval içinde seçim erişilemiyorsa Explorer satırı ve Inspector alanı eşdeğer düzenleme yoludur.
- **G4.** Mevcut seçim/pan ve manipülasyon yaklaşımıyla taşıma, döndürme ve ölçekleme. Sürükleme başında kaynak revision ve pozlar tutulur. Geçici konum sadece viewport ve Inspector taslağında görünür. Pointer up bir komut commit eder. Esc, pointer capture kaybı veya belge değişimi ilk pozu geri getirir. Yerel/dünya uzayı ve grid/pixel/tile snap ayrımı mevcut araç yüzeyinde görünür. Panel daraldığında araç erişimi menü veya odak döngüsü üzerinden sürer.
- DPI, pan/zoom, cihaz çerçevesi ve letterbox dönüşümleri görselle aynı ters matrisi kullanır. Fit ve Integer boş şeritleri bırakma dışı tutar. Fill kırpılmış bölgeyi hesapla, Stretch iki ekseni bağımsız çevir. Geçersiz sahne veya letterbox'a bırakma instance üretmez. Üzerinde çalışılan level yüklenemediğinde geçerli önceki görünüm ve uygun retry yolu kalır.

**Kabul.** AT-019/024/031/033. Aynı dünya noktası 16:9 ve 9:16 önizlemede, %100 ve %200 editör ölçeğinde aynı kayıtlı koordinata dönüşür. Fit ve Integer boş şeridinde drop işlem üretmez. 10 birim grid ile 14 birimden bırakılan konum seçili snap tanımına göre 10 birime gider. Klavye veya Inspector ile eşdeğer hareket aynı alanları değiştirir. Undo ve Redo birer adımda kaynak pozunu geri yükler. Mevcut [geometri testlerini](../../../../components/desktop/game/gameViewportGeometry.test.ts) genişlet ve gerçek viewport smoke ile eşle.

### Scene simgeleri ve katmanlar — G1/G4/G6

| Scene gösterimi | Seçim ve düzenleme |
| --- | --- |
| **Actor ve Spawn** | Dünya pozuna bağlı ikon, tıklandığında Explorer ve Inspector'da aynı nesneyi seçer. Görseli olmayan nesne kendi ikonundan seçilebilir. |
| **Camera2D** | İkon kamerayı seçer. Seçili kamera Game Frame, yön ve takip sınırını gösterir. **Frame Game Camera** editör bakışını kadraja getirir. |
| **Light 2D ve Particle Emitter** | İkon kaynak Actor'ı seçer. Seçili ışık etki alanını, seçili emitter yayılım alanı ve yönünü gösterir. İlgili Play desteği profilin yetenek kaydından çözülür. |
| **Collider ve Trigger** | Katı sınır ve sensör alanı ayrı simge ve çizgi biçimiyle görünür. Şekle veya ikonuna tıklama Actor'ı ve ilgili Inspector bölümünü açar. |
| **Selection ve transform** | Seçili öğenin sınırı, pivotu ve etkin Move/Rotate/Scale tutamaçları çizilir. Tutamaç sürüklemesi Inspector'daki aynı transform işlemini kullanır. |

**G1** seçili Actor sınırı, kamera çerçevesi ve collider/trigger çizimlerini bağlar. **G4** seçilebilir ikonları, transform tutamaçlarını ve Viewport Settings'te Grid, Game Frame, Actors, Cameras, Lights, Emitters ve Collision gösterimlerini tamamlar. Gösterim tercihi workspace'e aittir. Bir katmanın kapatılması o katmanın çizimini ve ikon hit alanını kapatır. Explorer seçimi erişilebilir kalır. Tıklama sırası etkin transform tutamacı, görünür ikon ve sahne geometrisidir. **G6** ışık ve emitter için desteklenen çalışma zamanı görünümünü doğrular. Varsayılan Game Preview ve paket çıktısı editör simgelerini içermez. Game Preview'da geliştirici teşhisi ayrı, varsayılanı kapalı bir denetimdir.

**Point Light 2D.** Scene'de **Create → Point Light 2D**, bölümde tek bir Actor ve kayıtlı Light2D bileşeni oluşturur. Aynı rol **Component View → Add Component** menüsünde de bulunur. Inspector renk, şiddet ve dünya birimiyle yarıçapı düzenler. Işık merkezi Actor'ın çözülen dünya pozunu izler. 2.5D, XY düzlemindeki daireyi seçili projeksiyonla gösterir. Light Gizmos yalnız simgeyi ve seçili yarıçap kılavuzunu yönetir. Scene, Game Preview ve Player 11 dünya çizimine doğrusal radyal düşüşü Screen karışımıyla uygular. Bu ilk profil gölgesizdir. HUD ekran uzayında ayrı çizilir.

**Light 2D ve Scene katmanları kabul kaydı.** Mimari Sözleşme v1, s. 15–16 RDR-005/006/007 ve s. 35–36 AT-024/031/032. `4664a700` tabanlı çalışma ağacı, Electron 45.2.3, macOS 26.3.1 ARM64. İmzalı editörde %200 ölçekte Create menüsü ve Radius alanı klavyeyle kullanıldı. Move Undo, taşınabilir JSON ve kaynak bileşen kimlikleri doğrulandı. Actor, Spawn, Camera, Collider ve Trigger işaretleri ilgili Inspector kapsamını açtı. Camera Gizmos ve Game Frame ayrı kapatıldı. Light Gizmos kapalıyken Scene ışığı ölçüldü. Beyaz ışık, yarıçap 80 ve şiddet 0,8 ile `#282828` üzerinde beklenen örnek kanallar `212, 126, 40, 126`. Scene `210, 126, 40, 127`, editör 16:9 `210, 127, 41, 128`, editör 9:16 cihaz `208, 129, 43, 130` verdi. Statik Chromium ve macOS oynatıcı aynı ZIP'i açtı. Kaynak, oranlar, RGBA değerleri ve görüntüler `build/desktop/game-qa/light-2d-w8abfz/` altında.

**Kabul.** AT-024/031/032. Çerçevenin dışında bir emitter'ı ikonundan seç. Explorer ve Inspector aynı Actor kimliğini açar. İkon katmanını kapat, aynı Actor'ı Explorer'dan seç ve Inspector üzerinden düzenle. Kamera ikonuna tıklamak Camera2D alanlarını açar. Seçili Actor'ın Move tutamacıyla bir kez taşı, Undo ile kaynak pozu geri gelsin. İki çözünürlükte Game Preview çıktısında bu editör çizimlerinin görünmediğini doğrula.

### Camera2D ve cihaz önizlemesi — G1/G3/G6

- **G1.** Kamera oluşturma ve **Frame level**, boş level da dahil geçerli sahneyi açar. Geçici viewport kamerasının zoom ve pan değeri workspace'e aittir. Game Preview'daki cihaz ve scaling değişimi önceki düzenleme seçimlerini korur.
- **G3.** Camera2D Inspector'da **Follow Target**, **Dead Zone**, **Smoothing** ve **Bounds** ayarlanır. Hedef Player Actor kararlı kimlikle çözülür. Kamera, tamamlanmış fizik pozunda Player dead zone dışına çıktıkça hedefini günceller. Etkinse smoothing sabit tick adımıyla uygulanır. Son merkez kamera görünümünün yarı boyutuna göre sınırın içinde tutulur. Görünüm bir eksende sınırdan büyükse o eksende merkezlenir. Level başlangıcı, spawn ve kamera kesmesi yeni pozu doğrudan kurar. Sunum ara kareleri son iki kamera pozundan hesaplanır.
- **G6.** Camera2D Inspector'da ortografik kapsam, PPU, pixel snap, bounds, tipli takip hedefi ve ilgili background görünür. Hedef bulunmadığında kaynak hata ve yeniden seçme sunulur. Play sırasında authored değerler kilitlenir ve görüntüleme bağlamı metinle okunur. Mevcut izometrik editör önizlemesi ve pasif 3D seçeneği capability açıklamasını sürdürür.
- Frame / tick bilgisi ayrı okunur. Realtime açıkken ölçülen sunum FPS'si gösterilir. Play, Pause, Step ve Stop davranışı runtime sahibiyle çalışır. Step bir paused tick, zoom ve pan ise workspace etkileşimidir. Stop eski seçimin ve kamera görünümünün editör bağlamına dönüşünü taşır.

**Kabul.** AT-012/013/024/025. 9:16 cihaz görünümünde bir collider'ın sahnedeki kayıtlı boyutunu ölç. Kamera zoom'u ve pixel snap değişince collider boyutu aynı kalır. Editör kamerası ve Camera2D farklı pozlar alır. Kaydet/aç sonrası Camera2D proje değerinden, editör görünümü workspace tercihinden çözülür. Boş level, sprite ve Letterbox senaryolarında Play ve bağımsız test paketinin kamera örnekleri ayrı ölçülür.

**Takip kabulü.** AT-024/025/026/043. Boş projede normal editör komutlarıyla 2400 birim genişliğinde bir test bölümü, Player, Camera2D ve başlangıç kadrajının dışında iki işaret oluştur. Yatay görünüm genişliğini 640, başlangıç kamera merkezini 640, dead zone yarı genişliğini 80 yap. Smoothing kapalıyken fizik sonrası Player `x=900` olduğunda kamera merkezi `x=820`, Player `x=2300` olduğunda üst sınır `x=2080` olur. Game Preview'da karakteri iki konuma yürüt. İlkinde başlangıç kadrajı ilerlesin, ikincisinde önce dışarıda olan işaret görünürken kamera sınırda dursun. Smoothing açıkken kamera hedefe sabit adımlarla yaklaşır. Duvara takılan oyuncu kamerayı gerçekleşmeyen hareket yönünde çekmez. 16:9 ve 9:16'da aynı dünya pozu ve temasları korunur. Her tasarım çerçevesi için kamera sınırı kendi görünüm genişliğiyle ölçülür. Teknik sahne doğrulaması ürünle dağıtılan bir oyun gerektirmez.

**5 Aralık 2026 · Camera2D takip kabulü.** Dal `codex/editor-v0.6.0-game-mode`, taban `4664a700`. Mimari Sözleşme §10, RDR-005/006 (s. 15–16) ve AT-024/025, Game Setup Teknik Raporu §5.1 ve Camera mock'u izlendi. İmzalı ARM64 editörde 2400 birimlik kaynak, iki renkli işaret ve duvar normal kontrollerle oluşturuldu. %200 ölçekte Smoothing klavyeyle `0,35 s` yazıldı ve Undo/Redo ile doğrulandı. `x=920` fizik pozunda yumuşatmasız kamera `840`, yumuşatılmış kamera `725,509` olarak ölçüldü. Birim testlerinde 30/60/120 Hz ile tam 26. tick'te Player `900` ve kamera `820` oldu. Spawn ve checkpoint kamera pozunu aynı tick'te kurdu.

9:16 cihaz önizlemesi altında kayıtlı 16:9 tasarımın kamera kapsamı `640` ve çarpışma sonrası son merkezi `2080` kaldı. Kayıtlı 9:16 tasarım `202,5` kapsam ve `2220` kamera merkezi üretti. Her iki durumda Player duvarda `2300` konumunda durdu. İlk durumda kadraj dışındaki işaretler Scene'de seçilebilir, Preview'da kamera ulaştığında görünür durumdaydı. 16:9 ile 9:16 Player 8 ZIP'leri statik Chromium ve aynı paket baytlarını taşıyan macOS ARM64 oynatıcılarda renk örneklemesiyle doğrulandı. Ekran örnekleri ve kaynak/Undo eşliği `build/desktop/game-qa/camera-follow-LifgTm/evidence.json` içinde. 5.558 depo testi, MCP ve üretim derlemeleri, native paket ve Playback uyumluluk kontrolleri geçti.

Aynı editörde önceki sabit kamera ve kadraj dışı kırpma senaryosu `editor-g1`, ortak proje ve sahne davranışı `desktop:smoke -- --2d-scenes` ile tekrar geçti. Sabit kamera koşusu `build/desktop/game-qa/g1-same-source-z20C6c/evidence.json` altında kayıtlı.

## 5. Component View, nesne tanımı ve prefab

Etkileşimli taslakta yol **Actor Inspector → Component View → Construction → Visual Code** olarak açılır. **Component View** bileşen yığını, bağımlılık ve Definition/Instance alanlarını gösterir. **Construction** seçili bileşenin uygulanmış parametrelerini kapının çerçeve, kanat ve tokmak yerleşimine bağlar. **Visual Code**, aynı kapının eşik değerini davranış grafiğinde ve Watch panelinde kullanır. Geri dönüş bağlantıları bileşen bağlamını korur.

[Nesne Atölyesi](../spatial-authoring/README.md#5-nesne-atölyesi--yapı-parametre-kurulum-ve-davranış), **Nesne Tanımı Oluştur**, **Nesne Tanımı Ata**, Collision/Animation/Rig girişleri ve üç üyeli kapı kabulünü tanımlar. **Bileşen Ekle**, seçili Actor veya kaynak kapsamındaki kayıtlı bileşenleri ekler.

| Kullanıcı odağı | Panel ve alan davranışı | Sahibin yazma sınırı |
| --- | --- | --- |
| Level | **Level source**, ad, boyut, spawn, exit ve Camera2D ile ilişkili alanlar | Aktif level ID ve proje revision. |
| Actor | **Scene instance**, Transform 2D, parent, nesne tanımı ve bileşenler | Actor'ın yerel alanı veya tipli instance override. |
| Object Definition | **Object definition**, ad, revizyon, bağlı Actor sayısı ve bileşen varsayılanları | Paylaşılan kaynak revizyonu. Geçerli değişiklik bağlı örneklere çözülür. |
| Library asset | **Asset Details**, kaynak adı, tür, konum, revision ve kaynak açma | Asset seçiminin sahne nesnesi seçimine etkisi yoktur. Kaynak düzenleme kendi editör komutuna gider. |
| Running entity | G4 **Runtime instance**, canlı değerler, bileşenin yazma sahibi ve tick | Salt okunur teşhis. Runtime handle dünya ve nesil kapsamında geçerlidir. |

### Bileşeni seç, ekle ve düzenle — G1

**Gerçek editördeki giriş.** Content Library'de Object Definition kartında **Enter** veya **Open source**, kaynak adını, revizyonunu ve bağlı Actor sayısını gösteren Inspector'ı açar. Sahnede örnek eklemeden bileşenleri yazabilirsin. Actor üzerinden **Edit definition components** ile aynı kaynağa gidilir ve dönüşte seçili bileşen geri gelir. Kaynağı açma, sahne yerleştirmesinden ayrı bir eylemdir. [Component View taslağı](../spatial-authoring/mockups/game-editor-designs.html)

1. Actor seçiliyken sağ Inspector'da **Components** mevcut Object Workshop'u açar. Boş durumda **Add Component** görünür. Eklenmiş satır adı, kapsamı ve varsa çözümleme hatasını gösterir. Satır seçilince alanlar aynı Inspector'da açılır. **Transform 2D**, Actor'ın sabit Transform grubundadır.
2. **Add Component** aramalı listeyi **Visual**, **Physics** ve **Input** gruplarıyla açar. İlk tipler **2D Visual**, **Box Collider**, **Trigger** ve **Player Motion**. Aynı rol mevcutsa veya seçili kapsamda çakışıyorsa satır kısa neden gösterir. Örneğin Trigger bulunan Actor'da Player Motion pasiftir. Level'da bir başka oyuncu varsa Player Motion kısıtı level bağlamını gösterir.
3. **2D Visual** uyumlu kompozisyon seçtirir. Kompozisyon yoksa kaynak oluşturma eylemi görünür. Seçiciden iptal bileşen taslağını bırakır. **Player Motion** eksik Box Collider'ı ekleyeceğini gösterir. **Add** bileşeni ve gereken sağlayıcıları tek proje komutuyla yazar. Mevcut Box Collider aynı kimliğiyle kullanılır. Başarılı işlem yeni bileşeni seçer ve başlığına odaklanır.
4. [Component Registry](../../componentRegistry.ts) alan tipini, birimi, sınırı, varsayılanı ve uyumluluğu sağlar. Sayısal alan **ScrubInput**, varlık alanı tipli seçici kullanır. Box Collider genişliği tasarım birimiyle, Player Motion hızı tasarım birimi/s ile girilir. Geçersiz giriş alanın yanında kalır. Esc son geçerli değere döner. Commit sırasında Actor, bileşen ve kaynak revizyonu tekrar doğrulanır. Eski seçime ait taslak ancak kendi geçerli hedefinde uygulanabilir.
5. **Remove Component** bir rolün kaldırılmasını engelleyen bağımlılığı açıklar. Player Motion bağlıyken Box Collider'ı kaldırma denemesi, önce hangi rolün düzenleneceğini gösterir. Kaynaktan gelen bileşenin yapısal düzenlemesi **Edit definition components** üzerinden açılır. Desteklenmeyen bileşen tipi mevcut kimliğiyle gösterilir ve kaydet/aç sırasında yükü korunur.
6. Ok tuşları listede gezinir. Enter seçili eylemi çalıştırır. Esc seçiciden **Add Component** düğmesine döner. Hatalı alan ve pasif eylem nedenleri ekran okuyucuya bildirilir. %200 ölçekte seçili bileşen, alan ve eylemler kaydırmayla erişilebilir kalır.

### Kaynak değeri, yerel fark ve çalışan değer — G1/G4

- G1'de bağlı Actor alanı **Inherited** veya **Overridden** etiketini alır. Kaynak ve etkin örnek değeri görülebilir. **Revert** tek alanın yerel farkını siler ve güncel tanım değerini gösterir. **Edit definition components** kapsamı kaynak adına ve revizyonuna geçirir. **Back to scene instance** aynı Actor ve bileşene döner.
- **G4 Prefab.** **Create prefab…** Actor ağacını Content Library’ye kaydeder. Sahneye bırakma veya **Place in level** bağımsız bir yerleşim üretir. **Open source** kaynak Actor'a gider. **Update prefab** tek Game komutuyla kaynak ağacını ve bağlı örnekleri günceller. Actor kimlikleri ve yerel bileşen farkları korunur. Scene Module sunum kaynakları kendi Inspector işlemlerinden düzenlenir. [Prefab kullanımı](../../prefab/README.md)
- **Apply to source**, alanın eski ve yeni değerini, kaynak revizyonunu ve bağlı Actor sayısını gösterir. Onay anında revizyon ve seçili yerel değer karşılaştırılır. Kaynak güncellemesi ve uygulanan yerel farkın kaldırılması tek işlemde yazılır. Diğer instance'ların yerel farkları korunur. **Unpack** seçili Actor'ın etkin değerlerini yerelleştirir. Bunlar ortak Undo üzerinden geri alınır. G4 bu işlemleri bağlı hiyerarşi ve prefab varyantlarına taşır.
- Şema alanı veya kaynak asset kaybolduğunda Inspector önceki kimliği ve çözümlenemeyen nedeni gösterir. Yeniden bağlama geçerli seçimle tek komut üretir. Eski revision ile Apply başlamışsa ekran güncel kaynak ve kullanıcının taslağını gösterir. Kullanıcı yeniden çözümler ya da vazgeçer. Prefab varyantında kullanıcı seçili node/alan bağlamını ve değişiklik sayısını görür.
- G4'te Play veya Pause sırasında **Runtime instance** seçimi oturum, tick, çalışan bileşen alanı ve yazma sahibini gösterir. İzlenen handle oturum ve dünya nesliyle doğrulanır. Actor kaybolursa seçim geçersiz duruma geçer. Stop, çalışma zamanı seçimini bırakır ve kaynak Actor'ın Inspector'ına döner.

**Sahip.** [GameInspector](../../../../components/desktop/game/GameInspector.tsx), [GameComponentWorkshop](../../../../components/desktop/game/GameComponentWorkshop.tsx), [componentAuthoring](../../componentAuthoring.ts) ve [scene modules](../../presentation/sceneModules.ts). Inspector ortak Game komutunu kullanır. Seçili bileşen ve katlanma durumu workspace'e, kaynak değişikliği Project Undo'ya aittir.

| Kabul | Beklenen sonuç |
| --- | --- |
| AT-004/031 · Bileşen ekleme | Boş Actor'a Player Motion ekle. İki rol oluşur. Tek Undo ikisini kaldırır, Redo aynı kimlikleri getirir. Önceden Box Collider varsa kendi kimliğiyle kullanılır. |
| AT-031/032 · Çakışma ve iptal | Trigger olan Actor'da Player Motion engelini klavyeyle oku. Visual kaynağını seçmeden Esc ile dön. Kaynak ve Undo sayısı korunur. |
| AT-006/032–034 · Yerel fark ve kaynak | Ortak tanımdaki genişlik 160 iken A'yı 180, B'yi 220 yap. A'dan Apply sonrası kaynak ve A 180, B 220 olur. B'de Revert sonrası B 180 olur. Undo, Redo ve kaydet/aç sonrasında kaynak ve instance kimlikleri doğrulanır. Unpack de ayrı kaynak bağlama senaryosunda aynı kontrollerden geçer. |
| AT-019/032/034 · Eski revizyon ve Play | Tanım değişirken önceki revizyona ait Apply reddedilir. Play'de çalışan alan görünür. Stop sonrasında kaynak Actor seçimi ve proje geçmişi korunur. |

**Component View kabul kaydı.** Mimari sözleşme EDT-003/004/006, WP-09 ve AT-031–034 (s. 23, 32–33, 36). macOS 26.3.1 ARM64, Electron 45.2.3, `4664a700` tabanlı Game çalışma ağacında `node packages/desktop/game/smoke.mjs editor-components <application.app>` geçti. 820×560 ve %200 ölçekte arama, ok tuşu, Tab ve Esc ile açana dönme doğrulandı. Kaynak, yerleştirme öncesi düzenlendi. 1280×800'e geçerken seçili GameObjects kartı korundu ve dönüşte yeni kart tekrar odaklandı.

İki Actor bir tanım ve bileşen kimliğini paylaştı. A'nın 180 genişliği Apply ile kaynağa geçti. B'nin 220 farkı korundu. B için Revert 180'i geri getirdi. Unpack etkin değeri yeni yerel bileşen kimliğine taşıdı. Undo, Redo, 2D Graphics dönüşü, kaydetme ve temiz profilde yeniden açma doğrulandı. Kimlikler ve dört gerçek ekran `build/desktop/game-qa/component-view-DCoVzx/evidence.json` yanında durur. Çalışan instance Inspector'ı, multi-select ve prefab iç referansları kendi kabul adımlarındadır.

## 6. Timeline ve kaynak editörüne dönüş

- **G1.** Alt dock'taki Timeline sekmesi aktif level'ın kullandığı 2D composition ve timeline bağlantılarını gösterir. Bağ yoksa hangi nesneye kompozisyon atanabileceği anlaşılır. Kullanıcı **Open source** ile ilgili 2D dokümanı açar. Game nesnesinin seçimi ve level workspace geçmişinde saklanır.
- **G4.** Asset Details, Inspector ve Timeline aynı composition/clip ID ve revision'ı çözer. Silinen veya değiştirilemeyen bağ için tanı kaynağın satırına gider. Reimport sonrası doğru revision kullanılır. Kaynak editörü açılmadığında geçerli Game deneyimi sürer ve yeniden deneme seçeneği gösterilir.
- **G6.** Var olan Timeline/Animation Controller sahiplerini kullan. Game Timeline, seçili nesne veya level'ın ilişkili klibini ilgili üretim editöründe hedefler. Kanal açma, scrub ve anahtar taşıma mevcut Timeline komutlarını kullanır. Reveal eylemi kanal ve seçim oluşturmaya gerek kalmadan konuma gider. Önizleme scrub pose'u Play runtime'ına kaynak mutasyonu olarak yazmaz.
- **Kabul.** AT-007/026/031/032. Level içindeki bir instance'dan bağlı klibi aç. 2D kaynakta tek anahtar düzenle ve Undo doğrula. Game'e dönünce aynı level, seçili instance kimliği ve bağlantı görünür. İsim değişiminde bağ sürer. Oturum kapanınca Timeline/thumbnail kaynak lease'i bırakılır.

## Teslim sırası

Kalan Content Library geliştirmeleri [ana sıraya](../README.md#editörün-hemen-sonraki-işleri) göre başlar. İlk paket Setup Flow ve Code Component kartlarını ekler. Main Menu, mevcut 2D kaynak kartını UI Screen'deki iki bağımsız düğme örneğine taşır. Prefab ve türe özel aktarım/TileMap kendi sonraki dilimlerinde tamamlanır. Aşağıdaki kapılar bu değişikliklerin kayıt, klavye ve runtime kabulünü izler.

| Kapı | İlk kullanıcı işi | Başarı kaydı |
| --- | --- | --- |
| G1 | Component View'da rol ve alan düzenle. Scene Objects'tan Actor oluştur. Library Add ile Level ve Object Definition oluştur, yerleştir, Undo yap, kaydet ve yeniden aç. | Editör ve minimal bağımsız sahne aynı ID/revision setini kullanır. Klavye rotası, seçim ve gerçek render doğrulanır. |
| G4 | Kaynak farkını uygula ve çalışan Actor'ı incele. Asset'i import/reimport et, bağını onar, prefab düzenle, çoklu seçim ve snap kullan. | Ortak sahip ve komut, kaynak kimliği, revizyon, işlem geçmişi ve capability hatası gözlenir. |
| G5 | Add veya Actor Inspector ile Behavior Graph oluştur, bağla ve aç. | İki giriş aynı graph kaynağı ve doğrulama sözleşmesini kullanır. [Visual Code kabulü](../play-and-logic/README.md#4-visual-code-ve-behavior-graph--g5) |
| G6 | Camera2D ve pixel-art ayarla, TileMap düzenle, klip ve Logic editörlerine git, önceki sahne bağlamına dön. | 1440×900, 1280×800, 820×560/%200 QA kaydı. Başarılı, iptal ve hatalı akışlar hem klavye hem fareyle denenir. |

Test kanıtı olarak komut, fixture/revision, hedef ve commit kaydedilir. Mevcut [masaüstü Game smoke](../../../../../packages/desktop/game/smoke.mjs), [catalog](../../../../components/desktop/game/gameLibraryCatalog.test.ts), [authoring](../../../../components/desktop/game/gameAuthoring.test.ts) ve [geometri testleri](../../../../components/desktop/game/gameViewportGeometry.test.ts) bu senaryoların başlangıç noktasıdır.
