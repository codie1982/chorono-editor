# 3D Link → Look At

Modeling, Animation veya Rig → Pose / Face içinde Inspector'daki
**Link · Look At** düğmesi, Inspector'ın yanına **Look At** sekmesini açar.
Masaüstünde **Graph Editors → Look At** ve **Window → Look At** aynı panele
ulaşır. Sekmeyi sürükleyebilir, gizleyebilir veya **Open Look At in Window**
ile ayrı pencereye taşıyabilirsiniz. **Dock panel** ile geri getirin. Dar
görünümde üstteki panel sekmelerini kullanın. Ana düzen değişmez.

Kaynak nesneyi veya **Both eyes** grubunu seçin. Bir hedef seçin ya da **+ Point**
ile yardımcı oluşturun. **Local forward** modelin bakacağı yerel eksendir.
**Link Look At** bağlantıyı kaydeder. **Select target** ile hedefe geçin ve
Move aracını kullanın. Rig görünümünden bu komut Modeling'e döner.
**Update Look At** seçili kaynakların yönelim ayarlarını kaydeder. **Unlink**
bir kaynağın bağlantısını kaldırır. Kalan kaynaklar ortak hedefi izlemeye devam eder.

## Dönüş ve hedef ayarları · L1–L5

1. **Rotation limits** örneklenen yerel poza göre simetrik yatay ve dikey
   sınırlar uygular. Yaw 0–180°, Pitch 0–90° alır. Sınırlar başlangıçta
   kapalıdır. Açıldığında ilk değerler 35° ve 25° olur. Göz yuvasına göre
   ayarlayın. Örneğin Ada P44 testinde ±7° ve ±8° iki göz bebeğini de
   görünür tuttu. Bunlar modele özgü örnek değerlerdir.
2. **Up vector** için **Free roll** en kısa dönüşü kullanır.
   Dünya eksenlerinden biri seçilirse ileri eksen etrafındaki dönüş,
   yerel yukarı yönü o eksenin izdüşümüyle hizalar. Yerel yukarı +Y,
   ileri eksen ±Y olduğunda +Z kabul edilir. Hedef yukarı yönle çakışınca
   (izdüşüm uzunluğu ≤ 1e−6) serbest dönüş geçerlidir.
3. **Keep offset** ilk bağlamada her kaynak için ayrı düzeltme kaydeder.
   Hedef, ileri veya yukarı ekseni değiştirilirse düzeltme yeniden hesaplanır.
   Yalnızca açı sınırını değiştirmek düzeltmeyi korur. Tekrar yakalamak için
   seçeneği kapatıp güncelleyin, sonra yeniden açıp güncelleyin.
4. **Weight** her etkin bağlantı altında 0 ile 1 arasında ayarlanır. Sıfır,
   klip, Face ve IK sonucunu korur. Bir, kısıtlı bakışı tamamen uygular.
   İki göz için bir kaynağın Weight kanalını diğerine Wire ile bağlayabilir
   veya ayrı anahtarlar verebilirsiniz. Bağlantıyı kaldırmadan önce ağırlığı
   kullanan anahtarları ve Wire bağlantılarını kaldırın.
5. **Point space** ortak Point'in bütün kullanıcılarını etkiler. World
   varsayılandır. Kemik, nesne veya model pivotu seçildiğinde o karedeki
   dünya konumu korunur. Ardından XYZ, üst nesnenin yerel birimleridir.
   Taşıma, ekran tutamacı ve hareket yolu düzenleyicisi ters dönüşümü kullanır.
   Önce uzayı seçin, sonra konum anahtarlarını veya Wire bağlantılarını ekleyin.
   Üst nesneyi silmeden önce Point'i ayırın veya birlikte silin.
   MCP ve QuickJS, henüz Look At bağlantısı bulunmayan Point için de üst
   düğümü yüklenen modelde doğrular. Düğüm bulunamazsa sahne ve geri alma
   geçmişi değişmeden işlem reddedilir.

## Kaynak ve değerlendirme

