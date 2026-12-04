# Game Setup 2D uygulama planı

Dayanak: Chorono Game Setup Teknik Raporu v1.0, s. 2–14 ve Game Geliştirme Mimari Sözleşmesi v1.0, §6 ve §21. Bu alt plan alan ve şablon ayrıntılarını taşır. Uygulama bağımlılığı, kapsam, kapılar ve test izlenebilirliği için [ana geliştirme planı](../roadmap/README.md) kullanılır.

## Uygulama sırası

Öncelik editör. G0/WP-01'deki fark ve ölçüm kaydıyla başla. G1'de WP-04/05 ile minimum Setup, doğrulama ve Undo/kaydet/aç iş akışını tamamla. Aynı küçük sahne teknik kabul için bağımsız pakette açılır. G4/WP-08/09 ayar kapsamları, Startup/Camera, Input/Physics/Audio, varlık seçiciler ve ortak komutları genişletir. G6 şablon ve Game editörü kabulüdür. G7 paketleme ürünleştirme, G8/G9 örnek projeler ve yayın adayı kapsamıdır.

## Game Setup ekran akışı

**Kullanıcı hedefi.** Tasarımcı açık Project'te bir oyun başlatır, ilk bölümünü düzenler ve sonra ayarlarını bulur. İlk kez giren kullanıcı her adımda hangi içeriğin ve ayarın oluşturulacağını görür.

### Giriş noktaları ve hazırlık

- Project'te Game verisi yoksa Game seçimi sihirbazı açar. **Cancel** ve **Esc** boş Game girişine döner. **New Game…** aynı sihirbazı açar. Modal kapanınca odak Game sekmesine veya açan düğmeye döner.
- Game verisi varsa son geçerli workspace bölümü açılır. **Game → New Game…** yeni kurulum taslağını açar. **Game → Game Settings…** geçerli Game ayarlarını açar. Başlangıç bölümünün kaynağı eksikse kullanıcıya geçerli hedef seçme yolu sunulur.
- Başlıkta proje ve etkin belge görünür. Yerel klasöre bağlı olmayan çalışma, kayıt istendiğinde mevcut Project Center akışını kullanır. Oluşturma ile diske kaydetme ayrı sonuçlar verir.

| Adım | Kontroller ve görünen çıktı | Klavye ve hata davranışı |
| --- | --- | --- |
| **Template** | Kartta ad, kısa içerik özeti ve çalışma profili. İlk seçim Blank 2D. **Next** ile varsayılanlara geç. | Oklarla seçim, Tab ile Next, Esc ile çıkış. Kart adı ve durumu birlikte okunur. Pasif kartın beklediği capability açıklanır. |
| **Project defaults** | Game name, mevcut Project, Design resolution, Scaling ve yön. Hedef platform, fizik/input preset'i ve kalite ilgili capability ile açılır. Starter Content yalnız üretebilen şablonda görünür. | **Back** taslağı korur. Boş/geçersiz ad ve sayısal hata alan yanında görünür. Çoklu hata varsa alan bağlantılı özet duyurulur. Hata giderilince aynı adım devam eder. |
| **Review** | Game adı, bölüm/kamera, EntryFlow, üretilecek varlıklar, platform ve görüntü politikası. **Back** ile düzelt. Tek ana eylem **Create Game**. | Tam referans ve capability doğrulaması. Başarıda ilk bölüm seçilir ve tek Undo kaydı oluşur. Reddedilirse taslak açık kalır, hatalı alan veya kaynağa dönülür. Tekrarlanan tıklama ikinci oyun üretmez. |

**Mevcut durum.** [GameSetupDialog](../../../components/desktop/game/GameSetupDialog.tsx) ad, şablon, görüntü ve bir build hedefi taşır. Blank 2D ilk level ve bir varsayılan spawn üretir. Top Down bir oyuncu ekler. G1’de Blank 2D, kamera ve minimal EntryFlow ile oyuncusuz ve spawnsız açılır. Platformer ve Puzzle kendi preset'leri ve çalıştırma kanıtı tamamlandığında açılır.

