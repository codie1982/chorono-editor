# Chorono 3D UV ve Texture uygulama planı

Bu plan G3D2 ve 3D4/Q2 içindeki UV, Texture ve materyal bağlantısı işlerini sıralar. Başvuru metni *Chorono UV ve Texture Editörü Teknik Şartname v1*, §1–20. Önceki *Chorono 3D Mesh UV ve Texture Sistemi v2* koordinat, topoloji ve renderer kararlarının teknik dayanağıdır. Şartnamedeki 85 araç tanımı ve T01–T80 senaryoları teslim hedefleridir. Ölçümler entegrasyon dalındaki aday commit'e bağlanır.

## Uygulama sırası

| Teslim | Yapılacaklar | Çıkış koşulu |
| --- | --- | --- |
| P0-A · Yerel UV kaynağı | Primitive'in köşe kimliği, açık UV nokta bağı, kalıcı kanal kimliği, UV0'dan kopya, adlandırma, sıralama, nokta düzenleme ve 3D yanında atlas. Düzenlenen kanal ve örneklenen UV slotu ayrı. | T01, T03 ve T05'in yerel primitive senaryoları. v4 portable belge, Undo/Redo ve GLB `TEXCOORD_0/1` piksel yönü karşılaştırması. |
| P0-B · İthalat ve mesh bağı | GLB düğüm/mesh adresleri, kullanılan vertex kapsamı, seyrek UV düzenlemesi ve materyal slotu başına `PBR giriş → channelId` bağı. | T02. İki kapı aynı materyal kaynağını örnekler. Door A UV0, Door B değiştirilen UV1 ile görünür. GLB, aynı resmi ve ayrı `texCoord` değerlerini yazar. |
| P0-C · Seçim ve üretme | Point/Edge/Face/Island ve 2D/3D Sync politikası. Mark/Clear Seam, Cut UV. UVW Map davranışıyla Planar/Box, ardından Cylinder/Sphere. Yüz kapsamı, local/world/gizmo, aspect ve yeniden projeksiyon için Apply/Cancel. | T06–T10. Şekil, kutu, kapaklı silindir ve kutuplu kürede kaynak köşe ve material slotu korunur. |
| P1 · Unwrap ve düzenleme | Disk chart çıkarımı, pinli LSCM, güvenli başlangıç. Yerel Relax ve Live Unwrap, Stitch/Weld, Align, Mirror, snap, yön ve çakışma denetimi. Stretch, alan ve px/m yoğunluk ölçümü. Yerel Relax/Unfold fırçası. | T13–T18, T20–T21 ve T23–T29. Solver, chart ve örtüşme denetimleri ayrı geçer. Sabit pin, U/V ve piksel aspect ölçülür, eski worker sonucu Apply alamaz. |
| P2 · Kontur Pack ve UDIM | Dikdörtgen tabanını kontur/raster doluluk paketleyicisiyle karşılaştır. Gerçek kontur, çözünürlüğe göre piksel boşluğu, mip, bağımsız konum/dönüş/ölçek/tile kilitleri, rigid grup ve stack, tile sınırları ve en iyi geçerli checkpoint. | T30–T42. Yoğunluk ve padding doğrulanır. Başarılı bir çözümden sonra iptal ya da süre limiti en iyi geçerli adayın önizlemesini sunar. |
| P3 · Texture Paint ve katmanlar | Harici görsel ve yeniden bağlama, Texture Set, 2D/3D stroke, seam, UDIM ve pressure/flow. Paint/Fill, tipli kanal bileşimi, maskeler, gruplar ve anchor. Texture Set sonucu mevcut Material Graph'a bağlanır. | T04 ve T43–T58. Atlas arka planı ile Checker görünümü sahneye yazılmaz. Stroke tek Undo adımı, yeniden açma aynı içerik, renk ve veri ayrı örneklenir. |
| P4 · Bake, repaint ve export | Cage ve ray ile mesh map'leri, uyumlu tangent ve normal dönüşümü, UV değişiminden sonra malzeme yeniden projeksiyonu, dilate/mip ve çıktı profilleri. UV kullanımı, kayıp ve yeniden bake gereksinimini mevcut GLB raporuna ekle. | T11–T12 ve T59–T70. Değerlendirilmiş mesh kaynak eşlemesi ve formatlar arası görüntü yönü doğrulanır. GLB validator ve bağımsız görüntüleyicide ayrı geçer. Repaint kaynağı ve bake bağımlılıkları sahneye bağlanmadan önce doğrulanır. |
| P5 · Kalite ve ölçek | ABF++, ARAP ve SLIM kalite profilleri, ileri Relax/Quad Flow, seyrek tile sayfaları, iptal/epoch, bellek bütçesi, MCP ve backend yetenekleri. | T19, T22, T71–T80 ve birleşik regresyon. Aynı girdi ve kısıtlarla süre, peak bellek, pin, bozulma, doluluk, density ve tile sayısı kaydedilir. |

## Araç ve kaynak sözleşmesi

- **Projeksiyon** yeni yüzey koordinatları üretir. **UV dönüşümü** mevcut kanalın seçili noktalarını düzenler. **Materyal UV Transform** örnekleme sırasında slotun kullandığı koordinatı dönüştürür. 3ds Max'teki UVW Map ile UVW XForm ayrımı komut ve Undo sınırına yansır. [UVW Map](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Modifiers/files/GUID-78327298-4741-470C-848D-4C3618B18FCA.htm) · [UVW XForm](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Modifiers/files/GUID-1DF6E0C0-5A36-4B74-AB04-124AC6083C4F.htm)
- **Edit UV, render bağı, checker/arka plan ve Texture Set** ayrı hedeflerdir. Seçili UV edit kanalı yerel görünüm durumudur. UV seçimi kaynaktaki materyali değiştirmez. Var olan bölünebilir Chorono dock'u ve kompakt panel erişimi kullanılır. [Blender UV haritaları ve Active Render](https://docs.blender.org/manual/ja/4.5/modeling/meshes/uv/uv_texture_spaces.html)
- **Headus deneyi** aynı mesh, seam, çözünürlük, density hedefi ve kilitler altında yapılır. Önce geçerlilik ve sert kısıtlar, ardından bozulma, süre, doluluk ve tile sayısı ölçülür. Referans davranışı, Chorono'daki solver algoritmasından ayrı kaydedilir. [Headus UVLayout kılavuzu](https://www.uvlayout.com/pdf/UVLayout_User_Guide.pdf)
- Bir geometrik vertex birden fazla UV noktası taşıyabilir. Çakışan koordinatlar otomatik kaynaklanmaz. Kaynak UV düzlemi U-sağ/V-yukarıdır. glTF/Three üst-sol konvansiyonu ile dönüşüm, örnekleme adaptöründe bir kez uygulanır. UV ve normal yönü, yönlü fixture ile sınanır.
- Her açılım, pack veya bake işi bir immutable kaynak snapshot'ı ve monoton belge epoch'u taşır. Preview kaynak dışındadır. Apply tek atomik komuttur. İptal edilen ve eski revizyonlu sonuçlar Undo'ya girmez. Solver, görüntü decode ve GPU upload sahiplikleri ayrı tutulur.

## Geliştirme talimatları ve kontrol noktaları

1. **Kanal komutları ve kaynak doğrulama.** UI seçimini proje kaynağından ayır. Mevcut generator köşe ID'leriyle ilk kanal kopyasını üret. Kaynak mesh revizyonu çözülemeyen bir GLB yüzüne yazmadan kullanıcıya dönüş yolunu göster. `V01` geometri/UV alanı, sonlu değer, topoloji ve kapsamı ayrı tanılar. Tam kapsamı olmayan kanal, kullanan materyal atamasını sessizce UV0'a düşürmez.
2. **Seçim, projeksiyon ve düzeltme.** `S01–S09` sabit yüz/edge/UV point kimlikleriyle ilerler. `S10–S16` seçili yüzlerde yeni koordinat üretir, `E01–E02` var olan noktaları ortak pivotla düzenler. Planar'da çökük eksen, Cylinder'da açı dalı ve ayrı kapaklar, Sphere'de kutup davranışı ayrı fixture alır. Geometri aynı kalırken `Cut` UV bağlantısını ayırır. `Stitch` sınırları hizalar, `Weld` yalnız uyumlu kaynak vertex eşlerini birleştirir.
3. **Açılım ve ölçüm.** `U01–U07` ile `E03–E20` aynı komut/iş hattını kullanır. LSCM sonucu finite koordinat, pin residual, yön ve global overlap kontrolünden geçer. Relax en son geçerli yerleşimi ve pin hedeflerini korur. Ölçümde normalleştirilmiş UV ve gerçek texture piksel boyutu ayrı gösterilir. `V02` ortak kenar temasını overlap saymaz. `V04` 3D alan ve UV piksel alanı üzerinden px/m hesaplar.
4. **Paketleme.** `K01–K06` ile Solve ve Pack bağımsız çalışır. Gerçek ada konturu, delik, ince şerit ve dikdörtgen texture örneklerini `V03` denetler. Geçerli yerleşimden sonra süre sınırı veya Stop, en iyi adayı gösterir. Density kilitliyken küçültme yapılmaz. Başlangıç performans hedefi 200 adalı 4K tile'da ilk geçerli aday için 2 saniyedir. 2.000 adalı kalite profilinde 30 saniye bütçe uygulanır.
5. **Texture Paint ve katmanlar.** `P01–P12` aynı stroke kaydını 2D/3D girişten kullanır. Ekran isabeti kaynak yüz ve UV'ye dönüştürülür. Stroke, anlamı farklı renk, roughness ve normal kanallarını kendi kurallarıyla yazar. `L01–L10` Paint, Fill, Mask, Generator, Anchor ve tipli blend sırasını çözer. Anchor bağımlılığı döngü oluşturursa tanı üretir. Katman değişince yalnız ilgili tile bölgeleri yeniden değerlendirilir.
6. **Bake ve aktarım.** `B01–B08` değerlendirilmiş triangulation, UV revizyonu, cage ve tangent profiliyle kayıt alır. Repaint'te yeni UV texelinden kaynak yüzeye ve eski görüntüye dönülür. Normal haritası eski tangent çerçevesinden yenisine taşınır. `V05–V06` eski bake, eksik kaynak ve hedefteki kaybı export öncesi gösterir.

Kabul kaydı fixture, kaynak/çıktı hash'i, uygulama ve backend sürümü, seçenekler, toleranslar ve sonuçları içerir. WebGL2 başlangıç profili için yönlü dört köşe resmi, aynı koordinatlı iki ayrı UV noktası, dikdörtgen texture, mirrored normal, kapaklı silindir, iki materyalli ve iki UV'li mesh kullanılır. Headus Pack karşılaştırmasında sabit density ile sığdırma, sabit tile bütçesinde density ve sabit density ile tile azaltma ayrı deneylerdir. 1, 5 ve 30 saniyedeki geçerli sonuçlar, pin, flip, overlap ve ölçüm koşulları ile kaydedilir. §16.4 sürükleme, paint ve iptal süreleri ölçülecek hedeflerdir.

## P0-A kaynak ve kullanım

P0-A, v0.6.0 entegrasyonunda yerel primitive'ler için uygulandı. Plane
fixture'ı UV0 ve UV1'in bağımsızlığını, kaynak noktayı değiştirdiğinde
Checker görünümünü, Undo/Redo, JSON kaydı ve GLB attribute yönünü
paketli editörde doğrular. Box testi coincident noktaların kimliğini,
eski UV0'ın korunmasını ve portable JSON yüklemeyi denetler.

`PrimitiveObject.uv`, sürüm 1 içeren bağımsız bir kaynak kaydıdır. Her kanal kalıcı bir ID, ad, sabit GPU set numarası, köşe → nokta eşlemesi ve UV koordinatları taşır. Editör sıralaması kanal dizisini, materyal ise mevcut UV slot numarasını kullanır. Set sınırı mevcut WebGL2/glTF entegrasyonu ile UV0–UV3'tür. Daha eski primitive, ilk UV komutuna kadar jeneratör UV'siyle çalışır. Terfi sırasında yüz köşeleri ayrı kimlik alır. Boyutlar değiştiğinde mevcut authored koordinatlar ve mantıksal köşe bağlantıları korunur. Portatif sahne JSON'unda sadece kaynak verisi saklanır.

UI, `editPrimitiveUv` komutunu mevcut detay taslağında uygular. Seçilen kanal ve nokta UI durumudur. `primitiveRenderGeometry`, mevcut üçgen/köşe akışından dört seti GLB yazıcısıyla aynı GPU geometrisine verir. Nokta Apply işlemi derived geometriyi yeniler. Canlı sürüklemede konum tamponunu yeniden kullanacak artımlı güncelleme P1 işidir. İthal mesh kaynağı ve materyal UV bağları P0-B'de ayrı kayıtlar kullanır.

Kullanım. 3D Modeling'de bir Plane veya Box seç, **UV → Inspector** içinde **Duplicate UV channel** ile UV1 oluştur. Adını değiştir ve **Move up** ile gösterim sırasını değiştir. Atlas veya **Point** listesinden bir nokta seç. U/V değerleri için **Apply UV point** kullan. Material içindeki UV Transform ile Checker'ı UV1'e bağla. UV editöründe UV0'ı seçerken Checker UV1'i örnekler. **Export → GLB** ile iki UV attribute'u, **Apply & return → Save Scene JSON** ile editable kanal verisi çıkar.


## P0-B ithal GLB mesh ve materyal bağı

`indexModelMaterialSlots` her glTF düğümünün doğrudan mesh ve primitive
slotunu kaynak revizyonuna bağlar. Mesh kimliği ve vertex indeksi,
Three üçgen sırası korunarak UV noktasına çözülür. Aynı accessor'ı
kullanan diğer primitive'lerin vertex'leri seçilebilir alanın dışındadır.
Örtüşen koordinatlar ayrı kaynak vertex'lere aitse ayrı noktalardır.

`instance.meshUvs[node][mesh]` sürüm 1 kanal kaydıdır. Kanal kopyası
çözülmüş UV tamponunu çoğaltmak yerine `sourceSet` ve seyrek nokta
değişiklikleri taşır. Koordinatlar U-sağ / V-yukarı saklanır. Hazırlıkta
GPU ve GLB için V dönüşümü yalnız bir kez uygulanır. Aynı GLB mesh'i
iki düğüm kullanabilir. Düzenleme seçilen düğüm için bağımsızdır ve
orijinal GLB baytlarına yazmaz. Bu profil UV0–UV3 arasında, mevcut
koordinatı olan ve en fazla 8.192 vertex'li mesh'lerde düzenleme açar.
Daha büyük mesh'ler kaynak atlası üzerinden incelenebilir.

