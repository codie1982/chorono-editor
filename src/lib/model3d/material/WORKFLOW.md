# Chorono 3D materyal çalışma kılavuzu

Bu kılavuz, *3ds Max Material Editor Teknik Sözleşme ve UI Tasarımı v1* belgesinin 53 sayfasını Chorono'nun Modeling, Material, UV, Texture ve Export akışlarına uyarlar. Sayfa numaraları PDF sırasını gösterir. **Mevcut** ifadesi editörde kullanılabilen davranışı, **plan** ifadesi sonraki uygulama sözleşmesini gösterir. PDF'deki ürün davranışlarını Autodesk yardımıyla, alışveriş biçimini glTF belirtimiyle karşılaştırdık.

## Referansı nerede kullanıyoruz

| PDF | Chorono kararı |
| --- | --- |
| §1–4 · s. 3–10 | Dosya, doku örneklemesi, materyal ve geometri bağını ayrı tut. Slate'teki kaynak kütüphanesi, grafik ve parametre ayrımını Chorono'nun dock düzenine uyarla. |
| §5–7 · s. 11–17 | Port kimliği ve veri tipi kararlı olsun. Bağlantı işlemi tip, yön, giriş sayısı ve döngü doğrulamasından sonra tek Undo adımı olarak işlensin. Parametre değeri, animasyon ve bağlı map'in etkinliği ayrı yönetilsin. |
| §8–9 · s. 18–23 | Renk karışımı, dokuda alfa kompoziti, tam yüzey karışımı ve kaplama ayrı operatörler. Eski doğrusal PBR katmanları Base Material'dan düzenlenebilir kalsın. |
| §10 · s. 24–26 | Yüzün slot anahtarı mesh'e, slotun hangi materyali kullandığı nesne örneğine ait. Kaynak materyal adı gösterilir, kimlikler ad veya listede bulunduğu sıra üzerinden çözülmez. |
| §11–12 · s. 27–32 | Modeldeki seçimden grafiğe tek adım, kullanım kapsamı görünür ve kart ayarları grafiğe yakın. Node Library ile sahnede kullanılan materyal listesi ayrı görevleri karşılar. |
| §13–16 · s. 33–42 | Görsel dosya, renk rolü, UV seti, sampler, normal/height ve çıktı yeteneği ayrı. Geçici önizleme sonuçları kaynak revizyonuna ve renderer profiline bağlı. |
| §17–21 · s. 43–53 | Boyalı metal kapı, kol ve cam ile modeli uçtan uca doğrula. Ardından UV/packed-channel, miks, paylaşım, Undo ve dosya çevrimi arızalarını kapsayan küçük doğrulama sahneleri kullan. |

3ds Max'te Multi/Sub-Object tablosunda satır sırası ile yüzün Material ID'si bağımsızdır. Kaynak adaptörü yalnızca veriyle kanıtlanan kimlikleri saklar. Seyrek MAXScript `materialIDList` değerleri sıralanarak yeniden numaralandırılmaz. glTF primitive'inin `material` indeksi yalnızca o glTF içindeki materyal adresidir. [Autodesk Multi/Sub-Object](https://help.autodesk.com/cloudhelp/2022/ENU/3DSMax-Lighting-Shading/files/GUID-D968CDD9-4C5D-489D-A311-ED7486FCD4AA.htm), [MAXScript MultiMaterial](https://help.autodesk.com/cloudhelp/2026/ENU/MAXScript-Help/files/3ds-Max-Objects-and-Interfaces/Material-MAXWrapper/Material-Types/GUID-7ECB1E85-6199-4143-BEDA-3B26DD35E0C3.html), [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

3ds Max 2026'nın yeni sahne materyali OpenPBR'dır. Chorono'nun ilk profili mevcut metalik–pürüzlülük PBR, specular intensity ve desteklenen alfa/doku kontrollerini korur. OpenPBR'daki Base, Specular, Transmission, Subsurface ve Coat gibi gruplar sonraki taşıyıcılar için bir sözlük sağlar. Her ileri parametre, hedef renderer'da sonuç ürettiği ve dosya aktarım sınırı belgelendiği aşamada açılır. [Autodesk OpenPBR varsayılanı](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-What-s-New/files/GUID-450AF743-2E88-4E4B-83EF-5D31A614067A.htm), [ASWF OpenPBR Surface](https://academysoftwarefoundation.github.io/OpenPBR/)

## Kaynak sınırları ve sahiplik

| Sorumluluk | Mevcut | Planlanan sözleşme |
| --- | --- | --- |
| Model geometrisi | Yerel primitive'in isteğe bağlı `faceSlots` tablosu kararlı `fN` kimliğini yerel slota eşler. Atanmayan yüzler nesnenin taban yüzeyini kullanır. İçe aktarılan mesh primitive'leri kaynak slotlarını korur. | Serbest düzenlenebilir mesh kaynaklarında yüz kimliği ve topoloji işlemleri boyunca aktarım. |
| Nesne ve materyal bağı | glTF model örneği `materials[mId]` değerlerini ve isteğe bağlı `materialBindings[nodeId][slotId]` bağını taşır. Aynı mesh'i kullanan parçalar aynı ya da farklı materyal kimliklerine bağlanabilir. | Sahne genelindeki varlık ve revizyon kapsamlarını genişletme. |
| Materyal | Yerel PBR/ithal PBR override, isteğe bağlı `graph` v1/v2 ve eski `stack`. | Kararlı kimlikli materyal varlığı, profil ve grafik sürümüyle saklanır. Slot seçimi, aktif port, pan ve zoom editör oturumuna aittir. |
| Doku bağlantısı | Mevcut gömülü doku slotları, kaynak revizyonuna göre indekslenir. Doku örneklemesi glTF'deki UV/sampler davranışını kullanır. | Dosya varlığı, örnekleyici ve kullanım rolü ayrı. Bir görseli farklı slotlara farklı UV/kanal ile bağlamak görseli çoğaltmaz. |
| GPU ve dışa aktarım | Kaynak PBR, graph v1 değerleri ve graph v2 doku sonucunu viewport ile GLB kullanır. | Değerlendirme girdileri için kaynak revizyonu, zaman, renderer profili ve bağlı görsel revizyonları cache anahtarına girer. Sadece kartı taşımak sonuçları geçersiz kılmaz. |

