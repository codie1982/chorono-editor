# Game Setup 2D uygulama planı

Dayanak: Chorono Game Setup Teknik Raporu v1.0, s. 2–14 ve Game Geliştirme Mimari Sözleşmesi v1.0, §6 ve §21. Bu alt plan alan ve şablon ayrıntılarını taşır. Uygulama bağımlılığı, kapsam, kapılar ve test izlenebilirliği için [ana geliştirme planı](../roadmap/README.md) kullanılır.

## Uygulama sırası

Öncelik editör. G0/WP-01'deki fark ve ölçüm kaydıyla başla. G1'de WP-04/05 ile minimum Setup, doğrulama ve Undo/kaydet/aç iş akışını tamamla. Aynı küçük sahne teknik kabul için bağımsız pakette açılır. G4/WP-08/09 ayar kapsamları, Startup/Camera, Input/Physics/Audio, varlık seçiciler ve ortak komutları genişletir. G6 şablon ve Game editörü kabulüdür. G7 paketleme ürünleştirme, G8/G9 örnek projeler ve yayın adayı kapsamıdır.

## Game Setup ekran akışı

[Game Setup etkileşimli taslağı](../roadmap/spatial-authoring/mockups/game-setup.html) ilk girişte açılan şablon, varsayılanlar ve inceleme adımlarını içerir. Ekran, kamera, cihaz, fizik ve ses varsayılanları oluşturma özetine taşınır. **Create Game** sonrası taslak editörde ilk bölüm ve oyun çerçevesi görünür.

**Kullanıcı hedefi.** Tasarımcı açık Project'te bir oyun başlatır, ilk bölümünü düzenler ve sonra ayarlarını bulur. İlk kez giren kullanıcı her adımda hangi içeriğin ve ayarın oluşturulacağını görür.

### Giriş noktaları ve hazırlık

- Project'te Game verisi yoksa Game seçimi sihirbazı açar. **Cancel** ve **Esc** boş Game girişine döner. **New Game…** aynı sihirbazı açar. Modal kapanınca odak Game sekmesine veya açan düğmeye döner.
- Game verisi varsa son geçerli workspace bölümü açılır. **Game → New Game…** yeni kurulum taslağını açar. **Game → Game Settings…** geçerli Game ayarlarını açar. Başlangıç bölümünün kaynağı eksikse kullanıcıya geçerli hedef seçme yolu sunulur.
- Başlıkta proje ve etkin belge görünür. Yerel klasöre bağlı olmayan çalışma, kayıt istendiğinde mevcut Project Center akışını kullanır. Oluşturma ile diske kaydetme ayrı sonuçlar verir.

| Adım | Kontroller ve görünen çıktı | Klavye ve hata davranışı |
| --- | --- | --- |
| **Template** | Kartta ad, kısa içerik özeti ve çalışma profili. İlk seçim Blank 2D. **Next** ile varsayılanlara geç. | Oklarla seçim, Tab ile Next, Esc ile çıkış. Kart adı ve durumu birlikte okunur. Pasif kartın beklediği capability açıklanır. |
| **Project defaults** | Game name, mevcut Project, Default level profile, Design resolution, Scaling ve yön. Hedef platform, fizik/input preset'i ve kalite ilgili capability ile açılır. Starter Content yalnız üretebilen şablonda görünür. | **Back** taslağı korur. Boş/geçersiz ad ve sayısal hata alan yanında görünür. Çoklu hata varsa alan bağlantılı özet duyurulur. Hata giderilince aynı adım devam eder. |
| **Review** | Game adı, bölüm/kamera, EntryFlow, üretilecek varlıklar, platform ve görüntü politikası. **Back** ile düzelt. Tek ana eylem **Create Game**. | Tam referans ve capability doğrulaması. Başarıda ilk bölüm seçilir ve tek Undo kaydı oluşur. Reddedilirse taslak açık kalır, hatalı alan veya kaynağa dönülür. Tekrarlanan tıklama ikinci oyun üretmez. |

**Mevcut durum.** [GameSetupDialog](../../../components/desktop/game/GameSetupDialog.tsx) ad, şablon, görüntü, bölüm profili ve bir build hedefi taşır. Blank 2D ilk bölümü ortografik Camera2D ile oluşturur. Top Down ayrıca oyuncu ve Start spawn ekler. 2D veya 2.5D profil seçimi ilk kamerayı seçilen düzleme göre kadrajlar. **Game Settings → General** yeni bölümler için profil varsayılanını düzenler. **Play Game**, **Play Flow** ve bağımsız **Start** aynı kayıtlı Start → Load Level girişini kullanır. Eski oyuncusuz bölümlerde kullanılmayan spawn kaydı korunur. Platformer ve Puzzle kendi preset'leri ve çalıştırma kanıtı tamamlandığında açılır.