`instance.materialUvBindings[node][primitiveSlot][input]`, Base color,
Normal ve diğer PBR doku girişlerinin yerel kanal kimliğini tutar. **Material
default** seçimi atama düzeyindeki UV tercihini kaldırır. Materyal grafının
doku, dönüşüm ve renk alanı ayarları kaynak materyalden gelir. Renderer farklı
UV setleri isteyen atamalar için pose-local materyal ve sampler varyantları
hazırlar. GLB bu varyantları ayrı `texCoord` ile yazar ve aynı bake edilmiş
görseli paylaşabilir. Chorono projesi ortak materyal kimliğini, yerel UV
kaynağını ve bağı düzenlenebilir olarak saklar. Normal kullanan UV değişirse
geçersiz kaynak tangent kaldırılır ve örnekleme bazından türetilir.

Kullanım. İki kapılı GLB'yi aç, Door B'yi seç ve **UV → Mesh** içinden
boya primitive'ini aç. UV0'ı kopyala ve UV1'de bir nokta düzenle.
**Material → Material Slots → Mesh texture UVs** içinde Door B'nin
**Base color UV** değerini UV1'e bağla. Door A'da UV0 seç. Aynı boya
materyalinde Checker iki farklı yerleşimi gösterir. Önizleme kanalını
değiştirmek bağı değiştirmez. Export'ta iki boya primitive'inin
`TEXCOORD_0/1` tamponları ve texture `texCoord` alanları doğrulanır.

Boş/kısmi kanal üretimi, kanal silme ve yeniden bağlama işlemi, arka plan
resmi seçimi ve seam/topoloji aktarımı kalan UV teslimlerinde izlenir.

## P0-C ilk teslim · Planar ve Box

**UV → UV Projection** bölümünde aktif mesh ve düzenleme kanalı için yüzleri
atlasta, **Projection faces** listesinden veya **Pick faces in viewport**
ile seç. Viewport'ta Shift seçime ekler, Alt seçimden çıkarır. GLB için
yüzler kaynak üçgenleridir. Yerel primitive'lerde mantıksal poligonlar
seçilir. **Planar** için **Auto** veya yerel X/Y/Z eksenini seç. **Box**
her yüzü baskın işaretli eksenine göre gruplar. Seçimin mesh-local rest
koordinatları kare tile'a en-boy oranı korunarak sığdırılır. Box yön
grupları ortak ölçek kullanır ve aynı tile içinde üst üste gelebilir.

**Preview projection** atlası ve 3D Checker örneklemesini günceller.
**Cancel projection** taslağa ve Undo geçmişine yazmadan önizlemeyi kaldırır.
**Apply projection** aktif kanalı tek Undo adımında günceller. Kaynak revizyonu
değişirse eski önizleme kapanır. Düzenleme kanalı ile materyalin örneklediği
kanal bağımsızdır. Checker'ı görmek için seçilen mesh'in Base color UV
bağını düzenlenen kanala ayarla.

GLB'nin seyrek `corners` kaydı, üçgen sırasındaki `cN` kimlikleriyle
yeni UV'leri saklar. Seçilmeyen köşeler mevcut UV'lerini korur. Geometri
hazırlığında gerekli indexed akış açılır. Konum, sıralama, öznitelikler,
skin, morph ve materyal grupları korunur. WebGL viewport ve GLB export
aynı hazırlanmış UV akışını kullanır. Destek sınırı mesh başına 8.192
kaynak vertex ve 8.192 üçgendir. Seçim, seam ve ek projeksiyon çerçeveleri
aşağıdaki kapanış bölümünde açıklanır.

## P0-C · Cylinder ve Sphere

**UV → UV Projection** menüsünde **Cylinder** veya **Sphere** seç,
yerel X/Y/Z eksenini ayarla ve mevcut **Preview projection**,
**Apply projection**, **Cancel projection** akışını kullan. Varsayılan
eksen Y'dir. Merkez kaynak mesh'in yerel sınır kutusundan alınır.
Seçim daralsa da projeksiyon ekseni ve UV dikişi aynı yerde kalır.

Cylinder yan yüzleri açısal U ve doğrusal yükseklik V ile tile'ın alt
üçte ikisine açar. Eksen uçlarındaki düz kapaklar yukarıda iki ayrı
UV bölgesine yerleşir. Sphere U için boylamı, V için enlemi kullanır.
Kutup köşesi, ait olduğu yüzün boylam aralığının ortasına yerleşir.
Dikişin iki tarafında U 0 ve 1 ayrıdır. Dikiş iki vertex arasından
geçerse yüz içi interpolasyonu korumak için U komşu tekrara uzanabilir.
Bu durumda dikiş boyunca örnekleme materyalin mevcut Repeat ayarını kullanır.

Kabul kontrolü. Paketli editörde kapaklı Cylinder ve kutuplu Sphere
oluştur, Base Color'a Checker bağla ve birer yüzü seçim dışında bırak.
Preview ve Cancel sırasında viewport görüntüsü karşılaştırılır. Apply,
Undo ve Redo doğrulanır. GLB'de aynı konum sırası, seçilmeyen UV'ler,
kapak bölgeleri, dikişteki 0/1 ayrımı, kutup köşeleri ve Checker resmi
kaynak ve beklenen değerlerle karşılaştırılır.

## P0-C kapanış · Seçim, dikiş ve projeksiyon çerçevesi

**UV Selection → UV component** ile nokta, kenar, yüz veya ada seç.
**Pick … in viewport** ile aynı bileşeni sahnede seç. **Sync UV selection**
açıkken iki görünüm aynı seçimi gösterir. Kapatıldığında atlas ve viewport
ayrı seçim tutar. Shift ekler, Alt çıkarır. **Box select UV** atlas kutusu,
tam içerilen nokta, kenar veya yüzleri seçer. Ada modunda kutuya giren yüzün
adası seçilir. Kenar modunda tek kenarla **Edge loop** düz devamı arar.
İki kenarla **Shortest edge path** yerel uzunlukları kullanır. Dikişler,
kesikler ve manifold olmayan bağlantılar yol için sınır oluşturur.

UV komşuluğu, aynı kaynak kenarındaki eş koordinatlı iki ters yönlü
yüzü birleştirir. UV noktası kimliği bağımsızdır. Birden fazla ada aynı
koordinatlarda bulunabilir. İçe aktarılan mesh, mevcut glTF vertex
indekslerini kullanır. Aynı konuma denk gelen farklı indeksler kaynakta
tanımlı ayrımı korur. **Mark Seam** ve **Clear Seam**, aktif kanalda
açılım niyetini değiştirir. **Cut UV**, seçilen manifold kenarın dikiş
sınırını açar ve ikinci yüzdeki ilgili UV köşe örneklerine ayrı sahiplik
verir. Kestiğin UV noktasını sonradan taşırken öbür yüzdeki örnek sabit
kalır. Bir kesik, alternatif bağlantı yolu varsa aynı ada içinde kalabilir.
Dikiş işareti kesikten bağımsız olarak temizlenebilir.

Kaynak kanaldaki isteğe bağlı `seams` ve `cuts` alanları kararlı kenar
kimliklerini taşır. Önceki belgeler boş kümelerle açılır. Dikiş komutları
tek taslak Undo adımıdır. Mark ve Clear materyal örneklemesini değiştirmez.
GLB çıktı akışı, bağımsız UV köşelerini yazar. Açılım niyeti Chorono
proje kaydında tutulur.

**Projection space** ile **Local**, **World** ya da **Gizmo** seç.
Local mesh'in kaynak koordinatlarını kullanır. World, mesh'in
kaydedilmiş sahne dönüşümünü uygular. Gizmo, dünya uzayında kökeni,
XYZ dönüşü ve boyutu düzenlenebilir bir eksen takımıdır. Ortadaki
tutamaç sürüklenebilir. **Correct texture aspect** seçeneğinde
görüntünün piksel genişliğini ve yüksekliğini gir. Düzlemsel haritalar eşit fiziksel mesafeyi eşit piksel mesafesine
eşler. Açısal haritalar piksel oranına göre U/V yönünde daralabilir. Dikişin farklı kenarlara oturduğu
durumlarda sonuç kullanılan sampler ayarına bağlıdır.
**Reproject last**, etkin mesh ve kanal için detay oturumundaki son
Apply kapsamını ve ayarlarını geri çağırır. Geçerli kaynakta yeni
önizleme üretir. Apply ve Cancel aynı taslak sınırını kullanır.

Kabul akışı T06–T10 için iki kapılı indexed GLB, döndürülmüş Box,
kapaklı Cylinder ve kutuplu Sphere kullanır. Seçimi iki yönde ve
bağımsız modda doğrular. Dikiş niyeti, kesik, Undo/Redo, yeniden açma,
dikdörtgen piksel oranı ve kaynak yüz sırası ayrı denetlenir.

## P1 ilk teslim · Disk adaları ve pinli LSCM

**UV → UV Unwrap** altında seçili yüzlerle **Unwrap method → LSCM**
seç ve **Preview unwrap**'ı çalıştır. Açılım, mevcut UV koordinatlarının komşuluğu yerine kaynaktaki
yüz bağlantılarını, seçimin sınırını, işaretli seam'leri ve UV kesiklerini
kullanır. Disk olmayan bileşenlerde otomatik seçenek, yüz komşuluk
ağacının dış kenarlarını kesik adayı olarak getirir. Bu başlangıç, kesik
sayısını veya UV doluluğunu optimize etmez. Nonmanifold bağlantılar,
yön hataları ve bow-tie vertex'ler için kaynak kimliğiyle tanı üretilir.

**Point** modunda **Pin selected UVs**, seçilen UV kopyalarının mevcut
koordinatlarını aktif kanalın köşe pinlerine yazar. **Hard** hedef kesin
kısıt, **Soft** hedef ağırlıklı terimdir. Noktanın UV'si değiştikten
sonra tekrar **Pin selected UVs** ile hedef güncellenebilir.
**Unpin selected UVs** kısıtı kaldırır. Pinler Chorono proje kaydında
kalır. GLB, çözülen UV koordinatlarını yazar.

