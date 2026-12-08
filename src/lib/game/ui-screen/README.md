# Game UI Screen

Game UI Screen belgeleri HUD, Main Menu, Loading, Pause ve Result arayüzlerinin bağımsız yazarlık kaynağıdır. Content Library üzerinden oluşturulan bir belge boş başlar. Metin ve şekil katmanlarına proje içinde kararlı kimlikler atanır. Game proje geçmişi belge ve klasör konumunu aynı düzenleme adımında saklar.

## Kaynak ve yerleşim

`GameProjectSourceV1.uiScreens` isteğe bağlıdır. Her belge kendi tasarım çözünürlüğünü ve kenar paylarını taşır. Yeni ekran, oluşturma anındaki Game ekran ayarlarının kopyasını alır. Cihaz önizlemesi geçicidir. Fit, Fill, Stretch ve Integer dönüşümleri Game ekran dönüşümüyle aynıdır.

Ölçüler tasarım pikselidir ve dizi sırası arkadan öne çizim sırasını belirler. Sol ve üst anchor için pozitif ofset içeri doğru gider. Sağ ve alt anchor için pozitif ofset kenardan içeri doğru gider. Merkez anchor için pozitif ofset sağa veya aşağıya gider. Güvenli alan, ilgili katmanın anchor bölgesidir ve katman ölçülerini değiştirmez. Fill kırpmasında anchor bölgesi cihazda görünen tasarım alanına göre hesaplanır.

İlk yazarlık yolu `createGameUiScreen(id, name, role, display)`, `createGameUiScreenElement(id, kind)` ve `putGameUiScreenElement(screen, element)` ile belgeyi hazırlar. `putGameUiScreen(project, screen, folder)` aynı Game kaynak işlemi içinde belgeyi ve konumunu kaydeder. `resolveGameUiScreenLayout(screen, device)` kaynak verisini değiştirmeden tasarım pikseli cinsinden katman sınırlarını ve cihaz dönüşümünü döndürür.

## HUD ve veri bağları