**Uygulama sahipleri.** Modal taslağı yerel tutar. [gameSettings](gameSettings.ts) Game verisini ve doğrulamayı sahiplenir. [GameWorkspace](../../editor/session/GameWorkspace.ts) authoring işlemi ve Undo'yu yönetir. Mevcut Project kaydı kaynağı saklar. [gameLaunch](gameLaunch.ts) kayıtlı çalıştırma hedefini çözer. Şablon değerleri oluşturma işleminde kaynağa yazılır.

**G1 kabulü.** Kullanıcı Blank 2D seçer, 9:16 ayarını Review'da görür, boş bölümü açar, kaydeder ve yeniden açar. Bir Undo Game kaynağını ve oluşturma işleminin kayıtlarını geri alır. Redo aynı kalıcı kimlikleri getirir. Eski Blank 2D kaydı migration ile açılır. Oyuncusuz sahne Play ve bağımsız paket testinde başlar. GS-01/02, AT-004/006/012/031/043.

## Game Settings ekran ve alan planı

[Game Settings etkileşimli taslağı](../roadmap/spatial-authoring/mockups/game-settings.html) mevcut bir oyunla açılır. **Game → Game Settings…**, Setup ile oluşturulan oyunun ayarlarını aynı tasarım oturumunda açar. Arama, cihaz önizlemesi, eylem eşleme, simetrik çarpışma matrisi ve üç ses bus'ı ayrı kontrollerdir. **Apply**, **Save**, **Cancel** ve **Revert** taslak ile uygulanmış değer arasındaki farkı gösterir.

Mevcut Chorono modalı, koyu semantik yüzeyler, arama ve sabit eylem alanı kullanılır. Geniş pencerede sol kategori ve sağ alanlar. Dar pencerede arama ve kategoriler üstte, alanlar tek sütunda. 820×560 fiziksel pencere ve %200 ölçekte **Save**, **Cancel** ve odaklanan alan görünür kalır.

| Kategori | Kullanıcı kararı ve kontrol | Sahiplik, doğrulama ve teslim |
| --- | --- | --- |
| **Project / General** | Game name, salt okunur Game ID, sürüm, build numarası, firma, açıklama, web/destek/lisans/gizlilik ve locale. Daha sonra Icon ve Thumbnail pickeri. | Metin sınırları, HTTP(S) ve locale doğrulaması mevcut. G4 picker erişilen varlığın tipini denetler. |
| **Game / Startup & Flow** | Editor Startup Level, Runtime Entry, varsayılan Game Rule/Mode. Seç, Aç, Kaldır. | Editor Startup workspace'e migrate edilir. Runtime Entry, sürümlü EntryFlow kaynağı olur. G1 Start/LoadLevel. G3 menü ve Continue bağlantıları. Silinen hedefte seçiciye giden düzeltme eylemi. |
| **Game / Gameplay** | Player prefab/controller, HUD, spawn, pause ve respawn politikası. | G3 boş alanı oyun kuralıyla doğrular. Blank 2D oyuncu olmadan açılır. Level override izinleri alan bazlıdır. |
| **Game / Display & Window** | Kaydedilen **Design Resolution**, Width/Height ve Fit/Fill/Stretch/Integer. Pencere ölçüsü, yön, safe area ve target FPS hedefe bağlanır. | 16:9 (1920×1080) Fit başlangıcı. 9:16 (1080×1920), 1:1 (1080×1080), 4:3, 21:9 ve 1–8192 px Custom. 2D Scene'de **Game Frame** bu kaynağı, Game Preview geçici cihaz ölçüsünü gösterir. |
| **Game / Camera** | G1'de etkin bölümün Camera2D adı, Game Frame oranı, merkezi, dünya kapsamı ve Scene Inspector'a geçiş. | Camera2D bölüm kaynağında saklanır. G3 takip ve sınırları, G6 PPU, pixel perfect ve kayıtlı profil bağlarını ekler. |
| **Engine / Physics & Collision** | Physics preset, gravity, collider matrix, sensör ve solver alanları. | Fixed Hz ve render FPS ayrı kontroller. Sayılar ScrubInput kullanır. Klavyeyle erişilen matris bir simetrik çifti tek işlemde düzenler. G2/G4 backend'e bağlanır. |
| **Engine / Input** | Action listesi, context, binding, cihaz filtresi ve yeniden eşleme capture'ı. | Çakışan eski/yeni bağ görünür, kullanıcı değiştirir veya iptal eder. Odak kaybı capture'ı kapatır. G2/G4. |
| **Engine / Audio, Layers & Tags** | Bus gain ve kapsam, ses izni, sorting layer, collision layer ve gameplay tag. | Düzenlenen tip başlıkta. Silme öncesi bağımlı nesneler ve remap yolu görünür. Ses önizlemesi açık eylemle başlar. G3/G6. |
| **Engine / Rendering, Performance, Asset Loading** | Renderer profili, texture filtresi, kalite, render scale, ön yükleme ve bağımlılıklar. | Capability renderer ve yükleme tarifinden gelir. Ölçüm Profiler'da. Target FPS ekranda Display kaynağına yönlendirilir. G4/G6. |
| **Services / Save, Localization** | Slot, autosave, destekli diller, fallback ve katalog. | Checkpoint proje kaydından ayrı. Varsayılan locale tek kaynak değeridir. G3/G6. |
| **Publishing / Platforms, Build & Packaging** | Hedef, profil, doğrulama ve Build paneline geçiş. | İşleyen adaptör ve eksik toolchain görünür. Mevcut Export Web Game… Web çıkışı. G6/G7 için [Build planı](../roadmap/build-and-acceptance/README.md). |