`modelInventory` kaynak adlarını ve kimliklerini çözer. `indexModelMaterialSlots`, adsız mesh primitive'lerini en yakın seçilebilir düğüme bağlar. `p0`, `p1` gibi slot kimlikleri o düğüm ve glTF revizyonu içinde kararlıdır. `importedMaterialBindings` atama komutunu ve etkin kimliği çözer, `ModelPoseMaterials` aynı bağı viewport ve GLB için örnekler. `modelMaterialTarget` aktif materyal verisini ve draft komut yolunu çözer. `materialGraph` link doğrulamasını, `evaluateMaterialGraph` yüzey değerlerini, `pbrSurface` uygulamayı sahiplenir. Kullanım listesi kaynak geometrinin slotları ve mevcut bağlardan türetilir.

Yeni kaynak biçimi eklenirken yerel primitive'in Surface kaydı, bağlı ve dokulu glTF override'ları, eski stack ve graph v1 alanları örneklerle korunur. İçe aktarılan kaynak kimlikleri revizyona bağlı kalır. Kaynağın değiştirilmesi eşlenemeyen bağları görünür tanıya dönüştürür. Silinen slot için yeniden bağlama veya tanılı yüzey gerekir. Aralık dışındaki kaynak ID başka slotla otomatik eşlenmez. Kullanılabilirliği bilinmeyen düğümlerin ham verisini saklama ve görünür kılma ayrı sürüm işidir. Graph v1 bilmediği düğüm tipini reddeder.

Aşağıdaki örnek gelecekteki kimlik akışını gösterir. Yerel primitive için varsayılan Surface slotuna, alınan glTF için her primitive'in özgün atamasına karşılık gelen kararlı slot üretilir. Kaynak mesh+primitive ve varsa gerçek kaynak yüz ID'si köken bilgisi olarak saklanabilir. Slot anahtarı, gelecekteki UV seti ID'si ve renderer efekt/AOV kanalı birbirine dönüştürülmez.

```text
Door mesh
  panel faces  → slot.paint
  handle faces → slot.handle
  window faces → slot.glass

Door A and Door B bindings
  slot.paint  → material.terracotta
  slot.handle → material.brushedMetal
  slot.glass  → material.windowGlass

After Make Unique on Door B → slot.paint
  Door B → slot.paint → material.terracottaB
```

Kaynak sürümüyle birlikte kayıt, bağlantı doğrulaması ve migration testleri veri biçimleriyle aynı değişiklikte gelir. Var olan PBR alanları ve geçerli grafik orijinal görünümlerini korur. Yeni varlıklar, slot bağları ve gerekli referanslar tek işlemde doğrulanır. Sahnede başka bir komut kaydı değiştirmişse eskimiş düzenleme güncel kaynağa tekrar çözülür veya reddedilir. Kullanım indeksi ve shader önizleme cache'i açılışta yeniden türetilir.

## Model üstünde kullanılan yollar

**Mevcut GLB akışı.** 3D Modeling'de [kapı modelini](../../../../examples/3d/chorono-door-material-study.glb) **Open GLB / glTF** ile aç. Scene Explorer'da **Door A** öğesini seçip **Edit material** ile Material'a geç. **Material Slots** panelinde *Terracotta paint*, *Brushed metal handle* ve *Window glass* kaynak adlarıyla görünür. Boyanın kullanım listesinden Door B'ye geç. Material Output ayarlarındaki renk değişikliği iki kapının da boyasına ulaşır. Metal ve cam kendi slotlarını kullanır. **Apply & return** taslağı projeye işler. **Cancel** taslağı bırakır. Kompakt yerleşimde kullanım listesi **Material Slots**, viewport ve grafik birlikte **Viewport & Editor** sekmesinden açılır.

Door B'de boya slotunu seç. **Existing material** ile bu model örneğinden bir yüzey bağla, **New material** ile varsayılan PBR oluştur veya **Make Unique** ile mevcut yüzey ve graph'ı kopyala. Make Unique sonrasında yalnız Door B'nin boya slotu yeni kimliği kullanır. Sonraki renk değişikliği Door A'ya geçmez. Ortak doku kaynakları aynı glTF revizyonundan okunur.

**Mevcut yerel model akışı.** Modeling'de Box ekle ve **Edit material** ile Surface grafiğine geç. Node Library'den iki Color ve bir Mix Color oluştur. Color çıkışlarını Mix Color'ın iki girişine, Mix Color çıkışını Material Output'un Base Color girişine bağla. Geniş düzende Node Library'den bırakma konumu, kompakt görünümde sağ tık konumu yeni kartın başlangıcıdır. Grafikte pan ve zoom ile bir sonraki bağlantıya geç.

**Yerel primitive'de yüz ataması.** Modeling'de **Edit Mesh → Face** modunda bir veya birden çok yüz seç. Inspector'daki **Assign face material** ile aynı sahnedeki bir PBR varlığını seç veya **New face material** ile bir varlık oluştur ve seçili yüzlere bağla. **Object surface**, bu yüzleri nesnenin taban slotuna döndürür. **Edit material** ile atanan slotun grafiğine geçip rengini düzenle. Yüz atamasında seçili yüzler ve köşe UV'leri yerinde kalır. İçe aktarılan GLB için düzenleme sınırı model düğümü ve primitive slotudur.

