# Masaüstü projelerinde 2D sahneler

**File → New 2D Viewport…**, **Project → New 2D scene…** ve galeri üst çubuğundaki **New 2D Viewport** oluşturma sayfasını açar. Burada sahne adını, hazır veya özel tuval boyutunu, FPS, süre ve arka plan rengini ayarlayın. Mevcut boyut ve zaman ayarları başlangıç değerleridir. **Create scene** boş tuvali ve sıfırdan başlayan kendi timeline’ını açar. Adı boş bırakırsanız kullanılmayan bir örnek ad atanır. Project panelinde bir sahneye çift tıklayın veya Enter'a basın. F2 ile adını değiştirin. Etkin sahne Project ağacında işaretlenir.

Örneğin önce **Giriş** sahnesine bir metin ve anahtar kare ekleyin. **Kapanış** adlı yeni sahnede başka bir animasyon oluşturun. Giriş'e dönünce yalnız o sahnenin katmanları, timeline'ları ve Geri Al/Yinele yığınları yüklenir. Dosya menüsündeki **Save Project** ve **Save Project Version** bütün sahneleri ve etkin sahne seçimini kaydeder. Eski tek sahneli projeler mevcut içerikleriyle açılır. Runtime, görüntü ve video çıktıları etkin sahne üzerinden alınır.

## Viewport galerisi ve proje işlemleri

**Home** kurulu sürümü, gerçek son projeleri ve mod girişlerini gösterir. Sürüm kataloğu, haberler, blog, hesap ve kütüphane örnek verilerle çalışır. Listeden proje seçildiğinde o projenin 2D ve 3D viewport’ları görünür. Açık proje canlı sahnelerini, diğer projeler kayıtlı sahne listesini ve önizlemelerini gösterir. Liste seçimi açık belgeyi değiştirmez. Bir viewport’u veya **Open Project** düğmesini kullanarak açabilirsiniz. **Open editor** mevcut belgeye döner. **New Project…** klasör ve ilk tuval ayarlarını ayrı sayfada açar. Ad boş bırakılırsa yerel katalogdan otomatik ad üretilir. Aynı ad yeni klasörün ve ilk kompozisyonun adı olur. **Save as Folder Project** kopyanın mevcut sahne adlarını korur.

Üst mod sırası **Home**, **Image Editor**, **2D Graphics & Animation**, **3D Modeling & Animation** şeklindedir. 2D ve 3D girişleri modun galerisini açar. Kartı açmak sahneyi son karesine getirir. Üst çubuktaki **Viewports** düğmesi çalışırken galeriye döner. **New 3D viewport** kullanılmayan bir örnek ad ve 1080 × 1080 px çıktı boyutuyla Modeling’i doğrudan açar. Çıktı boyutunu daha sonra **Render** panelinden düzenleyin.

Etkin projenin 2D ve 3D galerisinde kartın **…** düğmesini, sağ tık menüsünü veya **Shift+F10** kısayolunu kullanın. **Rename…** sahnenin kimliğini korur. **Duplicate** ortak varlıklara bağlı, ayrı düzenlenebilir bir kopya oluşturur. **Delete…** ile silinen 2D sahneyi 15 saniyelik bildirimin **Undo** düğmesinden geri getirebilirsiniz. Etkin sahneyi silerseniz en yakın sahne etkin olur ve projede en az bir 2D sahne kalır. 3D **Remove…** işleminden sonra **Edit → Undo** sahneyi geri getirir.

2D kartı duraklayan veya ayrıldığınız viewport'un son karesindeki kompozisyonu, yakınlaştırma ve çalışma alanı kırpmasından bağımsız olarak gösterir. 3D kartı **Apply & return** sonrasında kayıtlı çıktı kamerası ve render boyutuyla çizilir. 2D çalışma alanında **Mosaic**, yatay ve dikey sahneleri değişken yükseklikte sütunlara dizer. **Grid** eşit kare kartlara geçer. Her iki görünümde yeni sahne üst çubuktaki **New 2D Viewport** düğmesinden açılır. Seçim editör oturumunda korunur. Home ve 3D galerileri kare kart düzenini kullanır. Her kart önizlemenin en-boy oranını ve piksel cinsinden kaynak boyutunu gösterir. Mozaikte çok uzun ve çok kısa görüntüler, kart genişliği ve yükseklik sınırlarına oranlarını koruyarak sığar. Proje kaydında örneklenen görüntüler sahne klasöründeki `preview.webp` dosyasına yazılır. Önizlemeler 256 piksele kadar küçültülür, yalnız görünür kartlar için diskten okunur ve editör geçmişi dışında tutulur. Daha önce önizleme kaydedilmemiş bir sahne tür simgesiyle gösterilir.