- `modelLookAt.ts` sahneye ait isteğe bağlı `lookAt = {version:1,links}`
  alanını yönetir. Her kayıtta `source`, `target` ve `axis` vardır. Nesneler
  `instanceId` ve `nodeId` ile seçilir. İçe aktarılan düğümler ayrıca
  `revision` taşır. Bir kaynağa tek bağlantı, sahneye en fazla 128 bağlantı
  yazılır. Silme ve revizyon değişimi ilgili bağlantıyı temizler.
- Kaynak ve hedef olarak yerel `@primitive`, `@shape`, içe aktarılmış
  `@instance` pivotu veya model düğümü kullanılabilir. Kemikler dahildir.
  `@scene` içindeki kameralar, ışıklar ve Point yardımcıları konum hedefidir.
  Point dünya uzayında metre, bağlıyken üst nesnenin yerel birimini kullanır.
  64 sahne nesnesi sınırına dahildir. Tek başına render geometrisi ya da ışık üretmez.
- `ModelComposition.configure` her örnekte klip, Wire, Face, IK ve nesne
  dönüşümlerinden sonra `applyModelLookAt` çağırır. Üst düğüm bağımlılıkları
  çözülür. Kaynağın kendi alt düğümünü hedeflemesi ve döngüler reddedilir.
  Dünya hedefi T, ebeveynin dünya matrisi P ve yerel pivot p için yön
  `normalize(P⁻¹ T − p)` olur. Yerel eksen, ölçek işareti ve örneklenmiş
  quaternion ile aynı uzaya taşınır. En kısa yay düzeltmesi soldan çarpılır.
  Hedef tam karşı yöndeyken Three.js kararlı bir dik eksen seçer. Tekil
  dönüşümde ve 1e-10 yerel birimden yakın hedefte mevcut poz korunur.
- Bakış her karede yeniden hesaplanır. Konum, ölçek, özgün model, anahtarlar
  ve kayıtlı Face profili değişmez. İki göz için iki ayrı pivot gerekir. Ayrı düğümleri olmayan
  tek parça bir göz yüzeyi için önce kemik veya düğüm hazırlanmalıdır.

## Hesap ve veri akışı

- `lookAtRotation.ts` bağlama anında normalize edilmiş
  `offset = inverse(aim) × base` değerini hesaplar. Her örnekte
  `q = slerp(base, aim × offset, weight)` kullanılır. Düzeltmesiz ve
  ağırlıksız eski kayıtlarda birim quaternion ve tam etki varsayılır.
  Örneğin 90° tek eksenli dönüş, 0,5 ağırlık ve açık sınırlar olmadan 45° olur.
- Sınırlar en son uygulanır. Örneklenen pozun sağ, yukarı ve ileri
  eksenlerindeki yön bileşenleri x, y, z ise yatay açı `atan2(x,z)`,
  dikey açı `atan2(y,hypot(x,z))` olur. Kutuplarda yatay açı sıfırdır.
  Radyana çevrilen limitlerden sonra yön en kısa yay ile düzeltilir.
  Serbest dönüşte bu düzeltme yeterlidir. Up seçiliyse dünya ekseni önce
  ebeveyn uzayına taşınır. Başlangıç ve sınırlanmış yönlere dik düzlemlere
  izdüşürülür. İlk izdüşüm aynı yayla döndürüldükten sonra son izdüşüme
  hizalanır. İki izdüşümden biri 1e−6 veya daha kısaysa ek dönüş atlanır.
  Böylece çapraz sınırlamada Weight ve Keep offset ile verilen göreli
  dönüş korunur. Sınıra ulaşıldığında ileri eksen hedeften ayrılabilir.
