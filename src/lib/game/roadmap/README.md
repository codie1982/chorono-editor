# Chorono Game geliştirme planı

Mimari dayanak **Chorono Game Geliştirme Mimari Sözleşmesi v1.0**, 4 Aralık 2026. Game Setup Teknik Raporu'nun alan ve şablon ayrıntıları [Game Setup alt planında](../setup/README.md) sürer. Bu dosya uygulama sırası, modül sınırları ve kabul kanıtlarının ana kaydıdır.

Chorono Engineering & Development yol haritasındaki **CORE-01**, **REN-01**, **MEM-01** ve **GAME-01** bu planın yeniden kullanım dayanaklarıdır. Ortak Project ve AssetRegistry, kimlik ve revizyon üzerinden çalışır. UI, komut ve Undo sahibine gider. Editör ve runtime çizim için değerlendirilmiş snapshot kullanır. Varlık lease'leri ve render backend'i ölçülebilir. [Chorono Editor teknik yol haritası](https://chatgpt.com/space/page_4ed469b8bb14819193b1198fec4e2548)

Mevcut çalışma dalı **codex/editor-v0.6.0-game-mode**, incelenen ürün commit'i **3a444a82**. Plan aşaması G0/WP-01. Aşağıdaki durumlar o commit'te bulunan kanıtı gösterir. Bir kapı ancak tüm zorunlu sonuçları aynı referans profilde doğrulandığında kapanır.

## Ekranlara göre ayrıntılı iş listesi

| Kullanıcı işi | Görünür sonuç | İlgili plan |
| --- | --- | --- |
| İlk oyunu kur, ayarını bul ve kaydet | Sihirbaz adımları, kapsamı belli Game Settings, klavye ve hata kurtarma | [Game Setup ve Game Settings](../setup/README.md) |
| Bölüm oluştur, projeden içerik bul, sahneye yerleştir ve düzenle | Sol Levels/Scene Objects, alt Content Library, Scene viewport, sağ Inspector, prefab ve timeline | [İçerik ve sahne](content-and-scene/README.md) |
| Oyunu çalıştır, sorunu incele, davranış ve akış kur | Play Game/Play Current Level, action ve fizik, graph/canvas, animasyon, HUD, mixer, TileMap ve save | [Play ve oyun mantığı](play-and-logic/README.md) |
| Hedef seç, doğrula, paketi üret ve aç | Profil, hata konumu, progress/cancel, çıktı/revizyon, temiz açılış ve sürüm kabulü | [Build ve kabul](build-and-acceptance/README.md) |

Her ayrıntı planı başlangıçtaki kullanıcı durumunu, giriş kontrolünü, kaydın sahibini, iptal ve hata davranışını, ardından geçen testte görülecek sonucu açıklar. Sayfa içindeki mevcut ve planlanan davranışlar sürüm durumuyla etiketlenir. **G1** işlerini önce uygula. **G4–G6** panellerinin tasarımını erken doğrula ve çalışan altyapıya sırayla bağla.

## Masaüstü kullanıcı deneyimi

**Yerleşim.** Mevcut Chorono başlığı, eski Project Center ve dock sistemi kullanılır. Game girişinde aktif proje ve bölüm görünür. File, Edit, Create, Game, Tools, Build, Window ve Help, mevcut menü sahibinin aynı komut kimliklerini gösterir. Game Settings projenin oyun ayarlarını, Inspector seçili öğeyi açar. Oyun oturumu başladığında kullanıcı görünür **Play**, **Paused** veya **Stopping** durumu görür.

Geniş pencere için panel taslağı

    Chorono · Project · Game                 Aktif bölüm · Kayıt durumu
    File   Edit   Create   Game   Tools   Build   Window   Help
    ┌──────────────┬────────────────────────────────────┬──────────────┐
    │ Levels       │ Scene | Game Preview | Belgeler   │ Inspector    │
    │ Scene Objects│ Viewport · Play · Pause · Stop     │ Öğe ve kapsam│
    │              │                                    │ Alanlar      │
    ├──────────────┴────────────────────────────────────┴──────────────┤
    │ Content Library | Timeline | Console | Profiler | Build Output   │
    │ Klasör ağacı    │ Bulunan varlıklar ve önizlemeler                 │
    └──────────────────────────────────────────────────────────────────┘

| Alan | Geniş yerleşim | Dar yerleşim ve %200 ölçek |
| --- | --- | --- |
| Başlık ve araçlar | Proje, aktif bölüm ve çalışma durumu. Kaydet/Play/Stop gibi sık eylemler erişilebilir. | İkincil araçlar mevcut menülere taşınabilir. Klavyeyle eşdeğer komutlar ve açık menü odağı görünür. |
| Sol Explorer | Levels ve Scene Objects bölümleri ayrı, aynı aktif level kimliğine bağlı | Inspector ile araç sekmeleri arasında geçilir. Seçim, kaydırma ve aktif bölüm taşınır. |
| Orta viewport | Scene önizleme ve Game Preview; G5/G6'da belge sekmelerinden graph/Flow/Animation | Alt dock ve paneller klavyeyle erişilebilir. Minimum çalışma alanında yatay taşma olmaz. Oyun giriş odağı diğer kontrolleri ele geçirmez. |
| Sağ Inspector | Üstte seçilen öğe ve kapsam, ardından gerçek property kontrolleri | Alan grupları katlanabilir. Hatalı veya odaklı alan sabit başlık ya da footer arkasında kalmaz. |
| Alt dock | Content Library tam genişlikte kendi sekmesi. Timeline, Console, Profiler, Asset Details ve Build Output kendi görevinde | Aktif alt sekme, klasör ve varlık seçimi korunur. Açma/kapatma ve Window ile geri getirme klavyeyle tamamlanır. |

**Ortak etkileşimler.** Klavye odağı görünür. Tab sırası okuma sırasıyla uyumludur. Enter seçili komutu, Esc açılır yüzeyden dönüşü sağlar. Drag, reparent ve yerleştirme işlerinde menü veya klavye yolu bulunur. Hata mesajı alanın yanında kalır ve gerektiğinde kaynağa odaklar. Bekleyen işlemde eylem ve ilerleme görünür. Hazır olmayan eylem gerekli capability veya açık düzeltme yolunu gösterir. Seçili durum, kayıt ve hata yalnız renkle ifade edilmez.

**Görsel dil.** Chorono'nun lacivert yüzeyleri, semantik renk token'ları, mevcut ikonlar ve sayı kontrolleri kullanılır. Yüksek kontrastlı odak, anlamlı durum metni, makul panel yoğunluğu ve kullanıcı varlıklarının kendi renkleri korunur. Kritik kontroller tab, tıklama ve dokunmatik profil geçerliyse dokunma ile çalışır. 1440×900, 1280×800 ve 820×560/%200 kabul senaryoları ayrı kaydedilir.

**İlk kullanıcı testi.** Kullanıcı mevcut Project'ten Game Setup'ı açar, Blank 2D oluşturur ve oyuncusuz sahneyi açar. Content Library'den bir hazır kaynağı sahneye ekler. Inspector'da sayısal bir değeri değiştirir, Undo ve Redo yapar. Kaydedip açtıktan sonra aynı level ve asset ID'si korunur. Game Settings'te kayıtlı çözünürlüğü ve Game Preview'da geçici cihazı düzenler. Play esnasında Stop odağı editör aracına geri döndürür. Asgari harekete izin veren G1 test sahnesi aynı komutlarla kaydedilir. Aynı kaynak, editörde ve bağımsız pakette aynı girişle ölçülür.

## Kapsam ve ürün kararları

- **V1** mevcut masaüstü Chorono içinde 2D Game editörü, aynı runtime ile Play, bağımsız masaüstü ve Web oyun paketi. Sprite, seçili composition/material/efekt dönüşümleri, level, prefab, temel fizik, kamera, input, animasyon, UI, ses, tipli graph, Game Flow ve save.
- **Editör önce.** Sonraki ürün çalışması normal editör komutlarını tamamlamaya odaklanır. G1 için aynı küçük teknik sahneyi Play ve bağımsız pakette açmak mimari kabul testidir. G3'ün zorunlu oyun döngüsü editörle kurulabilen iki küçük test bölümüyle kanıtlanır. Dağıtılan Platformer, Top Down ve Puzzle örneklerinin üretimi editör araçları tamamlandıktan sonra G8/G9 kapsamındadır. Bu ayrım G1 ve G3 paket kanıtını korur.
- **Yerleşim kararı.** Sözleşme §17.1, Content Library'yi Game Explorer ailesinde tarif eder. Kullanıcının sonraki yerleşim kararı alt dock'taki ayrı, tam genişlikte Content Library sekmesidir. Sol Explorer, Levels ve Scene Objects; sağ Inspector; orta Scene/Game viewport ve belge sekmeleri; alt Library, Timeline, Console, Profiler ve Build Output. Levels ve Library aynı level kimliklerini okur. Favoriler Library içindedir. Kayıtlı layout ve sekme seçimi workspace sahibindedir.
- **2.5D V2, 3D V3, Multiplayer V4.** Game tek çalışma alanıdır. Mevcut izometrik görünüm V1 editör önizlemesidir. Ayrıntılı spatial/runtime kapsamı ve TODO bağlantıları aşağıda. Önceki A–F planındaki sunum, ileri simülasyon, XR, yayın ve dağıtık işler ayrıca planlanır.
- Editör ve runtime kod sınırı, gerçek backend ve platform kanıtı, şema/migration ile korunur. Bağımsız paket motorun aynısını çalıştırır. UI, runtime ve depolama sahipleri birbirlerinin mutable state'ini paylaşmaz.

## G0 · Depo haritası ve yeniden kullanım

| Alan | Mevcut sahip ve veri yolu | G0/G1 kararı veya açık fark |
| --- | --- | --- |
| Editör ve komut | [DesktopGameWorkspace](../../../components/desktop/DesktopGameWorkspace.tsx), [GameWorkspace](../../editor/session/GameWorkspace.ts), [GameDock](../../../components/desktop/game/GameDock.tsx) | Mevcut Game komutu ve Undo kullanılır. Revision/requestId ve ortak menü/viewport/MCP mutation akışı WP-09'da tamamlanır. |
| Proje ve ayarlar | [SessionProject](../../editor/session/SessionProject.ts), [Game kaynak tipleri](../types.ts), [doğrulama](../validation.ts), [Game Settings](../setup/gameSettings.ts), [native ProjectStore](../../../../packages/desktop/project/store.cjs) | Tek mevcut Project, v3 oturum ve revizyonlu atomik kayıt. Alan bazlı kapsam çözümü ve startup workspace migration açık. |
| Game kaynakları | [Content Library](../../../components/desktop/game/gameLibraryCatalog.ts), [AssetRegistry](../../asset/AssetRegistry.ts), [ImportManager](../../import/ImportManager.ts), [AssetSourcePool](../../asset/sources/AssetSourcePool.ts), [BakeService](../../bake/BakeService.ts) | Var olan kaynak sahiplerine adaptör. Game'e özgü tip/revizyon, bağımlılık sınıfları ve cook tarifi eklenecek. İkinci asset veritabanı açılmaz. |
| Runtime | [GameSession](../runtime/GameSession.ts), [GameClock](../runtime/GameClock.ts), [GameInput](../runtime/GameInput.ts), [session factory](../runtime/createGameLevelSession.ts) | Editör ve [WebGameRun](../export/WebGameRun.ts) ortak factory çağırıyor. Host lifecycle, null portlar, fazlar, resource lease kapsamı, tick action snapshot ve handle nesilleri ayrıca doğrulanacak. |
| Fizik ve hareket | [Kinematik kutu/sensör](../runtime/kinematicCollision.ts), [prepareLevel](../runtime/prepareLevel.ts) | Mevcut planar davranış referans fixture'ı. Dynamic rigid body, collider matrisi, sorgu, zıplama ve fizik otoritesi capability işi. Matter 0.20.0 depoda kurulu, Game backend kararı ölçümle kapanır. |
| Görsel ve animasyon | [CanvasRenderer](../../render/CanvasRenderer.ts), [GameVisualPlayback](../render/GameVisualPlayback.ts), [WebGameCanvas](../render/WebGameCanvas.ts), [StateMachineRuntime](../../statemachine/StateMachineRuntime.ts) | Mevcut Canvas/Player ilk aday. Gerçek sprite/camera ve texture lease uygunluğu G1'de doğrulanır. Görsel binding, sıralama, alpha, Idle/Run/Jump ve render extraction açık. |
| Graph ve Flow | [Compiler](../behavior/compiler.ts), [GameBehaviorRuntime](../behavior/GameBehaviorRuntime.ts), [GameBehaviorEditor](../../../components/desktop/game/GameBehaviorEditor.tsx), [gameLaunch](../setup/gameLaunch.ts) | Dar graph doğrulaması ve kartlı editör mevcut. Tipli pin/IR/VM ve kod component ortak komutları, görsel canvas ve Flow/Animator registry ayrımı açık. Kayıtlı giriş şu an level ID. |
| Save ve build | [GameCheckpointStore](../save/GameCheckpointStore.ts), [Web paketi](../export/GameWebPackage.ts), [paket formatı](../export/packageFormat.ts), [macOS shell](../../../../packages/desktop/game/main.cjs) | IndexedDB checkpoint ve hash'li Web + macOS ARM64 test paketi gözlenmiş. Native save adaptörü, seçilen hedef/profile orkestrasyonu, tam closure, toolchain ve final release doğrulaması açık. |

### Karar kaydı ve ölçüm

| ADR | Bu plana taşınan karar ve kapanış |
| --- | --- |
| ADR-001 / 002 | Ayrı editör ve paket girişleri, ortak runtime. Scene object/component, immutable snapshot ve sahiplik. G1'de bağımlılık grafiği, paket içeriği ve null host kanıtı. |
| ADR-003 | Sabit 60 Hz simülasyon, monotonic/Presentation saat ayrımı ve render enterpolasyonu. Mevcut 250 ms/5 catch-up davranışı baseline. Sözleşme 4 önerir. Adaptör davranışı, edge kuyruğu ve replay ölçümüyle karar kayda geçirilir. |
| ADR-004 / 005 | Tipli AssetRef ve kararlı kimlik/revizyon. Component property şeması, mutation ve Undo sahiplerini mevcut kodda büyüt. Otomasyon aynı validator'a bağlanır. |
| ADR-006 / 007 | G1 bağımsız prototip zorunlu. macOS ARM64 ilk doğrulama adayı, mevcut Canvas/Player ilk renderer adayı. Capability, bağımlılık ve 100 sprite baseline ile karar kapanır. |
| ADR-008 / 009 | Dar fizik portuyla aday backend seçimi G2'de lisans/boyut/performans ve Web uyumuyla yapılır. Graph yalnız şema ve doğrulanmış IR üzerinden çalışır. G5'te kod ve graph aynı faz kurallarına bağlanır. |
| ADR-010 | Sürümlü authoring JSON ile cooked paket ayrı temsiller. Mevcut v3 zarf ve Game v1 eski fixture olarak saklanır. G0/G1'de migration zinciri, geri dönüş, ID, unknown payload ve future schema politikası sınanır. |

**Açık G0 teslimleri.** Editör performans baseline'ı ve ölçüm cihazı listesi, çalışma zamanı null portları için minimal sınır, per-backend lisans/codec/font/starter asset envanteri, paket bağımlılık grafiği, render fallback, 2D fizik/host ve native mobil adaylık kararları. Her ADR bağlam, alternatif, API/veri etkisi, migration, geri dönüş ve test referansı taşır. Ölçülmemiş bir eşiğe performans kabulü verilmez.

**Başlangıç kanıtı.** 4 Aralık 2026, macOS 26.3.1/Darwin ARM64, Node 25.2.1, npm 11.6.2. Kilitli Electron 45.2.3 ve Next 14.2.35. İncelenen commit'te önceki üretim/MCP, macOS editör ve paket testleri kayıtlıdır. Bu revizyonda Game oturum/kayıt/ayar/graph/tick/replay/paket/viewport kapsamından 8 dosyada 33 Vitest testi ve 16 native proje/paket testi geçti. Bu sonuç G0 performans ölçümü, native mobil kanıtı veya G1 kapanışı yerine kullanılmaz.

## Teslim sırası ve kapılar

| Kapı | İş paketi ve bağımlılık | Yapılacak ve çıkış koşulu |
| --- | --- | --- |
| **G0 · Mevcut durum** | WP-01 | Game Mode → source → session → renderer → paket zinciri, uyumluluk, ADR ve cihaz/lisans envanteri. Editör baseline'ı ve izin verilen değişiklik kümesi kaydı. AT-003, AT-049 başlangıcı. |
| **G1 · Kaydedilen ve bağımsız açılan sahne** | WP-02, WP-03, WP-04, WP-05 | Tipli hata/capability, public API import sınırı, tek session/lifecycle ve null render/input/audio. Blank 2D, Camera2D, sprite ve basit action. Normal UI'dan seç/transform/undo/kaydet/aç; aynı saklanan sahne ve kaynak ID'si, Play ve bağımsız macOS ARM64 pakette çalışır. Mevcut iki ayrı fixture, aynı proje kanıtına çevrilir. AT-001/002/004–006/012/013/024/043 ve QLT-001. |
| **G2 · Input, fizik ve hedef uygunluğu** | WP-06, WP-16 teknik başlangıç | Action/context, ordered press/release, touch ve gamepad; sabit fazlar, 2D physics bridge, box/circle/sensor ve sorgu, yürüme/zıplama/ground/coin/respawn. Web bağımsız açılış; Android/iOS için cihazda capability denemesi. AT-014–022/025/027/044/045 kapsamı. |
| **G3 · Minimum oyun döngüsü** | WP-07, G2; erken G4 editör işleri kullanılır | Idle/Run/Jump, action ve temasla ses, HUD ve pause, typed EntryFlow, iki level, sonuç ve Continue. Fixture normal editörle hazırlanır. Aynı verinin desktop pakette başlangıçtan kaydet/devam et ve sonuca kadar çalışması. AT-026/035–038/043. |
| **G4 · Editör ve içerik üretimi** | WP-08/09, G3 kabulü; temeller WP-04/05 sonrası | İki gerçek üretim adaptörüyle import/reimport, tipli picker, revision/lease/cook, prefab ve saha düzenleme. Menü/viewport/Inspector/otomasyon tek Command API. Şemadan Inspector, multi-select, snap, drag/drop, Undo ve veto. Kütüphane taşındığında kimlik korunur, paket güncel revision'ı alır. AT-007–011/019/031–034/040/041. |
| **G5 · Davranış üretimi** | WP-10/11, G2 public servisleri + G4 şema/komut | Registry → validator → IR → bütçeli VM → graph canvas ve debug. Component/graph aynı authority, phase ve transaction API. Hareket, trigger ve coin senaryoları iki yolda ve pakette aynı tick'te sonuç verir. AT-027–030/040/046. |
| **G6 · Editörü tamamlama** | WP-11/12, G3/G4/G5 | Görsel Game Flow ve Animation Controller, TileMap, kamera/pixel-art, UI layout/pointer, mixer, büyük LevelCatalog, Setup şablonları ve build profil UI. Aktif seçeneklerin sahibi ve runtime etkisi gözlenir. AT-024/026/031–040. |
| **G7 · Platform build** | WP-13, G4 cooker ve G6 UI | Mevcut G1 paketi ürünleştirilir. Validate → resolve → cook/compile → stage → package/sign → final verify. Snapshot/manifest, progress/cancel, lisans ve temiz Windows/macOS/Web kanıtı. AT-040–044/046/047. |
| **G8 · V1 aday kabulü** | WP-14, WP-15 içerik doğrulaması; G7 | Editör kabulünden sonra üç örnek. Migration, 100 Play/Stop ve 100 load/unload, 60 dk oturum, hedef benchmark matrisi ve final paket smoke. Veri kaybı, çökme veya açılış engeli çözülür. AT-045/048–050 ve tüm V1 matrisi. |
| **G9 · Yayın adayı** | WP-15, G8 | Temiz ortamda rehberle örneği aç/build et; sürüm ve uyumluluk notu, format/API ve release artefaktları. Yayınlama ayrı kullanıcı komutu. V2 backlog'u ve taşınacak sınırlar kaydedilir. |

### Editörün hemen sonraki işleri

1. **WP-01'i kapat.** Yukarıdaki dosya haritasının kalan karar, lisans, eski fixture ve sayısal baseline kanıtı. Boş Game ve aynı sahnenin native testine yönelik mevcut boşlukları ayrı işleme bağla.
2. **WP-04 ve WP-05 minimum authoring.** Mevcut Game Settings alanlarını tipli kapsam çözücüsüne bağla. Eski Editor Startup değerini workspace'e migrate et. Game EntryFlow, camera, input/physics preset, aktif target ve dünya ayarını ayrı sahipte çöz. Blank 2D minimum dünya/kamera/Start→LoadLevel ile player veya spawn olmadan açılır. Mevcut Blank 2D varsayılan spawn üretiyor, paket oyuncusunun spawn kullanımı player bekliyor. Bu yol migration ve gerçek native açılışla kapanır.
3. **WP-08 ve WP-09 editör yüzeyleri.** Genel ve Display mevcut alanlardan ilerle. Startup & Flow, Camera, Physics & Collision, Input, Audio, Layers & Tags, Asset Loading, Save, Localization ve Build için tipli alan/asset seçici, kapsam, doğrulama, Apply/Save/Cancel/Reset. Aynı görünen alanın ikinci kopyası yerine aynı kaynağa bağlan. Template → defaults → review tek transaction. Save/reopen, Undo, klavye ve %200 zoom gerçek editörde.
4. **Menüler, seçim ve içerik yolları.** File/Level/Exchange, Game Setup/Logic/Run, Build ve Window komutları ortak registry. Play Game, Play Current Level ve Simulate kapsamları ayrı. Asset/authoring node/runtime entity seçimi ayrı tür. Scene manipülasyonu ve multiselect komutun sonucuyla doğrulanır. Game Explorer ile alt Content Library aynı asset owner'ını kullanır.
5. **G6 editör kabulü.** Çalışan Blank 2D, Platformer, Top Down ve Puzzle şablonlarının oluşturduğu temel varlık ve preset hazırlığı, görsel Flow/Animation/Behavior ve Input/Physics/Audio ayarları. Side Scroller/Visual Novel raporundaki ek şablonlar kapsamı ayrıca tanımlanır. Örnek projeler sonraki teslimat.

## Uygulama sözleşmeleri

- **Veri ve kapsam.** ProjectId/AssetId/NodeId/ComponentId/Revision/PersistentObjectId ile çalışma zamanı EntityHandle ayrı. EntityHandle world/index/generation. Kaynak JSON DTO ve sürümlü şema; çalışma zamanı handle, mutlak cihaz yolu, NaN ve Infinity kaynakta bulunmaz. Bilinmeyen component yükü round-trip korunur, gerekli capability hatası bulunur. Stabil PropertyId tip/birim/default/min-max/enum/reference/authority/animatable/apply-time bilgisi taşır.
- **Ayar çözümü.** İzinli alanlarda engine default → project → platform → build → level → component; oyuncu tercihi whitelist. Şablon bir defalık kaynak üreticisidir. Workspace seçim, viewport kamera ve startup tercihi yerel tutulur. Build'e çözümlenmiş runtime alt kümesi girer. Diskte revision çatışması görünür; çok dosyalı model seçilirse revision dizini/transaction manifestiyle atomik yayın yapılır.
- **Birim geçişi.** Mevcut Game 2D x-sağa, y-aşağı, tasarım birimi/s ve saat yönünde derecedir. Yeni world profili x-sağa, y-yukarı, metre/saniye/radyan. PPU ve başlangıç orijini açık profil/adaptör verisidir. Poz, açı, collider, spawn, kamera, input, hız ve animasyon birimlerinin dönüşümü round-trip fixture ile kanıtlanır. Eski kaynak sürümünün sayıları yerinde başka anlamla okunmaz. 3D sağ elli metre/radyan profili ayrı.
- **Runtime.** Seri init/load/play/pause/resume/step/stop/dispose. Tick sırası yapısal bariyer → input ve geçerli async sonucu → fixed gameplay/graph → physics komut ve step → snapshot/contact → post-physics/animasyon → state/hash ve render snapshot. Step bir tam paused tick. Teleport/respawn interpolasyonu sıfırlar. Dynamic pose fizik sahibi. Actor ve component lifecycle, scene active durumu ve generational handle ile sınanır.
- **Kaynak ve concurrency.** İş/session/world/epoch/revision doğrulaması, iptal ve lease release. Atomik level değişimi; A ardından B isteğinde geç A atılır. Required/optional/editor-only referans, açık dynamic include, prefab/cook DAG ve izinli gecikmeli çevrim. Reimport kararlı ID, bake ara çıktı ve cook hedef formatı ayrı. Cache anahtarı source/dependency/tool/profile hash'leriyle oluşur.
- **Logic ve servisler.** Component kodu/graph ortak API. Başarılı state komutu o fazda, pre-physics istek o tick, post-physics fizik isteği sonraki tick, structural komut sonraki bariyerde. Hata/bütçede invocation tamponu bırakılır. Typed flow/behavior/animator registry ve saatler ayrı. UI safe area ve input consume, audio bus/scope ve local pause, level/session/player state, atomik tick save ve migration. Key/literal metin, Türkçe font ve temel dil desteği.
- **Build/host.** Hash'le doğrulanan snapshot ve capability/engine/schema/target/revision/hash/lisans/entry manifesti. Doğrulanmış final çıktı yayınlanır, iptal önceki geçerli çıktıyı korur. Eksik runner sonucu packaged-unverified. Native preload dar tipli API, sender/context/path ve decoder bütçeleri. Graph yalnız gameplay capability'leri. Signing secret seçilen güvenli host referansında, dosya/paket/log taraması G7/G8'de.

## Kabul testleri ve izlenebilirlik

AT numaraları sözleşme §23'e aittir. Aşağıdaki tablo test planıdır. Her çalışma kaydında requirement ve WP, command, fixture/revision, bağlı commit, target/toolchain, bağımsız beklenen ve gözlenen sonuç bulunur. GS-01–08 Game Setup alt planında aynı sonuçlara çapraz bağlanır.

| Test | Kapı ve gözlenecek kanıt |
| --- | --- |
| AT-001–003 | G0/G1. Core/scene import ve paket sınırı, null host lifecycle ve belgelenmiş baseline/ADR. |
| AT-004–006 | G1 ve G8. Scene/prefab kimliği, bozuk tip, kesintili kayıt, eski/yeni şema, korunmuş bilinmeyen payload. |
| AT-007–011 | G4 ve G7. Rename/reimport, cache kaynak ve hedef farkı, gerekli/dinamik closure, izinli/geçersiz çevrim, eşzamanlı lease/iptal, alan bazlı override ve tek FPS sahibi. |
| AT-012–016 | G1/G2. Tek loop ve safe teardown, Play/Stop authoring hash'i, 30/60/120 Hz tick eşliği, catch-up/press-release, blur/pause/cihaz ayrılması. |
| AT-017–022 | G2/G4. Yapısal bariyer, stale handle, parent/scale/keep-world, pose authority, sensor yaşam döngüsü, query ve backend capability. |
| AT-023–027 | G2/G3/G6. Alpha/sorting pixels, DPI/pick/letterbox, teleport ve pixel snap, animasyon event binding, session sonrası geç iş sonucu. |
| AT-028–030 | G5. Hatalı pin/çevrim/faz, loop bütçesi ve tanılama, code/graph ve editör/paket tick eşliği. |
| AT-031–034 | G4/G6. Menü/viewport/MCP command ve idempotency, Inspector scope ve readonly, multiselect/undo, prefab internal remap ve override. |
| AT-035–040 | G3/G6/G7. A/B load yarışı, katalog 100 level, save tick/slot kurtarma, pause ve scope ses, tile/collision ve Türkçe, aynı capability hatası editör ve build. |
| AT-041–045 | G1/G2/G7. Pinned snapshot ve atomic/retry build, temiz native/Web açılış, Android/iOS gerçek cihaz uygunluğu. |
| AT-046–050 | G5/G7/G8/G9. Host sınırı, lisans/secret envanteri, 100 döngü lease sayacı, p95/p99 ve referans ortamı, üç örnek ve eski fixture ile release. |

**Yeni kabul eşiği.** G0 editör baseline, G1 minimal runtime baseline. 100 hareketli sprite, 1.000 alpha sprite, 10.000 statik öğe, yoğun fizik, büyük tilemap, 100 geçiş ve 60 dk oturum. Her koşuda cihaz/OS/CPU/GPU, scene/revizyon, backend, çözünürlük/VSync, güç, ısınma/süre, p50/p95/p99, tick/dropped time, fizik/render zamanı, draw call ve lease/bellek. Önceki 20 Play/Stop veya Valley Gate tekil smoke sonuçları mevcut regresyon kanıtı olarak kullanılır. V1 kapanışı yeni eşikler ve tekrarlar üzerinden yapılır.

**Çalıştırma.** Game odaklı Vitest, native ProjectStore ve game/package Node testleri. Kod aşamasında npm test, npm run mcp:build, çalışan Next süreci kapalıyken npm run build. Masaüstü ve paket aşamalarında gerçek temiz profil, ekran/input/level/save ve kapanış smoke'u. Unity veya Unreal proje formatı uyumluluğu iddiası yoktur. Windows V1 runner ve toolchain kanıtı gerekir. Web destek profili normal statik sunucuda, macOS ARM64 development paketi imzalı final dağıtımdan ayrı doğrulanır. Android APK/iOS cihaz testi V1 uygunluk araştırması, AAB/Xcode dağıtımı V2. Linux uygun runner ile opsiyonel.

## Sonraki sürümler ve mevcut TODO'lar

- **V2 · 2.5D ve ileri 2D.** Gerçek izometrik camera/picking, depth/sorting, tile/lighting/particles, nested prefab, localization, native mobil dağıtım. V1 planar fizik ve AssetId/command/tick/authority sınırları korunur.
- **V3 · 3D.** Spatial world/camera/renderer/material capability, 3D physics, rig/animasyon, terrain, navigation, LOD/culling ve cook. [Setup GS-3D-01](../../../components/desktop/game/GameSetupDialog.tsx), [viewport GS-3D-02](../../../components/desktop/game/GameViewportSettings.tsx), [paket GS-3D-03–05](../export/browserPlayer.ts) TODO'ları [alt plandaki](../setup/README.md) ayrı kabul maddelerine bağlıdır.
- **V4 · Multiplayer.** Authority/ownership, sürümlü replication/snapshot/prediction, bağlantı kesilmesi ve başsız host, mod/eklenti yetkisi ve protokol testleri. XR, etkileşimli yayın ve dağıtık render kendi ürün ve donanım kapılarına bağlanır.

## Önceki A–F planının karşılığı

A Editör temeli ve Game Setup G1/G4/G6. B Oynanış, fizik, animasyon ve davranış G2/G3/G5. C küçük oyun, checkpoint ve paket G1'de teknik kanıt, G3'te minimum döngü, G7/G8'de hedef ve ürün kabulü. D sunum modülü/sekans/render ayrı üretim hattı, Game V1'e yalnız doğrulanmış 2D adaptörleri girer. E ileri 2D/3D üretim V2/V3, G4 asset/bake/cook temellerini kullanır. F ölçek/ağ/XR/yayın/dağıtık işler V1 sonrası, ölçüm ve kaynak sahipliği G0–G8'de başlar.
