# Masaüstü 3D Import, Render ve Export

**3D Modeling → File → Import → 3D Model or Scene…** içe aktarmayı başlatır. Masaüstü dosya seçicisinden gelen kaynak, Chorono Render dönüştürücüsünde hazırlanır ve editörün mevcut 3D import komutuna girer. Uygun formatlar kurulu paket tarafından bildirilir. BLEND/ZIP seçimleri ve dönüşüm uyarıları içe aktarma sırasında görünür.

**3D Modeling → Render** çekim kamerasını, ortamı, HDRI’yi, cihazı, kaliteyi ve üretilecek kare aralığını seçer. Aktif taslaktan dondurulan pozlar, seçili klibin yerel milisaniye zamanında örneklenir. Kuyruk kaynak hash’lerini, profil ve cihazı, çözünürlüğü, FPS’i ve üretilen karelerin hash’lerini saklar. İşler masaüstü sürecinde çalışır. Yarım kalan işler doğrulanmış karelerden sürdürülebilir. HDRI, taslak aşamasında kullanıcı profilinde tutulur ve klasör projesi kaydedilirken `assets/other` dizinine alınır. CPU, Chorono Render’ın ortam aydınlatması yaklaşımını kullanır. GPU, HDR ortamını ve istenirse arka planı kullanır.

**Render View** içinde **Scene View** kamera ve kadraj hazırlığına, **Render Queue** işlere ve hesaplanan karelere erişim sağlar. **Render engine** ilk ayardır. Clustered WebGPU ve Chorono Geometry, PBR ve Standard AA kullanır. **Camera and frame** bölümündeki Image, Film ve Social kartları temel boyutu seçer. Çarpanlar temel boyuta uygulanır. Kenar başına 32–2048 px dışındaki sonuçlar devre dışı görünür. Genişlik ve yükseklik değişince Safe Frame sahne görünümünü yeni oranda çerçeveler.

**Objects** kapsamı açık
sahneyi, seçili modeli veya seçili model hariç sahneyi yakalar. Scene Explorer’da
bir primitive veya içe aktarılmış model seç. Modeli şeffaf çekmek için **Selected
model · transparent** ve **CPU · Embree** kullan. Paketli WebGL2 yakalaması opak
bir framebuffer kullanır. Kamera ve ışıklar aynı kaynaktan örneklenir. Çıktı
filtresi yakalama kopyasına uygulanır ve sahnedeki nesne kaynakları yerinde kalır.

Render yakalamasında sahne kamerası, içe aktarılan modeldeki kameralardan
önce yazılır. CPU ve GPU yakalama aynı kamerayı kullanır.
Kuyruk kartı tek işi temsil eder. Animasyon işinin üretilmiş kareleri kare
seçiciyle gezilir ve **Open Export** bu seçimi teslim alanına taşır.
Önizleme, iş kayıtlarındaki hash’i doğrulanan PNG karelerini okur.
CPU · Embree çalışırken Render Queue doğrulanmış kısmi PNG’yi ve motordan
gelen bucket koordinatlarını gösterir. İlerleme işlenen bucket’larla birlikte
toplam kareleri sayar. GPU görüntüsü her tamamlanmış karede güncellenir.

**Source range → Camera sequence** içinde her çekimin kamerasını ve sıfırdan başlayan kaynak kare aralığını gir. Yukarı ve aşağı düğmeleri teslim sırasını değiştirir. Örneğin Camera 1 için 0–10 ve Camera 2 için 10–20 girildiğinde ilk çekim 0–9'u, ikinci çekim 10–20'yi üretir. Toplam 21 kare tek işte yazılır. Kare gezgininde kamera adı ve kaynak kare görünür. **Rerender…** çekimleri ve sıralarını geri yükler. Kare örnekleme zamanı `kaynak kare × 1000 / FPS` milisaniyedir. Uygulanmış parçacık kareleri eski okuyucuyla aynı fizik tick’lerinden alınır. İş kapsamı masaüstü kuyruğuna aittir. MCP tek kare girdisi kendi sahne kamerasını kullanır.