Çözücü alan ağırlıklı LSCM kullanır. **Correct texture aspect** açıksa
aynı kare piksel metriği açılıma da uygulanır. Pini olmayan adalar temel
bir tile ızgarasına sığdırılır. Pinli adalar hedef konumlarını korur.
Seçili sonuçta ters veya çökmüş üçgen ve iç kesişme varsa Apply açılmaz.
İş özel Worker'da yürür. Kapsam, kaynak veya seçim değişirse eski sonuç
geçersiz olur. **Apply unwrap**, koordinatları ve önizlenen kesikleri
tek Undo adımında yazar. **Cancel unwrap** önceki örneklemeyi geri getirir.
[LSCM yöntemi ve gradyan denklemleri](https://brunolevy.github.io/papers/LSCM_SIGGRAPH_2002.pdf)

## P1 ikinci teslim · Live Unwrap

**UV → UV Unwrap** bölümünde **Live Unwrap**'ı aç ve **Point** modunda
atlas üzerindeki pin hedefini sürükle. Aynı bağlı UV noktasını paylaşan
pinler birlikte taşınır. Dikiş veya kesikle ayrılmış kopyalar bağımsız
kalır. Klavye ile düzenlemek için **Live pin** listesinden hedefi seç,
U/V değerlerini gir ve **Preview pin move**'u kullan.

Her taşıma oturumu, ilgili adaları ve LSCM sistemini bir Worker'da hazırlar.
Worker bir çözüm çalıştırırken yalnız en yeni bekleyen konumu saklar.
Sürükleme çözümü, son geçerli koordinatlardan başlar. Geçerli sonuç atlası
ve 3D materyali birlikte günceller. Sonlu koordinat, pin, yön veya çakışma
denetimi başarısız olursa son geçerli görüntü kalır. İşaretçi bırakıldığında
son konum tam yakınsama toleransıyla yeniden çözülür.

**Apply pin move**, doğrulanan son hedefi, UV'leri ve varsa yeni kesikleri
tek Undo adımında kaydeder. **Cancel pin move**, Esc, kaynak revizyonu
değişikliği veya etkin mesh ve kanalın değişmesi işi kapatır ve taslak
önizlemeyi kaldırır. Paketli editörde T15–T17 için eğri bir indexed glTF
yamasında Checker önizlemesi, geçersiz pin, iptal, değişen revizyon, tek
Undo/Redo ve dışa aktarılan GLB koordinatları doğrulanır.

## P1 üçüncü teslim · Convex açılım ve Relax

**Unwrap method → Automatic (LSCM + convex)**, LSCM'yi dener ve geçersiz
ada sonuçlarını pozitif eşit ağırlıklı Tutte açılımıyla yeniler. Birleşik
yerleşimde çakışma sürerse tüm adalar için convex aday sınanır.
**Convex (Tutte)** ile bu yöntemi doğrudan seçebilirsin. Çözücü, disk
sınırını kare piksel uzayında dışbükey bir çembere dizer, iç noktaları
komşularının ağırlıklı ortalamasından hesaplar. İki hard pin varsa başlangıcı
hedeflere göre döndürür ve ölçekler. Ek pinlerin kısıtlı çözümü ayrıca
yön ve çakışma testlerinden geçer. Çelişkili kısıtlar hata verir.
Live Unwrap aynı oturumdaki LSCM çözümünü güncellemeye devam eder.
Kapalı torus fixture'ı, sanal kesiklerden sonra çakışan LSCM adayını ve
geçerli convex sonucu karşılaştırır. [CGAL ve Tutte yöntemi](https://doc.cgal.org/latest/Surface_mesh_parameterization/index.html)

**UV → UV Relax** altında seçili UV yüzlerini **Shape and scale**
veya **Angles** hedefiyle düzelt. Shape, alan ağırlıklı yerel döndürme ile
ortak ölçeği kullanır. Angles, her üçgen için yerel ölçeği de çözerek açı
bozulmasını azaltır. Varsayılan Shape ölçeği başlangıçtaki UV alanından
hesaplanır. **Set target density**, çözümün hedefini px/m cinsinden
belirler. Ölçüm, sahnenin kayıtlı dünya dönüşümünü ve **Correct texture
aspect** altındaki çözünürlüğü kullanır. Varsayılan çözünürlük 1024 × 1024.
Önizleme sonucun eriştiği yoğunluğu gösterir. Sabit sınırlar ve pinler
erişilebilen yoğunluğu kısıtlayabilir.
[Mesh parametrelemede yerel/global yöntem](https://diglib.eg.org/items/1c7f0781-b0b2-4934-9ebb-cb558c399221)

**Keep island boundaries** ada sınırlarını korur. Seçilmeyen bağlı
yüzlerin sınırı ve uygulanmış hard pinler bu seçenek kapansa da sabit
kalır. Soft pinler ağırlıklı hedeflerdir. Relax delikli adalar üzerinde
çalışır, var olan kesikleri korur ve seam işaretinden yeni kesik üretmez.
Worker daha düşük enerji ve geçerli yön ile çakışma koşullarını sağlayana
kadar adımı küçültür. Geçerli adım bulunamazsa son geçerli UV'ler korunur.
**Apply Relax** tek Undo adımıdır. **Cancel Relax** kaynak UV'leri geri
gösterir. T20 için tam adımda katlanma üreten içbükey bir bölge kullanılır.
Paketli editörde Checker, hard pin, sınır UV'si, bağlı iç köşeler ve GLB
çıktısı birlikte doğrulanır.

## P1 dördüncü teslim · Stitch ve Weld

**UV Selection → Edge** modunda iki yüzün paylaştığı seam kenarını veya
aynı iki UV adası arasındaki karşılık gelen kenar zincirini seç.
**Stitch and Weld → Stitch** altında referans yüzünü ve **Stitch bias**
değerini seç. Bias 0 referans sınırını, 1 karşı sınırı sabitler.
**Align UV islands**, seçilen sınırın karşılıklarına göre kare piksel
uzayında öteleme ve döndürme yapar. **Scale UV islands** eş ölçek ekler.
Aynı adanın iki tarafında düzenleme seçilen sınır noktalarıyla sınırlıdır.
**Weld stitched points** kapalıyken hizalanan sınırın iki tarafı ayrı
UV noktaları ve açık bir UV kesiti olarak kalır.
[Stitch ayarları ve adaların hizalanması](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Modifiers/files/GUID-24EF7F46-6E18-4400-81CE-432BF001884B.htm)

**Weld**, eşleşen kenar uçlarını veya **Point** modunda seçilen uyumlu UV
noktalarını tek kaynak UV noktasına bağlar. Yerleşim seçenekleri **First
point**, **Last point**, **Weighted** ve **Coincident only**. Weighted,
birinci nokta ile diğer seçili noktaların ortalamasını harmanlar.
Coincident için U/V toleransı 1e-7. Birleştirilen her grup tek bir kaynak
geometri vertex'ine ait olmalıdır. Tamamlanan sınırın kesik ve seam bilgisi
temizlenir. İşlem, sabit tarafı veya hard pini bozan sonuçları, kopuk UV
fanlarını, yüz katlanmasını ve etkilenen adalar arasındaki iç çakışmayı reddeder.

Her aracın **Preview**, **Apply** ve **Cancel** akışı vardır. Apply tek Undo
adımıdır. Yerel primitive köşeleri ortak nokta kimliğini kullanır. İçe
aktarılan indexed mesh, proje JSON'unda bir köşe numunesi ile aynı kaynak
vertex'e ait diğer köşelerin bu numuneye doğrudan bağını saklar.
Birleştirilmiş noktayı düzenlemek bağlı köşeleri birlikte taşır. **Cut UV**
koordinatı değiştirmeden sahipliği ayırır. Viewport ve GLB aynı çözülmüş UV
akışını kullanır. Kaynak konumları, üçgen sırası ve materyal slotları korunur.

T25 için gerçek indexed glTF üzerinde Checker bağlanır. Önce iki UV sınırı
kesilip farklı yön ve ölçeğe taşınır. Stitch önizleme ve iptal, ayrı sınır
olarak uygulama, ardından Weld, tek noktayla iki tarafı düzenleme, Undo/Redo,
proje yeniden açılışı ve GLB köşe koordinatları doğrulanır.

## P1 beşinci teslim · Sayısal dönüşüm, Align, Mirror ve Snap

**UV → UV Transform → Transform** altında nokta, kenar, yüz veya ada
seçimini U/V boyunca taşı, döndür ve ölçekle. **Pivot**, sınır kutusu
merkezi, nokta merkezi, orijin veya sayısal U/V konumu olabilir.
**Pixels** modunda dönüş ve ölçek çözünürlüğün gerçek piksel uzayında
hesaplanır. **UV units** modunda dönüşüm doğrudan normalleştirilmiş
U/V alanını kullanır. Texture boyutu UV araçları arasında paylaşılır.
Düzenlenmemiş çözünürlük 1024 × 1024 kabul edilir. Pozitif açı U-sağ/V-yukarı
uzayında saat yönünün tersidir. Sıfır ve negatif ölçek reddedilir.

**Align**, tek açık nokta veya kenar zincirini uçları arasındaki doğruya,
U'ya veya V'ye hizalar. **Relative** piksel uzayındaki zincir mesafe
oranını, **Equal** eşit aralığı uygular. Doğru modu uçları korur. Eksen
modunda **Keep endpoints** açıkken uçlar seçilen eksene zaten hizalı
olmalıdır. Kapalı, dallanan ve kopuk zincirlerde tanı gösterilir.
[UV hizalama referansı](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Modifiers/files/GUID-86034121-F9ED-487C-A49F-45299FF7BFE1.htm)

**Mirror → Flip U / Flip V** seçilen tam adaları ortak pivot çevresinde
aynalar. Yüz bazındaki beklenen yön işareti, UV koordinatlarıyla aynı Undo
adımında proje kaydına girer. **UV winding** satırı bilerek aynalanan
yüzleri, yerel fold'u ve çöken yüzleri ayrı sayar. Önceki belgelerin yönü
ada alanından türetilir. Projeksiyon yeni koordinat ürettiği yüzde önceki
yön kaydını temizler. Unwrap doğruladığı pozitif yönü yazar. Relax ve Stitch
kayıtlı yön beklentisini denetler. İthal mesh'te normal map UV'si
değiştiğinde mevcut tangent yenileme yolu devreye girer.

**Snap** için **Pixel edge**, **Texel center**, **Grid**, **UV point** veya
**UV edge** seç. İlk iki seçenek aynı dikdörtgen tile'da sırasıyla piksel
sınırlarına ve yarım piksel merkezlerine gider. **Snap reach** piksel
uzayındadır. **Tile U/V** hedefin alt-sol tam sayı koordinatıdır.
**Keep inside target tile** açıkken seçim tile içinde kalır ve hedef
kenarlar tile sınırında kırpılır.
[UV düzenleme ve tile koordinatları](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Modifiers/files/GUID-A7CC32F5-40BE-4DE5-A364-05E7986D4BA5.htm)

**Preview** Checker ve atlası birlikte günceller. Esc ve **Cancel**
önizlemeyi geri alır. **Apply** tek Undo adımıdır. Geçerli sonuç hard
pinleri, mevcut nokta sahipliğini ve kesikleri korur. Etkilenen yüzün
yönünü bozan, alanını çökerten veya diğer UV yüzleriyle iç çakışma
oluşturan aday reddedilir. T21, T23 ve T24 için kayıtlı yön, yerel fold,
2048 × 4096 üzerinde 90° dönüş ve iki ayrı piksel snap sonucu paketli
editör, proje JSON'u ve GLB köşe koordinatları üzerinden denetlenir.

## P1 altıncı teslim · UV kalite ölçümü ve texel yoğunluğu

**UV → UV Quality → Analyze UVs** seçili yüzleri ölçer. Seçim boşken
aktif mesh'in UV kanalını inceler. Rapor texture genişliği ve yüksekliğini
kullanır. Dünya üçgen alanı, UV alanı ve piksel alanı ayrı değerlerdir.
Fiziksel yoğunluk, toplam piksel alanının toplam geçerli yüzey alanına
oranının kareköküdür. Metre kalibrasyonu olan ithal model ve yerel
primitive için birim px/m'dir. Kalibrasyon öncesinde dünya dönüşümü
uygulanır ve sonuç normalize birim olarak gösterilir. Px/m hedefi gereken
**Relax**, **Target density** ve **Equalize density** işlemleri ithal
modelde **World dimensions** kalibrasyonunu kullanır.

Anizotropi, piksel uzayındaki yüzey Jacobian'ının tekil değerlerinin
oranıdır. Alan bozulması, her yüzün texel alan çarpanını ait olduğu adanın
ölçek referansına veya seçilen yoğunluk hedefine göre ölçer. Rapor alan
ağırlıklı medyanı, P95'i, maksimumu ve anizotropi sınırını aşan yüz
sayısını gösterir. Yüz raporunda beklenen yönle düzeltilmiş minimum
işaretli alan ve sorun türleri görülür. Ada özeti tam adayı ölçer.
[UV ölçeği ve bozulma referansı](https://docs.blender.org/manual/en/4.5/modeling/meshes/uv/editing.html)

**Atlas overlay** anizotropi, alan, yoğunluk, çakışma ve yüz sorunlarını
ayrı gösterir. Çakışma denetimi üçgen iç kesişimlerini toplar ve yüz
çiftlerine bağlar. Yalnız ortak kenar teması çakışma sayılmaz. Raporlanan
UV² alanı çiftler üzerindendir. Seçili yüzlerin dışındaki aday yüzler de
çakışma aramasına katılır. Uzun tarama sınıra ulaşırsa sonuç kısmi olarak
işaretlenir. Yüzü, çifti ya da tüm saptanan problemli yüzleri seçebilirsin.
Kaynak, hedef mesh, seçim veya texture çözünürlüğü değiştiğinde önceki
rapor geçersiz olur.

Ada modunda **Preview target density** ile px/m hedefi belirle.
**Preview equalize density** hareket edebilen adalar için ortak RMS
yoğunluğu hesaplar. **Surface area**, toplam piksel alanını koruyan
ağırlığı kullanır. **Equal per island**, her adaya eşit önem verir. Ada
aynı oranda ölçeklenir. Tek sabit pin ölçek merkezi olabilir. Farklı
konumlardaki birden fazla hard pin veya adalar arası paylaşılan nokta
yoğunluk değişimini kısıtlar. Equalize bu adaları ayrı raporlar.
Önceki ve sonraki px/m değerleri önizlemede görülür. Apply tek Undo
adımıdır. Atlas yönü, nokta sahipliği ve dikişler korunur. Geçersiz yüz
veya çakışma oluşturan sonucu uygulama kapısı reddeder.

T27–T29 için kalibrasyonlu 1 m² patch, kaynağa yazılan eşit olmayan
nesne ölçeği ve aynı Checker ile dört kat UV piksel alanı karşılaştırılır.
Ölçüm, iptal, tek adım Undo/Redo ve GLB akışı birlikte denetlenir.

## P1 kapanış · Yerel Relax ve Unfold fırçası

**UV → UV Brush → Brush on atlas** ile fırçayı aç. **Brush mode** altında
**Relax** veya **Unfold** seç. Atlas üzerinde bir yüzün içinden başla ve
sürükle. İlk yüz çalışılacak adayı belirler. Aktif yüz seçimi varsa fırça o
kapsamda çalışır. Sürüklerken görünen elips, dokunun piksel boyutlarına
göre hesaplanan etki alanıdır. Dikdörtgen dokuda U ve V yarıçapı farklı
UV değerlerine karşılık gelir. Varsayılan doku boyutu 1024 × 1024 piksel.

**Brush radius (px)** fırça yoluna en yakın mesafeyle etkiyi sınırlar.
**Smooth** kübik, **Linear** doğrusal falloff uygular. Sıfır ağırlıklı
köşeler, hard pinler ve seçimin bağlı sınırı çözümde sabittir. **Keep brush
island boundaries** açıkken adanın çevresi de sabittir. **Relax** yerel
şekil enerjisini azaltır. **Unfold** mevcut UV ölçeğini sınırlarla
tutan bir LSCM adımı uygular ve kaydedilmiş ayna yönünü korur. İki mod da
UV nokta sahipliğini, bağlantıları ve kesik kimliklerini kullanır.

İşaretçi bırakıldığında Worker bir çözüm üretir. Atlas ve 3D materyal aynı
önizlemeyi gösterir. **Numeric dab** tek örnekli işlemi klavyeyle başlatır.
Katlanma, çöken yüz ve iç çakışma denetimleri çözümün adımını sınırlar.
Kaynak, seçim, mesh, kanal veya doku boyutu değişince önceki iş geçersiz
olur. **Apply brush stroke** tek Undo adımıdır. **Cancel brush stroke**
ve Esc önizlemeyi kaldırır. Uzun iş için **Stop brush solve** kullanılır.

T26, bir iç noktanın taşındığı, fırça içinde kalan bir hard pinin ve
yarıçap dışındaki başka bir iç noktanın sabit kaldığı indexed glTF ile
doğrulanır. İki modun Checker görünümü, GLB koordinatları, Undo/Redo ve
portable proje yeniden açılışı kabul akışına dahildir.

## P2 ilk teslim · Kontur ve bölge paketleme

**UV → Pack UV Islands** altında **Contour**, üçgen birleşimlerinden çıkarılan
gerçek UV konturlarını kullanır. **Bounding rectangles**, aynı ada ve piksel
bütçesi için dikdörtgen karşılaştırma profilidir. Seçim boşsa aktif kanaldaki
taşınabilir adalar, seçim varsa seçimin değdiği tam adalar paketlenir.
Seçilmeyen adalar, hard pin taşıyan adalar ve başka bir adayla aynı UV
noktasını paylaşan adalar engel olarak kalır. Soft pin hedefi adanın
öteleme ve dönüşünü takip eder. **Allow quarter turns** açıkken 90°
adımları hedef dokunun piksel uzayında denenir. Paketleme texel alanını korur.

**Island gap (px)** adalar arasındaki Öklid mesafesini, **Border margin (px)**
hedef bölgenin kenarlarından payı belirler. **Allow placement inside holes**
kontur profilinde dolu yüzeylerle iç boşlukları ayırır. **Region and search**
altından 0–1 atlasında dikdörtgen hedef ve ayrılmış dikdörtgen bölge seç.
Önizlemede hedef ve ayrılmış bölge atlas üzerinde işaretlenir. Doku genişliği
ve yüksekliği UV ölçüm ve dönüşüm araçlarıyla ortaktır.

Worker sıra kenarlarını ve konservatif satır maskeleriyle ızgara adaylarını
dener. Her dönüş kendi piksel konturundan taranır. Bir adayın çakıştığı dolu
hücre dizisi, aynı çakışmayı üretecek sonraki sütunları atlamayı sağlar.
Kontur ve bölge uçlarından üretilen kesin konumlar, kaba ızgaranın kaçırdığı
adayları da sınar. Hedef sınırı ve kontur
mesafeleri, son UV koordinatlarından yeniden oluşturulan yüzeylerle ayrıca
doğrulanır. Örneğin 4096 × 4096 atlas için 8 piksel ada boşluğu ve 4 piksel
kenar payı ayrı raporlanır. Rapor en yakın ada çiftini, en küçük kenar
payını, kaplanan alanı ve denenen konum sayısını gösterir.

Arama iki deterministik ada sıralaması ve en çok 100.000 konum dener.
Sığılamadığında mevcut texel yoğunluğu korunur ve tanı gösterilir.
**Apply pack** geçerli tam yerleşimi tek Undo adımında yazar.
**Cancel pack** ve Esc önizlemeyi kaldırır. Quick modunda **Stop pack
search** henüz devam eden aramayı iptal eder.
Materyal önizlemesi mevcut dokuyu paketlenen koordinatlarla örnekler.
P4, mevcut dokunun yeni UV düzenine yeniden yansıtılmasını ele alır.

T30–T32, T34–T36 için içbükey L, ince diyagonal, dar 4K temas, ayrılmış
bölge ve halka fixture'ları kullanılır. 4K'da değişken boyutlu 200
dikdörtgenin tamamı arama bütçesinde yerleşir ve kesin denetimden geçer.

## P2 ikinci teslim · Ada kilitleri ve UDIM

**UV → Pack UV Islands → UDIM tile dimensions** ile tile numarası,
genişliği ve yüksekliği girip **Save tile dimensions** seç. İlk ek tile
ile 1001'in geçerli boyutu da proje kaydına alınır. **Atlas tile** ile
tile'ları görüntüle. **Pack destination** bir tile'a yerleştirmeyi veya
tüm tanımlı tile'lar içinde aramayı seçer. Her tile kendi piksel boşluğu,
kenar payı ve ayrılmış bölgesiyle ölçülür. Bir tile içindeki sınır
teması bitişik UDIM görüntüsünün boşluk payını tüketmez.

**Island pack locks** altında bir ada seç. Konum kilidi mevcut tile'da
adanın merkezini sabitler. Dönüş kilidi açıyı sabitler. Ölçek kilidi
adanın mevcut piksel ölçüsünü, tile kilidi işaretlendiği tile numarasını
korur. **Allowed island tiles** hedef listesini daraltır. Bu kurallar
kaynak yüz kimlikleri üzerinden kanal kaydında tutulur ve ayrı ayrı
kaldırılabilir. Kesilen yüzler kendi kurallarını taşır. Birleşen adanın
tile gereksinimleri çatışırsa paketleme tanı gösterir.

Varsayılan **Scale unlocked islands (%)** değeri 100'dür. Kaynak tile'ın
piksel ölçeği hedef tile'ın U/V boyutlarına dönüştürülür. Örneğin 4096²
görüntüde 600 × 400 piksel alan kaplayan ada 2048 × 1024 tile'a geçince
240.000 px² alanı korur ve normalize UV'de sekiz kat alan tutar. Ölçek
kilidi açık adalar ayrı bir ölçek yüzdesi seçilse de mevcut yoğunluğu
korur. **UV Quality** her üçgeni ait olduğu tanımlı tile'ın çözünürlüğünde
ölçer. Tek bir tile'a sığmayan üçgenler raporda işaretlenir. Paketleme
öncesinde taşınacak adayı tile sınırından ayırmak veya eksik kaynak
çözünürlüğünü tanımlamak gerekir.

Paketli editörde T33, T37 ve T41 için 4K Checker'lı iki ada kullanılır.
Dönüş kilidi zorunlu dönüşü reddeder. Kilit kaldırıldığında merkez,
piksel alanı ve tile kilidi doğrulanır. Diğer ada 2048 × 1024 tile'a
aktarılır. Kalibreli 4096 px/m değeri, Undo/Redo, proje yeniden açılışı
ve ham GLB UV değerleri kontrol edilir. GLB raporundaki **UDIM export
mapping**, görüntü örnekleme biçimini ve proje kayıtlarını açıklar.
[glTF doku örnekleme kuralları](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#wrapping)

## P2 üçüncü teslim · Rigid ve stack ada grupları

**UV → Pack UV Islands → Island groups** altında en az iki ada seç.
**Create rigid group** aynı kaynak tile'daki adaların göreli konum ve
açılarını koruyan bir grup oluşturur. Üyelerden biri seçildiğinde Pack
grubun tamamını taşır. Kontur profili gerçek dolu alanların birleşimini
kullanır; grup içinde ve dışındaki piksel boşlukları ayrı doğrulanır.
Bir üyenin konum, dönüş, ölçek ya da tile kuralı ortak dönüşümü sınırlar.
Üyelerden biri hard pin veya paylaşılan noktalarla korunuyorsa grup
yerinde kalır.

Stack için **Stack master** ve **Stack bake policy** seç. **Preview stack**
kaynak mesh üzerindeki eş yönlü ve katı dönüşümle eşleşen yüzleri
hizalar. Ters UV yönü önce **Mirror** ile uyumlu hâle getirilebilir.
Hizalama UV nokta kimliklerini, hard pin'leri ve tile kısıtlarını korur.
**Apply stack** hizalama ve grup kaydını tek Undo adımında yazar.
**Cancel stack** ve Esc önizlemeyi kaldırır.

**UV Quality → Stack validation**, yüz eşleşmesinin geçerliliğini, ortak
boyama yerleşimini ve bake politikasını gösterir. **Master island**
ileride bake kaynağı olarak ana adayı belirler. **Unstack for unique
bakes**, her ada için ayrı hedef gerektiğini kaydeder. Texture Paint ve
Bake bu politikayı P3 ve P4'te kullanacaktır. Quality ve Pack, yalnız
eşleşmesi doğrulanmış stack yüz çiftlerinin örtüşmesine izin verir.
Stack paketlemede tek alan kaplar. Başka adaların çakışması rapora girer.

Kanalın mevcut v1 **packing** kaydı, grup türünü, kalıcı yüz kimliklerini
ve stack için ana yüz ile karşılık gelen köşe sırasını saklar. Kesme,
birleştirme veya koordinat düzenlemesi stack eşleşmesini bozarsa muafiyet
kalkar. **Dissolve group** grup kaydını kaldırır ve mevcut koordinatları
korur. GLB düzenlenmiş koordinatları ve mevcut örneklenen dokuyu taşır.
Düzenlenebilir grup kaydı Chorono proje JSON'unda saklanır.

## P2 dördüncü teslim · Mip seviyesine göre ada ve kenar boşluğu

**UV → Pack UV Islands → Mip clearance** bölümünden **Bilinear** veya
**Trilinear** seç ve **Target mip level** değerini gir. Trilinear bir
sonraki mip seviyesini de bütçeler. Hesap, her UDIM görüntüsünün mevcut
en küçük mip seviyesinde sınırlanır. **Filter footprint scale** değerini
1'in üzerine çıkarmak daha geniş filtre ayak izi için boşluğu artırır.
**Manual spacing** doğrudan ada ve kenar ayarlarını kullanır. Mip
profilinde elle girilen iki değer de alt sınır olarak korunur.

Her w × h hedef doku için örneklenen mip boyutları
max(1, floor(w / 2^level)) × max(1, floor(h / 2^level)) olarak
bulunur. Filtre yarıçapı her eksende bu çözünürlük oranıyla temel seviye
pikseline çevrilir ve piksel kenarları için 0,5 px pay eklenir.
İki ada arasındaki Öklid mesafesi, kare örnekleme alanını çevreleyen
dairenin yukarı yuvarlanan yarıçapının iki katıdır. Eksenlere paralel
bölge kenarında daha geniş olan eksen payı yukarı yuvarlanır.
Aday araması, rigid grup iç mesafesi ve son kontur denetimi aynı
tile değerlerini kullanır. Kenar payından sonra iç alanı kalmayan
tile aramadan çıkarılır. Bütün hedefler elenirse tanı gösterilir.

Örneğin **Trilinear**, hedef seviye 3 ve filtre ayak izi ölçeği 1 için
4096 × 4096 tile'da 48 px ada boşluğu ve 17 px kenar payı, 271 × 191
tile'da 50 px ada boşluğu ve 18 px kenar payı uygulanır.
**Mip clearance by tile** örneklenen çözünürlük ve uygulanan alt sınırları
gösterir. **Pack validation** gerçek en yakın mesafeyi ve gerçek kenar
payını gösterir. Önizleme koordinatları mevcut **Apply pack** komutuyla
tek Undo adımında kaydedilir ve GLB'nin UV özniteliklerine aktarılır.

Bu boşluk bütçesi varsayılan filtre ayak izi için geometrik bir
hesaptır. Ada kimliğini koruyan dilation ve mip görüntü üretimi P4'ün
çıktı hattındadır. Paketleme sırasında seçili profil arama girdisi olarak
kullanılır. Sonuç GLB'ye UV koordinatları olarak aktarılır ve mevcut
doku örnekleyici ayarlarıyla görüntülenir.


## P2 beşinci teslim · Seed, durdurma ve geçerli pack checkpoint'i

**UV → Pack UV Islands → Region and search → Pack search mode**
altından **Quality** seç. **Pack seed**, **Candidate budget** ve
**Pack time limit (s)** değerlerini gir. **Preview pack** önce kutu alanı
ve en uzun kenara göre iki yerleşim sırası dener. Sonraki sıralarda
ada boyutu önceliği seed, aday sırası ve kalıcı ada kimliği ile değişir.
Konum sabiti ve az sayıda izinli tile baştan yerleştirilir. **Quick**
önceki iki sıralı aramada ilk geçerli yerleşimi döndürür.

Her tamamlanan aday mevcut UV doğrulayıcısına girer. Geçerli adaylar
kullanılan hedef doku piksel maliyeti, kaplanan dikdörtgen alan ve UV
hareketi sırasıyla karşılaştırılır. Skorlar eşitse önceki aday korunur.
İlerleme, tamamlanan aday sayısını, en iyi geçerli adayın yaşını ve
yerleşim hash'ini gösterir. Seed, algoritma sürümü, kaynak ve seçenek
hash'i, aday sayacı ve doğrulanmış en iyi yerleşim Worker çıktısında
saklanır. Yarım kalan aday sayaçta yer almaz. Aynı build'de aynı
tamamlanan aday bütçesi, zamana bağlı farklı kesilme noktaları hariç,
aynı aday sırasını ve sonucu verir.

**Stop pack search** Worker'ı durdurup son doğrulanmış önizlemeyi
korur. Süre bittiğinde de en iyi geçerli yerleşim kalır. **Continue
pack search** aynı kaynak snapshot'ında sayaçtan devam eder ve yeni
bir aday bütçesi kullanır. **Apply best** sonucu tek Undo adımında
yazar. **Cancel pack** ve Esc önizlemeyi ve arama kaydını kaldırır.
Kaynak, UV seçimi veya atlas ölçüsü değişirse eski sonuç Apply alamaz.
Geçerli aday bulunamadığında mevcut koordinatlar korunur. Arama kaydı
proje verisi ve GLB dışında, UV çalışma alanının oturumunda tutulur.

P2'de kontrollü Headus karşılaştırması sıradadır.

## P3 ilk teslim · Atlas referansı ve Checker

**UV Layout → Display** altında **Checker background** ile atlas desenini
aç veya kapat. **Open reference image** seçili atlas tile'ına yerel bir
görsel bağlar. **Show reference image** aynı görseli geçici olarak gizler.
Şeffaf görüntüde Checker alttan görünür. Görselin üst satırı tile'ın
V=1, alt satırı V=0 kenarına denk gelir. Dikdörtgen resim bütün normalize
tile'ı doldurur. Görsel boyutu ayrıca gösterilir ve UV araçlarının
kullandığı piksel çözünürlüğü kendi ayarından okunur.

**Replace reference image**, yeni görüntü açıldıktan sonra önceki
görüntünün yerine geçer. Açma hatasında kullanılabilir referans kalır.
Bir model ayrıntı oturumunda tek referans tutulur ve yalnız seçildiği
tile'da görünür. **Clear reference** resim bağını kaldırır ve devam eden
açma işlemini iptal eder. Model oturumu kapanınca görüntü kaynağı bırakılır.

Görsel, editörün ortak MediaProbe ve bellek bütçesiyle bir kez açılır.
Atlas görseli ve Checker, UV çizgilerinin altında ayrı görünüm
katmanlarıdır. T04 kabulü gerçek editörde görüntü yönünü, Checker
görünürlüğünü, bozulan bir değişiklikten sonra kalan resmi, iki UDIM
tile'ını ve kompakt görünümü ölçer. GLB, kaydedilebilir 3D kaynak, katman,
varlık listesi ve Undo/Redo durumu görünüm değişikliklerinden önce ve
sonra karşılaştırılır. Düzenlenebilir proje görseli ve Texture Set
bağlantıları P3'ün sonraki teslimindedir.

## P3 ikinci teslim · Kalıcı Texture Set ve proje görseli

Proje ağacında 3D sahnenin **Textures** klasörüne **Add files…** ile
harici bir görsel ekle. Modeli aç, yüzeyi seç ve **Texture → Texture Set**
bölümünden bir materyal ataması seç. **Create Texture Set** o atamanın
UV kanalını, üretim çözünürlüğünü ve kanal başına proje görselini
kaydeder. Aynı materyali paylaşan iki atama ayrı set, UV kanalı ve
görsel kaynakları kullanabilir.

**Texture set channel** seçimi Base color ve Emission için sRGB,
Normal, Roughness, Metallic ve Occlusion için Linear etiketlerini
kullanır. Kanalın **source** listesinden başka bir proje görseli seçmek
aynı Texture Set kimliğindeki bağlantıyı değiştirir. Texture Preview
seçili kaynağın çözünürlüğünü ve görüntüsünü gösterir. Kaynak değişimi,
UV kanalı ve çözünürlük ayrı Undo adımlarıdır. **Apply & return**
taslağı ana projeye yazar. Portatif proje dosyası mevcut varlık
serileştirme hattıyla bağlantılı görselleri taşır.

Modelin isteğe bağlı Texture Set kaydı sürüm 1'dir. Yerel primitive
ataması nesne ve slot kimliğini tutar. İthal atama model revizyonu,
instance, node, mesh ve slot kimlikleriyle doğrulanır. Bağlantılar isim
üzerinden çözülmez. Kaynak görseller varlık indeksinde ve sahnenin
Textures grubunda görünür. Bir atama silindiğinde sahip olduğu set
aynı işlemde çıkarılır. Elle eklenmiş proje görselleri kitaplıkta kalır.

Bu teslimde görseller Texture çalışma alanındaki set girdileridir.
Set'in işlenmiş çıktısı, Paint ve Fill katmanlarıyla birlikte sonraki
**Layer Stack Output** adımında Material Graph'a bağlanacaktır.

## P3 üçüncü teslim · 2D Paint, Fill ve tipli bileşim

**Texture → Layers** altında seçili PBR kanalı için **Add Fill Layer**
veya **Add Paint Layer** kullan. Listenin üstü bileşimde en önde görünür.
Görünürlük, sıra ve katman opaklığı ayrı Undo adımlarıdır. Paint
katmanını seç ve Texture Preview üzerinde bir çizgi çiz. **Erase** aynı
katmanın örtücülüğünü azaltır, alttaki katmanı veya kaynak resmi gösterir.
Esc, bırakılmamış çizgiyi iptal eder. Kompakt görünümde Inspector'dan
ayarlarını seç, sonra **Texture Preview** sekmesinde boya. **Apply & return**
katmanları portatif 3D proje kaynağına yazar.

`ModelTextureSet.layers` isteğe bağlıdır ve alttan üste sıralıdır. Her
katman bir PBR portu taşır. Paint kaydı, tile 1001 için U-sağ/V-yukarı
yol noktaları, basınç ve fırça ayarlarını saklar. Fırça çapı ve spacing
kaydedilen çözünürlükte texel cinsindendir. Yeniden boyutlandırılan set,
yolu ve raster ayak izini normalize edilmiş UV alanında korur. Fare tam
basınçla çalışır. Kalemde basınç flow'u çarpar. Dab'ler yol uzunluğuyla
örneklenir ve bir stroke'un flow birikimine opaklık bir kez uygulanır.
Sürükleme sırasında çizgi ayak izini gösterir. Pointer bırakıldığında
atomik taslak komutu oluşur. Kaynak revizyonu değiştiğinde önceki gesture
sonuç yazamaz.

`rasterTextureLayers` bağlı görseli başlangıç katmanı olarak kullanır.
Renk sRGB'den lineere açılır, işlemden sonra sRGB'ye çevrilir. Scalar
veri görselin R kanalını gamma dönüşümü olmadan kullanır. Normal
katmanlarında +Y tangent yönü ve RNM kullanılır. Nötr normal
RGB(128, 128, 255)'tir. [Blending in Detail](https://blog.selfshadow.com/publications/blending-in-detail/)

Texture Preview çözünürlüğü en uzun kenarda 512 piksele kadar örneklenir.
Hesap, iptal edilebilir tek işlik Worker'da tamamlanır. Piksel tamponları
ve devam eden çizgi yalnız önizleme oturumunda tutulur. Bir set en fazla 64
katman, 1.024 stroke ve 65.536 yol noktası saklar. 3D yüzey boyama,
seam ve UDIM, gelişmiş katmanlar ve Material Graph çıktısı P3 kapsamındadır.

## P3 dördüncü teslim · Yüzeye boyama, UV dikişi ve UDIM

**Texture → Layers** altında bir Paint katmanı seç ve **Paint in viewport**
seçeneğini aç. **Viewport brush diameter (px)** ekran pikseli cinsindendir.
Texture Preview içindeki **Brush diameter** ise seçili tile'ın texel
ölçüsünü kullanır. Viewport'ta Select aracıyla seçili materyal atamasının
görünen yüzleri üzerinde çiz. Çizgi ekrandaki fırça çapını gösterir.
Bırakınca Texture Preview güncellenir. **Undo** bütün darbeyi, dikiş ve
tile sınırının iki tarafında tek adımda geri alır. Esc, sürüklemeyi veya
devam eden hesaplamayı iptal eder.

Yüzey boyama, o andaki kamera ve değerlendirilmiş mesh üzerinden üçgenleri
yakalar. Atama kimliği ve seçili UV seti birlikte çözülür. Diğer nesne ve
materyal slotlarının öndeki üçgenleri görünürlük hesabına katılır.
Worker yakın yüzeyleri ekran düzleminde çıkarır. Bir texel, UV
barycentric koordinatları ve clip W ile ekran düzlemine geri taşınır.
Böylece eğik yüzeyde fırça eliptik yerleşir. Dikişin iki tarafı ayrı UV
parçalarıyla aynı ekran darbesinden beslenir. Aynı texeli paylaşan adalar
tek dab'de en güçlü örtücülüğü paylaşır.

**UV → Pack UV Islands → UDIM tile dimensions** alanında kanalın
kullanılabilir tile'larını ve ayrı çözünürlüklerini tanımla. Texture Set
içindeki **Texture tile** seçimi önizleme ve 2D boyama hedefini değiştirir.
Viewport darbesi tüm tanımlı tile'lara aynı anda yazabilir. Tanımsız tile
bölgeleri kırpılır. Fırça alanındaki görünür yüzler tanımsız bölgeye
uzanırsa viewport bilgi verir. Proje görseli bağlantısı tile 1001'in
girdisidir. Diğer tile'lar Paint ve Fill katmanlarını kullanır.

Portatif kaynak, ekran yolu ve perspektif bilgisiyle görünür UV
parçalarını saklar. Kamera değişince eski boya hareket etmez. Piksel
tamponları Worker önizlemesine aittir. Önizleme tile başına 512 px
profilini kullanır. Görünürlük hesabı üçgen derinliğine dayanır.
Saydam dokuların piksel bazında örtücülüğü ile sahnede işlenmiş
Texture Set'i gösterme, Material Graph çıkışının devam işleridir.

## P3 beşinci teslim · Layer Stack Output ve sahne materyali

**Material → Node Library → Layer Stack Output** düğümünü ekle. Örneğin
**Base Color Map** çıkışını **Material Output → Base Color Map** girişine
bağla. Düğüm, onu taşıyan her materyal atamasının kendi Texture Set ve UV
kanalını çözer. Böylece aynı materyali paylaşan iki nesne farklı boya,
kaynak görseli ve UV kanalı kullanabilir. Katman düzenleme ve yeniden
boyama, bağlantı yapıldıktan sonra Texture çalışma alanında devam eder.
Boş kanal varsa materyalin o girişteki mevcut resim bağı kullanılır.

Renk ve emission sRGB, roughness, metallic, occlusion ve normal veri
girişleridir. Graph, katman sonucu için Texture Set'in UV setini kullanır.
Viewport, 2D sahneye yerleştirilen 3D kutu ve GLB aynı örnekleme hattından
beslenir. GLB güncel katman bileşimini piksel olarak yazar. Düzenlenebilir
katmanlar, bağlı proje görselleri ve kablolar Chorono projesinde saklanır.
Bağlı kaynak gerekli olduğunda GLB preflight çözülen görseli bekler.

Tek tile en uzun kenarda 512 px üretim önizlemesi kullanır. Birden fazla
UDIM tile, her hücre kendi UV alanını koruyacak şekilde en fazla 2048 px
kenarlı bir atlasta örneklenir. Atlas, glTF doku dönüşümünü kullanır.
Yerleşim düzeni seyrek büyüdüğünde örnekleme çözünürlüğü düşebilir.
Tam çözünürlüklü bake ve çıktı profilleri P4, seyrek tile sayfaları P5
teslimlerine aittir.

## P3 altıncı teslim · Katman grupları, maskeler ve anchor

**Texture → Layers → Add Group** ile bir grup oluştur. Grup seçiliyken
eklenen katman onun içine yerleşir. Var olan katmanı **Parent group**
ile taşı. **Move layer up/down** aynı seviyedeki sırayı değiştirir.
Bir grubu kaldırınca çocukları grubun eski konumuna taşınır. Grup
hiyerarşisi aynı PBR kanalında en fazla dört seviye derinleşir.

**Isolated** modunda çocuklar boş bir yüzeyde bileşir. **Pass through**
modunda çocuklar alttaki yığınla bileşir. Grup maskesi ve opaklığı
oluşan sonuca bir kez uygulanır. Örneğin renk katmanındaki **Multiply**,
geçişli grupta alttaki rengi kullanır. Normal kanalı RNM bileşimini
kullanır. Gruplar görünürlüklerini alt katmanlarına da uygular.

**Add Layer Mask** seçili katmana ayrı bir gri tonlu yüzey ekler.
**Mask fill value** başlangıç kapsamıdır. **Edit mask** ile o kapsamı
görüntüle, Texture Preview veya etkin viewport fırçasıyla boya. Silgi
maske boyasını azaltıp başlangıç kapsamını gösterir. Katmanın renk
boyası ve maskesi ayrı saklanır. **Invert**, **Blur** ve **Levels**
listede yukarıdan aşağı uygulanır. Blur, tile kenarındaki değeri uzatan
ayrılabilir kutu filtresidir. Yarıçapı kaynak texel cinsindendir.

**Layer coverage anchor** aynı kanalda daha önce değerlendirilen
bir katmanı veya grubu kimliğiyle okur. **Before mask and opacity**
kaynak kapsamını, **After mask and opacity** etkin kapsamı kullanır.
Grup çıktısı çocuklarının ardından değerlendirilir. Bir taşıma anchor'ı
geçersiz kılarsa editör etkilenen maskeyi bildirir ve önceki sırayı korur.
Kaynak katman silinirse ona bağlı maskenin girdisi sıfır kapsam olur ve
efekt sırası korunur. Anchor'lar katman adından bağımsızdır.

Texture Preview, Layer Stack Output ve GLB bake aynı bileşim sonucunu
kullanır. Portatif dosyada grup ve anchor kimlikleri, sıralı efektler ve
maske fırça kayıtları bulunur. ID maskeleri, bake map generator'ları,
Smart Preset ve bölgesel yeniden değerlendirme sonraki işlerdir.

## P3 yedinci teslim · Yüz kimliği maskesi ve fırça presetleri

**Texture → Layers → Add Layer Mask → Mask source → Face IDs** ile
katmana kesin yüz kimliklerinden oluşan bir maske ekle. **Edit mask**
açıkken viewport'un Select aracıyla görünen bir yüzü seç. Shift yüzleri
seçime ekler. **Mask face IDs** listesi aynı kimlikleri çoklu seçime
açar. Her seçim bir Undo adımıdır.

Kaynak, Texture Set'in materyal atamasına ve topoloji kimliğine bağlıdır.
Yerli mesh'lerde poligon kimliği, ithal mesh'lerde kaynak üçgen sırası
kullanılır. UV köşelerinin ayrılması yüz kimliğini korur. Raster işlem,
Texture Set'in güncel UV kanalından her tile için texel merkezlerini
sınar. Üst üste binen UV'lerde seçilen yüzlerin kapsamları birleşir.
Topoloji kimliği değiştiğinde kapsam sıfıra döner ve arayüz yeniden yüz
seçimini ister. Bu profil atama başına 8192 üçgene kadar seçim sunar.
Texture Preview, Layer Stack Output ve GLB çıktısı aynı kapsamı kullanır.

Bir Paint katmanını veya boyanabilir maskeyi seç. **Brush presets**
altında bir ad yazıp **Save brush preset** ile ayarları Texture Set'e
kaydet. Preset; işlem, değer, çap, spacing, flow, opaklık, sertlik,
basınç eğrisi ve viewport çapı ile etkinliğini içerir. **Load brush
preset** araç ayarlarını değiştirir. Preset listesi aktif kanal ve
boyama hedefiyle eşleşen kayıtları gösterir. Ekleme ve kaldırma Undo'ya
girer. Bir Texture Set en fazla 32 preset saklar.

Basınç eğrisi örnekler arasında enterpolasyondan sonra `pressure^gamma`
uygular. Gamma değeri .25–4 arasındadır. Eski stroke'lar için varsayılan
1'dir. Dairesel fırça deterministik örneklenir. Bu profil rastlantısal
fırça izi ve özel fırça ucunu henüz içermez. Bake map generator'ları,
Smart Preset ve kirli bölgelerin yeniden değerlendirilmesi P3'te açıktır.

## P3 sekizinci teslim · Polygon Fill

**Texture → Layers** altında bir Paint katmanı veya boyanabilir layer
maskesi seç. **Brush tool → Polygon Fill** ve **Polygon fill scope**
seçimlerini yap. Değer ve opaklığı ayarla. Viewport'un Select aracıyla
görünen bir yüze tıkla.

- **Triangle** tıklanan render üçgenini doldurur.
- **Polygon** aynı kaynak poligon kimliğindeki üçgenleri doldurur. İthal
  glTF'de kaynak yüz bir üçgendir.
- **UV island** Texture Set'in örneklediği kanaldaki adayı doldurur.
  Açık Cut sınırları korunur.
- **Linked mesh** ortak mesh kenarları üzerinden bağlı yüzlere yayılır.
  UV dikişleri bağlantıyı kesmez.

Dört kapsam da çıktıyı aktif materyal atamasının üçgenleriyle sınırlar.
Kaynak maskeye veya katmana tek Undo adımında işlenir. Kesişen UV
üçgenlerinde aynı texel tek kez boyanır. Adres listesi yalnız tıklama
anında kayıtlı ve pozitif kesişim alanı olan UDIM tile'larını içerir.
Bir yüzün geçerli tile kapsamı yoksa editör nedeni bildirir.

UV köşeleri ve kaynak üçgen sırası paint kaydına yazılır. UV'yi
sonradan taşımak veya yeni tile açmak önceki boyanın koordinatlarını
değiştirmez. Texture Preview, Layer Stack Output ve GLB aynı texel
merkezi kuralını kullanır. Tam çözünürlüklü surface reproject akışı P4
kapsamında kalır.

Gelişmiş Texture Paint araçları ve Smart Preset sonraya alındı. P4
geliştirmesi bake hazırlığıyla devam eder. Mesh map tabanlı generator
çalışması, ilgili bake haritaları hazır olduğunda ele alınır.

## P3 dokuzuncu teslim · Base Color için Texture Mode

3D sahnesinde mesh ve materyal yuvasını seç. **Texture → Texture Set**
altında UV kanalını ayarla ve **Base color → Edit Texture** düğmesini aç.
Seçili yuvanın UV üçgenleri 2D boyama yüzeyinde kılavuz olarak görünür.
Fırça izi, fare bırakılmadan yanındaki 3D görünümde güncellenir. Kılavuz
boya piksellerinden ayrı tutulur. Büyük mesh'lerde kılavuz ilk 8192
üçgeni gösterir. Önizleme kamerası sürüklenerek çevrilir.

Editör bağlı katmanlı belgeyi veya seçilmiş proje bitmap'ini açar.
Bağlı kaynak bulunmadığında beyaz bir tabanla başlar. Tuvalin uzun kenarı
en fazla 2048 pikseldir. Bu bağlantı Base Color ve UV tile 1001 için
geçerlidir. Texture Set'in mevcut Base Color paint ve fill katmanları,
yeni belgeyi kaynak olarak kullanıp onun üzerinde bileşir.

**Apply texture copy** yeni, katmanları düzenlenebilir bir proje görseli
oluşturur ve onu sadece seçili atamaya bağlar. Aynı materyal veya kaynak
görsel başka yuvalarda paylaşılabilir. **Apply & return** bu bağı ve
görseli birlikte ana projeye aktarır. **Save Scene JSON** katman reçetesini,
kaynak görselleri ve PNG'yi gömer. GLB seçili UV kanalında örneklenen
bileşik Base Color PNG'sini taşır.

## UV Layout · Doku kaynakları

**UV → UV Layout → Textures** alanında aktif UV kanalı ve tile için
**Add texture…** ile birden çok statik görsel seçilebilir. **Use project
image…** mevcut bir proje görselini bağlar. Satır seçimi atlasın arka
planını değiştirir. Çift tıklama, Enter veya **Edit**, seçilen kaynağı
tile'a yerleştirilmiş UV kılavuzuyla Texture Mode'da açar.

**Apply texture copy** düzenlenebilir belgeyi ve düzleştirilmiş önizlemeyi
aynı UV bağlantısına yazar. Diğer tile ve kanal bağlantıları kendi
kaynaklarını korur. **Apply & return** ve **Save Scene JSON** ile
bağlantılar ve belgeler birlikte kaydedilir. UV bağlantısı atlas için
görsel kaynağıdır. Materyal görünümünün PBR girişleri Texture Set ve
Material Graph üzerinden bağlanır.

## P4 ilk teslim · Low/high eşlemesi ve cage önizlemesi

Düşük detaylı hedefi seçip **Texture → Texture Set** altında bir set ve
UV kanalı oluştur. **Texture Bake** bölümünden **Bake source mesh** ile
ayrı yüksek detaylı mesh'i seç. Kaynak kendi UV kanalına ihtiyaç duymaz.
Birden fazla glTF primitive'i olan node'da her primitive ayrı seçilir.
Hedef render üçgenleri aktif materyal atamasıyla sınırlıdır.

**Cage outward distance** ışının hedef normal yönündeki başlangıcını,
**Cage inward distance** hedefin arkasındaki bitişini belirler. Değerler
yapılandırılmış sahne uzayındadır. Kalibrasyon yapılmamış ithal modellerin
ölçüsü sunum ölçeğini izler. **Preview bake cage** aktif tile'ın texel
merkezlerinden yalnız seçilen kaynak primitive'ine ışın gönderir.
Önizleme doku oranını korur ve uzun kenarı 256 pikselle sınırlar.
Tanı haritası modelin yanındaki **Texture Preview** panelinde açılır.
Kompakt düzende sonuç hazır olduğunda **Texture Preview** sekmesine geç.
**Return to texture** önceki texture görünümüne döndürür.

- Yeşil tek kaynak isabetini, kırmızı isabetsizliği gösterir.
- Sarı birden fazla derinlikte isabeti, mor hedef UV örtüşmesini gösterir.
- Ortak üçgen kenarındaki aynı derinlik tek isabet sayılır. Geçersiz UV
  yüzleri ayrı sayılır. Hedef yüzey dışındaki texeller şeffaftır.

Bu aşama statik mesh'leri ve normal boyunca otomatik cage'i kullanır.
Model veya UV değişikliği sonucu temizler. İş iptal edildiğinde veya
inspector kapandığında Worker durur. Sonuç önizlemede kalır ve sahne
kaynağına yazılmaz. Harita üretimi, düzenlenebilir cage ve tangent
uyumu P4'ün sonraki adımlarıdır.

## P4 ikinci teslim · Cage ile tangent-space normal haritası

**Texture → Texture Bake** altında düşük detaylı hedefin Texture Set
UV kanalını ve tile'ını seç. **Bake source mesh** listesinden yüksek
detaylı kaynağı seç. Aynı cage mesafeleri geçerlidir. **Bake normal map**
seçili tile için uzun kenarı en fazla 512 piksel olan hızlı önizlemeyi üretir.
**Show diagnostics** isabet, kaçırma, çoklu derinlik ve UV örtüşmesi
bilgisini gösterir. İsabetsiz ve çakışan texeller normal haritasında
nötr kalır. Hiç geçerli isabet bulunmadığında Apply kullanılamaz.

**Apply baked normal** seçili tile'ın kayıtlı boyutunda yeniden örnekler,
PNG'yi projeye gömer ve hedef materyal atamasının normal girişine bağlar.
Atama ve görsel tek Undo adımıdır. Aynı materyali paylaşan diğer
atamalar bağımsız kalır. Aynı tile yeniden
bake edilebilir. **Remove baked normal** o tile bağını kaldırır.
Hedef yerel geometri veya örneklenen UV değiştiğinde eski map etkin
örneklemeden çıkar. Projedeki kayıt ve görsel yeniden bake için
korunur. Yüksek kaynak sonradan değiştirildiğinde yeniden bake gerekir.

Kaynak normal isabet üçgenindeki barycentric ağırlıklarla okunur.
Hedefte MikkTSpace corner tangent'ları UV kanalından üretilir.
Bake, viewport ve GLB aynı tangent işaretini kullanır. GLB normal
girdisi doğrusaldır ve seçili UV kanalını referans gösterir.
[glTF 2.0 tangent ve normal sözleşmesi](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

Bu profil statik mesh, otomatik normal-offset cage ve tile başına
PNG kullanır. Açık bake işlemi kaynak, cage veya UV girdisi değişince
iptal edilir. Kullanıcı mesh'inden cage alma sonraki P4 teslimidir.

Masaüstü doğrulama sahnesinde yüksek modelin dört pahlı kabartması
düz hedef yüzeye bake edilir. Aynalı UV1 üzerindeki dört yön ve nötr
alanlar önizlemede ve GLB'nin PNG'sinde ayrı ayrı karşılaştırılır.
Düşük modelin GLB konumları düz kalır.

## P4 üçüncü teslim · Cage ile Ambient Occlusion haritası

Düz hedef mesh'i ve **Texture → Texture Set** altında UV kanalını seç.
**Texture Bake** bölümünde ayrı yüksek detaylı mesh'i, cage mesafelerini
ve **AO distance** değerini ayarla. Mesafeler değerlendirilmiş sahne
uzayındadır. **Bake AO map** aktif tile için uzun kenarı en çok 256
piksel olan bir önizleme üretir.

Cage'in tek isabet verdiği her texelde yüksek yüzeyin dış yönünde
32 kosinüs ağırlıklı ışın örneklenir. Yalnız seçilen yüksek mesh
içindeki, girilen mesafeye kadar olan engeller hesabı etkiler. Beyaz
açık yüzeyi, koyu değerler çevresel gölgelenmeyi gösterir. İsabetsiz
ve örtüşen texeller nötr beyaz kalır. **Show diagnostics** bu bölgelerin
nedenlerini gösterir.

**Apply baked AO** seçili tile çözünürlüğünde hesaplanan PNG'yi ve
materyal bağlantısını tek Undo adımında yazar.
**Remove baked AO** aktif tile bağını kaldırır. Topoloji veya UV
imzası değişirse eski kayıt örneklemeden çıkar. Yüksek mesh veya mesafe
değişikliklerinde sonucu tekrar bake et. Normal ve AO bağları aynı
Texture Set içinde kendi kanallarında saklanır.

GLB, AO'yu seçili UV kanalına bağlı `occlusionTexture` olarak yazar.
Kırmızı kanal doğrusal örneklenir. [glTF 2.0 occlusion texture](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#material-occlusiontexture)

Masaüstü kabulünde düşük mesh düz kalır. Yüksek mesh'teki dört
pahlı kabartma AO haritasında temas gölgesi üretir. Test, kısa ve uzun
mesafelerin etkisini, UV1 üzerinde aynı pikselleri, uygulanmış 3D
görünümü, Undo/Redo ve portable yeniden açmayı kontrol eder.

## P4 dördüncü teslim · Base Color ve tangent normal yeniden projeksiyonu

Kaynak kullanılan UV kanalını tut. **UV → Duplicate UV channel** ile ikinci
bir kanal oluştur ve açılımı onun üzerinde düzenle. **Texture Set** içinde
kaynak kanal ve **Base color** veya **Normal** girişini seç. **Texture
Reprojection** altında hedef kanalı seçip **Preview reprojection** ile yeni
atlası incele. **Apply reprojected copy**, seçili materyal yuvasındaki o
girişe hedef UV kanalını ve PNG'yi birlikte bağlar. **Cancel reprojection**
taslağı bırakır. **Remove reprojected copy** kaynak örneklemesine döndürür.

Raster, hedefin her texel merkezini aynı yüzün aynı barycentric noktasıyla
kaynak UV'ye taşır. Base Color premultiplied doğrusal renk uzayında
filtrelenir. Normal haritası ilk MikkTSpace çerçevesinden mesh uzayına
çözülür ve hedefin tangent çerçevesinde yeniden kodlanır. Aynalı UV'de
GLB hedef kanalın tangent işaretini taşır. Kaynak görsel, katmanlar ve
bake kayıtları durur. Kaynakta yeni boya uygulandıktan sonra çıktı
kopyasını güncellemek için yeniden projeksiyon çalıştırılır.

İlk aktarım profili, eşleşen face/corner'ları olan ve tile 1001 içinde
kalan iki UV kanalıyla çalışır. PNG'nin uzun kenarı 512 pikselle sınırlıdır.
Base Color kaynağı Texture Set görseli veya bileşik katman çıktısıdır.
Normal için mevcut normal bake ya da Texture Set'teki normal kaynağı
kullanılır. Örtüşen hedef içleri Apply'ı engeller.

## P4 beşinci teslim · Ada boşluğu, mip ve GLB denetimi

**Mip padding target** altında **Trilinear** ve kontrol edilecek mip'i seç.
Paketleyicinin trilinear örnekleme ayak izi, hedef piksel çözünürlüğünde
ada arası boşluğu ve atlas kenar payını doğrular. Boşluk uygunsa kaplanan
kenar texelleri UV adasının dışına genişletilir. Mesh'in kapladığı
şeffaf texeller ve çizilen alan olduğu gibi kalır. Yetersiz boşlukta hedef
UV'yi yeniden paketle veya **Linear sampling** profilini seç. Mip denetimi
bir aktarımda 256 adaya ve 4096 üçgene kadar çalışır.

Trilinear profil GLB sampler'ına mip filtreleme tercihini yazar. Kontrol
edilen seviye güvenli alanın ölçüm hedefidir, GLB'nin seviye tavanı değildir.
GLB materyal raporu UV ve geometri değişince yeniden bake gereken Normal/AO
haritalarını, kaynak veya hedef UV'si değişince yeniden projeksiyon gereken
girişleri nesne, kanal ve tile ile listeler.

Masaüstü doğrulamasında renkli kaplama ve pahlı kabartmadan üretilen
normal haritası aynalı UV1'e taşınır. Hedefteki kenar dolgusu, GLB
trilinear sampler'ı, tangent işareti, Undo/Redo, kaydet/aç ve sonradan UV
değişince gösterilen rapor denetlenir.

## P5 ilk teslim · Büyük UV taraması ve çoklu UDIM ölçümü

UV kalite taraması, sol kenar sırasını korurken V aralıklarını satır
kovalarında indeksler. Ayrık yükseklik aralıkları, kesin örtüşme testi
bütçesine girmez. Uzun üçgenlerin indeks üyeliği sınırlıdır; yoğun
aralıklar düzenli sol kenar taramasını kullanır. Yüz çifti sırası ve
çakışan alan hesabı korunur.

[UV kalite ölçümü](../../../../scripts/model3d/benchmark-uv-quality.mjs) üretimdeki
kalite ve örtüşme fonksiyonlarını 8192 üçgenli tek tile ile aynı üçgen
sayısına sahip farklı çözünürlüklü dört UDIM'de çalıştırır. Her sahne
ayrı Node sürecinde ölçülür. Ortanca ve p95 süreler, süreç tepe RSS'i,
alan, yoğunluk, bozulma, tarama tamamlanması ve kalite özeti hash'i
JSON'a yazılır.

| Sahne | Ortanca kalite önce → sonra | Ortanca tam örtüşme önce → sonra | Tepe RSS önce → sonra |
| --- | ---: | ---: | ---: |
| Tek tile | 32,0 → 28,1 ms | 11,4 → 6,2 ms | 180,7 → 180,5 MiB |
| Dört UDIM | 27,4 → 27,3 ms | 10,4 → 6,0 ms | 200,5 → 187,8 MiB |

Bu yerel ölçümde iki sahnenin kalite hash'i aynı kaldı. Etkileşimli
bütçedeki örtüşme taraması her iki sahnede de tamamlandı. Ölçüm CPU
kalite algoritmasına aittir; atlas GPU yüklemeleri ve yeni solver
profilleri ayrı P5 teslimleri olarak ölçülür.

## P5 ikinci teslim · Çoklu UDIM GPU atlası

`ModelGraphTextures`, pozun çalışma kümesinde her Layer Stack çıkışını
kendi kanalının sıralı katman anlık görüntüleriyle önbellekler. Renk
katmanı değiştiğinde Roughness atlası yeniden üretilmez. UV seti ve
atlas yerleşimi, yüz maskesi kapsamı, bağlı görsel ve bake kaynağının
piksel revizyonu ilgili kanalı geçersiz kılar. Son başarılı örneğe ait
atlaslar tutulur. Başarısız örneğin yeni rezervasyonları serbest bırakılır.

Karşılaştırma temeli `475e87ac`. Apple M2 ve ANGLE Metal üzerinde
Chromium'da editörün üretim derlemesi 1440 × 900 pikselde çalıştırıldı.
İçe aktarılan modelde 1001, 1002, 1011 ve 1012 tile'larının kaynak
çözünürlükleri sırasıyla 1024 × 1024, 1536 × 768, 768 × 1536 ve
1024 × 512. Base Color ve Roughness çıkışı 1024 × 1024 boyutunda
birer RGBA8 atlası kullanıyor. Her derlemede beş ayrı editör açılışı
ve renk katmanı görünürlüğü üzerinden 35 düzenleme ölçüldü.

| Ölçüm | Önce → sonra |
| --- | ---: |
| İlk açılışta atlas yükleme süresi, ortanca | 10,5 ms → 9,5 ms |
| Base Color düzenlemesinde atlas yükleme süresi, ortanca | 8,2 ms → 3,9 ms |
| Base Color düzenlemesinde atlas yükleme süresi, p95 | 9,9 ms → 4,5 ms |
| Base Color düzenlemesinde atlas yükleme sayısı | 2 → 1 |
| Base Color düzenlemesinde yeni GPU atlas tahsisi ve aktarılan veri | 8 → 4 MiB |
| İki kanal etkinken tepe atlas boyutu | 8 → 8 MiB |

Süre, WebGL2 `texSubImage2D` çağrısı ve hemen sonrasındaki `finish`
beklemesinin toplamıdır. Bellek, bu iki atlas için WebGL2
`texStorage2D` tahsislerinin format ve boyutlarından hesaplanır.
Sürücünün toplam bellek kullanımı ölçüm kapsamı dışındadır.
Roughness kapatılınca canlı atlas boyutu 4 MiB'a indi. Yeniden
açıldığında yalnız Roughness yüklendi.

Viewport'ta dört tile'ın renkleri ve katman değişikliği doğrulandı.
İki GLB çıktısı bayt düzeyinde eşleşti. Base Color ve
Metallic/Roughness için atlas ölçeği (0,5, 0,5) korundu.
Regresyon paketi 649 dosyada 4527 test geçti. MCP ve üretim
derlemeleri tamamlandı.

## P5 üçüncü teslim · ABF++ açılım profili

**UV → Unwrap method → ABF++** seç ve **Preview unwrap** ile açılımı
incele. **Apply unwrap** seçili yüzlerin UV ve kesim önerilerini tek
işlemde yazar. **Cancel unwrap** önizlemeyi kapatır. Worker çalışırken
**Stop unwrap** çözümü durdurur. Live Unwrap mevcut LSCM profilini kullanır.

Doğrudan ABF++, disk chart'ların açı uzayında çalışır. Üçgen açıları
π, iç vertex toplamları 2π ve iç fanlardaki sinüs kenar oranlarının
çarpımı 1 olacak şekilde göreli açı hatasını en aza indirir. Üçgen
satırları elimine edilerek iç vertex başına iki bilinmeyen içeren
Schur sistemi çözülür. Sinüs oranları logaritmik biçimde değerlendirilir.
Ardından mevcut konformal koordinat çözücüsü, kullanılan texture
oranını, hard ve soft pinleri uygulayarak optimize edilmiş üçgenlerden
UV'yi oluşturur. Tek çözünürlüklü profilin sonucu mevcut yön ve
çakışma denetimlerinden geçer. Tekillik veya yakınsama hatasında Worker
hata döndürür. [Sheffer vd., §§2–3](https://www.cs.ubc.ca/~sheffa/papers/abf_plus_plus.pdf)

Chromium'da üretim editöründe aynı içe aktarılan eğri yüzeyin 169
vertex ve 288 üçgeni iki yöntemle de aynı seçim, dış sınır, 1024 × 1024
ölçüm çözünürlüğü ve pinsiz koşullarda açıldı. Her iki sonuç bir ada
ve sıfır ek kesim üretti. İlk altı ölçüm UV Quality panelinden, açı
hatası ise GLB'deki çizim sırasındaki 864 köşe örneğinden hesaplandı.

| Ölçüm | LSCM | ABF++ |
| --- | ---: | ---: |
| Anizotropi ortancası | 1,162× | 1,212× |
| Anizotropi P95 | 1,395× | 1,349× |
| Azami anizotropi | 1,474× | 1,441× |
| Alan bozulması ortancası | 1,829× | 1,868× |
| Alan bozulması P95 | 9,367× | 9,014× |
| Azami alan bozulması | 17,435× | 16,476× |
| Göreli açı hatası RMS | %10,012 | %9,057 |
| Yüz sorunu | 0 | 0 |
| Çakışan yüz çifti | 0 | 0 |

İki profilde Checker önizlemesi, Apply, Cancel, Undo ve Redo çalıştı.
GLB'de geometri ve draw sırası eşleşti. Her profil kendi UV
koordinatlarını ve Checker dokusunu taşıdı. Tam regresyonda 649
dosyada 4.529 test geçti. MCP ve üretim derlemeleri tamamlandı.

## P5 dördüncü teslim · ARAP açılım profili

**UV → Unwrap method → ARAP** seç, **Preview unwrap** ile sonucu
incele ve **Apply unwrap** ile seçili yüzlere yaz. **Cancel unwrap**
önizlemeyi siler. **Stop unwrap** özel Worker'ı durdurur.

ARAP, doğrulanmış LSCM başlangıcından hareket eder. Bu başlangıç
geçersizse aynı pinlerle konveks Tutte açılımını dener. Her üçgenin
en yakın yön koruyan dönüşünü hesaplar ve ortak köşe koordinatlarını
seyrek sistemle günceller. `UvLocalGlobalSystem`, Relax ve ARAP'ın
kare texel uzayındaki gradyanlarını, dönüş hedeflerini ve pin
eliminasyonunu yürütür. Referans ölçeği başlangıç adasının UV alanı
ile yüzey alanından türetilir. Hard pinler sabit, soft pinler
ağırlıklı kalır. Serbest adanın yalnız çeviri serbestliği sabitlenir.
[Liu vd., §§4.3–4.5](https://cs.harvard.edu/~sjg/papers/arap.pdf)

Enerjiyi düşüren aday adım yön ve çakışma denetiminden geçer.
Geçersiz adım küçültülür. 96 geçiş bütçesine veya geometrik sınıra
ulaşıldığında **Last valid layout** son geçerli adayı sunar. Ortak
açılım işlemi seçili adaların yerleşimini tekrar doğrular.

P5 ABF++ karşılaştırmasının aynı portatif projesi kullanıldı.
Chromium'daki editörün üretim derlemesinde 169 vertex ve 288
üçgen, 1024 × 1024 ölçüm çözünürlüğü, aynı dış sınır ve pinsiz
koşullarda açıldı. Üç yöntem de bir ada ve sıfır ek kesim üretti.

| Ölçüm | LSCM | ABF++ | ARAP |
| --- | ---: | ---: | ---: |
| Anizotropi ortancası | 1,162× | 1,212× | 1,355× |
| Anizotropi P95 | 1,395× | 1,349× | 1,737× |
| Alan bozulması ortancası | 1,829× | 1,868× | 1,196× |
| Alan bozulması P95 | 9,367× | 9,014× | 1,916× |
| Göreli açı hatası RMS | %10,012 | %9,057 | %24,177 |
| Göreli kenar uzunluğu hatası RMS | %46,847 | %42,356 | %20,669 |
| Yüz sorunu | 0 | 0 | 0 |
| Çakışan yüz çifti | 0 | 0 | 0 |

Anizotropi, alan ve geçerlilik değerleri UV Quality panelinden alındı.
Göreli açı hatası GLB'nin 864 üçgen köşesinden hesaplandı. Kenar
hatasında GLB'deki çizim sırasının kenarlarına en küçük karelerle tek
bir ölçek uyduruldu ve göreli hatanın RMS değeri hesaplandı.

Checker önizlemesi, Apply, Cancel, Undo ve Redo üç profilde de
doğrulandı. Üç GLB'nin üçgen konumları ve sırası aynı, UV değerleri
profile özgü. 649 dosyada 4531 test geçti. MCP ve üretim
derlemeleri tamamlandı.

## P5 beşinci teslim · SLIM açılım profili

**UV → Unwrap method → SLIM** seç. **Preview unwrap** Worker'da
geçerli bir aday üretir. **Apply unwrap** seçili UV'leri yazar,
**Cancel unwrap** taslağı kapatır ve **Stop unwrap** Worker'ı durdurur.

SLIM'in simetrik Dirichlet profili, ARAP ile aynı doğrulanmış
LSCM veya Tutte başlangıcını ve pin altyapısını kullanır. Her üçgenin
kare texel uzayındaki Jacobian'ı için dönme ve tekil değerlere bağlı
ağırlıklar hesaplanır. Seyrek global çözüm her geçişte güncellenir.
Doğrusal çözüm bütçesine ulaşan yaklaşık yön, gerçek enerji azaldığında
ve geçerli UV ürettiğinde kullanılabilir.

Adım sınırı her üçgenin determinantının ilk pozitif kökünden
hesaplanır. Başlangıç ve bitiş yönü pozitif olsa bile aradaki bir
çökme noktasının üzerinden geçilmez. Geri izlemeli arama enerjiyi,
UV yönünü ve çakışmayı kontrol eder. Sınıra ulaşılırsa
**Last valid layout** son geçerli adayı sunar.
[Rabinovich vd., §§4 ve 6.1](https://cims.nyu.edu/gcl/papers/SLIM2017.pdf)

P5 ARAP karşılaştırmasındaki aynı 169 vertex ve 288 üçgenli portatif
proje, Chromium'daki üretim editöründe dört profille açıldı. Sınır,
seçim, 1024 × 1024 ölçüm çözünürlüğü ve pinsiz koşullar dört yöntemde
eşleşti. Her sonuç tek ada ve sıfır ek kesim üretti.

| Ölçüm | LSCM | ABF++ | ARAP | SLIM |
| --- | ---: | ---: | ---: | ---: |
| Anizotropi P95 | 1,395× | 1,349× | 1,737× | 1,782× |
| Alan bozulması P95 | 9,367× | 9,014× | 1,916× | 1,887× |
| Göreli açı hatası RMS | %10,012 | %9,057 | %24,177 | %24,778 |
| Göreli kenar uzunluğu hatası RMS | %46,847 | %42,356 | %20,669 | %21,025 |
| Simetrik Dirichlet enerjisi | 2,481 | 2,239 | 0,442 | 0,406 |
| Yüz sorunu | 0 | 0 | 0 | 0 |
| Çakışan yüz çifti | 0 | 0 | 0 | 0 |

Alan, anizotropi ve geçerlilik UV Quality panelinden okundu. GLB
açı ve kenar uzunluğu ölçümlerinde önceki karşılaştırmanın
yöntemi kullanıldı. Dirichlet enerjisi aynı GLB üçgenlerinden,
yüzey alanıyla ağırlıklandırılarak ve ada için enerjiyi asgariye
indiren tek ölçek uygulanarak hesaplandı. Rijit eşlemenin sıfır
olması için üçgen başına sabit 4 çıkarıldı.

Checker önizlemesi, Apply, Cancel, Undo ve Redo dört profilde de
doğrulandı. Dört GLB aynı konum ve üçgen sırasını, profile özgü UV
koordinatlarıyla taşıdı. Regresyonda 649 dosyada 4534 test
geçti. Tip kontrolü, MCP ve üretim derlemeleri tamamlandı.

## P5 altıncı teslim · İleri Relax

**UV → UV Relax → Relax goal → Minimum stretch (SLIM)** mevcut
geçerli UV'leri simetrik Dirichlet enerjisiyle düzeltir.
**Keep island boundaries**, **Relax strength**, **Relax iterations**
ve kalibre edilmiş sahnede **Set target density** kullanılabilir.
**Preview Relax** aynı Worker üzerinden çalışır. **Apply Relax** tek
Undo adımı yazar ve **Cancel Relax** önceki UV'leri gösterir.

U03 ve T20 kapsamındaki bu profil, açılımda kullanılan `SlimUvSystem`'i
`RelaxUvRegion` içindeki mevcut UV'ler, pinler ve doğru yönle çalıştırır.
Ayna yönlü adada hem Jacobian hem seyrek satırların U katsayıları yansır.
Kare texel uzayındaki referans ölçek başlangıç UV alanından veya
fiziksel yoğunluk hedefinden alınır. Hard pinler, seçilmeyen bağlı
yüzlerin kenarları ve açıkken ada sınırları sabit kalır. Soft pinler
ağırlıklı hedeflerdir.

Ortak `uvLayoutStepLimit`, hareketi kaynak köşelerine uygulanan ofsetler
ve etki ağırlıklarından sonra sınırlar. Determinantın ilk pozitif
kökünden önce durur. Sonraki geri izlemeli arama gerçek enerjiyi,
yönü ve seçilmeyen yüzlerle çakışmayı denetler. Geçerli başlangıç
ve azalan enerji akışı şartnamenin §6.4 sözleşmesini izler.
[Rabinovich vd., §§4 ve 6.1](https://cims.nyu.edu/gcl/papers/SLIM2017.pdf)

P5 açılım karşılaştırmasındaki aynı 288 üçgenli portatif proje
Chromium'daki üretim editöründe ölçüldü. Üç Relax hedefi için
kaynak UV, 1024 × 1024 ölçüm, 1 güç, 24 geçiş bütçesi, 48 sabit
sınır vertex'i ve bir merkez hard pin aynı tutuldu.

| Ölçüm | Başlangıç | Shape and scale | Angles | Minimum stretch |
| --- | ---: | ---: | ---: | ---: |
| Anizotropi P95 | 5,021× | 4,513× | 4,527× | 3,778× |
| Alan bozulması P95 | 1,912× | 1,917× | 5,207× | 1,870× |
| Göreli açı hatası RMS | %104,925 | %65,281 | %59,539 | %64,052 |
| Göreli kenar uzunluğu hatası RMS | %75,309 | %33,340 | %40,739 | %33,043 |
| Simetrik Dirichlet enerjisi | 3,530 | 1,599 | 2,519 | 1,513 |
| Yüz sorunu | 0 | 0 | 0 | 0 |
| Çakışan yüz çifti | 0 | 0 | 0 | 0 |

Anizotropi, alan ve geçerlilik UV Quality panelinden okundu.
GLB açı, kenar ve normalize Dirichlet ölçümleri önceki SLIM
karşılaştırmasının yöntemini kullanır. GLB çizim akışında geometri,
48 sınır UV'si ve merkez hard pini kaynakla eşleşti. Üç Relax
hedefinde Checker önizlemesi, Apply, Cancel, Undo ve Redo doğrulandı.
649 dosyada 4537 regresyon testi geçti. Tip kontrolü, MCP ve
üretim derlemeleri tamamlandı.

## P5 yedinci teslim · Quad Flow

**UV → Quad Flow** seçili dört köşeli yüzlerde çalışır. **Active quad**
yayılımın başlangıcıdır. Atlas aktif yüzü yeşil, yönü belirleyen ilk
kenarı daha kalın gösterir. **Flow direction** iki ekseni ayrı
kullanabilir veya ortak kenarlar üzerinden tüm yönlere yayılabilir.
**Preview Quad Flow** Worker'da aday oluşturur. **Apply Quad Flow** tek
Undo adımı yazar. **Cancel Quad Flow** taslağı kaldırır.

**Even** aktif quad'ın enine UV aralıklarını kopyalar. **Length**
her iki uçta ayrı ayrı, komşunun yerel 3D kenar uzunluğunu mevcut
kenar uzunluğuna oranlar. **Edge-ring average**, her quad'daki karşıt
kenarları aynı halka içinde gruplar ve tekil kenar uzunluklarının
ortalamasını kullanır. Tüm modlar aktif quad'ın koordinatlarını korur.
Yayılım mevcut UV ölçeğinde gerçekleşir.
[Blender Follow Active Quads](https://docs.blender.org/manual/en/4.5/modeling/meshes/editing/uv.html#follow-active-quads)

Yayılım geometri komşuluğundan yürür. Uç koordinatları ortak kenarda
ters sıralamayla eşleştirir. Açıkça işaretli seam ve mevcut cut
kenarları geçişi durdurur. Erişilen iki yüz arasındaki seam, Apply
işleminde UV cut olarak kaydedilir. Seçim dışındaki UV'ler sabit
kalır. Çelişen hard pin, kapalı düzensiz vertex fanı, ikinci bir
yayılım yolunun uyuşmaması veya geçersiz UV yerleşimi Apply öncesi
tanılanır. Araç kaynakta mantıksal quad topolojisi bekler.

Chromium'daki üretim editörüyle U05/T22 doğrulaması tamamlandı.

| Sahne | Sonuç |
| --- | --- |
| 24 quad'lı silindir, kapalı halka | Kapanış uyuşmazlığı gösterildi. |
| Silindir, `v0_v1` seam'i | 24 quad eşit aralıklı şeride yayıldı. Aktif quad ve iki kapak GLB'de kaynak UV'leriyle eşleşti. |
| Kutu, altı quad | Üç quad'lı kapalı vertex fanı kutup olarak tanılandı. |
| Küre kutbu | Seçili üçgen yüz ayrı tanı üretti. |
| Kutu, üç quad'lı yan şerit | Komşu UV genişliği Even ile 0,150, Length ve Edge-ring average ile 0,045. |

Düzensiz bir test şeridi üç uzunluk modunu ayrı sayısal sonuçlarla
doğrular. Kapalı halka ve kutup tanılarında kaynak UV'ler korunur.
Açılan halkada Preview, Cancel, Apply, Undo ve
Redo ile Checker görünümü ve GLB geometri/UV karşılaştırması doğrulandı.
Tip kontrolü, MCP ve üretim derlemeleri tamamlandı. Tam regresyonda
650 dosyada 4544 test geçti.

## P5 sekizinci teslim · Seyrek UDIM sayfaları

Birden çok tile içeren bir Texture Set'te **Texture Preview → Texture
tile** ile tile seçilir. Seçicinin yanında U/V adresi, önizlemenin
altında seçili tile'ın piksel boyutu görünür. Inspector, Layers
bölümünü Bake ve Reprojection'dan önce gösterir.

WebGL2, Texture Set'in doğrudan Layer Stack Output bağlantılarında,
tile'ların UV sınır dikdörtgeninin yarısından fazlası boşsa veya sınır
yoğun atlası aşıyorsa fiziksel sayfaları sıkı yerleştirir. Mevcut
tile bileştirme kodu renk, skaler ve bake verilerini aynı kurallarla
üretir. Shader her fragmanın mesh UV'sinden UDIM adresini hesaplar.
R8 sayfa tablosu fiziksel konumu verir. Filtre örneği sayfanın son
texel merkezinde sınırlanır. Boş UDIM, ilgili kanalın mevcut boş
atlas değerini kullanır.

Sahne dosyasındaki UV'ler ve Texture Set değişmez. Sayfa tablosu
ve fiziksel yerleşim poz doku önbelleğine aittir. Katman düzenlemesi
yalnız değişen kanalın fiziksel dokusunu yeniden üretir. Diskte
alt tile chunk'ları, kirli sayfa yükleme ve LRU yerleşimi bu adımın
devamıdır. Clustered WebGPU, sayfalı bir malzeme gördüğünde mevcut
WebGL2 yoluna döner.

**GLB** ve CPU'da bileştirilen Mix, Composite ve Mask operatörleri
affine atlası kullanır. Alpha Cutout Base Color da standart gölge
örneklemesini korumak için affine atlas kullanır. Seyrek viewport
eski affine sınırı aşan bir dizilimi gösterebilir. GLB ön kontrolü
bu durumda tile aralığı uyarısı gösterir.

Üretim editöründe Apple M2 üzerinde Chromium ve ANGLE Metal kullanıldı.
1001, 1010, 1231 ve 1240 tile'larına boyanan dört renk doğru
panellerde ölçüldü. Tablodaki iki yerleşim aynı üretim derlemesinde
dönüşümlü çalıştırıldı. Yoğun kontrol için yalnızca örnekleme profili
testte affine atlasa ayarlandı. Base Color ve Roughness açıkken her
profil beş yeni tarayıcı bağlamında yüklendi. Her bağlamda Base Color
katmanı yedi kez açılıp kapatıldı. Yoğun tahsis `2c96ed4e` tabanındaki
ayrı ölçümle eşleşti. Yoğun atlas kanal başına 2040 × 2040
ve tile başına 204 × 85 piksel. Sayfalı doku kanal başına 1024 × 1025
ve tile başına 512 × 512 piksel. İki shader kanalı 240 baytlık R8
tablosunu paylaşır.

| Ölçüm | Yoğun atlas | Seyrek sayfalar |
| --- | ---: | ---: |
| GPU doku tahsisi, iki kanal (MiB) | 31,75 | 8,01 |
| İlk GPU yüklemesi, medyan (ms) | 53,0 | 14,9 |
| İlk viewport çizimi, medyan (ms) | 430,7 | 454,5 |
| Base Color düzenlemesinde GPU aktarımı (MiB) | 15,88 | 4,00 |
| Düzenleme sonrası GPU yüklemesi, medyan (ms) | 10,1 | 4,6 |
| Düzenleme sonrası viewport çizimi, medyan (ms) | 108,3 | 161,0 |

Doku tahsisi WebGL2 iç formatı ve boyutundan hesaplanmıştır.
GPU yüklemesi, her `texSubImage2D` çağrısının etrafında
`gl.finish()` ile çevrelenmiş duvar saati süresinin toplamıdır.
Viewport süresi tıklamadan iki animation frame sonrasına kadar
geçen süreyi içerir. Tahsis ve aktarım değerleri ölçülen doku kaynaklarını
kapsar. Bu sahnede GPU aktarımı hızlandı. Daha yüksek çözünürlüklü
sayfalarla ilk çizim ve katman düzenlemesi medyanları yükseldi.

24051 ve 24060 tile'larının 2305. satırda bulunduğu ikinci sahne
de doğru panelleri çizdi. GPU doku tahsisi
8,03 MiB olarak ölçüldü.
Bu sahnede GLB ön kontrolü affine atlas sınırını bildirdi.
Dört tile'lı karşılaştırma sahnesinin GLB çıktısı tabanla bayt
düzeyinde eşleşti. Boş tile ve sayfa sınırı renkleri ayrı
WebGL2 piksel okumasıyla doğrulandı.

650 dosyada 4547 regresyon testi geçti. MCP derlemesi, TypeScript
kontrolü ve Next üretim derlemesinin compile ve generate aşamaları
tamamlandı.

## Bake çıktı çözünürlüğü

**Texture → Texture Set** temel tile'ın genişlik ve yüksekliğini,
**UV → Pack UV Islands → UDIM tile dimensions** diğer tile'ları tanımlar.
Bake Preview, önizleme ve çıktı boyutlarını birlikte gösterir.
Apply, hedef boyutta yeni cage ışınları izler. Bunun için mevcut
BVH ve UV texel merkezi hesabını yeniden kullanır. Worker satır
gruplarını çizip PNG'yi kodlar. İlerleme, iptal ve kaynak değişikliği
işin sahipliğine bağlıdır. Proje tek bir uygulanmış PNG ve gerçek
çözünürlüğündeki isabet sayılarını saklar.

Çıktı görseli, projeyi tekrar açan görsel çözücünün ortak 128 MiB
RGBA8 kare bütçesine tabidir. Örneğin 4096 × 4096 geçerlidir,
8192 × 8192 bu bütçeyi aşar. Geçerli boyut için kodlama belleği de
ayrıca rezerve edilir. 512 px üzerindeki tek 1001 tile'ına
doğrudan uygulanmış normal ve AO bake'leri GLB'de kendi PNG
boyutlarını korur. Çoklu tile veya ek katman bileşimi affine atlas
profilini kullanır. Viewport etkileşimli önizleme profilini kullanır.

Paketli editörde dört yönlü pahlı kabartma düşük hedefin aynalı UV1
kanalına bake edildi. Normal PNG 4096 × 4096 ve 16.777.216 isabet,
AO PNG 2048 × 2048 ve 4.194.304 isabet üretti. İki boyut da GLB'de
korundu. GLB normal yönleri ve AO temas pikselleri karşılaştırıldı.
İptal ve taşınabilir projeyi yeniden açma doğrulandı. Tam regresyonda
650 dosyada 4550 test geçti.

## Planlanan materyal bake ve render çıktıları

1. Önce aynı yüzeyde **Base Color, Roughness, Metallic, Emission ve
   Opacity** girişlerini UV görüntüsüne yaz. Aydınlatmasız kanal değerlerini
   sakla ve PBR girişine bağla. Base Color yeniden projeksiyonunun
   UV kaynak/hedef doğrulamasını kullan.
2. High → low materyal aktarımında cage isabetinden kaynak materyal
   slotunu ve kaynak UV koordinatını örnekle. Materyal ID ve maske
   çıktıları bu aşamada ayrı tipler olarak doğrulanır.
3. **Specular weight** ve **Specular color** için materyal girişleri
   ve bir GLB round-trip profili tanımla. Sahne ışığı ve kamerayla
   oluşan **Reflection** ayrı bir render pass'idir. Render pass planı
   Depth, World Normal, Object ID, Material ID, Diffuse, Reflection
   ve Shadow çıktılarının hedeflerini tanımlar.
   [glTF specular uzantısı](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_materials_specular)
4. Geometriden türetilen **Curvature**, **Height**, **Bent Normal**
   ve UV padding çıktılarını ayrı profillerde uygula. ORM paketleme
   ve dışa aktarma ön kontrolü hangi kaynakların bake gerektirdiğini
   açıkça bildirir.

## Dinamik Map planı

Dinamik map, sahne zamanından ve yüzey temaslarından hesaplanan tek
kanallı bir UV maskesidir. Kaynak belge alıcı mesh ve UV bağını,
efekt ayarlarını ve zamanlanmış olayları saklar. Poz, mesh revizyonu
ve UV bağı önizleme önbelleğinin anahtarına girer. Yoğun GPU
tamponları ve kare pikselleri kaynak belgeye yazılmaz.

| Adım | Teslim | Kabul |
| --- | --- | --- |
| Sayfa güncelleme | P5'te kirli sayfa güncellemesi ve bellek tahliyesi. | Tek temas yalnız kapsadığı sayfaları değiştirir. İptal ve belge değişimi eski sonuç yayınlamaz. |
| Yağmur | Zaman çizelgesindeki yağmur temaslarından ıslaklık maskesi. Temas noktası üçgen ve UV'ye çözülür. Material Graph üzerindeki Dynamic Mask Output, Roughness veya renk karışımına bağlanır. | Aynı zaman ve seed aynı maskeyi üretir. Oynatma, geri sarma ve doğrudan kareye gitme eşleşir. Dikişin iki tarafında iz devam eder. Birden çok tile senaryosu ölçülür. |
| Ayak ve tekerlek izleri | Aynı maskeye yönlü ayak izi ve mesafeye göre örneklenen tekerlek izi. Damga boyutu sahne birimiyle ayarlanır. | Ayak izi sadece temasta oluşur. Tekerlek durduğunda yeni iz yazmaz. Farklı FPS ile aynı hareket aynı izi verir. |
| Olay kaynakları ve ölçek | Parçacık ve temas kaynaklarının olay adaptörleri. Birikim, doygunluk ve zamana bağlı solma. Performans profili kirli sayfa sayısını ve GPU belleğini gösterir. | Birden fazla üretici ve alıcı bağımsız çalışır. Bake art arda karelerde oynatmayla aynı sonucu verir. |
| Çıktı | Seçili kareyi PNG veya Texture Set maskesine bake etme. PNG kare dizisi ve render köprüsü profili. GLB raporu seçili kareye sabitlenen maskeyi gösterir. | PNG, render ve viewport örnekleri eşleşir. Projeyi yeniden açma aynı zamanlanmış sonucu verir. |

Yağmur tesliminde temaslar sahne zamanıyla damgalanmış kayıtlar olarak
girilir. Var olan yüzey boyamanın üçgen → UV eşlemesi ve dikiş geçişi
kullanılır. Yağmur parçacıkları, ayak ve tekerlek verileri bu ortak
olay sözleşmesine sonraki teslimlerde bağlanır.
