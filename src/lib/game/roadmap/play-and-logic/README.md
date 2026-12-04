# Game editörü · Play, oyun kuralları ve hata ayıklama

Bu plan G2, G3, G5 ve G6 kapılarındaki kullanıcı akışlarını tanımlar. Teslim sırası ve test kimlikleri [ana plana](../README.md) aittir. Teknik doğrulama sahneleri editör komutlarıyla hazırlanır. Dağıtılan örnek oyunlar G8/G9 kapsamındadır.

## Editör çizgisi ve ortak davranış

- **Üst menü ve viewport.** Game menüsü çalıştırma komutlarını, viewport başlığı aynı komutların anlık durumunu gösterir. İçerik düzenlemesini Game Explorer, Inspector ve belge sekmeleri taşır.
- **Alt dock.** Content Library tam genişlikte kalır. Timeline düzenleme ve örnekleme, Console tanılama, Profiler ölçüm, Build Output paketleme için kullanılır. Hata satırı ilgili belgeye, nesneye, node'a veya ayara götürür.
- **Görsel durum.** Chorono masaüstü semantik renkleri kullanılır. Oynuyor, duraklatıldı, hazırlanıyor ve hata durumları metin ve ikonla belirtilir. Sağ araç şeridi mevcut 44 px ölçüyü kullanır. Sıkışan araçlar erişilebilir menüye alınır.
- **Kaynak ve oturum.** Kaynak düzenlemesi mevcut Game komutu ve Undo geçmişini kullanır. Çalışan nesne, input, breakpoint, iz, geçici ses seviyesi ve kamera gezintisi oturuma veya workspace'e aittir. Kaynağa aktarım için seçili alanları gösteren açık komut ve doğrulama gerekir.
- **Erişim.** Sürükleme akışlarının klavye ve menü karşılığı bulunur. 1440×900, 1280×800 ve 820×560 ile %200 arayüz zoom'u test edilir. Açılır menü ve diyalog kapanınca odak açan kontrole döner. Sürekli değişen tick, FPS ve pointer değerleri toplu okunabilir. Ekran okuyucuya önemli durum değişimleri bildirilir.

## 1. Play ve oturumu inceleme · G1–G3

**Mevcut taban.** [GamePreview](../../../../components/desktop/game/GamePreview.tsx) ve [useGamePreview](../../../../components/desktop/game/useGamePreview.ts), seçili level'ı Play/Pause/Resume/Step/Stop ile çalıştırır. Ölçülen FPS, sabit 60 Hz, tick ve yakın olay izi görünür. Kaynak Inspector oynarken kilitlenir. [GameSession](../../runtime/GameSession.ts) sabit adımı, [WebGameRun](../../export/WebGameRun.ts) bağımsız host'u taşır. Ayrı başlatma senaryoları, tam runtime seçimi ve Profiler planlanır.

| Komut veya durum | Kullanıcının gördüğü sonuç | Sahiplik ve odak |
| --- | --- | --- |
| Play Current Level | Açık level ve etkin başlatma noktası görünür. Kuralları izin veren oyuncusuz level boş sahne olarak çalışır. Eksik zorunlu referans seçilebilir tanılama verir. | Aktif level revision'ı doğrulanır ve snapshot alınır. Hazır olduğunda Game viewport odaklanır. |
| Play Game | Kayıtlı EntryFlow ve hedef profil görünür. Oyunun başlangıç ekranı açılır. | Game Settings ve EntryFlow revision'ı kullanılır. Aktif editör level seçimi workspace'te korunur. |
| Simulate | Kamera ve collider çizimleriyle dünya incelenir. Çalışan mod başlıkta belirtilir. | Viewport gezinmesi workspace'e, dünya durumu oturuma aittir. Gameplay input politikası ile kabulü tamamlandığında açılır. |
| Hazırlanıyor | İşlem adımı, Cancel ve varsa hata bağlantısı görünür. Seri Play tıklaması tek hazırlık işi gösterir. | Tek session isteği ilerler. İptal edilen veya eski revision'a ait sonuç serbest bırakılır. |
| Pause ve Step | Pause dünya ve animasyon tick'ini tutar. Step tam bir tick ilerler ve bir karede sonuçları gösterir. | Step yalnız Pause durumunda etkin. Klavyeyle Step yapan kullanıcının odağı Step'te kalır. Resume input viewport'a döner. |
| Stop | Geçici runtime seçimi ve overlay kapanır. Önceki editör seçimi ve kamera geri gelir. | Listener, ses, yükleme ve asset lease'leri bırakılır. Odağı Play komutu alır. Stop tekrar güvenlidir. |
| Hata veya capability eksiği | Okunabilir neden, etkilenen öğe, profil ve düzeltme yolu görünür. Hazırlık veya simülasyon güvenli sınırda durur. | Aynı validator, editör ve build için hata kimliği ve kaynak konumu verir. |