**Uygulama sahipleri.** Modal taslağı yerel tutar. [gameSettings](gameSettings.ts) Game verisini ve doğrulamayı sahiplenir. [GameWorkspace](../../editor/session/GameWorkspace.ts) authoring işlemi ve Undo'yu yönetir. Mevcut Project kaydı kaynağı saklar. [gameLaunch](gameLaunch.ts) kayıtlı çalıştırma hedefini çözer. Şablon değerleri oluşturma işleminde kaynağa yazılır.

**G1 kabulü.** Kullanıcı Blank 2D seçer, 9:16 ayarını Review'da görür, boş bölümü açar, kaydeder ve yeniden açar. Bir Undo Game kaynağını ve oluşturma işleminin kayıtlarını geri alır. Redo aynı kalıcı kimlikleri getirir. Eski Blank 2D kaydı migration ile açılır. Oyuncusuz sahne Play ve bağımsız paket testinde başlar. GS-01/02, AT-004/006/012/031/043.

## Game Settings ekran ve alan planı

Mevcut Chorono modalı, koyu semantik yüzeyler, arama ve sabit eylem alanı kullanılır. Geniş pencerede sol kategori ve sağ alanlar. Dar pencerede arama ve kategoriler üstte, alanlar tek sütunda. 820×560 fiziksel pencere ve %200 ölçekte **Save**, **Cancel** ve odaklanan alan görünür kalır.

| Kategori | Kullanıcı kararı ve kontrol | Sahiplik, doğrulama ve teslim |
| --- | --- | --- |
| **Project / General** | Game name, salt okunur Game ID, sürüm, build numarası, firma, açıklama, web/destek/lisans/gizlilik ve locale. Daha sonra Icon ve Thumbnail pickeri. | Metin sınırları, HTTP(S) ve locale doğrulaması mevcut. G4 picker erişilen varlığın tipini denetler. |
| **Game / Startup & Flow** | Editor Startup Level, Runtime Entry, varsayılan Game Rule/Mode. Seç, Aç, Kaldır. | Editor Startup workspace'e migrate edilir. Runtime Entry, sürümlü EntryFlow kaynağı olur. G1 Start/LoadLevel. G3 menü ve Continue bağlantıları. Silinen hedefte seçiciye giden düzeltme eylemi. |
| **Game / Gameplay** | Player prefab/controller, HUD, spawn, pause ve respawn politikası. | G3 boş alanı oyun kuralıyla doğrular. Blank 2D oyuncu olmadan açılır. Level override izinleri alan bazlıdır. |
| **Game / Display & Window** | Resolution preset, Width/Height, Fit/Fill/Stretch/Integer. Host pencere ölçüleri, yön, mod, safe area ve target FPS capability'ye bağlanır. | 1920×1080 Fit başlangıç ayarı. 1:1, 4:3, 16:9, 21:9, 9:16 ve 1–8192 px Custom. Game Settings kaynak değeri, Game Preview geçici cihaz seçimi. |
| **Game / Camera** | Default Camera2D pickeri, orthographic boyut, PPU, pixel perfect, takip ve sınırlar. | Editör kamera konumu workspace'te. Runtime kamera ve level override tipli. Piksel snap, collider dünya pozunu korur. G1 varsayılan kamera, G6 düzenleme. |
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

**İlk uygulama dilimleri.** G0'da alan ve sahip listesini çıkar. G1'de Blank 2D, startup ayrımı ve mevcut General/Display için tek doğrulama akışı. G4'te kapsam ve asset picker, Input/Physics/Camera düzenleme. G6'da şablon, menü, ayar grupları ve klavye kabulü. G7'de aynı çözümlenen ayarların paket kanıtı.

### 1. Kaynak ve ilk uçtan uca bağlantı — s. 5–6, 9, 11–12