### Ayar düzenleme sözleşmesi

1. **Bul.** Arama kategori, görünen alan adı ve açıklamayı tarar. Sonuç yoksa aramayı temizleme eylemi gösterilir. Sonuca gidildiğinde kategori ve alan görünür.
2. **Kapsamı gör.** Etkin değer, değer kaynağı ve düzenlenebilir kapsam yazıyla görünür. **Override** yerel değer ekler. **Remove Override** üst kapsam değerini geri getirir. **Reset** uygulanacak varsayılanı gösterir.
3. **Değeri gir.** ScrubInput sayı, birim, sınır, adım ve reset kullanır. Asset picker tür filtresi, önizleme, **Reveal in Content Library**, **Clear** ve eksik referans durumu taşır. Yeniden adlandırma bağlantıyı korur.
4. **Apply veya Save.** Apply doğrular, bir Game komutu işler ve formu yeni revizyona bağlar. Save bekleyen geçerli taslağı uygular ve proje kaydını bekler. Hata alanı odaklanır. Disk hatasında tekrar Save ikinci Undo üretmez. Revision çakışmasında mevcut **Reload Project from Disk…** ve **Save as Folder Project…** eylemleri açılır.
5. **Cancel veya Revert.** Cancel/Esc modalda bekleyen taslağı bırakır ve odağı geri verir. Uygulanmış komut için Undo kullanılır. Revert formu son commit'e döndürür. Alan etkisi **Immediate**, **Next Play** veya **Rebuild** olarak görünür.

**Kapsam örneği.** Proje 1920×1080 Fit. Yetkili platform override'ı Fill. Game Preview 1:1 cihazını kullanır. Build kayıtlı platform değerini alır. Override kaldırıldığında Fit yeniden çözülür. Test üç değeri, izinli kapsamı ve ters pointer dönüşümünü doğrular. GS-02/03/04/07, AT-011/024/032/040/041.

**G1 başlangıç tercihi.** **Startup & Flow** altında **Editor Startup Level** proje zarfının workspace bilgisine Game kimliğiyle kaydedilir. Editörü açarken geçerli son bölüm seçimi önceliklidir. Seçim bulunamazsa kayıtlı tercih, runtime girişi ve sıradaki geçerli bölüm denenir. Örneğin çalışma alanı Bridge'i açarken **Play Game** Courtyard'dan başlayabilir. Yalnız editör tercihini değiştirmek Undo/Redo sırasını korur. Game ayarlarıyla birlikte Apply edildiğinde alanlar aynı proje işlemiyle doğrulanır. Eski kaydı açarken tercih Game kaynak geçmişinden çıkarılır ve yeni workspace alanına taşınır. Paket doğrudan eski Game kaynağından üretildiğinde de editör tercihi pakete girmez.

**İlk uygulama dilimleri.** G0'da alan ve sahip listesini çıkar. G1'de Blank 2D, startup ayrımı ve mevcut General/Display için tek doğrulama akışı. G4'te kapsam ve asset picker, Input/Physics/Camera düzenleme. G6'da şablon, menü, ayar grupları ve klavye kabulü. G7'de aynı çözümlenen ayarların paket kanıtı.

### 1. Kaynak ve ilk uçtan uca bağlantı — s. 5–6, 9, 11–12

