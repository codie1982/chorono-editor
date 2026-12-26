# 3D Modüler Rig ve Pose Araçları

5 Aralık 2026 · Geliştirme planı. Kod denetiminin tabanı
`codex/editor-v0.6.0` üzerindeki `036c0fde` commit'idir. Ortak kanal ve
çoklu zincir kuralları [3D Wire Parameters planında](3d-wire-parameters-plan.md#modelden-bağımsız-rig-kontrolleri)
tanımlanır. Karakter profilleri [3D Animation planındaki](3d-animation-character-plan.md)
mevcut kabul adımlarını izler.

Kullanıcı seçtiği model parçasına **Rig Parçası Ekle** ile bir kontrol
grubu takabilir, kendi parçalarını oluşturabilir ve bu parçayı başka bir
modelde yeniden kullanabilir. Kol, el, bacak, omurga, teker, piston, yüz
ve sekiz kollu ahtapot şablonları aynı parça, rol, kontrol ve bağlantı
sözleşmesine dayanır. Her şablon ihtiyaç duyduğu çözücüleri belirtir.
Chorono Rig Teknik Sözleşmesi'nin s.6, 10 ve 13–15'teki değerlendirme sırası,
zemin, aşamalı kabul ve rol eşleme kararları bu iş akışlarına uygulanır.

## Özellikler ve kod karşılığı

| İstenen iş akışı | 0.6.0 kodunda bulunan temel | Eklenecek davranış |
| --- | --- | --- |
| Rig'i parçalardan kurma | [Manuel iskelet ve modele bağlama](../../../src/lib/model3d/rig/modelRigSkeletons.ts) çizilmiş bir iskeleti düzenlenebilir yerel tek mesh'in Skin kaydına taşır. | Parça seçici, gereken rol ve soketleri viewport'ta gösterme, seçili düğümden eşleme, ortak köke birden fazla parça takma. Önce kol ve el, ardından bacak, omurga ve mekanik gruplar. [Maxon Character Object](https://www.maxon.net/en/cinema-4d/features/character-object) |
| Eklem önerme, elle düzeltme ve aynalama | [Chain from Loops](../../../src/lib/model3d/modeling/organic/nativeLoopChain.ts) kullanıcının seçtiği omuz, dirsek ve bilek halkalarından merkez çıkarır. [İçe aktarılan geometri adaptörü](../../../src/lib/model3d/modeling/organic/importedLoopChain.ts) aynı tarifi kullanır. | Uygun halkaları veya şablon ankrajlarını kılavuz olarak öner. El profilinde avuç, parmak uçları ve boğumları önizle. Kullanıcı sürükleyebilsin ve seçili düzleme göre aynalayabilsin. Belirsiz noktada açık tanı ve elle yerleştirme sun. Bind'den önce test pozu göster. [AccuRIG Quick Guide](https://manual.reallusion.com/AccuRig-2/2.0/03-introducing-the-user-interface/quick-guide.htm) |
| Kılavuzdan kontrol üretme | [Native FK yardımcıları](../../../src/lib/model3d/modeling/organic/nativeFkHelpers.ts) tek kemiğe veya dala eklenir. [Kayıtlı IK](../../../src/lib/model3d/rig/modelRigSource.ts) içe aktarılan instance ve revizyon başına tek iki segmentli zincir taşır. | **Kontrolleri Üret** doğrulanmış zincire FK tutamaçları ekler. Uyumlu iki segmentli zincire hedef, pole ve IK/FK karışımı eklenir. Geçişte görünür poz eşlenir. Bir parmak veya uzun zincir, tek kıvrılma kontrolüyle sürebilir. [Blender Rigify](https://docs.blender.org/UATEST/manual/en/4.5/addons/rigging/rigify/basics.html) |
| El ve parmak grupları | [Adlandırılmış poz kütüphanesi](../../../src/lib/model3d/animation/modelCharacterPose.ts) aynı içe aktarılan model revizyonuna bağlı FK quaternion'ları ve yüz değerlerini yakalar. [Poz komutu](../../../src/lib/editor/detail/modelCharacterPoseCommand.ts) taban poza veya klipteki anahtarlara uygular. | Kavrama, yayma, başparmak karşılaması ve parmak başına düzeltme. Açık el, bardak tutuşu, yumruk ve iki parmakla sıkıştırma aynı poz grubu üzerinden kaydedilir. [Autodesk CAT Digit Manager](https://help.autodesk.com/cloudhelp/2025/ENU/3DSMax-Character-Animation/files/GUID-78C9927E-60AB-4E3E-BB57-C56998596D2F.htm) |
| Sürücü seçme, eğri ve Poz Öğret | [Sahne Wire v1](../../../src/lib/model3d/wiring/modelWireSource.ts) sayısal çarpan/ofset ve tek yazarı doğrular. [IK ve yüz Timeline adresleri](../../../src/lib/model3d/animation/modelCharacterPath.ts) var. [ModelPose](../../../src/lib/model3d/render/ModelPose.ts) kayıtlı IK'yi Wire örneklemesinden sonraki poz adımında çözer. | Uygun kanal alanından **Sürücü olarak seç** ve **Bu sürücüye bağla**. Canlı ölçüm, eşik ve tepki eğrisi, bir sayıdan birden fazla maskeli poza örnekleme. IK çıktısını ölçerek bağımlı başka bir kontrolü aynı karede sür. [Maxon Set Driven Keys](https://help.maxon.net/c4d/en-us/Content/html/5832.html) · [mGear RBF Manager](https://mgear4.readthedocs.io/en/master/rigbitsUserDocumentation.html#rbf-manager) |
| Kontrol panosu | [Alan bazlı Wire girişi](../../../src/components/detail/model3d/ModelWireFieldContext.tsx) ve [Face Controls](../../../src/components/detail/model3d/rig/ModelFaceControls.tsx) mevcut. | **Panoya Ekle** veya sürükle-bırak ile sayıya sürgü, iki uyumlu eksene XY pedi, anahtara düğme. Panelden viewport kontrolünü seç. El grubu ve yüz panosu ilk örnekler. [mGear Anim Picker](https://mgear4.readthedocs.io/en/master/animPickerUserDocumentation.html) |
| Çalışan parçayı şablon olarak kaydetme | [Character Package](../../../src/lib/model3d/character/characterPackage.ts) ve [kaynak aktarımı](../../../src/lib/model3d/character/characterSource.ts) seçili bütün instance'ın varlık ve kliplerini taşır. | **Rig Aracı Olarak Kaydet** bir parçanın rol adresleriyle kontrollerini, pozlarını, Wire kurallarını ve pano düzenini palete alır. Yeni modelde avuç/parmaklar, iki tekerli ön takım, piston veya yüz rolleri yeniden eşlenir. |
| Araç, yol, zemin ve kasa | [Curve3DSampler](../../../src/lib/model3d/modeling/spline/Curve3DSampler.ts) yay uzunluğu, teğet ve yönelim örnekler. [3D simülasyon adaptörü](../../../src/lib/model3d/simulation/modelSimulation.ts) parçacıklar için sınırlı statik çarpışma sağlar. | Yola bağlı hareket, direksiyon ve alınan yola göre teker dönüşü. Ardından seçili zeminde teker başına temas, sınırlı süspansiyon ve kasanın eğim/yatış kontrolü. Dört tekerli araç, ayarlanabilir sayıda teker parçası kullanan bir şablon. [Maxon Car Rig](https://www.maxon.net/en/cinema-4d/features/car-rig) · [Craft 4-Wheeler Extended](https://craftanimations.com/manual/cds-tools/4-wheeler-extended/) |

## Parçayı kurma ve yeniden kullanma

- Şablon sürümü, parça kimliği, gerekli/isteğe bağlı rol ve soket kimlikleri,
  kılavuzlar, eksen/birimler, kontrol türleri ve çözücü gereksinimleri
  saklanır. Bir rol bir veya birden fazla zincire eşlenebilir. Şablon
  içindeki poz ve Wire adresleri rollere bağlıdır. Sahne/instance/kemik ve
  varlık revizyonu referansları uygulanan parçanın eşlemesinde saklanır.
- **Ekle → Eşle → Önizle → Uygula** akışı tek taslak komutuyla sonuçlanır.
  Zorunlu rol eksikse viewport ve Inspector hangi parçanın beklediğini
  gösterir. Geçerli parça tekrar üretildiğinde aynı rollere bağlanmış
  seçim, Wire ve animasyon adresleri korunur. Değişen veya silinen roller
  açık yeniden eşleme ister. Kopya, kendi kimlikleriyle bağımsız çalışır.
- Kılavuz önerisi önce seçili halka merkezleri ve rolde tanımlı ankrajlarla
  başlar. İleri öneri, seçili mesh ve şablon ankrajlarından kol eksenini
  veya avuç düzlemini çıkarır. Parmak kökü ve ucu seçildiğinde, o rolün
  segment sayısına göre aradaki noktaları önerir. Belirsiz adaylar elle
  doğrulanana kadar kılavuz olarak kalır. Ayna düzlemi ve eksen yönleri
  profil bilgisi olarak kaydedilir. Asimetrik modelde her taraf ayrıca
  düzeltilebilir. Ayna işlemi pozitif dönüşüm tabanı kurar. Kullanıcı
  bind'i ve varsa ağırlık değişikliğini onaylar. Kılavuz ve test pozu
  key üretmez.
- Kullanıcı tek el, robot mafsalı veya piston gibi parçaları bütün bir
  iskelet kurmadan ekleyebilir. Mevcut native Skin ve içe aktarılan Skin
  profillerinin bağlama kuralları korunur. Model profilinin desteklemediği
  bind işleminin nedeni eşleme sırasında gösterilir.

## Poz Öğret ve IK sonrası ölçüm

**0.6.0 ilk profil.** İçe aktarılan rig'i **IK / Rig → Pose / Face**
alanında aç. **Pose Driver → Angle measurement** altında doğrudan
bağlı **Start bone** ve **End bone** ile **Reference node** ve yerel
**Reference direction** seçilir. **Angle at pose 0** ve **Angle at
pose 1** iki farklı derece değerini örnek aralığının uçlarına eşler.
**Create pose driver** / **Save measurement** ayarları taslağa kaydeder.
**Measured angle** ve **Pose position** örneklenmiş kareden okunur.

**Teach Pose** geçici **Current FK test pose** veya mevcut isimli pozu
örnek olarak alır. **Pose target** ile tek kemik seçilir. Bir isimli poz,
tüm kemik offsetleriyle de kaydedilebilir. **Sample position** bir
`[0, 1]` değeri alır. **Teach pose sample** aynı konumdaki seçili
kemik değerini günceller. Diğer kemiklerin örnekleri korunur. Her
kemik kendi örnekleri arasında [quaternion interpolasyonuyla](../../../src/lib/geometry/UnitQuaternion.ts)
değerlendirilir. Aralık dışı değerler ilk ve son örneğe sınırlanır.

Örnekte `90° → 0` açık eli, `35° → 1` kapalı eli verir. `62,5°`
yarım aralığa düşer. Bardak tutuşu `0,5` konumunda öğretilir.
**Held pose position** `0,5` iken **Hold pose** `1` olursa kol
90°'ye çıktığında el bardak pozunda kalır. `0`'da el açılmayı izler.
**Animation** içinde **Hold weight** ve **Held pose position**
anahtarlanır. İki skaler, 3D Wire kataloğunda sırasıyla `hold` ve
`holdPosition` olarak bulunur. Wire sahipliği olduğunda giriş alanı
bağlantıyı gösterir. Taslak, **Apply & return** ile yayınlanır.

Kare, klip ve Wire örneklemesinden sonra FK veya kayıtlı iki segmentli IK
pozunu çözer. Ölçüm, kemik yönüyle referans yönünün dünya uzayındaki
işaretsiz açısıdır. Ardından öğretilen yerel kemik dönüşleri uygulanır.
Sürücü örnekleri, iki noktanın veya referansın üst dalına geri yazamaz.
Geçici FK testi yalnız öğretilmek üzere düzenlenen kemiğin o andaki
pozuna öncelik verir. Sıfır uzunlukta ölçüm taban pozu korunur ve
okuma **Unavailable** olur.

[Sayısal regresyon](../../../src/lib/model3d/render/applyModelPoseDriver.test.ts)
`35°`, `62,5°` ve `90°` ölçümlerinde öğretilen `0°`, `40°` ve
`70°` FK ofsetlerini doğrular. Aynı fixture'da tam hold ile `90°`
ölçümü `40°` el ofsetini korur. FK ve IK aynı kol yönünü ürettiğinde
ölçüm ve el pozu eşleşir. Character bake aynı karelerin kemik dönüşlerini
yazar. Raster ve mevcut poz GLB aynı poz değerlendirmesini kullanır.
Character Package için seçili modelin dışından gelen etkin sahne Wire
bağlantıları önce koparılır.

**İlk dilim kabulü.** 759 Vitest dosyasında 5.372 test geçti. MCP ve üretim
derlemeleri tamamlandı. Apple Silicon macOS paketi yerel imza denetimini
geçti. `npm run desktop:smoke -- --pose-driver --screenshot` FK/IK
ölçümünü, üç poz örneğini, Hold, Undo/Redo, tek Inspector paneli ve
taşınabilir projenin yeniden açılmasını doğruladı.

**Sonraki profil.** Genel post-IK Wire çıkışı, mesafe/konum ölçümleri,
düzenlenebilir pano ve XY pedi, çoklu sürücü ve RBF poz düzeltmeleri
kendi kabul adımlarını izler. Parça paleti, araç ve runtime desteği
aşağıdaki dilimlerde ayrıntılandırılır. MCP `inspect_model3d_ik` kayıtlı
sürücü kaynağını `poseDriver` alanında okur. Sürücü ayarları ve örnekler
native panel üzerinden düzenlenir. Web Player Scene bu canlı profili
açık tanıyla reddeder.

## Mekanik parçalar, yol ve temas

**Araç Kur** ile gövde, teker grupları, isteğe bağlı yol ve zemin eşlenir.
Önizleme her tekerin merkezini, direksiyon/dönüş eksenlerini, temas
noktasını ve kullanılabilir süspansiyon mesafesini gösterir. İlk yol
bağlantısı mevcut Curve3D kaynağını kullanır. Sahne, yol kimliği ve
ilerleme mesafesini saklar. Teker dönüşü, işaretli yol mesafesinin
teker yarıçapına bölümünden radyan olarak hesaplanır. Piston ve ön takım
şablonları da iki bağlantı noktası, eksen ve hareket sınırı kullanır.

Temas, yol ve klip sonrasındaki taban pozdan seçili zemine sonlu ışın
atar. Kendi parçası ve hareket ettirdiği kasa sorgudan çıkarılır.
Sonuç hit noktası, normal ve mesafe verir. [Texture Bake üçgen
indeksinin](../../../src/lib/model3d/texture/bake/bakeSourceRayIndex.ts)
geometri kısmı yeniden kullanım adayıdır. Zemin için en yakın hit
semantiği ayrı doğrulanır. Teker mesafesi, yarıçap ve rest yüksekliğinden
sıkışma hesaplanıp hareket sınırına alınır. Kasa yüksekliği ve yatış tek
bir değerlendirme adımında yazılır. İleri/geri gezinmede aynı zaman aynı
sonucu üretir. Yay-sönüm ve çarpışma, daha sonraki zaman adımlı bake
profilinde kendi durumunu ve yeniden başlatma kurallarını taşır.

## Teslim sırası ve kabul

| Dilim | Teslim | Kabul |
| --- | --- | --- |
| 1 · Kolu kaldırınca açılan el | İçe aktarılan tek model örneğinde Pose Driver, açı ölçümü, maskeli FK örnekleri ve iki skaler Hold girişi. | 35°/62,5°/90° sayısal sonuçları, tam hold, FK/IK ölçüm eşliği, geçersiz ölçümde taban poza dönüş ve Character bake eşliği. [Test fixture'ı](../../../src/lib/model3d/render/applyModelPoseDriver.test.ts) |
| 2 · Modüler kurulum ve palet | Rol/soket eşleme, tekrar kullanılabilir El/Kol/Bacak/Omurga/Teker/Piston, kılavuz önerisi ve ayna, FK/IK kontrol üretimi ve poz eşleme. | Aynı el iki farklı kemik adlandırması olan modele eşlenir. Eksik rol ve soket döngüsü yazmadan reddedilir. Yeniden üretim key'leri korur, IK/FK geçişinde uç ve eklem yönleri aynı kalır. Bir, iki, sekiz ve sonradan eklenen dokuzuncu zincir doğrulanır. |
| 3 · Yüz ve ileri poz | Bağlı mevcut göz/çene/gülümseme rollerini ortak panoya bağla. Göz için XY pedi, sağ/sol gülümseme ve çene için sürgü. İhtiyaca göre çok girişli poz düzeltmesi. Uzun zincir IK'si çözücü profili olarak değerlendirilir. | Eksik yüz rolü tanısı, XY Undo ve Auto Key, iki rig örneğinde bağımsızlık. Uzun zincirde erişim, pole/kıvrılma ve degenerate durumlar kendi testlerine sahip olur. |
| 4 · Kinematik araç ve zemin | Yol ilerlemesini uzunlukla örnekle. Tekerin direksiyon, dönme ve süspansiyon eksenlerini ayrı bağla. Düzlem ve sabit üçgen zemin için ortak en yakın temas sorgusu ekle. Temas mesafesinden sınırlı süspansiyon ve kasanın yatışı hesaplanır. Aynı temas portu ayak veya pistonda kullanılabilir. | Yarıçapı 0,5 m teker `π` m yol aldığında 360° döner. Sabit pozda tek teker altına 0,1 m tümsek konunca yalnız o tekerin ölçümü 0,1 m değişir. Temas kesilince uzama sınırı uygulanır. Geri/ileri scrub aynı sonucu verir. |
| 5 · Dinamik sürüş ve çıktı | Yay-sönüm, lastik ve çarpışma zaman geçmişi ayrı 3D simülasyon/bake profiline bağlanır. Sürüş veya yol izlemenin sonuçları doğrulanmış animasyon kanallarına bake edilir. | Kare atlama, geri sarma, deterministik bake, preview/render eşliği ve destekli GLB animasyon çıkışı. Oyuncu sürüşü ve gerçek zamanlı fizik, kendi runtime yetenekleri doğrulanınca açılır. |

### Yüzey kabulü

- Kaynak, kontrol ve rol düzenlemeleri aynı doğrulayıcıdan ve 3D taslak
  geçmişinden geçer. Ekle, sil, yeniden eşle, Cancel, Undo/Redo, kaydet/aç ve
  kopyala işlemleri eski Wire v1, tek IK kaydı ve adlandırılmış pozlarla
  birlikte test edilir. Kılavuz önerisi ve geçici test pozu görünüm durumudur.
- Önizleme, raster ve bake ortak örneklenmiş pozdan beslenir. Kaynak
  şablon, ilişkiler ve pano taşınabilir projede saklanır. İlk el
  profilinin poz sonuçları mevcut [Character bake](../../../src/lib/model3d/character/bakeCharacter.ts)
  TRS/morph örnekleriyle karşılaştırılır. GLB kanalları desteklenen
  poz/dönüş/morph örneklerini bake profili kabulünde alır.
  Desteklenmeyen çıktı Inspector ve export'ta kapsamıyla gösterilir.
- Inspector, Timeline, Wire, State Machine, MCP, SceneAPI ve Player
  her dilimde kanal kimliği, tür, birim ve yazma yetkisi üzerinden
  denetlenir. State Machine yayınlanmış kontrol değerlerini sürer.
  MCP ve SceneAPI aynı doğrulanmış komutları kullanır. Salt okunur ölçüm
  portlarıyla geçici viewport araçları arasında açık yetenek tanımı olur.
  Uygulama sırasında gerçek şema, skill ve runtime desteği birlikte kayda
  alınır. Uçtan uca masaüstü kabulünde rig'in tamamı yeniden açılıp oynatılır.

## İleri bakış kontrolleri · sonraki sürüm için adaylar

- **L6 · Head Follow.** Gözler dönüş sınırına yaklaşınca başın hedefe kademeli yönelmesi. Başa bağlı hedefle geri besleme önlenmeli.
- **L7 · Eyelid Follow.** Dikey bakış açısıyla göz kapağı ağırlıklarının ilişkilendirilmesi. Göz kırpma ve elle verilen pozla birlikte çalışmalı.

Bu iki öneriye sürüm atanmadı. Kaynak bağlantı altyapısı [Look At](../../../src/lib/model3d/links/README.md) içinde açıklanır.