Console'da level, entity, graph ve tick ile filtrele. Enter ilgili kaydı seçer. **Inspect** sonrası Inspector, **Running instance** kapsamı ve kaynak linkini gösterir. Runtime tutamacı geçerli world neslinde çözülür. Kaynak düzenleme alanları Play boyunca kilitli kalır. Profiler sunum FPS, simülasyon Hz, düşen süre, step süresi ve kaynak sayaçlarını ayrı gösterir.

**Kabul.** AT-012/013/014/018/024/027/032/048. Aynı 600 tick input kaydı Play ve pakette çalışır. Olay sırası ve gameplay durumu profil kuralıyla karşılaştırılır. İki başlatma komutunun farklı level/EntryFlow açtığı gözlenir. Step bir tick ilerler. Stop sonrası kaynak hash'i ve Undo sırası korunur. Tekrar ve hızlı level değiştirme sonrası eski nesne/tick sonucu yeni oturuma geçmez.

## 2. Input ve fizik · G2

**Mevcut taban.** [GameInput](../../runtime/GameInput.ts) fiziksel WASD/ok/E ve dokunmatik hareketi toplar. [GameClock](../../runtime/GameClock.ts) 60 Hz, 250 ms frame sınırı ve şu an beş tazeleme adımıyla çalışır. [Kinematik kutular](../../runtime/kinematicCollision.ts) ve [temaslar](../../runtime/contacts.ts) tek hareketli oyuncu, sabit kutu ve sensörler için çalışır. Genel action profilleri, gamepad ve dinamik gövde alanları açık işlerdir.

### Input düzenleme

1. **Game Settings → Input** içinde Gameplay ve UI context'leri, action araması ve cihaz sütunları gösterilir. Düzenlenen profil hedef adıyla görünür. Action türleri Button, Axis1D ve Axis2D. İlk action'lar Move, Jump, Interact ve Pause.
2. Action satırında **Add Binding** ile cihazı seç. **Listen** açıkken yeni fiziksel girdiyi göster. **Cancel** ve Esc önceki değeri korur. **Clear Binding** bağın silineceğini gösterir. Çakışma satırı etkilenen action/context'i ve çözüm seçimlerini açar. Uygun cihaz yoksa testin neden pasif olduğu görünür.
3. **Test Input** action ve analog değer, basma/bırakma, son tick ve tüketen context'i gösterir. Metin alanı, odak kaybı, pause, pointer cancel veya gamepad ayrılması held state'i temizler. UI girdiyi tüketirse gameplay'e aktarım kapanır.
4. Apply şemaya uygun profili stable action ID'leriyle tek Game komutunda yazar. Reset üst kapsamın değerini geri getirir. Host fiziksel olayı action'a çevirir, oturum tick ve sıra numarasıyla kuyruğa alır. Tazeleme sınırından sonra bekleyen edge sırası sonraki uygun tick'e taşınır. Gamepad dead zone yalnız ilgili action/cihaz profilinde uygulanır.

**Kabul.** AT-011/014–016/027/031/040/044/045. Aynı tick içinde press/release sırası ve yeniden eşlemenin etkisi Play ve pakette gözlenir. Kaydet/aç ile action ID ve binding korunur. Test amacıyla hem masaüstü klavye/gamepad hem web dokunmatik kullanılır. Native mobil uygunluk hedef cihaz ve tarayıcı kaydıyla raporlanır.

