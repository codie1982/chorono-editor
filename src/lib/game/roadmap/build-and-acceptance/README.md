# Game Build ve sürüm kabulü

[Ana geliştirme planı](../README.md), mimari sözleşme §18, §20–23 ve Game Setup Teknik Raporu s. 10, 13–14. Bu belge editörde bir çıktıyı hazırlama, hatayı giderme ve teslim doğrulama akışını ayrıntılandırır. G1'de küçük bir teknik sahne aynı kaynaktan editörde ve bağımsız pakette açılır. G6 editör kabulünden sonra G7 son kullanıcı paketleme deneyimini, G8–G9 örnek projeleri ve sürüm adayını kapsar.

## Mevcut yol ve ilk teslim

**Mevcut durum.** Game önizlemesindeki **Export Web Game…**, görüntülenen level'ın bağlı olduğu Game'i seçer. Paket kayıtlı giriş level'ını ve erişilen level, görsel, davranış ve ses kaynaklarını içerir. Alt dock'taki **Build Output** hazırlık, tamamlanma ve hata metnini gösterir. macOS ARM64 komut satırı paketi çıkarılmış Web içeriğini doğrular ve yerel kullanım için ad hoc imzalı uygulama üretir. [Editör eylemi](../../../../app/page.tsx#L2055) · [Build Output](../../../../components/desktop/game/GameOutputPanels.tsx) · [Web paketi](../../export/GameWebPackage.ts) · [macOS paket yolu](../../../../../packages/desktop/game/README.md)

### G1 · Aynı kaydedilmiş sahneyi iki ortamda aç

1. Kullanıcı mevcut Project içinde **Game > New Game… > Blank 2D** ile minimum dünyayı oluşturur. Ortografik kamerayı ve bir görsel kaynağı ekler. Görsel nesnesini normal editör kontrolleriyle seçer, taşır ve **Undo** ile geri alır. Teknik sahneye hareket doğrulaması için gereken en küçük action ve nesne eklenir.
2. Kullanıcı Project'i kaydeder, yeniden açar ve Inspector'da aynı varlık referansını görür. Blank 2D'nin oyuncusuz ve spawn'sız açılışı kendi kabul senaryosudur. Kullanıcı hareketi, bunu gerektiren teknik sahnede doğrular.
3. **Play Game** seçilen Game'in kayıtlı girişini başlatır. Kullanıcı görünür kamerayı, görseli, girdiyi ve başlangıç durumunu kaydeder. **Stop** sonrası kaydedilmiş proje revizyonu ve Undo geçmişi beklenen yerde kalır.
4. G1 kabulünde mevcut **Export Web Game…** ve `npm run desktop:build:game -- <çıkarılmış-paket> <çıktı-klasörü>` kullanılır. Aynı kaydedilmiş Game ve sahne revizyonu pakete girer. Editör kapalıyken temiz macOS ARM64 profilinde oyun açılır. Test aynı giriş, varlık bağlantısı ve eylem dizisini iki ortamda karşılaştırır.
5. Kabul kaydı sahne/varlık kimlikleri, kaynak ve paket hash'leri, görünür açılış, teknik ortam ve kullanılan komutu içerir. Önceki Web paketi ve macOS smoke kayıtları tekrar kullanılacak başlangıç kanıtıdır. Aynı kaydedilmiş sahne karşılaştırması G1 kapanışıdır. **AT-001/002/004–006/012/013/024/043.**

G1 ekranında **Export Web Game…** ve **Build Output** yeterlidir. İlk profile yönelik dosya ve runner hazırlığı mevcut komutlarla doğrulanır. Platform seçimi, daha geniş profil arayüzü ve sonuç listesi G6–G7'de aynı yolu büyütür.

### G5 · Visual Code modülü ve paket doğrulaması

**Cook/Compile**, kaydedilmiş Behavior Graph kaynaklarını TypeScript derleyiciyle sürümlü IR'ye çevirir. Paket, editör Play'in kullandığı C++/WASM modülünü ve aynı başlatma sınırını kullanır. Manifest kaydı graph kaynak revizyonu, derleyici ve IR sürümü, node registry sürümü, ABI, runtime ve sabit araç zinciri sürümü ile modül hash'ini taşır. Mevcut dört dosyalı paketler eski manifest sürümünün doğrulama yoluyla açılır. [Visual Code çalışma sözleşmesi](../play-and-logic/README.md#4-visual-code-ve-behavior-graph--g5)

**Kabul.** AT-030/040/041/043/044/046. Aynı graph ve 600 tick girdisiyle editör, web alt dizini ve temiz macOS ARM64 kabuğunda modül hash'i, event sırası ve durum eşleşir. Eksik veya bozuk WASM, uyumsuz ABI/IR ya da desteklenmeyen graph yeteneği ilgili tanıyla başlatmayı durdurur. Build Output graph'a veya paket doğrulamasına odaklanır. Önceki doğrulanmış çıktı erişilebilir kalır.

### G6/G7 · Oyun içeriğinin hedefte kabulü

Validate ve Cook, seçili Game ile erişilen Input profilini, UI Screen ve 2D kompozisyon bağlarını, Animation Controller kliplerini, gerekli sesleri ve Mixer varsayılanlarını kaynak revizyonlarıyla çözer. 2D açılış ve sonraki sunum tesliminde tipli Scene Sequence başvuruları, ilgili Game Flow veya Behavior kaynağından erişilir. Eksik veya uyumsuz varlık, Play ve Build'de aynı kaynak konumuyla raporlanır. [Kaynak aktarımı](../content-and-scene/README.md#2d-sahneyi-bağla-veya-aktar--g1g4) · [UI ve Mixer kabulü](../play-and-logic/README.md#6-ui-ses-ve-tilemap--g3g6)

- **Kayıtlı eşlik.** Aynı kaynakla editör, statik Web ve temiz macOS ARM64 profillerinde kayıtlı menü, 2D giriş, Input remap, state geçişi, Trigger olay sırası ve bus düzeyi doğrulanır. Olay sırası için aynı 600 tick girdisi kullanılır. Görsel için kaynak revizyonu, ekran oranı ve gerçek kare kaydedilir.
- **Fiziksel cihaz.** Masaüstünde gerçek klavye ve gamepad, Android Web'de gerçek dokunmatik Start, Move ve Interact denenir. Ekran profili, tarayıcı, cihaz ve kullanılan eşleme paket hash'iyle kaydedilir. Game Preview cihaz seçicisi uyumluluk provasına yardımcı olur ve fiziksel cihaz kanıtı ayrıca tutulur.
- **Ses ve yaşam döngüsü.** Temiz Web profili ilk kullanıcı etkileşiminden sonra gerçek ses üretir. Mixer kabulündeki −6 dB ölçümü paket çıkışından alınır. Level geçişi ve Stop sonrası voice/lease sonuçları, çalışan Session müziği ve sahneye ait kaynakların serbest kalması gözlenir.
- **2D kamera çerçevesi.** 16:9 yatay, 9:16 dikey ve 1:1 kare kayıtlı tasarımlar, editör Scene çerçevesi ve hedef paketin ilk oyun karesinde aynı oranı verir. Aynı yatay tasarım dikey cihazda Fit ile açıldığında boş şerit, oyun girişinden ayrılır. Rapor, tasarım ve cihaz ölçüsünü, ölçekleme politikasını, Camera2D kimliğini ve gözlenen sınırları kaydeder. [2D kompozisyon kabulü](../content-and-scene/README.md#2d-oyun-kompozisyonu-ve-kamera-çerçevesi--g1g6)
- **Kadraj dışı düzenleme ve oyun çıktısı.** Aynı bölümde başlangıç kadrajı dışındaki bir varlığı Scene'de seçip taşı ve Undo ile geri al. Kamera, ışık ve emitter simgelerini açıp kapat. Game Preview ve hedef pakette oyuncuyu başlangıç kadrajının dışındaki yol işaretine kadar yürüt. Kamera oyuncuyu izler ve bölüm sonunda durur. Ekran HUD'ı kamera hareketinde kendi anchor'ında kalır. HUD bağları ve sonraki dünya izdüşümü/kamera çıktısı geliştirmeleri [HUD kabul planıyla](../play-and-logic/README.md#hud-genel-teknik-sözleşmesi) doğrulanır. Kamera çerçevesi, düzenleme simgeleri, collider çizgileri ve dönüşüm tutamaçları oyun karesinde görünmez. G6'da seçilen iki particle ve 2D ışık karesi aynı kaynakla hedefte karşılaştırılır.

**G6/G7 · Uçtan uca bağlı kapı.** G6 kabulünde tasarımcı gerçek editörde **Blank 2D** ile başlar. Kütüphaneden aynı Nesne Tanımı'na bağlı iki kapı yerleştirir. Kaynağın collider reçetesini Collision Editor'da önizler ve çerçeve şekillerinin geçit boşluğunu açık bıraktığını görür. Actor'a **Bileşen Ekle > Trigger** ile sensör ekler ve kapı davranışına bağlar. **Play / Step** ile tek açılma olayını, kanadın yerel dönüşünü ve kapalı/açık durumda oyuncunun geçiş sonucunu kaydeder. Bir yerel ayarı düzenleyip Undo ile geri alır, Save ve yeniden açma sonrası iki Actor'ın ayrı kimliklerini, ortak kaynak bağını, collider ve Trigger ayarlarını ve seçili yerel farkı doğrular. [Kapı editör senaryosu](../spatial-authoring/README.md#kapı--editör-kabul-senaryosu)

G7'de aynı kaydedilmiş proje revizyonundan üretilen statik Web ve macOS ARM64 çıktıları temiz ortamda editörden bağımsız açılır. Aynı 600 tick girdi kaydıyla kaynak ve Actor kimlikleri, açılma olayının sırası ve tick'i, kanat açısı ve geçidin kapalı/açık sonucu editör kaydıyla eşleşir. Build Output ve kabul kaydı, kaynak revizyonunu, paket hash'ini ve hedefe ait gözlemi taşır. **AT-004/006/020–022/030–034/040–044.**

## Build ekranı ve komutları

**Planlanan girişler.** **Build > Build Profiles…**, **Validate Game**, **Build Game…**, **Build Output** ve **Open Output Folder**. Game Settings içindeki **Platforms** ve **Build & Packaging** aynı profil kaydını düzenler. **Validate Game** ve **Build Game…** aynı doğrulayıcıyı çağırır. Alt dock mevcut **Build Output** sekmesini, bildirimler kısa sonucu kullanır. Komutlar aktif Game kimliğiyle çalışır.

### Build Profiles

| Kontrol | Kullanıcı ne görür ve neyi değiştirir |
| --- | --- |
| **Target** | Web, macOS ARM64 ve Windows hedef kartları. Hedef mimarisi ve durum metni görünür. Hedefte runner veya araç zinciri eksikse kart, nedeni ve ilgili ayarı gösterir. Birden çok doğrulanmış hedef arasından kullanıcı açıkça seçim yapar. |
| **Profile** | **Debug**, **Development**, **Release**. İlk yerel denemede Development kullanılır. Sembol, tanılama ve kaynak haritası seçenekleri seçili profil kurallarına bağlıdır. Etkili ayarın hangi kapsamdan geldiği görünür. |
| **Entry** | Kayıtlı giriş akışı ve ilk level salt okunur özettir. **Open Game Settings** ilgili ayar alanını açar. G1'de giriş level'ı, Flow tesliminden sonra EntryFlow ve çözülen ilk level gösterilir. |
| **Output** | Gerçek klasör yolu ve **Choose Folder…**. Klasör seçimi iptal edilirse önceki tercih korunur. Geçersiz, erişilemeyen veya kaynakla çakışan konum için düzeltme mesajı verilir. Makineye özel son konumu workspace hatırlar. |
| **Signing** | Hedefe uygun kimlik veya güvenli araç zinciri referansı. Yerel development ve dağıtım durumu ayrı görünür. Kullanıcı eksik yetkiyi tanı kartından görür. |
| **Apply / Save / Cancel** | Mevcut Game ayarı transaction'ı kullanılır. Apply bir Undo adımıdır. Save mevcut Project kaydını kullanır. Cancel taslağı bırakır ve odağı açan kontrole döndürür. Etkin Build işi başladığı revizyonla sürer. |

Hedef durumu iki veri üzerinden gösterilir. Hedefin ürün capability kaydı hangi özelliğin doğrulandığını belirtir. O anki makinenin araç zinciri ve izin durumu kullanıcıya kendi Build işleminin başlayıp başlayabileceğini söyler. Örneğin Windows hedefi tanımlı olsa bile runner eksikliği o makinede **Build Game** eylemini bloke eder. Hedef değişince eski tanı sonucu bayatlar ve yeni bağlam doğrulanır.

### Validate Game

1. Kullanıcı açık Game, hedef, profil ve kaynak revizyonunu özet satırında görür. **Validate Game** uygulanmış editör durumunu okur ve disk yazmaz. Kaydedilmemiş değişiklikler özette **Unsaved changes** olarak görünür. Game Settings'te henüz uygulanmamış taslak, o pencerenin Apply veya Cancel işlemine aittir.
2. Doğrulayıcı önce Game ve şemaları, giriş akışını, kamera ve level başvurularını inceler. Ardından required/optional/editor-only varlık sınıflarını, açık dynamic include listelerini, prefab/cook çevrimlerini ve hedef capability'lerini çözer. Seçili hedefin araç zinciri, çıkış klasörü ve gerekli imza koşulları kontrol edilir.
3. **Build Output** başlığında **Ready**, **Warnings** veya **Blocked** ve engel sayısı görünür. Her satırda aşama, önem, kısa neden ve düzeltme eylemi bulunur. **Open Source** Game Settings alanına, aktif level kaydına, Graph düğümüne veya Content Library varlığına gider. Hedef kontrole klavye odağı taşınır. Eksik kaynak durumunda varlık sahibinin **Relink…** akışı kullanılır. Seçim ve düzeltme Project komutuna aittir.
4. Kullanıcı bir engeli giderip **Validate Game** çalıştırır. Tanı listesi aynı revizyon, hedef ve profil özetiyle yenilenir. Doğrulanmış uyumlu dönüşüm uyarı olarak görünür. Gerekli asset veya desteklenmeyen etki **Blocked** durumudur.
5. Başarılı doğrulama, paket snapshot'ının üretim öncesi özetini gösterir. Profil, giriş ve çıktı konumu yer alır. **Build Game…** kendi job başlangıcında geçerli bağlamı tekrar doğrular.

### Build Game ve Build Output

**Build Game…** seçili Game, hedef, profil, kaynak revizyonu, giriş ve çıktı klasörünü kısa bir özetle açar. Birincil eylem **Build**, çıkış **Cancel**. Kaydedilmemiş değişiklik varsa kullanıcı **Save and Build** veya **Build Current Revision** seçer. İlk eylem mevcut Project kaydını, ikincisi uygulanmış editör durumunun sabit snapshot'ını kullanır. Kayıt çakışırsa Build bekler ve kullanıcı Project'in açma ya da kopya kaydetme akışına döner. Erişilebilir açıklama eylemin neden pasif olduğunu söyler. Paket sırasında panel veya doküman sekmesi değişebilir. Çıktı ilgili Game ve kaynak revizyonuyla görünür.

| Kullanıcının gördüğü durum | Eylem ve iş sahibi |
| --- | --- |
| **Ready to build** | Hazır Game, hedef, profil, giriş, revizyon ve çıktı yolu görünür. Kullanıcı **Build** ile başlatır. |
| **Validating / Resolving** | Sırasıyla şema, araç zinciri ve hedef kontrolü ile erişilen kaynak taraması. Esas neden görünür. **Cancel Build** kontrollü iptal ister. |
| **Cooking / Staging** | Cache hit veya üretilen içerik sayısı biliniyorsa sayı verilir. Belirsiz aşamada aşama adı ve tamamlanan iş kullanılır. Geçici çıktı job sahibindedir. |
| **Packaging / Signing / Verifying** | Kullanıcı yerel paket, varsa dağıtım imzası ve hedefte açılış adımlarını görür. Mevcut son doğrulanmış çıktı görünür kalır. Commit tamamlanınca iptal kontrolünün yerini sonuç alır. |
| **Cancelled** | Hangi aşamada durduğu görünür. Son sağlam çıktı erişilebilir. **Build Again** güncel revizyonu ve profili doğrular. |
| **Blocked / Failed** | Blocked önkoşulu, Failed başlamış aşamayı gösterir. En üstte ilk düzeltilebilir engel, altında ilişkili tanılar bulunur. **Open Source**, **Choose Folder…** veya **Retry** yalnız uygun durumda görünür. |
| **Packaged · Unverified** | Paket kimliği ve beklenen doğrulama nedeni görünür. **Open Output Folder** inceleme için kullanılabilir. **Verify Output** hedef runner hazırken aynı paket hash'ini tekrar kullanır. |
| **Verified** | Çıktı adı, hedef, profil, revizyon, son smoke zamanı ve yol görünür. **Open Output Folder** ve **Copy Diagnostic Summary** çalışır. Yayın yetkisi bu durumdan ayrı ele alınır. |

**Snapshot ve geri dönüş.** Başlatma, mevcut Project sahibinden seçilen kaynak revizyonunu, Game kimliğini, etkili ayarları, giriş akışını, level/katalog dahil etme listesini, geçişli asset revizyon/hash kümesini, runtime/toolchain sürümünü ve seçili hedef/profili alır. Kaynak okuma lease'i iş boyunca tutulur. Kullanıcının iş sırasında yaptığı yeni düzenleme sonraki derlemeye aittir. Kaynak açısından Build ve Validate salt okunurdur. Apply ile yapılan profil ve ayar değişikliği kendi Undo kaydını taşır.

**Staging ve yayınlanabilir sonuç.** Mevcut Web paketi ve macOS staging altyapısı genişletilir. Aynı girdiler için içerik hash'leri sabitlenir. İmza ve zaman damgası ayrı izlenir. Aşamalar Validate, Resolve, Cook/Compile, Stage, Package/Sign ve Verify sırasını izler. İptal, disk dolması, erişim kaybı veya geç kalan job sonucu son doğrulanmış çıktıyı korur. Geçici iş kaynakları serbest bırakılır. Aynı isteğin tekrar iletilmesi tek build kaydına döner. UI sonucun Game, revizyon ve job kimliğini doğrular. **AT-008/009/010/040–044.**

### Publish

**Publish…** G9'da ayrı kullanıcı eylemidir. Hedef ve kanal, doğrulanmış build kimliği ve sürüm, aktarılacak içerik ve gerekli yetki açıkça gösterilir. Kullanıcı gönderimi ayrıca onaylar. Kullanıcı iptal ederse paket yerel olarak kullanılabilir. Yetki veya imza engelinde **Build Output** doğrulanmış yerel paketi ve yayın engelini ayrı durumlarla gösterir. Dağıtım kanalı onayı G9'un ayrı kabulüdür. **AT-043/044/047/050.**

## Hedef, izin ve destek sınırı

| Hedef | Kullanıcıya gösterilecek durum ve doğrulama |
| --- | --- |
| **Web · V1** | Mevcut ZIP ve statik HTTP alt dizin akışı G1 başlangıcıdır. Desteklenen tarayıcılar temiz oturumda giriş akışı, görüntü oranı, input, audio ve save davranışıyla doğrulanır. Gerekli depolama ve tarayıcı izni uygun bağlamda değerlendirilir. Depolama reddinde oyun, kaydın kullanılamadığını ve tekrar deneme yolunu gösterir. **AT-040/041/042/044.** |
| **macOS ARM64 · V1** | Yerel .app araç zinciri mevcut. G1'de temiz profilde açılma, G7'de hedefe uygun imza/notarization, dağıtım paketi ve gerçek cihaz açılışı. Yerel ad hoc sonucu **Local Development** olarak görünür. Intel mimarisi ayrı capability ve runner kanıtı gerektirir. **AT-043/046/047.** |
| **Windows · V1** | Gerçek runner ve araç zinciri doğrulaması açık iştir. UI eksik mimari/runner koşulunu gösterir. Build, ağsız temiz hedefte giriş, çalışma, oyun kaydı ve yeniden açma ile doğrulanır. İmzalama durumu profil özetinde görünür. **AT-040/043/046/047.** |
| **Android / iOS · V2 dağıtımı** | V1'de gerçek cihaz uygunluk kaydı. Mobil dağıtım hedefi V2 kabulüne bağlıdır. APK, AAB ve Xcode çıktısı kendi hedef koşulları ve kullanıcı onayıyla ele alınır. **AT-045.** |
| **2.5D, 3D ve Multiplayer** | V2 2.5D, V3 3D, V4 Multiplayer build alanları capability kaydında yer alır. İlgili profilde editör, runtime ve paket kanıtı hazırlanınca hedef seçenekleri açılır. V2 ayrı depth/picking, V3 spatial asset closure/GPU/fizik ve V4 host/protokol kabulünü taşır. Linux hedefi de çalışan runner kanıtıyla açılır. |

OS klasör seçicisi iptal ve izin reddini ayrı bildirir. UI önerilen düzeltmeye veya kaynağa gider. İmzalama bilgisi yalnız güvenli host referansıyla alınır. Proje, manifest ve kullanıcıya sunulan tanılama özeti sır veya erişim belirteci içermez. Paket doğrulaması temiz bir çalışma alanında kaynak proje ve editör servislerinden bağımsız yürür. Oyuncu kayıtları Game kimliği ve hedef storage sahibine göre ayrılır. **AT-001/041–047.**

## Erişilebilirlik ve sürüm kanıtı

- **Masaüstü yerleşimi.** 1440×900 ve 1280×800 boyutlarında profil alanları, çıktı özeti ve düzenlenebilir alanlar görünür. 820×560 ve %200 yakınlaştırmada alanlar tek sütuna iner. Kaydırılabilir içerik ve işlem bölgesi, klavye odağını örtemez. **Validate**, **Build**, **Cancel** ve **Open Output Folder** erişilebilir kalır. Log satırı gerektiğinde sarılır. Dosya yolları tam metin olarak kopyalanabilir.
- **Klavye.** Menüden Build Profiles, hedef ve profil seçimi, Apply, Validate, hata satırı ve Open Source, ardından Build ve Cancel yolu uçtan uca tamamlanır. Odak, açılan iletişim kutusunun ilk ilgili kontrolüne geçer. Esc kapanan iletişim kutusunun açan kontrolüne döner. Enter yalnız odaktaki eylemi çalıştırır. Durumlar metin ve erişilebilir durum bildirimi taşır. Renk, önem için ek bilgi sağlar.
- **Anlamlı bildirim.** Devam eden işte aşama değişikliği, iptal ve terminal sonuç duyurulur. Yüzde bilinmiyorsa aşama adı gösterilir. Log akışı odağı ele geçirmez. Açılan tanı kaynağından Build Output'a dönüldüğünde seçili job ve satır geri gelir. Kopya tanı özeti, gizli ve makineye özel alanları ayıklar.
- **G8 · Sürüm adayı.** G6 editör kabulünden sonra sözleşmedeki üç örnek ürün dosyası normal editör yolu ile kurulur. G8 kabulünde eski proje/kayıt fixture'ı, 100 Play/Stop, 100 load/unload, 60 dk oturum ve hedefteki final smoke çalıştırılır. Cache ve dağıtım adımı aynı artifact hash'le eşleşir. Kaynak sayaçları ve süreleri raporlanır. **AT-006/041–050.**
- **G9 · Temiz cihaz provası.** Hedef cihazda taslaklar, paketleme cache'i ve çalışma profili hazırlanmadan rehber denenir. Kullanıcı projeyi açar, doğru hedefi seçer, doğrular, build eder, çıktı klasörünü açar ve paketi başlatır. Sürüm notları, format/API değişimi, eski proje uyumluluğu, lisans envanteri ve hedefe ait destek durumu yayıma hazır dosyalara bağlanır. **AT-043, AT-044, AT-047, AT-050.**

### Her kabul koşusunda tutulacak kanıt

- Requirement ve AT kimliği, beklenen gözlenebilir sonuç, test adımları, gerçek gözlem ve başarısızlıkta ilk tanı.
- Dal ve commit, Project/Game/level kimliği, kaynak ve asset revizyon seti, şema/runtime, hedef, profil, araç zinciri, artifact hash'i ve kök giriş.
- Hedef cihaz, OS/mimari, tarayıcı profili, konuya göre pencere ve ölçek, input aygıtı, başlangıç verisi ve kaynak sayaçları.
- Gerçek çıktı veya log bağlantısı. Ekran görüntüsü işlem sırasını ve durumu, manifest ve hash içerik eşliğini, gerçek açılış paketin çalıştığını kanıtlar.
- Benchmark için sahne revizyonu, backend, çözünürlük/VSync, CPU/GPU, güç, ısınma ve süre, p50/p95/p99, fixed tick gecikmesi ve dropped time, draw call, lease/bellek. Eşikler G0/G1 kararına bağlanır. **AT-003/049.**

**Uygulama sırası.** Önce aynı kaynakla G1 kanıtı. Sonra G6'da gerçek ayar, hedef ve ön doğrulama UI'ı. G7'de mevcut exporter'a staged job, iptal, manifest ve aynı tanı kaynağı. Ardından doğrulanmış hedef runner'ları, G8 tekrarlı kabul ve G9 temiz cihaz prova. Dağıtım ve örnek ürün içeriği editör teslimlerinin ardından gelir.