**3D Modeling → Export** hesaplanmış sonuçları gösterir. Solda çıktı kitaplığı,
ortada birleşik kare, altta katmanlar ve sağda çıkış ayarları bulunur. **Scene
without selected model** çıktısını Base’e, şeffaf model çıktısını Object’e ekle.
Klip başlangıcını ayarla veya aynı kamera ve kare boyutu için **Align to base**
kullan. Önizleme ve kodlama aynı kare örneklemesini ve alpha birleşimini kullanır.
Birleşik sonuç PNG, PNG dizisi ZIP, MP4/H.264 veya WebM/VP9 olarak teslim edilir.
Tek iş teslimi ayrıca JPEG, WebP ve mevcutsa ham RGBA32F sunar. Sıralanan klipler
sahne kapsamındaki `composition.json` dosyasına sabit iş kimlikleriyle yazılır.
Kodlama kareleri hedef diskte geçici alana toplar, başarılı çıktı dosyasını
atomik olarak yayımlar ve geçici kareleri temizler.

Çıktı kitaplığında Liste, Detay ve Küçük Resimler görünümleri bulunur.
Önizleme boyutu, sürüklenebilen ayırıcı ve görünüm seçimi kullanıcı profiline
aittir. Kuyrukta veya kitaplıkta tamamlanmış bir sonucun **Rerender…**
eylemi kamera, ortam, motor, kapsam ve kare aralığını Render ayarlarına
yükler. Kullanıcı **Render** düğmesine bastığında güncel sahne tekrar
yakalanır. Eski kayıtta kamera kimliği yoksa mevcut kamera kullanılır.
HDRI yerel önbellekte yoksa masaüstü işlemi, aynı sahnenin tamamlanmış
işinde saklanan dosyayı SHA-256 doğrulamasından sonra önbelleğe geri alır.
**Move output to Trash** tamamlanmış ve durdurulmuş işleri macOS Çöp Sepeti’ne taşır. Export timeline’ındaki klipler bir çıktıyı kullanıyorsa ilgili katmanlar bildirilir. Bu durumda önce başvurulan klipleri timeline’dan çıkar.

Mevcut 3D geometri teslimi **File → Export 3D file…** girişinden açılır.
GLB o anki pozu taşır ve diğer biçimler kurulu dönüştürücüye bağlıdır.

Klasör projesindeki işler `output/render` altında sahne kapsamına yazılır.
**Save to project** geçici işi aynı disk üzerinde yayımlar. **Save outputs to
project automatically** tamamlandığında aynı işlemi yapar. Yayımlanan iş,
proje ağacında **Render Output → Sekans → Kamera → Çıktı** altında görünür.
İş kimliği aynı kaldığı için Export klipleri taşınan kareleri açmaya devam
eder. Klasöre kaydedilmemiş projelerin işleri uygulama profilinde kalır.

Çıktıyı çift tıklayarak Beauty görüntüsünü aç. CPU çıktısında **Alpha**
kanalı, PNG’nin alfa kapsamasını gri tonlarda gösterir. **Send to Image
Editor** seçili kareden düzenlenebilir bir görüntü açar. Beauty ve mevcutsa
Alpha ayrı katmanlar olarak eklenir. Depth, Normal ve Object ID için motorun
ayrı kanal üretimi gerekiyor. Editör modeli olarak açılan dosyalarda mevcut
16 MiB GLB sınırı uygulanır.

Sahne kimliği kaydedilmeden oluşturulan eski işler Render Queue ve Export
kitaplığından açılabilir. Proje ağacı, sahne kimliği olan yayımlanmış işleri
gösterir.

### Scene View, kuyruk seçimi ve teslim süresi

Scene View, Safe Frame açıkken sahneyi aynı optik merkezden geniş görünümde
çizer. Kadrajın dışı düşük opaklıkta görünür. Geniş görünümün yüksekliği
kadraj yüksekliğinin (k) katı olduğunda perspektifte
`tan(FOV / 2)`, ortografikte görünüm yüksekliği (k) ile çarpılır.
Merkezden kırpılan bölge böylece normal kadrajla aynı piksel ölçeğini
kullanır. Çıktı yakalaması sahne kamerasını istenen piksel boyutunda
örneklemeye devam eder. Sağdaki render kamerası önizlemesi o kameranın
kayıtlı görüşüne geçer.