HUD tasarımı ve yeni geliştirmeler [Chorono HUD Genel Teknik Sözleşmesi](../../../../docs/tr/references/Chorono_HUD_Genel_Sozlesmesi.pdf) ile [Game planındaki aşama ve kabul ölçütlerine](../roadmap/play-and-logic/README.md#hud-genel-teknik-sözleşmesi) göre ilerler.

### Motion Game Interface

1. **2D Graphics → Parameters → Game Interface** altında Number, Boolean veya Text parametresini yayınla. Event Input için bir Timeline segmenti veya isimli State Machine geçişi seç. Command Output için erişilebilir ad ve kompozisyon pikseli cinsinden hit alanı ver.
2. Content Library'den kompozisyonu bağla. Tam kompozisyon için **Game Settings → Gameplay → HUD screen** yolunu veya bir HUD UI Screen'de **Add 2D Source → Inspector** yolunu kullan. **Game Data Bindings**, aynı tipte Game Data alanını yayınlanan Motion parametresine bağlar. **Motion Game Interface**, olayın ve komutun yönünü seçer.
3. Visual Code'da **Set Game Data** ile değeri, **Send HUD Event** ile bildirimi üret. Inspector'da olay kaynağı olarak Visual Code ya da seçili Game Data değişikliği kullanılabilir. Bir komut çıkışı doğrudan **Pause Game** isteyebilir veya yerel Player'ın **On HUD Command** girişine gidebilir. **Match HUD Command** aynı graph'ta farklı çıkışlara farklı işlem verir.

Olaylar başarılı Game çağrısı sonunda yayımlanır. Son tamamlanmış tick'in değerleri, Motion segmenti veya State Machine'e gönderilen olaylardan önce uygulanır. Her yerleştirme kendi oynatıcısını taşır. Komut bölgeleri görselle aynı ekran dönüşümü ve kırpma hesabını kullanır. Görsel ve animasyon kaynağı 2D Motion belgesinde kalır. Alan kimliğini koruyan ad değişikliği Game bağını korur. Eksik veya türü değişmiş bağlı port Play ve Build'de kaynak konumuyla tanılanır.

### Level HUD ve canlı kaynak yenileme

- **Level → Inspector → Level HUD** altında HUD rolündeki bir UI Screen'i ata. **Use Game default**, Game Settings'teki tam kompozisyon, UI Screen veya yerleşik HUD seçimini kullanır. Play, Start, geçiş, Retry ve Continue, girilen Level'ın HUD'ını seçer. Player 28 paketi erişilebilir Level'ların HUD belgelerini ve kullandıkları kaynakları taşır.
- Editör Play sırasında **Edit HUD Source** ile bağlı kompozisyonu 2D Motion'da aç. Game'e dönünce kabul edilen kaynak görünür ve oturum aynı dünya/tick akışından devam eder. Yenileme, yalnız etkin HUD'ın bağlı Motion kaynaklarını son kaydedilmiş editör komutundan alır. Değer bağları son tamamlanmış tick'i örnekler, komut alanı yeni kaynağa göre hesaplanır ve önceden tüketilmiş olaylar yeni oynatıcıya verilmez. Yeni Motion oynatıcısı kaynak sürümüyle kurulur.
- Eksik veya değişmiş tipte bağlı port ile uyumsuz/çok büyük görsel kaynak, ilgili HUD kaynak konumuyla bildirilir. Çalışan son geçerli sürüm ve bağları elde kalır. Kaynağı düzeltmek veya Undo, aynı doğrulama yolundan uygun sürümü uygular.

**Game Data.** **Game Settings → Game Data** içinde Number veya Boolean alanını ve başlangıç değerini oluştur. Visual Code’da **Game Data → Set Game Data** düğümünü bir Game olayına bağla. Sayı için **Set value** ve **Add amount**, Boolean için **New value** kullan. 2D Motion’da parametreyi oluşturup görsel özelliğe bağla. Kompozisyonu Content Library’de **Import to Game** ile ekle. **Gameplay → HUD screen** içindeki kompozisyona veya bir HUD UI Screen’in **Add 2D Source** katmanına **Game Data Bindings** ile aynı tipteki parametreyi bağla. Ayrı 2D parametreleri farklı oyun alanlarından besleyebilirsin.

Alan şeması Game Settings’te, bağ ise HUD örneğinde saklanır. `GameDataState` başarılı graph çağrısının yazılarını birlikte yayımlar. `GameFrame.data` son tamamlanmış tick’in değişmez snapshot’ıdır. Play, Web ve macOS Player 26 aynı snapshot’ı 2D oynatma sırasında kaynak parametrelerine uygular. Örneğin Visual Code `Charge` alanına 15 ekleyince HUD sonraki sunumda yeni değeri kullanır. Bölüm geçişinde snapshot taşınır. Yeni oyun, Retry ve checkpoint’ten açılış Game Data varsayılanlarıyla başlar. Play/Stop kaynak varsayılanını, 2D belgeyi ve Undo geçmişini korur. Eksik alan ve eşleşmeyen tip Play ve Build’de ilgili HUD kaynağıyla raporlanır.

**6 Aralık 2026 kabulü.** `editor-game-data-hud` testi, Content Library’den kompozisyonu bağladı ve editör kontrollerinden `Charge` alanını 0,85 ile oluşturdu. Visual Code, sensör girişinde 0,15 ekledi. Bağlı 2D opaklık parametresinin beklenen RGBA değeri `[181, 71, 143, 255]` değerinden `[209, 77, 158, 255]` değerine geçti. Editör Play, statik Chromium ve aynı Player 26 ZIP’ini açan bağımsız macOS ARM64 oyunu iki ölçümde eşleşti. Ayar Undo/Redo, taşınabilir yeniden açma ve Play sonrası kaynak geçmişi doğrulandı. Yerel kayıt `build/desktop/game-qa/game-data-hud-nYulnx/evidence.json`.

**2D Motion Graphics HUD.** HUD kompozisyonunu 2D Graphics’te tasarla ve Project’e kaydet. **Game Settings → Gameplay → HUD screen → 2D Motion Graphics** altından özgün kompozisyonu seç. Game ayarı `hudComposition.compositionId` alanında 2D belge kimliğini tutar. İsteğe bağlı **HUD health parameter**, tamamlanmış tick’in `player.health.ratio` değerini kaynakta seçtiğin sayısal parametreye verir. **Open 2D Source** aynı 2D belgeyi açar. Oyun tasarımı kompozisyonun çözünürlüğünü kullanır ve Game’in ölçekleme politikasını uygular. Game UI belgesi veya kaynak katmanı kopyası oluşmaz. Play ile paket kaynak revizyonunu sabitler ve Player 15 aynı kompozisyonu ekran koordinatında çizer.

Game Settings seçili ekranı kararlı kimliğiyle `hudScreenId` alanında saklar. Seçili belge HUD rolünde olmalıdır. Bu ekran kaydedilmiş Health HUD v1 bileşeninden önce gelir. Bağ kaldırıldığında Game'in kayıtlı Health HUD ayarları kullanılabilir.

Metin katmanının `textBinding` alanı `player.health` puanını gösterir. Şeklin `fillBinding` alanı `player.health.ratio` değerine göre tam yerleşim alanını sol kenardan kırpar. Örneğin 200 px genişlik ve 85 sağlık, anchor'ı sabit tutup 170 px dolum gösterir. Kontrollü oyuncusu olmayan Level'da metin ve şekil, yazarlık değerlerini kullanır. Sıfır sağlık metinde 0 ve dolumda sıfır uzunluk üretir.

`createGameUiScreenElement(id, 'composition', compositionId)` mevcut 2D kaynağa bağlantı kurar. `parameterBinding` isteğe bağlı olarak sağlık oranını kararlı parametre kimliğine gönderir. Hedefin sayısal, sonlu varsayılanlı ve kaynakta benzersiz olması gerekir. Kaynağın varsayılan değerleri ve zaman çizelgesi 2D belgesinde kalır. `resolveGameUiScreenForRun` kayıtlı Game seçimini ve 2D bağlantıları hazırlanan kaynaklarla doğrular. Eksik ekran, rol, kaynak ve parametre sorunları kaynak kimlikleriyle bildirilir.

Oyun verisini tamamlanmış tick'ten `sampleGameUiScreenValues` okur. Tasarımcı önizlemesi aynı tipli hesaplamayı `sampleGameUiScreenHealth` üzerinden geçici değerle kullanır.

**Kullanım.** Content Library'de HUD rolünde bir UI Screen oluştur. Metin ve şekil ekle, Inspector'da **Data** bölümünden sağlık ve sağlık oranını bağla. **Add 2D Source**, aynı projedeki kompozisyonu kendi katmanı olarak ekler. Sayısal parametreyi seç ve **Open 2D Source** ile 2D belgesine dön. Game Settings'in **Gameplay** bölümünde ekranı HUD olarak ata. Ekran seçimi, katmanlar ve bağlar proje geçmişiyle kaydolur.

Play açıldığında Game seçimi ve kaynakları sabitlenir. Editör ve Player 12, `GameUiScreenPainter` ile aynı tasarım-pikseli yerleşimini kamera çiziminden sonra cihaza uygular. Bağlı 2D katmanlar ortak zaman çizelgesi ve özellik değerlendirmesini kullanır. Sağlık değeri değiştiğinde yalnız o katmanın çizim örneğine parametre verilir. Medya hazır olduğunda mevcut örnek yeniden çizilir ve Game tick'i ilerlemez. Stop, ekranın kaynak tutamaçlarını bırakır. Paket yalnız Game Settings'te atanmış ekranı ve onun ihtiyaç duyduğu 2D kaynakları taşır.

## Button ve Pause ataması

Button katmanı, normal yerleşim alanlarıyla birlikte metin, metin rengi, arka plan, erişilebilir ad, Tab sırası ve Game Flow eylemini kaydeder. Erişilebilir ad boşsa görünen metin kullanılır. Tab sırası artan değerle ve eşitlikte kaydedilen katman sırasıyla çözülür. HUD için Pause, Pause ekranı için Resume seçilebilir. Eylemi eksik taslak kaydedilebilir. Play ve Build atanan ekranın görünen düğmelerini ve Pause ekranındaki erişilebilir Resume kontrolünü doğrular.

Game Settings içindeki `pauseScreenId` bir Pause belgesini kararlı kimliğiyle bağlar. HUD ataması ayrı bir kayıttır. `resolveGameUiScreenButtons` çizim yerleşiminden CSS cihaz koordinatlarında odak ve pointer bölgeleri üretir. Cihaz veya tahta sınırında kırpılan alan hit sınırında da kırpılır. Tamamen kırpılan düğme odak sırasına girmez. Örtüşen düğmelerde öndeki katman pointer alır. Play ve Build aynı kaynak konumuna sahip tanılama ile eksik ya da uyumsuz bağlantıyı bildirir.

HUD’daki **Pause** düğmesini ve Pause ekranındaki **Resume** düğmesini Inspector’ın **Interaction** alanında bağla. İki ekranı **Game Settings → Gameplay** altında ata. Play ve Player 13, `dispatchGameFlowTransport` üzerinden oturumu yönlendirir. Pause açıldığında dünya tamamlanmış tick’te bekler. Bağlı 2D Pause katmanı ayrı sunum saati ile ilerler ve sekme gizlendiğinde bekler. Klavye, dokunmatik ve standart gamepad menü odağını kullanır. Resume tutulmuş oyun girdisini temizler ve geçerli açan kontrole veya viewport’a döner. Cihaz dönüşümü tasarlanmış Resume düğmelerini tamamen kırparsa bağımsız oyuncunun mevcut Resume kontrolü klavye ve dokunmatik için görünür. Paket atanmış ekranları ve bağlı 2D kaynaklarını içerir.

## Main Menu

2D Motion’da çizdiğin katmanı veya grubu Content Library’den **Import to Game** ile al. Game kartından Main Menu rolündeki UI Screen’e iki Button yerleştir. **Interaction → On Click** ile ilkine **Start Game**, ikincisine **Continue** bağla. Aynı görseli kullanan düğmelerin etiketleri, konumları, eylemleri ve erişilebilir adları ayrı düzenlenir. **Game Settings → Startup & Flow** ekranı `mainMenuScreenId` ile oyuna atar. İlk defa oynayan bir kullanıcının girebilmesi için ekranda görünür bir Start Game eylemi gerekir.

Her düğme `visualDefinitionId` ile Game kitaplık tanımına bağlanır. Kaynak Motion kimliği tanımda kalır ve `resolveGameUiScreenVisualLink` ile çözülür. Ortak çizici yalnızca seçilen katman ağacını örnekler, ilk kare sınırındaki kaynak piksellerini düğmenin tasarım alanına eşler ve varsa Game etiketini üstte çizer. Kısmi cihaz kırpması hem çizimi hem tıklama sınırını etkiler. Menünün sunum saati akarken dünya simülasyonu giriş seçimini bekler.

Continue, oturumun checkpoint deposundan doğrulanmış hedef elde edilene kadar pasif çizilir ve klavye/gamepad odağına girmez. Eylem başladığında host tüm menü düğmelerini kilitler. Start kayıtlı Runtime Entry’yi, Continue geçerli checkpoint’in bölüm ve spawn’ını kullanır.

## Loading ve Result

Content Library'de Loading rolünde bir UI Screen oluştur. Hazırlık sırasında göstermek istediğin katmanları ekle ve isteğe bağlı bir Button'a **Cancel loading** bağla. Bu eylem iptal edilebilir hazırlık sırasında etkinleşir. Result rolündeki bir ekrana **Retry** veya **Main Menu** eylemi olan, tasarım alanında görünen bir düğme ekle. Her iki ekranı **Game Settings → Startup & Flow** altında ata.

Game ayarı seçilen kaynakların kimliklerini `loadingScreenId` ve `resultScreenId` alanlarında saklar. `resolveGameLoadingScreenForRun` ve `resolveGameResultScreenForRun` rolü, görünür eylemleri ve 2D kaynakları doğrular. Ekranlar ortak `GameUiScreenPainter` ile çizilir. Eylem erişilebilirliği ve odak `GameUiScreenControls` üzerinden yönetilir. Loading ve Result da aynı ekran dönüşümünü, kırpmayı ve 2D katman kullanımını paylaşır.