### Physics & Collision

1. **Game Settings → Physics & Collision** seçili profil, birimler, yerçekimi ve collision layer matrisini gösterir. Matris simetrik değişikliği tek komutta doğrular. Tanımsız katman, etkilenen nesne ve prefab listesini gösterir.
2. Inspector body türü, collider boyutu/offset, layer ve sensor alanlarını gösterir. Sayı girişi mevcut scrubbing ve klavyeyi kullanır. Eksik bağlı component bir komutla eklenir. Shape ve material seçenekleri backing capability doğrulandıkça etkinleşir.
3. Viewport debug menüsünde collider, contact normal ve sensor overlay açılır. Pause/Step sonrası runtime konum, velocity ve temas listesi okunur. Dynamic pose'ı fizik yazar. Graph ve component aynı property/kuvvet isteği portunu kullanır.
4. Birim ve eksen dönüşümü fizik adaptöründedir. Mevcut planar profile ait sayılar round-trip ve regresyon fixture'ları ile korunur. Viewport zoom ve ekran çözünürlüğü fizik state'inden ayrı kalır. Pause ve temas runtime durumudur.

**Kabul.** AT-017–022/024/025/040. İnce duvar, hızlı sensor, güvenli yapı değişimi, stale handle ve layer filtreleri yeniden oynatılır. Mevcut örnekte merkez 0'dan 20'ye giderken yarı genişlik 1 ve x=[8,9] sensörü için 0,35 ve 0,50 adım kesirleri ölçülür. Araya duvar girerse arkasındaki sensöre işlem ulaşmaz. Jump/ground ve layer filtresi Play/paket olay sırasını korur.

## 3. Animation Controller · G3/G6

**Mevcut taban.** [GameVisualPlayback](../../render/GameVisualPlayback.ts), ChronoPlayer ile composition örnekler. [StateMachineRuntime](../../../statemachine/StateMachineRuntime.ts) yeniden kullanılacak geçiş sahibidir. Actor bazlı Idle/Run/Jump, klip bitişi ve görsel Controller sırasıyla bağlanır.

1. Inspector'da **Create Controller** veya uyumlu varlık seçilir. **Open Source** varlık sahibine gider. Controller sekmesinde State listesi, Clip picker, koşullar, öncelik ve **Preview State**. Boş controller, **Add State** ve başlangıç state'i seçimi gösterir.
2. State kartı Clip, Loop, Blend Duration ve guard'ı gösterir. Silinen geçiş hedefi görünür kalır. Tanılama ilgili satırı ve picker'ı odaklar. Hatalı edit yalnız kendi taslağını etkiler. Apply başarılıysa tek Undo.
3. Play ve Pause/Step izinde instance, state, klip zamanı, guard ve geçiş nedeni görülür. Idle/Run gerçekleşen hıza, Jump hareket state'ine bağlanır. Klip bitişi actor/playback generation ile bir kez işlenir. Fizik world pozunu, animasyon presentation local pozunu yazar.
4. Controller kaynağı stable state/clip/transition ID'leri taşır. Actor saati ve geçiş durumu runtime'a aittir. Oyun zamanı ile clip preview zamanı ayrı kontrol ve etiket kullanır. Klip bitişi collider, ses veya event etkisine bağlandığında tick ve faz kayıtta görünür.

**Kabul.** AT-014/025/026/027/031/040. İki actor bağımsız klip saatleriyle örneklenir. Duvara dayanan actor gerçekleşen hızla Idle olur. Jump beklenen tick'te başlar. Pause ve Step state'i tekrar üretir. Biten aynı generation ikinci event'i üretmez. Geçersiz klip Play/build öncesinde aynı asset tanılamasını verir.

## 4. Behavior Graph · G5