3D viewport odaktayken **C** seçili kameraya veya sahne kamera listesine
gider. **Shift+C** mevcut görünümden kamera oluşturur. **Settings → Shortcuts**
bu iki tuş atamasını düzenler. Atamalar kullanıcı profiline yazılır. Aynı
bağlamda kullanılan bir tuş seçildiğinde ayar ekranı çakışan komutu gösterir.
Kenar düzenlemede **Shift+C**, 3D Teknik El Kitabı §7.7 ve Edit/Modifier
E01’deki mevcut Kenar Bağla komutuna gider. Bağlam testi kamera ve kenar
komutlarını ayrı ayrı doğrular. Connect kesim oranı `i/(k+1)` korunur.

Render Queue’da **Shift + tık** veya **Shift + ok** sıralı seçim, **⌘/Ctrl +
tık** ayrı öğe seçimi yapar. Birden çok seçili iş karşılaştırma alanında ilk
tamamlanmış karesiyle gösterilir. Seçim özeti PNG ve varsa RGBA32F dosya
boyutlarını toplar. **Temporary files** geçici işlerin kaynak, çıktı ve ara
dosyalarının uzunluklarını toplar. Toplu işlem ve karttaki düğme macOS Çöp
Sepeti’ne taşır. Kuyruk ve yerel komut, Export timeline başvurularını ve
çalışan işleri doğrular. Karma seçimde yalnızca uygun işler taşınır.

**Camera sequence** ilk çekim satırını açar. **Play sequence** ve kaydırıcı,
kamera kesmelerini düzenleme viewport’unda örnekler. Örneğin 30 fps’de
0–10 ve 10–20 çekimlerinde, 11. çıktı karesi ikinci kameradan
`10 × 1000 / 30 = 333,33 ms` anına bakar. **Exit preview** özel görünümü
kapatır. Önizleme sahne kaynaklarını veya final kuyruğunu değiştirmez.
Render yakalama uygulanmış parçacık önbelleğini önceki doğrulanmış okuyucuyla
tüketir. Yeni işler için varsayılan Sky Color `#8bbce8` değeridir.

Export timeline’a eklenen tek karelik yeni iş **2 saniye** tutulur
`2 × kompozisyon FPS` kare. Klip kenarlarını sürükleyerek, odaklı kenarda
ok tuşlarına basarak veya **Still duration (frames)** alanından süreyi
değiştir. Klipler aynı katmanda birbirinin üzerine taşmaz. Önceki
kompozisyonlar kayıtlı sürelerini korur.

Bu işlemler masaüstü Render ve Export arayüzüne aittir. Kısayollar
uygulama profiline, kompozisyon süreleri mevcut kompozisyon kaydına yazılır.
Wire, State Machine, SceneAPI veya MCP sahne şemasına yeni alan eklenmez.

## Derleme ve doğrulama

Yerel `npm run desktop:build` Apple Silicon paketini üretir. Yayın derlemesi `npm run desktop:build -- --release` ile macOS ARM64 ve x64, Windows x64 ve Ubuntu x64 üzerinde kendi işletim sistemi ve işlemci mimarisinde çalışır. Çıktı dizini `CHORONO_DESKTOP_OUTPUT_ROOT` ile verilir.

Paketleme, `chorono-render` deposunun temiz `a0730fd` revizyonundaki çalışanları ve aynı makinede `cmake --install` ile `build/install` altına kurulan CPU renderer ile TBB dosyalarını kullanır. Repo yolu `CHORONO_RENDER_CHECKOUT` ile değiştirilebilir. `CHORONO_PORTABLE_ASSIMP` taşınabilir Assimp ikilisini, `CHORONO_BLENDER_APP` açılmış Blender dağıtımını, `CHORONO_PORTABLE_FFMPEG` taşınabilir FFmpeg ikilisini gösterir. macOS yerel derlemesi Blender ve FFmpeg için mevcut uygulama ve Homebrew yollarını kullanabilir. H.264 ve VP9 desteği paketlenen FFmpeg ile doğrulanır. 2D MP4 çıktısını macOS’ta AVFoundation, Windows ve Ubuntu’da paketlenmiş FFmpeg kodlar.

