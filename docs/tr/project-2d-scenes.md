# Masaüstü projelerinde 2D sahneler

**File → New 2D Viewport…**, **Project → New 2D scene…** ve 2D galerisinin üst çubuğundaki **New 2D Viewport** aynı projede boş bir 2D sahne açar. Yeni sahne mevcut kompozisyon boyutunu ve süre ayarlarını başlangıç olarak alır ve kendi timeline'ıyla başlar. Project panelinde bir sahneye çift tıklayın veya Enter'a basın. F2 ile adını değiştirin. Etkin sahne Project ağacında işaretlenir.

Örneğin önce **Giriş** sahnesine bir metin ve anahtar kare ekleyin. **Kapanış** adlı yeni sahnede başka bir animasyon oluşturun. Giriş'e dönünce yalnız o sahnenin katmanları, timeline'ları ve Geri Al/Yinele yığınları yüklenir. Dosya menüsündeki **Save Project** ve **Save Project Version** bütün sahneleri ve etkin sahne seçimini kaydeder. Eski tek sahneli projeler mevcut içerikleriyle açılır. Runtime, görüntü ve video çıktıları etkin sahne üzerinden alınır.

## Viewport galerisi ve proje işlemleri

**Home** son projeleri gösterir. Listeden proje seçildiğinde sağ alanda o projenin 2D ve 3D viewport’ları görünür. Açık proje canlı sahnelerini, diğer projeler kayıtlı sahne listesini ve önizlemelerini gösterir. Liste seçimi açık belgeyi değiştirmez. Bir viewport’u veya **Open Project** düğmesini kullanarak açabilirsiniz. **Open editor** mevcut belgeye döner. **New Project…** global proje formunu açar. Ad boş bırakılırsa 120 kişilik yerel animasyon, oyunculuk, yazılım ve hesaplama kataloğundan farklı alanlara ait iki soyadı ve harf-rakam eki üretilir. Aynı ad yeni klasörün ve ilk kompozisyonun adı olur. **Save as Folder Project** kopyanın mevcut sahne adlarını korur.

Klasör projesi açıldıktan sonra etkin modun galerisi görünür. İlk açılış 2D galeriyle başlar. Kartı açmak sahneyi son karesine getirir. Üst çubuktaki **Viewports** düğmesi çalışırken galeriye döner. **File → New 3D Viewport…** Modeling modunda görünür.

2D kartı duraklayan veya ayrıldığınız viewport'un son karesindeki kompozisyonu, yakınlaştırma ve çalışma alanı kırpmasından bağımsız olarak gösterir. 3D kartı **Apply & return** sonrasında kayıtlı çıktı kamerası ve render boyutuyla çizilir. 2D çalışma alanında **Mosaic**, yatay ve dikey sahneleri değişken yükseklikte sütunlara dizer. **Grid** eşit kare kartlara geçer. Her iki görünümde yeni sahne üst çubuktaki **New 2D Viewport** düğmesinden açılır. Seçim editör oturumunda korunur. Home ve 3D galerileri kare kart düzenini kullanır. Her kart önizlemenin en-boy oranını ve piksel cinsinden kaynak boyutunu gösterir. Mozaikte çok uzun ve çok kısa görüntüler, kart genişliği ve yükseklik sınırlarına oranlarını koruyarak sığar. Proje kaydında örneklenen görüntüler sahne klasöründeki `preview.webp` dosyasına yazılır. Önizlemeler 256 piksele kadar küçültülür, yalnız görünür kartlar için diskten okunur ve editör geçmişi dışında tutulur. Daha önce önizleme kaydedilmemiş bir sahne tür simgesiyle gösterilir.

Project ağacının başlığındaki veya Recent Projects kartındaki sağ tık menüsü proje adını değiştirir, kaydedilmiş klasörü kopyalar veya onayla Çöp Sepeti'ne taşır. Home’da seçili projenin panelinde **Rename…** ve **Remove from Recent Projects** bulunur. Son projelerden kaldırmak yalnız profil listesini günceller. **Rename project…** görünen adı değiştirir ve klasör yolunu korur. **Duplicate saved project** medyayı, kayıtlı sahneleri, önizlemeleri ve sürümleri aynı üst klasörde yeni proje kimliğiyle kopyalar. Daha yeni düzenlemelerin kopyasını almak için önce **Save Project** kullanın. Çöp Sepeti onayı mevcut proje yolunu gösterir.

