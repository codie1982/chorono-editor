# Masaüstü 3D Import, Render ve Export

### Yerel CPU PBR · v0.6.4

1. **3D Modeling → Render → Local → CPU · Embree → PBR** altında **HDRI + Specular GI** seçin. HDRI ekleyin veya sahne ışığı kullanın. HDRI bulunmazsa ortam siyahtır. Ortam aydınlatması şeffaf arka planda da çalışır. Vekil güneş ve stüdyo göğü devre dışıdır.
2. Ek yüzey sayısı 0–4, HDRI ve dikdörtgen ışık örnekleri 1–64 aralığındadır. Başlangıç değerleri 2, 2 ve 1. Sobol örneklemesi ve dört bağımsız ön örnekle kamera bütçesini en çok dört katına çıkaran **Adaptive sampling** ayrı seçeneklerdir. Uyarlama açıkken **Extra samples for glossy surfaces** ile 1–4096 arasında alt sınır seçilebilir. Başlangıçta kapalıdır. Etkinleştirildiğinde önerilen değer 1024’tür. Ön ışınlardan biri pürüzlülüğü 0,2 veya daha düşük bir yüzeye ulaşırsa alt sınır dört katı aşabilir. Geniş parlak yüzeylerde süre belirgin biçimde artabilir. OIDN açıkken filtre, aynı yüzeydeki kararlı parlama ayrıntısını korumak için yerel renk farkını da kullanır. Uyarlamayı kapatmak kayıtlı alt sınırı kaldırır.
3. **Full-frame denoise · OIDN** için yerel motorun 2.5.0 CPU desteği gerekir. Kuvvet 0–1, açılışta 0,8. Ön filtrelenmiş albedo ve normal, hızlı rehber ve yalnız renk modları vardır. Varsayılan işlem her kareyi bağımsız filtreler. **Temporal denoise** aynı planın önceki karesini de kullanır. Küçük parlak noktalar değişebilir. **Render Layers → Raw Beauty** ile karşılaştırma karesini saklayın.
4. **Contact AO → Bind selected slot** tek bir içe aktarılmış yüzeye bağlanır. Geçerli bir glTF occlusion haritası ve kararlı instance, node ve slot kimlikleri gerekir. Kuvvet 0–1. Eşleme her pozda denetlenir. Yalnız dolaylı mat katkı azalır. **Sampled AO** bağımsız erişim ölçümüdür ve Beauty'yi değiştirmez. Yarıçap sahne birimiyle girilir.
5. Ham doğrusal RGB, `primary + directD + directG + indirectD + indirectG + contactDelta` toplamıdır. Filtreli RGB için `denoiseDelta` ekleyin. İki fark kanalı da işaretlidir. Önizlemede gri sıfırı gösterir. Ham RGBA ve farkların alfa kapsamı korunur. Katman ZIP'i float veriyi taşır.

### Hareketli görüntüde Temporal denoise

**HDRI + Specular GI → Full-frame denoise · OIDN → Temporal denoise**
seçeneğini açıp bir kare aralığı veya kamera sırası işleyin. Kayıtlı işte
`transport.temporal: true` ve sıfırdan büyük `transport.denoise`
gerekir. Kuvvet sıfırlanınca panel geçmiş seçimini kaldırır. Eski dosyalar
ve kapalı seçim kareleri bağımsız işler. Sadece yerel CPU PBR desteklenir.
Eski motorlar destek bildirmez ve istek render başlamadan reddedilir.

- İlk karede, her kamera kesiminde ve tek karede yalnız uzamsal filtre
  uygulanır. Aynı kameraya dönüşte de yeni plan başlar. Yarım iş sürdürülürken
  sıra, eksik planın ilk pozundan yeniden hesaplanır. Tamamlanan önceki
  planlar korunur. Geçici dosyalar iş sonlandığında kaldırılır.
- Önceki poza geri yansıtma, kararlı nesne, malzeme yuvası ve grup kimliğine
  dayanır. Yeni görünen alan, yüzey sınırı, saydamlık ve kuvvetli değişimler
  geçmiş katkısını sınırlar. Yavaş değişen ışıkta küçük bir gecikme olabilir.
  Hızlı parlamaları ve göz kapaklarını **Render Queue** üzerinden denetleyin.
- `Raw Beauty` ve alfa korunur. `denoiseDelta` iki adımın toplam RGB
  düzeltmesini içerir. Yalnız zamansal etkiyi karşılaştırmak için aynı
  örnekleme ve OIDN ayarlarıyla kutuyu kapatıp aynı planı işleyin.
- Kamera, dünya uzayındaki köşeler ve piksel başına 40 bayt için kare başına
  192 MiB geçici kayıt sınırı vardır. Yerel veri geçişi kare başına en fazla
  4.194.304 piksel kabul eder. 4K UHD bu sınırları aşar. Daha küçük çıktı
  seçin veya özelliği kapatın. Önceki ve güncel kayıt bellekte birlikte
  bulunabilir. Modelin kaynak hareketi ve malzemeleri değiştirilmez.
- Ayar sahneyle kaydedilir. MCP `start_model3d_render` ve QuickJS
  `scene.render` bu iş profilini paylaşır. Bu seçimde Timeline, FX,
  Wire Parameters ve State Machine kanalı yoktur. Canlı görünüm, GPU,
  sunucu ve Player filtreyi çalıştırmaz. Hesaplanmış kare dizisi mevcut
  dışa aktarma ve oynatma yolunu kullanır. Toon geçmişi ayrı kalır.

**HDRI kaynaklı tekil parlak noktalar.** CPU v2, çok parlak bir HDRI
pikselinin komşulara yayılan ışığını örnekleme yoğunluğuna da katar.
Bu işlem OIDN kapalıyken de çalışır. **Adaptive sampling** açık ve
taban örnek sayısı 256'nın altındaysa etkin HDRI altında, dağınık
katkısı olan pürüzlü yüzeye ulaşan ilk dolaylı yansımanın çok dar
parlaklık dağılımı genişleyebilir. Bu yaklaşım yoğunlaşmış dolaylı ışığın
şeklini yumuşatabilir. Keskin ışık desenlerini karşılaştırmak için sabit
örnekleme kullanın. Doğrudan görülen yüzeyin pürüzlülüğü ve kayıtlı
malzemeler korunur. Eski ve yeni motor farklı ışınlar seçer. Aynı çekimin
karelerini tek motor sürümüyle oluşturun.

**Parlak yüzeyde gürültü azaltma.** CPU PBR'de **Adaptive sampling**,
**Extra samples for glossy surfaces** ve **Full-frame denoise · OIDN**
birlikte etkinse filtre dağınık ışığı ayrı hesaplar. Aynı yüzeydeki karşılıklı
komşuların ışık farklarını kullanır. Yansıma, merkez pikseldeki örnekten
alınır. Piksel farklı malzemeler içeriyorsa veya kapsamı kısmi ise renk
korunur. Yalnızca ayna gibi davranan alanlar önceki OIDN hesabını sürdürür.
Ek kılavuz 6 bayt/piksel tutar. Toplam film bütçesi 512 MiB sınırını
aşacaksa önceki hesap kullanılır. Kılavuz verisi proje dosyasına kaydedilmez.