**Mevcut taban.** [GameBehaviorEditor](../../../../components/desktop/game/GameBehaviorEditor.tsx) sürümlü graph'ın kartlı görünümünü düzenler. [Compiler](../../behavior/compiler.ts) bağlantı ve argümanları doğrular. [GameBehaviorRuntime](../../behavior/GameBehaviorRuntime.ts) sınırlı senkron node'ları yürütür. Serbest canvas, breakpoint, inceleme ve güvenli reload sonraki işlerdir.

1. Level'da nesne seç. Inspector Behavior alanından mevcut varlık veya **New Behavior** seç. Graph belge sekmesi stable ID ile açılır. Paylaşılan graph düzenlenirken etkilenen instance'lar gösterilir.
2. Canvas başlığında **Add Node**, **Validate**, **Frame Selection** ve **Show Trace**. Boş canvas, olay node'u arayabileceğin ekleme komutuyla açılır. Veri/yürütme pinleri etiket ve şekille ayrılır. Inspector beklenen türü, değeri ve uyumlu target'ı gösterir.
3. Pin sürükle veya klavyeyle **Connect Pin…** kullan. Esc bağlantı taslağını bırakır ve odağı kaynak pine verir. Uyumlu bağ tek komut. Hatalı tip, çevrim, eksik ID veya izin verilmeyen faz açık gerekçe görür. Console ilgili node'u geri seçer.
4. Sıra mevcut tip ve compiler sahibinde node registry, validator, IR ve bütçeli VM, ardından canvas/debug. Olay, koşul, tipli alan okuma/yazma, animasyon, ses, collider ve level isteği ilk node grubudur. Her invocation komutlarını tamponlar. Bütçe veya doğrulama hatası yayımlanmamış tamponu bırakır. Graph yalnız tipli gameplay API'si üzerinden çalışır.
5. **Breakpoint** güvenli sınırda durur. Inspector instance, node ve tick'i gösterir. **Step** bir oyun tick'i yürütür. Trace satırında Enter ilgili node'a gider. Silinen node veya eski session için okunabilir hata kalır. Uygulanamayan eylem gerekçeli pasif durum gösterir.
6. **Reload** aday revision'ı ayrı doğrular. Uyumlu aday güvenli tick sınırında uygulanır. Hata halinde çalışan graph sürer ve Console düzeltme konumu verir. Uygulanan graph revision ve tick izde görünür. Geç sonucu session/world/revision kontrolü eler.

**Kabul.** AT-027–030/031/032/040/046. Aynı sensor ve Interact, component/graph ile Play/paket üzerinde aynı gameplay sonucu ve olay sırası verir. Hatalı tip ve loop bütçesi node/tick bağlamını korur. Eski sonuç yeni session'a yazamaz. Node ekleme, bağlama, Undo/Redo ve açık hata satırından odaklama %200 zoom'da klavyeyle tamamlanır.

### Kurulum Akışı · G4/G6

1. Nesne Tanımı Inspector'ındaki **Setup Flow** alanından yeni akış oluştur veya uyumlu kaynağı seç. Boş durumda **Create Setup Flow** görünür. **Open Source** belgeyi tanımın kaynak ID'siyle açar. Bağlı örnekler etki özetinde görünür.
2. **Preview Setup** taslakla üretilecek görsel, collider ve sensör kayıtlarını listeler. Width değiştiğinde görsel ve kutu genişliği beraber güncellenir. Her kaydın stabil anahtarı ve kaynağı görülebilir. Hatalı genişlik alan yanında görünür. Graph hatası ilgili node'a gider.
3. **Apply** değişikliği ve etkilenen instance'ları gösterir. Başarılı tek komut doğrulanan çıktı ve tanım revizyonunu kaydeder. Stable anahtarlar aynı kaldığında instance alan farkları korunur. Hatalı aday veya iptal son geçerli tanımı ve örneklerini korur. Undo önceki revizyonu ve üretilmiş kimlikleri birlikte getirir.
4. Preview taslağı editör kapsamındadır. Play ve build, doğrulanmış kaynak revizyonunun çözülmüş bileşenlerini sabitler. Kurulum Akışı, Behavior Graph ve Animation Controller kendi registry ve yetki sözleşmelerini kullanır.