| Komut | Kullanıcı akışı | Kaynak ve Undo kapsamı |
| --- | --- | --- |
| Nesneye materyal ata | Modeling'de nesneyi seç. Material Slots'tan var olan bir materyali bağla ya da yeni materyal oluştur. İşlemden önce hangi slot değişeceği görünür. | Yalnız o nesnenin slot bağı değişir. Çok slotlu nesnede bütün slotları değiştirmek ayrı, kapsamı açık komuttur. |
| Seçili yüzlere ata | Edit Mesh Face modunda yüzleri seç. Hedef slotu seçebilir, gerekirse yeni slot açabilirsin. Sonuç viewport'ta seçili yüzlerle doğrulanır. | Yüzlerin `slotKey` kaydı değişir. Mesh başka nesneler tarafından kullanılıyorsa kapsam açıkça **Edit shared mesh** veya **Make mesh unique** olur. Slot ekleme ve yüz ataması tek Undo. |
| Modelden materyal al | Viewport'tan bir yüz/slot seç, grafiği aç veya seçili hedef slotuna bağla. Kullanım listesinden aynı materyali kullanan nesnelere git. | Al ve görüntüle seçim işlemidir. Bağla hedef slotu değiştirir. |
| Paylaşılanı düzenle | Material Graph'ta materyal adının yanında kapsamı ve kullanan nesneleri gör. | Aynı varlık kimliğini kullanan bağlar yeni yüzeyi görür. |
| Make Unique | Door B'nin yalnızca boya slotunda **Make Unique** seç, ardından renk düzenle. | Yeni materyal kimliği, kopyalanan kaynak graph ve seçilen slotun tek yeniden bağı aynı Undo işleminde. Ortak görsel dosyaları kimliklerini korur. |
| Make Node Unique / Make Branch Unique | İleride paylaşılan grafik alt dallarında kopya kapsamını seç. | Grafiğin alt yapısı değişir. Materyali ya da mesh'i çoğaltmak ayrı komut. |
| Kullanım kapsamını göster | Material Slots'tan bu materyalin gerçek kullanıcılarını gör. Gelecekte sahne geneli için örnek, nesne ve slot kapsamı belirtilir. | Gezinti kaynak veriyi değiştirmez. |

Extrude gibi yeni yüz üreten araçta kapak ve yan ataması önceden belirlenir. Subdivision çocuk yüzleri ebeveyn slotunu alır. Boolean yüz kaynağı izlenebiliyorsa atama korunur. Remesh veya belirsiz Boolean değişiminde kayıp ve eşleme raporlanır. Takip eden materyal aşaması topoloji aracının bu sözleşmesini tüketir.

## Graph, Texture ve önizleme