Project ağacının başlığındaki veya Recent Projects kartındaki sağ tık menüsü proje adını değiştirir, kaydedilmiş klasörü kopyalar veya onayla Çöp Sepeti'ne taşır. Home’da seçili projenin panelinde **Rename…** ve **Remove from Recent Projects** bulunur. Son projelerden kaldırmak yalnız profil listesini günceller. **Rename project…** görünen adı değiştirir ve klasör yolunu korur. **Duplicate saved project** medyayı, kayıtlı sahneleri, önizlemeleri ve sürümleri aynı üst klasörde yeni proje kimliğiyle kopyalar. Daha yeni düzenlemelerin kopyasını almak için önce **Save Project** kullanın. Çöp Sepeti onayı mevcut proje yolunu gösterir.

## Asset Tree ve sahne dosyaları

**Assets → Asset Tree**, Project panelindeki `assets` ağacına gider. **Raw**, her iki modun ortak kaynak klasörüdür ve yeni klasör projelerinde `assets/raw` olarak açılır. Project panelinin başlığındaki **Raw** düğmesi bu klasörü açar. Finder’dan dosya veya klasörleri Raw’a bırakın ya da sağ tıktaki **Add files…** komutunu kullanın. **2D Mode** ve **3D Mode** kendi medya türlerini ve sahnelerini gösterir. İki modun kullandığı bir varlık kayıtlı kaynağını paylaşır.

Bir dosya veya klasörü **Show in Finder** ile bulun. Kullanıcı dosyalarını ve klasörlerini **Cut**, **Copy** ve **Paste** ile proje içinde düzenleyin. Klavye kısayolları ⌘X, ⌘C ve ⌘V’dir. F2 veya **Rename…** adı değiştirir. Bir öğeyi başka klasöre sürüklemek taşır, Option ile sürüklemek kopyalar. Ad çakışmasında dosyanın üzerine yazılmaz. Kayıtlı sahnelerin ürettiği medya kopyalarının yolları korunur.

Raw veya Project medya grubundaki desteklenen görüntü, ses ve video dosyalarını 2D Canvas’a sürükleyin. Assets panelindeki statik görseller de sürüklenebilir. Bir görüntü boş tuvale bırakıldığında yeni bir katman oluşturur. Video bırakılan konuma, ses etkin zaman çizelgesinin oynatma konumuna eklenir. Projeye önceden alınmış bir dosya aynı varlık kimliğiyle yeniden kullanılabilir. **2D Scenes** ve **3D Scenes** altında sahneyi veya kaynak dosyasını çift tıklayarak ya da Enter ile açın. Sağ tık ve Shift+F10 satır komutlarını gösterir. Seçili öğenin yolu panelin altında görünür.


Klasör projesi kaydedildiğinde her sahnenin kaynak dosyası kendi dizinine yazılır.

- `assets/scenes/2d/<kalıcı-kimlik>/scene.chorono.json` 2D kaynak kompozisyonunu, katmanları, timeline'ları ve varsa oynatma konumunu taşır. Yerel medya proje köküne göre ortak `assets` yollarına başvurur.
- `assets/scenes/3d/<kalıcı-kimlik>/scene.chorono.json` bağımsız 3D kaynağını taşır. Sahnenin `models`, `textures` ve `images` grupları ilgili medya kopyalarını gösterir. 2D içindeki kutulu 3D katmanların kaynağı 2D sahne dosyasındadır.

Klasör anahtarı sahne kimliğinden türetilir ve ad değişince sabit kalır. Küçük `index.chorono.json` dosyası Asset Tree'nin kaynak dosyalarını taramasını sağlar. Proje açılışı, geri alma geçmişi ve sürüm kaydı `content/main.chorono.json` üzerinden devam eder. Sahne dosyaları kaydedilmiş kaynak görünümleridir. Ağaçtan açma, dosyayı içe aktarmadan projedeki canlı sahneye geçer. Önceki `scenes/` dizinindeki 3D medya ve elle eklenen dosyalar erişilebilir kalır.