**Kabul.** GAME-01, AT-004/027–029/031/034/041. Bir tanım genişliğini klavyeyle değiştir. Önizlemede üretilen üç kayıt görünür. Apply sonrası iki instance kendi alan farkıyla aynı tanımı kullanır. Geçersiz taslak sıfır kayıt üretir. Undo ve yeniden açma kimlikleri korur. Çözülmüş collider ve görsel paket testinde kaynakla eşleşir.

## 5. Game Flow ve checkpoint · G3/G6

**Mevcut taban.** [gameLaunch](../../setup/gameLaunch.ts) paket giriş level'ını çözer. [WebGameRun](../../export/WebGameRun.ts) level adayını hazırlayıp etkinleştirir. [GameCheckpointStore](../../save/GameCheckpointStore.ts) doğrulanmış tick snapshot ve önceki commit'i saklar. Typed EntryFlow, geniş katalog, görsel Flow ve native slot kaydı planlanır.

1. Startup & Flow, **Runtime EntryFlow** ve workspace **Editor Startup Level** alanlarını gösterir. **Open Flow** belgeye, **Play Flow** kayıtlı girişe gider. Boş durumda **Create Entry Flow**. Yanlış asset türü, eksik ID veya gerekli spawn, ilgili alanda düzeltme bağlantısı verir.
2. Minimum Flow Start → Load Level. G3 Boot, Main Menu, Continue, Loading, Result ve hata/geri dönüşü typed modelde bağlar. G6 görsel belge bu modeli düzenler. Player/spawn yalnız kural veya şablon isterse zorunlu. Level Catalog arama, Chapter, Tag ve Unlock filtreleriyle stable ID seçer. Görünen sıralama güncellendiğinde bağlantılar aynı ID'yi kullanır.
3. Geçişte **Preparing**, hedef, gerçek progress ve **Cancel** görünür. Aktif dünya commit sınırına kadar çalışır. Hatalı adayda aktif sahne veya kayıtlı menü fallback'i korunur. Hızlı A/B isteklerinde geçmiş A sonucu atılır. Başarıda eski ses, input, medya ve lease'ler bırakılır. Odak yeni geçerli viewport/menüye geçer.
4. **Save Checkpoint** tamamlanmış tick'te izinli state alanlarını yakalar. Slot listesinde oyun, level, zaman ve doğrulama durumu görünür. **Continue** geçerli kaydı açar. Bozuk kayıt gerekçesi slot satırındadır. Önceki sağlam generation varsa **Recover Previous** sunulur. Boş slot ve sürüm uyuşmazlığı görünür. Disk hatası aktif oturumu ve önceki geçerli kaydı korur.
5. Flow kaynak düzenlemesi tek editör Undo adımı üretir. Slot snapshot'ı runtime kaydıdır. Preview ve paket farklı depolama kapsamları kullanır. Flow revision'ı ve gerekli varlıkları build başlangıcında sabitlenir.

**Kabul.** AT-013/027/035–038/041/043/044. Kayıtlı oyun girişi ile aktif editör bölümü farklı fixture. Play Game ve bağımsız paket kayıtlı entry'yi açar. İki bölüm geçişi, hızlı A/B yükleme, başarısız aday, eski save generation ve Continue ayrı çalıştırılır. 100 katalog kaydında arama, seçim ve rename referansı doğrulanır.

## 6. UI, ses ve TileMap · G3/G6

### UI authoring

- G3 temel Main Menu, HUD, Pause ve Result ekranlarını typed Flow'a bağlar. G6'da bu kaynaklar belge sekmesinde açılır. **Add UI**, Text, Button, Image ve layout container seçeneklerini sunar. Inspector'da anchor, alignment, margin, safe area ve veri bağı. Alanın ekran veya dünya kapsamı görünür.
- **Preview Device** 16:9, 9:16, 1:1 ve özel ölçüyü Game viewport adaptöründen alır. Klavye Tab, pointer ve dokunmatik hit-test aynı UI sırasını kullanır. Error ve seçili durum metin veya işaretle gösterilir. Boş layout ilk root ekleme eylemini sunar.
- Button action tipli picker ile seçilir. Hatalı taslakta Apply durur ve odak alana döner. Kaynak komutu tek Undo. UI runtime input tüketimi gameplay'e düşmez. UI kapanınca açan geçerli denetim odaklanır. Türkçe ve uzun metinde font fallback, wrap ve erişilebilir ad hedef profilde doğrulanır.

