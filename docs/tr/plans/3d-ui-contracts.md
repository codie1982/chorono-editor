# Chorono 3D arayüz sözleşmeleri ve ekran tasarım planı

25 Kasım 2026 · Uygulama öncesi tasarım ve kabul planı. Aşama ve kapsamın
sahibi [3D Ana Planı](../production-3d-roadmap.md), bağımsız modun teslim
sahibi [3D Mode yol haritasıdır](../3d-modeling-roadmap.md). Teknik okuma rotaları
[el kitabı dizininde](3d-technical-handbook-index.md) tutulur. El kitabındaki
ekranlar yerleşim taslaklarıdır. Bu plan yerleşimi mevcut Chorono davranışı,
marka dili ve aşama sırasıyla bağlar.
[El kitabı §4.1–4.3, s. 11–12](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=11)

**5 Aralık 2026 uzlaştırması:** Kurulum **IK / Rig → Skeleton, Skin,
Pose / Face** altında, klip düzenleme **Animation** alanında açılır.
28 Kasım'daki tüm görevleri Animation içinde toplama taslağı bu gezinme
kararıyla güncellenmiştir.
[Üç fazlı plan](3d-animation-character-plan.md) UI/UX seçenekleri ve ayrıntılı
F1/F2/F3 kapsamının sahibidir. AN-F1'in v0.6.5 teslim/kabul kimlikleri
korunur; ilgili kaynaklar v0.6.0 entegrasyonunda birleşmiştir. Bu, yeni bir
release kabulü değildir. [Sekiz belgenin karşılaştırma ve koruma kaydı](../../acceptance/editor-v060-local-documents-2026-12-05.json)

## 1. Mevcut yüzey ve yeniden kullanım

| Alan | Uygulama başlangıcı | Genişletme noktası |
| --- | --- | --- |
| 2D içindeki 3D detay | Boş 3D sahne veya içe aktarılmış model üzerinden açılan `ModelDetailWorkspace`. Modeling, Animation, Texture / Material ve Render mevcut çalışma alanlarıdır. | Mevcut 3D oturumuna bağlanan paneller. Breadcrumb kompozisyon ve 3D belgeyi belirtir. `DetailWorkspaceShell` oturum taslağı, geri dönüş, Apply/Cancel ve ana Undo işlemlerini sahiplenir. |
| Dock ve başlık | `ModelPanelDock` solda Scene Explorer, ortada Viewport, sağda Properties, Animation'da altta Timeline kullanır. Panel düzeni çalışma alanına göre yerelde saklanır. Yaklaşık 900 CSS px altındaki dock'ta panel sekmeleri vardır. | Mevcut panel registry, split, resize, menü ve yerleşim saklama mekanizmasını genişlet. Belgeye panel verisi yazma. Dar görünüm ve yerleşim geçişinde düzenlenmekte olan veri panel bileşeninin ömrüne bağlı kalmasın. |
| Modeling | Primitive ekleme, nesne dönüşümü, kamera ve ışık, yön küpü, ölçüler ve primitive alt öğe seçimi mevcut. | Edit Poly komutları, inşa geçmişi, topoloji tanıları ve modifier kartları mevcut Explorer/Viewport/Properties yerleşimine gelir. |
| Yüzey | Mevcut Material paneli temel PBR alanlarını ve gömülü doku slotlarını düzenler. | Q2 sonunda Texture / Material içinden ayrı UV, Material ve Texture görünümleri erişilebilir olur. Bağımsız 3D Mode'da aynı görünümler kendi sekmelerine yerleşebilir. |
| Animasyon ve render | Ayrı 3D Timeline, Dope Sheet ve Curve Editor mevcut. Render alanı yerel servisle tek kare hazırlar ve indirir. | Planlanan rig ve hareket denetimleri mevcut zaman editörünü genişletir. Üretim/export işleri mevcut Render panelinin yetenek sorgusuna ve ilgili çıktı akışına bağlanır. |

[ModelDetailWorkspace](../../../src/components/detail/ModelDetailWorkspace.tsx) · [DetailWorkspaceShell](../../../src/components/detail/DetailWorkspaceShell.tsx) · [ModelPanelDock](../../../src/components/detail/model3d/ModelPanelDock.tsx) · [ModelRenderPanel](../../../src/components/detail/model3d/ModelRenderPanel.tsx)

## 2. Ortak kabuk, görsel dil ve giriş

### Yerleşim ve bağlam