## Asset Tree ve sahne dosyaları

**Assets → Asset Tree**, Project panelindeki `assets` ağacına gider. **Raw**, her iki modun ortak kaynak klasörüdür ve yeni klasör projelerinde `assets/raw` olarak açılır. Finder’dan dosya veya klasörleri Raw’a bırakın ya da sağ tıktaki **Add files…** komutunu kullanın. **2D Mode** ve **3D Mode** kendi medya türlerini ve sahnelerini gösterir. İki modun kullandığı bir varlık kayıtlı kaynağını paylaşır.

Bir dosya veya klasörü **Show in Finder** ile bulun. Kullanıcı dosyalarını ve klasörlerini **Cut**, **Copy** ve **Paste** ile proje içinde düzenleyin. Klavye kısayolları ⌘X, ⌘C ve ⌘V’dir. F2 veya **Rename…** adı değiştirir. Bir öğeyi başka klasöre sürüklemek taşır, Option ile sürüklemek kopyalar. Ad çakışmasında dosyanın üzerine yazılmaz. Kayıtlı sahnelerin ürettiği medya kopyalarının yolları korunur.

Raw veya medya grubundaki desteklenen görüntü, ses ve video dosyalarını 2D Canvas’a sürükleyerek sahneye ekleyin. Görüntü ve video bırakılan konuma, ses ise etkin zaman çizelgesinin oynatma konumuna eklenir. Projeye önceden alınmış görüntü, ses ve videoyu sürüklemek mevcut varlığın yeni bir katmanını oluşturur. **2D Scenes** ve **3D Scenes** altında sahneyi veya kaynak dosyasını çift tıklayarak ya da Enter ile açın. Sağ tık ve Shift+F10 satır komutlarını gösterir. Seçili öğenin yolu panelin altında görünür.


Klasör projesi kaydedildiğinde her sahnenin kaynak dosyası kendi dizinine yazılır.

- `assets/scenes/2d/<kalıcı-kimlik>/scene.chorono.json` 2D kaynak kompozisyonunu, katmanları, timeline'ları ve varsa oynatma konumunu taşır. Yerel medya proje köküne göre ortak `assets` yollarına başvurur.
- `assets/scenes/3d/<kalıcı-kimlik>/scene.chorono.json` bağımsız 3D kaynağını taşır. Sahnenin `models`, `textures` ve `images` grupları ilgili medya kopyalarını gösterir. 2D içindeki kutulu 3D katmanların kaynağı 2D sahne dosyasındadır.

Klasör anahtarı sahne kimliğinden türetilir ve ad değişince sabit kalır. Küçük `index.chorono.json` dosyası Asset Tree'nin kaynak dosyalarını taramasını sağlar. Proje açılışı, geri alma geçmişi ve sürüm kaydı `content/main.chorono.json` üzerinden devam eder. Sahne dosyaları kaydedilmiş kaynak görünümleridir. Ağaçtan açma, dosyayı içe aktarmadan projedeki canlı sahneye geçer. Önceki `scenes/` dizinindeki 3D medya ve elle eklenen dosyalar erişilebilir kalır.

## Masaüstü menüleri ve geometri

- **File** komutları ikonlu ve pencere içinde kaydırılabilir. **Create**, katman paletinin desteklenen komutlarını şekil, spline, medya ve diğer tür gruplarından açar.
- **Window → Layouts → Animation Layout**, timeline için daha fazla alan ayırır ve Motion Keys ile Animation Modifiers sekmelerini açar. **Reset Panel Layout** varsayılan yerleşimi getirir. Panel görünürlüğü ve ayrı panel pencereleri açılır gruplardadır.
- Sağ dock'ta **Edit** kaynak geometriyi, **Modifiers** modifier yığınını gösterir. Modifiers sekmesinde geçerli taslak ayarlar viewport’ta çizilir. **Execute stack** bunları tek Geri Al adımında kaynağa uygular. Sekmeden ayrılınca kayıtlı sonuç geri gelir. **Exit Edit Mode** Edit panelinde ve viewport’un sağ tık menüsünde bulunur. Çıkışta spline seçili kalır ve Edit panelinden yeniden düzenlemeye alınabilir.

## İleri sürüm gereksinimi