- Mevcut Game komutu, Undo/Redo, v3 proje zarfı ve atomik dosya kaydını kullan. İlk artışta kayıtlı runtime girişini ve tasarım çözünürlüğü/ölçekleme ayarlarını Web ve macOS'un paylaştığı oynatıcıya bağla. Seçili bölüm editör önizlemesine aittir. Eski kaynaklar bölüm oranıyla açılır.
- Ayarların tipini, birimini, aralığını, varsayılanını, kaynak türünü, izinli kapsamını, uygulanma zamanını ve capability'sini tanımla. Öncelik engine → Game → platform → yetkili build profili → level → component. Şablon yalnız oluştururken başlangıç kaynak değerini üretir. Oyuncu tercihleri izinli runtime alanlarını kullanır. Değerle birlikte kapsamı çöz. Override kaldırılınca mirası geri getir.
- Ayarları tek doğrulanmış Game snapshot'ında sakla. Game/Config için okunabilir çıktılar gerekiyorsa aynı snapshot'tan üret. Eski varsayılanları migrate et. Bozuk sürüm/değer/referans alan konumuyla raporlanır. Editör startup tercihini mevcut kaynaktan workspace'e taşı. Son bölüm seçimi ve viewport tercihleri de workspace'e aittir. Kayıtlı EntryFlow runtime paketine girer.
- Content Library ve mevcut varlık sahipleri ID, tip, revizyon ve önizlemenin kaynağıdır. Game bağımlılıklarını geçişli çöz. Geçerli level döngüleri ile hatalı varlık döngülerini ayır. Pakette çözülen kaynak revizyonunu ve hash'i sabitle.
- **Kabul GS-02/03/04/06/07.** Eski Game açılır. Reddedilen kayıt taslağı/geçmişi korur. Farklı platform override'ı diğer hedefi etkilemez. İlk artışta bağımsız paket kayıtlı girişten açılır ve yayınlanan piksellerde kayıtlı Display ayarı görülür.

### 2. Şablonlar, Game Setup ve Game Settings — s. 3–6, 12–14

- **Blank 2D** boş level, kamera, input/fizik preset'i ve Start→LoadLevel EntryFlow üretir. Player ve spawn yalnız şablon veya oyun kuralı gerekiyorsa zorunludur. **Top Down** dört yön kontrolü, üstten kamera ve sıfır yerçekimi. **Platformer** prefab, zemin, takip kamerası, yatay hareket ve zıplama. **Puzzle** UI, pointer, etkileşim ve tamamlanma akışı. Side Scroller ve Visual Novel ek şablon kapsamıdır. Etkinleşme ilgili runtime capability ve editör kabulüne bağlıdır.
- Template → Project defaults → Review. Ad ve mevcut Project konumu, dimension, kalite, yön ve tasarım boyutu, fizik/input preset'i, etkin platform profilleri ve isteğe bağlı starter content. Review üretilecek level/asset/flow ve ayarı gösterir. Üretici tipli kayıtları hazırlar, referans doğrulandıktan sonra tek Undo ile uygular.
- **Project** General. **Game** Startup & Flow, Gameplay, Display & Window, Camera. **Engine** Rendering, Physics & Collision, Input, Audio, Layers & Tags, Performance, Asset Management. **Services** Save & Persistence, Localization, Multiplayer. **Publishing** Platforms, Build & Packaging.
- Game kimliği, sürüm/build no, geliştirici/açıklama, web/destek/lisans/gizlilik, ikon/thumbnail, varsayılan dil. Tipli asset picker. Ayar penceresi yeniden boyutlanır, alan ve açıklama aranır. Reset, Apply, Save, Cancel, alan hatası, kapsam ve anında/restart/rebuild bilgisi. Capability eksiğinde açıklamalı pasif durum.
- **Kabul GS-01/02.** Her etkin şablon normal editörde oluşturulur, tek Undo ile geri alınır, yeniden açılır, bağımsız oyunda çalışır. Kısmi üretim olmaz. Klavye ve %200 ölçek tamamlanır.

