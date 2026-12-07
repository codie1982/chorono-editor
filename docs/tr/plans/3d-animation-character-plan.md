# 3D Animation — birleşik rig ve karakter üretim planı

5 Aralık 2026 · **IK / Rig** çalışma alanı seçili modellerde Skeleton, Skin
ve Pose / Face kurulumunu gösterir. **3D → Animation** tüm sahnenin klibini
ve kayıtlı rig kontrollerini düzenler. 28 Kasım tarihli geliştirici fazları,
kapsam ve önceki test kayıtları aşağıdadır. Faz 1 için v0.6.5 planı izlenir.
Faz 2 ve Faz 3 için sürüm atanmadı.

**Entegrasyon notu · 5 Aralık 2026.** v0.6.5 A0–A8 adları teslimlerin
tarihsel kimliğidir; ilgili 0.6.* kaynakları artık v0.6.0 dalında birleşmiştir.
Aşağıdaki kabul sonuçları kendi commit'lerine aittir. Eski yerel plandaki
tek Animation alanı önerisi güncel IK / Rig ve Animation ayrımının yerine
geçmez. [Belge uzlaştırması ve eski metinlerin korunması](../../acceptance/editor-v060-local-documents-2026-12-05.json)

Humanoid, el, araç ve sekiz kollu ahtapot bu araçlarla kurulan şablon ve
kabul örnekleridir. Bu plandaki anatomik roller ve humanoid kabulü karakter
profiline aittir. Ortak Rig ve Pose kapsamını, değişken sayıda zinciri ve
Wire kanallarını [modelden bağımsız Rig kontrol sözleşmesi](3d-wire-parameters-plan.md#modelden-bağımsız-rig-kontrolleri)
tanımlar.
[Modüler Rig ve Pose araçları planı](3d-modular-rig-plan.md) şablonların
kurulumunu, poz sürücülerini, kontrol panosunu ve ortak kabul senaryolarını
tanımlar.

## 0. Elle kemik çizimi, Skin ve bağımsız Rig görünümleri

IK / Rig çalışma alanında **Skeleton**, **Skin** ve **Pose / Face** kurulum
görevlerini açar. Animation tüm sahnenin kliplerini düzenler. Rig görünümü
seçili modelleri ve görünür grup üyelerini izole eder. Boş alana tıklama seçim
vurgusunu kaldırır ve son model veya grubu aynı görev boyunca görünür tutar.
Görev değişince görünüm güncel seçimle başlar. Uygun hedef olmadığında Rig ve
UVW Map, viewport içinde **Open Scene Explorer** eylemini sunar. İçe aktarılan bir
kemik seçildiğinde ilişkili karakterin mesh'leri de görünür kalır. Sağda Top, Left
ve Right ile başlayan üç sabit yardımcı görünüm vardır. Başlıktaki menü altı
eksen açısını, Perspective ve Isometric'i sunar. Yardımcı görünümün
görüntüsüne tıklamak veya odaktayken Enter'a basmak kadrajı ana alana kopyalar.
Ana viewport'taki **Save View** düğmesi açı, projeksiyon ve kadrajı sırayla
1, 2 ve 3 numaralı görünümlere kaydeder. Düğmeyi belirli bir görünüme
veya dar düzende onun sekmesine sürükle. Klavyeyle hedefi doğrudan seçmek
için düğme odaktayken 1, 2 veya 3'e bas. Hedef
bir saniye sarı çerçeveyle işaretlenir. Kamera tercihleri sahne ve çalışma
alanına göre yerel olarak saklanır.

Odaktaki 3D viewport'ta **G**, sonsuz, sınırlı ve gizli zemin grid'i arasında
geçiş yapar. Sınırlı grid dünya merkezinde 20 × 20 ana aralık kaplar.
Grid görünümü viewport tercihidir. **W**, Modeling'de Move aracını ve uygun
Rig bağlamında eklem taşıma eksenlerini açar.

Skeleton'da **Add Bone** ile ana viewport'a tıkla ve **Finish chain** veya
Enter ile bitir. Inspector'daki metre alanları aynı çizimi klavyeyle
yapmayı sağlar. Ekrana bakan düzlem veya XY/XZ/YZ seçilebilir. İlk tıklama
düzlemi sabitler. Eklem seçiminde **W** dünya XYZ taşıma aracını açar.
Bağlı eklem taşındığında bağlantı korunur ve komşu segmentler güncellenir.
Mevcut Skin'de rest değişikliğini **Update Bind** ile kaydet. Zincir ve
taşıma adımları özel sahne geçmişine birer komut olarak girer.

**Link Model** ile çizilen iskeleti düzenlenebilir bir yerel mesh'e bağla.
Başlangıç ağırlıkları mesafeden hesaplanabilir, seçili kemiğe tamamen
verilebilir veya boş kalabilir. Bu ilk profil bağlı iskeleti mevcut Native
Skin kaydına taşır. Stabil kemik kimlikleri ve dünya uç konumları korunur.
Skin'de **Bend active bone** seçili kemiği geçici olarak büker. Sayısal
ağırlık ve fırça kaynak köşelere yazar. Testi kapatınca kayıtlı poza dönülür.
Test açısı klip, proje, Undo ve çıktı verisine yazılmaz.

Bağlanmamış iskelet v1 kaynak kaydı olarak proje JSON'unda saklanır.
Oynatma çıktıları bu editör verisini taşımaz. Yerel Skin mevcut taşınabilir
kaynak ve GLB görünür geometri kurallarını kullanır. Yeni çizim ve geçici
test eylemleri Rig arayüzündedir. Çizim ve bağlama, kaynağı sahnenin Undo
geçmişi üzerinden günceller. Çizim araçları, bağlanmamış iskelet ve geçici
Skin testi Timeline, Wire Parameters, State Machine, MCP ve SceneAPI
yüzeylerine açılmaz. Bu alanlarda mevcut bağlı Skin ve Pose kanalları
kullanılır. Genel çoklu mesh iskelet sahipliği, sert bağ, içe aktarılan
mesh'e yeni Skin, Pose yardımcıları, temas ve süspansiyon sonraki kabul
dilimleridir.

Dayanaklar 5 Aralık 2026 tasarım raporu s.4–6, 12–15, [3D Teknik El
Kitabı](../references/chorono-3d-teknik-el-kitabi-v1.pdf#page=58) §14.1–14.3
s.58–59, §15.1–15.6 s.62–65 ve [Modifier el kitabı M36](../references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=22)
s.22. Bind dönüşümü, yerel rijit rest çerçevesi ve mesh ölçeğiyle çalışır.
Kontrol noktaları metre ve rest dönüşleri XYZ derece taşır. Bind kabulünde
dönmüş ve ölçeklenmiş mesh'in sahne konumu ve kemik uçları korunur.

**0.6.0 regresyon kabulü · `6b9622a5`.** TypeScript ve MCP derlemesi geçti.
Birleşik 5.392 testin 5.389'u ilk koşuda geçti. Yükleme zaman aşımı ve
diagnostics kilit beklemesi görülen üç test, tek işlemli tekrar koşusunda
ilgili iki paketteki diğer testlerle birlikte geçti (10/10). macOS ARM64
derlemesi ve imza doğrulaması geçti. Paket üzerinde `desktop:smoke --
--manual-rig` boş Rig/UVW Map yönlendirmesini, seçim kalkınca kadrajı,
yardımcı görünüm kilidini, grid döngüsünü, tıklama/sürükleme ile aktarımı,
kemik taşıma ile dal silme Undo'sunu ve geçici Skin worker'ını doğruladı.
Primitive regresyonunda 2×3×4 Box, 52 dörtgen yüz ve GLB'de 312 üçgen
köşesi üretti. Kayıt, yeniden açma ve Undo kontrolleri geçti.

## 1. Kaynak, öncelik ve kapsam

Kaynak: [Rig ve Karakter Araçları Üç Fazlı Uygulama Planı](../references/Chorono_3dsMax_Karakter_Araclari_Incelemesi_v1.pdf),
dosya adı v1, iç revizyon **1.1**, 28 Kasım 2026, 17 sayfa.
SHA-256: `c344b588ee9b9b04eaad244b9912ac241b1b28e8a0a0542514fea9b5eceac378`.
Faz sınırları s.1–11, T01–T25 kataloğu s.12–13, kabul s.13–14,
kaynak sözleşmeleri s.14–15'tir. PDF'deki komut veya öneriler kendi başına
uygulama/yayın yetkisi değildir; bu belgedeki kullanıcı kapsamı esas alınır.

PDF'nin atıf yaptığı 110 sayfalık **Rig ve Game Mode Teknik El Kitabı v2**
depoda bu adla bulunamadı. İçeriği doğrulanmış sayılmaz. A0, kaynağı ve hash'ini
temin eder veya gereken her algoritma için mevcut 3D el kitabı ve bağımsız
fixture ile teknik sözleşmeyi kaydeder. Bu açık, belge entegrasyonunu değil,
dayanağı henüz doğrulanmamış algoritmanın uygulama kabulünü sınırlar.

Bu alt planın ana sahibi [3D ana planıdır](../production-3d-roadmap.md).
[v0.6.5](v0.6.5-master-plan.md) sürüm kapılarını, [Timeline planı](model3d-animation-timeline-plan.md)
mevcut kanal/editör sözleşmesini, [UI sözleşmesi](3d-ui-contracts.md) ortak kabuğu
tanımlar. AN-F1/F2/F3 kimlikleri eski teknik el kitabının F0–F9 kimlikleriyle
aynı değildir. T kimlikleri PDF'den korunur; yeni sınıf/şema adları öneridir.

## 2. Ana planla eşleme ve bağımlılıklar

| Teslim | Ana plan karşılığı | Sürüm ve sınır |
| --- | --- | --- |
| AN-F1 temel karakter | Q0 kaynak/komut, Q1-O skin denemesi ve Q4'ün temel rig/clip dilimi; G3D4 ilk teslim | v0.6.5 / V6-A editör ve paket kabulü, v0.8.0 A7 Game önizlemesi. Hazır sabit topolojili humanoid ile uçtan uca; bütün Q2/Q3 sanat üretimini beklemez. |
| AN-F2 üretim araçları | Q4 ileri kontrol, corrective, katman ve temas | Sürüm atanmadı. Gait/Footstep ayrıca seçilen ek pakettir. |
| AN-F3 uzmanlık paketleri | İleri karakter işleri; Game, Render ve SIM10 ile açık adapter'lar | Sürüm atanmadı. Mocap, Flow, Population ve deformasyon ayrı kapılar. |
| Q5 final üretim | Aynı hareket kaynaklarından yüksek kaliteli render/2D bağlantısı | AN-F1 native klip bake'i bütün Q5 final kuyruk/300 kare kabulünü tamamlamaz. |

Genel model/karakter kalite sırası Q0 → Q1/Q1-O → Q2 → Q3 → Q4 → Q5 korunur.
Yeni karar, temel Q4 dilimini hazır uyumlu modelle erkene alır; Q2/Q3 tamamlandı
ilan edilmez. İlk fixture'ın kendi skin/morph/bind uyumluluğu zorunludur.
Q1-O tek corrective iç denemesi ve Q2-D sınırlı kavrama fixture'ı korunur;
bunlar genel Corrective Editor veya Contact Track teslimi değildir.

AN-F1'in editör ve Character Package kabulü v0.6.5 A8'dedir. Tek
karakter, düz zemin ve in-place idle/walk/run crossfade içeren A7
v0.8.0 Game önizlemesine taşındı. Animation girişi ortak Game Play/Stop
oturumunu kullanır.
Genel Game3D dünya, fizik, query, navigasyon ve dağıtım
[v0.9.0](v0.9.0-master-plan.md) kapsamındadır.

## 3. Çalışma alanı ve kaynak sahipliği

Kurulum görevleri **IK / Rig → Skeleton · Skin · Pose / Face** altında
açılır. Animation sahnenin kliplerini ve kayıtlı kontrollerini gösterir.
İskelet ağacı ve rest incelemesi Skeleton'da, Weight Paint Skin'de,
geçici Motion Rig, Face Rig ve IK denemeleri Pose / Face'tedir. Mevcut
Skeleton Wire kayıtları `content.parameters` biçimini korur. Sahne
bağlantıları **Graph Editors → Wire Parameters** altında açılır.
Corrective araçları F2'de Poz/Yüz'e eklenir.

| Görev / işlem | Yazılan kaynak | Korunan sınır |
| --- | --- | --- |
| İskelet, rest/bind, kontrol ve socket kurulumu | Skeleton/Rig/Skin kaynak revizyonu | Playhead ve Auto Key rest düzenlemesini klibe çeviremez. |
| Ağırlık | Kaynak vertex influence verisi | UV dikişinde çoğalan render vertex kaynağın ağırlığını alır; stroke tek Undo. |
| Poz/Yüz önizlemesi | Geçici instance kontrol durumu | Set Key veya açık poz kaydı olmadan bind/statik kaynak değişmez. |
| Hareket | Seçilen klibin kayıtlı kanalları | Klip örneği trim/hız/loop ayarları kaynak key'lerinden ayrıdır. |
| Shot, final çıktı | Render sekansı ve job manifesti | Kaynak klibe dönüş açık Edit Source eylemidir. |
| Game oynatma | Instance/controller durumu | Actor konumunu Movement yazar; Play/Stop authoring Undo'suna girmez. |

Bind/rest veya topoloji değişimi bağlı skin/morph/clip için uyumluluk kontrolü
yapar. F1'de uyuşmazlık açık Rebind gerektirir, otomatik retarget/migration
vaadi yoktur. Paylaşılan varlık değişiminde kullanıcı sayısı ve Make Unique
sunulur. Klip ve kontrol başına tek yazar doğrulanır. İç helper referansları
clone'da eşlenir; dış prop ve ortak klip kendiliğinden kopyalanmaz/silinmez.

## 4. UI/UX seçenekleri ve seçilen yaklaşım

Hedef kullanıcı masaüstünde mouse/klavye veya kalemle karakter hazırlayan
animatördür. React 18 / Next 14 ve mevcut dock/komut sistemi kullanılır.
Yeni ürün teması oluşturulmaz; masaüstü planının lacivert/mavi semantik
token'ları korunur. Eski antrasit/bakır 3D taslağı kabuğu yeniden boyamaz.

| Seçenek | Kazanç / maliyet | Karar |
| --- | --- | --- |
| A — Animation içinde dört görev, ortak viewport/Inspector ve gerektiğinde timeline | Kurulum ve hareket aynı seçim/oturumda kalır; bağlam başlığı gerekir. | 28 Kasım taslağı; güncel gezinme D seçeneğidir. |
| B — Her şeyi tek uzun Inspector'a yığma | Az navigasyon; rest, ağırlık ve key kontrolleri karışır. | Kullanılmayacak. |
| C — Sadece sihirbazla rig kurma | İlk kullanıcıya yardımcı; tekrar düzenleme ve uzman akışını sınırlar. | Ana kabuk değil; F1'de isteğe bağlı başlangıç kontrol listesi. |
| D — IK / Rig kurulumu ve ayrı Animation, ortak belge ve geçmiş | Kurulum izole seçimle, klip tüm sahneyle çalışır. | Güncel uygulama. |

### Yerleşim ve görünür bağlam

```text
3D > IK / Rig > Karakter adı       [Skeleton | Skin | Pose / Face]
3D > Animation                    [Sahne klibi | Timeline | Dope | Curve]
Kaynak: Karakter A / r3            Bağlam: Rest veya Clip: Walk / yerel ms
Explorer / Project  | Viewport / çalışma kamerası | Inspector | araç sütunu
                    | Timeline / Dope / Curve (Hareket; Poz'da isteğe bağlı)
Durum: Bind geçerli / Rebind gerekli              Birincil görev eylemi
```

- İskelet: kemik ağacı ve şablona bağlı roller (humanoid için L/R), joint ekle/parent/ayna,
  rest yönü/uzunluğu, bind durumu. Döngü ve sıfır kemik uzunluğu alan yanında
  tanı alır. F1 genel RigGraph editörü içermez.
- Ağırlık: aktif kemik, influence listesi, kilitler, normalize durumu,
  fırça gücü/yarıçapı ve sayısal vertex ağırlığı. Renk skalası yanında sayısal
  değer vardır; seçili kemik sadece renkle anlatılmaz.
- Poz/Yüz: FK/IK kontrol seçimi, sıfırla, aynı rig'de poz kaydı/uygula;
  yedi yüz slider'ı ve nötre dön. Kurulum FK/IK profilini değiştirmek ile F2
  animasyon içi Match/transition farklı eylemlerdir.
- Hareket: mevcut nesne → grup → kanal ağacı, Set Key, klip/loop/crossfade;
  sayısal eğriler ortak Curve Editor'ı kullanır. Quaternion bileşenleri dört
  bağımsız skaler eğri gibi düzenlenmez. Boolean/renk için mevcut davranış korunur.
- Her görevde tek baskın eylem (ör. Bind, Set Key, Bake); belge Apply/Cancel
  mevcut oturum sınırıdır. Görev değiştirmek taslağı uygulamaz veya silmez.
- Playhead, uygun seçim, açık belge ve Inspector hedefi korunur. Devam eden
  fırça/drag tamamlanmadan görev değişiminde açık bitir/iptal yolu sağlanır.
  Panel unmount'u kaynak veya taslak sahibi değildir.
- Mevcut `rig` çalışma alanı bileşen state'idir. Kalıcı veri `ModelPanelDock`
  içindeki `chorono.model3d.panels.v2.rig` yerleşim tercihidir. Geçerli eski
  dock tercihlerini Animation/İskelet düzenine bir defa taşı. Seçim ve panel
  durumu scene JSON/Undo dışında kalır.

### Erişilebilirlik, dar ekran ve geri bildirim

- Görev seçici etiketli tablist; oklar, Home/End ve görünür odak. Kemik
  ağacında klavye aç/kapat/seç; ikonların erişilebilir adı ve durumu bulunur.
- Ana eylemler ve araç hit alanları en az 44×44 CSS px; küçük timeline key'i
  genişletilmiş hit alanı ve liste/sayı girişi alternatifi kullanır. 4/8 px
  spacing, gruplar arası en az 8 px; normal metin en az 4.5:1, anlamlı
  kontrol/odak çizgisi 3:1 kontrastla ölçülür.
- Joint taşıma, parent atama, key zamanlama, liste sırası ve dock resize
  için drag yanında menü/sayısal/klavye yolu vardır. Paint'e sayısal ağırlık
  düzenleme alternatifi verilir. Pointer capture kaybı yarım kayıt bırakmaz.
- 1440×900 ve 1280×800: üç dock; 820×560: Explorer/Inspector sekmeli veya
  drawer, viewport ve timeline korunur. 390 px'de görev seçici açılır listeye
  dönüşür; sayfa yatay taşmaz, timeline kendi zaman ekseninde pan yapabilir.
  %200 zoom ve uzun Türkçe etiketler kesilmeden denenir.
- Sabit başlık, drawer ve timeline odaklı kontrolü örtmez; drawer kapanınca
  odak tetikleyiciye döner. Tam görünür odak ürün hedefidir; AA minimumu ile
  AAA geliştirilmiş kriteri kabul raporunda karıştırılmaz.
- İşlem feedback'i derhal görünür; ağır bind/bake'de progress, cancel ve
  stale tanısı. Hatalar alan yanında ve çoklu hata halinde bağlantılı özette
  gösterilir. Reduced motion'da gereksiz panel geçişleri kapatılır.
- Sık değişen frame/brush verisi tüm dock'u güncelleyen genel Context'e
  taşınmaz; mevcut dar abonelik/komut mekanizması kullanılır. Ağır panel
  yalnız gerektiğinde yüklenir; büyük ağaç sanallaştırması ölçümle seçilir.

UI/UX Pro Max arama kaydı (28 Kasım 2026): `desktop editor workspace navigation`
→ ux/Sticky Navigation ve Keyboard Navigation; `dragging movements` →
ux/Dragging Movements; `focus not obscured` → ux/AA Minimum ve AAA Enhanced.
React `state preservation context` sonucu 19.2 etiketli olduğundan React 18'e
özel API kanıtı sayılmadı; yalnız genel Context güncelleme önerisi kullanıldı.
`quick-reference.md` §1–3 ve `pro-rules.md` kontrol edildi. Dock seçenekleri
bu sonuçların ürün sentezidir, veri tabanının hazır Chorono tasarımı değildir.

## 5. AN-F1 — v0.6.5 ayrıntılı iş sırası

A0 envanteri kısmen doğrulandı. A1 kabuk dilimi v0.6.5 dalında uygulandı.
İçe aktarılmış iskelet için A1–A2'nin ilk dilimi kayıtlı iki kemik IK'dir.
A0–A6 dilimlerinin birleşik humanoid kabulü A8’de açıktır. Mevcut modüller
ve test kanıtı [kod denetiminde](#9-v060-kod-denetimi) kayıtlıdır.
Uygulama sırası A0 → A1 → A2/A3 → A4 → A5 →
A6 → A8 olarak ilerler. A2 ve A3 A1’in ortak kaynağını kullanır.
A7, v0.8.0’da G8-3, G8-5 ve G8-6 üzerine alınır.

| Kart | İş ve modül sınırı | Bağımlılık / kabul |
| --- | --- | --- |
| A0 Envanter ve teknik dayanak | [Kod denetimini](#9-v060-kod-denetimi) başlangıç al. V2 referans açığını, birim/matris sözleşmesini, humanoid fixture'ı ve Game adapter girişini doğrula. | Q0. Sayısal eşikleri, kullanılacak modülleri ve eksik işlerin sınırını fixturedan önce kaydet. |
| A1 Kaynak/komut ve kabuk | IK / Rig kurulum görevleri, Animation klipleri, mevcut Wire Parameters kayıtları, sürümlü karakter kaynaklarına giriş ve ortak UI/MCP doğrulaması. | Kararlı bone/vertex ID, bind/source revision, Undo/Apply/Cancel. Masaüstü smoke menü, dar görünüm ve Wire kaydet/aç akışını güncel girişlerden doğrular. |
| A2 İskelet ve kontrol | T01/T02 dar sürümde guide/joint, parent, zincir, ad, L/R/ayna, FK, root/pelvis, temel omurga ve analitik iki kemik IK. Mevcut 3D IK önizleme matematiğini kalıcı rig değerlendirmesine genişlet. Hedef seçimi ve tanı akışını 2D ile eşle. | A1. Ortak `dependencyOrder` ile döngü tanısı. Düzlemsel karşılaştırma, 3D pole, sıfır uzunluk, erişim dışı hedef ve ölçekli parent fixture'ları. |
| A3 Bind ve ağırlık | Ağırlık işlevlerini 2D ve 3D kaynak köşeleriyle çalışacak biçimde genişlet. 3D bind/LBS, segment mesafesi, görünür yüzey seçimi ve seam eşlemesini ilgili 3D girişlerine bağla. | A1 ve Q1-O'nun bind/LBS sayısal fixture'ı. 2D eski sahne davranışı, 3D bind/pose ve Weight Paint ayrı doğrulanır. Q1-O tam Subdivision/corrective kabulü kendi Q1 bağımlılıklarını izler. |
| A4 Temel yüz | Jaw joint ve eye yönleri; aynı topolojide mesh-local blink/smile deltasını skin öncesi uygula. Yedi kanallı örnek profil. | A2/A3. v0.6.5 statik ilk dilim uygulandı. [Yüz kaynağı ve kullanım](#14-a4-temel-yüz-kontrolleri). Klip keyleme A5 kapsamında. |
| A5 Poz ve elle klip | T03 adlandırılmış pozlar, scalar yüz ve quaternion eklem key’leri, mevcut süre/loop ve iki klip geçiş önizlemesi. | A4. [A5 kaynak ve önizleme sözleşmesi](#15-a5-poz-kaydı-ve-klip-geçişi). |
| A6 Paket/clone/bake | T04/T24/T25: taşınabilir Character Package, doğrulama, karakter kopyası ve joint/morph bake. | A5. [Paket kaynağı ve oynatma sözleşmesi](#16-a6-character-package). |
| A7 Dar Game önizlemesi | v0.8.0 ana planının §3.2 bölümüne taşındı. | A6 Character Package, G8-3 önizleme, G8-5 Play/Stop ve G8-6 Movement. F1-06 ve F1-07 Game oynatma kısmı v0.8.0’da doğrulanır. |
| A8 Birleşik kabul | v0.6.5’te ortak humanoid ile A0–A6 editör, Character Package ve destekli render kabulü. | F1-01–05 ve F1-07 paket kısmı. Paketli Electron, UI/MCP, çıktı ve uyumluluk kanıtları sürüm adayı commit’ine bağlanır. |

Yeni domain işi `model3d` içindeki cohesive rig/skin/face/animation sahiplerinde;
React/GPU/transport adapter'ları dış sınırda kalır. Önce mevcut public helpers
aranır. 2D rig solver'ına z eklenmez; ortak matematik yalnız sözleşme eşitse
kullanılır. Önerilen kaynak adları uygulanmış public API olarak ilan edilmez.

## 6. Matematik, zaman ve veri sözleşmesi kapıları

- 3D sahne yerleşimi Y-up dünya metresi kullanır. İçe aktarılan düğüm TRS'si
  yerel glTF uzayındadır. Mevcut test IK hedefi ve pole normalize model
  uzayındadır. A0, kalibre edilmiş dünya/rig yerel uzay dönüşümünü ve bind
  matris düzenini kaydeder. Yeni IK kabulü uniform ölçek, non-uniform ölçek
  ve shear sonuçlarını ayrı ölçer ve hedef profildeki destek sınırını gösterir.
- Evaluator explicit `timeMs` alır; native saniye adapter'da çevrilir.
  Duvar saati/geçmiş playback doğrudan poz sonucunun girdisi değildir.
- Skeleton rotasyonu türlenmiş normalize quaternion; q/−q eşdeğerliği,
  interpolation ve sıfır norm reddi tanımlanır. Eski Euler derece kanalları
  korunur; örtük dönüşüm veya tur bilgisi kaybı olmaz.
- F1 değerlendirme: klip/control örnekleme → face joint sürücüleri ve FK/IK
  çözümü → nihai joint pozu; mesh-local face delta → skin. Baked joint/morph
  kanalında canlı kontrol yazarı devre dışıdır. Static base'e evaluated frame yazılmaz.
- Skin doğrulaması finite/nonnegative ağırlıklar, influence bütçesi,
  normalize toplamı, rest/inverse-bind uyumu ve topology revision'ı kapsar.
  LBS bağımsız fixture: `(2,0,0)` vertex, distal ağırlık 1, `(1,0,0)` pivotunda
  Z +90° → `(1,1,0)`. Q1-O'daki tek otorite algoritma kullanılır.
- Asset/klip instance kontrol durumu ayrıdır. Runtime sınıfı, GPU buffer ve
  dense frame cache kaynak JSON/Undo'ya girmez. Cache bütçesi, invalidation ve
  dispose/cancel/stale sahipliği A6'da belgelenir.
- F2 ContactSpan aralığı `[start,endExclusive)`; world/targetLocal, slot,
  anchor/pivot, influence ve çatışma politikası taşır. Kaynakta runtime adresi
  tutulmaz; entity/generation instance binding'de çözülür. Authored contact ile
  runtime foot plant aynı uca iki kilit yazamaz.

## 7. AN-F2 ve AN-F3 ilerleme paketleri

| Sıra | Paket / PDF araçları | Çıkış |
| --- | --- | --- |
| F2-A | T01/02 ileri anatomi/rest migration; T07 twist, pose koruyan IK/FK; Face Board/corrective, isteğe bağlı DQS profili | Seçili referans poz setinde ölçek, uzay, eklem hacmi ve iptal/rebind ölçümü. |
| F2-B | T03 maskeli/mirrored kütüphane, T05 root/pelvis inceleme, T16 trajectory/ghost | Seçilmeyen kanallar korunur; root, pelvis ve görsel offset ayrıdır. |
| F2-C | T10 katman ve T11 sınırlı Mixer | Maske, referans poz, uzay, override/additive, ağırlık, solo/mute ve time warp; kaynak korunarak mixdown. |
| F2-D | T06 Contact Track, T17 prop/uzay geçişi | Önce world/statik prop; fixed/sliding/free, maintain offset, hedef kaybı/release; F2-01–05 kabulü. |
| F2-E isteğe bağlı | T08 Gait Designer, T09 Footstep Planner | Tek humanoid/düz zemin, ortak faz ve adım planı, ContactTrack + clip bake; F2-06 ayrı kapı. |
| F3-Mocap | T13 Workbench, T14 Wizard, T15 retarget | Ham kaynak/kalibrasyon korunur; eşleme belirsizliği, temas ve olay hataları ölçülür. |
| F3-Flow | T12 Motion Flow | Geçiş pencereleri, zorunlu temas elemesi, sınır/seed/revision; Game state machine ayrı sahip. |
| F3-Population | T21–23 Flow/Idle/Seat, Crowd ve varyasyon | Kimlik/slot sahipliği, görünüş-hareket-yerleşim ayrı seed/revision; navigation Game adapter'ıdır. |
| F3-Deformasyon | T18–20 patch/strand/bulge/tendon; sonra seçilirse softbody | Önce poz tabanlı helper; gerçek solver SIM10 yaşam döngüsünde, kinematik fark tek uygulama. |

F2'de gait gecikmesi diğer üretim araçlarını durdurmaz. F3 paketleri birbirini
beklemez. Mocap formatları veya 3ds Max binary desteği kaynak listesinde
anıldığı için desteklenmiş sayılmaz. Her yeni capability gerçek dosya ve
runtime/render profiliyle doğrulanır.

## 8. Kabul ve ilerleme kaydı

| PDF kapısı | Fixture ve beklenen sonuç |
| --- | --- |
| F1-01 | Tek humanoid: parent/uzay, FK/IK, ölçekli parent; uç hedefte finite ve kararlı sonuç. |
| F1-02 | Bind + ağırlık: normalize/kilit ve seam korunur; LBS sayısal fixture ve onaylı eklem pozları. |
| F1-03 | Jaw/blink/smile/bakış birlikte; nötre dönüş ve tek uygulanan joint/morph hareketi. |
| F1-04 | Poz/clip save/open ve Undo/Redo; kimlik/revision, matris ve sampled pose korunur. |
| F1-05 | İki instance: kontrol ve zaman bağımsız; asset/dış hedef paylaşımı doğru. |
| F1-06 | v0.8.0 A7. Idle/walk/run ve crossfade, aktör yerleşiminin tek yazarı ve Stop sonrası kaynak korunumu. |
| F1-07 | v0.6.5 A8, AN-F2/F3 kapalıyken çevrimdışı paketi açar, düzenlenebilir kaynağı çıkarır ve bake edilmiş kareyi destekli 3D çizimde doğrular. v0.8.0 A7, aynı paketin Game içinde çevrimdışı oynatılmasını doğrular. |

A8 ayrıca eski Rig dock tercihini taşıma, dört görevde boş/tek/çoklu
seçim, paint cancel, bozuk/missing asset, stale bind/bake, klavye-only,
dar pencere, zoom, contrast ve reduced motion kanıtı alır. UI/MCP aynı kaynak
komutunu ve tek Undo sınırını doğrular; yeni MCP/script capability'si için
`skills/` ve public dokümanlar güncellenir.

Sayısal eşikler A0'da fixture ölçeği ve hedef profiline göre uygulamadan önce
kaydedilir: ağırlık toplam hatası, world-space uç/vertex hatası (metre), açısal
hata, bind sapması ve preview/render/runtime poz farkı. Eşik gevşetilerek test
geçirilmez. 24, 30 ve 30000/1001 FPS gösterimi; 0, orta, son geçerli kare,
reverse ve rastgele seek; cold/warm cache ve yeniden açılış ölçülür.

İlerleme kaydı her kart için durum **bekliyor / sürüyor / kabulü eksik /
kabul edildi**, commit, fixture/hash, cihaz/backend, tolerans, ölçüm, kanıt
yolu ve sınırlama taşır. Tarih verilmeden FPS/karakter kapasitesi vaat edilmez.
Uygulamada `npm test`, `npm run mcp:build`, sunucu durdurularak `npm run build`;
playback desteği değişirse `compatibility/playback.json` ve sibling
`npm run compat:check -- --workspace ..` zorunludur. Paketlenmiş Electron
smoke ve gerçek render kabulü sürüm adayında tekrarlanır.

## 9. v0.6.0 kod denetimi

28 Kasım 2026 · `codex/editor-v0.6.0` · `528a68b0a539584c350eaac8ef32b8863dd0263e`.
Kaynak yolları bu commit'e göredir. Çalışma klasöründeki v0.10.0 farklı bir dal
olduğu için sürüm kararı v0.6.0 kaynakları üzerinden denetlendi.

| Kart | Kodda çalışan temel | Faz 1'de açık iş |
| --- | --- | --- |
| A0 · Envanter kısmen doğrulandı | `modelInventory.ts` içe aktarılan kemik, morph ve klip envanterini varlık revizyonuna bağlıyor. `content/types.ts` mevcut yerel TRS, kalibrasyon ve native klip sözleşmesini tanımlıyor. | V2 dayanağı, referans humanoid ve ölçü toleransları açık. Game paket ve tick girişini A7'den önce doğrula. |
| A1 · Kabuk mevcut | `modelWorkspaces.ts` ayrı `rig` sekmesini kaydediyor. `ModelDetailWorkspace.tsx` Inspector, kemik ağacı ve overlay'i `rig` bağlamına bağlıyor. `modelRigWires.ts` mevcut kayıtlı bağlantıları doğruluyor. | Görevleri Animation'a taşı. Kaynak şeması, ortak karakter komutları ve MCP authoring eksik. `packages/desktop/smoke.mjs` bugün ayrı Rig Setup sekmesini bekliyor. Sahiplik tanısı ve yardım metnindeki eski girişi de güncelle. |
| A2 · İçe aktarılan rig önizlemesi | `ModelRigWorkspace.tsx` kemikleri listeliyor ve rest TRS'yi okuyor. `applyModelRigPreview.ts` geçici FK ve bir/iki kemik IK uyguluyor. Analitik çözüm uniform dünya ölçeği istiyor. | Kemik ekleme/parent/ayna, sürümlü rest ve kontrol kurulumu, kaydedilen FK/IK ve ölçek tanıları eksik. |
| A3 · İçe aktarılan skin oynatma | `ModelPose.ts` glTF'deki skinned mesh ve bind verisini renderer içinde taşıyor. Desktop smoke fixture'ı hazır ağırlıklı mesh açıyor. | Yerel bind, mesh köşe kimliğine bağlı ağırlık verisi, Weight Paint, normalize/kilit, seam eşlemesi, Rebind ve Undo eksik. Texture Paint'in stroke yaşam döngüsü örnek alınabilir. Ağırlık verisinin sahibi skin modülüdür. |
| A4 · Morph önizlemesi | `ModelRigTools.tsx` hazır morph ağırlıklarını test pozuna yazıyor. `ModelComposition.ts` bu pozu yalnız inspection sırasında uyguluyor. | Jaw/eye ve blink/smile bağları, yedi kanalın kalıcı kaydı, keyleme ve aynı mesh üzerinde morph/skin kabulü eksik. Mevcut desktop fixture skin ve Smile hedefini farklı mesh'lerde taşıyor. |
| A5 · Özel 3D klip editörü | `ModelContentTimeline.tsx`, `ModelClipDraft.ts` ve `ModelContentAnimation.ts` Timeline/Dope/Curve, sınırlı key türleri ve özel klip/Undo akışı veriyor. `ModelPose.ts` bir native klibi açık zamanda örnekliyor. | Poz kütüphanesi, kayıtlı kemik/control quaternion ve yüz kanalları ile iki klip crossfade eksik. Var olan `native.timeMs` key'i klibin saatini değiştirir. Joint rotasyonu veya morph ağırlığı authoring yerine geçmez. |
| A6 · Sahne kaydı ve model instance | `modelClipIntegration.test.ts` portable sahne yeniden açılışını, model kopyasını ve tek Undo'yu kapsıyor. `ModelComposition.exportGlb()` mevcut kareyi `animations: []` ile aktarıyor. | Character Package, rig/clip bağımlılık doğrulaması, joint/morph bake ve bake edilmiş kanalların sahipliği eksik. Basic/native runtime boxed 3D çıktısını açıkça reddediyor (`modelCapabilities.ts`). |
| A7 · 2D oynatma kabuğu | `DesktopGameWorkspace.tsx` mevcut kompozisyonu `ChoronoView` ile oynatıyor. `DesktopModeSelector.tsx` Game'i kullanıcı menüsünde açmıyor. | Karakter paketi, Animator/Movement ve tick/render adapter'ı ile Animation'daki önizleme girişi henüz yok. Bu bağlantı v0.8.0 A7’ye taşındı. |
| A8 · Mevcut regresyon doğrulandı | Aşağıdaki birim/entegrasyon ve Chrome kare karşılaştırmaları geçti. | F1-01–05 ve F1-07 paket kısmı v0.6.5 A8’de, F1-06 ve F1-07 Game oynatma kısmı v0.8.0 A7’de açık. |

**Kabul kanıtı.** v0.6.0 kaynak arşivinde 73 hedefli test dosyasında 356 test
geçti. İlk koşuda 354 test geçti. Yerel dinleme izni isteyen Render istemcisi
dosyasındaki iki test ikinci koşuda geçti. Mevcut `3D-T2` Chrome fixture'ı
11 zaman örneğinde 58 kontrolü geçti. Viewport, MCP PNG ve raster aynı
örneklerde piksel eşitliği sağladı. Geri seek, portable yeniden açılış ve
kaynağın değişmeden kalması da kontrol edildi. Fixture, özel 3D klip ve kutulu
model akışını ölçer. Rigli karakterin Game oynatması ve paketli Electron
AN-F1 kabulü açık kalır.

Kardeş depo uyumluluk kontrolü geçti. Mevcut matris, Web Player/Runtime 0.2.0
için kutulu 3D'yi koşullu, Android/iOS için desteksiz gösteriyor. Character
Package açma ve çizim A8’de, Game oynatma A7’de ayrıca ölçülür.

F1-01, F1-04 ve F1-05 için IK önizleme, portable klip/Undo ve model instance
kanıtları var. F1-02 ve F1-03 için hazır skin/morph oynatma doğrulandı. Bu
beş kapı karakter kaynak komutları ve ortak humanoid fixture'ını bekliyor.
F1-06 ve F1-07 Game oynatma kısmı v0.8.0 A7 kabulünde izlenir. F1-07 paket kısmı v0.6.5 A8’dedir.

**Faz 2 ve 3.** Wire Parameters'ın bağımlılık sırası, mevcut key zamanlaması
ve 2D araçlar teknik başvuru olarak kullanılabilir. v0.6.0 kaynaklarında 3D
Motion Layer Manager, Contact Track, Gait, retarget veya Character Package
tüketen uzmanlık teslimi bulunmadı. AN-F2/F3 kabul durumları bekliyor.

## 10. 2D IK ve skin ile ortak kullanım

2D kaynak denetimi `codex/editor-v0.10.0` / `e96614e6`, 3D hedef karşılaştırması
`codex/editor-v0.6.0` / `01614cbd` üzerinden yapıldı. Temel 2D IK kodu hedef
dalda mevcut. Mesh2D skin ve ağırlık boyama `246af19f` ile v0.10.0 hattında
eklendi. V6-A3'te gereken sayısal işlevler iki gerçek tüketicisi olan ortak bir
modüle çıkarılır ve sürüm dallarına küçük değişiklik olarak taşınır.

| Alan | Paylaşılacak parça | 3D uyarlaması |
| --- | --- | --- |
| A2 · Bağımlılık sırası | Her iki sürüm dalındaki `src/lib/core/graph/dependencyOrder.ts`. 2D rig, hedef ve eklem bağımlılıklarını bu sırayla değerlendiriyor. | 3D kemik/constraint kimliklerinden kenar üret. Engellenen zincirleri raporla. Mevcut Wire Parameters kanal doğrulaması ve kayıt düzeni korunur. |
| A2 · IK ayarları ve tanı | 2D Link & IK'nin hedef seçimi, hedef hatası, tam açılma/katlanma, sıfır uzunluk ve geçersiz bağ durumları. Zincir uzunluğu ve aynı zamana tekrar gelme testleri. | `applyModelRigPreview.ts` üzerinden XYZ hedef/pole, yerel quaternion ve ölçek davranışı. 2D'nin sağ/sol bükülme işareti ve omuz/dirsek derece limitleri kendi düzlemine aittir. 3D eklem limitinin referans eksenleri ayrı tanımlanır. |
| A3 · Ağırlık matematiği | `SkinWeights.ts` içindeki `setSkinWeight` ve `smoothSkinVertex` koordinat verisi kullanmaz. Kemik kimliği, skaler ağırlık, kilit kümesi ve komşu listesi yeterlidir. Add/Subtract/Replace hesaplarıyla beraber ortak modülün ilk adaylarıdır. | Modelin bind şeması, mantıksal vertex komşuluğu ve seam eşlemesi 3D'ye aittir. İlk düzenleme profilinin etki sınırı açıkça bildirilir. Fazla etkili import için açık tanı ve dönüştürme yolu gerekir. Boş etki ve tek pozitif ağırlık davranışı testle korunur. |
| A3 · Fırça ve sayısal giriş | `MeshSkinPanel` akışı: aktif kemik, kilit, yüzdeyle sayısal atama, radius/güç/falloff ve Add/Subtract/Replace/Smooth. `SkinWeightOverlay` bir stroke boyunca vertex başına en büyük falloff'u başlangıç ağırlığına bir kez uygular. İptal ve tek Undo aynı davranışı izler. | 3D Texture Paint'in mevcut deforme yüzey projeksiyonu, derinlik ve örtülme hesapları yeniden kullanım adayıdır. Weight Paint çıktısı UV yaması yerine görünür kaynak vertex ID ve falloff olmalı. UV dikişinde çoğalan çizim köşeleri aynı mantıksal kaynak köşesini gösterir. |
| A3 · Bind, başlangıç ağırlığı ve envelope | Rest kimliği, topology revision, eksik kemik ve geçersiz matris tanıları. 2D en yakın segmentten başlangıç dağılımı için skaler skor hesabı. | 2D Canvas affine matrisleri ve px mesafeleri kendi adapter'ında kalır. 3D inverse bind, 4×4 matris, kaynak birimi ve 3B segment mesafesi kullanır. Envelope, relative weight ve IK influence farklı etkiler. 3D envelope ancak render ve paket karşılığı belirlenirse açılır. |
| F2 · Poz koruma ve temas | `matchPose.ts` görünen pozu yakalar, yeni kontrollerle tekrar çözer ve sonucu tek Undo ile uygular. `contact2d` yüzey hedefi, bırakma ve tek yazar ilkelerine örnek sağlar. | 3D Match, quaternion ve hedef/pole uzayıyla aynı dünya pozunu doğrular. Contact Track dünya, prop ve anchor uzaylarını ayrı taşır. Mevcut AN-F2 sırası geçerlidir. |

Ortak ağırlık hesabına 2D `Layer`, `Matrix2D`, React veya Three.js bağımlılığı
eklenmez. `SkinBinding.ts` ve `SkinEvaluation.ts` düzlemsel bağ/deformasyon
adaptörleridir. 3D renderer bind ve animasyon verisini ayrı skin adapter'ına
verir. Aynı ağırlık testleri kilitlerin korunmasını, toplamı ve komşu
yumuşatmasını iki çağıranda doğrular. 3D ek test görünür deforme yüzey, UV
dikişi, stroke iptali ve tek Undo'yu doğrular.

Denetimde 2D rig, skin, overlay ve MCP/Script için 11 dosyada 71 test geçti.
3D ortaklaştırma ve ürün kabulü uygulama sırasında doğrulanır.

### 10.1. Mevcut işlevleri iki boyut için genişletme kararı

28 Kasım 2026 kullanıcı kararı doğrultusunda aynı işlemi yapan mevcut
işlevler genişletilir. Boyuttan bağımsız veriyi ortak işlev işler. Vektör,
matris, açı ve görünürlük hesaplarını her mod kendi tipli girişiyle sağlar.
Uygulama sırası A2 IK, A3 bind ve ağırlık, ardından iki modun regresyonudur.

| İşlem | Ortak işlem | 2D hesabı | 3D hesabı |
| --- | --- | --- | --- |
| İki kemik IK | Bağımlılık sırası, zincir doğrulamasının ortak kısmı ve erişim tanısının durumları. Erişim aralığı gibi skaler işlemler, iki çözücüde sınır ve tekillik davranışı eşleştiğinde ortaklaştırılır. | `solveTwoBone` ile parent-local piksel, düzlem açısı, bend yönü ve omuz/dirsek limitleri. | `applyModelRigPreview.ts` içindeki mevcut analitik çözümden XYZ hedef/pole, bükülme düzlemi ve yerel quaternion işlemlerini 3D rig değerlendirmesine taşı. Sıfır uzunluk ve desteklenmeyen ölçek için tanı döndür. |
| Bind ve deformasyon | Rest ve topoloji revizyonu kontrol akışı, influence doğrulama ve normalize ağırlıklar. Bind ve deformasyon aynı kare girdilerinden beslenir. | `SkinBinding` ve `SkinEvaluation`, mesh-local piksel ve Canvas sıralı affine matris. | Mesh-local XYZ ve 4×4 inverse bind matrisi. Kaynak, viewport ve çıktı pozları aynı deformasyon sırasını izler. |
| Başlangıç ağırlığı | En yakın kemik etkilerini seçme, skorlama ve normalize etme. Mesafe ile yumuşatma yarıçapı aynı uzaydan gelir. | Mevcut 2D segment mesafesi ve piksel yarıçapı. | Gerçek XYZ segment mesafesi ve kalibre edilmiş model birimi. |
| Weight Paint | Kaynak köşe ID'si, etki listesi, kilit, komşuluk ve köşe başına falloff ile çalışan `setSkinWeight`/`smoothSkinVertex` kuralları. Sayısal düzenleme ve fırça aynı ağırlık işlemini çağırır. | Ekrana çizilen Mesh2D köşelerini kaynak ID'ye çöz. | Derinlik ve kamera projeksiyonuyla görünür deforme köşeleri kaynak ID'ye çöz. UV dikişi kopyalarını aynı mantıksal köşeye eşle. |

A2'de mevcut 3D analitik çözüm renderer içinden ayrılırken `Three.js`
nesne okuma/yazma işi adapter'da kalır. Önizleme ve kaydedilen rig aynı
3D çözümü çağırır. A3'te `SkinWeights.ts` içindeki bağımsız işlevler iki
çağıranın kullandığı küçük bir modüle taşınır. 2D public girişleri kendi mevcut
tipleriyle çalışır. 3D, erişim ve matris hesabını ayrı tipli girişlerden yapar.
Ortak fırça işlemi konum bilgisi yerine hesaplanmış kaynak ID ve falloff alır.

Kabulde eşdeğer bir düzlemde, birim ve eksen dönüşümü açıkça verilerek 2D ve
3D iki kemik zincirlerinin uç noktası karşılaştırılır. Ardından düzlem dışı
pole ve 4×4 bind örnekleri ayrı doğrulanır. Ağırlık fixture'ı her iki çağıranda
kilitli payı, toplamı, etki sınırını ve yumuşatma davranışını ölçer. Mevcut
2D kayıt/Undo/seek testleriyle 3D portable ve gerçek render kabulü birlikte
çalışır. Bu karar A2/A3 paylaşımını genişletir. Poz koruyan animasyon içi
IK/FK geçişi F2 işidir.

## 11. A1–A2 teknik kararları

**Kalıcı kaynak.** İlk dilimde her içe aktarılmış model örneği sıfır veya bir
iki kemik IK zinciri taşıyabilir. `ModelContentInstance.rig` sürüm 1, varlık
SHA-256 revizyonunu ve ardışık kök, ara eklem ve uç node kimliklerini kaydeder.
Rest ve inverse bind, glTF varlığında kalır. Kayıt hedef ve pole offset'leri
ile 0–1 aralığındaki influence değerini saklar. Hedef offset'i örneklenen FK
ucuna, pole offset'i
zincir köküne göre normalize örnek eksenlerindedir. Dolayısıyla klip FK
tabanını değiştirirse hedef de bu tabanı izler. Ölçek kalibrasyonu normalize
birimi dünya metresine bağlar. Kemik adı yalnız etikettir. Varlık revizyonu
veya hiyerarşi değişirse bağ doğrulaması açıkça reddeder.

**Değerlendirme ve sınırlar.** GLB klibi, yerel TRS ve Wire örneklenen tabanı
oluşturur. IK kök ve ara eklem dönüşlerinin son aşamasıdır. Önizleme aynı
örneğin kayıtlı IK'sinin yerine geçer. Önizleme kapandığında kaynak tekrar
değerlendirilir. Preview, sahne, raster ve tek kare GLB yolu aynı
`solveTwoBoneIk3D` hesabını kullanır. Dönüşlerin uygulanması render
adapter'ında kalır. İki kemik profilinde pozitif, ortogonal ve uniform dünya
bazları desteklenir. Bağıl eksen uzunluğu ve normalize eksen iç çarpımı
toleransı 1e-4'tür. Nonuniform, shear ve ters determinant editörde tanı
verir ve kayıtlı rig ile final çıktı durur. Erişilemeyen hedef en yakın
erişim sınırında çözülür. Uzunluğu 1e-8 altındaki link çökmüş kabul edilir.

**Kabul fixture'ı.** Birim uzunluklu iki kemik, kök (0,0,0), hedef (1,1,0)
ve pole (0,1,0) ile beklenen dirsek (0,1,0) ve uç (1,1,0). Ayrı düzlem
dışı fixture pozitif ölçek 2 ve Y ekseninde 60 derece parent dönüşüyle
ölçülür. Birim fixture'da uç ve dirsek konum farkı 1e-6 altında olmalıdır.
Native klip ileri/geri seek, önizlemeyi kapatma, Apply/Undo ve portable
yeniden açma karşılaştırılır. A3 için bind konum hatası kalibre edilmiş
fixture'da en fazla 1e-6 m, toplam ağırlık hatası 1e-6 olarak alınır.
UV dikişi, kilit, ağırlık sınırı, singular matris ve değişen topoloji ayrı
test edilir. Humanoid ve yüz hedefleri v0.6.5 A8’in F1-01–05 kabul kaydına bağlanır.

**Game paket girişi.** v0.8.0 A7 ilk profilinde Animation’dan açılan Game Preview,
v1 Character Package'ın çözülmüş joint/morph kliplerini ve bağlı varlık
revizyonunu alır. A6 manifesti bu girdiyi ve gereken decoder yeteneğini
tanımlar. Mevcut Play/Stop oturumu yaşam döngüsünü sahiplenir. Dar 3D
görüntü adapter'ı aynı örnekleme ve skin yolunu çağırır. İlk fixture düz
zeminde tek karakter, sabit 60 Hz ve in-place idle/walk/run ile iki klip
crossfade ölçer. Movement aktör dönüşümünü yazar. Oynatıcı önceki tamamlanan
tick'ten hız alır. Baked joint/morph klibi canlı IK'yi tekrar çalıştırmaz.
Stop, instance ve kaynak kiralarını bırakır. Bu girişin uçtan uca denemesi
v0.8.0 A7 işidir.

A1–A2 ilk dilimi IK / Rig → Pose / Face → IK içindeki Save IK ve Remove
saved IK eylemlerini açar. A1 MCP dilimi `inspect_model3d_ik` ve
`set_model3d_ik` ile aynı kayıtlı zinciri 2D kompozisyondaki 3D kaynak
katmanı ya da bağımsız proje 3D sahnesinde hedefler. Okuma ID'leri gerçek
glTF hiyerarşisinden çıkarır. Düzenleme varlık revizyonunu, sahne revizyonunu
ve okuma yetkisini doğrular. Kayıt veya kaldırma tek Undo adımıdır.
Animasyonlu IK hedefleri ve QuickJS authoring sonraki iş kartlarındadır.

## 12. Rig Setup araçlarının Animation’a taşınması

Bu başlık ilk taşıma kaydının bağlantı kimliğini korur. Güncel giriş
**IK / Rig → Skeleton, Skin, Pose / Face**; klip anahtarlama **Animation**'dır.

Kaynak, v0.6.3’teki Q1-O `0cfdf0c5` yerel Skin, kemik düzenleme ve
bind-space corrective araçlarıdır. Seçili yerel primitive için Skeleton
kemik ekleme, parent, rest ve Rebind işlemlerini açar. Weights sayısal
ağırlık, tek köşe bağını bırakma ve mesafeye göre otomatik dağıtım sunar.
Pose / Face yerel FK pozunu, bind-space corrective delta ve yerel açı
sürücüsünü düzenler. İçe aktarılan glTF için IK / Rig görevleri mevcut
FK, ortak 3D IK, morph ve Wire Parameters akışını kullanır.

Saklanan veri, mevcut `modifierStack.version: 1` içinde tek `skin` satırı
ve Q1-O `NativeSkinSource` sürüm 1’dir. Bone ID, inverse bind, topoloji
fingerprint’i ve mantıksal vertex ID’leri korunur. Yerel Skin profili mevcut
procedural primitive topolojisini kullanır. Edit Poly, Subdivision ve
diğer Modeling stack kaynakları v0.6.3 kapsamındadır.

Önizleme son geçerli mesh’i gösterir. Rest veya parent değişirse Commit
öncesinde açık Rebind gerekir. Enter veya Commit taslak geçmişine tek
adım yazar. Esc veya Cancel önizlemeyi bırakır. Apply ana belgeye tek Undo
adımı yazar. Rig kaynakları portable projede düzenlenebilir kalır.
GLB mevcut mesh pozunu aktarır ve dönüşümü export raporunda gösterir.
Tam humanoid kabulü ve native IK keyleme ayrı iş kartlarıdır.


### Loop ile iskelet ve FK helper

IK / Rig → Skeleton tek yerel Skin sahibini kullanır. **Chain from Loops**,
Modeling’in mantıksal mesh seçimini geçici kenar modunda açar. Viewport ve
klavye listesi aynı kesitleri seçer. `closedEdgeLoops` düzenli quad
bağlantılarını, cap çevresini ve kapalı mesh sınırını izler. Açık veya belirsiz
yollar sonlanır. Kesit alan normaliyle düzleme yansıtılan merkezler metre
cinsinden mesh-local uzaydadır. Kesit yarıçapının %5’inden fazla düzlem dışı
sapma, çökük kesit ve ortak köşe reddedilir.

`nativeLoopChain` omuz → dirsek ve dirsek → bilek için iki +Y yönlü rest
kemiği oluşturur. Bilek Forearm ucudur. Taslak, sabit kemik ID’leri ile
bind kaydını hesaplar. Viewport aynı kaynağı rest görünümünde kullanır.
Onay tek model komutudur. Kaynak/nesne/görev değişikliği, Esc ve Cancel
taslağı kapatır. Mevcut kemiklerin pozları, ağırlıkları ve corrective
kayıtları korunur. İlk bağ ağırlıksızdır. Mesafeye göre dağıtım Weights’ta
açık bir eylemdir. Üç veya daha fazla kesit içeren yerel bir Sphere ile
akış denenebilir.

`NativeSkinSource.fkHelperBoneIds` isteğe bağlıdır. Kemiğin kimliği aynı
Skin içinde helper kimliğidir. Skeleton tek kemiğe veya seçili daldaki
kemiklere helper atar. Viewport işareti kemiği seçer. Helper XYZ dönüşü
var olan `poseDelta.rotation` alanını düzenler ve aynı FK/LBS
değerlendiricisiyle geometriye uygulanır. Poz önizlemesi ve Commit rig
mevcut komut geçmişini kullanır. Portable kaynak ve sahne kopyası
bağları taşır. GLB, mevcut native Skin aktarım sözleşmesine göre
pozlanmış mesh’i aktarır.

#### İçe aktarılan GLB kol meshi

Skeleton aynı **Chain from Loops** aracını GLB karakterin seçili primitive’ine
açar. Kaynak adresi instance, glTF düğümü ve mesh kimliğinden oluşur.
`importedRigTopology` UV dikişlerinde tam çakışan rest köşelerini seçim için
eşler. Karşılıklı en uzun kenarı paylaşan, tutarlı winding ile yaklaşık
planar ve dışbükey üçgen çiftleri edit topolojisinde dörtgene dönüşür.
Belirsiz kenarlar üçgen kalır. Snow gibi düzenli üçgen çiftleriyle gelen
mesh’lerde edit topolojisi, akışın en az %90’ı desteklediğinde yüz sırasını
da değerlendirir. İçe aktarılan anatomik kesitler, yarıçapın %22’sine
kadar düzlem dışı sapmayla aynı alan merkezi hesabını kullanır.
Yerel mesh eşiği %5’tir. Rehber topolojisi ve kayıtlı bind topolojisi
ayrı tutulur. Önceki GLB Skin kaydının fingerprint’i korunur. Orijinal
indeksler, UV ve malzeme atamaları aynı mesh’te kalır.

Inspector ve viewport aynı loop kimliklerini kullanır. Geçici bind görünümü
GLB morfları ve iskelet pozundan önceki yüzeyi gösterir. Bu görünümde
yalnızca taslak zincirin kemik kılavuzları çizilir. Omuz halkası
dirsek ve bileğin bağlı olduğu kol kısmını ayırmalı. Bu bölgeye yeni
iki kemiğin mesafeye dayalı ağırlıkları verilir. Diğer bölümler ve orijinal
GLB ağırlıkları korunur. Her zincir komutu tek Undo adımıdır. Bir mevcut
loop Skin bölgesiyle çakışan yeni seçimler tanı gösterir.

`ModelContentInstance.meshSkins` aynı varlık revizyonuna bağlı, node ve
primitive bazında `NativeSkinSource` kaydeder. `ModelImportedSkinGeometry`
pozlanan konumları ve normal/tangent yönlerini pose-owned buffer’a uygular.
Orijinal GLB morfları ve iskeleti bu bind-space deformasyondan sonra
değerlendirilir. FK helper kılavuzları mesh bind uzayını izler.
Taşınabilir proje ve Character Package kaynak bölümü düzenlenebilir
bağları taşır. GLB dışa aktarımı FK sonucunu mesh geometrisine yazar ve
orijinal glTF skin’i taşır. Helper düzenlemesi Chorono projesinde saklanır.

Dilim sınırları bir primitive’de 16.384 render köşesi, 24.576 üçgen ve
Skin başına 8.192 ağırlıklı mantıksal köşedir. Ayrı GLB primitive’lerine
dağılmış veya güvenli kapalı halkaları bulunamayan kesitler seçilemez.
`packages/desktop/fixtures/arm-loop-glb.mjs` açıkça ayrılmış omuz, dirsek
ve bilek kesitleri, UV dikişi ve iki orijinal eklem içeren özgün kol
fixture’ını üretir. A8 kabulü aynı GLB’de viewport ile üç seçim, tek
Undo/Redo, FK dönüşü, taşınabilir JSON’un yeniden açılması ve orijinal
glTF skin ile GLB çıktısını kapsar. Mevcut Web Player Scene hedefi
Loop FK kaynağı içeren belgede erken tanı verir.

## 13. A3 Weight Paint

IK / Rig → Skin, mevcut Skin satırı taşıyan yerel primitive'i düzenler.
Inspector aktif kemiği, kilidi, Add/Subtract/Replace/Smooth seçeneklerini,
CSS pikseli yarıçapı ve falloff'u açar. Replace hedef yüzdeyi, diğer
işlemler fırça gücünü kullanır. Sayısal kaynak köşesi ve ağırlık değeri
klavye ile erişilebilir. Viewport işaretleri 0–100% ölçeğini gösterir.

Texture Paint'in ekran üçgeni yakalaması ve derinlik testi görünür,
deforme olmuş kaynak köşeleri seçer. UV dikişi tek mantıksal kimlikle
boyanır. Bir stroke, başlangıç ağırlıklarına en büyük falloff'u yalnız
bir kez uygular. Smooth, sabit başlangıç komşularını örnekler. Esc ve
kamera veya kaynak değişikliği önizlemeyi bırakır. Pointer-up tek taslak
Undo adımı yazar. Poz geometrisi doğrulamadan geçerse sahneye işlenir.

Kilitler isteğe bağlı `lockedBoneIds` alanında saklanır. Sayısal ve
fırçalı düzenleme kilit payını korur. Bulk Bind All ve Auto Distance,
kilit açıkken devre dışıdır. Yerel profil dört etkiyi korur ve Smooth'un
beşinci etki eklediği düzenlemeyi tanıyla reddeder. Hesaplanan fırça
kapsamı ve renk işaretleri portable kaynağa girmez.

Fırça aritmetiği ve komşu harmanlama v0.10.0 Mesh2D davranışından
`src/lib/animation/skin/skinInfluences.ts` içine taşındı. Bu dal, ortak
hesabı yerel sayısal ve fırça yollarında kullanır. v0.10.0 Mesh2D
çağıranının bu modüle geçişi kendi entegrasyon dalına aittir.

## 14. A4 temel yüz kontrolleri

**IK / Rig → Pose / Face → Face Rig → Face bindings** içe aktarılmış
bir glTF örneğine yedi kontrolü bağlar. Çene ve gözler kemik kimliğiyle,
göz kırpma ve gülümsemenin sağ/sol kanalları mesh kimliği ve hedef
indeksiyle atanır. Kısmi profil desteklenir. Örneğin tek bir Smile hedefi
olan modelde **Smile left target** seçimiyle sadece **Smile left** açılır.
**Neutral** yedi değeri sıfırlar. **Save face rig** taslağa yazar.
**Apply & return** proje kaydına tek Undo adımıyla geçirir.

`ModelContentInstance.face` şeması v1, varlık SHA-256 revizyonunu,
bağları ve statik normalize değerleri taşır. Çene, kırpma ve gülümseme
0–1, bakış -1–1 aralığındadır. Çene yerel ekseninde ±90° sınır kullanır.
İki göz, yatay ve dikey için ayrı eksenlerde ortak ±60° limit profilini
kullanır. Bir morpha bir yüz kontrolü bağlanır. Etkin native klip
rotation ve weights kanallarının, kayıtlı iki kemik IK kendi üst ve
alt eklem rotasyonlarının yazarıdır.

`modelFaceSource.ts` kaynak ve decode envanterini doğrular.
`ModelPose.sample` her örneklemede rest, etkin klip ve yazılmış yerel TRS
değerlerini kurar. `applyModelFace` yerel quaternion farklarını ve
mesh-local morph ağırlıklarını uygular. Three glTF morph deltasını
skinning’den önce işler. Önizleme ve kayıtlı kaynak aynı adaptörü
kullanır. Test değerleri çizim pozunda kalır.

Taşınabilir proje ve raster çıktı kayıtlı pozu korur. Mevcut kare GLB’si
yüzün kemik rotasyonları ve morph ağırlıklarını taşır. Web Player Scene
bu kaynağı reddeder. İlk dilim ithal kemikleri ve envanterde listelenen
morph hedeflerini kullanır. Yerel corrective morph düzenleme kendi
iş akışındadır. Yüz poz kaydı, klip keyleme ve crossfade A5 kapsamındadır.

## 15. A5 poz kaydı ve klip geçişi

**Animation → Pose / Face → Character poses** içe aktarılan model
örneğinin mevcut yüz ve yerel eklem kontrollerini yakalar. **Pose
library** içinde bir ad verip **Save named pose** seç. Klip açıkken
**Set current pose keys** ile mevcut pozu, **Key saved pose** ile
kütüphanedeki pozu playhead’e yaz. Klip yokken **Apply current pose**
ve **Apply saved pose** taban pozu düzenler. Her işlem bir taslak Undo
adımıdır ve **Apply & return** ile projeye geçer.

`ModelContentInstance.poseLibrary` en fazla 32 pozu, kesin varlık
revizyonuyla birlikte saklar. `jointRotations` ithal kemik kimliklerine
atanan yerel birim quaternion farklarıdır. Eski Euler konumu, açısı ve
çok turlu anahtarları kendi biçiminde kalır. Yeni quaternion farkı,
örneklenen yerel TRS’den sonra ve yüz, IK ve skin değerlendirmesinden
önce eklenir. Native klip, kayıtlı IK veya yüz bağı tarafından yazılan
kemik rotasyonuna quaternion farkı atanamaz. Bir eklemin ofsetini
temizlemek için önce kliplerdeki poz key’lerini sil, ardından **Clear
joint offset** seç.

Özel klip kaynağının v3 biçimi, mevcut Timeline key kimliği, yerel
milisaniye süreleri ve easing davranışıyla çalışır. Bir eklem ofseti
Dope Sheet’te tek quaternion key’idir. q/−q aynı yönelimdir ve
interpolasyon kısa yayı kullanır. Bağlı yüz değerleri skaler kalır ve
Curve Editor’da ayrı düzenlenir. `.L` ve `.R` yüz rol sonekleri A4
taşınabilir kaynak anahtarları olarak korunur.

**Motion → Crossfade** altında hedef klip ve örtüşme süresi seçilir.
Her iki klip ortak kaynak tabanından örneklenir. Geçiş ilk klibin
sonuna yerleşir. Örtüşme iki klibin süresinden kısa olanıyla sınırlıdır.
Skalerler karışır, eksik track taban değerine yaklaşır, quaternion kısa
yayla döner ve ayrık değerler ortada değişir. Önizleme tek geçiştir ve
playhead dışında saat taşımaz. Klipler A6 Character Package ile taşınır.
Game içinde crossfade v0.8.0 A7’de bağlanır.

İlk profil ithal kemik ve A4 yüz kontrollerini yakalar. Yerel Skin
iskeleti kendi FK/corrective taslağını kullanır. Taşınabilir proje,
raster ve mevcut kare GLB çıktısı örneklenen pozu taşır. Web Player
Scene yayınlanmış Player sürümlerinde yeni poz kanallarını reddeder.

## 16. A6 Character Package

**Animation → Motion → Inspector → Character Package** içinde seçili
ithal karakterin **Duplicate character** komutu bir taslak Undo
adımı oluşturur. Başlangıç yerleşimi korunur. Rig, poz kütüphanesi,
klip key’leri, Wire Parameters ve Texture Set atamaları kopyalanır.
Kopya yeni instance, key, kontrol ve Texture Set kimlikleri alır.
glTF ve proje görseli varlıkları aynı depolama girdilerini paylaşır.

**Export Character Package** için 24, 30 veya 60 örnek/s seç ve dosyayı
kaydet. **Open Character Package** yerel dosyanın biçimini, gömülü
bağımlılıklarını, glTF SHA-256 revizyonunu, kemik/morph düzenini ve
örnek aralıklarını doğrular. **Save editable 3D scene** sıradan
Chorono sahne JSON’u üretir. File menüsündeki **Open Scene JSON** ile
düzenlenebilir kaynak tekrar açılır. Gömülü olmayan varlık için dışa
aktarım tanı döndürür. Açma işlemi sahneyi değiştirmez.

`chorono-character` v1 dosyası bir 3D sahne, gömülü karakter ve
Texture Set varlıkları ile `chorono-local-trs-morph-v1` profilini
taşır. Paketlenen karakterin kök yerleşimini oynatma sahibi belirler.
Yazılmış klipler ayrı bake edilir. Klip olmayan kaynakta etkin native
oynatma aralığı veya mevcut sabit poz paketlenir. Bake, gerçek glTF
düğümlerinin yerel translation, birim quaternion, scale, visibility ve
mesh-local morph ağırlıklarını iki uç dahil eşit aralıkla örnekler.
Klip kaynakları ve rig ayarları düzenlenebilir sahne kısmında korunur.
Kamera, malzeme animasyonu ve instance hareketi çözülmüş eklem
profiline dahil değildir. glTF’nin özgün yerel düğüm animasyonu korunur.

İş, mevcut çerçeve değerlendirmesi ve `ModelPose` çözücülerini kullanır.
Açma doğrulamasından sonra `sampleBakedCharacter` mutlak yerel
milisaniyeden tek kare üretir. `ModelPose.sampleBaked` ve Three 3D
çizim adapter’ı kareyi doğrudan skinning’e verir. Native klip,
eklem ofseti, Face Rig ve canlı IK bu kareye ikinci kez uygulanmaz.
Quaternionlar kısa yayda, diğer sürekli kanallar doğrusal örneklenir.
Görünürlük önceki örneği tutar. Hedef çalışma alanı v0.8.0 A7’de Game
Play/Stop yaşam döngüsüne bağlanır.

Oturum yalnızca bir çıktı işlemi ve bir açık paket kiralaması taşır.
Bake sekiz karede bir olay döngüsüne döner, iptali işler ve klon pozu
bırakır. Değişen kaynak revizyonu eski dosyanın indirilmesini engeller.
V1 sınırı 32 MiB dosya ve 350.000 sayısal örnek bileşenidir. Yoğun bake
tamponları düzenlenebilir sahneye ve Undo’ya girmez.