- Üst sıra breadcrumb, belge adı, taslak/kayıt durumu ve çıkış eylemlerini
  taşır. İkinci sıra çalışma alanı veya alt görünüm seçicidir. Kutulu 3D
  detayda **Kompozisyona dön** görünür kalır. Bağımsız kabuk, G3D0 ürün
  kabulünde Project Hub ve ana mod sözleşmesine bağlanır. İki giriş aynı
  model kaynak ve komutlarını açar. IK / Rig içindeki Skeleton/Skin
  görevleri model varlığını, Pose / Face kayıtlı poz kontrollerini,
  Animation seçili klibin anahtarlarını düzenler.
  Final çıktı ve shot/sequence Render sahipliğinde kalır.
- Solda varlık/nesne hiyerarşisi, ortada ana çalışma yüzeyi, sağda seçim ve
  araç Inspector'ı bulunur. Sayısal alanlar veya seçim listeleri kendi
  panelinde kaydırılır. Animation'da alt Timeline, Texture'da 2D atlas,
  Render'da iş listesi yalnız ilgili görevde görünür. Viewport Focus, panelleri
  geçici toplar ve çıkıldığında son yerleşimi geri getirir.
- 1280×800 referans tasarımında üst çubuk yaklaşık 48 px, çalışma alanı
  satırı 40 px, Explorer 240–280 px, Inspector 304–352 px ve açık Timeline
  192–304 px ile başlar. Dock oranları ve belirlenmiş min/max ölçüler viewport
  ile birlikte daralır. İkili görünümde yer yetersizse aynı bağlamı koruyan
  3D/UV veya 3D/Texture sekmelerine geçilir. Dar dock'ta mevcut panel sekmeleri
  kullanılır, ana eylemler üstte kalır. Genişleme daha önce açık paneli ve
  kullanıcı tarafından kaydedilmiş oranı geri getirebilir. Bu değerler ilk
  prototip ölçüleridir ve üretim breakpoint'leri gerçek içerikle doğrulanır.
- Workspace yerleşimi, edit context işlem alanı ve viewport rolü gösterim
  biçimidir. Nesne seçimi aynı model bağlamında korunur. UV köşesi, mesh
  vertex'i, kemik ve key ayrı seçim kümeleridir. **Seçimi eşle** dönüşümü
  kararlı kimliklerle yapar ve seçim değişikliğinin belgeye yazılmasına neden
  olmaz. Inspector başlığı belgeyi, aktif hedefi ve birimi gösterir.
  Workspace geçişinde aktif zaman ve seçimin geçerli kısmı korunur, kaldırılmış
  öğe kimliği uygun fallback seçimine ya da boş seçime düşer.
- Viewport başlığında belge, görünüm rolü, kamera/projeksiyon ve aktif edit
  bağlamı görünür. Solid, Wireframe, X-Ray, Material Preview, Texture ve
  Rendered sunumları ilgili renderer yeteneğine göre açılır. Kamera kilitli
  görünümden çıkılınca inspeksiyon kamerasına dönüş yolu görünür kalır.