## Physics Scene üyeliği

**Physics → Rigid → Create Physics Scene** boş bir fizik sahnesi oluşturur.
Sahnedeki çizimler **Add Body** ile seçilene kadar Bodies listesine girmez.
Düşen bir kutuya **Dynamic**, zemine **Ground / Static** rolü verin.
Nesneyi tuvalden seçmek Add Body için onu önerir. Ekleme, rol değiştirme ve
çıkarma ayrı Geri Al adımlarıdır. Üyelik, sahne katmanından ve bake
kanallarından ayrı kaydedilir. Bir bake'i temizlemek Bodies listesini silmez.

Kütle veya yoğunluğu seçip gövdenin sürtünme, sekme ve çarpışma gruplarını
**Edit** ile düzenleyin. **Kinematic** gövde seçili Timeline'ın X, Y ve
Rotation kanallarını izler. **On Impact** seçili dinamik gövde, izinli
bir çarpışma oluşana kadar başlangıç pozunu korur. **Fields & Colliders**
sahnedeki Ground, Collider, Gravity ve Wind yardımcılarını kimlikleriyle bağlar.
Bağlı Gravity, World & Sampling bölümündeki varsayılan yerçekiminin yerini alır.
Wind seçilen etki alanına ivme ekler.

**World & Sampling** altında Timeline aralığı, sabit fizik adımı, örnekleme
FPS ve piksel/metre ölçeği kaydedilir. **Preview** geçici bir hesap işi açar.
İptal ve Discard kaynak sahneyi korur. **Apply bake** sonucu bir geri alma
adımı olarak Timeline'a yazar. Kaydedilen sonuç oynatılırken çözücü tekrar
çalışmaz. **Inspect Bake** kayıt, kaynak revizyonu ve yeniden hesaplama
durumunu gösterir.

## Nesneye görsel atama ve Texture Mode

Quick Appearance veya Properties’te nesnenin **Fill Type → Image** seçeneğini açın. **Assign Image** ile projedeki bir görseli seçin. **Import from File…** dosyayı doğrudan seçili nesneye atar. Assets veya Project’ten kapalı şekil, path veya spline üzerine bırakılan statik görsel dolgu olur. Mesh2D üzerine bırakılan görsel doku olur. Bir görsel katmanına yeni bir görsel bırakıldığında katmanın kaynağı değişir.

**New Image…** seçili nesnenin ölçülerini başlangıç olarak önerir ve Texture Mode’da düzenlenebilir bir tuval açar. Ölçüleri onaylayıp **Apply & return** ile görseli nesneye atayın. Görsel atanmış nesneye çift tıklayarak yeniden Texture Mode’a geçin. Statik görseller her kenarda 4096 piksele kadar özgün çözünürlükte açılır. Aynı varlığı kullanan sahne nesneleri **Apply & return** ile birlikte güncellenir. Sahne geçmişi bu değişikliği Geri Al ve Yinele ile yönetir.

Bir nesneyi silerken bağlı resim, video veya ses için **Delete layers only** ve kullanılmayan medya varsa **Delete layers and remove media** seçenekleri görünür. Paylaşılan varlıklar korunur. Medya kaldırma, Assets kaydını kapsar ve kaynak dosya diskte kalır. Geri Al bütün işlemi tek adımda geri getirir.

Spline’in kapalı konturlarında **Image** ve **Pattern Fill** ortak dolguyu kullanır. Quick Appearance panelinde sığdırma ve desen ölçeği düzenlenebilir. Mesh2D’de **Mesh texture** bölümünden doku seçilir, sığdırma ve örnekleme ayarlanır. **Mesh Appearance** bölümünde dokunun yerleşim, dönüş ve ölçek ayarları bulunur. Görsel atanmışken **Edit Image…** nesneye bağlı kaynağı Texture Mode’da açar.

## Masaüstü menüleri ve geometri