`npm run desktop:build` sonrasında `npm run desktop:smoke -- --render-3d`
OBJ içe aktarma, HDRI ile CPU sekansı, WebGL2 Toon kare ve tek modelin CPU
şeffaf çıktısını denetler. Test ayrıca katmanlı önizleme, MP4 teslimi ve eski
tek iş formatlarını kontrol eder. Kitaplık görünümleri, boyut ayarları ve
10 karelik bir işin kayıtlı HDRI ile yeniden render edilmesi de doğrulanır.
Tarayıcı ve mevcut MCP tek kare yolu kendi
yerel servis sözleşmesini, Timeline model örnek zamanını kullanır.
Yerel iş kapsamı ve katmanlı teslim komutları masaüstü IPC yüzeyindedir.
Wire, State Machine ve SceneAPI model kaynak sözleşmeleri bu akıştan bağımsızdır.

Simülasyon ve Deformasyon Kitapçığı 1.1, s.6, 12 ve 20’deki kaynak,
çözücü ve çıktı ayrımı korundu. Tek model yakalaması geometrik çıktı
filtresidir. Sahne ve model hariç yakalamalar mevcut uygulanmış parçacık
okuyucusunu kullanır ve canlı çözüm başlatmadan önceki tam fizik tick’ini
okur. Zaman örnekleme testinde 30 fps’de 30 kare ve 60 fps’de 60 kare,
30 fps’lik üst üste gelmeyen klip sıralamasında toplam 60 çıktı karesi verir.

30 Kasım 2026 macOS ARM64 kabulünde paketli editörün OBJ girişi, HDRI, CPU ve WebGL2 çıktıları ve PNG, RGBA32F, MP4, WebP, WebM ile PNG ZIP teslimleri geçti. Paketli Blender, Assimp ve 3MF adaptörüyle FBX, DAE ve 3MF dosyalarının dışa aktarımı ve yeniden içe aktarımı doğrulandı. Editörün 4.641 testi, MCP derlemesi ve masaüstü paket derlemesi geçti.

6 Aralık 2026 macOS ARM64 doğrulamasında 5.828 depo testi, MCP derlemesi
ve Next üretim derlemesi geçti. İzole masaüstü testinde içe aktarılmış
OBJ’nin CPU şeffaf çıktısı, katman görünürlüğü, saklanan timeline’ın
yeniden açılması, dekoderle okunan 10 karelik MP4 ve File menüsünden
GLB teslimi doğrulandı. Kitaplık güncellemesinden sonra 5.828 test yeniden
geçti. Ayrı masaüstü paketinde 10 karelik işin ayarları açıldı ve profil
önbelleği boşken işteki HDRI ile aynı aralık yeniden üretildi.

Aynı gün Render çalışma alanı kabulünde Instagram Story kadrajı 0,5×
ölçekte 540 × 960 px olarak görüntülendi. CPU, iki kamera için 21 kare
üretti. Kesmenin iki yanındaki PNG özetleri ve çözümlenmiş pikseller
farklıydı. Test ayrıca sıralamayı, ayarların geri çağrılmasını, geçici ve
yayımlanmış işleri, timeline başvurusuna bağlı silme kontrolünü ve proje
ağacından Beauty ve Alpha katmanlarının açılmasını doğruladı. Ayrı 1024 ×
1024 CPU deneyinde kısmi PNG’nin özeti doğrulandı ve ara görüntüde
4096 bucket’ın 204’ü tamamlanmıştı. Depo koşusunda 5.831 test,
MCP derlemesi ve imzalı macOS paket derlemesi geçti.

6 Aralık 2026 çalışma alanı iyileştirmeleri kabulünde son imzalı macOS
paketiyle kadraj dışındaki sahne pikselleri, tek tıkla kameraya dönüş,
kısayolun kullanıcı profiline kaydı, klavye aralığı ve tekil çoklu seçim,
korunan ve kaldırılabilir işlerle toplu Çöp Sepeti işlemi, 21 karelik
sekans önizlemesi ve gerçek kamera kesmesi doğrulandı. Export testinde
30 fps’de varsayılan 60 karelik sabit klip fareyle uzatıldı ve düzenlenen
10 karelik MP4 ayrı bir dekoderle sayıldı. Geçici boyut deneyinde
13 B yakalama, 17 B PNG ve 23 B CPU ara dosyası 53 B verdi. Depo
koşusunda 5.834 test ve MCP derlemesi geçti.