[Ana mod navigasyonu](../product-mode-master-plan.md#6-kullanıcı-navigasyonu) · [El kitabı §4.1–4.3, s. 11–12](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=11)

### Görsel tasarım ve erişilebilirlik

| Tasarım öğesi | Yeni 3D alanlarında kullanılacak kural |
| --- | --- |
| Yüzey ve ayrım | Masaüstü kabuğunun semantik token'ları: kabuk `#0B1220`, panel `#111C2C`, yükseltilmiş yüzey `#19283C`. İnce sınır ve ton farkı. Scene/asset renkleri bundan bağımsızdır; eski antrasit taslağı kabuğa uygulanmaz. |
| Metin ve vurgu | Masaüstü metni `#F1F5FA`, ikincil `#A9B8CC`, ana eylem `#1E55D6`, odak `#84C1FF`; semantik token üzerinden. Gerçek bileşimde normal metin 4.5:1, anlamlı kontrol/odak 3:1 ölçülür. Seçim renk + işaret taşır; X/Y/Z harf etiketleri ve hata metni korunur. |
| Tipografi ve yoğunluk | Inter veya mevcut uygulama sans yedeği. Teknik değerlerde hizalı rakamlar ve gerektiğinde monospace. Standart 12–14 px kontrol metni, en az 12 px ikincil bilgi ve ölçeklenebilir metin. 4 px ara ölçek, 8/16/24 px ana boşluk, 1 px ayırıcı çizgiler ve 5 px çevresinde kontrol köşesi. |
| Tıklama ve dokunma | Yoğun masaüstü araçlarında en az 24×24 CSS px hedefi, sık kullanılan 28–32 px hedefleri. Dokunmatik görünümde, ana eylemde ve az yer kaplayan dar menüde 44×44 CSS px hedef boyutu. Küçük gizmolarda hit alanı görsel işaretten büyük olabilir. Sayısal giriş ve menüyle her kaynak işlemi için sürüklemesiz yol ver. |
| Odak ve hareket | İkon düğmeleri erişilebilir ad, seçilebilir öğeler semantik durum ve görünür odak taşır. Etkin alanın odağı sticky bar veya drawer altında kalmaz. Karşılaştırılabilir metin/denetim kontrastını gerçek token kombinasyonlarıyla ölç. Reduced motion açıkken yerleşim ve tanı geçişlerinde hareketi kapat veya anlık durum değişimi kullan. |

Renk değerleri Chorono görsel diline dayanır. Kitap şemalarındaki sayı, ürün
üst sınırı ve örnek renkler arayüz prototipi bağlamında okunur. Kontrol
kullanılabilirliği capability verisinden gelir. Gerçek render ile stilize
editor overlay'leri ayrı tutulur. Seçim, gizmo, dikiş ve rig işaretleri export
kareye taşınmaz. [El kitabı §4.2, §4.6, §4.9, s. 12–15](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=12)

### Klavye, pointer ve görünüm

- 3D odaktayken geçerli `V/G/R/S/H/O` araçları, `F` ön görünüm ve `Z`
  seçime kadraj, mevcut 3D registry'den gelir. Kitaptaki alternatif
  kısayol örnekleri bu dağıtımı değiştirmez. Yeni bağlar önce 2D/3D ve
  panel menülerinde çakışma denetimi alır. Enter/Esc araç seviyesinde
  işlem onayı/iptali içindir ve metin, sayı alanı, IME, açılır menü,
  timeline, fırça ve modal kendi odak bağlamında önceliklidir.
- Her drag bir sahibe bağlanır. Seçim, gizmo, gezinme, panel ayırıcı ve
  fırça birbiriyle yarışmaz. Pointer-capture kaybı veya pencere odağı kaybı
  etkileşimin önizlemesini sonlandırır ve yarım kaynak kaydı bırakmaz.
  Seçim güncellemesi, görüntüdeki evaluated geometry revizyonuyla eşleşir.
  X-Ray gösterimi ile arkadaki öğeyi seçebilme iki açık kontroldür.
- Uygulama katmanına erişilebilir alternatifler de eklenir. Panel boyutunu
  ayırıcı odaktayken oklarla değiştirme, dock menüsüyle aç/kapat/sıfırla,
  listeyle öğe seçme, Inspector üzerinden doğrudan koordinat girişi ve
  menüden kadraj/araç değiştirme. Mod dönüşünde odak çıkışın açıldığı nesneye
  veya görünür Explorer satırına gider. Resize sonucunda saklanan panelin
  odağı etkin sekmeye aktarılır. [3D kısayol kayıtları](../../../src/lib/model3d/inspection/viewShortcuts.ts) ·
  [El kitabı §4.4–4.6, s. 13](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=13) ·
  [§6.1–6.4, s. 21–22](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=21)

## 3. İşlem durumları, taslak ve uzun işler

| Durum | Arayüz davranışı |
| --- | --- |
| Boş / seçimsiz | Panel, mevcut bağlama göre Primitive ekle, nesne seç, kanal oluştur veya asset bağla gibi geçerli ilk eylemi gösterir. Eksik önkoşul eylemin yanında okunabilir. |
| Tekli / çoklu seçim | Aktif öğe ve seçim sayısı görünür. Çoklu düzenleme desteklenen alanlarda açık kapsamla çalışır. Karışık değer, kaynağı değiştirmeden `Karışık` gösterilir. Tek hedef isteyen işlem eksik koşulu bildirir. |
| Geçici önizleme | Araç başlarken belge, nesne, seçim/token, kaynak revizyonu ve parametreler yakalanır. Önizleme parametreleri canlı gösterir. Enter/Onayla tek taslak komutu üretir. Esc/İptal başlangıç değerine dönüp önizlemeyi temizler. Tuval dışı tıklama otomatik yazım tetiklemez. Bir tamamlanmış fırça hareketi pointer-up'ta tek işlem olarak değerlendirilir. |
| Worker / işlem sürüyor | Hedef varlık, işlem adı, aşama ve bildirilebiliyorsa ilerleme görünür. **İptal** erişilebilir kalır. Kullanıcı alan veya seçim değiştirebilir. Sonuç işin başladığı kaynak/kanal ve yakalanmış revizyon üzerinden denetlenir. Uygulanabilir önizleme bulunan iş için doğru nesneye dönüş yolu verilir. |
| Stale / koşul eksik / hata | Tanı neyin değiştiğini, hangi varlığın etkilendiğini ve yeniden oluşturma, relink veya kaynağı yeniden açma gibi geçerli toparlanma eylemini belirtir. Hata alan yanında ve gerektiğinde durum panelinde görünür. Revision uyuşmazlığı yanlış hedefe yazmaz. |
| Kirli taslak ve çıkış | Araç onayı aktif 3D taslağa bir Undo kaydı ekler. Doküman Apply, bütün geçerli detay değişikliklerini ana sahneye tek işlemde aktarır. Çıkış kararı **Uygula ve dön**, **Vazgeç ve dön** ve **Kal** seçeneklerini belirgin tutar. Başarısız veya iptal edilmiş araç boş Undo adımı oluşturmaz. |
| Desteklenmeyen veya eksik asset | Mevcut kaynak/referans kimliği, geçerli iş ayarları ve seçim korunur. Panel gerçek yeteneği gösterir. Relink veya desteklenen profil seçimi sunulur. Yükleme, başarısızlık ve iptal ekran okuyucuya anlamlı değişimlerde bildirilir. |

Sayı alanlarında birim alanla birlikte okunur. Türkçe ondalık virgül ve
geçerli yerel sayı biçimi doğrulanır. Parmak kaydırma, sayı girişi ve MCP
aynı normalize parametreyi geometri komutuna verir. Hızlı alan değişimlerinde
önizleme yenilenebilir, Undo sınırı araç onayı veya açık form işlemidir.
[El kitabı §4.4, s. 13](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=13) ·
[§4.9, s. 15](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=15) ·
[§20.1–20.7, s. 79–81](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=79)

## 4. 3D ekran tasarım talimatları

### Modeling ve modifier düzenleme · Q0–Q1

Explorer'da ad, nesne türü ve durum simgeleri yan yana görünür. Görünürlük,
kilit/freeze ve render hariç bırakma ayrı kontrollerdir. Ortada model ve
etkin manipülatör, üstünde görünüm/projeksiyon, seçim kapsamı ve snap durumu
yer alır. Alt araç satırı Object, Vertex, Edge, Border, Polygon, Element
bağlamını gösterir. Sağda Object/Modifiers sekmeleri korunur. Modifiers
sekmesinde `Base Mesh` ve uygulama sırası gösterilir. Her satır etkin/pasif,
seçim kapsamı, giriş gereksinimi, sonuç ve tanıyı bildirir. Yeniden sıralama
sürükleme ve menüden Yukarı/Aşağı ile yapılır, aynı doğrulama planını açar.

İlk Extrude formu işaretli mesafe/birim, yüz normali ve UV aktarım özetini
gösterir. Region/Individual ve ek UV seçenekleri ilgili capability ile açılır.
Hesaplanmış preview modeli diğer overlay'den farklı
kenar çizgisiyle belirtir. Remap geçerli seçimleri taşır. Topoloji veya
attribute kaybı riski bulunan Apply/Collapse önizlemesi etkilenen UV,
materyal, skin ve morph bağlarını belirtir. Model deformer'ında koordinat
uzayı, eksen, pivot ve etki bölgesi görünür. Q1-G Path Deform kartında yol
kaynağı, uzun eksen, `0..1` progress, stretch ve twist ayrı denetimlerdir.
Progress için key düğmesi Q4'te etkinleşir.
[El kitabı §§6–8, s. 21–34](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=21) ·
[§9.5–9.7, s. 38–40](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=38)

### UV görünümü · Q2 ve G3D2

Sol rail'de UV setleri, etkin set ve bağlı slot sayısı gösterilir. Orta alan
aynı modelin 3D dikiş görünümü ile UV düzlemini ayarlanabilir ayırıcıyla
böler. UV düzlemi U/V ekseni, aktif görüntü/checker, 0–1 sınırı, ada çizgisi
ve isteğe bağlı distortion/overlap katmanını gösterir. Pin işareti ilgili
ileri UV aracı açıldığında görünür. Keskin
normal kenarı ile UV dikişi farklı çizgi/desen kullanır. Point/Edge/Face/Island
ve seçim eşleme durumu iki görünüm arasında hangi seçimin taşındığını
anlatır. Sağ panelde Projeksiyon, Dikiş, Unwrap ve Pack işlem grupları
ile doku çözünürlüğü, padding (texel) ve yoğunluk (texel/m) bulunur.

Etkin setin değiştirilmesi **Slot için UV seti** seçiminden bağımsız bir
görüntüleme işlemidir. Silme formu etkilenen slotları listeler ve geçerli bir
yeniden bağlama ister. İş beklerken hedef mesh ve kanal değişmeden kayda
bağlıdır. Q2 ilk profil xatlas ve tek atlası gösterir. Desteklenen ileri
unwrap veya çok döşemeli araçlar ilgili teslimde capability ile görünür.
[UV teknik planı](uv-channel-texture-plan.md) ·
[El kitabı §4.7, s. 13](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=13) ·
[Şekil 4.2, s. 14](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=14) ·
[§10.3–10.7, s. 43–46](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=43)

### Material görünümü · Q2 ve G3D2

Sol listede materyal varlığı, nesnenin slotları ve kullanım sayısı yer alır.
Merkezde seçili nesne veya nötr materyal örneğiyle önizleme, sağda PBR
özellikleri bulunur. Modele atama, seçili yüzlere atama ve **Bağımsız kopya**
eylemleri hedef kapsamı gösterir. Bir slot satırı asset, UV seti, sampler,
kanal, renk/veri türü ve transformu ayrıştırır. Sürükle-bırak ve dosya seçici
yalnız hedef slot referansını değiştirir. Kayıp asset satırı eski referans,
varsa beklenen boyut ve relink eylemini gösterir. Destekleniyorsa alt düğüm
editörü, bağlantının tipini ve çıktı hedefleri için destek durumunu gösterir.
Tipli node graph ilgili ileri aşama kabulüyle açılır.
[Mevcut materyal sözleşmesi](../model3d-materials.md) ·
[El kitabı §4.7, s. 13–14](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=13) ·
[§11.1–11.5, s. 47–50](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=47)

### Texture ve bake görünümü · Q2, üretim bağlantısı Q5

Solda doku belgesi, seçili renk/veri kanalı, katman ve maskeler. Ortada
eşlenen model ve 2D doku görünümü. Sağda fırça boyutu, opaklık, spacing,
etkin maske, renk uzayı ve hedef UV seti. Çözünürlük, aktif tile/atlas ve
seam bleed durumu iş alanının başlığında bulunur. Stroke'u tek Undo ile
geri alabilme, katman sırasını klavyeyle düzenleme ve maske önizlemesini
ayrı açma kabul edilir. Bake formu kaynak high-poly, hedef low-poly,
harita türü, çözünürlük/padding ve hedef UV setini gösterir. İş önizlemesi
isabet/kayıp tanılarını ve sonucu açıkça bir doku varlığına ekleme eylemini
verir. [El kitabı §12.1–12.5, s. 51–53](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=51)

### Sculpt görünümü · Q3 ve G3D3

Solda fırça rafı, ortada topoloji yoğunluğunu ve fırça etki sınırını gösteren
viewport, üstte Radius/Strength/Spacing ve simetri, sağda Multires seviyesi,
maskeler ve düzenleme katmanları. Kullanıcı hangi seviyenin görüntülendiğini,
hangisine yazıldığını ve kabaca ne kadar detay çalıştırdığını görebilir.
Fırçayı seçme, maskeyi düzenleme ve sayısal parametreler klavyeyle erişilir.
Seviye ve köşe eşlemesi uygunsuzsa etkilenen UV/skin/morph bağları görünür.
Otomatik retopology/remesh deneyleri ayrı kabulden sonra mevcut varlıktan
türetilen alternatif kaynak ve aktarım raporuyla gösterilir.
[El kitabı §13.1–13.7, s. 55–57](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=55)

### IK / Rig: Skeleton, Skin ve Pose / Face · AN-F1/F2, Q4 ve G3D4

Bu görevler IK / Rig çalışma alanında açılır. AN-F1 temel kurulum/skin/face/pose
araçlarını; AN-F2 IK/FK Match, gelişmiş constraint ve corrective araçlarını
açar. Q1-O/Q2 dar iç denemeleri genel araç teslimi değildir.

Sol Explorer kemik hiyerarşisi, deform kemikleri, kontrol nesneleri ve görünür
durumları taşır. Merkezde Rest/Edit Skeleton, Pose veya Weight Paint bağlamı
başlıkta ve viewport overlay'de görünür. Sağdaki Inspector'da seçilen kemik,
bind revizyonu, IK hedefi, pole, zincir uzunluğu/limit ve desteklenen
constraint ağırlığı bulunur. IK hedefi ve pole farklı şekiller taşır.
Rest değişikliği bağlama güncellemesi gerektirirse açık Rebind durumu ve
etkilenen skin/morph listesi gösterilir. Poz araçları varlık kaynağının
bind konumunu değiştirmeden animasyon bağlamındaki kontrolü düzenler.

Weight Paint'te aktif kemik adı, birden fazla influence'ın dağılımı,
kilitli kemikler, normalize durumu ve fırça modu kalıcı görünür. Ağırlık
haritasının gösterdiği aralık değerle ve işaretle okunabilir. Tek stroke tek
işlemdir, sayısal köşe ağırlığı formu alternatif yoldur. AN-F2 IK/FK geçişinde
Match ve keyframe kapsamı onaydan önce belirtilir. Q2 örneğinde açılan
sınırlı el rig'i ve Q4'teki genel düzenleme kapsamı capability'den gelir.
[El kitabı §4.8, s. 14–15](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=14) ·
[§14.2–14.4, s. 58–60](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=58) ·
[§15.4–15.6, s. 64–65](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=64) ·
[§17.5, s. 72](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=72)

### Animation: Hareket ve klip görünümü · AN-F1/F2 ve Render devri

Mevcut 3D Timeline, Dope Sheet ve Curve Editor aynı track/key verisi üzerinde
kalır. Solda filtrelenebilir kanal grupları, ortada zaman alanı, sağda key,
interpolation ve tangent, altta klip transport ve playback range görünür.
Başlık, belge/viewport sahibi ile dış 2D kompozisyon ve iç klip yerel zamanının
birimini ayrıştırır. Auto Key görünür biçimde etkinse sadece doğrulanmış
property'lere yazılır. Seçim değiştirme key üretmez. Gizli veya filtrelenmiş
kanalları kapsayan toplu işlem hedef sayısını gösterir. Hız/trim/loop
önizlemesi kaynak klip ve seçili örnek ayrımını korur. Motion path, çoklu
animasyon katmanı, retargeting ve root motion ilgili teslimin yetenekleri
olarak eklenir. [Mevcut 3D Timeline planı](model3d-animation-timeline-plan.md) · [El kitabı §16.1–16.7, s. 66–70](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=66)

### Render, paket ve simülasyon görünümü · Q5 ve ileri aşamalar

Render, 3D Mode'un ikinci sırasındaki çalışma alanıdır. G3D0/Q0 ilk girişte
aktif 3D belgenin kamera önizlemesini ve desteklenen tek kareyi açar. Aşağıdaki
kuyruk ve final kontrolleri Q5 kabulüyle genişler.

Render görünümü seçili kamera/çekim, output aspect, kalite profili ve renk
profilini aynı başlıkta gösterir. Inspection görünümü ve çıktı kamerası
ayrı seçilir. Sağ panel cihaz/backend, desteklenen render özellikleri,
boyut, FPS, süre/kare aralığı ve çıktı hedefini tutar. Alt iş listesi
varlık/çekim, kaynak revizyonu, durum, ilerleme, çıktı ve hata ayrıntısını
gösterir. Duruma göre İptal, Yeniden dene, Sürdür veya Çıktıyı aç sunar.
Zor üretim işleri capability raporu ve gerekiyorsa bake onayıyla başlar.
Yerel tek kare, kutu içi görüntü kaynağı, taşınabilir proje ve final
Video/Sequence eylemleri açıklayıcı hedef adlarıyla görünür. Kaynak değişince
eski çıktı üzerinde revizyon tarihi ve **Yeniden üret** eylemi gösterilir.

Simülasyon görünümü ilgili solver kararı sonrasında açılır. Sağda solver ve
seed/step ayarı, altta bake/cache zaman aralığı ve invalidation durumu,
viewport'ta görünür ve kapatılabilir collider/constraint tanı overlay'i
kullanılır. Edit, Simulate ve Play durumları yazı ve simgeyle ayrılır.
Önizleme cache'i ve final kullanılan cache sürümü karşılaştırılabilir.
[3D Render alt planı](../render-mode-roadmap.md) ·
[El kitabı §18.5, s. 75](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=75) ·
[§19.1–19.7, s. 76–78](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=76) ·
[§21.4–21.6, s. 83](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=83)

## 5. İsteğe bağlı araç bağlamları ve ileri aşama sınırları

Bu denetimler bağlı kaynak veya gerçek yetenek bulunduğunda açılır. Açık bir
işlem bağlamı aynı belgeyi, komut servisini ve geçmişi kullanır.

| Bağlam | Açılma koşulu ve tasarım talimatı | El kitabı |
| --- | --- | --- |
| Curve Edit / Path Deform | Q1-G'de eklenebilir açık yol modifier'ı. Viewport'ta kontrol noktası, teğet ve kesit frame'i, Inspector'da eksen, progress, stretch ve twist. Rig/animation Path Constraint kartı hareket hedefini gösterir. Kapalı yol kapsamı ayrı açılır. | [Path Deform kartı](3d-implementation-cards.md#def-path-001--path-deform) · [§9.5–9.7, s. 38–40](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=38) |
| Lattice Edit | İleri deformer tesliminde seçili FFD/Lattice modifier üzerinden açılır. Kafes ve kontrol noktaları viewport'ta, çözünürlük, uzay ve giriş bağı sağda, etkilenen mesh üzerinde ayrı önizleme görünür. Kafes seçimi mesh vertex seçimine dönüşmez. | [§9.4, s. 37–38](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=37) |
| Clip Edit / Constraint | Animation Q4/AN-F2; Render yalnız clip referansını tüketir. Klip yerel zamanı, trim/hız/loop, kaynak ve örnek ayrımı görünür. Constraint satırında hedef, sıra, ağırlık, Maintain Offset ve döngü tanısı bulunur. Hedef seçici erişilebilir listedir. Path Constraint nesneyi/rig kontrolünü taşır. Multi-clip blend, retargeting ve ileri solver kendi kabulüne bağlıdır. | [§16.4–16.7 ve §17, s. 69–72](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=69) |
| İleri yüzey ve geometri | Shader graph, UDIM/çok döşeme, ilave unwrap solver'ları, otomatik remesh/retopology ve 3D Boolean kendi capability ve kabul aşamasında erişilir. Kalıcı geçişlerde hedef varlık ve UV/skin/material aktarım raporu gösterilir. İlk Q1/Q2/Q3 ekranlarının kabulü ilgili temel araçlarla yapılır. | [§8.7, §10.5–10.7, §11.5 ve §13.5–13.7, s. 34, 44–45, 49, 56–57](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=56) |
| Simülasyon, compositing ve kamera çözümü | Q5 sınırlı cache/çıktı bağlantısı ve 3D5–3D6 ileri başlıklarında ilgili kabiliyet açıldığında. İleri simülasyon ayrı solver kararı ister. 3D compositing ayarları ortak kamera/depth grubunu, kamera çözümü ise kaynak çekim, iz kapsamı, çözüm güveni ve reddedilen sonuçları görünür kılar. | [§18–19, s. 73–78](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=73) · [İleri compositing ve kamera çözümü planı](../production-3d-roadmap.md) |

## 6. Araç bazında işlem davranışı

Kart kimlikleri [3D uygulama planına](3d-implementation-cards.md) aittir.
Yerleşim örnekleri editörün mevcut dock sırasını gösterir.

```text
Modeling     [Belge ve nesne]       [Polygon]        [Uygula ve dön]
Explorer     [3D yüz / preview]    [Extrude · Mesafe m · Onayla / İptal]
                                   [Modifier sırası · Taşı · Etkiler]

Path Deform  [Mesh ve yol]         [Modifier açık]   [Yola kadraj]
Explorer     [S-eğrisi / kesit]    [Yol · Eksen · Progress · Stretch · Twist]
                                   [Bağ durumu · Yeniden bağla / Devre dışı bırak]
```

| Ekran / kart | Onay, ret ve geri alma davranışı |
| --- | --- |
| Extrude · `POLY-EXTRUDE-001` | Tek geçerli yüz seçiliyken Mesafe alanı ve gizmo aynı önizlemeyi değiştirir. Enter bir işlem kaydeder. Esc ve sıfır mesafe kaynak/Undo bırakmaz. Başarılı işlemde kaynak yüz ID'sine bağlı son yüz seçilir. |
| Modifier Stack · `MOD-STACK-001` | Drag sırasında satır yeri bir önizlemedir. Bırakınca yakalanan liste revizyonu, bağımlılık ve etkilenen bağlar doğrulanır. Geçerli bırakma ya da Yukarı/Aşağı tek Undo üretir. Hatalı sıra eski yerini korur. Collapse ekranı hangi UV/skin/morph bağlarının taşınabildiğini gösterir. Eksik eşlemede Bake kapalı kalır, yeni dal/rebind yolu görünür. |
| UV View · Q2-A | Sync açıkken 3D vertex seçimi aktif kanaldaki bağlı corner'ları, 3D yüz seçimi o yüzün corner'larını vurgular. UV'de seçilen seam corner yalnız kendi UV'sini düzenler. Karşı köşe konumunu ancak açık çoklu seçim veya Stitch etkiler. Kullanılan kanal silinirken bağlı slotlar listelenir ve Reassign + Delete tek Undo'dur. Son kanal silinemez. |
| Material View · Q2-B | Paylaşılan materyalde kullanıcı sayısı ve değişikliğin etkilediği nesneler görünür. **Paylaşılanı düzenle** varlığı, **Make Unique** onayda yeni materyal kimliği ve hedef slot bağını tek Undo olarak kaydeder. İptal mevcut bağları korur. |
| Texture View · Q2-C | Pointer-down hedef slot, kanal, asset revizyonu ve kirli tile geçmişini yakalar. Pointer-up geçerli stroke'u tek Undo olarak tamamlar. Esc/capture kaybı taslağı bırakır. Yüzey dikişi geçişinde iki taraf kendi corner UV'leriyle boyanır ve aynı Undo ikisini geri getirir. |
| Animation / İskelet-Ağırlık-Poz · AN-F1/F2 | Rest/Edit Skeleton ve Pose farklı başlık, araç ve kaynak hedefi gösterir. Bağlı mesh altında rest düzenlemesi etkilenen mesh/morph/bind listesini açar. Geçerli çözüm yeni dal veya açık Rebind ile onaylanır. Pose, açık poz kaydı veya seçili klibe Set Key ile yazar; rest/bind’e yazmaz. |
| Motion / Timeline · Q4 | **Kaynak klibi düzenle** klip adını ve yerel zamanı gösterir, kaynak key'lerine yazar. **Klip örneği** satırında trim, hız ve loop sahnedeki instance'a yazılır. Kaynağa geçiş açık eylemdir. Undo düzenlenen belgeye/instance'a aittir. |
| Path Deform · `DEF-PATH-001` | Yol seçici sahne referansını gösterir. Eksen, progress, uzunluğu koru/yola sığdır ve twist canlı preview üretir. Yol silinince aynı referans ve etkilenen modifier görünür. Son geçerli görüntü stale olarak etiketlenir. **Yeniden bağla** veya **Devre dışı bırak** eylemi açıklanır. |

## 7. Tasarım teslimi ve kabul

1. Uygulama öncesinde teslimin PDF bölümü, gerçek kaynak bileşenleri ve
   irtibatlı ürün aşaması eşleştirilir. Her ekran için geniş ve dar wireframe,
   varsayılan/boş/çoklu seçim/çalışıyor/hata-stale durumları ve bir klavye akışı
   tasarlanır. Taslaklar hangi workspace ve edit context'i gösterdiğini
   belirtir. Kapalı veya deneysel eylemler gerçek capability'den görünür.
2. Gerçek fixture'da 1280×800, geniş masaüstü, 900 px panel sınırının iki
   tarafı ve 390 px dar kabuk denenir. Dar kabukta ulaşılabilirlik ve kayıpsız
   geri dönüş kontrol edilir. Yüksek DPI, büyütülmüş yazı, uzun Türkçe
   başlıklar, ondalık virgül, Tab sırası ve görünür odak kayıt altına alınır.
   Metin için 4.5:1, grafik/durum/odak için ilgili 3:1 eşikleri gerçek
   yüzeylerde ölçülür. Fare, klavye ve desteklenen touch/trackpad yolları
   ayrıntı oturumu ve 2D kompozisyona dönüşle beraber doğrulanır.
3. UV Unwrap açıkken Modeling'e geç, B nesnesini seç, A'ya dön. Sonuç yalnız
   A'nın yakalanan UV seti/revizyonu için geçerliyse açılır. Stale sonuç
   geri dönüşü ve odak gecikmesi ölçülür. Onay bir taslak Undo adımı üretir.
   Aynı kabul şablonunu Modifier Reorder, Texture stroke/bake, Rig + Rebind,
   Auto Key, Render cancel/stale ve kaydet/aç sahnelerinde uygula.
4. Seçim/hit-test, dokunma, bağlam kısayolu, işlem geçmişi ve UI durumlarını
   doğrulayan gerçek tarayıcı kareleri saklanır. Kopyalanmış yerleşim şeması
   ürün doğrulaması sayılmaz. UI kabulü kanıtı ilgili teknik aşamanın
   geometrik, taşınabilir proje ve çıktı testleriyle aynı teslim kaydına girer.

[El kitabı §4.9, §22.3 ve §23.1–23.5, s. 15, 85, 88–89](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=88)