Filtre kuvveti son farkı bir kez çarpar. Kapalıyken ek işlem yapılmaz.
Aynı ayar ve ışınlarla kaydedilen ham görüntü, alfa ve ışık kanalları
değişmez. Yeni bir Inspector, Timeline, Wire, FX, State Machine veya SDK
alanı yoktur. Desktop'ın hazırladığı işler, MCP ve Script ile oluşturulmuş
mevcut render ayarlarını aynı motor üzerinden uygular.

**HDR dosyalarını taşıma.** Desktop klasör projesinde HDR dosyası
`assets/other/chorono-hdr-<sha256>.hdr` adıyla saklanır. Kopyalama sırasında etkin
ve pasif 2D sahnelerdeki 3D katmanlarla proje içindeki 3D sahneler taranır.
Bayt özeti yeniden doğrulanır. Kaynak dosya bulunamazsa eksik kopya teslim
edilmez. Yalnız sahne JSON'unu taşımak HDR baytlarını taşımaz.

**İnce saydam yüzeyler.** CPU PBR diffuseGlossy ışık yollarında üst üste
gelen iki %50 kapatıcı kartın doğrudan görünürlüğü 0,25 olur. Maskeli
yüzeyler eşik kuralını korur. Bu model cam kırılması veya hacim hesabı
yapmaz. V5 doğrusal Toon konturlarında kısmi piksel kapsamı kenarları
yumuşatır. Bu davranış yeni bir Timeline alanı açmaz.

`settings.transport` sahneye kaydedilir. Eski projeler alan yokken aynı şekilde çalışır. Seçenekler render işi boyunca sabittir. Timeline, FX, Wire Parameters, State Machine ve canlı Player'da ışık hesaplaması eklenmedi. Uygulanmış PNG ve sekanslar mevcut oynatma yolunu izler. GPU, Toon, eski GI ve sunucu için bu profil kullanılamaz. Eski motorda veya eksik filtrede açık hata döner. [MCP ve Script örneği](../../../skills/chorono/references/media-and-output.md#desktop-cpu-transport) yerel yetenek sorgusunu ve girişleri gösterir.

Masaüstü derlemesi [sabitlenen Render kaynağını](revision.mjs) ve onun `build/install` dizinini kullanır. OIDN için motoru `-DCHORONO_OIDN_ROOT=/mutlak/yol/sdk` ile derleyip kurun. `transport-capabilities` çıktısında `oidn` değeri `2.5.0` olmalıdır. Bağımlılık ve lisanslar masaüstü paketine kopyalanır. `CHORONO_TEST_TRANSPORT=/mutlak/yol/runtime npx vitest run src/lib/model3d/render/transport.native.test.ts` gerçek işçi, HDRI, malzeme bağlama, CPU motoru ve ham kanal denetimini çalıştırır.

**3D Modeling → File → Import → 3D Model or Scene…** içe aktarmayı başlatır. Masaüstü dosya seçicisinden gelen kaynak, Chorono Render dönüştürücüsünde hazırlanır ve editörün mevcut 3D import komutuna girer. Uygun formatlar kurulu paket tarafından bildirilir. BLEND/ZIP seçimleri ve dönüşüm uyarıları içe aktarma sırasında görünür.