- Mevcut Game komutu, Undo/Redo, v3 proje zarfı ve atomik dosya kaydını kullan. İlk artışta kayıtlı runtime girişini ve tasarım çözünürlüğü/ölçekleme ayarlarını Web ve macOS'un paylaştığı oynatıcıya bağla. Seçili bölüm editör önizlemesine aittir. Eski kaynaklar bölüm oranıyla açılır.
- Ayarların tipini, birimini, aralığını, varsayılanını, kaynak türünü, izinli kapsamını, uygulanma zamanını ve capability'sini tanımla. Öncelik engine → Game → platform → yetkili build profili → level → component. Şablon yalnız oluştururken başlangıç kaynak değerini üretir. Oyuncu tercihleri izinli runtime alanlarını kullanır. Değerle birlikte kapsamı çöz. Override kaldırılınca mirası geri getir.
- Ayarları tek doğrulanmış Game snapshot'ında sakla. Game/Config için okunabilir çıktılar gerekiyorsa aynı snapshot'tan üret. Eski varsayılanları migrate et. Bozuk sürüm/değer/referans alan konumuyla raporlanır. Editör startup tercihini mevcut kaynaktan workspace'e taşı. Son bölüm seçimi ve viewport tercihleri de workspace'e aittir. Kayıtlı EntryFlow runtime paketine girer.
- Content Library ve mevcut varlık sahipleri ID, tip, revizyon ve önizlemenin kaynağıdır. Game bağımlılıklarını geçişli çöz. Geçerli level döngüleri ile hatalı varlık döngülerini ayır. Pakette çözülen kaynak revizyonunu ve hash'i sabitle.
- **Kabul GS-02/03/04/06/07.** Eski Game açılır. Reddedilen kayıt taslağı/geçmişi korur. Farklı platform override'ı diğer hedefi etkilemez. İlk artışta bağımsız paket kayıtlı girişten açılır ve yayınlanan piksellerde kayıtlı Display ayarı görülür.

### 2. Şablonlar, Game Setup ve Game Settings — s. 3–6, 12–14

- **Blank 2D** boş level, kamera, input/fizik preset'i ve Start→LoadLevel EntryFlow üretir. Player ve spawn yalnız şablon veya oyun kuralı gerekiyorsa zorunludur. **Top Down** dört yön kontrolü, üstten kamera ve sıfır yerçekimi kullanır. **Side Scroller**, Player, Start spawn ve düzenlenebilir bir Ground Actor üretir. Başlangıç konumu Player kutusunun alt yüzü ile Ground kutusunun üst yüzünü hizalar. **Platformer** için platform yerleşimi ve takip kamerası, **Puzzle** için UI ve tamamlanma akışı, **Visual Novel** için anlatı kaynakları kendi şablon kapsamındadır.
- Template → Project defaults → Review. Ad ve mevcut Project konumu, dimension, kalite, yön ve tasarım boyutu, fizik/input preset'i, etkin platform profilleri ve isteğe bağlı starter content. Review üretilecek level/asset/flow ve ayarı gösterir. Üretici tipli kayıtları hazırlar, referans doğrulandıktan sonra tek Undo ile uygular.
- **Project** General. **Game** Startup & Flow, Gameplay, Display & Window, Camera. **Engine** Rendering, Physics & Collision, Input, Audio, Layers & Tags, Performance, Asset Management. **Services** Save & Persistence, Localization, Multiplayer. **Publishing** Platforms, Build & Packaging.
- Game kimliği, sürüm/build no, geliştirici/açıklama, web/destek/lisans/gizlilik, ikon/thumbnail, varsayılan dil. Tipli asset picker. Ayar penceresi yeniden boyutlanır, alan ve açıklama aranır. Reset, Apply, Save, Cancel, alan hatası, kapsam ve anında/restart/rebuild bilgisi. Capability eksiğinde açıklamalı pasif durum.
- **Kabul GS-01/02.** Her etkin şablon normal editörde oluşturulur, tek Undo ile geri alınır, yeniden açılır, bağımsız oyunda çalışır. Kısmi üretim olmaz. Klavye ve %200 ölçek tamamlanır.

### 3. Startup, Gameplay, Display ve Camera — s. 5–6, 11