### Audio ve Mixer

- G3'te graph ve component action'ı tipli ses varlığına bağlar. [GameAudioPlayback](../../render/GameAudioPlayback.ts) mevcut dünya scope'u ve ses servisi köprüsüdür. G6 Mixer, Master/Music/SFX, seviye, mute ve audition gösterir. Cihaz/codec capability görünür.
- Fader klavye ve sayı girişiyle düzenlenir. **Preview** geçici test sesi. Kalıcı bus ayarı scope etiketiyle Game komutuna yazılır. Oyuncu ses tercihi izinli runtime alanlarını kullanır. Browser ses kilidi Play veya kullanıcı **Enable Audio** eylemiyle açılır.
- Codec veya dosya eksikliğinde **Open Source** ve Build'de eşleşen tanılama. Slider/Mixer odağında gameplay input devre dışı. Level unload ve Pause'ta ses, scope politikasına göre durur. Session müziği yalnız açık politika varsa sürer.

### TileMap ve world düzeni

- G6 TileMap ve uyumlu Tileset picker, Content Library'nin kimlik/revizyon sahibine bağlanır. Paint/Erase/Fill, grid, collision overlay, seçili layer ve hücre ölçüsü görünür. Klavye ile hücre seç, Paint veya Erase komutunu yürüt. Başlangıçta **Select Tileset** ve **Create TileMap** erişilir.
- Pointer hareketi geçici stroke çizer, bırakma tek commit. Esc taslağı bırakır. Seçim, fırça ve zoom workspace'te kalır. Tile ve collision kaynağı authoring'e yazılır. Türetilen collider görünür ve kaynak revision'a bağlıdır. Reimport runtime çıktısını tekrar doğrular.
- Eksik texture/collision kaynağı layer adı, hücre ve **Open Source** gösterir. Hatalı binding, uyumsuz profil ve yarım cook son geçerli kaydı korur. Büyük harita chunk ve collider bütçesi per hedef ölçülür.

**Kabul.** AT-007/008/023–027/031/038–041/044/049. Portrait/Landscape için safe area, klavye odağı ve hit-test ölçülür. Pause sırasında UI çalışır ve gameplay tick'i durur. Bus seviyesinin paket sesindeki etkisi doğrulanır. Ses ve lease sayaçları 100 Play/Stop veya unload tekrarında başlangıç düzeyine döner. Tile paint/erase/fill, Undo ve reimport ile görsel ve collision aynı kaynak hücrelerini kullanır.

## Uygulama sırası

1. **G2.** Mevcut transport üstünde action profile ve fizik Inspector alanlarını uçtan uca dilimler halinde aç. Headless, 30/60/120 Hz ve hedef host kanıtını kaydet.
2. **G3.** Normal editör komutlarıyla hazırlanan iki teknik level'da Input, Physics, Animation, UI, Save ve Continue'yu aynı saklanan revision ile sınayarak çalıştır.
3. **G5.** Compiler/VM ve code component eşliğini kapat. Sonra canvas ve erişilebilir bağlantı/trace komutlarını aç. Geçersiz kaynak Play ve build'e aynı tanılamayı verir.
4. **G6.** Flow/Animation, UI, Mixer ve TileMap belge yüzeylerini tamamla. Kullanıcı ayarı, kapsamı, yeniden açma, Undo ve runtime etkisi birlikte gözlenir.

Her kapı, tekrar üretilebilir editör adımları ve ilgili state/manifest/ölçüm kanıtıyla kapanır. Kayıt fixture revision'ı, commit, hedef, uygulanan ayarlar ve gözlenen AT sonucunu taşır.