**3D Modeling → File → Import → Optimize and Import GLB…** tek dosyalı
yoğun GLB'yi yerel işçide sadeleştirir. Önizlemeyi onayladıktan sonra
normal model okuyucusu sonucu denetler. [Mesh Optimize](../../../src/lib/model3d/modeling/README.md#m14--mesh-optimize-v1)
yerel nesnelerde Skin öncesi uygulanır.

**Render Settings → Edit Material Output → Cartoon Film** üzerinden yüzey
seçin. CPU Toon'da bölge maskesi için UV0'da boyayın veya bağlı Occlusion
haritasının doğrusal kırmızı kanalını seçin. Korunacak yerleri Protect
ile sıfırlayın. Mask ile denetleyip film için Composite'e dönün. Tanı
görünümü işin renk çıktısını da değiştirir. `toonMaterials.cjs` kayıtlı
slot ayarlarını CPU paketine ve yerel **GPU → Toon → Linear lighting · v5** profiline aktarır.
Linear için **Composite** seçin. Yüz gölgesi bir yönlü ana ışık ve UV0 ister.
Kontur eşikleri ve bölgesel mürekkep için WebGL2 kayan noktalı hedef gerekir.
Yarı saydam konturlarda, tanı görünümlerinde ve Diffuse GI kanallarında CPU kullanın. [Hedef desteği](../../../src/lib/model3d/material/WORKFLOW.md)
standart GLB ve GPU farklarını açıklar.

**3D Modeling → Render** çekim kamerasını, ortamı, HDRI’yi, cihazı, kaliteyi ve üretilecek kare aralığını seçer. Aktif taslaktan dondurulan pozlar, seçili klibin yerel milisaniye zamanında örneklenir. Kuyruk kaynak hash’lerini, profil ve cihazı, çözünürlüğü, FPS’i ve üretilen karelerin hash’lerini saklar. İşler masaüstü sürecinde çalışır. Yarım kalan işler doğrulanmış karelerden sürdürülebilir. HDRI, taslak aşamasında kullanıcı profilinde tutulur ve klasör projesi kaydedilirken `assets/other` dizinine alınır. Eski CPU profilinde ortamdan türetilen aydınlatma korunur. GPU, HDR ortamını ve istenirse arka planı kullanır.

**Render View** içinde **Scene View** kamera ve kadraj hazırlığına, **Render Queue** işlere ve hesaplanan karelere erişim sağlar. **Render engine** ilk ayardır. Clustered WebGPU ve Chorono Geometry, PBR ve Standard AA kullanır. **Camera and frame** bölümündeki Image, Film ve Social kartları temel boyutu seçer. Çarpanlar temel boyuta uygulanır. Kenar başına 32–2048 px dışındaki sonuçlar devre dışı görünür. Genişlik ve yükseklik değişince Safe Frame sahne görünümünü yeni oranda çerçeveler.

**Objects** kapsamı açık
sahneyi, seçili modeli veya seçili model hariç sahneyi yakalar. Scene Explorer’da
bir primitive veya içe aktarılmış model seç. Modeli şeffaf çekmek için **Selected
model · transparent** ve **CPU · Embree** ya da **Transparent · GPU Toon** kullan.
WebGL2 Toon Material ve Ramp şeffaflığı destekler. Motorun `SceneViewport`
kurucusu yalnızca istenen çekim için alfa bağlamını açar. Çekim sonunda
zemin ve temizleme rengi geri yüklenir. `transparentToon.mjs` kaynak kodunu
değiştirmeden paketler. Revizyon eşleşmezse derleme durur. Eski bir pakette CPU seçin. Kamera ve ışıklar aynı kaynaktan örneklenir. Çıktı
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
**Source** ile orijinal iş, seçili katman veya görünür katmanlar seçilir.
**Output type** içinde tek kare, numaralı PNG klasörü veya ZIP ve Video bulunur.
İlk ve son kare dahil seçilir. Dosya sırası sıfırdan başlar. MP4 ve MOV
H.264 veya H.265, WebM VP9 kullanır. Saydamlık için PNG seçin.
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
Alpha ayrı katmanlar olarak eklenir. CPU veri kanallarında önizlemeye
tıklayarak özgün pikseli incele. Veri önizlemesi Image Editor'a aktarılmaz. Editör modeli olarak açılan dosyalarda mevcut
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

**Render Layers** seçimleri `passes.cjs` ile işten önce doğrulanır.
`render.json` v1 içinde yalnız PNG kullanan işlerde `passVersion: 1`, CPU veri kanallarıyla `passVersion: 2` ve `passes` saklanır. Seçim
belirtilmeyen yeni iş Beauty üretir. Eski CPU kayıtları Alpha önizlemesini
korur. İzole şeffaf CPU ve WebGL2 Toon çıktılarında Mask, aynı PNG'nin alfa bileşenini kullanır.
`composition.json` v1 kliplerinde `pass` yoksa Beauty okunur. Opaklık ve
karışım yalnız çizim sırasında değerlendirilir. Maske, başka bir işin veri
klibini kaynak zamanında okur. Görüntüyü çizen ve dışa aktaran kod
`drawRenderComposition` kullanır. Yazma sırasında önceki belge kilit altında
karşılaştırılır. Kısayollar uygulama profiline aittir. [MCP ve Script
komutları](../../../docs/tr/model3d-mcp-render.md) aynı çıktıları kullanır.

### CPU veri katmanları

**CPU · Embree → Full scene** içinde bir model seçip **Render Layers → Visible Mask**
kutusunu aç. Diğer modellerin kapattığı yerler maskeden çıkar. Maskeyi Export
içinde aynı işin Beauty klibine bağlayabilirsin. Depth ve Normal ile nesne ve
malzeme kimlikleri **Show layers** altında incelenir. Bu kanal önizlemeleri
görüntü kompozisyonuna eklenmez.

`captureBindings.cjs` yakalanan GLB örneklerini Toon ve veri kanallarının
kullandığı motor kimlikleriyle eşler. `dataPlanes.cjs` her poz için sabit nesne
ve yuva kimliklerini eşler. Bağlanamayan geometri veya kimlik çakışması
açık hata verir. `frameRenderer.cjs` seçili kanalları `render-data` ile hesaplar.
Derinlik ve kimlikler piksel başına 4, Normal 12, görünür maske 4 bayt ekler.
Tahmine kimlik sözlüğü, dosya üstbilgisi ve sıkıştırma dahil değildir. Dosyalar
sol üstten başlayan satır sırasıyla little-endian float32 veya uint32 taşır.
Sıfır arka plandır. Kimlik sözlüğü ve ham dosyalar kare bazında SHA-256 ile
doğrulanır. Kurtarma ilk geçersiz pozdan başlar. Kimlik, Normal ve derinlik
merkez ışınındaki ilk yüzeyi kullanır. Görünür maske tüm örneklerde öndeki
yüzeylerden geçen ışık payını ve modelin alfa kapsamını birleştirir.

`node scripts/qa/v063-render-planes.mjs` ile iki yüzeyde Toon, PBR, kimlik,
hareket, örtüşme, Beauty eşitliği ve bozuk dosyadan kurtarmayı doğrula.
Ada denemesi için `v063-ada.mjs` betiğinin `planes` adımı, paketli uygulamada
MCP ve QuickJS ile aynı pikseli okur.

## Derleme ve doğrulama

Yerel `npm run desktop:build` Apple Silicon paketini üretir. Yayın derlemesi `npm run desktop:build -- --release` ile macOS ARM64 ve x64, Windows x64 ve Ubuntu x64 üzerinde kendi işletim sistemi ve işlemci mimarisinde çalışır. Çıktı dizini `CHORONO_DESKTOP_OUTPUT_ROOT` ile verilir.

Paketleme, temiz `chorono-render` deposunda [sabitlenen revizyonu](revision.mjs) kullanır. Aynı revizyonu derleyip yerel `build/install` dizinine kurun. Kaynak değişince önceki CPU ikilisini taşıyan `build/install` dizinini güncelleyin. Sürüm sorgusu tek başına gölge ve kontur düzeltmelerini doğrulamaz. Repo yolu `CHORONO_RENDER_CHECKOUT` ile değiştirilebilir. `CHORONO_PORTABLE_ASSIMP` taşınabilir Assimp ikilisini, `CHORONO_BLENDER_APP` açılmış Blender dağıtımını, `CHORONO_PORTABLE_FFMPEG` taşınabilir FFmpeg ikilisini gösterir. macOS yerel derlemesi Blender ve FFmpeg için mevcut uygulama ve Homebrew yollarını kullanabilir. Paketleme H.264, H.265, VP9 ve AAC desteğini kontrol eder.
`videoEncoder.cjs` paketli kodlayıcıları ve kapsayıcıları sorgular, alt sürecin
kapanmasını bekler ve yazılan izleri tekrar çözer. `videoProfiles.cjs` izinli
eşleşmeleri tanımlar. Eski macOS MP4 çağrısı AVFoundation yolunu korur.

### 2D video ve kurtarma

**File → Export → Render → Video** içinde önce zaman çizelgesini ve aralığı
seçin. **Save frames first** kareleri profil altındaki `movie-frames` dizinine
yazar. Dosyaları yeniden kullanmak için aynı görsel ayarları koruyun.
**Inspect and repair** seçilen kareden itibaren yeniden hesaplar. Kayıtlı
kareleri kaldırmak için **Clear saved frames** işlemini onaylayın.
**Stream directly to video** kareleri tutmaz. Bir kesintide aralığı baştan
kodlayın. Image Sequence ve mevcut 3D çıktı sırası bağımsızdır.

`DesktopMovieFile.ts` aynı `OutputScope` içinde, başlangıcı dahil ve bitişi
hariç milisaniye aralığını örnekler. `SequenceFrameBuffer` her teslim için
onay bekler. `movieFile.cjs` yalnız yerel seçicinin hedefini veya MCP exports
dizinini kullanır. Ayarlarda 32–4096 çift boyut, 1–120 fps ve en çok 720 saniye
desteklenir. Ses 10 saniyelik stereo PCM parçaları halinde kaydedilir.
Kayıtlı PNG ve zaman bilgileri SHA-256 ile kontrol edilir. Adresi değişebilen
dış kaynaklar yeniden hesaplanır. Kodlayıcı ve doğrulama tamamlanana kadar
hedef korunur. İptal geçici çalışma dizinini kapatır. Kareler, kodlayıcı,
efektler ve kaynak medyanın bellek maliyeti birbirinden farklıdır.

MCP örneği `render_2d({intent:"video",container:"mp4",encodingMethod:"saved",fps:24,previewOnly:true,measurePerformance:true})`
en fazla üç geçici kesit ölçer. Yalnız plan için ölçümü kapatın. Dosya için
iki bayrağı da kaldırın. `direct` yöntemi sıkıştırılmamış RGBA8 iletir.
Süre örnekleri kısa kliplerde başlatma ve kapatma maliyetini de içerir.
Doğrudan aktarımda kare ve kodlayıcı zamanları çakışır. Bellek, örnek
anlarındaki Electron çalışma kümesidir. FFmpeg ve sürücü belleği dahil değildir.
3D kaynak hesaplama süresi ayrıca değerlendirilir. Bu tercihler iş başınadır.
Sahne, Undo, Timeline, FX, Wire, durum makinesi, Player ve SDK değişmez.

### Önceki istemciler için sınırlı video aktarımı

2D Render Settings içindeki Video profilleri aynı kodlayıcıyı kullanır.
Örneğin **File → Export → Render** üzerinden zaman çizelgesini seçin,
MP4, H.264 ve ses için 48 kHz seçerek dışa aktarın. `IntegratedVideoOutput`
isteğe bağlı stereo PCM WAV ile tek bir kare planı kullanır. Masaüstünde
açıkça seçilen bir 2D videonun tahmini RGBA boyutu (en × boy × kare × 4)
ve ses toplamı arşiv sınırını geçerse `DesktopFrameStream` üzerinden
`beginFrameStream`, sıralı `putComposite` ve `finishFrameStream` çağrılır.
Her yazım onaylanınca kare serbest bırakılır. `frameStage.cjs` 3D bileşimle
aynı geçici klasör yönetimini ve iptal yolunu kullanır. Ham kare hesabı ve
toplam PNG boyutu ayrı ayrı en fazla 4 GiB, tek PNG en fazla 32 MiB olabilir.
Yalnız doğrulanmış video geri gelir (arayüzde 128 MiB, MCP'de 24 MiB).
Dosya yolu ve FFmpeg parametresi alınmaz. Eski istemciler, hazır arşivler
ve kısa aktarımlar ZIP yolunu korur.

**File → Save Scene JSON** bağlı bir sekansı da içeren kaynak sahneyi
kaydeder. Editör oturumu, boyutu ve kesintisiz kare dizini doğrulanan
bir sekans için en çok 32 MiB kabul eder. Diğer yerel varlıklarda 16 MiB
sınırı korunur. Geçmiş ve Base64 içeriği dahil dosya 64 MiB'ı aşamaz.
`SessionProjectOutput` medyayı geçmişte bir kez tutar. `outputJson` metin
oluştururken kullandığı geçici alanı dosya Blob'u ayrılmadan önce bırakır.
MCP'nin sahne aktarım sınırı korunur. Büyük bir proje için çıktı alınabilse
de tam sahne okuma ve doğrulama sınırı aşılabilir.

Küçük işler için `IntegratedVideoOutput` PNG dizisini ZIP'e yazar. Yerel `/api/render/2d-sequence` için v1 istek gövdesi
ZIP ardından varsa WAV içerir. Toplam sınır 128 MiB. WAV uzunluğu
44 + 4 × ceil(süreMs × örnekHızı / 1000). İptal ve bağlantı kaybı
işe ait geçici alanı temizler. Tam ve kırpılmış aralıklar başlangıç dahil,
bitiş hariçtir. Kare süresinin tam katı olmayan seçimlerde sabit kare
hızlı video son görüntüyü bir sonraki sınıra kadar tutar. Seçilen sürenin
üzerindeki fark 2D arayüzünde ve MCP uyarılarında milisaniye olarak görünür.
Örnek kullanım için [MCP](../../../docs/tr/mcp.md) kılavuzuna bakın.

`npm run desktop:build` sonrasında `npm run desktop:smoke -- --render-3d`
OBJ içe aktarma, HDRI ile CPU sekansı, WebGL2 Toon kare ve tek modelin CPU
şeffaf çıktısını denetler. Test ayrıca katmanlı önizleme, MP4 teslimi,
seçili katmandan dört PNG, görünür katmanlardan MOV/HEVC ve eski tek iş
formatlarını kontrol eder. Kitaplık görünümleri, boyut ayarları ve
10 karelik bir işin kayıtlı HDRI ile yeniden render edilmesi de doğrulanır.
Tarayıcı ve mevcut MCP tek kare yolu kendi
yerel servis sözleşmesini, Timeline model örnek zamanını kullanır.
Klasör seçimi ve numaralı PNG dosyalarının yazımı masaüstü IPC
üzerindendir. MCP ile aynı bağlantıya ait işler, gizli maskeler dahil,
`render_2d` üzerinden ZIP veya video olarak teslim edilebilir. Doğrudan
3D teslimi ses içermez. 2D kutuyu ses katmanlarıyla teslim etmek için
2D kompozisyonunu kaynak seçin.

```sh
CHORONO_TEST_VIDEO=build/integrated-render npm run desktop:test
CHORONO_TEST_VIDEO=build/integrated-render npm test -- src/lib/export/choronoRender/videoDelivery.test.ts
node scripts/qa/v063-render.mjs build/qa-video --delivery
```

Testler için `ffprobe` gereklidir. Son komut paketli uygulamayı geçici
bir profilde başlatır. Farklı bir paket konumu için
`CHORONO_DESKTOP_OUTPUT_ROOT` değişkenini ayarlayın. Bu test, gerçek
kamera ve maske çıktıları ile seçili ses katmanlarını ayrı ayrı sınar.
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

#### Yerel sekans kabulü

`scripts/qa/v063-ada.mjs` her aşamada yeni bir kanıt dizini ve tek bir
yerel JSON girdi bekler. `CHORONO_DESKTOP_OUTPUT_ROOT` test paketini
gösterir. Örneğin `node scripts/qa/v063-ada.mjs out-1 original.chorono.json prepare`
ile başlayın. Üretilen `Ada-D3-Source.chorono.json` dosyasından `sample`
ve `film` adımlarını ayrı klasörlerde çalıştırın. Tam dizinin
`Ada-D3.chorono.json` dosyasından `export` ile arayüzü, `verify` ile
yeniden kaydetmeyi, altı önizlemeyi ve MCP çıktısını kontrol edin. Bu
testteki ffprobe yalnız bitmiş akışları okur. Test girdileri depoda yoktur.

Daha önce kaydedilmiş yerel PNG'lere karşı bağlamayı tekrarlamak için
`CHORONO_ADA_CAPTURE` ile ayrı bir test dizini gösterilebilir. Bu dizinde
`film/Ada-Source.chorono.json` ve `native-png/` altında tamamlanmış
`render.json` ile 192 sıralı PNG bulunmalıdır. Ardından
`npm test -- src/components/canvas/model3d/modelBoxSequencePortable.test.ts`
çalıştırılır. Girdi özeti ve her PNG doğrulanır. Test, mevcut bir dosyanın
üzerine yazmadan `film/Ada-D3.chorono.json` üretir.

### CPU katmanları ve odak

Render Layers altında AO, açık yüzeyde 1 olan erişilebilirliği örnekler.
Yarıçap 0,001–10000 sahne birimi, örnek 1–128. Sıfır derinlik boş pikseldir.
CPU PBR Specular doğrudan parlama, Reflection tekdüze ortam katkısıdır.
Sahne yansımaları izlenmez. İki RGB katkısı Beauty içinde zaten yer alır.
AO otomatik çarpılmaz. Bu üç kanal işaretli doğrusal float32 saklar.

Depth of Field, seçilen eksen mesafesi ve 1–24 piksel üst sınırıyla ayrı
bir doğrusal RGBA32F renk katmanı üretir. Depth seçilirse Export içinde
Beauty klibinde Refocus açılabilir. Her iki yol focus.cjs ile kamera Z ve
ön çarpımlı Beauty üzerinde iki eksende çadır filtresi uygular. Yarıçap
r·min(1, |1−odak/Z|) değeridir. Kenar koruma açıkken uzak bir yüzey
yakındaki yüzeye sızmaz. Örtülü renkler yeniden oluşturulamaz. Çekim
ayarları işe, sonradan değişiklik kompozisyon klibine aittir. Sahne
oynatma, FX, Wire ve State Machine kanallarına yazılmaz.

### İşler ve ayrı katman dosyaları

3D çalışma alanında **Export** ile Render sonuçlarındaki **Open Export**,
aynı sahneye ait tek pencereyi açar. **Dock panel** görünümü ve alanları
koruyarak bunu çalışma alanına taşır. **Open in window** yeniden ayırır.
Model dosyası dönüştürme ve 2D film teslimi kendi sahiplerinde kalır.

1. Üretim öncesinde **Render Layers** ile istenen kanalları seçin. Bir
   kanal eksikse **Rerender** ile yeni bir iş hazırlayın.
2. **Render Outputs → Show layers** altında renk veya kapsam kanallarını
   seçip **Add selected** ile zaman çizelgesine ekleyin. Aynı görüntünün
   alfa ve izole maskesi tekrar kendisine çarpılamaz. Kapsam klipleri gizli
   başlar. Sayısal kanallar inceleme ve ayrı dosya için kullanılabilir.
3. **Separate layer files** altındaki kutular dosya seçimini belirler.
   İlk ve son kare arayüzde 1 tabanlı ve dahildir. Gönderilen sıra
   sıfırdan başlar. Aynı adla var olan klasör korunur. Geçici klasör
   yalnız bütün dosyalar doğrulanınca teslim edilir. **Cancel** işlemi
   geçici kopyayı temizler.
4. Proje ağacından bir kare açıp Beauty görünümünde **Send to Image Editor**
   ile istediğiniz renk ve maske katmanlarını kopyalayın. Bu belge 8 bit
   PNG kopyalarını kullanır. Hassas değerleri ayrı dosyalarda saklayın.

`channelDelivery.cjs` hem klasör hem ZIP için aynı kareleri okur.
`layers.json` kamera ve kaynak kareyi, çözünürlüğü, kanal biçimlerini, iş
ve kaynak sürümünü, motor sürümünü (kaydedilmişse), boyutları ve SHA-256
özetlerini içerir. Köken sol üst, sıra satır öncelikli, bayt sırası küçük
uçludur. Beauty düz alfa ile sRGB PNG, Alpha ve Mask CPU üzerinde F32,
uygun WebGL2 Toon çıktısında U8, görünür maske F32'dir. Kimlikler U32 ve
kareye ait JSON sözlüğüyle teslim edilir. Derinlik, normal, AO, ışık ve
odak kanalları F32 kalır. Orijinal kanal dosyalarında Export klibinin
opaklığı, maskesi ve sonradan ayarlanan odağı uygulanmaz.

`list_model3d_render_jobs` ve `scene.render.list({})` yalnız aynı istemcinin
etkin belgeye ait işlerini listeler. `get_model3d_render_job` ile güncel
`outputRevision` değerini alın. Örneğin tek bir QuickJS isteğinde
`scene.render.export({jobId,expectedOutputRevision:outputRevision,passes:['depth'],from:0,count:1})`
kullanın. MCP karşılığı `export_model3d_layers`. Tek arşiv en fazla
30 MiB, varsayılan aralık tek karedir. Büyük teslimler klasöre yapılır.
`scene.render.edit` ve `apply_model3d_render` ile `operation:'batch'`
aynı çıktı için en fazla 32 ekleme, düzenleme veya kaldırma işlemini
tek revizyon kontrolüyle kaydeder. `compositionStorage.cjs` değişen
aralıklarda dosya varlığı ve boyutunu, okuma yolu içerik özetini denetler.

### Model inceleme ve aktarım

`scene.model.mesh` ve `get_model3d_mesh` değerlendirilen yerel mesh üzerinde
nokta, iki nokta arası mesafe veya kenar uzunluğu verir. Örneğin
`domain:'edges'` yanıtındaki `measurementToken` ve bir kenar kimliğini
`measure:{fingerprint:measurementToken,space:'world',unit:'cm',edgeId}`
ile aynı sahip ve nesneye gönderin. Ölçüm kaynak pozundadır, nesne ve
dünya uzayları ayrıdır. `scene.model.object` ve `edit_model3d_object`
kimlikle ad değiştirir, bağımsız aynalanmış kopyalar üretir veya
bağımlılığı olmayan nesneyi kaldırır. Kilitler ve bağlı sürücüler korunur.
Kaynak işlemleri geri alınabilir. Ölçüm ve dosya çıktısı animasyon
kanalı veya oynatıcı özelliği oluşturmaz.

`scene.model.exchange({ownerId,timeMs:0})` ve `export_model3d_glb`
hazır dönüştürücüleri, malzeme kayıplarını ve bake gereksinimini gösterir.
`write:true` ile gömülü GLB oluşturulur ve dosya yayımlanmadan içe alma
okuyucusuyla tekrar açılır. Üst sınır 16 MiB, eksen Y yukarı, birim metre.
Tek poz teslim edilir. Zaman çizelgesi ve düzenleme geçmişi projede kalır.
Dönüştürücüler masaüstü model aktarımında seçilir.

Gerçek motor ve kurtarma testi için `node scripts/qa/v063-render-planes.mjs`,
paketlenmiş uygulamada pencere, ölçüm ve GLB için
`node scripts/qa/v063-e3-workspace.mjs` çalıştırın.

### CPU Toon katmanları ve kontur düzenleme

Material Output içinde Toon konturunu açıp kaynakları ve eşikleri seçin.
Derinlik pozitif kamera Z farkını yüzde olarak, yüzey açısı geometrik normalleri
derece olarak kullanır. Bu seçenekler CPU Toon ile WebGL2 Geometry v4 üzerinde çalışır. Ayar eklenmemiş
materyal önceki varsayılanları korur. Kaynaklar tek konturda birleşir.

Render Layers içinde Beauty yanında Clean ve Outline seçin. Her ek kanal
piksel başına 16 bayt doğrusal önçarpılmış RGBA32F tutar. Tek pozu, örnekleme
düzenini ve kesmeyi paylaşırlar. Clean çizgisiz yüzey, Outline sadece çizginin
katkısıdır. Export içinde Beauty klibinde Adjust ink ile opaklık ve isteğe
bağlı renk seçin. Aynı klibe tekrar Outline eklemek çizgiyi iki kez uygular.

`ink.cjs` her doğrusal kanal için `C + p(B - C + T·Aᵢ - I)` hesaplar.
C Clean, B Beauty, I Outline, Aᵢ Outline kapsamı ve T yeni renktir. Renk
korunursa son iki terim birbirini götürür. Beauty alfası korunur. Derinlik
odaklama bu işlemden sonra uygulanır. Özgün kanallar değişmez. İptal ve
revizyon denetimi mevcut çıktı işinin sahibindedir.

[MCP ve QuickJS örnekleri](../../../skills/chorono/references/media-and-output.md#toon-edges-and-film-effects)
ve [2D efekt sözleşmesi](../../../src/lib/effects/film/README.md).

### Toon dolaylı ışık

Render settings → Toon altında **Indirect light (GI)** kutusunu işaretleyin.
CPU · Embree ve GPU · WebGL2 (Color ramp v3 veya Geometry contours v4)
bu ayarı destekler. Eco, Balanced ve High yansıma örneklerini belirler.
Strength 0,1–12 aralığında çalışır. Varsayılan olarak kutu kapalıdır.
Eski kayıtlar geçerlidir. Ayarlar saklıyken kutu kapatılabilir.
Etkin CPU Toon işlerinde `quality.toonGI` motorun her zaman örneğinde
bir kez seken ışığı hesaplamasını sağlar. WebGL2 çıktılarında Embree her kare
için dolaylı ışığı örnekler. GPU bu değerleri yüzeylerin konumuna ve yönüne
göre uygular. Canlı model görünümü, WebGPU ve eski Toon profilleri bu
hesabı kullanmaz.

### Geometry, yüz gölgesi ve sıralı kareler

Quality → Toon profile → Geometry contours v4 ile WebGL2 derinlik ve
geometrik normal konturu seçilir. Float render hedefi gerekir. Eski
sahnelerin varsayılanı ramp v3 olarak kalır. Karışımlı saydamlık, yüz
maskesi, bölge boyası ve tanı görünümleri için CPU Toon kullanın.

CPU Toon → Reference tek yönlü ana ışıkla bir sekme hesaplar.
Strength 0–4, ışın sayısı 1–256, seed işaretsiz 32 bit, mesafe sahne
birimidir. Saturation renk katkısını, Shadow mix gölgedeki payı
belirler. CPU Toon GI açıkken Render Layers içindeki Indirect Diffuse
kanalı kazanç öncesi doğrusal RGB32F saklar. Piksel başına 12 bayt
eklenir. Beauty aynı katkıyı işlenmiş olarak içerir. Bu kanalı ikinci kez
toplamayın. Katman tek başına incelenip teslim edilebilir.

Stabilize contours en az 2 örnek ve en fazla 2048² piksel ister.
Her yeni çekimin ilk karesi geçmişsiz başlar. `shotHistory.cjs` çekimi,
iş kimliğini ve ayarları ayırır. `dataPlanes.cjs` hareket için aynı
slotu paylaşan çizim gruplarına ayrı tutamaç verir. `frameRenderer.cjs`
önceki poz verisini tek işin geçici klasöründe devreder. `jobs.cjs`
çıktıları doğrular ve kesintiye uğrayan çekimi ilk pozundan başlatır.
Tamamlanan önceki çekimler korunur. Geçici dosya başarıda, iptalde ve
hata durumunda bırakılmaz. Yalnızca mürekkep kapsamı süzülür. Clean ve
alfa korunur. Aynı işte birden çok ham kanal 4 GiB sınırını aşabilir.
Uzun sekans için Beauty seçin ve ham kanalları kısa çekimlerde deneyin.

[Materyal hazırlama](../../../src/lib/model3d/material/WORKFLOW.md#yüz-gölgesi-ve-kontur-profili)
ve [MCP ile Script örnekleri](../../../skills/chorono/references/media-and-output.md#directional-face-shadows-temporal-ink-and-indirect-light).

### Diffuse GI v1 ve kontur geçmişi

CPU Toon'da 2 SPP, 1 px yarıçaplı tent filtresi ve pozitif geçmiş ağırlığı birlikte seçildiğinde motor, güncel üçgenin tek ve opak siluetini ekran düzlemine yansıtır. Kenarın iki yanını görünürlük ışınlarıyla doğrular. İki örnek, filtrenin kapladığı yüzey ve çizgi alanını paylaşır. Çizgi içe doğru uzanır. Eski projelerdeki görünümü korumak için pozitif genişlikte etkin bant `(1 + ceil(2 × widthPx)) / 2` pikseldir. Kapalı veya sıfır genişlikli kontur boya eklemez.

Clean, alfa, seçim maskesi ve ışık güncel pozdan gelir. Önceki poz yalnız kesirli mürekkep kapsamını etkiler. Eğri veya köşe için motor doğrulanmış yerel doğru parçalarını arar. Aynı sahibin iç çizgisini 4×4 tent alanıyla birleştirir. Birden fazla sahip, kesmeli maske veya yarı saydam yüzey ayrıştırılamıyorsa önceki eşlenmiş örneklemeyi kullanır. Ek görünürlük sorguları ışık hesaplamaz.

Paketli motoru doğrulamak için `CHORONO_TEST_VIDEO` değişkenini `build/integrated-render` dizinine ayarlayıp `npm test -- src/lib/model3d/render/analyticInk.native.test.ts` çalıştırın. Test, 45° şeridin hareketi ve çekim kesmesi boyunca alanı ve merkezi ölçer. Siyah konturu beyaza çevirirken alfa ile Clean katmanını karşılaştırır.

Eski iki örnekli geçici geçmişi kullanmayın. Yarım kalan çekim kendi başlangıcından yeniden hesaplanır. Bağımsız kareler, sıfır ağırlık ve GPU aynı davranışı korur. Sahne biçimi, MCP ve Script ayarları değişmez. Hareket testi için Render deposunda `node --import tsx scripts/check-gi-motion.ts --paired` çalıştırın.

`ModelRenderSettings.gi` yalnız etkin CPU yöntemidir. `giPreferences` sahnede kalan pasif tercihlerdir. `frameRenderer.cjs` bu tercihleri ayıklar, PBR için toonCap değerini 0,15 yapar ve hazırlanan işte sürümle birlikte diğer tüm alanları doğrular. Eksik yetenek sessizce doğrudan aydınlatmaya dönmez. Bir kamera örneğinin en fazla dört dolaylı sekmesi vardır. İptal ve yeniden başlatma mevcut kare veya çekim sınırını kullanır.

`passes.cjs` seçim ve ham boyutun, `dataPlanes.cjs` hazırlama ve okumanın, `channelDelivery.cjs` dışa aktarmanın sahibidir. Doğrusal, alfa ile önceden çarpılmış RGB32F Direct Beauty + Applied Diffuse GI, ton eşleme öncesi Beauty verir. Raw kanalını tekrar eklemeyin. Görünür kapsam, ortalama sekme derinliği ve Toon yüz gölgesi tek kanallı F32'dir. 2 SPP'de pozitif kontur geçmişi eşlenmiş örnekler kullanır. Geçmiş renk veya dolaylı ışık birikimi saklamaz.

Masaüstü derlemesinde yerel projects ve .chorono dizinleri Next dosya izleme kapsamı dışındadır. Paket hazırlayıcı aynı sınırı bağımsız olarak uygular. Kullanıcı sahneleri dağıtılan uygulamayla taşınmaz.

#### Yüz maskesini UV0 ile koruma

Material çalışma alanında içe aktarılan slotu izleyin. Face Shadow SDF altında Edit masks ve Find UV islands ile bağlı yüzleri tarayın. Baş kemiği varsa tüm köşelerde istenen ağırlığı geçen üçgenleri veya tek bir UV adasını seçin. Saç ve yüz aynı eklemi kullanabilir. Preview protection içinde turkuaz etkin alanı, altın yeni korumayı, gri eski korumayı gösterir. Aynı hücreyi paylaşan iki bölge birlikte korunur. Kullanılabilir yüz hücresi kalmazsa uygulama engellenir. Katlanmış yüzlerin yönü her adanın kendi baskın yönüne göre ölçülür. Tümüyle aynalanmış ada bu yüzden katlanmış sayılmaz. Çakışma ayrıntısı aynı adadaki çiftlerle farklı adalardaki çiftleri ayırır. Pack adaları bütün olarak taşır. İç katlanmaları yeniden açtıktan sonra dokuyu ve maskeleri yeni UV'ye aktarmak gerekir. Use protection taslağın fırçasını sınırlar. Apply masks belgeye tek düzenleme yazar. Cancel, belgeyi değiştirmeden taslağı bırakır.

Araç, yüklenmiş modelin UV0 üçgenlerini ve gerçek materyal bağlarını salt okunur inceler. Ayrı indeksler kaynatılmaz. Geçerli tek kare UV, en fazla 65.536 üçgen, 8.388.608 hücre adayı ve 524.288 olası örtüşme çifti gerekir. Yeniden yazılmış UV veya skin verisi desteklenmez. Seçici ve analiz verisi yalnız Editor oturumuna aittir. Timeline, FX, Wire, State Machine, Player ve dışa aktarımda ayrı bir analiz işlemi yoktur. MCP, Script ve CPU render mevcut v1 yüz maskesini kullanır. Yeni oynatma biçimi gerekmez.

#### Paketli GI doğrulaması

MCP sunucusunu `npm run mcp:build` ile derleyin. Yerel arm64 test paketinin ana dizinini `CHORONO_DESKTOP_OUTPUT_ROOT` ile belirtin. Örneğin depo kökünde aşağıdaki komut, ayrı bir geçici profilde çalışır.

```sh
CHORONO_DESKTOP_OUTPUT_ROOT="$PWD/build/desktop" node scripts/qa/v063-gi.mjs /path/to/Ada-Linked.chorono.json /tmp/ada-gi-evidence
```

Çıktı klasörü yeni olmalı. Girdi, etkin Diffuse GI, birden fazla kamera çekimi, görünür bir eklem takipçisi ve birincil örneğin `m0` malzemesinde UV yüz maskesi taşıyan taşınabilir Ada sahnesidir. 86. karede karakter görünür olmalı. Betik sahneyi özel profile kopyalar, kaydetme ve açma sonrası çekimleri ve eklem bağını kontrol eder. QuickJS ön denetimi, geçersiz GPU işi, CPU Toon ve PBR kanalları ile Beauty klibini sınar. Ayrı bir kopyada yön maskelerini tümüyle gölgeye alarak tanı kanalının boş bir PNG ile geçmesini önler. Kaynak dosyanın özeti işlem sonunda aynı kalmalıdır.

### Desktop resource management

At launch, `src/lib/resources/modelProfiles.cjs` clamps a preference to physical RAM.
Standard, Medium and Studio accept respectively 64, 160 and 320 MiB per
folder GLB or dense CPU pose. Ordinary poses, inline MCP transport and scene
JSON keep independent bounds. Main validates GLB length, header and content
digest. The loader checks decoded size. The editor serializes large local
GLBs and library sources to immutable files in assets/models, alongside
PNG sequences under assets/render-sequences. Transfer the complete folder.
Undo and history retain their original resource identities.

Every two seconds Desktop estimates memory pressure from free and file-backed
pages. Below 12% the managed target falls to 60% and automatic CPU thread
counts shrink. Below 3.5% it falls to 25%, idle owners are asked to release
resources, and the next frame waits up to 60 seconds. Three recovery samples
restore the budget. Pinned surfaces stay live through sink acknowledgement.
When critical pressure persists, the user can retry the saved job. Native
allocations outside the ledger can exceed these estimates.

`choronoRender.capacity(projectKey, sceneId)` measures the destination
before capture. Queue estimates include remaining active frames. Reserve
5% of volume size bounded to 512 MiB–16 GiB. A project can use 80% of the
remainder up to 128 GiB for outputs and up to 32 GiB for sources, sharing
the same disk. Standalone jobs retain 4/2 GiB caps. Check available space
again before staging a pose, materializing its blocks and rendering each
frame. External writers can still exhaust storage. No path or raw memory
counter is returned to automation.

These host policies have no timeline, Wire, FX, State Machine or Player
property. Existing sequence playback provides a lightweight view without
substituting low-resolution geometry in the final capture. For automation
use the read-only MCP and QuickJS preflight described in the authoring skill.

## v0.6.3 · Toon çekiminde cihaz ve çıktı seçimi

E10 deneyleri için kullanılan özel parametre dosyaları yalnızca geçmiş
ölçümlerin parçasıdır. Kaydedilen ayarlar `ModelRenderSettings` içindedir.
Yerel CPU işinde **3D → Render → Toon finish** açın. Önce **Use scene
settings** ile bir kare deneyin. Sahneyi kaydedip yeniden açın ve **Render**
içinde aynı kamerayı ve katmanları seçin. **Export** aşamasında yeni bir
katman hesaplanmaz. 3D çalışma alanının canlı önizlemesi, CPU çıktısındaki
yüz gölgesi veya kenar geçmişinin kabul görüntüsü olarak kullanılamaz.

| Seçim | Etkin olduğu yol | Sınır |
| --- | --- | --- |
| `toonFinish` v1 | Yerel Desktop CPU Toon, PNG | En az 2 SPP, en çok 4.194.304 piksel. `shadowWidthPx` 1–2. **Soft cel studio** yüz maskesi ve ana ışık gölgesini bu işte değiştirir. |
| `history` v1 | Sıralı yerel CPU Toon | Kesimlerde sıfırlanır. `giHistory` ayrıca Diffuse GI ve denoise ister. |
| `gi` v1 | CPU Toon veya PBR | 1–4 sekme. Sunucuda PBR `toonCap` 0,15. `toonGI` ile birlikte gönderilmez. |
| `toonGI` | CPU Toon, desteklenen WebGL2 profilleri | Sunucu yalnız Eco, Balanced, High kabul eder. Reference yalnız yerel CPU içindir. |
| Şeffaf zemin | CPU veya uyumlu WebGL2 Toon yakalaması | WebGL bağlamı alfa sağlamazsa CPU seçin. WebGPU profilinde bu seçenek yok. |
| `pointTracks` v1 | CPU Render Server | Sunucu desteğini önce sorgulayın. Tek bir GLB'de örnekler dünya koordinatında metre ve doğrusal şiddettir. |

**MCP** için `start_model3d_render` ile `checkOnly:true` kullanın. **QuickJS**
için `scene.render.capabilities` ile başlayın. Her ikisinde de gerçek katman
ve kamera kimliğini, tam ayarları ve katman listesini verin. Kabul sonrası
yeni bir çağrıda işi başlatın. Uygulama kuyruk kimliğini ve kareleri proje
içinde yönetir. Web sürümünde yerel Desktop MCP bağlantısı bulunmaz.
[Çalışma örneği ve kanal kapsamı](../../../skills/chorono/references/media-and-output.md)
ile [ayar doğrulaması](../../../src/lib/model3d/renderSettings/toonFinish.ts)
aynı alan adlarını kullanır.

## 30 saniyelik karakter ve kodlama kabulü

Masaüstü test çalışma zamanı `CHORONO_TEST_VIDEO` içinde hazır olmalı. Yeni bir klasör seçin. İlk klibinde tek iskelet bağlaması bulunan, güvenilen ve tüm verisi içinde olan bir GLB kullanın. Kaynak model ve elde edilen kareler yerel kalır.

```sh
export CHORONO_TEST_VIDEO="$PWD/build/integrated-render"
capture=artifacts/rig-acceptance
node scripts/qa/v063-prepare-rig.mjs /path/to/animated.glb "$capture"
node scripts/qa/v063-animated-sequence.mjs "$capture" --poses
"$CHORONO_TEST_VIDEO/native/chorono-render" render "$capture/package" "$capture/job.json" "$capture/frames"
node scripts/qa/v063-animated-sequence.mjs "$capture"
node scripts/qa/v063-uhd-encode.mjs "$capture"
```

Her komutun başarıyla bitmesini bekleyin. İlk adımda aktarıcının verdiği uyarıları inceleyin. Windows’ta yerel yürütücü `chorono-render.exe` adını taşır. Video denetimi için `ffprobe` komutunu PATH üzerinden çağırabilmek gerekir.

Hazırlık, kaynak klip süresini 30 saniyeye böler ve oynatma hızını bu orana ayarlar. Döngü kullanılmaz. 24 fps’de 720 ayrı örnek alınır. İlk denetim Three.js ile kemik matrislerinin bileşenlerini 10⁻⁶ hassasiyetinde karşılaştırır. Tekrarlanan poz, bekleme içeren geçerli bir klipte de bu özel deneyi durdurur. Poz denetimi yalnızca kaynak örneklemesini sınar.

Render aşaması iki işçide CPU Toon, 2 SPP ve 320×180 kullanır. İkinci denetim RGBA32F tamponlarının boyutunu, sonlu değerlerini, görünürlüğü, farklı içerik özetlerini ve PNG boyutlarını denetler. Poz denetimi veya benzersiz dosya özeti tek başına hareketin görsel kalitesini doğrulamaz.

Video aşaması PNG’leri akışta 3840×2160’a büyütür ve Desktop’ın doğrudan kodlama yolunu kullanır. Kaynak PNG’ler kalır. Ek kare dizisi yazılmaz. Ölçülen süre, okuma ve büyütmeden MP4 kapanışına kadar geçen süredir. Sonraki bağımsız denetim H.264, kare boyutu, kare sayısı, hız ve süreyi kontrol eder. Bu süreyi 4K geometri renderı tahmininde kullanmayın.

### WebGL2 Linear v5 · Hareketli geometrik konturlar

`shotHistory.cjs` içindeki `gpuSequence` yalnız yerel, birden çok
kareli GPU Linear Toon işini seçer. `RenderJobs` ilk eksik kareyi
içeren planı baştan işler. Ardışık iki plan aynı kamerayı kullansa
da her planın ilk karesinde geçmiş sıfırlanır. Kaynağın doğrulanmış
pozları ve kayıt defteri mevcut işin sorumluluğunda kalır.

`CaptureSession` bu iş için bir yalıtılmış pencere açar. `cli-load` ilk
pozu bir kez getirir. `cli-finish` geldiğinde ana süreç o karenin varlık
okuma yetkisini sonlandırır ve sonucu teslim eder. Pencere bir sonraki
pozu aynı çağrının yanıtından alır. Böylece son kare teslim edildiğinde
kapanan pencereye yeni bir istek gönderilmez. Bekleyen yanıt iş sonunda
`null` ile çözülür. İptal, zaman aşımı, hata ve tamamlanma pencereyi kapatır.
Tek kare ve WebP dönüştürmeleri bağımsız çalışır.

Her GLB farklı içerik özetine sahip olabilir. `bindToonMaterials`
aynı okuma sırasında `captureBindings` ve `bindPlanes` ile nesne,
malzeme yuvası ve yinelenen çizim grubuna ait kalıcı anahtarı bulur.
`frameRenderer` bunu yalnızca pencereye verdiği `inkStep.frozen`
içinde taşır. Sahneye, komuta ve dosyaya yazmaz. `capture.mjs`
eski sahne varlıklarını bırakır, uygun ardışık pozda yalnız kontur
belleğini korur. Render motorunun `docs/TOON_EDGES.md` belgesinde
önceki köşe konumları, derinlik ve görünürlük sınamaları açıklanır.
Etiketlenmemiş yüzey, değişen indeksler veya aşılmış bellek bütçesi
durumunda ilgili yüzeyin güncel kare çizgileri kullanılır. Sabit
indeksli bir ağda köşe sırasının korunduğu varsayılır.

Bu hesap yeni bir açma kapama ayarı getirmez. Mevcut Inspector,
Timeline ve FX seçimi, Wire Parameters, State Machine, MCP, QuickJS
SceneAPI, Player, sahne kaydetme ve yeniden açma sözleşmeleri aynı
kalır. Tek kare önizleme ve bağımsız dışa aktarmada geçmiş yoktur.
CPU Toon'un isteğe bağlı çizgi geçmişi ve PBR yolları bağımsızdır.


### 0.6.4 dağıtım denetimi

`desktop-release.yml` Windows x64, Linux x64 ve her iki macOS hedefinde
`prepareOidn.sh` ile hedefe uygun OIDN 2.5.0 arşivini indirir. Betik
[üreticinin yayımladığı](https://github.com/RenderKit/oidn/releases/tag/v2.5.0)
SHA-256 değerini açmadan önce kontrol eder. Aktif hedefte CPU eklentisi
ve lisans dosyası zorunludur. Windows testleri kuruluma giren DLL'leri
kullanır. Masaüstü derlemesinin ardından gerçek işçiyle hem tek kare
hem zaman sıralı filtre testi geçmeden imzalı bildirim hazırlanmaz.
Yerel, filtresiz derlemelerde mevcut yetenek denetimi korunur.