- Tipli Entry Flow ve Game Mode, Boot/Splash, opsiyonel intro, Main Menu New Game/Continue/Settings, yükleme, hata/geri dönüş. Katalog level ID/chapter/unlock/spawn ve yükleme politikası taşır. Seviye kaynakları önceden hazırlanır, tick sınırında geçilir, iptal eski dünyayı korur. Seed ve generator sürümü kaydedilir.
- Player prefab/controller, Game State ve Game Session, HUD, spawn/pause/respawn/game over. Eski level sağlığı migrate edilir. Prefab örnekleri ayrı kimlik alır.
- Design size, pencere boyutu/minimum, 16:9/4:3/21:9/9:16/1:1/custom ve orientation. Windowed/fullscreen/borderless, resize, DPI/safe area, letterbox rengi, VSync/target FPS/background. Platform davranışı adaptörde uygulanır. Kamera orthographic/PPU/pixel perfect, takip, level bounds. Oyun kameraları, viewport kameraları ve fizik koordinatları ayrı.
- **2D oyun kompozisyonu.** İlk Setup'ta seçilen Design Resolution, Game Settings'te açık kaydetme işlemine kadar kaynak değeridir. Aktif Camera2D çerçevesi Scene'de aynı oranla görünür. Cihaz önizlemesi, bölümün tasarım çözünürlüğünü ve dünya bounds değerlerini korur. G6'da farklı yön için ayrı tasarım gerektiğinde kayıtlı display profili, Camera2D ve UI düzeni bağını taşır. [Çerçeve ve giriş kabulü](../roadmap/content-and-scene/README.md#2d-oyun-kompozisyonu-ve-kamera-çerçevesi--g1g6)
- **Kabul GS-03/04/05/07.** Kayıtlı Entry Flow menüyü ve iki geçişi çalıştırır. Fit/Fill/Stretch/Integer, küçük ekranda fallback ve ters giriş dönüşümü bağımsız referansla ölçülür. Bozuk hedef/yükleme iptalinde önceki dünya devam eder.

### 4. Physics, Input, Audio, Layers ve Tags — s. 7–8

**Side Scroller düzenleme akışı.** Game Setup içindeki **Default physics preset** şablonun ilk bölümüne ve sonradan oluşturulan bölümlere uygulanır. Game Settings → **Physics & Collision** iki kapsam gösterir. **Next Play** kartı ekrandaki bölümü düzenler. **New levels** kartı Game varsayılanını düzenler. **Apply** ve **Save** iki değişikliği tek proje komutu olarak kaydeder. Level Inspector'daki **Physics & Collision** alanları seçili bölümü düzenler. 2D ve 2.5D görünüm profili viewport'ta kendi seçicisini kullanır.

Side Scroller'da **Gravity Y** aşağı yönde tasarım birimi/s², **Maximum fall speed** tasarım birimi/s cinsindendir. **Player motion** içindeki **Jump speed** ilk yukarı hızı, **Coyote time** ve **Jump buffer** 60 Hz adım sayılarını tanımlar. Eski kayıtlar Top Down hareketini ve Player Motion varsayılanlarını kaynak alanı eklemeden kullanır.

**Cihazları düzenle.** Game Setup'ın **Project defaults → Input preset** alanı yerleşik kontrolleri, üç cihazı, Keyboard + Touch veya Keyboard only eşlemesini seçtirir. **Review** kullanılacak profili gösterir. **Game Settings → Input → Customize controls** ile seçili Game'in eşlemesini yaz. **Keyboard** sekmesinde birincil tuşu dinlet veya ikinci bir tuş ekle. Aynı fiziksel tuş başka bir eyleme bağlıysa **Replace binding** bağı taşır, **Keep current binding** önceki düzeni korur. **Gamepad** sekmesi standart düğmeleri, sol veya sağ çubuğu, dead zone, hassasiyet ve Y ters çevirmeyi düzenler. **Touch** yön alanını ve Jump, Interact, Pause düğmelerini açar. **Apply** tek Undo adımıdır. **Use built-in controls** varsa özelleştirmeyi kaldırır. Ayarlar seçilen Game'in bütün bölümlerinde bir sonraki Play ve Game Player 7 paketinde uygulanır. [Input ve kabul planı](../roadmap/play-and-logic/README.md#cihaza-göre-kontrol-eşleme--g2g4)

**Uygulamadan önce dene.** **Test Input → Start Capture** mevcut taslak eşlemeyi ve fizik profilini bağımsız 60 Hz testinde kullanır. Örneğin Interact için F'yi kaydetmeden önce test alanında F'ye bas. İz; sıra, tick, geçen milisaniye, cihaz, kontrol, Press/Release ve eylemin ulaştığı Gameplay veya Transport sınırını gösterir. Gamepad satırında ham çubuk ile kalibrasyondan geçen değeri karşılaştır. **Stop Capture** son izi gösterir ve odağı Start Capture'a döndürür. **Clear Trace** iz satırlarını temizler. Game kaynağına yazan komut **Apply** veya **Save** olarak kalır.

**Oyun içinde cihazı dene.** Game Preview'da **Preview device** menüsündeki **Preview input**, ekran çözünürlüğünden bağımsız Auto, Keyboard, Gamepad veya Touch seçer. Auto son etkin cihazın ipuçlarını gösterir. **Input trace** mevcut dünya için en son 32 girdi satırını açar. Bu görünüm seçimleri editör profilinde saklanır.

- Mevcut planar kinematik/fixed tick ve sensörle yerçekimi, zıplama, CCD, Enter/Stay/Exit. Y işareti ve PPU dönüşümü adaptörde. Capability doğrulanınca dinamik cisim, materyal (sürtünme/restitution), sleep ve solver iteration. Simetrik collision matrix. Debug collision viewport tercihidir.
- Action registry, context ve tüketim. Digital/Axis1D/Axis2D, remap, keyboard/mouse/gamepad/touch, dead zone ve hassasiyet. Move, Jump, Attack, Interact, Sprint, Pause, Inventory. Zaman damgası ve blur/arka plan temizliği ortak input sahibinde.
- Master/Music/SFX gain, odak mute, 2D pan/attenuation mevcut ses sahibinde. Sorting Layers, Collision Layers ve Gameplay Tags ayrı kimlik alanları.
- **Kabul GS-05/07.** 30/60/120 Hz aynı tick kaydı. İnce duvar ve sensör kesirleri. Collision matrix, input rebind ve ses ayarı bağımsız oyunda farklı gözlem üretir.

### 5. Rendering, varlıklar ve servisler — s. 9–10

- Renderer/backend capability, texture filtering, render scale, kalite ve ışık/post-processing. Atlas/batching saydam sıralamayı korur. FPS/frame time/draw calls/CPU/GPU/bellek ölçümü. Target FPS için Display ayarının tek kaynağını kullan.
- Boot/level/shared/on-demand kaynak ömrü ve ref sayımı. Import/Bake/runtime artifact ayrımı, kaynak/araç sürümü/hash cache'i. Object pooling yalnız reset sözleşmesi tamamlanmış türlerde.
- Sürümlü checkpoint, 3 slot, autosave, migration ve önceki geçerli nesil. IndexedDB ve atomik desktop dosyası. Temel dil/fallback ve UI metin kataloğu. Gelişmiş localization ve multiplayer sonraki kapsamda.
- **Kabul GS-06/07.** Yeniden adlandırmada asset kimliği korunur. Eksik zorunlu kaynak build öncesi konumuyla raporlanır. Slot migration, iptal, odak kaybı ve geç sonuç ayrı test edilir.

### 6. Build & Packaging ve sürüm kabulü — s. 10, 13–14

- Debug/Development/Release, yetkili override, hedefe göre çıktı klasörü, dependency closure, sıkıştırma, semboller ve metadata. Build Game kayıtlı giriş/ayarı, Play Current Level seçili bölümü kullanır. Toolchain → doğrulama → kaynak dönüştürme → paket → smoke → manifest/log; gizli imza verileri proje dışı.
- Web statik alt dizin, macOS ARM64 .app, Windows çalıştırılabilir oyun/kurucu ve gerçek OS smoke. Linux opsiyonel. Android/iOS Faz 2. Seçilebilir hedefler çalışan adaptör ve araç zinciri gerektirir. Dağıtım ve imza ayrı yayın adımıdır.
- **Kabul GS-01–08.** Her biri için fixture, beklenen ve gözlenen sonuç, OS/tarayıcı ve commit. Tam test, MCP ve üretim derlemesi. Gerçek editör ve bağımsız player/host smoke. Windows desteği gerçek Windows kanıtıyla açılır.

## V2 · 2.5D ve V3 · 3D sırası

**Kayıtlı oyun profili.** Game Settings yeni bölümün profil varsayılanını, viewport başlığındaki **Level Profile** aktif bölümün kayıtlı profilini düzenler. Profil Create paletini, collider şemasını, seçim araçlarını ve Play/Build adaptörünü birlikte belirler. Dolu bölüm **Review Profile Change** ile değerlendirilir. Viewport Settings gezinme kamerası ve gösterim ayarlarını taşır. [Profil değiştirme ve dolu bölüm doğrulaması](../roadmap/spatial-authoring/README.md#1-viewport-başlığından-game-profilini-seç)

1. **2.5D.** İzometrik şablon, ayak noktası/sıralama, tilemap/derinlik, ortografik kamera ve planar collider. Web/macOS aynı level'ı doğrular.
2. **3D kaynak ve Setup (GS-3D-01).** Tek Game içinde sürümlü spatial dimension/capability. Blank 3D kamera/ışık/spawn/fizik/giriş üretir. Sağ elli Y-yukarı, metre/saniye/radyan. 2D ve 3D transform/asset sahibi açık adaptör kullanır.
3. **3D viewport ve Settings (GS-3D-02).** Mevcut Modeling, GPU renderer, model ve materyal sahiplerine bağla. Perspektif/ortografik, FOV, clip, picking/manipülatör, environment, ışık ve post-processing. Editör ve runtime kamera ayrı.
4. **3D runtime ve fizik (GS-3D-03/04).** Ortak Game Flow/tick/level lifecycle. Statik/kinematik/dinamik backend, filtre, sensör, CCD, eklem, karakter ve kamera engelleme. GLB/rig/LOD/animasyon/uzamsal ses. Fizik/animasyon/render poz yetkileri faz bazında.
5. **3D build (GS-3D-05).** GLB ve WASM/runtime kapanışını capability ile paketle. Temiz Web/macOS profillerinde 3D kapı, ikinci level/spawn, checkpoint, kamera ve collider. Gerçek GPU/cihaz performansı.

Kod TODO'ları 3D Setup, viewport ve paket yürütücüsü bağlantı noktalarına ilişir. 3D profili ilgili kabul kapısı geçince açılır.

### Kullanıcının göreceği 2.5D ve 3D kapıları

| Kapı | Ekran ve etkileşim | Geçme koşulu |
| --- | --- | --- |
| **V2 · Isometric** | Aynı Game Setup'ta izometrik şablon. Scene görünümünde dünya ızgarası ve ayak noktası. Inspector'da sorting anchor ve kamera. | İki sprite ayak noktasına göre sıralanır. Kamera, picking ve planar collider aynı noktayı temsil eder. Kaydet/aç ile ayar ve kimlikler korunur. |
| **GS-3D-01 · Blank 3D** | Aynı Template adımında Blank 3D. Pasifken eksik capability nedeni görünür. Etkinken Review, kamera, ışık, fizik profili ve EntryFlow özetini gösterir. | Geçerli seçim tek Game komutuyla açılır. Eski 2D fixture aynı kimlik ve profille açılır. 3D kimlik ve yerleşim Save/Undo/Redo ile korunur. |
| **GS-3D-02 · Scene ve Inspector** | Level Profile'da 3D seçimi, Primitive paleti, bağlı 3D sahne/model, world/local gizmo. Viewport Settings'te perspektif/ortografik, FOV ve clip. | Kaydet/aç ve Undo sonrası kayıtlı profil ve nesne pozları eşleşir. Picking geniş ve dar görünümde aynı ID'yi bulur. Editör kamera hareketi, Game Camera pozunu değiştirmez. |
| **GS-3D-03/04 · Play** | Scene/Play kapsamı, geçerli renderer/fizik profili, tanıda body ve joint sahibi. Eksik rig/collider için **Open Source**. | Teknik sahne kapı ve ikinci spawn olaylarını aynı tick sırasında tamamlar. Physics, animation ve render poz yetkileri tanı ve paket eşliğiyle doğrulanır. |
| **GS-3D-05 · Build** | Build Profiles'ta spatial capability ve gereken GLB/WASM özeti. Doğrulama hatasında Build Output kaynak konumunu gösterir. | Temiz Web ve macOS açılışı, 3D kamera/collider, level değişimi ve checkpoint. GPU, cihaz, profil ve artefakt hash'i kaydedilir. |

## İlk artışın kabul kaydı

| Rapor | Fixture ve bağımsız beklenen | Gözlenen |
| --- | --- | --- |
| GS-03, giriş bölümü | Editor Startup Bridge, Runtime Entry Courtyard. Paket kayıtlı Game ID'sinden Courtyard ile başlamalı. | Web ve macOS ARM64 player Courtyard ile açıldı. Bridge geçişi ve checkpoint dönüşü çalıştı. |
| GS-04, tasarım ve ölçekleme | 120 × 240 Integer tasarım, 1050 × 750 tarayıcı. İki tam ölçek ve 240 CSS piksel aktif oyun genişliği. | Web canvas piksel taraması 240 CSS piksel genişliği ve iki renkli çerçeve sınırını doğruladı. macOS ARM64 player aynı profil ve iki bölgeyi çizdi. |
| GS-04, dönüşüm | Fit, Fill, Stretch, Integer ve 2.5D editör noktaları için analitik örnekler. | Ortak dönüşüm, viewport geometri testleri ve TypeScript geçti. |
| GS-01/03, AT-004/006/012/043 kapsamındaki G1 oyuncusuz giriş | Blank 2D, sıfır sahne nesnesi ve spawn ile Editör Play'de açılır. Inspector'dan taşınan bağlı 2D kompozisyonun kimliği ve pozu Undo/Redo ve yeniden açmayla korunur. Kayıtlı giriş, editörde ve iki bağımsız hedefte aynı kompozisyonu çizer. | macOS ARM64 editörü ve oyuncusu ile Chromium statik alt dizin testi geçti. Paket içeriği bağımsız hedeflerde bayt düzeyinde eşleşti. Üç gerçek karede kompozisyonun pikselleri doğrulandı. |
| GS-03, AT-012/013 kapsamında başlangıç ayrımı | Workspace tercihi Editor Start iken **Play** seçili Editor Start bölümünü ve **Play Flow** kayıtlı Level 1 bölümünü açar. Workspace tercihi, Game kaynağına ve Undo sırasına yazılmaz. | İki bölüm normal editörle oluşturuldu. Uygulama, her başlatma yolunda beklenen bölümü gösterdi. Stop seçimi geri getirdi. Kaydedilen workspace karşılaştırmasında kaynak ile Undo/Redo dizileri eşleşti. |
| GS-04, AT-024/043 kapsamında Camera2D ve hareket | Kayıtlı 9:16 tasarım ve 300 dünya birimi dikey kapsam, 168,75 × 300 alan gösterir. Scene dışarıdaki işareti seçer. Preview ve paket onu kırpar. Klavyeyle X=590'dan yürüyen 32 birimlik oyuncu, merkezi X=680 olan 48 birimlik duvara X=640'ta temas eder. | Kamera Undo/Redo ve yeniden açmada aynı kimlik ve pozla kaldı. Üç ortamda bağlı görsel çizildi, kadraj dışı işaret kırpıldı ve beklenen temas konumu gözlendi. Stop sonrası kayıt/Undo geçmişi eşleşti. |
| AT-001/002/005 kapsamında sahiplik ve kayıt | Penceresiz çalışma zamanı tek tick ilerler ve bırakılır. Geçici yazım ya da atomik değiştirme kesilince disk kaynağı, 2D ayna ve son checkpoint okunur. | Bağımlılık ve null host testleri geçti. Gerçek geçici dosyada ENOSPC ve rename EIO koşuları, yeni broker ile önceki veri ve aynı revizyonla tekrar kayıt sonuçlarını doğruladı. |

Oyuncusuz giriş koşusu, Game Setup teknik raporunun s. 3–6 bölümleri ve mimari sözleşmenin WP-04/05 kapsamı üzerinden `codex/editor-v0.6.0-game-mode` çalışma ağacında, `4664a700` üzerine yapılan değişikliklerle doğrulandı. Koşu kaydı `build/desktop/game-qa/g1-same-source-0xUfk6/evidence.json` altında kaynak kimliklerini ve içerik hash'lerini taşır. Dışa aktarılan ZIP SHA-256 değeri `ae12c6150614c559d2295a1108c17468abf611e97547005cfcfd4781c319c4a0`.

**Camera2D ve EntryFlow kaynak yolu.** Yeni bölüm, sabit kimlikli kamera ve şablonun ilk kapsama alanını alır. Kamera merkezi ve dikey kapsam dünya birimindedir. Kayıtlı tasarım oranı yatay kapsamı belirler. Scene pan/zoom ve geçici cihaz ölçeği kamerayı değiştirmez. Kayıtlı kamera bulunmayan bir bölüm, otomatik Fit ile açılır ve kullanıcı Level Inspector'dan **Add Camera2D** ile kaynak kaydı oluşturabilir. Editör Game Preview ve pakette aynı ortografik dönüşüm kullanılır. Aynı paket kendi hash'i doğrulanmış çalışma zamanını içerir. [2D Viewport taslağı](../roadmap/spatial-authoring/mockups/game-viewport.html) · [Game Settings taslağı](../roadmap/spatial-authoring/mockups/game-settings.html)

**Camera2D takibi.** Scene'de Game Camera'yı seç. Inspector'da **Follow Target** ile Player'ı bağla. **Dead Zone X/Y** merkezden ölçülen yarı boyutlardır. **Smoothing** saniye cinsindendir ve sıfır aynı tick'te ilerler. **Camera Bounds** bölüm sınırını, bölüm içindeki Camera Zone'u veya serbest kadrajı seçtirir. **Game Settings → Camera** kayıtlı hedefi ve kadrajı gösterir. **Edit Camera2D in Scene** aynı Inspector'ı açar. Player 8, kaydedilmiş tasarım oranına göre hesaplanan kadrajı ve post-fizik takibi pakete taşır.

**Health HUD.** **Game Settings → Gameplay → Enable HUD** ile göstergenin ekran konumunu düzenle. **Horizontal anchor**, **Vertical anchor**, genişlik, yükseklik ve marjlar tasarım pikseliyle çalışır. **Safe area** her kenar için yüzde kabul eder. **HUD composition**, isteğe bağlı görseli Project'teki düzenlenebilir 2D kompozisyona bağlar. **Open Source** aynı kaynağı 2D Graphics'te açar. Taslak önizlemesi seçili Level'ın başlangıç sağlığıyla konumu gösterir. **Apply** tek Undo adımıdır. Bir sonraki Play, geçerli Player'ın tamamlanmış tick sağlığını sahne kamerasından bağımsız gösterir. Player 9, bağlı kompozisyonu ve ayarları pakete taşır.

**Sonraki HUD düzenleme akışı.** **Game Settings → Gameplay** HUD rolüne bir **UI Screen** belgesi seçtirir. Yerleşim, güvenli alan, öğe verileri, odak sırası ve eylem bağları Game içindeki UI Screen belgesinde düzenlenir. Ekran öğelerine mevcut 2D Graphics kompozisyonları bağlanabilir. **Open Source** bağlı kompozisyonu açar. Mevcut v1 kayıtları kendi okuyucusuyla açılır. [HUD üretim kararı](../roadmap/play-and-logic/README.md#2d-menü-ve-ui-screen--g3g6)

**Son aynı kaynak koşusu.** Mimari sözleşme WP-04/05, RDR-005/006 ve Game Setup teknik raporu s. 5–7. macOS 26.3.1 ARM64, Electron 45.2.3 ve statik Chromium. `4664a700` üzerine çalışma ağacı, `node packages/desktop/game/smoke.mjs editor-g1 <application.app>`. `build/desktop/game-qa/g1-same-source-D43CXb/evidence.json` kimlikleri ve hash'leri taşır. Aynı dört paket dosyası Web ve macOS kabuğunda doğrulandı. ZIP SHA-256 değeri `fb8f3f7a267ec7ed3aa73cee73810c659cc7e8ee06a3f48db8619d1be7e0c49f`.