Masaüstü ana planındaki D1 taşınabilir proje yaşam döngüsünü kapsar. İncelenen sürüm planlarında `.cho` uzantısına ayrılmış bir teslim maddesi bulunmadı. Tek dosyalı `.cho` arşivi, ilgili sürümün format ve uyumluluk tasarımına ayrılır. Kapsam proje manifesti, 2D ve 3D sahneler, timeline’lar, proje durumları ve çalışma alanı kayıtları, bağlı varlıkların baytları ve sürümlü açma doğrulamasıdır. Kabul sırasında tüm kaynaklar ayrı bir makinede ve temiz profilde açılabilmelidir. Klasör ve taşınabilir proje kayıtları mevcut D1 akışının parçası olarak sürer.

## Kaynak ve yaşam döngüsü

- `useProject2DScenes` Proje panelinin komutlarını `Project2DWorkspace` üzerinden yürütür. Her sahne kendi `ChronoScene` kaynağını ve mevcut Undo/Redo yığınlarını taşır. Sahne kimlikleri görünen addan bağımsızdır. Geçişte `useEditorState.resetHistory` eski belgenin bekleyen işlemlerini iptal eder. Katman seçimi sıfırlanır. Oynatma duraklar ve seçilen sahnenin son karesi ile timeline seçimi geri yüklenir. Sahne değişiminde ayrılan sahnenin, proje veya sürüm kaydında açık sahnenin son örneklenen konumu çalışma alanı verisine yazılır.
- Paylaşılan medya kaynakları mevcut asset lease'leriyle tutulur. Bir sahne yeni varlıkları kimlikle alır, mevcut varlıklarının kendi düzenleme sürümlerini korur. Standalone 3D sahne kaynağının güncel hali sahne geçişinde korunur. Etkin olmayan sahneler için ayrı viewport veya oynatma döngüsü kurulmaz.
- `editorSession` v2, aktif sahneyi dosya kökünde ve diğer sahneleri sıralı bir dizinde saklar. Her geçmiş, kendi mevcut kaynağına göre mevcut sürümlü grafik kodlayıcıdan geçer. İsteğe bağlı `playhead` alanı zaman ve timeline kimliğini her sahne kaydında saklar. Eski kayıtlar sıfırdan açılır. Seçili timeline kaldırılmışsa ilk timeline kullanılır ve kayıtlı zaman yeni süre sınırına alınır. Tek medya tablosu aynı kaynak baytlarını paylaşır. Klasör deposu ve sürüm kaydı mevcut atomik yazıcıyı kullanır. Yerel kurtarma da aynı sahne dizinini ve geçmişleri taşır. Tek sahneli v1 kayıtlar desteklenir.
- Proje en fazla 64 2D sahne tutar. Mevcut çıktı, medya ve geçmiş boyut sınırları uygulanır. Geçmişi koruyamayacak bir proje kaydı hata verir. Kaynak koordinatları piksel, timeline zamanı milisaniyedir.

## Doğrulama

30 Kasım 2026 · `codex/editor-v0.6.6`. Birleşik Vitest koşusunda 668 dosyada 4.637 test, native klasör yönetiminde üç test geçti. Uzun süren mevcut 3D varlık testi için tam koşu dört worker ve 15 saniye test zaman aşımıyla çalıştırıldı. MCP ve Next üretim derlemeleri tamamlandı. Paketli macOS deneyi iki sahne oluşturdu, ilkinde timeline anahtarı yazdı, ikincisinde Geri Al uyguladı ve klasör projesini sürüm olarak kaydetti. Yeni bir uygulama profiliyle diskteki projeyi açıp ikinci sahnede Yinele, ilk sahnede Enter ile geçiş ve inaktif sahnede F2 ile adlandırma doğrulandı.

Odaklı paket testi `npm run desktop:smoke -- --2d-scenes` ile çalıştırılır.

30 Kasım 2026 · `codex/editor-v0.6.0` Asset Tree kabulü. 5.124 editör testi ve altı native proje testi geçti. MCP ve macOS ARM64 üretim paketleri derlendi. `npm run desktop:smoke -- --asset-library` yeni projede Finder kaynaklı dosya bırakmayı, aynı klasöre kopyalamayı, kes/yapıştırı, F2 ile adlandırmayı, klasöre sürüklemeyi ve Finder yolunu doğruladı. Raw’dan görüntü, ses ve video Canvas’a eklendi. Önceden eklenen görüntüyü yeniden sürüklemek aynı varlığı iki katmanda kullandı. Sürüm geri yükleme, 3D grubuna varlık ekleme ve `--2d-scenes` senaryosu da geçti.