- **File** komutları ikonlu ve pencere içinde kaydırılabilir. **Create**, katman paletinin desteklenen komutlarını şekil, spline, medya ve diğer tür gruplarından açar.
- **Window → Layouts → Animation Layout**, timeline için daha fazla alan ayırır ve Motion Keys ile Animation Modifiers sekmelerini açar. **Reset Panel Layout** varsayılan yerleşimi getirir. Panel görünürlüğü ve ayrı panel pencereleri açılır gruplardadır.
- Sağ dock'ta **Edit** kaynak geometriyi, **Modifiers** modifier yığınını gösterir. Modifiers sekmesinde geçerli taslak ayarlar viewport’ta çizilir. **Execute stack** bunları tek Geri Al adımında kaynağa uygular. Sekmeden ayrılınca kayıtlı sonuç geri gelir. **Exit Edit Mode** Edit panelinde ve viewport’un sağ tık menüsünde bulunur. Çıkışta spline seçili kalır ve Edit panelinden yeniden düzenlemeye alınabilir.

### v0.6.0 masaüstü düzenleme

- Yeni modelleri **3D Modeling → File → 3D Model or Scene…** ile açın. 2D Graphics’in genel dosya içe aktarma komutu modeli eklemeden önce 3D Modeling’e yönlendirir. Önceden kaydedilmiş kutulu 3D katmanlar kendi sahnelerinde açılabilir.
- **Window → Settings…** veya **⌘,** etkin çalışma alanının ayarlarını açar. **General** seçim ve Quick Appearance tercihlerini, **Snap & Grid** hedefleri ve ızgara ayarlarını, **Viewport** görünüm seçeneklerini, **Layout** panel yerleşimini gösterir. **Shortcuts** içinde tuşları ve kullanım bağlamlarını arayabilirsiniz. Viewport hızlı kontrolleri aynı ayarları kullanır. Yeni veya sıfırlanan 2D düzende sağda **Properties**, **Edit** ve **Modifiers** açılır.
- **Set Key** etkin zaman çizelgesinde seçili nesnenin geçerli pozunu kaydeder. Örneğin 0 ms’de Set Key ile ilk pozu oluşturun. İleri bir zamana geçin, nesneyi taşıyın ve ikinci pozu kaydedin. **Auto**, zaman değişiminden sonra yapılan düzenlemeyi anahtarlar. Yeni bir konum kanalına sıfırdan ileride anahtar atıldığında başlangıç değeri 0 ms’de saklanır. **REC**, oynatma sırasında viewport sürüklemesinin son pozunu bırakıldığı oynatma zamanına kaydeder. **Manual** modda yeni kanallar Set Key ile açılır, viewport hâlihazırda animasyonlu konum kanallarını düzenleyebilir.
- Seçili nesnenin viewport’taki konum anahtarlarını sürükleyerek yerini değiştirin. Anahtarın zamanı korunur ve hareket tek Geri Al adımıdır. Görünürlük ayarı, etkin Motion Keys aracını kapatmadan seçili katmanın hareket yolu gösterimini kontrol eder.
- 2D viewport araçları varsayılan olarak soldadır. Üstteki tutamağı sürükleyerek veya tutamak odaktayken ok tuşlarıyla araç çubuğunu dört kenardan birine yerleştirebilirsiniz. Yerleşim uygulama profilinde saklanır.
- Merkezdeki 2D pivot, boyut düzenlemesinde yeni genişliğin ve yüksekliğin yarısına taşınır. Elle ayarlanan pivotlar ve başka animasyon pozlarını kaydıracak pivot değişiklikleri korunur.
- Spline **Point** modunda bir veya birden çok noktayı seçip **Set Key** ile yerel X/Y konumlarını anahtarlandırabilirsin. Başka kareye geçip noktaları taşıdığında **Manual** katman geometrisini ve mevcut anahtarları korur. Yeni pozu **Set Key** kaydeder. **Auto** sürükleme bitiminde, oynatma sırasında **REC** kare ilerledikçe konumları kaydeder. Bézier kolları noktayı takip eder. Nokta türünü değiştirmek konum anahtarlarını korur. Nokta silindiğinde yalnızca kaldırılan nokta ve kollarına ait doğrudan konum kanalları silinir. **Undo** noktayı ve kanallarını birlikte geri getirir.
- Spline **Point** modunda uygun keskin Corner noktasının daire tutamacını içe doğru sürükle. **Fillet** yuvarlar. Sürüklemeye **⌘** veya **Ctrl** basılı başlarsan **Chamfer** köşeyi düz keser. Kesik çizgili önizleme bırakınca uygulanır. **Esc** önizlemeyi iptal eder ve **Undo** uygulanmış işlemi geri alır.
- **Edit & Modifiers** içinde ilk **Edit Spline · Source** satırı asıl Point, Edge ve Object araçlarını açar. Modifier ve efekt satırlarının ayarları panelde açılır. Modifier adı satır ayarından değiştirilebilir. Ekleme ve geçerli ayar değişiklikleri viewport’a hemen yansır. **Collapse stack** hesaplanan sonucu tek Geri Al adımıyla düzenlenebilir geometriye dönüştürür. Parametreleri anahtarlanmış bir yığını birleştirmek için önce modifier anahtarlarını kaldırın.
- Spline düzenleme sırasında modifier listesi seçili alt moda göre filtrelenir. Örneğin Edge modunda iki kenarı seçip **Zig Zag** ya da **Noise** eklediğinizde yalnız o kenarlar değişir. **Zig Zag** için Randomness sıfırdan büyükken Seed tepe desenini değiştirir. **Noise** genlik, ölçek ve seed ile çalışır. Aynı ayarlar aynı çizgiyi üretir.
- Modifier parametresinin yanındaki elmas, Timeline’ın etkin konumuna o değeri ekler. Key’li spline Point’i sürüklemek veya sayısal transform ile taşımak Manual’da **Set Key** için poz hazırlar. Auto etkin anda, REC hareket boyunca karelerde anahtar yazar. Object araçlarının ayarları ilgili ikon seçildiğinde açılır.
- **Weld points** seçilen noktaları kompozisyon pikseli cinsinden yarıçapa göre gruplar ve her grubu ortak merkezinde birleştirir. Kesik çemberler yarıçapı gösterir. **Target Weld** art arda tıklanan iki noktadan ilkini hedef alır. Onay kutusuyla hedefi ikinci noktaya çevirebilirsin. Weld ardışık noktaları veya açık uçları birleştirir. Tek noktada ikiden fazla kenar gerektiren dallar geçerli spline topolojisi oluşturmaz.
- **Break** seçilen iç noktaların hepsini böler ve zaten ayrık olan açık uçları korur. **Fuse** noktaları ortak merkeze taşır ve ayrı bağlantılarını korur.
- Edge modunda **Trim** için kaldırılacak bölümü ve kesici spline’ı, **Extend** için açık ucu ve hedef kenarı seç. İkinci hedefin üzerinde kaynak kesik, sonuç turkuaz çizgiyle görünür. Araç **Esc** veya kendi düğmesiyle kapanana kadar açık kalır. **Connect edges** iki seçili kenar arasına aynı katmanda ayrı bir Object olarak düzenlenebilir bağlantılar ekler. Her kaynak işlemi tek **Undo** ile geri alınır.
- **Settings → General → Quick appearance** seçili Basic Shape, spline veya Mesh2D katmanının yanında görünüm kontrollerini gösterir. Şekillerde köşe yarıçapı ve kontur, spline’larda paylaşılan boya ve kontur uçları, Mesh2D’de doku ve örnekleme ayarları bulunur. Başlıktaki tutamacı sürükleyerek paneli editör penceresinde taşıyabilirsin. Tutamaca sağ tıklamak veya Home tuşuna basmak paneli seçili nesnenin yanına döndürür. Kısa tıklama paneli kapatır ve görünüm düğmesini seçili nesnenin yanındaki varsayılan konumda gösterir. Bu düğme ve sağ tık menüsündeki **Show Quick Appearance** paneli aynı konumda tekrar açar. Panel kapalıyken katman seçimi paneli kendiliğinden açmaz. Sayı alanları editörün yatay sürükleme ve fx kontrollerini kullanır.
- Beş dolgu gradyanı türünde kompozisyondaki kılavuz ve Properties önizlemesi aynı renk duraklarını düzenler. Çizginin boş bir yerine tıklamak o konumdaki renkle yeni bir durak ekler. Renkli kareleri sürüklemek durak konumunu, iki durak arasındaki elması sürüklemek renklerin eşit karıştığı konumu değiştirir. Editör, gradyan değişikliğini sürükleme sonunda tek Geri Al adımı olarak kaydeder. Kaynak JSON’daki isteğe bağlı `midpoint`, sonraki durağa göre 0–1 arası kesirdir ve varsayılanı 0,5’tir.

