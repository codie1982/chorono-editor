# Game Setup 2D uygulama planı

Dayanak: Chorono Game Setup Teknik Raporu v1.0, s. 2–14 ve Game Geliştirme Mimari Sözleşmesi v1.0, §6 ve §21. Bu alt plan alan ve şablon ayrıntılarını taşır. Uygulama bağımlılığı, kapsam, kapılar ve test izlenebilirliği için [ana geliştirme planı](../roadmap/README.md) kullanılır.

## Uygulama sırası

Öncelik editör. G0/WP-01'deki fark ve ölçüm kaydıyla başla. G1'de WP-04/05 ile minimum Setup, doğrulama ve Undo/kaydet/aç iş akışını tamamla. Aynı küçük sahne teknik kabul için bağımsız pakette açılır. G4/WP-08/09 ayar kapsamları, Startup/Camera, Input/Physics/Audio, varlık seçiciler ve ortak komutları genişletir. G6 şablon ve Game editörü kabulüdür. G7 paketleme ürünleştirme, G8/G9 örnek projeler ve yayın adayı kapsamıdır.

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

## İlk artışın kabul kaydı

| Rapor | Fixture ve bağımsız beklenen | Gözlenen |
| --- | --- | --- |
| GS-03, giriş bölümü | Editor Startup Bridge, Runtime Entry Courtyard. Paket kayıtlı Game ID'sinden Courtyard ile başlamalı. | Web ve macOS ARM64 player Courtyard ile açıldı. Bridge geçişi ve checkpoint dönüşü çalıştı. |
| GS-04, tasarım ve ölçekleme | 120 × 240 Integer tasarım, 1050 × 750 tarayıcı. İki tam ölçek ve 240 CSS piksel aktif oyun genişliği. | Web canvas piksel taraması 240 CSS piksel genişliği ve iki renkli çerçeve sınırını doğruladı. macOS ARM64 player aynı profil ve iki bölgeyi çizdi. |
| GS-04, dönüşüm | Fit, Fill, Stretch, Integer ve 2.5D editör noktaları için analitik örnekler. | Ortak dönüşüm, viewport geometri testleri ve TypeScript geçti. |

Bu kayıt giriş ve ekran bağlantısının ilk artışına aittir. Kalan GS maddeleri, yukarıdaki fazların tamamlanmasıyla ayrı kabul edilir.