### 3. Startup, Gameplay, Display ve Camera — s. 5–6, 11

- Tipli Entry Flow ve Game Mode, Boot/Splash, opsiyonel intro, Main Menu New Game/Continue/Settings, yükleme, hata/geri dönüş. Katalog level ID/chapter/unlock/spawn ve yükleme politikası taşır. Seviye kaynakları önceden hazırlanır, tick sınırında geçilir, iptal eski dünyayı korur. Seed ve generator sürümü kaydedilir.
- Player prefab/controller, Game State ve Game Session, HUD, spawn/pause/respawn/game over. Eski level sağlığı migrate edilir. Prefab örnekleri ayrı kimlik alır.
- Design size, pencere boyutu/minimum, 16:9/4:3/21:9/9:16/1:1/custom ve orientation. Windowed/fullscreen/borderless, resize, DPI/safe area, letterbox rengi, VSync/target FPS/background. Platform davranışı adaptörde uygulanır. Kamera orthographic/PPU/pixel perfect, takip, level bounds. Oyun kameraları, viewport kameraları ve fizik koordinatları ayrı.
- **Kabul GS-03/04/05/07.** Kayıtlı Entry Flow menüyü ve iki geçişi çalıştırır. Fit/Fill/Stretch/Integer, küçük ekranda fallback ve ters giriş dönüşümü bağımsız referansla ölçülür. Bozuk hedef/yükleme iptalinde önceki dünya devam eder.

### 4. Physics, Input, Audio, Layers ve Tags — s. 7–8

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
| **GS-3D-02 · Scene ve Inspector** | Viewport Settings'te 3D görünüm, perspektif/ortografik, FOV ve clip. World/local gizmo. Sağ Inspector'da model, material ve camera referansları. | Kaydet/aç ve Undo sonrası kamera ve nesne pozları eşleşir. Picking geniş ve dar görünümde aynı ID'yi bulur. Editör kamera hareketi, Game Camera pozunu değiştirmez. |
| **GS-3D-03/04 · Play** | Scene/Play kapsamı, geçerli renderer/fizik profili, tanıda body ve joint sahibi. Eksik rig/collider için **Open Source**. | Teknik sahne kapı ve ikinci spawn olaylarını aynı tick sırasında tamamlar. Physics, animation ve render poz yetkileri tanı ve paket eşliğiyle doğrulanır. |
| **GS-3D-05 · Build** | Build Profiles'ta spatial capability ve gereken GLB/WASM özeti. Doğrulama hatasında Build Output kaynak konumunu gösterir. | Temiz Web ve macOS açılışı, 3D kamera/collider, level değişimi ve checkpoint. GPU, cihaz, profil ve artefakt hash'i kaydedilir. |

## İlk artışın kabul kaydı

| Rapor | Fixture ve bağımsız beklenen | Gözlenen |
| --- | --- | --- |
| GS-03, giriş bölümü | Editor Startup Bridge, Runtime Entry Courtyard. Paket kayıtlı Game ID'sinden Courtyard ile başlamalı. | Web ve macOS ARM64 player Courtyard ile açıldı. Bridge geçişi ve checkpoint dönüşü çalıştı. |
| GS-04, tasarım ve ölçekleme | 120 × 240 Integer tasarım, 1050 × 750 tarayıcı. İki tam ölçek ve 240 CSS piksel aktif oyun genişliği. | Web canvas piksel taraması 240 CSS piksel genişliği ve iki renkli çerçeve sınırını doğruladı. macOS ARM64 player aynı profil ve iki bölgeyi çizdi. |
| GS-04, dönüşüm | Fit, Fill, Stretch, Integer ve 2.5D editör noktaları için analitik örnekler. | Ortak dönüşüm, viewport geometri testleri ve TypeScript geçti. |

Bu kayıt giriş ve ekran bağlantısının ilk artışına aittir. Kalan GS maddeleri, yukarıdaki fazların tamamlanmasıyla ayrı kabul edilir.