- **Edit** menüsünde geçmiş, pano, **Duplicate** ve **Delete** komutları bulunur. Bir katman seçip **Tools** menüsünden **Clone Tool**, **Array Tool**, **Array Along Path**, **Array Grid** veya **Mirror Tool** açabilirsiniz. Bağımsız kopya ve görünümü kaynağa bağlı instance seçenekleri vardır. Grid satır ve sütunları ayrı vektörlerle dizer. Path, kaynağın açısını koruyabilir veya teğeti ya da normali kullanabilir. Açı ofseti derece cinsindendir. Önceden kaydedilen teğet seçimi aynı yönü verir. Array önizlemesi belgeye yazmaz ve Apply işlemi tek Geri Al adımıdır.
- **Window → Settings → Menu icons** etkin çalışma alanının menü komutlarını ve açılır gruplarını listeler. **Filter commands** ile komutu bulun ve simgeyi fareyle veya ok tuşlarıyla seçin. **Create** ve tuvaldeki **Add** aynı simgeyi kullanır. **Use default** seçili komutu, **Restore all menu icons** tüm çalışma alanlarını sıfırlar. Uygulama yalnızca yerleşik SVG simgelerinin adlarını cihazda saklar. Bu tercih proje içeriğini, kısayolları ve Geri Al geçmişini etkilemez.
- **Effects → Motion Blur** önizlemesi GPU örnek sayısını 12, örnek tuvalinin uzun kenarını 720 px ile sınırlar. Kapanma aralığı ve çıktı çözünürlüğü aynı ayarlardan gelir. Örneğin 1920 × 1080 ve altı izde GPU önizlemesinin örneklediği piksel sayısı 49.766.400’den 3.499.200’e iner. Bu hesap örnek yüzeyi işini gösterir. Çıktı eski örnek yoğunluğunu kullanır.
- **Bake Motion Blur** kilitsiz, kırpılmamış ve 2D kökteki bir şekil, metin, görüntü, path veya spline üzerinde çalışır. Bir timeline’da farklı konum değerleri ve doğrudan transform anahtarları gerekir. Uygun olmayan katmanda nedeni görünür. Bake gecikmeli, azalan opaklıklı ve düzenlenebilir katmanlar oluşturur. **Clear Motion Blur Bake** bu katmanları kaldırıp canlı etkiyi geri getirir. Canlı GPU birikimi ile katman izlerinin görünümü arasında fark olabilir.