- `pointFrame.ts` ve `applyModelLookAt.ts` tam afin dönüşümü paylaşır.
  Dünya noktası `M × local`, yeni yerel konum `inverse(M_new) × world`
  olur. Sürükleme farkı çevrilirken öteleme atılır. Tekil matris ile
  ters düzenleme reddedilir. Bağlı Point, üst nesnesi çözüldükten sonra
  değerlendirilir. Kendi kaynağının altındaki Point'e bakış reddedilir.
  Seyrek poz kaydında kemik için yeni anahtar veya poz eklenmez.
  Düğümün kimliği ve varlık revizyonu çözümlenmiş envanterle doğrulanır.

## Yüzeyler ve kontrol

- `modelPanelLayout` ve `ModelPanelDock` yerleşimi yönetir. Paneli açmak
  veya taşımak sahne geçmişini değiştirmez. Kaydedilmemiş alanlar normal
  dock sekmeleri arasında korunur. Pencere değiştirirken önce **Update Look At**
  ile ayarları uygulayın.
- `SelectControl`, `CheckboxControl` ve `ModelNumber` standart alanlardır.
  `ScrubInput` sayı, adım okları, sağ tıkla sıfırlama ve FX hesaplayıcısını
  yönetir. Weight alanındaki bağlantı simgesi ilgili Wire Parameters
  kanalını açar. Wire denetimli değer salt okunur kalır. Animation çalışma
  alanında etkin klipte anahtarlanabilen alanların yanında anahtar düğmesi görünür.
- `ModelLookAtPanel` değişiklikleri mevcut 3D taslak komutuna verir. Point
  ekleme ve bağlama ayrı geri alma adımlarıdır. Çift göz bağlantısı tek
  adımdır. Başarılı güncellemeden sonra hedef ve eksen etkin geçmiş
  kaydından okunur. Reddedilen güncellemede girilen değerler düzeltmek
  için korunur. Model taslağı ana projenin aynı sıradaki değişmez varlık
  nesnelerini ödünç alır. 20 adım ve 16 MiB sınırı, eklenen varlıklar
  ve düzenlenen kaynaklar için geçerlidir. Ana proje bütçesi değişmez.
  Yerel nesne kopyası, referans kopyası ve karakter kopyası
  bağlantıları devralır. Birlikte kopyalanan hedefin yeni kimliği kullanılır.
- Point XYZ için `model3d.sceneObjects.objectsById.<id>.position.x` türünde
  kanallar kullanılır. Weight adreslerini `lookAtWeightPath` üretir.
  Örnek adres `model3d.lookAt.bySource.instance_primary.n69.weight`.
  Inspector, 3D Timeline (klip v2+) ve Wire Parameters aynı kaynağı okur.
  `modelChannelRenderPath` her karede güncel dizi sırasını çözer.
  Adres, üst nesne, eksenler, limitler ve düzeltme statiktir. FX ve State
  Machine için doğrudan bağlantı değiştirme, eylem veya koşul eklenmedi.
  State Machine mevcut oynatma kanallarından bir hedefi hareket ettirebilir.
- MCP `get_model3d_wires` ve `edit_model3d_wire`, QuickJS
  `scene.model.wires` ve `scene.model.editWire` ile aynı işlemleri sunar.
  [Örnek istekler](../../../../skills/chorono/references/media-and-output.md#look-at).
- Taşınabilir proje bağlantıları saklar. Önizleme, 2D kutu, raster ve
  desteklenen GLB çıktıları ortak pozu kullanır. GLB anlık dönüşü kaydeder.
  Ayrı karakter paketi veya karakter bake işlemi öncesi sahne bağlantısı
  kaldırılmalıdır. Eski Web Player için canlı Look At ve Point dışa aktarımı
  reddedilir. Yerel Shape eğrilerinin önceki GLB kısıtları sürer.
- `modelLookAt.test.ts` yönü iki dünya noktasıyla bağımsız hesaplar.
  Örneğin merkezdeki kaynağın (1, 2, 3) hedefine bakış yönü
  `(1, 2, 3) / √14` olur. Aynı kareye tekrar gidildiğinde sonuç aynıdır.
  MCP ve QuickJS kabul testleri `model3dProjectAuthoring.test.ts` ve
  `modelRigAuthoring.test.ts` içindedir.