30 Kasım 2026 · Sahne konumu kabulünde `Opening` 1167 ms ve `Ending` 67 ms konumlarına geçişte geri döndü (Timeline'da yuvarlanmış değerler). Etkin sahne 100 ms'de kaydedildi. Paketli uygulama temiz bir profilde kaydı açtığında 100 ms ve 1167 ms konumlarını geri yükledi; Geri Al, Yinele ve sahne adı değişikliği de doğrulandı. Saat testi süresi farklı belgeler, tek sahne testi kaldırılan timeline, yerel kurtarma testi iki sahnenin konumları için kabul sağladı. 669 dosyada 4.639 test, üç native klasör testi, MCP ve macOS üretim derlemeleri tamamlandı.

30 Kasım 2026 · Asset Tree kabulünde iki 2D ve bir 3D sahnenin ayrı kaynak dosyaları okundu. Paketli uygulamada ağaçtaki dosya satırlarından 2D → 3D → 2D geçişi, yeniden adlandırma sonrası sabit yol, temiz profilde proje açılışı ve 820 × 560 pencerede yol satırı doğrulandı. 669 dosyada 4.639 test ve üç native klasör testi geçti. MCP, Next ve macOS derlemeleri tamamlandı.

Viewport galerisi ve proje işlemleri `codex/editor-v0.6.6` üzerinde doğrulandı. Paketli uygulamada 1920 × 1080 ve 1080 × 1920 2D kompozisyonlar ile 1080 × 1080 3D sahne, aynı boydaki kare kartlarda kendi oranlarında çizildi. Temiz profilde iki 2D önizlemenin piksel renkleri ve 3D WebP önizlemesinin diskten yüklenmesi kontrol edildi. 820 × 560 pencerede proje merkezi yatay taşma göstermedi. Asset Tree filtresi ve sahne geçişleri, proje kopyalama, yeniden adlandırma ve Çöp Sepeti onayının iptali paketli uygulamada çalıştırıldı. Klasör testi onaylı taşımanın etkin proje bağlantısını kaldırdığını doğruladı. 669 dosyada 4.639 editör testi ve dört native klasör testi geçti. MCP, Next ve macOS derlemeleri tamamlandı.

2D mozaik kabulünde paketli uygulamada yatay, dikey, kare ve geniş banner kompozisyonlarından altı sahne kullanıldı. Kartlar 1440 × 900, 1280 × 800 ve 820 × 560 pencerelerde farklı yüksekliklerde sütunlara yerleşti ve yatay taşma oluşmadı. Dikey önizleme 9:16 oranını korudu. Klavyeyle Grid ve Mosaic geçişi, sahneyi açıp galeriye dönünce görünüm seçiminin korunması ve diskteki önizlemelerin yeniden yüklenmesi doğrulandı. 669 dosyada 4.639 test ve MCP, Next, macOS paket derlemeleri tamamlandı.

Üst çubuk kabulünde **New 2D Viewport** düğmesiyle dört sahne oluşturuldu. Düğmenin 1440 × 900, 1280 × 800 ve 820 × 560 pencerelerde kartların üstünde kaldığı doğrulandı. Odaklı macOS senaryosu ve 4.639 editör testi geçti.

Proje merkezi kabulünde, etkin proje ve diskteki kopyasının 2D/3D viewport listeleri ayrı okundu. Yeniden adlandırma klasörü korudu ve son projelerden kaldırma kayıtlı dosyalara dokunmadı. Paketli senaryo aktif olmayan bir projenin Home kartından `Finale` sahnesini 100 ms konumunda açtı. 820 × 560 pencerede File menüsü ikonları, klavyeyle kaydırma, Animation Layout ve iki mod arasında proje klasörü taşıma doğrulandı. Native testler, dosya adı çakışmasında birleştirmenin kaynakları koruduğunu doğruladı. Spline düzenlemesi sağ tık, Edit paneli ve Escape ile kapatıldı. Repeater eklenince ve Count değişince canvas pikselleri değişti. Modifiers sekmesinden çıkınca kayıtlı sonuç geri geldi ve **Execute stack** sonrasında canvas, önizlemeyle aynı sonucu çizdi. 669 dosyada 4.641 editör testi ve beş native proje testi geçti. MCP, Next ve macOS derlemeleri tamamlandı.