**30 Kasım 2026 macOS ARM64 kabulü** `codex/editor-v0.6.0` dalında `b4e6f316` tabanlı çalışma ağacı 714 dosyada 5.127 Vitest ve yedi native proje testinden geçti. MCP ve Next derlemeleri ile yerel Electron paketinin imza doğrulaması tamamlandı. Ayrı profillerde düzenleme ve Project Assets senaryoları geçti. Paketli test, kaydedilen ilk ve son konumu, viewport anahtar hareketini, bakılan 500 ms karesinde canlı Motion Blur piksel farkını ve Bake/Clear sonrası kaynak katmanları denetledi. Aynı GLB dosyası 2D genel içe aktarmada yönlendirildi ve 3D Modeling içinde açıldı. Raw dosya işlemleri, medya bırakma ve sürüm geri yükleme de doğrulandı.

**Kabul testi** Paketli macOS uygulamasındaki düzenleme akışı `node packages/desktop/editor-quality-smoke.mjs` ile tekrarlanır. Ayrı bir çıktı dizini kullanılıyorsa `CHORONO_DESKTOP_OUTPUT_ROOT` hem derleme hem test komutuna verilir.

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


## Dinamik ayarlar ve otomatik yedekler

- Ayarlar penceresi ve çalışma alanı katkıları `src/components/desktop/settings`
  altında bulunur. Pencere navigasyonu ve odağı yönetir. Kontroller mevcut
  özellik sahiplerine yazdığı için hızlı kontroller de aynı değeri gösterir.
- Görünüm, seçim, snap ve panel tercihleri editör profiline aittir. Sahne
  kalibrasyonu 2D'de mevcut ölçüm komutunu, 3D'de model taslağını kullanır.
  3D değişiklikleri Apply ile ana geçmişe geçer. Cancel taslağı bırakır.