- **Yerleşim.** Viewport solda, Material Graph sağda ve ayırıcı boyutlandırılabilir. Geniş görünümde Material Slots ve Node Library yan dock'lardadır. Kompakt görünümde aynı viewport/graph çifti ve erişilebilir panel sekmeleri kullanılır. Kart önizlemeleri ve seçili kartın ayarları grafiğe aittir. Ayrı Stack ekranı açılmaz. İleride pinlenen kart ayarı, viewport'ta nesne seçimi değişse de kendi bağlamını gösterir. [Autodesk Slate bileşenleri](https://help.autodesk.com/cloudhelp/2022/ENU/3DSMax-Lighting-Shading/files/GUID-7B51EF9F-E660-4C10-886C-6F6ADE9E8F56.htm)
- **Kart ve portlar.** Graph v1'de Base Material ve Material birden fazla yüzey değeri verir. Color'ın tek renk çıkışı vardır. Mix Color iki renk alır ve bir renk verir. Bir giriş bir bağlantı alır, çıkış birden fazla girişe bağlanabilir. Planlanan genişleme uniform float, lineer renk, ham kanal, UV, tangent-space normal, görsel referansı ve yüzey tipi arasında ayrım yapar. Ayrıca bir değerin yüzey boyunca sabit ya da UV başına örneklenmiş olduğu belirtilir. Uyumlu olmayan port için açıklama ve açık dönüştürücü sunulur.
- **Bağlantı düzenleme.** `links` tek kaynaktır. Gelen bağlantı indeksleri türetilir. Node ve port sayısı, kimlikler ve döngüsüzlük doğrulanmadan bağlantı değişmez. Kabloya düğüm ekleme işi iki ucu birlikte doğrular ve tek Undo ile geri döner. Harici alt grafik evresinde belge bağımlılıklarında da aynı döngü kuralı geçerli olur.
- **Parametre.** Kaynak değer, animasyon örneği ve etkin map ayrı görünür. Aşamalı olarak parametreye göre `replace`, `multiply` veya `lerp` sözleşmesi ilan edilir. Bypass bağlı varlığı korur. Normalleştirilmiş değerler için sert sınır 0–1, kullanıcıya gösterilen slider aralığı ayrı olabilir.
- **Mix Color.** Chorono'nun mevcut kuralı lineer sRGB'de `(1−f) × A + f × B`. 0 A, 1 B; saf kırmızı/mavide 0,25 için lineer sonuç `[0.75, 0, 0.25]`. 0,5'in sRGB önizlemesi `#bc00bc`. PDF'nin Max Blend Material beyaz maskesi Materyal 1'i, siyah maskesi Materyal 2'yi gösterir. Max Mix Map siyah maskede Color 1, beyaz maskede Color 2'yi gösterir. Her iki kaynakta sayısal 0 birinci girdi, 100 ikinci girdidir. İleride adaptör maskenin yönünü açıkça eşler ve kaynak renderer'daki küçük testle doğrular. [Autodesk Blend](https://help.autodesk.com/cloudhelp/2025/ENU/MAXScript-Help/files/3ds-Max-Objects-and-Interfaces/Material-MAXWrapper/Material-Types/GUID-C6ADF6CA-FDAE-4882-8C75-B69D1C679E7E.html), [Autodesk Mix Map](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Lighting-Shading/files/GUID-824EF321-B018-45DF-954A-93BDD0A6A696.htm)
- **Texture Composite ve Surface Mix.** Katmanlı görüntülerde lineer RGB ve alfa üzerinden source-over profili kullanılır. Üst kırmızı alfa 0,5 ve alt mavi alfa 0,5 için sonuç alfa 0,75, straight RGB `[2/3, 0, 1/3]`. Surface Mix iki yüzey fonksiyonunu renderer'ın desteklediği şekilde birleştirir. Coat, taban ve üst katman arasındaki fiziksel etkileşim için ayrı özellik. Malzeme preset'i varsayılan kaynak değerlerini kurar. Bu operatörlerin kontrolleri destek geldikçe kendi kartlarında görünür. İsteğe bağlı sıralı katman kontrolü, yönetilen tek düğümün ayarlarında açılabilir. Serbest grafiğin dalları ve bağlantıları olduğu gibi saklanır. Modeling'deki Modifier Stack ise geometri girdisini ve çıktı yüzlerini yönetir.
- **Doku ve UV.** Görsel kaynak kimliği, içerik revizyonu ve dosya bilgisi varlıkta. Örnekleme UV seti, offset/rotation/scale, sarma, filtre ve kanal seçimini taşır. Vektör dönüşümü pivot çevresinde `p + R S (uv−p) + t` olarak tanımlanır ve alışveriş biçimindeki birebir eşlenebilirliği ayrıca doğrulanır. Base Color ve Emissive renk olarak örneklenir. Normal, AO, roughness ve metallic veri olarak okunur. Bir glTF ORM görselinde AO R, roughness G ve metallic B'dir. Eksik UV seti geri bildirim verir. Mirrored UV'lerde tangent yönü korunur.
- **Cam ve kabartı.** Opaque/mask/blend yüzey opaklığı, transmission ışık geçirimi, thickness optik kalınlık/mesafe girdisidir. Kapı GLB'sindeki cam kaynak transmission/volume uzantılarını taşır. İleri cam kontrolleri için renderer ve çıktı desteği planlanır. Normal ve bump aydınlatma girdileri, displacement geometri davranışıdır.
- **Önizleme.** Nesne viewport'u seçim ve bağlama bağlamını gösterir. Malzeme kartı için sabit ışık, pozlama, kamera ve örnek küre/küp profili sonraki dilimde tanımlanır. Eski async sonuç kaynak revizyonu değişince atılır. Eksik dosya, UV, tanınmayan düğüm ve renderer yeteneği ilgili kartta ve çıktı raporunda görünür. Taşınabilir proje kaynak grafiğini taşır. GLB desteklenen değerlendirilmiş faktör, doku ve uzantıları yazar.

## Uygulama sırası · 3D4/Q2 ve G3D2

| Sıra | Teslim | Bağımlılık ve kabul |
| --- | --- | --- |
| 1 · Mevcut | Modeling → Edit material, kaynak adları, slot ve gerçek kullanıcı listesi, orijinal iki kapılı GLB. | Çok primitive'li bir glTF nesnesinde üç slot, iki paylaşan kapı ve her iki dock boyutu. |
| 2 · Mevcut glTF akışı | Kararlı materyal varlığı, nesne/primitive slot bağı, atama ve Make Unique. | Mevcut tek yüzey ve glTF revizyonu korunur. Door B'nin boya bağı bağımsız olur. Kaydet/aç ve Undo/Redo aynı kimlikleri korur. |
| 3 · Mevcut yerel primitive akışı | Edit Mesh yüz materyali, sahne içi ortak PBR varlıkları ve primitive slotu. | Box, Sphere, Cylinder, Cone ve Plane. Paylaşılan düzenlenebilir mesh, yüz üreten modifier ve topoloji aktarımı sonraki dilimi izler. |
| 4 · Doku zinciri mevcut | Bitmap, UV Transform, Channel Extract, dokulu Mix Color, Composite Color, genel Mask ve Normal Decode. | İki kapı modelinde UV0/UV1, ham kanal, iki maske kaynağı, OpenGL/DirectX normal yönü, kaydet/aç ve GLB doğrulaması. Eksik kaynak ve UV için tanı. |
| 5 · Prosedürel kaynaklar mevcut | Checker ile UV kontrolü, Noise ile lineer renk veya maske. | İki kapıda UV0/UV1 karşılaştırması, Noise → Mask, proje kaydı ve gömülü GLB piksel kontrolü. |
| 6 · Hazır ayarlar mevcut | Mat Boya, Boyalı Metal, Parlak Metal, Parlak Plastik, Emissive ve Alpha Cutout. | İki kapıda altı viewport ve GLB kontrolü. Hazır ayar değerleri sonradan düzenlenebilir. |
| 7 · Rapor mevcut | Export'ta GLB ve bake yetenek raporu. | Görünür materyaller, UV, çıktı türü ve engeller gösterilir. Save report ile kare, kaynak revizyonu ve profil JSON olarak kaydedilir. |
| Sonraki 3D dilimleri | Fiziksel Surface Mix/Coat, OpenPBR grupları, Normal/Height türetimleri, gerektikçe UDIM ve sağlayıcı düğümleri. | Her hedef için `native`, `approximate`, `needs bake` veya `unsupported` gösterilir. Başka bir hedefe bake edilecek çıktı seçimi kaynak grafiğini korur. |

G3D2'de önizleme ve GLB mevcut editör yolları üzerinden geliştirilir. 3D alanlarının ardından Render çalışma alanı ve sunucu köprüsü üzerinden `chorono-render` bağlantısı gelir. `.max` ve `.mat` içe aktarımı bu sıra içinde açılmaz. İlk ölçümler mevcut 24 kullanıcı düğümü sınırında yapılır. PDF'deki büyük grafik performans bütçeleri ileri graph profili için ayrıca ölçülür.

**Bitmap zinciri.** İçe aktarılan dokulu GLB/glTF modelini seç ve **Edit material** ile grafiği aç. Node Library'den **Bitmap**, **UV Transform** ve **Channel Extract** ekle. UV çıkışını Bitmap'in UV girişine, Bitmap'in Color Texture çıkışını Material Output'un Base Color Map girişine bağla. Bitmap'in Raw RGBA çıkışını Channel Extract'e, onun tek kanal çıkışını Roughness, Metallic veya Occlusion Map'e bağla. UV girişinin bağlantısı açılırsa Bitmap, gömülü dokunun var olan koordinat ve sampler ayarlarını kullanır.

Bitmap kaynak indeksini modelin glTF revizyonuna bağlı saklar. Aynı görsel renk ve ham veri çıkışlarında kullanılabilir. UV Transform, modelde mevcut UV0–UV3 setlerinden birini ve UV birimlerinde offset/scale/pivot ile derece cinsinden rotasyonu kabul eder. Dönüşüm görsel dosyasını ve modelin UV verisini değiştirmez. Graph v2 doku portlarını ve bağlantılarını, v1 mevcut renk/sayı portlarını saklar. Seçilen RGBA kanalı örneklenen PBR hedefine göre doğrudan kullanılır veya ham gri dokuya işlenir. Farklı UV/sampler isteyen roughness ve metallic bağları GLB raporunda bake gerektirir. [Khronos glTF materyalleri](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#materials), [KHR_texture_transform](https://raw.githubusercontent.com/KhronosGroup/glTF/main/extensions/2.0/Khronos/KHR_texture_transform/README.md)

**Dokulu Mix Color ve Composite Color.** Mix Color'ın v2 Texture 1 ve Texture 2 girişlerine doku bağlanabilir. Boş doku girişleri kendi Color 1 veya Color 2 değerini kullanır. Composite Color, Foreground'u ayarlanabilir opaklıkla Background üzerine yerleştirir. Daha çok katman için Composite çıkışı bir sonraki karta bağlanabilir. Her iki kartın **Color Texture** çıkışı Base Color Map veya Emission Map'e gider. Doku çiftleri aynı piksel boyutuna, UV örneklemesine ve sampler ayarlarına ihtiyaç duyar. Karışım ve source-over alfa, lineer RGB üzerinden hesaplanır ve viewport ile GLB için tek RGBA8 dokuya dönüştürülür. Girdi başına 4 megapiksel ve kaynak bütçesi geçerlidir. Dışa aktarılan doku sonucu taşır, Chorono projesi bağlantılarını korur.

**Mask.** Bitmap Color Texture çıkışını Mask'in Color Texture girişine bağla. Coverage girişine Bitmap Alpha, Channel Extract'in Channel Texture çıkışını veya Noise Texture bağla. Çıkış, kaynak rengin alfasını ham maske değeriyle çarpar. Coverage bağlantısı yoksa Color Texture olduğu gibi geçer. Bitmap maskeleri aynı çözünürlük, UV dönüşümü ve sampler'ı kullanır. Noise kapsaması, UV ve sampler eşleştiğinde renk dokusunun çözünürlüğüne örneklenir. Mask çıkışını Base Color Map'e verdiğinde saydamlığı görmek için PBR materyalinin Alpha mode ayarını Mask veya Blend yap. GLB yüzey kipini, cutoff değerini ve işlenmiş RGBA dokusunu, Chorono projesi kaynak bağlantılarını saklar. [glTF alpha coverage](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#alpha-coverage)

**Normal Decode.** Bir Bitmap'in Raw RGBA çıkışını Normal Decode'a, Tangent Normal çıkışını Material Output'un Normal Map girişine bağla. Bitmap'in UV dönüşümü normal için de kullanılır. OpenGL (+Y) veya DirectX (−Y) yönü ile 0–4 strength seçilebilir. Ham RGB lineer okunur ve aydınlatma için normalize edilir. Viewport seçili UV'den tangent uzayını üretir. Kaynakta tangent varsa, kaynak mesh yerine viewport/GLB'nin sahip olduğu geçici geometri kopyası kullanılır. GLB, DirectX yeşil kanalını OpenGL biçimine çevirip pozitif strength ve UV setini yazar. [glTF normal texture](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#additional-textures)

**Checker ve Noise.** Checker'ın **Color Texture** çıkışını **Base Color Map** girişine bağla. Color A/B ve Tiles U/V, UV karesi başına ızgarayı belirler. UV Transform varsa mevcut UV seti ve dönüşümü kullanılır. Boş UV girişi UV0'ı kullanır. UV setini değiştirerek kesintileri ve ölçek farklılıklarını incele. Noise'ta Seed, Scale ve Octaves desenin dağılımını ve ayrıntısını belirler. **Noise Texture** çıkışını Mask Coverage'a bağla. Checker ve Noise aynı UV Transform'u paylaşabilir. **Color Texture** çıkışı, gri desen renk olarak kullanılacaksa Base Color Map'e gidebilir. Graph ayarlar ve algoritma sürümüyle taşınır. Viewport ve GLB aynı 256 × 256 tekrarlanan karoyu kullanır.

**PBR hazır ayarları.** Material Graph'ta **Material Output** kartını seç. **PBR preset** listesinden seçim yapıp **Apply preset** düğmesini kullan. İşlem taban rengi, PBR faktörleri, emisyon ve alfa ayarlarını tek taslak adımında değiştirir. Materyal kimliği, doku bağlantıları, graph ve katmanlar korunur. Taban faktörleri bağlı graph çıkışlarıyla değişebilir. Alpha Cutout, Base Color dokusunun alfa kanalını 0,55 eşikle örnekler. Aynı materyali paylaşan nesneler değişikliği birlikte görür. Sonraki kaynak düzenlemeleri mevcut PBR alanlarından yapılır.

**GLB ve bake yetenek raporu.** **Export → GLB material report** bölümünde görünür mesh materyalini aç. **Native** satırları mevcut PBR faktörleri ve doğrudan örneklenen dokuları, **Baked on export** satırları üretilen pikselleri, normal kanalı dönüşümünü veya kanal paketlemesini gösterir. **Approximate** satırları kaynak örneklemesinin tam taşınmadığı durumları, **Unsupported** satırları GLB'nin doğrudan karşılamadığı özellikleri gösterir. Graph üzerinden gelen metallic ve roughness haritalarının UV seti, dönüşümü veya sampler'ı farklıysa **Bake required** uyarısı çıkar ve GLB kaydı durur. Aynı UV Transform ve sampler kullanıldığında çıkış açılır. **Save report** ile raporu kare zamanı, import revizyonları ve GLB profiliyle birlikte JSON olarak sakla. Manuel UV bake hedefi ayrı bir geliştirme dilimidir.

| Çıktı hedefi | Kaynak veya değerlendirilen veri | Kabul ölçütü |
| --- | --- | --- |
| Chorono projesi | Düzenlenebilir PBR/graph, model/doku verileri, kimlikler ve yerleşim. | Dosya saklanıp açıldığında aynı slot bağları, grafik ve viewport görünümü. Yükleme sırasında cache yeniden üretilir. |
| Viewport · mevcut | Desteklenen PBR kontrolleri, kaynak dokular ve değerlendirilen color/number graph portları. | Sabit poz ve ışıkla görünür değişiklik, etkilenmesi gereken parçalar ve etkilenmeyen slotlar. |
| GLB · mevcut temel profil | O karede değerlendirilmiş yüzey faktörleri, bağlı dokular ve örneğin `KHR_materials_specular` uzantısı. | Yeniden içe aktarılan yüzey, izin verilen toleransta aynı. İleri graph ve özgün materyal kimlikleri için düzenleme kaynağı olarak Chorono projesi kullanılır. |
| Doku bake · plan | Seçilmiş UV kanalı, çözünürlük, zaman, renk rolü ve renderer profiline göre üretilmiş doku. | Üretim raporunda örnekleme bilgisi ve beklenen kayıplar. Aynı kaynak revizyonu ve ayarlarla yeniden üretilebilir. |

Mesh UV düzenleme, Texture Paint ve bake işleri [UV ve Texture uygulama planında](../uv/WORKFLOW.md) izlenir. Material Graph'ın mevcut UV portları ilk UV tesliminde Checker ve GLB doğrulamasını sağlar.

## Referans kataloğu · 14 materyal ailesi, 27 map/işlem node’u

PDF §3–4'teki ayrıntılı katalog Chorono'nun hedef kapsamını tanımlar. Aile, node, hazır ayar ve Browser kategorisi kendi sayımına sahiptir. Destek, G3D2 çekirdeğinden başlayarak renderer ve veri sözleşmesi doğrulanan dilimlerde açılır.

| Referans grubu | Adet | Katalog |
| --- | --- | --- |
| Materyal ailesi | 14 | OpenPBR Surface, Physical Material, Arnold Standard Surface, Standard Legacy, Blend Material, Composite Material, Multi/Sub-Object, Double Sided, Matte ve Shadow, Toon, Hair, Volume, Emissive Surface, Unlit Surface |
| Kaynak ve prosedürel map | 11 | Bitmap, UDIM Image, Image Sequence, Constant Color, Constant Float, Checker, Noise, Cellular, Gradient, Falloff/Facing, Vertex Color |
| İşleme ve birleştirme node'u | 16 | Mix Color, Mix Float, Composite Color, Mask, RGB Multiply, Color Correction, Output Adjust, Channel Extract, Luminance, Remap, Clamp, Smoothstep, Normal Decode, Bump, Normal Blend, Displacement |
| Browser kategorisi | 13 | Doku kaynakları, Prosedürel desenler, Koordinatlar, Renk işlemleri, Kanal işlemleri, Karışım ve katman, Matematik, Normal ve yükseklik, Yüzey birleştirme, Sahne verisi, Animasyon ve kontrol, Gruplar ve çıkışlar, Renderer uzantıları |

**Tek genel Mask**, 16 işlem node'unun içindedir. 0–1 maske girdisini Bitmap'in seçili kanalından veya alpha'sından, Noise, Gradient ya da uygun başka bir float çıkışından alır. RGBA kapsamını `çıkış alfası = giriş alfası × maske` ile değiştirir. Aynı float çıkış bir Mix faktörüne de bağlanabilir. Eşikleme ve ters çevirme, gerektiğinde açık sayı veya kanal işlemleriyle ifade edilir. UV Transform, koordinat altyapısıdır ve 27 satırlık referans tablosunun dışındadır.

İlk dilimde aynı görsel iki UV setine bağlanır, ham ORM kanalları doğru hedeflere gider, boya ve alfa etiket kontrol edilir. Checker ve Noise desenlerinde ölçek ve seed saklanır. Mat Boya, Boyalı Metal, Parlak Metal, Parlak Plastik, Emissive ve Alpha Cutout, düzenlenebilir PBR hazır ayarlarıdır. GLB'de desteklenen faktörler ve görseller yerel eşlenir. Prosedürel grafiklerin ürettiği doku ve manuel bake gerektiren GLB bağları çıktı raporunda gösterilir. Fiziksel cam, yönlü fırçalı metal, Coat ve ten/SSS sonraki renderer dilimlerinde açılır.

## Doğrulama sahneleri

| Sahne | Beklenen davranış |
| --- | --- |
| Kapı · PDF §17 ve §18 | Gerçek GLB'de Door A ve Door B aynı mesh'i ve üç materyali kullanır. Metal ve cam etiketleri korunur, boya düzenlemesi ortak kaynak kullanımlarında görünür. Door B Make Unique sonrası yalnız B değişir. Mevcut materyale yeniden atama, Undo/Redo ve proje kaydı ile kimlikler doğrulanır. |
| Sert yüzey · PDF §10 ve §18 | Yerel Box'ta bir dörtgenin atanması viewport, Undo/Redo, proje kaydı ve GLB'nin altı indeksli primitive'iyle doğrulanır. Gelecekte kalıcı mesh kaynağında seyrek slot ID'leri, slot kaldırma ve Extrude/Subdivision sonrası yüz aktarımı sınanır. |
| Etiket/ORM · PDF §13 ve §18 | İki kapıda UV1 doku zinciri ve ham renk kanalı GLB'de doğrulanır. Mask testinde Bitmap alpha ve çıkarılmış kırmızı ayrı desenler üretir. GLB'nin alfa ve normal texelleri okunur, UV1 ve normal strength denetlenir. |
| Kart örneği · PDF §8/9 ve §18 | Mevcut iki uniform Color kartı 0,5'te `#bc00bc` üretir. İleri testlerde fotoğraf alfa bileşimi, Blend yön eşlemesi, birden çok port ve maskenin kanal seçimi doğrulanır. |
| Cam · PDF §14 ve §18 | Açık, kesikli ve blend alfa örnekleri temel profilde doğrulanır. Transmission ile kalınlığın etkisi ilgili ileri renderer ve çıktı profili açıldığında ayrı örnekle ölçülür. |

Kapı kaynağı yaklaşık 2,05 m boyunda, Y-up ve +Z yönüne bakar. Harici dosyası yoktur. [Örnek kullanım ve yeniden üretim](../../../../examples/3d/README.md)

## Layer Stack Output

Düğümün altı tipli çıkışı, materyali kullanan her yüzey atamasının kendi
Texture Set kaynağını örnekler. Bir çıkışı karşılık gelen PBR girişine
bağla. Tek materyal kaynağı birden fazla Texture Set ile çalışabilir.
Texture Set'in aktif UV kanalı bu örnek için kullanılır. GLB, geçerli
bileşimden oluşturulan doku ve varsa UDIM atlas dönüşümünü içerir.
Düzenlenebilir katman kaydı ve çözünürlük profili UV iş akışında açıklanır.
[UV ve Texture çalışma akışı](../uv/WORKFLOW.md#p3-beşinci-teslim--layer-stack-output-ve-sahne-materyali)

## 0.6.3 · Output ve CPU Toon

`PbrSurfaceOptions.toon` isteğe bağlıdır. Eski GLB'deki KHR_materials_unlit okunurken renk dokusu ve ışık almayan yüzey korunur. Material Output üzerinden aile seçilince poz örneğinin materyal türü yeniden çözülür. Sahne ışığını, UV kanalını ve PBR alanlarını değiştirmeden Cartoon Film seçilebilir. Toon ve CPU PNG ile render alın. Mevcut maskeler ve grafik bağlantıları korunur. Render Settings tek mesh seçiminde slotu, kaynak ailesini ve uygulanan görünümü ayrı gösterir. Edit Material Output seçili slotun grafiğini açar. Daha önce katalogdan sabitlenmiş başka bir yüzeye veya geçmiş bir işin kopyasına yazmaz. Web servisi özel Desktop CPU rampasını almaz. Bu işlem iki farklı fiziksel shader'ı maske ile karıştırmaz.

`applyPbrSurface` yerel GLB aktarımında materyal extras alanına statik durakları oluşturan ayarları yazar. `packages/desktop/render/toonMaterials.cjs` geçici karedeki GLB SHA-256 özeti, kök, düğüm ve primitive işaretçileriyle Render occurrence kimliklerini kurar. Paket oluşturucu görüntüleri doğrular ve son işin özetini hesaplar. Kaynak proje ve dış Render deposu bu işlemden etkilenmez. Motor sürümü değişirse occurrence ve source-record sözleşmelerini yeniden sınayın. Standart GLB görüntüleyicisi dinamik bant ve konturları yorumlamaz.

Teknik El Kitabı §11 ve §19.4 uyarınca CPU, ana ışık örneğini bantlar ve sonra ışık katkılarını toplar. Cel eşik değeri üst banda dahildir. Renkler sRGB'den doğrusal ışığa çevrilir. Cartoon Film iki bant, 0,37 eşik, 0 yumuşaklık, sıfır rim ve parlama, 1 çıktı pikseli kontur kullanır. CPU özel yüzey bağları gömülü PNG/JPEG ve UV0/1 ile sınırlıdır. Yerel WebGL2 Linear v5, aynı slotları Composite görünümünde işler. Player ve canlı görünümün PBR gösterimi teslim karesi yerine kullanılamaz.

## MAT63 · CPU Toon bölge ve tanı

Material Output → Cartoon Film ile başlayın. 2–5 bant için threshold
ilk sınır, stops ise ondan büyük ve 1'den küçük sıralı ek sınırlardır.
Her ana ışık örneği ayrı bantlanır. Örneğin eşik 0,37 iken 0,2 ve 0,6
eşit ağırlıkla 0,5 üretir. Key light ve Fill lights 0–4 çarpandır.
Gölge seçenekleri sahne izinlerini daraltır. Işık ve kamera sahibini
değiştirmez. CPU render view seçimi kaydedilir ve çıktıya yansır. Base,
Normal (dünya normali), Lighting (beyaz yüzey), Contour veya Mask ile
incelemeden sonra Composite seçin.

Add painted region üzerinde sol üst başlangıçlı GLB UV0 koordinatında
en çok 256 daireyi sıralı boyayın. Son iz kazanır. İsteğe bağlı Occlusion
kırmızı kanalı doğrusal başlangıç maskesidir. Harita bağlı olmalıdır.
Bu yolu doğrudan doku veya grafikte Texture Set üzerinden besleyin.
Sıfır ilk, bir ikinci görünümü seçer. Ara değerler gölgelendirilmiş iki
doğrusal rengi karıştırır. İkinci görünüm ayrı iki bant ve çizgi katkısı
taşır. 1–8 sabit sRGB palet girdisi doğrusal RGB uzaklığıyla seçilir,
eşitlikte ilk renk kazanır. Amount sıfırsa renk indirgenmez. Protect
göz ve kaş gibi bölgeleri geri alır. Otomatik ten sınıflandırması yoktur.

| Hedef | Davranış |
| --- | --- |
| Proje / MCP / QuickJS | Slot kimliği, sürüm ve grafiği saklar. Statik ayar, tek Undo. Timeline, FX, Wire ve durum eylemlerinde yeni kanal yok. |
| Desktop CPU Toon | UV0/1, doğru sRGB ve ham veri ayrımı, normal yönü GLB yakalamada bir kez, rampa, maske, tanı ve palet. |
| Desktop WebGL2 Linear v5 | Composite için UV0 yüz gölgesi, ana ve dolgu kazançları, gölge izinleri, rampa, palet ve kontur. Gölge izni model ile slotun ikisinde de açık olmalıdır. |
| Modelleme, diğer WebGL2 profilleri ve haricî servis | GLB görünümü ve seçilen profil. Tanı görünümleri ve Diffuse GI için yerel CPU seçin. |
| Standart GLB / Player | PBR veya Unlit. Chorono extras rampa ve maskeyi taşır. Sabit renk UV bake ister. Dinamik ışık ve kontur kayıpsız aktarılamaz. |
| İleri yüzey | Height için texel ölçeği ve tangent yönü gerekir. Fiziksel Surface Mix, Coat, Transmission ve Subsurface profil desteği yoktur. |

3D Teknik v1 §11 s.47–49 ve §19.4 s.77, 11.05 ve 19.01. CPU paketi
`toonMaterials.cjs` üzerinden doğrulanmış slot ayarlarını iletir. Çıktı
pikselindeki bölgesel kontur için GPU Linear v5 kayan noktalı çoklu hedef kullanır. Yarı saydam yüzeyler ve bir mesh üzerinde farklı gölge izinleri için CPU seçin. `scripts/qa/v063-e5.mjs` geçici
bir projede aynı kamera ve zamanda altı görünümü doğrular.

### Yüz gölgesi ve kontur profili

Material Output → Cel Toon → Face Shadow SDF bölümünde önce kare maske
çözünürlüğünü seçin. Rijit yüz için `@surface`, rig için aynı instance
içindeki baş düğümünün kalıcı kimliğini girin. `@key` tek bir yönlü ana
ışığa bağlanır. Şablon tek bir önden UV adası içindir. Üretim maskesinde
saç ve kıyafetleri yüz alanından çıkarın. Göz ve dudakları koruma alanında
beyaz yapın. Yön maskelerindeki beyaz aydınlık bölgedir. PNG yüklenirken
kırmızı ve alfa kanallarının ikisi de en az 128 olmalıdır. Eşleşmeyen
boyutlar ve geçersiz yön dizileri uygulanmaz. Apply masks değişikliği
materyal komutuna verir. Cancel düzenleme kopyasını bırakır.

`toonFace.ts` maskeleri UV0 üst sol başlangıçlı, satır sıralı ve bayt
sırasından bağımsız saklar. Dört piksel bir hex basamağına soldan sağa
yazılır. İlk pikselin ağırlığı 8'dir. `captureBindings.cjs` her pozda
baş kimliğini o instance'ın GLB düğümüne çözer. `toonMaterials.cjs`
bu bağı renklerle birlikte motora taşır. Yakın iki yönün işaretli
uzaklıkları kareye özgüdür. Sahne ve Undo yalnızca kaynak maskeleri taşır.
Özellik, bağımsız Image belgesine canlı bağlantı oluşturmaz.

Baş ve ışık animasyonu mevcut pozlardan gelir. Maske, açı tablosu, motor,
GI ve geçmiş ayarları statiktir. Timeline, FX kanalı, Wire, State Machine
ve Player bunlara yazmaz. Sayı kutusundaki hesaplama tek seferliktir.
Inspector ile aynı doğrulama MCP ve QuickJS'de geçerlidir.
[Örnekler](../../../../skills/chorono/references/media-and-output.md#directional-face-shadows-temporal-ink-and-indirect-light).
WebGL2 Geometry v4 derinlik ve geometrik normal konturunu kullanır.
CPU yüz gölgesini, boyanmış bölgeleri ve tanı görünümünü bu profilde
kullanmayın. GLB veya Player tesliminde görünümü korumak için render
dizisi alın.