- 2D kompozisyon koordinatları piksel, Texture Edit ızgarası görüntü pikseli,
  UV koordinatları normalize ve 3D sahne koordinatları metredir. Gösterim
  birimi ve fiziksel kalibrasyon ölçüm etiketlerine uygulanır. İçe aktarılan
  3D örneğin kalibrasyonu açık bir sahne işlemidir.
- Viewport bölmeleri ve dock yerleşimleri ayrı tercihlerdir. Reset etkin
  yerleşimle çalışır. Animasyon yerleşim hazır ayarı 2D'ye aittir.

### Klasör projesi yedeğini açma

**Files & Backup** altında **Back up folder projects** seçeneğini açın.
Varsayılan aralık 15 dakika ve saklama sayısı proje başına 10 kopyadır.
Masaüstü uygulaması açıkken, kaydedilmiş son sürümden farklı uygulanmış bir
revizyon varsa yedek alır. Proje ağacında **Versions → Automatic Backups** altından
bir yedek seçip **Open Backup** komutuyla içeriğini editörde inceleyin.
**Save Project** etkin editör içeriğini ana proje dosyasına kaydeder.

Yerel çökme kurtarma ve manuel sürüm kayıtları mevcut girişlerinden
kullanılır. Yedekler klasör projesinin taşınabilir sahne arşivini ve sınırlı
geçmişi saklar. Gömülü medya arşivde, HDRI kaynakları mevcut proje deposunda,
harici bağlantılar kaynak referanslarında kalır. Gerekli bir HDRI kaynağı
eksikse yedek hata durumuna geçer ve önceki kopyalar korunur. Geçerli arşivler
mevcut 64 MiB native sınırına ve taşınabilir dosya doğrulamasına tabidir.
Yönetilen kopyalar `versions/automatic` altında dizine kaydedilir. Saklama
temizliği yalnızca bu dizine kaydedilen yedekleri kapsar. İlk atomik yazım
için proje biriminin sabit bağlantı desteği gerekir.

### Diğer yüzeyler

| Yüzey | Davranış |
| --- | --- |
| Inspector, Timeline, FX | Mevcut sahne, Viewport, Timeline ve Render sahipleri kullanılır. Ölçüm birimi sahne geçmişinden geri alınabilir. |
| Wire Parameters, State Machine | Masaüstü profil alanları ve otomatik yedekler editör altyapısıdır. Bilinen sahne parametreleri mevcut kanallarından düzenlenebilir. |
| MCP, SceneAPI | Mevcut özellik sözleşmeleri geçerli. 2D ölçüm işlemleri mevcut ölçüm araçlarını kullanır. Ayarlar profiline ve native yedekleme komutlarına dış erişim bu teslimin kapsamı dışındadır. |
| Önizleme, save/reopen, Player, export | Yerel profil viewport'u etkiler. Sahne değerleri mevcut taşınabilir kaynak biçiminden yüklenir. Player ve export geometri ölçeği mevcut sahne verisini izler. |

MAXScript, Radiosity ve Max Containers uyarlamaları kapsam dışındadır.
SceneAPI için ayar yüzeyi, kısayol düzenleme ve Assistant/MCP sunucusu
yönetimi ayrı teslimlerdir.
### 4 Aralık 2026 kabulü

`codex/editor-v0.6.0` dalındaki `efa230c2` tabanlı çalışma ağacında
805 dosyadaki 5.595 Vitest testi ve sekiz native proje deposu testi geçti.
Birleşik Vitest çalıştırmasında dört işçi ve 20 saniye test zaman aşımı
kullanıldı. MCP ve Next derlemeleri ile yerel macOS paketi tamamlandı.

Paketli `desktop:smoke -- --settings` senaryosu 1440 × 900, 1280 × 800 ve
820 × 560 pencerelerde klavye odağını ve Ayarlar bölümlerini doğruladı. 2D
Snap değeri yeniden açılışta okundu. Texture Edit, Modeling, UV ve Render
etkin bağlamları gösterildi. 3D sahne birimi için Undo/Redo, snap adımından
bağımsız görünür grid ve Inspector'ın ayrı pencereden tekrar dock edilmesi
doğrulandı. Zamanlayıcı ve proje deposu testleri aynı proje içindeki sahne
geçişlerini, eski yakalamanın iptalini, disk hatasını ve katalog kontrollü
saklamayı kapsadı.
