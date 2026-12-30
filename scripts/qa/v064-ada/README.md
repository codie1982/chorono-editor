# Ada · 64-02–12

Bu araçlar yalnız doğrulanmış Ada-Toon kaynağından bağımsız bir yüz çalışma kopyası üretir. Yeni varlık, GLB baytları ve özet ayrı tutulur. Modeli yüz rig'ine hazırlamak için giriş dosyaları yeniden kaydedilmez. Genel bir içe aktarma komutu, yeni bir sahne biçimi veya yeni bir MCP aracı eklenmedi.

## Üretim ve kontrol

Depo kökünde çalıştır. `FILM` özgün `Ada-Toon.glb` ile `Ada-Toon-3D.chorono.json` dosyalarını içeren klasör, `OUT` yeni kopya klasörüdür. Test ve görsel klasörlerinin de yeni olması gerekir. Kaynağın veya projenin SHA-256 değeri değiştiğinde durur. Yeni yüzde noktaları yeniden ölçmeden özeti değiştirme.

```sh
mkdir -p build artifacts
node scripts/qa/v064-ada/prepare.mjs "$FILM" "$OUT"
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 --python scripts/qa/v064-ada/blender.py -- "$OUT"
node scripts/qa/v064-ada/visual.mjs "$OUT" "$OUT/visual" --movie
node scripts/qa/v064-ada/desktop.mjs "$OUT" "$OUT/film-check"
node scripts/qa/v064-ada/desktop.mjs "$OUT" "$OUT/actor-check" --actor
```

- Blender 5.3, komut satırı dönüştürmesi ve bağımsız yeniden açılış içindir. Kopya Rest Position ile açılır. Pose Position'a geçince gövde klibi örneklenir. Üç uç kemiğin gösterim boyu ve koleksiyonu düzenlenir. Doku paketlenir. Blender eksenleri Y yukarı olan glTF'den Z yukarıya döner. Düzenlenen Blender dosyasını GLB'ye geri aktarmak düğüm kimliklerini değiştirebilir. Kaydedilmiş yüz bağlarını farklı revizyona taşımadan önce yeniden denetle.
- Görsel deney Playwright Chromium, WebGL ve video için FFmpeg kullanır. Gerçek glTF yüklenir. Her karede üç eklemin başlangıç dönüşü yüklenir, mevcut `applyModelFace` çalışır, GPU skin uygular. Teknik görünümün ortografik kamerası film kamerasından ayrıdır. Yüzey renkleri yeni ağırlıklardan, numaralar kemiklerin dünya konumlarının izdüşümünden gelir.
- Masaüstü kontrolleri derlenmiş MCP sunucusu ile paketli macOS uygulamasını bekler. `CHORONO_DESKTOP_OUTPUT_ROOT` altında `mac-arm64/Chorono Editor.app` bulunmalıdır. Testler geçici profil ve yerel bağlantı kullanır. Tam filmde kaydedilen JSON, model ve nötr görünüm karşılaştırılır. İkinci koşuda test kopyasından yalnızca diğer katmanlar, medya ve izleri çıkarılır. Bu sayede her kaynak okumasında film aktarılmaz. 750 ms'de çene ve bakış ayrı denenir. Edit → Undo sonrası hem kontrol değeri hem görüntü aynı olmalıdır.
- Ürün içindeki Face Rig ile üç kanal, mevcut Desktop MCP üzerinden `get_model3d_character` ve `edit_model3d_character`, QuickJS üzerinden `scene.model.character` ve `scene.model.editCharacter` kullanılır. 64-01 bulunan sürümde `inspect_model3d_face` de kullanılabilir. Yeni Wire, FX, State Machine veya Player alanı tanımlanmadı. Temel runtime dışa aktarımı kutulu 3D için `UNSUPPORTED_3D` bildirir.

## Kalibrasyon ve sınırlar

[3D Teknik El Kitabı](../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=62) s.7–8, 62–65, §15.1–15.5 ve [Model Edit ve Modifier](../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=22) s.12, 22, 24, M36/M46. Denklem 15.01–05, 15.09. Konumlar mesh bağlama uzayında metre. X pozitif Ada'nın solu, Y yukarı, Z yüzün önü. Ön yüz üçgenlerinin UV'lerindeki göz beyazı ve ağız çizgisi ile baş kesiti ölçüldü. İki gözün gözlemlenen yatay aralığı yaklaşık −104…−39 ve +37…+103 mm. Ağız çizgisi y ≈ 0,90 m. Çene menteşesi ve iki göz merkezi yaklaşık çalışma noktalarıdır. Hareket sınırları mevcut çizilmiş göz ve ağız için seçildi.

- `readModelDocument`, `stream` ve `encodeDerived` var olan GLB okuyucusunu ve yazıcısını kullanır. Mesh 0, primitive 0, malzeme 0, n66 ve eski eklemler korunur. Baş n2'nin üç yeni çocuğu n68–n70, skin sırası 66–68. Özgün ters bağlama matrisleri korunur. Yeni yerel bağlama matrisi L için B_yeni = inverse(L) B_baş. Nötr durumda J_baş L B_yeni = J_baş B_baş. Klip pozu bağlama pozu sayılmaz.
- Ada'nın 20.616 kayıt ve 26.000 üçgeni ek Loop Skin sınırını aşar. Bu kopyada mevcut glTF skin genişletilir. Kapasite sınırları, topoloji ve malzeme değişmez. `scaleSkinInfluences` ile kaynak satırı normalize edilip 2⁻²⁴ aralığına yuvarlanır. Artığı en büyük bileşen alır. Yalnız bu kopyada, yalnız baş etkisi `setNativeInfluence` ile paylaşılır. Diğer normalleştirilmiş etkiler kilitlenir. Çene maskesi z > 100 mm ile sınırlıdır. Dört etkisi dolu boyun bölgesine taşmaz. Dikişlerde eş konumlu satırların tüm etkileri aynı olmalıdır. Bilinmeyen eklem, kilit, dolu satır, geçersiz toplam veya başka revizyonda sonuç yayımlanmaz.
- Bağımsız kontrol örneğinde 0,25 kilitliyken dördüncü etki kaldırılınca iki eş serbest ağırlık 0,375 olur. `verify.mjs` bind ve sekiz karede 1 µm nötr sapma sınırını, parmak ucunu, yeni eklemleri tek tek ve etkin bölge dışındaki noktaları denetler. GLB ayrıştırılırken başsız testin bitmap'i yer tutucudur. Gerçek doku ayrıca masaüstünde ve WebGL'de kontrol edilir.
- 64-03’te ayrı göz küreleri, ağız içi ve kapak şekilleri gerekir. Bu veri seti, Blink veya Smile rolleri hazırmış gibi kabul edilmez.

## Ada · 64-03 ve Face Rig

Aşağıdaki Ada üretimi, daha önce kaydedilmiş 64-03 dosyalarının çevrimdışı tekrarına aittir. Editörde modelden bağımsız [yüz helper’ları](#64-03-yüz-helperları) kullanılır. Eski dosyaların kemik ve morph bağları açılır.

- [Üretici](../../../src/lib/model3d/face/geometry/adaGeometry.ts) yalnız SHA-256 ile tanıdığı 64-02 topolojisinde çalışır. Çıktı kaynak kopyasından okunur. n66 yüzünden 457 üçgen çıkar, üç delik tekil ve kapalı olmalıdır. Mevcut doku baytları korunur. Eski göz ve ağız çizimleri artık bu yüzeylerde örneklenmez. Yeni halkalar bağımsız bir PNG palet kullanır. Fiziksel doku boyama ve otomatik yüz tarama açık. Genel kaş ve yanak araçları aşağıdadır.
- [Geometri](../../../src/lib/model3d/face/geometry/features.mjs) X pozitif anatomik sol, Y yukarı, +Z öne, yerel ölçü mm, GLB metre. Göz merkezleri x=±51 mm, z=106 mm. Yarıçap 61 mm. Kapak kenarı orta açıdaki küre teğetiyle ilerler. 40 örnekli halkalar sabit sırada bağlanır. Ağız boşluğu geride kapanır. Üst diş başta, alt diş ve dil çenede. Yüz sınırı özgün ağırlık ve normalleri alır. Deri geçişlerinde yumuşatılmış yaklaşık normal kullanılır. Küre üzerindeki iris ve göz bebeği ayrı renk kabuklarıdır. Keskin açılarda ve aşırı eşzamanlı hedeflerde kesişme garantisi yoktur.
- [3D Teknik El Kitabı v1](../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=40) §9.8 s.40, §10 s.42–43, §15.2/15.5 s.63,65 (15.10). [Model Edit ve Modifier v1](../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=14) s.14 M07/08 ve s.22–23 M36/37/40/42. Yerel hedef farkları önce p′ = p + Σ wᵢ Δpᵢ ile uygulanır. Sonra Σ aⱼ Jⱼ Bⱼ p′ kullanılır. En çok dört ağırlık, toplam hata <10⁻⁸. Örneğin 6° çene dönüşünde menteşenin 130 mm önündeki bir noktanın tam çene etkisiyle y değişimi −130 sin(6°) ≈ −13,59 mm. Etki yarıya inerse −6,79 mm. Bu örnek birim ve dönüş yönü kontrolüdür.
- [Teslim](../../../src/lib/model3d/face/geometry/faceGeometryDownload.ts) mevcut karakter izdüşümü, sınırlı okuyucu, çıktı kapsamı, GLB okuyucu ve `modelAssetService` kullanır. İptalde pinler bırakılır. Taslak değişmişse indirme başlamaz. Eski UV, skin, kalibrasyon ve poz düzeltmeleri otomatik taşınmaz. GLB sınırı 16 MiB. Filmdeki eski gövde kanallarına yeni dönüş yazılmaz. Tekil çalışma projesi bağlama pozunda başlar. Filmde klip etkin kalır.
- Mevcut on Face kanalı Inspector, önizleme, klip, MCP ve QuickJS’de aynı bağları kullanır. Hazır hedefler için `get_model3d_character`, `edit_model3d_character`, `scene.model.character` ve `scene.model.editCharacter` geçerlidir. İris boyutu ve dudak genişliği dosya üretim parametreleridir. Bunlar için yeni Timeline, FX, Wire Parameters, State Machine, MCP veya Script kanalı açılmadı. Temel Web Player dışa aktarımı `UNSUPPORTED_3D` verir.

```sh
node scripts/qa/v064-ada/geometry/prepare.mjs artifacts/Ada-64-02 artifacts/Ada-64-03
node scripts/qa/v064-ada/visual.mjs artifacts/Ada-64-03 artifacts/Ada-64-03/Gorseller --movie
node scripts/qa/v064-ada/geometry/face-tab.mjs artifacts/Ada-64-03 artifacts/QA64-03 tests
```

Masaüstü deneyi için yukarıdaki ortam değişkeni ve ayrı bir mevcut QA klasörü gerekir. Blender ve desktop.mjs komutlarında da yeni çıktı klasörünü kullan. 20 Aralık 2026 kontrolünde 69 kemik, 9 mesh, 32.352 üçgen, yedi morph ve 27 klip kanalı okundu. Sekiz kare ve bind pozunda özgün gövde konum farkı 9,35 × 10⁻⁹ m altında kaldı. On rol ayrı denendi. Göz hareketi yüzdeki teni taşımadı. Blender ve film yeniden açıldı. Yeniden açılan filmin nötr PNG özeti aynı kaldı. 64-03 genel ürün kabulü açık.

## 64-03 yüz helper’ları

**3D Modeling & Animation → IK / Rig → Pose / Face → Face Rig** içinde çalışır. Her model boş bir kontrol listesiyle başlayabilir. Önceden bağlanmış göz, ağız, kaş, yanak ve kemik kanalları Wire Parameters hedefi olarak kalır.

1. **+ Add helper** ile görünür yüzey üzerinde elips çiz. Sol tuşla yeniden çizmek alanı taşır. Orbit, sağ tuş ve tekerlek görünüşü değiştirir. Bir ad gir. Weights açıkken kırmızı en güçlü, mavi en düşük etkidir. Undo ve Redo penceredeki son 50 seçimi izler.
2. Göz için Closure değerini %100 yap. Nötr değer açık, tam etki merkeze kapanır. Negatif Closure açılmayı artırır. Kaş için Closure değerini sıfırla, Move Y ile yön ve miktar belirle. Strength tepe ağırlığını, Falloff yumuşak kenarın yarıçaptaki payını verir. Preview ve Full effect geçicidir. **Bind helper** seçili mesh’e bağlar.
3. **Control name** alanına bir ad gir. **+ Add slider** sürekli 0–1 girişi, **+ Add button** 0 ve 1 arasında geçiş yapan bir giriş oluşturur. Yeni girişlerin bağlantıları boştur. Mevcut bir morph için Face bindings ile eşleştir ve Save face rig ile onayla.
4. **Wire Parameters** içinde Face target seç. Source object olarak modelin Face input grubunu ve Source channel olarak yeni kontrolü seç. Multiplier 1, Offset 0 ile **Add wire** kullan. İkinci kapak için aynı kaynağı yeniden seç. Ters yön için çarpan −1 ve ofset 1 kullan. Her hedefin en fazla bir etkin yazarı vardır. Hedefteki klip anahtarları, döngüler ve ikinci etkin bağlantı reddedilir. Bağı kapatınca kayıtlı taban değerine dönülür. Bir uç silinmeden önce ilişkili bağlantılar ve anahtarlar kaldırılır.
5. **Apply & return** ile ana belgeye işle. Kaydet ve yeniden aç. Yardımcı noktalar ve fırça sahneye kaydedilmez. Karakter kopyasının yerel yüz bağlantıları yeni örnek kimliğini kullanır.

### Hesap ve doğrulama

[3D Teknik El Kitabı v1](../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=17) s.17–23 §6.5 (06.04–05) ve s.40 §9.8 (09.21), [Model Edit ve Modifier v1](../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=20) s.5,20 M31 ve s.22–23 M36/37 kullanıldı. Hook etkisi aynı topolojide, glTF morph ve iskelet dönüşümünden önce hesaplanır.

- [pickSurface](../../../src/lib/model3d/face/regions/surface.ts) en yakın görünür üçgeni ve teğet düzlemini verir. [surfaceBinding ve helperInfluence](../../../src/lib/model3d/face/helpers/influence.ts) her noktayı elipsin yarı eksenlerine göre normalize eder. Derinlik büyük yarıçapın %70’idir. Fırça uzayındaki uzaklık q, sert çekirdek 1−f, f = Falloff / 100. t = clamp((q−1+f)/f, 0, 1). Ağırlık w = Strength / 100 × (1−3t²+2t³). Yalnızca vurulan üçgene bağlı alan hesaplanır. Tam çakışan UV dikişleri eşlenir. Normal varsa ters yöne bakan noktalar elenir.
- [FaceHelperDeformer](../../../src/lib/model3d/face/helpers/FaceHelperDeformer.ts) her model pozunun özel tamponunda p′ = p + Σ uᵢ wᵢ Δpᵢ uygular. u, [Wire Parameters](../../../src/lib/model3d/animation/modelContentClock.ts) tarafından aynı karede örneklenen değerdir. Fırça uzayında Δ = (Move X, Move Y − Closure × y, Move Z) / 100. Vektör yerel mesh uzayına çevrilir. Her örnek taban konumundan başlar. Sıfırda kaynak geometri geri gelir. Önizleme kapanınca veya bağ silinince özel tamponlar bırakılır.
- Bağımsız hesapta q = y = 0,5, tam güç, %100 Falloff ve Closure için w = 0,5. u = 0,5 iken y′ = 0,375 ve u = 1 iken y′ = 0,25. [Test](../../../src/lib/model3d/face/helpers/helpers.test.ts) bu iki değeri, ileri geri örneklemeyi, ikinci bağımsız adayı, sabit kaynak geometrisini, ters Wire’ı, taşınabilir klibi ve görüntüleyici ile render karesinin eşitliğini denetler.
- [Panel](../../../src/components/detail/model3d/rig/ModelFaceTools.tsx) ortak ModelWirePanel ve useModelWireEditor kullanır. Özel klipte kontrol anahtarlanabilir. Wire hedefi salt okunur. Yardımcının şekli ve ağırlık reçetesi sabittir. Sayı alanları ScrubInput hesaplamasını kullanır. Bu özel 3D kanallar için ayrıca ana sahne FX ifadesi, State Machine parametresi, koşulu veya eylemi tanımlanmadı. [MCP ve QuickJS](../../../docs/tr/mcp.md#yüz-helperları-ve-wire-parameters) aynı revizyona yazılır.

### Sınırlar ve tekrar

İçe aktarılan statik ve glTF Skin kullanan üçgen mesh’lerde her helper tek bağlı alanı etkiler. Birbirinden kopuk kapaklar için ayrı helper’lar aynı girişe bağlanabilir. Bu işlem göz yuvası, ağız içi ve yeni mesh oluşturmaz. Yüzeye boyanmış göz dokusu mesh ile hareket eder. Seyrek yüzeyde elipsi büyütmek gerekebilir. İçe aktarılan özel Skin düzeltmesi, UV köşe ayrımı ve ölçüm kalibrasyonunun birlikte kullanımı sınırlıdır. Yerel nesne için Save rig project, değerlendirilmiş yüzeyi taşınabilir dosyaya alır. Kaynak modifier yığını kendi sahnesinde kalır. Sabit köşe akışı taşımayan Character Package bake helper içeren modelleri reddeder. Web Player aynı UNSUPPORTED_3D sınırındadır. Canlı proje ve anlık kare örneklemesi ModelPose kullanır.

Ayrı paketli uygulama için CHORONO_DESKTOP_OUTPUT_ROOT seçilir. static testi iskeletsiz Pip’i kendisi oluşturur. reopen testi daha önce kaydedilmiş, morph kanalları bulunan Pip-Face projesini okur. Bu projede Close iki kapağa, Lift bir kaş helper’ına ve karşı kaşın morph kanalına bağlanır. Test kaynak revizyonunu, dört ayrı Wire’ı ve yeniden açınca çalışan kontrolleri doğrular. native değerlendirilmiş küreyi, ada ise 64-02 çalışma GLB’sini kullanır.

```sh
npm test -- src/lib/model3d/face src/lib/mcp/__tests__/modelRigAuthoring.test.ts src/components/detail/model3d/rig/ModelFaceTools.test.tsx
node scripts/qa/v064-ada/geometry/regions.mjs artifacts/QA64-03-Helpers static
node scripts/qa/v064-ada/geometry/regions.mjs artifacts/QA64-03-Helpers reopen artifacts/QA64-03-General/Pip-Face.chorono.json
node scripts/qa/v064-ada/geometry/regions.mjs artifacts/QA64-03-Helpers native
node scripts/qa/v064-ada/geometry/regions.mjs artifacts/QA64-03-Helpers ada
```

### 21 Aralık masaüstü sonucu

Pip-Face örneğinde bir slider iki mevcut göz kanalını sürüyor. Bir düğme sol kaşın seçili mesh alanındaki Move Y değerini ve sağ kaşın mevcut morph kanalını sürüyor. Kaydetme, açma ve iki kontrolü yeniden değiştirme testleri geçti. Yardımcı ağırlığı 0 → 1 → 0 izledi. İskeletsiz Pip ve Ada 64-02 üzerinde birer slider yalnız seçilen helper’a bağlandı. Yerel kürede Save rig project bir helper sakladı. Ada 64-03 dosyasında kullanıcı tarafından eklenmiş Eyelid slider’ı Blink left kanalına bağlandı.

Genel masaüstü Wire testi artık yeni viewport için gerekli geçici klasörü açıyor ve taşınabilir belgeyi mevcut test yardımcısıyla geri yüklüyor. Bağlantı zinciri 2 → 7 → 14, devre dışı bırakma, silme ve geri alma geçti. Pose Driver testi de geçti. Tam regresyon koşusunda 8.043 test geçti, 5 test atlandı. TypeScript, MCP ve üretim derlemeleri tamamlandı. Bu çalışma Web Player veya SDK sürümünü değiştirmedi.

## 64-04–12 · Konuşma, oynatma ve ölçüm

`render-studies.mjs` ve `study.mjs` yerel 64-03 kopyasından üç ayrı test projesi üretir.
Girdi klasörü `Ada-Face64.chorono.json` ve `rig.json` içerir. Özgün GLB'nin özeti
ile kopyanınki ayrıdır. Araç gömülü kopyanın özetini kontrol eder. `SES` altında P44 ve
P94 için birer MP3 ve aynı adlı JSON beklenir. JSON'da `options.text` ve
`alignment` altında aynı uzunlukta `characters`, `character_start_times_seconds`,
`character_end_times_seconds` dizileri bulunur. Araç dış hizmete bağlanmaz.

```sh
node scripts/qa/v064-ada/render-studies.mjs artifacts/Ada-64-03 "$SES" "$YENI_CIKTI"
node scripts/qa/v064-ada/check-character.mjs "$YENI_CIKTI"
```

`SHOT=P44`, `SHOT=P94` veya `SHOT=P69-71` ile tek sahne seçilebilir. `--sample`
yalnız kontrol karelerini işler. Tam koşu yeni bir dizin ister. Playwright Chromium
içinde model klipleri `ModelClipDraft` ve `applyModelPoseAtTime` ile oluşturulur.
Sahne JSON'u yeniden okunur. `ChronoPlayer` ve `renderRasterFrame` ortak
`VisualMediaSession` üzerinden her kareyi hesaplar. Kapsam her PNG'den sonra
bırakılır. FFmpeg yalnız ses hazırlama ve kodlama yapar. ffprobe kare ve ses
sayılarını doğrular. Testler gövdeyi sabitleyen iki yakın çekim ile özgün hareketi
koruyan sekiz saniyelik dere sahnesini ayrı tutar. M/B/P kapanışı başlangıca en
yakın karede, ünlüler aralığın ortasında örneklenir. Bir çene anahtarı ayrıca elle
düzeltilir ve diğer anahtar kimlikleri denetlenir. Kahkaha sesi ve parmak IK'si
bu iki yakın çekime dahil değildir.

`check-character.mjs` her projeyi boş tarayıcı bağlamında açar. Yalnız karaktere ait
izleri ayırır, bellekte 24 kare/sn örnekler, yeniden okur ve düzenlenebilir kaynağı
denetler. Kayıtlı düğümler seyrek olabilir. Türetilen dizinin düğüm ve morph sırası
çözülmüş GLB ile hem yazarken hem okurken birebir uyuşmalıdır. Her kareyi ters
sırada yeniden oynatır. Yönelim farkı radyan, konum farkı yerel varlık birimi ve
ağırlık farkı birimsizdir. Her biri en çok 1e-6 olabilir. Son poz örneği videoya
fazladan bir kare eklemez. Ağırlıklı köşe helper'ı içeren projeler
`chorono-local-trs-morph-helpers-v2` çözücüsünde etkin ağırlıkları saklar. Eski
çözücü yalnız eklem ve morph verisi kullanan projelerde korunur.

Aynı doğrulayıcı iki konuşma projesinin bellekteki kopyasında gülüşün iki
anahtarını iki kare ileri alır, nokta ışığının ilk anahtarını 0,1 artırır ve
kaynağı yeniden okur. Dere sahnesinde her karede `n44` için `jointPosition`
sonucunu ön cepheden bakan ortografik kameranın elle hesaplanan izdüşümüyle
karşılaştırır. Önceden çizilmiş böcek hareketi ayrı bir karşılaştırmadır.

### Parlaklık ölçümü

`compare-glossy.py` aynı sahne, kamera ve tohumla ölçülen 1.024 ve 4.096 örnek
alt sınırlarını karşılaştırır. `../chorono-render/scripts/score-transport.py`
ölçümünü doğrusal RGBA32F verisine uygular. Ham ve filtreli RGB, alfa, ışık
bileşenleri ve OIDN farkı ayrı kontrol edilir. Yarım referanslar arasındaki
RMSE, filtre kazancının %10'unu geçiyorsa ölçüm kesin kabul için yeterli değildir.
`--partial` eksik seriyi yalnız ekrana yazar. Tam seri `max-score.json` üretir.

```sh
python3 scripts/qa/v064-ada/compare-glossy.py artifacts/QA64-Final artifacts/QA64-R3
CHORONO_TEST_LONG_MOVIE=1 CHORONO_TEST_VIDEO=build/integrated-render node --test packages/desktop/render/movieDuration.test.cjs
```

Uzun testte tek kodlayıcıya 720 saniye boyunca 64 × 64 RGBA ile 10 saniyelik stereo
PCM pencereleri gönderilir. 24 kare/sn için 44,1 ve 48 kHz, 30 kare/sn için 48 kHz
ölçülür. Kodlanmış dosya tekrar çözülür. 71 sınırın iki yanındaki karelerde
ses enerjisi ile aydınlık eşleşir. UHD testi 24 karelik ayrı bir denemedir.

### 23 Aralık · Yeni adayın tekrar deneyi

Render kaynağı `d074ec1`. Eski sonuçlarla aynı dizine yazmayın. Komutları editör
deposunun kökünde çalıştırın. Yerel sahneler ve kullanıcının medya dosyaları Git
dışında kalır. Her komut yeni bir çıktı dizini kullanır. İki depoyu kardeş dizinlerde
tutun. Playwright Chromium, FFmpeg, Node, NumPy ve yerel CPU motoru gerekir.

```sh
OUT="$PWD/artifacts/QA64-Depth"
OLD="$PWD/artifacts/QA64-Final"
R="$PWD/../chorono-render"
QA=scripts/qa/v064-ada
mkdir -p "$OUT/Shots"
for shot in P44 P94 P69-71
do
  mkdir "$OUT/Shots/$shot"
  cp "$OLD/Shots/$shot/$shot.chorono.json" "$OUT/Shots/$shot/"
done
node "$QA/check-character.mjs" "$OUT/Shots"
node "$QA/check-board.mjs" artifacts/QA64-03-Helpers/Pip-Ears/Pip-Ears.chorono.json "$OUT/Pip"
node "$QA/check-stone.mjs" "$OUT/Shots/P69-71/P69-71.chorono.json" "$OUT/Foot"
```

- Pip’te iki kulak alanı ve iki ayrı kontrolü yeniden düzenleyin. Hareketi sekiz
  Wire bağlantısı aktarır. 24 kare/sn hızında 48 kare ve son pozda beş helper'ın
  etkilediği yerel köşeler kontrol edildi. Canlı ve örneklenmiş kaynaklar arasındaki
  en büyük fark 0. MP4, yeniden okunan düzenlenebilir modelin editör raster çıktısıdır.
- Ada’da üç projede 504 kare ve 79 düğüm karşılaştırıldı. Dere çekiminin ayrı
  kopyasında `n44` hareket referansı, 192 karede 0 px ek kayma ile kaydedildi.
  Parmak hareketi değiştirildiğinde yeni fark özgün 2D eğriye eklenir.
- Düz destek iki saniyede yatay −40 ile +40 mm arasında hareket eder. Ada'nın
  sabit giriş pozunda sol ayak, ayak parmakları ve uç kemiğine toplam ağırlığı
  0,5’i geçen 617 köşe kullanıldı. `sole` yüklü orta pozdan bir kez ölçüldü.
  Kayma ilk anda tabana değen aynı köşenin taş uzayındaki XZ farkıdır.
  Giriş ve açıklık her örnekte en düşük seçili köşenin üst yüzeye Y mesafesidir.
  İlk kare dahil geriye doğru 49 ayrı anda ve ilk kareye dönünce ölçüldü.
  Yön koruma kapalı → açık iken kayma 15,977 → 0,754 mm, giriş 47,631 → 0,228 mm,
  açıklık 0 → 0,317 mm. Kabul sınırı 1 mm. Bunlar düz zeminde temas ölçümleridir.
  Hareketli iskelet yürüyüşü, eğimli zemin ve bütün mesh çarpışması incelenmedi.
  Projede 3D taş ve temas kimliği birlikte tutulur.

#### Render ve depolama

`HDR` ve `ADA_GLB` özgün referanslardan gelen mutlak yollardır. Ana motorda
OIDN etkin olmalıdır. Önceki dizin 4.096 parlak örnekli `Max` çiftlerini,
`QA64-R3/ref` bağımsız 2008–2015 örneklerini içermelidir.

```sh
(
  cd "$R" || exit 1
  for N in $(seq 1000 1015)
  do
    for SIDE in a b
    do
      node --import tsx scripts/measure-hdri.ts build/chorono-render "$HDR" "$ADA_GLB" "$OUT/Max/$N/$SIDE" 64 8 0 "diagnose-$SIDE" pilot "$N" 2 4096
    done
  done
)
python3 "$QA/compare-glossy.py" "$OUT" artifacts/QA64-R3 --previous "$OLD"
node --import tsx "$QA/night-controls.mjs" artifacts/tb/pairs/270authored "$OUT/Controls"
node_modules/.bin/electron "$QA/check-toon.cjs" "$RUNTIME" "$OUT/Controls" "$OUT/Measured" "$R/build/chorono-render" night silhouette depth normal noInk noPoint noEmission neither
```

`RUNTIME` yerel render işçilerinin, eşleşen motorun ve kitaplıkların bulunduğu
dizindir. Electron gerçek GPU doğrulamasını geçmelidir. Her iki tarafta aynı
geometri ve poz kullanılır. Özgün 1080p kontur kalınlığı test yüksekliği ile
orantılıdır. Sekiz ayarda da 320 × 180 görüntünün alfa farkı sıfırdır. Tam
görünümde ortalama mutlak RGB farkı 6,618/255, kontursuz 5,444, nokta ışığı
kapalıyken 4,059. Bu sonuç tek kareye aittir.

Sol ve sağ 64 × 64 kesitlerde 16’şar tohumun tümünde yansıma konumu ≤0,5 px,
enerji hatası ≤%5. Aynı bütçeli eski sürümde 31/32. Doğrusal filtreli RGB
RMSE solda 0,000515 → 0,000492 ve sağda 0,000338 → 0,000325.
Ayrı ölçülen ortalama hamdan filtreliye kazanç solda %15,38 ve sağda %9,75.
Sağda %15 koşulu açık. Referans yarılarının hatası filtre kazanımının %10’una
inmedi. Süreler aynı makinede başka işler çalışırken alındı.

```sh
ADA_SOURCE="$PWD/artifacts/tb-next/ada-IVZwKr/package"
(
  cd "$R" || exit 1
  CHORONO_TRIAL_STORAGE=gzip node --import tsx scripts/measure-production.ts ada "$ADA_SOURCE" "$OUT/Production" 6
)
node scripts/qa/v063-production-summary.mjs "$OUT/Production" > "$OUT/production-stats.json"
node "$QA/depth-view.mjs" "$OUT"
```

Sayı 0 iken yalnız plan yazılır. Pozitif sayı bir çalıştırmada kaç **yeni** iş
yapılacağını sınırlar. Aynı dizinle devam edilirse doğrulanmış işler atlanır.
Gzip ve özet hesabı zamanlayıcının dışındadır. Açılan her kare 33.177.600 bayt
olmalı ve kaydedilen özetle eşleşmelidir. Bir ısınma ve beş Ada 1080p 32 SPP
GI kapalı koşusunda aynı kare üretildi. Ham verinin tek sıkıştırılmış kopyası
1.501.760 bayttır. PNG, iş tanımı ve günlükler ayrıca yer kaplar. 288 işten
yalnız 6’sı bu adayda ölçüldü. Farklı tohumların aynı oranda sıkışması beklenmez.

### R3 · Parlak yüzeyin dağınık ışık katkısı

Bu deneyde tek değişken CPU görüntü filtresidir. Önceki motor `d074ec1`,
yeni motor `70fe61e`. Görüntünün sağı b, solu a. Ana örnek grubu her gözde
1000–1015, karşılaştırma referansları `QA64-R3/ref` altındaki 2008–2015.
Doğrusal RGB maskeleri ve parlama eşiği ortak Render puanlayıcısından gelir.
Ekran PNG'leri ölçüme girmez.

Aynı odağı yeniden üretmek için iki yerel ikiliyi ve yukarıdaki HDR, ADA_GLB
yollarını kullanın. `OLD_CPU` eski çalıştırılabilir dosyanın mutlak yoludur.
Eski 32 kesit eksiksizse yeni bir eski sonuç klasörü oluşturmayı atlayın.
Yeni bir deneme klasörü kullanın. Komutlar uygulama paketi oluşturmaz.

```sh
ROOT="$PWD"
QA="$ROOT/scripts/qa/v064-ada"
R="$ROOT/../chorono-render"
OUT="$ROOT/artifacts/QA64-Eye"
PREV="$ROOT/artifacts/QA64-Depth"
REF="$ROOT/artifacts/QA64-R3"
NEW_CPU="$R/build/chorono-render"
mkdir "$OUT" || exit 1
(
  set -e
  cd "$R"
  render_eye_trial() {
    CHORONO_MEASURE_BINARY="$1" node --import tsx scripts/measure-hdri.ts \
      "$OLD_CPU" "$HDR" "$ADA_GLB" "$2" "$3" 8 0 "$4" pilot "$5" 2 "$6"
  }
  for seed in $(seq 1000 1015)
  do
    for side in a b
    do
      if ! test -f "$PREV/Max/$seed/$side/measurements.json"
      then
        render_eye_trial "$OLD_CPU" "$PREV/Max/$seed/$side" 64 "diagnose-$side" "$seed" 4096
      fi
      render_eye_trial "$NEW_CPU" "$OUT/Max/$seed/$side" 64 "diagnose-$side" "$seed" 4096
    done
  done
  for key in Before After
  do
    if test "$key" = Before
    then
      engine="$OLD_CPU"
    else
      engine="$NEW_CPU"
    fi
    render_eye_trial "$engine" "$OUT/Portrait/$key" 384 portrait 1006 4096
    for seed in 1006 3101
    do
      render_eye_trial "$engine" "$OUT/Budget/$key/$seed/b" 64 diagnose-b "$seed" 1024
    done
  done
  for seed in 3101 3102
  do
    render_eye_trial "$NEW_CPU" "$OUT/Holdout/$seed/b" 64 diagnose-b "$seed" 4096
  done
) || exit 1
python3 "$QA/verify-denoise.py" "$OUT" "$PREV" "$REF"
node "$QA/denoise-view.mjs" "$OUT" "$PREV"
```

`verify-denoise.py` önce iki ikiliyi ve önceki deneye ait sahne, kamera,
ayarlar, ham kare ve beş ışık katmanını karşılaştırır. Yanlış ikili, filtre
kuvveti veya tek baytlık ham veri farkı deneyi durdurur. Çıkışta alfa da
aynı kalmalı ve ham RGB + denoiseDelta filtreli RGB’yi yeniden kurmalıdır.
İki ek sağ göz kontrolü ve düşük bütçeli çiftler ana ortalamaya katılmaz.

- Her tohumun filtre kazancı 1 − RMSE(filtreli, referans) / RMSE(ham,
  referans) olarak hesaplanır. İki göz için ortalamalar ayrı ayrı en az %15,
  her kesitte yansıma kayması ≤0,5 px ve enerji farkının mutlak değeri ≤%5.
  Referans belirsizliği ayrıca raporlanır. Geçmeyen hassasiyet eşiği saklanmaz.
- `spread.json` için her pikselin üç doğrusal renk kanalında 16 tohumu
  kapsayan örnek varyansı hesaplanır. Maske ve kanallar üzerinde ortalama
  varyansın karekökü tek gürültü değerini verir. Bu ölçümde referans resmi
  kullanılmaz. Uzamsal doku değişimi veya hareketli kareler arası fark ölçülmez.
- `denoise-view.mjs` özgün motor PNG'lerini HTML dosyasına gömer. Haritalar,
  her iki grup için aynı 0–0,0004 aralığıyla görselleştirilen standart
  sapmalardır. Göz seçimi, 32 kesit çifti ve dar ekran düzeni Playwright ile
  denetlenir. `portraits.png` ve `right-eye.png` raporun iki ekran çıktısıdır.
  Ham motor görüntüleri `Portrait/{Before,After}/filtered.png` ve her
  `Max/<tohum>/<göz>/filtered.png` yolunda kalır. Portre, kesitlerle aynı
  çözünürlükte değildir. Kesitler ayrı kamera işleri olarak hesaplanır.

23 Aralık 2026 tarihli yerel karşılaştırmada eski ve yeni 32 kesit çiftinin
ham kareleri ile beş ışık katmanı bayt bayt eşleşti. Her iki gözde 16/16
kazanç, merkez ve enerji kontrolü geçti. Sağda filtre kazancı %9,75 → %18,09,
solda %15,38 → %22,48. Tohumlar arası RMS gürültü sağda %31,79, solda
%21,17 azaldı. Sağda en büyük merkez kayması 0,350 → 0,425 px oldu.
Ek sağ göz denemelerinde kazanç %18,54 ve %17,45. Bağımsız referansın
yarıları arasındaki hata 32 kesitte de kazancın %10'u sınırına inmedi.
Bu deney tek karedeki filtreyi ölçer. Hareketli görüntü için geçerli değildir.

### R1, R2 ve R5 · Ada’nın saç ve yüzündeki ışık sıçramaları

Bu deneyde değişken CPU motorudur. Render `70fe61e` ve `938fbbd` aynı
durağan kopyayı, HDRI’yi, ışık ayarlarını ve OIDN 0,8 kuvvetini kullanır.
Sürekli HDRI dağılımı aynı tohumla farklı yönler üretir. Yeni uyarlamalı
örnekleyici düşük taban SPP’de ilk dolaylı yansımanın çok dar GGX lobunu
genişletebilir. Bu nedenle örnekleri veya farklı motorların ham alfa
kanallarını bayt bayt eşleştirme. Her işte ham ve filtreli alfa aynı olmalı.

Önceki R3 dizinindeki iki `Max/1006` kesiti ve sekiz bağımsız referans
gerekir. `OLD_CPU` bu kesitleri üreten eski çalıştırılabilir dosyadır.
Yerel karşılaştırmada `../chorono-render/build/firefly-before` kullanıldı.
`HDR` ve `ADA_GLB` önceki deneydeki mutlak dosya yollarıdır. Farklı bir
derleme kullanırsan eski motorun 1006 kesitlerini de aynı derlemeyle
yeni bir dizinde üret. O dizini `PREV` olarak ver.

```sh
ROOT="$PWD"
QA="$ROOT/scripts/qa/v064-ada"
R="$ROOT/../chorono-render"
PREV="$ROOT/artifacts/QA64-Eye"
REF="$ROOT/artifacts/QA64-R3"
OUT="$ROOT/artifacts/QA64-Firefly"
OLD_CPU="$R/build/firefly-before"
NEW_CPU="$R/build/chorono-render"
mkdir "$OUT" || exit 1
(
  set -e
  cd "$R"
  render_firefly_trial() {
    CHORONO_MEASURE_BINARY="$1" node --import tsx scripts/measure-hdri.ts \
      "$OLD_CPU" "$HDR" "$ADA_GLB" "$OUT/$2" "$3" "$4" 0 "${5}" "${6}" "${7}" 2 "${8:-}"
  }
  for stage in Before After
  do
    if test "$stage" = Before
    then
      engine="$OLD_CPU"
      control=4041
    else
      engine="$NEW_CPU"
      control=4040
    fi
    for seed in 1006 3101 3102
    do
      render_firefly_trial "$engine" "$stage/$seed" 384 8 portrait pilot "$seed" 4096
    done
    render_firefly_trial "$engine" "Large/$stage" 768 8 portrait pilot 1006 1024
    render_firefly_trial "$engine" "Control/$control" 384 128 portrait fixed "$control"
  done
  for side in a b
  do
    render_firefly_trial "$NEW_CPU" "Max/1006/$side" 64 8 "diagnose-$side" pilot 1006 4096
  done
) || exit 1
python3 "$QA/verify-firefly.py" "$OUT" "$PREV" "$REF"
node "$QA/firefly-view.mjs" "$OUT"
```

- `verify-firefly.py` motor kimliğini, giriş ve çıktı özetlerini, iş ayarlarını,
  katman toplamlarını ve filtrelenmiş alfayı kontrol eder. 384 karelerinin
  RGB hatası iki ayrı sabit 128 SPP ham kontrolün ortalamasına göredir.
  Bu ortalama da gürültülüdür. 768 portresine düşük çözünürlüklü bir
  referans uygulanmaz.
- İki göz kutusu dışında, 384 ölçeğinde 14 ≤ y < 272 aralığındaki ortak
  tam örtülü 3 × 3 pencereler kullanılır. Yüz dikdörtgeni [111,269) ×
  [134,261). Saç ve baş çevresi kalan alanı kapsar. Merkezde doğrusal
  Rec.709 parlaklığı 0,05’i geçiyor ve sekiz komşunun en parlak değerini
  %25’ten fazla aşıyorsa tekil parlak nokta sayılır. Bu eşik sayım içindir.
  Motorun parlaklık sınırı yoktur. %10, %20 ve %50 sonuçları da
  `firefly.json` içinde bulunur. Ham ve filtreli toplamların her bölgede
  azalması ve ortalama ışık değişiminin %2 içinde kalması beklenir.
- 23 Aralık 2026’da 768² portrede 226.417 pikselde ham sayı 3.119 → 88,
  filtreli sayı 451 → 0 oldu. Baş bölgesinde ortalama ışık +%0,12 değişti.
  Üç 384² denemesinde 286 → 2. Aynı 1006 tohumunun ayrı göz kesitlerinde
  her iki parlama da 0,5 px ve %5 sınırları içinde kaldı. Filtrenin kendi ham
  girdisine göre ek kazancı sol %2,76, sağ %1,19. İki gözde de son
  renk hatası azaldı. Bu iki kesit önceki 32 denemelik R3 kabulünün
  tamamını yenilemez.
- `firefly-view.mjs` dört PNG çiftini çevrimdışı açılan `index.html` içine
  gömer. Playwright boyutları, sayıları, sürgüyü ve dar görünümü denetler.
  `portraits.png` ve `detail.png` aynı görüntüleri yan yana gösterir.
  Karşılaştırmalar durağan kareler içindir. Hareket kararlılığı, süre ve
  başka donanımlar bu deneyin kapsamı dışındadır.

## P44 · Zamansal filtreyi yeniden ölçmek

Kaynak projeyi değiştirmeden 144 pozu dışa aktarır. Her iki kolda aynı
geçici kopya ışığa tepki verir. Işıksız dışa aktarmadaki 0,9 değerinin
yerine düzenlenebilir GLB içindeki her malzemenin kendi pürüzlülüğü kullanılır.
Kamera, ağız, göz kırpma, bakış ve hareketli nokta ışığı P44 kaydından gelir.
2D ateş böceği parıltısı 3D ölçümüne girmez. Çekimin mevcut altı saniyelik
sesi iki kola ve karşılaştırmaya aynı zaman tabanında eklenir.

Editor kökünde Playwright Chromium, FFmpeg, ffprobe, NumPy ve kardeş
Render kaynağı gereklidir. `RT`, OIDN 2.5.0 destekli masaüstü render
dizini olmalı. İçinde `native/chorono-render`, kitaplıklar,
`renderVendor.cjs` ve `render-prepare-worker.cjs` bulunur.
`BASE` aynı dizin veya önceki uzamsal motor olabilir. Girdi özetleri ve ham
ışık tüm karelerde birebir eşleşmelidir. `HDR` StinsonBeach.hdr dosyasının
tam yolu olmalı. Taze bir çıktı klasörü kullanın.

```sh
set -e
QA="$PWD/scripts/qa/v064-ada"
SHOT="$PWD/artifacts/QA64-Final/Shots/P44"
export GLB="$PWD/artifacts/Ada-64-03/Ada-Face64.glb"
export HDR
test -f "$HDR"
BASE="${BASE:-$RT}"
OUT=$(mktemp -d "$PWD/artifacts/Temporal-P44.XXXXXX")
LOADER=../chorono-render/node_modules/tsx/dist/loader.mjs
node --import "$LOADER" "$QA/temporal-capture.mjs" "$SHOT/P44.chorono.json" "$OUT/poses"
node --import "$LOADER" "$QA/temporal-render.mjs" "$OUT" "$BASE" Before
node --import "$LOADER" "$QA/temporal-render.mjs" "$OUT" "$RT" After
node --import "$LOADER" "$QA/temporal-render.mjs" "$OUT" "$RT" ControlBefore
node --import "$LOADER" "$QA/temporal-render.mjs" "$OUT" "$RT" ControlAfter
python3 "$QA/verify-temporal.py" "$OUT"
node "$QA/temporal-video.mjs" "$OUT" "$SHOT/P44.wav"
node "$QA/temporal-review.mjs" "$OUT"
```

- Ana çekim 448 × 252 piksel, 24 kare/sn, 4 SPP, Sobol, iki sekme,
  iki HDRI örneği, ortam kuvveti 3 ve ön filtreli OIDN 0,8 kullanır.
  Zamansal filtre dışında iki kolda ayarlar aynıdır. İki ayrı kontrol
  grubunda sadece 24. poz, sabit ışıkla 1000–1011 tohumlarında ölçülür.
  Çekimin olağan örnekleme dizisi değişmez. Kontrol kareleri videoya girmez.
- `verify-temporal.py` poz, uyarlanmış GLB, ham ışık, ilk kare, görüntü
  özetleri, malzeme ve alfa eşleşmelerini denetler. Her kare yazılırken
  `Raw Beauty + denoiseDelta` yeniden kurulur. Her iki yöntem için aynı
  maskede, üç ardışık karenin 3 × 3 komşuluğunda aynı opak yuvada kalan
  pikseller kullanılır. `n66` baş ve gövde, `n71` sol, `n73` sağ göz küresidir.
- Doğrusal Y = 0,2126 R + 0,7152 G + 0,0722 B ve L = ln(1 + Y) için
  E(t) = L(t) − (L(t−1) + L(t+1))/2. Rapor E'nin kareli ortalama kökünü
  ve 100 × (1 − RMS_sonra/RMS_önce) değerini verir. Sıfır sabit veya
  doğrusal bir L dizisi için beklenen sonuçtur. Hareketli sahnede gerçek
  ışık ve hareket de ölçüme girer. Gözler ve baş için ayrı ayrı kamera ve ilgili eklem matrislerinin
  sabit kaldığı ve değiştiği üçlüler ayrıca raporlanır. Yalnızca sabit poz
  kontrolü örnekleme kaynaklı dalgalanmayı ayırır.
- Önce ve sonra MP4 dosyaları iki kat gösterim boyutundadır. Karşılaştırma
  videosu aynı zamanlı portreleri ve (140,104) başlangıçlı 168 × 60 göz
  kesitini 4 kat gösterir. FFmpeg uzunluk, hız, kare sayısı ve ses denetiminden
  sonra videoları tamamen çözer. `index.html` her iki PNG dizisini gömer.
  Boşluk tuşu ve ayırıcı ile kayıpsız kareler arasında geçiş yapılabilir.

### 24 Aralık 2026 · P44 sonucu

Render `938fbbd3` ile `88957d2e` arasında 144 eşleşmiş ham kare ve
değişmeyen alfa ile ölçüldü. Aşağıdaki yüzde, uzamsal OIDN'ye eklenen
zamansal adımın dalgalanmayı ne kadar azalttığını gösterir.

| Ölçüm | Baş ve gövde | İki göz | Sağ göz | Sol göz |
| --- | ---: | ---: | ---: | ---: |
| 144 kare, hareket ve ışık birlikte | %10,38 | %17,88 | %18,65 | %14,19 |
| 12 sabit poz, farklı tohumlar | %34,35 | %25,74 | %23,53 | %38,49 |

Baş ve gövde ölçümü çene sabitken %34,99 düştü, hareketliyken %3,72 arttı.
Göz ölçümü bakış hareketliyken %19,01 düştü, sabitken %2,14 arttı.
Bu alt gruplarda sahnenin nokta ışığı hareket etmeyi sürdürüyor.
Toplam doğrusal parlaklık %0,16 azaldı. Gözlerin en parlak pikselinin
ortanca Y değeri 21,09'dan 20,85'e indi. 44 ve 47. karelerde kapanan
gözlerin görünür iç yüzeyleri iki renderda da kayboldu. Sonuçlar tek
çekime aittir. Sabit örnekleme hatası, başka ışık düzenleri ve ani
yansımalardaki gecikme için ayrı değerlendirme gerekir.

## 26 Aralık · Temel Look At ve Toon kontrolleri

### L1–L5

Aşağıdaki iki senaryo önceden hazırlanmış Desktop test uygulamasında
çalışır. `CHORONO_DESKTOP_OUTPUT_ROOT` ile adayın yerel test dizinini
belirtin. Her çağrı ayrı ve geçici bir profil açar. Açılan projenin üzerine
yazmaz. İlk komut dış model gerektirmez. İkinci komut n69/n70 gözleri ve
n2 baş kemiğiyle hazırlanmış, Point konumu anahtarlı P44 test kopyasını kullanır.

```sh
node scripts/qa/v064-look-at.mjs
node scripts/qa/v064-look-at.mjs artifacts/QA64-Core/Ada/Ada-LookAt-Limits.chorono.json
npm test -- src/lib/model3d/links src/components/detail/model3d/ModelLookAtPanel.test.tsx src/lib/editor/history/historyPersistence.test.ts
```

- **L1 ve L2.** Pozun ileri ekseni +Z, hedef (4, 3, 1), sınırlar 7° ve
  8° olduğunda sonuç yatay 7°, dikey 8° olmalı. Dünya yönü U ve son
  birim bakış F için beklenen yukarı eksen normalize(U − F dot(U,F)).
  Altı ayrı yön seçeneğinde vektör farkı 1e−9 altında kalmalı.
- **L3 ve L4.** Yarım ve tam ağırlıkta eksen etrafındaki göreli dönüş,
  sınırlandırmadan önce ve sonra aynı kalmalı. Kutuda 0,4 Weight ve
  ikinci hedefle −X kaydedilir. Undo önceki hedef ve +Z'ye döner.
  Redo ikinci hedefi ve −X'i getirir. İki adım da 0,4 değerini korur.
- **L5.** Ada kopyasında Point'in XYZ anahtarları varken n2'den World'e
  geçiş reddedilir. Reddedilen işlem Undo adımı oluşturmaz. İki gözdeki
  Wire düğmeleri ve tek işlemle değişen yatay sınır doğrulanır.
- P44 üzerinde 768 × 432, 24 fps ve 144 karelik sessiz önizleme,
  10 yeniden açma örneği ve iki gözün anlık GLB dönüşleri kontrol edildi.
  Test kopyasında kullanılan açı sınırları diğer modellere atanmaz.

### TB-10 · Lamba ve nokta ışığı

Yukarıdaki gece deneyiyle üretilen dört eşlenik doğrusal kareyi karşılaştırın.

```sh
node scripts/qa/v064-ada/check-toon-energy.mjs "$OUT/Measured"
```

Araç tamamlanmış CPU karelerinin özetini, motoru, iş ayarlarını ve izin
verilen iki anahtar dışındaki bütün sahne alanlarını denetler. Her renk
kanalında `night − noPoint − noEmission + neither` sıfıra yakın olmalıdır.
İzin verilen yuvarlama farkı, kanaldaki en büyük mutlak değer ile 1'in
büyüğünün sekiz float32 epsilon katıdır. Alfa eşit olmalıdır. Doğrudan
ışık ile emisyonun ayrı ayrı pozitif katkı vermesi gerekir. Bu kontrol
ton eşlemeden önce yapılır. GPU PNG farkı ve WebGPU GI ayrı deneylerdir.

### TB-10 · Düşük örnekli CPU Toon

Yeni CPU Embree Toon işleri, kenar yumuşatma seçimi uygulandıktan sonra
piksel başına 2–16 örnekte `toon-tent-v1` kullanır. Dört ışın farklı
çeyreklere dağılır. Motor yarım piksel aralıklı mevcut kontur hücrelerini
görünür yüzey kimliğine göre ağırlıklandırır. Renk ve alfa komşu
piksellerden kopyalanmaz. Çizgi alanı Beauty, Outline ve açıkta kalan
dolaylı ışık katkısında ortaktır. Eski iş dosyasının örnekleyicisi korunur.

Bu seçim render işi hazırlanırken yapılır. Inspector, Timeline, FX, Wire,
State Machine, MCP ve SceneAPI için yeni bir sahne alanı eklenmedi.
Editörün CPU tek kare ve sekans çıktısı ile Render CLI aynı hazırlığı
kullanır. Kaydedilmiş sahnenin yeni render işi yeni seçimi alır. Player
ve SDK hazır kareleri oynatır. GPU önizleme, PBR, yüksek AA ve açıkça
seçilen analitik kontur çözücüsü kendi davranışlarını korur. İş düzeyindeki
yeni enum eski motorlarla açılamaz. Editor ve Render sürümünü eşleyin.

`NIGHT` yukarıdaki `night-controls.mjs` çıktısının 320 × 180 `night`
dizinidir. Yeni sonuç için boş bir üst dizin kullanın. İkinci komut
aynı karelerin kayıtlarını tekrar ölçer. 720p için aynı kontrol paketini
1280 × 720 hazırlayın. Sahne özeti hesaplanmadan önce tüm etkin kontur
kalınlıklarını 180p değerlerinin dört katına çıkarın. Kaynak 1080p ise
`night-controls.mjs` bu ölçeği iş yüksekliğinden zaten hesaplar.

```sh
QA=scripts/qa/v064-ada
CPU=../chorono-render/build/chorono-render
node "$QA/check-toon-tent.mjs" "$OUT/Low" "$CPU" "$NIGHT" > "$OUT/low.json"
node "$QA/check-toon-tent.mjs" "$OUT/Low"
node "$QA/check-toon-tent.mjs" --hd "$OUT/HD" "$CPU" "$NIGHT_HD" > "$OUT/hd.json"
```

Kabulde önceki sürüm `88957d2`, yeni sürüm `134ebfd`. Eski 4 örnekli
iş yeni motorda bayt düzeyinde aynı RGBA32F kareyi üretti. Araç iki
örnekleyiciyi tek yeni motorla da çalıştırır. Sahne, kamera, ışık,
poz, filtre ve iş ayarları eşit olmalıdır. Denetim tamamlanmış iş
kayıtlarını, kare özetlerini ve fiilen kullanılan örnekleyiciyi okur.

| Hata azalması | Tüm kare | Saç | Yüz | Lamba |
|---|---:|---:|---:|---:|
| 1280 × 720, 4 örnek, 32 örnekli referans | %56,64 | %53,82 | %58,25 | %56,73 |
| 320 × 180, 4 örnek, 128 örnekli referans | %60,07 | %57,00 | %64,59 | %59,10 |

Ölçüt görüntü dönüşümünden önce doğrusal, önceden alfa ile çarpılmış RGB
kanallarının ortalama mutlak hatasıdır. 720p çiftinde tohum 1, 180p
çiftlerinde 1, 19, 64 ve 132, referansta 912642 kullanıldı. Yeni kamera
örüntüsü bu pozda dört tohumda aynı çıktıyı verdi. 180p taramasında
2, 8 ve 16 örnek de her bölgede hata azalttı. 720p'de ortalama doğrusal
RGB referansın %0,52 altında, lamba bölgesinde %0,74 altında kaldı.
Tek kare deneyi, hareketli çekimlerdeki titreşimi veya her küçük parlak
detayın korunacağını garanti etmez. Nokta ışığı ve emisyon kontrolünde
en büyük doğrusal kalıntı 7,31 × 10⁻⁷ altındaydı. Alfa sabit kaldı.

## 27 Aralık · C1–C6 Toon konturları

Chorono Render `cd045e0` ile yeni CPU Toon işlerine, örnek sayısından
bağımsız olarak `quality.contourVersion = "continuous-ink-v1"` yazılır.
Önceki işte alan yoksa aynı örnekleyici ve eski kontur yöntemi kullanılır.
Aynı sahne dosyasından yeni render başlatıldığında yeni yöntem seçilir.
Eski motor yeni alanı kabul etmez. PBR işine, farklı filtreye veya CPU
dışındaki yerel işe bu alanın yazılması desteklenmez.

- C1 ve C4. Kalınlık çıkış pikseli cinsindendir. Yarım piksel ızgarada
  arama sınırı yukarı yuvarlanır, boya miktarı kesirli kalır. Eksenle
  hizalı kenarda iç bant kalınlığı `w + min(w,0.5)` olur. 0,504 piksel
  ayarı için 1,004 piksel beklenir. 4 ve 32 örnekte 0,49 / 0,50 / 0,51
  taraması sıçrama olmadığını sınar. Alpha ve Clean korunur.
- C2 ve C3. Aynı yüzeydeki kısa iç çizgilerde iki uç, teğet yönleri,
  yan boşluklar ve derinlik denetlenir. Dolgu kararı bir sonraki
  bağlantıya kaynak olamaz. Eşik çevresinde yumuşak geçiş ve komşu
  desteği kullanılır. Silüetler tek hücrede de kalabilir. Büyük
  açıklıklar ve farklı yüzeyler arasında bağlantı kurulmaz. Yöntem
  kısa, bilinçli bırakılmış boşlukları her zaman ayırt edemez.
- C5. Önceki karenin çizgi alanı mevcut çekim geçmişi üzerinden taşınır.
  Kesme sonrası ilk poz temiz başlar. Farklı kontur sürümlerinin geçici
  geçmişleri uyumsuzdur. Hareket deneyinde beyaz bir şerit 17 konumda
  kare başına 1/16 piksel ilerledi. 2 örnek ve 0,6 geçmiş ağırlığıyla
  ölçülen bant genişliği 1,00349–1,01386 piksel, en büyük merkez sapması
  0,173 piksel oldu. Bu ölçüm Ada animasyonunun tamamını kapsamaz.
- C6. WebGL2 Linear v5 geometri geçişinde aynı kurallar uygulanır.
  Mevcut v5 işlerinin yeniden renderı değişebilir. Diğer GPU profilleri
  ve geometri geçişi kullanmayan işler korunur. 320 × 180 gece karesinde
  Apple M2 ve CPU arasındaki ortalama mutlak fark 3,888/255, yüzde 95
  dilimi 19/255 oldu. Gece, silüet, normal, derinlik, kontursuz ve üç
  ışık varyantında alfa farkı sıfırdı. Görüntüler piksel düzeyinde farklıdır.

Bu alan iş hazırlanırken hesaplanır. Yeni bir sahne veya animasyon kanalı
eklenmedi. Inspector ve Timeline'daki mevcut malzeme kontrolleri geçerlidir.
FX, Wire Parameters, State Machine, MCP ve SceneAPI üzerinden yeni bir
profil anahtarı açılmaz. Önizleme, hazır çıktıyı kullanan Player, SDK
ve taşınabilir sahne biçimi değişmedi. CPU tek kare ve sekans işleri
aynı hazırlığı kullanır. İşin algoritma kaydı sürüm bilgisini taşır.

### Gece karesini tekrarlama

`NIGHT_HD` önceki bölümdeki 1280 × 720 paketidir. Kaynak paket
değiştirilmez. Önceki ve yeni yerel çalıştırılabilir dosyalar için
`OLD_CPU` ve `CPU` değerlerini belirleyin. Boş bir `CHECK` dizini kullanın.

```sh
mkdir "$CHECK"
printf '%s\n' '{"version":1,"passes":["clean","outline"],"bindings":{}}' > "$CHECK/passes.json"
node --input-type=module - "$NIGHT_HD" "$CHECK" <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const [src,out]=process.argv.slice(2)
const j=JSON.parse(readFileSync(join(src,'job.json')))
Object.assign(j.quality,{spp:4,seed:1,samplerVersion:'toon-tent-v1'})
delete j.quality.contourVersion
writeFileSync(join(out,'old.json'),JSON.stringify(j))
j.quality.contourVersion='continuous-ink-v1'
writeFileSync(join(out,'new.json'),JSON.stringify(j))
JS
"$OLD_CPU" render-data "$NIGHT_HD" "$CHECK/old.json" "$CHECK/Before" "$CHECK/passes.json"
"$CPU" render-data "$NIGHT_HD" "$CHECK/old.json" "$CHECK/Replay" "$CHECK/passes.json"
"$CPU" render-data "$NIGHT_HD" "$CHECK/new.json" "$CHECK/After" "$CHECK/passes.json"
node scripts/qa/v064-ada/check-continuous-ink.mjs "$CHECK"
```

Önceki motor `134ebfd`. Kamera, geometri, ışık, poz ve örnekleyici sabit.
Eski işin tekrarında Beauty, Clean ve Outline bayt düzeyinde aynı.
Yeni işte Clean aynı kaldı. Ağızda iki boş sütun sıfıra indi. En az
%50 örtülmüş komşu pikseller üzerinden sağ ve sol köşe arasında yol
bulundu. Kontur alfa toplamı tüm karede %18,62, saçta %6,03, lamba
çevresinde %20,29 azaldı. Bunlar çizginin kapladığı alanı ölçer.
Gürültü oranı veya kalite puanı olarak yorumlanmamalıdır.

## 27 Aralık · Yıldızlı Zarf hareketli kontur testi

Tam çekim, 13 saniye ve 24 kare/sn hızdaki 312 pozun tümünü kapsar.
Kaynak olarak `Ada-Yildiz/Cizgi` içindeki 36 GLB'li oda, Ada, ip ve zarf
klipleri, sekiz kamera hareketi, göz kırpma ve abajur zamanları kullanılır.
Eski filmin özel renk betiği, tozu ve alan derinliği bu testte kapalı.
WebGL2 geometri profili yarı saydam yüzeyi kabul etmediği için iki geçici
kopyada da `glass` opaklığı sıfır. Kaynak dosyalar salt okunur.
Ses, yerel Ada-Cizgi.mp4 içinden aynı AAC paketleriyle alınır.

İki kol da 1280 × 720, standart AA, WebGL2 Linear v5, 1080p kalınlığın
2/3'ü, %5 derinlik ve 65° normal eşiğini kullanır. Önceki Render
`cd045e0`, yeni Render `788a209`. Yeni sürümde her poz ±1/8 piksel
ofsetlerin dört birleşiminde kendi geometrisini örnekler. Renk, sahip,
derinlik ve çizgi birleştirme testleri ayrı yapılır. Aynı pozdaki dört
örtü tek bir kontur olarak uygulanır. Ayrıntılar kardeş Render deposunun
`docs/TOON_EDGES.md` belgesinde. Üretim yolunda kare geçmişi, optik akış
ve ek görüntü okuması yoktur.

### Tekrarlama

Editor kökünden çalıştırın. Kardeş Render deposunda iki commit'e erişim,
Electron, esbuild ve donanım WebGL2 gereklidir. Editor tarafında Playwright
Chromium, FFmpeg, ffprobe ve Python ortamında NumPy ve OpenCV gerekir.
Ölçümde NumPy 2.4.4 ve OpenCV 5.1.0 kullanıldı. `CIZGI` özgün film
klasörüdür. Her çalışma için ayrı bir çıktı dizini kullanılır.

```sh
set -e
QA="$PWD/scripts/qa/v064-ada"
OUT=$(mktemp -d "$PWD/artifacts/InkMotion.XXXXXX")
(cd ../chorono-render && node scripts/check-geometry.mjs)
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" Before
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" After
python3 "$QA/verify-contour-motion.py" "$OUT" "$OUT/metrics.json"
node "$QA/contour-videos.mjs" "$OUT" "$CIZGI/Ada-Cizgi.mp4" "$OUT"
node "$QA/contour-detail.mjs" "$OUT" "$OUT"
```

Yakalama betiği iki geçici CLI derlemesine aynı çekim ve ölçüm kodunu
ekler. Önceki geometri modülünü Git'ten okur. Pozlar ve çekim kaynakları
doğrulanır. PNG, kontursuz RGBA özeti, parlaklık ve alt satırdan başlayan
kontur alfası ayrı yazılır. Her iki paket ve sahne, ölçülen sürümlerle
bayt düzeyinde karşılaştırıldı. Her karenin kontursuz RGBA özeti eşleşti.
22–62 arasındaki çizgisiz yıldız planında 41 PNG de birebir aynı.

### Ölçüm ve yorum

- Kesmeler 22, 63, 102, 137, 186, 219 ve 244. Plan içinde kalan 296
  üçlüden 257'sinde kontur var. Kontursuz renkten DIS Fast ile ileri
  ve geri akış çıkarılır. En çok 0,75 px dönüş hatası ve 14/255 parlaklık
  farkı kabul edilir. En az bir kolda üçlü boyunca en az bir kez 32/255
  örtü görülen 21.325.993 ortak piksel konumu değerlendirilir.
- Örtü A için komşular orta kareye taşındıktan sonra
  `E = A(t) − (A(t−1) + A(t+1))/2`. Sabit ve doğrusal dizi için E = 0.
  Bir karelik kayıpta iki komşu en az 102/255, orta kare en çok 30/255.
  Ters koşul bir karelik belirmeyi ölçer. Sayım piksel ve kare çiftleri
  üzerindedir. Akış tahmini, örtülme ve gerçek şekil değişimi sonucu
  etkileyebilir. Ölçüm tek tek kopmuş çizgilerin sayısını vermez.

| Ölçüm | Önce | Sonra | Azalma |
| --- | ---: | ---: | ---: |
| RMS(E) | 0,13389 | 0,09106 | %31,99 |
| Bir karelik kayıp | 63.913 | 2.848 | %95,54 |
| Bir karelik belirme | 80.241 | 5.400 | %93,27 |
| Yüz ve saç çevresinde kayıp | 2.058 | 175 | %91,50 |
| Abajur çevresinde kayıp | 3.783 | 121 | %96,80 |

Son iki satır 63–101 ve 137–185 planlarında sol üst kökene göre sabit
[x0,x1) × [y0,y1) pencereler kullanır. Portre [50,600) × [65,590),
lamba [765,1180) × [0,450). Yakındaki nesneler dahildir.
Toplam alfa %0,035 arttı. En fazla kalan kayıp 221. karede 53 piksel.
Apple M2 üzerinde tek çalıştırmada yakalama ve PNG üretimi ortancası
139,4 ms'den 200,3 ms'ye yükseldi. Süreler makine yüküne bağlıdır.

Üç sesli dosya 312 kare ve 13 saniyedir. Karşılaştırmada alt sıra
2× ayrıntıyı gösterir. Sessiz yavaş çekimde 78, 137, 219 ve 267'den
başlayan 24'er poz üç kat süreyle gösterilir. Alt sıra doğrudan kontur
alfasıdır. Dört dosyanın tamamı çözüldü ve kare sayısı doğrulandı.

Değişiklik yalnızca mevcut WebGL2 Linear v5 geometri geçişinden geçen
önizleme ve çıktı içindir. CPU, PBR ve diğer GPU profilleri korunur.
Kaydedilen alan, işlem veya olay eklenmedi. Inspector, Timeline, FX,
Wire Parameters, State Machine, MCP, SceneAPI ve Player sözleşmeleri
aynı kalır. Kaydedilmiş sahnenin yeni v5 renderında bu hesap kullanılır.

## C8 · Pelüş yüzeyi, Toon görünümü ve süre

C7 denemesi filmin özel renk ve odak işlemlerini devre dışı bırakmıştı.
C8'de iki kol da doğrulanmış orijinal sahnenin cel renk basamaklarını,
göz ve ten gölgelendirmesini, hareketli ışığını, temas gölgelerini, tozunu
ve odak efektini kullanır. Orijinal shader ışık birimlerine dönüş yalnızca
bu test derlemesindedir. Göz kapağı türevi koşullu dallanmadan önce
hesaplanır. Çift çizimden kaçınmak için filmin eski son kontrast çizgisi
çıkarılır. Çizgileri WebGL2 Linear v5 üretir. Yarı saydam cam her iki
kopyada da görünmez. Kaynak dosyalar değiştirilmez.

### Yeniden üretim

C7 bölümündeki bağımlılıkları ve film dizinini kullanın. Önceki
geometri ve kontur kodu Render `788a2099` sürümünden, sonraki kod
`7806137f` sürümünden gelir. Ayrı görünüm karşılaştırması için son
komuta isteğe bağlı olarak önceki C7 çıktısının `After/frames` klasörünü
ekleyin. Bu üçüncü kaynak ölçüme girmez.

```sh
QA=scripts/qa/v064-ada
OUT=$(mktemp -d "$PWD/artifacts/ToonMotion.XXXXXX")
(cd ../chorono-render && node scripts/check-geometry.mjs)
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" Before toon
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" After toon
python3 "$QA/verify-contour-motion.py" "$OUT" "$OUT/metrics.json" --plush
node "$QA/contour-detail.mjs" "$OUT" "$OUT" plush
node "$QA/contour-videos.mjs" "$OUT" "$CIZGI/Ada-Cizgi.mp4" "$OUT"
```

İki kol için aynı 312 poz, 24 kare/sn, 1280 × 720, dört sabit faz,
%5 derinlik ve 65° normal eşiği kullanıldı. Kontur öncesi RGBA özetleri
312 pozda da aynı. Yıldız planındaki 41 PNG birebir eşleşti. Aynı hareket
telafisi ve eşiklerle yedi konturlu planın ve beş ayrıntı penceresinin
her birinde RMS, tek karelik kayıp ve belirme azaldı. 219–243 arasındaki
25 kare için soldan ve yukarıdan piksel cinsinden yarı açık pencereler
ayıcık [670,976) × [142,560), tavşan [195,659) × [115,610) ve ayıcığın
alnı [700,893) × [213,309). Pencereler komşu yüzeyleri de kapsar.
Alın ayıcık penceresinin içindedir. Sayılar toplanmamalı.

| Bölge | Tek karelik kayıp | Tek karelik belirme | RMS azalması |
| --- | ---: | ---: | ---: |
| Film | 5.096 → 4.375 | 10.901 → 9.474 | %2,92 |
| Ayıcık | 283 → 149 | 715 → 358 | %13,32 |
| Ayıcığın alnı | 61 → 31 | 222 → 129 | %11,13 |
| Tavşan | 238 → 134 | 335 → 241 | %8,14 |
| Portre | 468 → 458 | 2.170 → 2.112 | %1,52 |
| Abajur | 302 → 282 | 290 → 271 | %0,95 |

26.734.165 geçerli piksel ve kare çifti üzerinde RMS 0,10076'dan
0,09781'e indi. Filmin toplam kontur örtüsü %4,81 azaldı.

Süreler Apple M2 üzerinde donanım WebGL2 ile tek tam koşuda ölçüldü.
Ortanca kare süresi 220,25 ms'den 172,65 ms'ye (%21,61), pelüş planında
229,50 ms'den 180,80 ms'ye (%21,22), tüm karelerin toplamı 77,59 sn'den
56,63 sn'ye (%27,01) indi. İlk karenin maliyeti toplam süreye dahil. Ölçüm
`captureFrame` ve PNG hazırlığını kapsar. Sahne yükleme, süreçler arası
aktarım, diske yazma ve video kodlama hariçtir. Sistem yükü değişebilir.
Görsel fark ve sayılar yalnızca bu film ve çözünürlükte ölçüldü.
İnce kıvrımların bazıları zayıflayabilir. Geçmiş kareler kullanılmaz.

Kısa videoda aynı 25 poz, ayıcığın başı, tavşan ve gövde için üç kez
gösterilir. Her poz üç kare sürer. Alt sırada gerçek kontur alfası vardır.
Dört tam uzunluklu MP4 özgün AAC sesini korur. 1920 × 1080 karşılaştırma
düzeninde üst sıra tüm kadrajı, alt sıra 2× kesiti gösterir.

C8, C7 ile aynı önizleme ve dışa aktarma yollarına uygulanır. Inspector,
Timeline, FX, Wire Parameters, State Machine, MCP, SceneAPI, Player ve
kaydetme/açma için yeni ayar, komut veya olay yoktur. Stil uyarlaması
Ada'nın test sahnesine aittir. Yüzey denetimi ve GPU hedeflerinin tekrar
kullanımı Linear v5 geometrik konturları olan tüm modeller için geçerlidir.

## C9 · Ardışık karelerde kontur kararlılığı

C8 pelüş testindeki film, ayarlar, ışık ve renk katmanları aynıdır.
Önceki motor `7806137f`, yeni motor `3f1158e5`. Önceki kareden
yalnızca doğrulanmış çizgi örtüsü alınır. Kemiğin veya kameranın
hareketiyle geriye taşınan yüzeyde kimlik, derinlik ve güncel komşu
çizgiler denetlenir. Her planın başında yeni bir geçmiş başlar.
Kurallar Render deposunun `docs/TOON_EDGES.md` belgesindedir.

```sh
set -e
QA=scripts/qa/v064-ada
OUT=$(mktemp -d "$PWD/artifacts/StableInk.XXXXXX")
(cd ../chorono-render && node scripts/check-geometry.mjs)
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" Before stable
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" After stable
python3 "$QA/verify-contour-motion.py" "$OUT" "$OUT/metrics.json" --plush
node "$QA/contour-detail.mjs" "$OUT" "$OUT" motion
node "$QA/contour-videos.mjs" "$OUT" "$CIZGI/Ada-Cizgi.mp4" "$OUT"
```

Tam film Electron ve WebGL2 ile sekiz planda donanım üzerinde
render edildi. 312 pozun kontur öncesi RGBA özeti iki kolda eşit.
22–62 arasındaki 41 yıldız karesi birebir aynı. C7'de tanımlanan
hareket telafisi, veto ve parlaklık eşikleri değişmedi. 296 üçlüde
26.401.795 geçerli piksel ve kare çifti kullanıldı. Ölçüm hareket
tahminine dayanır. Pencereler tüm komşu nesneleri de içerir.

| Bölge | Tek karelik kayıp | Tek karelik belirme | RMS azalması |
| --- | ---: | ---: | ---: |
| Tam film | 4.375 → 1.419 | 9.474 → 4.472 | %15,67 |
| Portre | 458 → 281 | 2.112 → 1.759 | %9,51 |
| Abajur | 282 → 42 | 271 → 13 | %14,29 |
| Ayıcık | 149 → 8 | 358 → 11 | %36,79 |
| Ayıcığın alnı | 31 → 0 | 129 → 2 | %48,20 |
| Tavşan | 134 → 4 | 241 → 0 | %30,23 |

RMS 0,09858 → 0,08313. Toplam örtü %0,091 arttı. Hızlı hareketlerde
özellikle saç ve omuzda anlık çizgi değişimleri kalıyor. 720p'de M2
üzerinde bir koşuda kare yakalama ve PNG hazırlama ortancası 172,65 →
178,50 ms, toplamı 56,63 → 57,07 sn. Aktarım ve kodlama hariç.
Üç tam video 312 kare, 13 sn, 24 kare/sn. Sesler özgün AAC ile aynı.
Sessiz ayrıntı videosunda 78, 138, 219 ve 267'den başlayan 24'er
poz üçer kare gösterilir. Alt sırada kontur katmanı yer alır.

Bağımsız ortografik deneyde 33 adımda 1/16 px/kare hızla hareket
eden kıvrımın beklenen merkezi 32 + (i + 0,5)/16. Toplam karesel
ikinci fark 1,00001 → 0,04990. Merkez hatası en çok 0,057 px,
2,5 px çizginin ölçülen genişliği 2,451–2,537 px. Kemik ve nesne
hareketleri aynı merkezleri verdi. Bu tek çizginin sonucu bütün film
için bir hata sınırı oluşturmaz.

### Desktop kuyruk doğrulaması

`RUNTIME` güncel `bundleCapture` çıktısı, preload, hazırlık işçisi,
vendor ve yerel araçları içeren çalışma dizinidir. `POSES`, geçici
sahneler oluşturan önceki Ada zaman testiyle kaydedilmiş sıkıştırılmış
GLB pozlarının dizinidir. Çalıştırılabilir Electron yolunu platforma
göre seçin. Çıktı dizini yeni olmalıdır.

```sh
node_modules/.bin/electron "$QA/check-contour-session.cjs" "$RUNTIME" "$POSES" "$OUT/frozen"
```

Bu ayrı test sekiz pozda gerçek `renderFrame`, hazırlık işçisi,
yalıtılmış pencere ve dokuz sabit çizim grubu kullanır. Test paleti
yalnız geçici GLB kopyalarına uygulanır. Aynı pozun geçmişli ve kesme
sonrasındaki sonuçları farklı, tekrarlanan üç pozun PNG özetleri
birebir aynı olmalıdır. İş, kesme ve devam etme sınırları için
`packages/desktop/render/README.md` ve `shotHistory.test.cjs` geçerlidir.

## C10 · Hızlı saç ve omuz hareketi

C9 `3f1158e5` ile C10 `8248c8f` aynı Toon filminde karşılaştırılır.
Render `aa23305` ayrıca bağımsız WebGPU deneyini içerir. Her iki
kolda da ardışık poz geçmişi açıktır. C8'in renk, ışık, sahne ve
cam kısıtları geçerlidir. Önceki sürümün uzamsal ve zamansal
gölgelendiricileri aynı Git revizyonundan yüklenir. Aynı kaynaktan
önceden üretilmiş C9 son kare dizisi de ilk kol için kullanılabilir.

Örtünün bir bölümü saça, bir bölümü omuza aitken merkez örneğinin
hareketi yanlış yüzeyden gelebilir. Motor çizginin en fazla katkı
veren yakın örneğinden kimlik, derinlik ve hareketi birlikte alır.
Hızlı geçişlerde o karede zaten boyalı olan, rengi uyuşan piksellerin
örtüsünü sınırlı biçimde dengeler. Bu son düzeltme geçmişe yazılmaz.
Hareketli çizgi kenarlarında küçük bir kontrast kaybı olabilir.
Formüller ve geçersiz kılma koşulları Render deposundaki
`docs/TOON_EDGES.md` dosyasındadır.

```sh
set -e
QA=scripts/qa/v064-ada
OUT=$(mktemp -d "$PWD/build/fast-ink.XXXXXX")
mkdir "$OUT/hd" "$OUT/video"
for group in Before After
do
  node "$QA/contour-capture.cjs" "$CIZGI" "$OUT" "$group" fast
  node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/hd" "$group" fast1080
done
python3 "$QA/verify-contour-motion.py" "$OUT" "$OUT/video/metrics.json" --fast
python3 "$QA/verify-contour-motion.py" "$OUT/hd" "$OUT/video/metrics-1080p.json" --fast1080
node "$QA/contour-videos.mjs" "$OUT" "$CIZGI/Ada-Cizgi.mp4" "$OUT/video" --fast
node "$QA/contour-detail.mjs" "$OUT" "$OUT/video" fast
node "$QA/contour-detail.mjs" "$OUT/hd" "$OUT/video" fast1080
```

720p'de sekiz planın 312 karesi, 1080p'de 63–101 ve 137–185
aralığındaki 88 özgün poz yeniden çizilir. İkinci testte 39. dosya
137. kaynak karesidir. Ölçümde planlar arasında optik akış kurulmaz.
Her planın ilk PNG'si ve kontur örtüsü iki sürümde birebir aynı olmalı.
Renk özeti her karede eşleşmelidir. 720p'de 41 kontursuz yıldız karesi
ek kontroldür. Eşikler C7 ile aynıdır. Her etkin planda toplam örtü
sapması en çok %2 olmalı. Hiçbir pencerede RMS artmamalı. Tam ölçüm,
portre, saç tepesi, ense ve omuzda kayıp, belirme ve RMS ayrı ayrı
düşmelidir. C8 ve C9'un `--plush` testi mevcut eşiklerini korur.

| Çözünürlük ve alan | Tek karelik kayıp | Tek karelik belirme | RMS azalması |
| --- | ---: | ---: | ---: |
| 720p tam film | 1.419 → 792 | 4.472 → 3.582 | %21,03 |
| 720p saç tepesi | 67 → 39 | 333 → 242 | %21,95 |
| 720p ense | 91 → 50 | 765 → 620 | %16,62 |
| 720p omuz | 162 → 88 | 1.043 → 828 | %17,70 |
| 1080p iki plan | 1.048 → 716 | 3.828 → 3.186 | %20,86 |
| 1080p saç tepesi | 51 → 38 | 558 → 449 | %18,54 |
| 1080p ense | 218 → 154 | 1.947 → 1.656 | %14,02 |
| 1080p omuz | 291 → 234 | 2.064 → 1.761 | %14,23 |
| 1080p yüz | 17 → 5 | 56 → 38 | %11,57 |

Sayılar hareket telafisinden sonra eşik aşan piksel örnekleridir.
Pencereler kısmen örtüşür. Örtülme ve akış tahminindeki hata da
sayımlara girebilir. Tam filmde toplam çizgi örtüsü %0,30 azaldı.
1080p iki planda %0,38 arttı. Orijinal ses yalnız tam film ve yan
yana filmde korunur. 720p ayrıntıda üst sıra renk, alt sıra çizgidir.
1080p ayrıntıda iki planın 960 × 1008 piksellik sol kısmı, üstten
72 piksel çıkarılarak özgün boyutta yan yana gösterilir. Her iki
ayrıntı da sessizdir ve her poz üç kare boyunca korunur.

M2'de tam filmde kare yakalama ve PNG hazırlığının ortancası C9'da
178,5 ms, ilk C10 koşusunda 186,1 ms, ikinci C10 koşusunda 192,5 ms.
İlk kareler sırayla 2,19 sn, 21,40 sn ve 15,17 sn. Toplam yakalama
süreleri 57,07 sn, 81,67 sn ve 78,95 sn. Soğuk başlangıç ve eşzamanlı
işler süreleri etkileyebilir. Aktarım, hazırlık işçisi ve film kodlama
ölçüme dahil değildir. İki C10 koşusunda 312 PNG, çizgi örtüsü,
kılavuz ve gölgelendirme özeti birebir eşleşti.

Süre kontrolünde 720p'deki aynı iki plan ayrı bir dizinde art arda
işlendi. Her kolda 88 PNG, örtü ve renk özeti tam filmdeki kaynak
numarasıyla eşleştirildi. Ortanca 181,10 → 185,25 ms. İlk kare
4.095,5 → 2.433,2 ms. İlk kareyi çıkarınca kalan 87 pozun toplamı
16,95 → 16,84 sn. Bu tek karşılaştırmadan genel hızlanma çıkarılamaz.

```sh
mkdir "$OUT/speed"
poses=$(python3 -c 'print(",".join(map(str,[*range(63,102),*range(137,186)])))')
for group in Before After
do
  node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/speed" "$group" fast "$poses"
done
```

`node scripts/check-geometry.mjs` Render deposunda yön değiştiren
kemikli bir kıvrımın beklenen ekran konumunu 33 pozda sınar. 7 ± 1/16
px/kare hızda karesel ikinci fark toplamı bağımsız çizimde 1,00001,
takipli çizimde 0,05359 çıktı. En büyük konum hatası 0,060 pikselin
altında. Yavaş hareket ve kesme kontrolleri de geçerlidir.

Desktop aynı işin bir sonraki isteğini `cli-finish` yanıtında bekler.
Son pozdan sonra yeni `cli-load` gönderilmez. Yukarıdaki sekiz pozluk
Desktop testi dokuz grup, üç tekrar ve kapanışı kapsar. Değişiklik
ardışık GPU Linear Toon işlerindedir. Bağımsız önizleme, tek kare,
WebP, CPU, Player ve SDK'nın mevcut davranışları korunur. Yeni sahne
alanı, kullanıcı ayarı, kalıcı önbellek, komut veya olay eklenmez.
Inspector, Timeline, FX, Wire, State Machine, MCP ve SceneAPI aynı
sahneyi ve ayarları kullanır. Kaydetme, yeniden açma ve Undo biçimi
değişmez.

### TB-10 · Yüz ve ışık kontrolleri

```sh
R=../chorono-render
"$R/node_modules/.bin/tsx" "$QA/face-light-controls.mjs" artifacts/tb/pairs/3authored "$RUNTIME" "$R/build/chorono-render" "$OUT/face"
(cd "$R" && node scripts/check-diffuse-bvh.mjs && node scripts/check-diffuse-maps.mjs)
```

Tek modelli, tek malzeme yuvalı 3. pozda yönlü ana ışık kullanılır.
Özgün yüz yuvasında gölge alma kapalıdır. Sekiz geçici sahnede ortak
başlangıç için yuvanın iki izni de açılır. İki motorun her birinde tüm
yüzü korumak yüz SDF'sini silmekle aynı RGBA'yı verdi. Gölge verme veya
alma iznini modelde ya da yuvada kapatmak o motorun gölgesiz sonucuna
döndü. 320 × 180'de en az bir kanalda 8 seviye değişen opak piksel
sayısı SDF için CPU 50, GPU 39, öz gölge için CPU 120, GPU 173.
Öz gölge merkezleri sol üstten piksel olarak CPU için x=58,22 ve y=72,70,
GPU için x=59,60 ve y=74,92. Motorlar arası gölge geçişi ve kapsama farkı açık.

WebGPU deneyi 4.096 alıcı, üç kaplama türü, 1/2/4 sekme ve iki poz
kullanır. Her poz çifti sonunda ilk poz tekrar edilir. 18 ölçümde
tüm isabet sayıları bağımsız CPU düzlem hesabıyla eşit. Doğrusal RGB
kanalında en büyük mutlak hata 0,00001079. Bu deney ham yayınık
ışığı ölçer. Üretim CPU görüntüsüyle tam eşlik, filtreli GI ve
hareket geçmişi ayrıca doğrulanmalıdır.

## C11 · CPU ve GPU Toon öz gölgesi

Render `aa23305` ile `962763a` aynı poz, kamera, kontur, ışık ve malzeme
ayarlarında sınandı. `shadow-portrait.mjs` 3. pozun özgün ışığını korur.
86. pozda ayrı bir stüdyo kontrolü için ortam rengini [0.826, 0.789, 0.9]
ve yönlü ana ışığı 1.05 yapar. Her iki kopyada da yüz yuvası gölge alır.
Kaynakta gölge alma kapalıdır. Bu seçim sadece yerel sahne kopyalarını
etkiler. Editör izinleri kendiliğinden açmaz.

Önce iki sürümün CPU ikililerini ve ayrı WebGL2 çalışma klasörlerini
hazırla. `OLD_CPU`, `NEW_CPU`, `OLD_GPU`, `NEW_GPU` bu dört yolu gösterir.
`PAIRS` altında 3authored ve 86authored istekleri bulunur. `OUT` için
boş bir klasör kullan. Electron donanım hızlandırması ve FFmpeg gerekir.

```sh
set -e
unset ELECTRON_RUN_AS_NODE
QA="$PWD/scripts/qa/v064-ada"
TSX="$PWD/../chorono-render/node_modules/.bin/tsx"
"$TSX" "$QA/shadow-portrait.mjs" "$PAIRS/3authored" "$OUT/portrait" 3
"$TSX" "$QA/shadow-portrait.mjs" "$PAIRS/86authored" "$OUT/portrait86" 86
for side in Old New; do
  if [ "$side" = Old ]; then
    cpu="$OLD_CPU"
    gpu="$OLD_GPU"
  else
    cpu="$NEW_CPU"
    gpu="$NEW_GPU"
  fi
  node_modules/.bin/electron "$QA/check-toon.cjs" "$gpu" "$OUT/portrait" "$OUT/$side" "$cpu" lit off clean cleanOff
  node_modules/.bin/electron "$QA/check-toon.cjs" "$gpu" "$OUT/portrait86" "$OUT/${side}86" "$cpu" lit off
  for key in lit clean cleanOff; do
    dir="$OUT/portrait/$key"
    mkdir -p "$OUT/${side}2/$key"
    "$cpu" render "$dir" "$dir/job-2.json" "$OUT/${side}2/$key/cpu"
    if [ "$side" = Old ]; then
      "$cpu" render "$dir" "$dir/job-128.json" "$OUT/Ref-$key"
    fi
  done
done
node "$QA/compare-toon-shadows.mjs" "$OUT" "$OUT/metrics.json"
"$TSX" "$QA/face-light-controls.mjs" "$PAIRS/3authored" "$NEW_GPU" "$NEW_CPU" "$OUT/shadow"
```

`compare-toon-shadows.mjs` önce `toon-capture.mjs` ile iş durumunu,
sahne özetini, örnek sayısını, yerel motoru ve ham RGBA32F bütünlüğünü
doğrular. Karşılaştırma PNG gösteriminde, ortak tam opak piksellerde
0–255 RGB seviyelerindedir. Öz gölge farkı her motorda gölge kapalı
renkten gölge açık rengi çıkararak ölçülür. Bu iki farkın ortalama
mutlak sapması konturun ve temel rengin etkisini büyük ölçüde ayırır.
CPU 2 ve 4 SPP için kontursuz öz gölge RMSE değeri aynı sahnenin 128
SPP, tohum 9071, eski karma örnekleyicili CPU görüntüsüne göre alınır.
Bu bir görüntü hatası ölçüsüdür. Zaman içindeki varyansı ölçmez.

| Ölçüm | Önce | Sonra |
| --- | ---: | ---: |
| Poz 3, 560 × 448, yüz öz gölge farkı | 3,2965 | 0,7594 |
| Poz 3, kontursuz yüz öz gölge farkı | 3,5486 | 0,8202 |
| Poz 3, yanakta en az 8 seviye ayrılan pikseller | 142 | 3 |
| Poz 86, 720 × 576, yüz öz gölge farkı | 3,1082 | 0,6175 |
| Poz 3, CPU 2 SPP öz gölge RMSE | 1,7829 | 1,7021 |
| Poz 3, CPU 4 SPP öz gölge RMSE | 1,1113 | 1,0454 |

Poz 3, saç altı kesitinde x=288…299 ve y=173…201. Kontursuz farkta
en güçlü kanalı izle. Her sütundaki en yüksek gölge değerinden sonra
%90, %50 ve %10 seviyelerinin ilk inişlerini piksel merkezleri arasında
doğrusal ara değerle bul. 12 sütunun ortanca %90–10 genişliği GPU'da
16,87 → 1,49 px, CPU'da 1,59 → 1,59 px. %50 konum farkı 1,94 → 0,21 px.
128 SPP referans genişliği 1,64 px. Bu kesitte yeni iki motor arasında
hem genişlik hem merkez farkı 0,5 pikselin altında kalmalıdır.

Her iki pozda da önceki ve yeni alfa ile gölge kapalı RGBA aynı.
320 × 180 bağımsız izin kontrolünde model ve yuva verme/alma kapıları
ve tam yüz koruması geçti. C10'daki 120 CPU ve 173 GPU öz gölge pikseli
C11'de 120 ve 132 oldu. Bu küçük kontrol önceki karma örnekleyicisini
korur. Yakın planlarda CPU `toon-tent-v1`, `continuous-ink-v1`, GPU
Apple M2 üzerinde WebGL2 Linear v5 ve standart AA kullanır. Poz 3,
4 SPP, 3 iş parçacığı, üçer koşuda yerel render ortancası 5,11 → 4,84 s.
Her sürüm kendi üç koşusunda aynı ham görüntüyü verdi. Süre örnekleri
örtüşür. Genel performans sonucu için daha geniş sahne seti gerekir.

Motor düzeltmesi, önizleme ve dışa aktarımdaki mevcut gölge izinlerini
kullanır. Kayıt ve yeniden açma biçimi, Inspector, Timeline, FX, Wire
Parameters, State Machine, MCP, Script ve Player alanları değişmez.
Bu kabul yönlü ışığın öz gölgesini kapsar. Tüm çekimlerde doğrudan
ışık eşliği, hareketli gölge kararlılığı ve WebGPU GI ayrı ölçümlerdir.

## C12 · Hareketli Toon gölgeleri

Render `962763a` ve `f1a4e8f` için aynı sekiz plan, 312 kare ve 24 fps
kullanılır. `CIZGI` C10'daki doğrulanmış özgün film klasörüdür. Tam
film iki sürümde de aynı kamera, ışıklar, kapalı yarı saydam cam, göz
hareketi, karakter paleti, toz ve görüntü işlemlerini kullanır. Yüzdeki
ana ışığın gölgesi kaynakta kapalıdır. Gölgeli pencere ışığının 2048²
haritası ve 4 texel yarıçapı sabittir. Bu kol iki farklı yönlü gölge
filtresini karşılaştırır. 64 eşit alanlı Vogel disk örneği üçüncü bir
kontroldür. Karşılaştırma sadece yüzü kapsamaz.

İkinci kol 63–101 ve 137–185 aralıklarındaki 88 özgün hareketli pozu
ve kamerayı kullanır. Test kopyasında çevre geometrisi kaldırılır.
Yalnız Ada, göz hareketleri, özgün kaplama ve Linear Toon malzemesi kalır.
Ana ışığın yönü korunur, gölge verme açılır, şiddeti 1,05 ve dolgu 0,16
yapılır. Ortam rengi [0.826, 0.789, 0.9]. Aynı ayarlarla gölgesiz, C11
1024², C11 2048², C11 4096² referans ve C12 2048² kolları alınır.
C11 2048² kolu harita boyutundan bağımsız katkıyı ölçer. Başlangıç
ve bitiş pozlarında kesme üzerinden hareket tahmini yapılmaz.

```sh
set -e
QA=scripts/qa/v064-ada
OUT=$(mktemp -d "$PWD/build/shadow-motion.XXXXXX")
mkdir "$OUT/video"
for folder in film studio key equal tight off ref replay
do
  mkdir "$OUT/$folder"
done
for side in Before After
do
  node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/film" "$side" shadow
  node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/off" "$side" fringeOff
done
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/studio" Before shadowRef
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/key" Before fringe
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/equal" Before fringe2x
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/ref" Before fringeRef
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/tight" After fringe
node "$QA/contour-capture.cjs" "$CIZGI" "$OUT/replay" After fringe
for image in "$OUT/tight/After/frames/"*.png*
do
  cmp "$image" "$OUT/replay/After/frames/$(basename "$image")"
done
for mode in film portrait
do
  python3 -B "$QA/verify-shadow-motion.py" "$OUT" "$OUT/video/$mode.json" "$mode"
done
node "$QA/contour-videos.mjs" "$OUT/film" "$CIZGI/Ada-Cizgi.mp4" "$OUT/video" --shadow
node "$QA/shadow-detail.mjs" "$OUT" "$OUT/video"
```

### Ölçüm

Donanım Apple M2, WebGL2 Linear v5, standart AA, 1280 × 720.
`motion_guide.py` önceki kontur kontrolünün çift yönlü hareket
doğrulamasını paylaşır. Her kolun kontur öncesi parlaklığı ile referans
arasındaki işaretli fark e olsun. Ölçülen değer
`RMS(e[t] − (warp(e[t−1]) + warp(e[t+1])) / 2)`. Birim 0–255 ekran
seviyesidir. Aynı OpenCV DIS akışı iki kola uygulanır. Gidiş dönüş hatası
0,75 pikseli veya parlaklık farkı 14 seviyeyi aşan eşleşmeler dışlanır.
En az 8 seviye değişim bir sıçrama sayılır. Tam filmde referans kılavuz
kullanılır. Portrede kılavuz gölgesiz pozdur. [290,675) × [220,495)
penceresinde cilt rengine yakın, 3 × 3 komşuluğunda referans gölge
aralığı en az 12 olan pikseller ölçülür. Bu bölge saçın yüz üzerindeki
etkisini örnekler. Elle etiketlenmiş saç maskesi değildir. Gölge sınırı
uyuşmazlığı, 16 seviyelik kararma eşiğinde referanstan farklı sınıfa
düşen piksel-kare sayısıdır.

| Ölçüm | C11 | C11 aynı boyut | C12 |
| --- | ---: | ---: | ---: |
| Tam film titreşim RMS | 0,17124 | 0,17124 | 0,08347 |
| Tam film sıçrama | 504 | 504 | 0 |
| Portre titreşim RMS | 7,656 | 5,323 | 4,204 |
| Portre sıçrama | 25.318 | 13.048 | 8.723 |
| Portre gölge sınırı uyuşmazlığı | 17.807 | 7.019 | 4.735 |

Her planın titreşim RMS değeri ayrıca karşılaştırılır. Gölgesiz 88 PNG,
iki filmde 312 kontur düzlemi ve test portrelerinin kontur düzlemleri
birebir eşleşti. C12 tekrarında 88 görüntü ve kontur verisi aynı.
`Ada-Golge-Yakin.mp4` her pozu üç kez gösterir. Alt şeritlerde
4096² gölge haritasına göre mutlak parlaklık farkı altı kat gösterilir.
Tam filmler ve yan yana video aynı 13 saniyelik AAC akışını kopyalar.

Yönlü gölgelerin WebGL2 önizleme ve video yolları aynı malzeme izinlerine
uyar. Geçmiş yalnız sıralı video çıkışında tutulur. CPU, WebGPU, noktasal
ışıklar, sahne biçimi, Inspector, Timeline, FX, Wire Parameters, State
Machine, MCP, Script ve Player yüzeylerinde yeni alan veya işlem yoktur.
Düşük cihaz sınırı 1024² haritada kalır. Eşzamanlı testler nedeniyle bu
koşular sabit süreli performans karşılaştırması sayılmaz.

### C13 · Masa lambası ve gece ışığı

Render `f1a4e8f` ile `dcfe8aa` karşılaştırması. İki kadraj aynı gece
sahnesinin 270. karesine aittir. Oda kamerası 37,2°, yakın kamera
28,25° düşey görüş açısı kullanır. Her kadrajda poz, kamera, materyal,
sıcak ana ışık, mavi dolgu, ortam, abajur emisyonu ve pozlama sabittir.
Bu kontrol doğrudan ışığı inceler. GI ve zamansal birikim kapalıdır.

Linear Toon profilinde nokta ışığının küp gölge haritası, yakındaki
örtücüleri korumak için sahnenin boyutlarına göre ayarlanır. Derinlik
ofseti yüzün eksenel uzaklığına bağlıdır. High AA görüntüleri uygun
cihazlarda doğrusal HDR alanında birleştirilir. Ardından sRGB dönüşümü ve
mevcut Toon kontur işlemi uygulanır. Formüller ve cihaz sınırları Render
deposunda `docs/TOON_EDGES.md` C13 bölümündedir. Gölge düzeltmesi WebGL2
önizleme ile tek kare ve sekans çıktılarında ortaktır. Standard AA önceki
renk yolunu kullanır. Spot, alan ışığı, CPU, WebGPU ve PBR yolları değişmedi.
Yeni sahne alanı, komut, olay, kanal veya kayıt biçimi bulunmuyor.
Inspector, Timeline, FX, Wire Parameters, State Machine, MCP, SceneAPI,
Player ve SDK mevcut yüzeylerini korur.

Önceki `night-controls.mjs` deneyindeki 320 × 180 `night` dizinini
`NIGHT`, özgün kamera kaydını `NEAR` (Ada-Gunduz-Gece/Kaynak/Yakin-Gece.json)
olarak verin. `OLD_GPU` ve `NEW_GPU` ilgili kaynaklardan üretilmiş iki
Desktop yakalama dizinidir. İkisinde de aynı Embree ikilisini kullanın.
Yeni çıktı kökünde çalıştırın. Özgün dosyaları değiştirmeyin.

```sh
QA=scripts/qa/v064-ada
R=../chorono-render
mkdir "$OUT"
"$R/node_modules/.bin/tsx" "$QA/direct-light-controls.mjs" "$NIGHT" "$NEAR" "$OUT/full"
unset ELECTRON_RUN_AS_NODE
for arm in Original Result
do
  runtime="$OLD_GPU"
  if test "$arm" = Result; then runtime="$NEW_GPU"; fi
  node_modules/.bin/electron "$QA/check-toon.cjs" "$runtime" "$OUT/full" "$OUT/$arm" \
    "$R/build/chorono-render" Room Night RoomClean NightClean RoomClear NightClear RoomDark NightDark
done
node "$QA/compare-direct-light.mjs" "$OUT/Original" "$OUT/Result" "$OUT/Review"
node "$QA/direct-light-view.mjs" "$OUT/Review"
```

Apple M2 WebGL2 High AA ve CPU Embree 4 SPP, `toon-tent-v1`,
`continuous-ink-v1`, 960 × 540. Her iki karşılaştırmada 518.400 ortak
opak piksel vardır. Sayılar ekran RGB kanallarının 0–255 aralığındaki
ortalama mutlak farkıdır. `Clean` kontursuz görüntüdür. `Clear` aynı
görüntüde yalnız nokta gölgesini kapatır. `Dark` kontursuz görüntüde
nokta ışığını sıfırlar, emisyonu korur. Gölge katkısı `Clear − Clean`,
doğrudan ışık katkısı `Clear − Dark` ile ölçülür. Her katkı önce kendi
motorunda hesaplanır. Radyometrik enerji deneyi ayrı tutulur.

| CPU ile fark | Oda C12 | Oda C13 | Yakın C12 | Yakın C13 |
| --- | ---: | ---: | ---: | ---: |
| Konturlu görüntü | 2,960 | 1,608 | 3,098 | 1,459 |
| Kontursuz görüntü | 2,769 | 1,018 | 2,928 | 0,963 |
| Gölge katkısı | 1,980 | 0,467 | 2,099 | 0,439 |
| Doğrudan ışık katkısı | 0,874 | 0,630 | 0,849 | 0,587 |
| Gölgesiz | 1,412 | 1,000 | 1,370 | 0,913 |
| Nokta ışığı kapalı | 0,780 | 0,565 | 0,746 | 0,504 |

Kontursuz oda görüntüsünde işaretli ortalama kırmızı kanal farkı
+2,159'dan +0,060'a düştü. İki çekimde her kanalın mutlak ortalama
sapması 0,15'in altında. Sekiz CPU RGBA32F ve PNG çifti birebir eşleşti.
Her C13 GPU karesi ikinci koşuda aynı PNG'yi verdi. Her iki kamera için
tam kare alfa farkı sıfır. İnce temaslarda ve konturlarda yerel farklar
kalıyor. Bu bir hareketli sekans ya da farklı GPU'larda hız testi değildir.

Ayrı 191. kare kontrolü `artifacts/tb/high/editor-191.glb` ile 320 × 180
çözünürlükte, gölge vermeyen nokta dolgusu ve özgün kamera ile yapıldı.
Üçünde de opak 2.424 pikselde kontursuz RGB farkı 3,590 → 2,568 ve
konturlu fark 6,365 → 6,188. Tam kare alfa farkı 0,208 → 0,233 arttı.
Saydam kenarların kaplaması önceki tuval küçültmesiyle birebir eşleşmez.

## C14–C20 · v0.6.4 Toon ve render kapanışı

Render `4f550ba1b2411d19ea3b6373a217de04e46080ee`. Karşılaştırma tabanı
C13 `dcfe8aa1c61b0d28c7ed2e16d512a1ec5be1c08b`. Genel davranış ve matematik
Render deposundaki `docs/TOON_EDGES.md` içinde. Bu sürümde yeni bir ışık alanı,
panel, Wire Parameters, MCP, QuickJS veya SDK özelliği eklenmedi. Aynı
ayarlar masaüstünde Linear Toon v5 çizim ve kare yakalama yolunu kullanır.
Örnek sahneye özgü ışık ve kamera değişiklikleri yalnız QA kopyasındadır.

### C14 · Hareketli masa lambası ışığı

`D` değişkenine C12'deki özgün Cizgi klasörünü, `W` değişkenine yeni ve
boş bir çalışma yolunu verin. `PY` NumPy ve OpenCV içeren Python yoludur.
Kamera, animasyon, malzeme, poz sırası ve lambanın gücü iki kolda ortaktır.
102–136, 137–185 ve 244–311 aralıkları sırasıyla zincir çekişi ve ışığın
açılışını, profil hareketini ve önden zarf çekimini içerir. Orijinalde
nokta gölgesi kapalıdır. Her iki QA kolunda açılır. C13 gece konumu ve soğuk
arka plan kullanılır. Abajur gölge alır, ampulü kapatmaz. Uzak yüksek
detaylı dekorlar çıkarılır. Burada değişenler ışığın gücü ve karakter
pozudur. Hareketli kaynağın engelleyici etrafında gidip dönmesi ayrıca
`check-direct-light.ts` ile ölçülür.

```sh
QA=scripts/qa/v064-ada
R=../chorono-render
mkdir -p "$W"/{film,off,ref,equal,review}
node "$QA/contour-capture.cjs" "$D" "$W/film" Before lamp
node "$QA/contour-capture.cjs" "$D" "$W/film" After lamp
node "$QA/contour-capture.cjs" "$D" "$W/off" Before lampOff
node "$QA/contour-capture.cjs" "$D" "$W/ref" Before lampRef
node "$QA/contour-capture.cjs" "$D" "$W/equal" Before lampEqual
"$PY" "$QA/verify-shadow-motion.py" "$W" "$W/review/shadow.json" lamp
mkdir -p "$W/control/film"
ln -s ../../equal/Before "$W/control/film/Before"
ln -s ../../film/After "$W/control/film/After"
ln -s ../off "$W/control/off"
ln -s ../ref "$W/control/ref"
"$PY" "$QA/verify-shadow-motion.py" "$W/control" "$W/review/equal.json" lamp
node "$QA/lamp-videos.mjs" "$W/film" "$W/review" "$W"
```

Her kare için gölgesiz koldan aynı yüz penceresi ve gölge geçiş
maskesi seçilir. Bu bölge tam bir cilt segmentasyonu değildir. Referans
3072² C13 küpüdür. Hata, kontur öncesi luma ile referans farkıdır.
DIS ileri/geri hareket eşlemesi ile geçerli komşu hataları aynı poza
taşınır. Kesme geçilmez. Titreşim skoru e(t) − (e(t−1)+e(t+1))/2
ifadesinin RMS değeridir. 586.921 eşleşmede 8 seviye ve üzeri sıçramalar
sayılır. 872.505 örnekte gölge zayıflaması 16 seviye eşiğinin farklı
yanlarında olan pikseller sınır uyuşmazlığıdır.

| Ölçüm | C13 1024² | C13 2048² kontrol | C14 2048² |
| --- | ---: | ---: | ---: |
| Açılış titreşimi | 8,645 | 7,727 | 7,379 |
| Profil titreşimi | 9,259 | 8,224 | 7,528 |
| Zarf titreşimi | 8,266 | 7,588 | 6,584 |
| Toplam titreşim | 8,697 | 7,850 | 7,048 |
| Sıçrama | 144.254 | 130.594 | 109.579 |
| Sınır uyuşmazlığı | 85.800 | 78.345 | 58.696 |

152 karenin kontur baytları birebir eşleşti. 1280 × 720 sessiz videolar
24 fps ve 6,333 s. Yan yana inceleme dosyası aynı kareleri 8 fps, 19 s
ve 1920 × 1080 sunar. Araya kare eklenmez. Sayılar H.264 öncesi ölçülür.

### C15 ve C16 · Yerel ışık ve alfa

C13 yönteminden gelen `NightClean` paketini, High AA yakalama dizinlerini
ve 191. pozun aynı sahne özetiyle üretilmiş 4 ve 128 SPP CPU çıktı
dizinlerini kullanın. Son iki karede yalnız örnekleme kalitesini değiştirin.

```sh
"$R/node_modules/.bin/tsx" "$QA/local-light-controls.mjs" "$OUT/full/NightClean" "$W/lights"
unset ELECTRON_RUN_AS_NODE
node_modules/.bin/electron "$QA/check-toon.cjs" "$OLD_GPU" "$W/lights" "$W/old" \
  "$R/build/chorono-render" Spot Area SpotOff AreaOff
node_modules/.bin/electron "$QA/check-toon.cjs" "$NEW_GPU" "$W/lights" "$W/new" \
  "$R/build/chorono-render" Spot Area SpotOff AreaOff
node "$QA/verify-local-light.mjs" "$W/old" "$W/new" "$OLD_191_PNG" "$NEW_191_PNG" \
  "$CPU_191_4" "$CPU_191_128" "$W/review/lights.json"
```

480 × 270, ortak 129.600 opak piksel. Spot 27°/49°, alan 9,7 × 6,7 cm.
Açık ve kapalı gölgelerin farkını her motor kendi içinde alır. CPU'ya göre
ekran RGB mutlak kanal hatası spotta 2,144 → 1,179 ve alanda 10,432 → 1,470.
Yalnız gölge katkısında 1,325 → 0,432 ve 4,482 → 0,622. Dört alan örneği
yumuşak gölgenin yaklaşımıdır. 320 × 180 saydam pozda alfa hatası 4 SPP'de
0,233 → 0,223 ve 128 SPP'de 0,116 → 0,099. 128 SPP karşısında 32 seviyeyi
aşan piksel sayısı 17 → 15. Tüm saydam kenarlar kusursuz kabul edilmez.

### C17 ve C18 · WebGPU dolaylı ışık deneyi

```sh
(cd "$R" && node scripts/check-diffuse-maps.mjs) > "$W/review/cards.json"
(cd "$R" && node scripts/check-diffuse-poses.mjs \
  ../chorono-editor/artifacts/tb/high/editor-{3,86,191}.glb) > "$W/review/gi.json"
```

Metal üzerinde dokulu, maskeli ve yarı saydam hareketli düzlemlerde 1/2/4
sekme için bağımsız CPU çözümü kullanıldı. 18 koşulda en yüksek doğrusal
kanal farkı ham 1,08 × 10⁻⁵, filtreli 3,02 × 10⁻⁶. İlk konuma dönüşte
hem ham hem filtreli çıktı aynı. Ayrı test normal, derinlik, örtüşme ve
yansıtma sınırında sızıntıyı ve karanlık kesmede kalan ışığı denetler.

Her biri 1.080.162 üçgen ve 2048² atlas içeren üç Ada pozunda 96² izleme
ızgarası, bir yol ve ayrık 32 yollu GPU ortalaması kullanıldı. Dokuz koşulda
filtre RMS değerini %39,86–46,59 azalttı. Mutlak bağıl enerji farkı en çok
%1,62. Bu üretim varlığı deneyi ayrı bir WebGPU hesaplama yolunda çalışır.
Tam kare CPU eşliği veya editörde çok sekmeli WebGPU dışa aktarma iddiası
yoktur. Videolar mevcut WebGL2 Toon yolundan gelir.

### C19 ve C20 · Maliyet, regresyon ve sınır

Apple M2, 720p, her koşunun ilk karesi çıkarıldı. `gpu-backend.json`
içindeki `frameTimingsMs.captureMs` için 151 sıcak karenin medyanı ve
95. yüzdeliği C13'te 253,2 / 304,1 ms, eş çözünürlük kontrolünde
256,3 / 274,7 ms, C14'te 247,2 / 267,5 ms. Kayıtlar farklı zamanlardaki
yerel koşulardır. Donanımdan bağımsız bir hız garantisi vermez. 1536²
denemesi daha yüksek titreşim nedeniyle seçilmedi. Bir ana kaynak için
2048² × 6 derinlik yüzü ayrılır. Perspektif gölge sınırları kemik başına
yeniden kullanılır. Yeni bir kare geçmişi tamponu yoktur.

C12 yöntemindeki `After shadow` ile 312 karelik tam film ayrıca üretildi.
Önceki C12 filmine göre 279 PNG birebir aynı. Kalan 33 karede toplam
36 piksel bir renk kademesi değişti, alfa değişmedi. Bu yönlü ışık kontrolü
152 karelik lamba çalışmasından ayrıdır. `node scripts/check-geometry.mjs`
hareketli kaynak, spot, alanın iki yüzü, HDR ve alfa adımı ile kontur
kararlılığını sınar. Bu sürümün Toon ve render geliştirme kapsamı burada
kapanır. Uzun UHD, 288 koşu, bağımsız üretim kabulü, Hub ve paketleme
bu ölçümlerden çıkarılamaz.

## v0.6.4 A1–A5 · İki karakter ve canlı kamera kabulü

```sh
node scripts/qa/v064-ada/check-close.mjs artifacts/QA64-Close
python3 scripts/qa/v064-ada/check-closures.py artifacts/QA64-Close/dialogue.json
```

Her iki komut mevcut çalışma kopyalarını okur. İlki tarayıcıda gerçek
GLB, ModelPose, canlı eklem bağlantısı ve Editor raster yolunu kullanır.
Pip/Pip-Board, Foot/Ada-Stone ve Shots/P69-71/P69-71 projeleri
artifacts/QA64-Depth altında olmalıdır. Özgün dosyalara yazılmaz.
İkinci komut aynı dizindeki P44 ve P94 projelerini ve
artifacts/QA64-Final/Dialogue içindeki mevcut iki ses dosyasını kullanır.
FFmpeg ve NumPy gerekir. Sentez hizmeti çağrılmaz.

- **A1** · 20.616 köşeli yüzeyin tek çalışma kopyasında iki köşenin
  ağırlığı 0,25 yapıldı. Gerçek poz tamponunda okundu. İlk kaynakta
  skinWeights oluşmadı. Bu çalışma kopyası çıktı projesine eklenmez.
- **A2** · Pip'in iki göz, iki kaş, iki yanak ve ağız kanalları sırayla
  hareket edip nötre döndü. Sağ ve sol ağız köşesindeki alanlar 20'şer
  köşeyi kapsadı. Yeniden bağlanan alan önceki 0,8 değeriyle açıldı.
  Çene açısı kapısı ayrıca helpers.test.ts içindeki milimetre deneyiyle
  sınanır. P44 ve P94 için kapalı dudak anahtarları yakınında 24 kHz sesin
  533–5300 Hz bandı 30 ms Hann penceresiyle her 5 ms ölçülür. ±1 kare
  aralığındaki en düşük değer yakınındaki ±3 karelik yüzde 90 değerine
  göre en az 6 dB düşük olmalıdır. Beş aralıkta en büyük uzaklık 0,60
  karedir. Bu yöntem bir ses tutarlılığı denetimidir. Fonem türünü
  bağımsız olarak belirlemez.
- **A3** · Replant.chorono.json iki yüklenme, 200 ms bırakma,
  300 ms serbest geçiş ve 200 ms yeniden yüklenme içerir. Hareketli taş
  üzerindeki 49 örnekte tam basışta en büyük bilek hedef hatası
  6,47 × 10⁻¹¹ m, geri aramadaki fark 0 m. Bu ölçü bilek içindir.
- **A4** · Creek.chorono.json birinci kameradan ikinciye 96. karede geçer.
  n44 işaret parmağı, iki bağlantılı IK, özgün gövde ve el klibi, iki
  gülümseme kanalı ve başın üstünde 289 köşelik elle anahtarlanmış
  esinti alanı birlikte örneklenir. Yeni saç simülatörü yoktur.
  72–120 arasında uçuş n2 üzerindeki kalibre edilmiş burun ofsetine
  yönelir. 192 kare ve altı geri arama örneğinde karşılaştırılan konumlar
  aynı çıktı. Işık bağı her kare için yakalama API'sinde örneklenir,
  kaydedilen sahnede otomatik ışık bağı oluşmaz. 72, 96 ve 120 PNG
  dosyaları editörün 2D kompozisyonundandır.
- **A5** · modelRigAuthoring.test.ts test belgesindeki ağırlıkları MCP ile
  değiştirir, QuickJS ile sıfırlar ve Undo/Redo sonucunu denetler.
  Ertelenen toplu çoğaltma metodu çağrılamaz. copyModelObjects.test.ts
  yerleşik MCP kopyalama şemasının tek adımlı kaldığını doğrular.
  Özgün Object Array, Reference Clone ve Duplicate character korunur.
  3D teknik el kitabı s. 6–8 ve §8.5 s. 33 ile modifier kitabı s. 13
  M02/M03 kapsamında yeni bir dönüşüm veya topoloji işlemi eklenmedi.

### Arşiv · Ertelenen toplu çoğaltma deneyi

Aşağıdaki sonuçlar yalnızca `9e983b0e` çalışmasına aittir.
Yeni panel, basılı tutarak çoğaltma ve ek otomasyon alanları 0.6.4
yayın adayının dışındadır. Önceki deneyi çalıştırmak için bu kayda ait
kaynak gerekir.

27 Aralık 2026 tarihinde derlenen kaynak, izole Electron test profili ve
deponun Render'sız test köprüsüyle denendi. MCP bağlantısı editörün kendi
penceresinden açıldı. Pip-Board projesi yüklenip character sahibi üzerinde
iki kopya ve 1,5 m X adımı uygulandı. Kaydedilen Pip-Copies.chorono.json
tek GLB, üç model, model başına beş helper, toplam 24 Wire bağlantısı ve
12 iz içeriyor. Undo tek modeli geri getirdi. Redo kimlikleri korudu.

3D çalışma alanında Model seçildi. ⌘⇧D ile açılan panele iki ek kopya ve
1,5 m adım girildi. İkinci Create copies komutu Model Copy 4'e kadar
ilerledi. ⌘D ve ⌘Z tek adımı ekleyip kaldırdı. Tekrar seçeneği açıldıktan
sonra basılı tuş olayı Model Copy 6'ya kadar ilerledi. Apply & return
sonrasında 3D sahnesi yeniden açıldığında son model bulundu.
Yerel kanıtlar artifacts/QA64-Close altındaki Clone.png, Pip.png,
desktop.json ve Pip-Copies.chorono.json dosyalarıdır.
Sürüm etiketi mevcut paket bilgisinden gelir. Bu çalışma etiket üretmez.

Yerel son kontrolde 1.113 Vitest dosyasında 8.105 test geçti, 6 test
atlandı. Desktop grubunda 274 test geçti, 8 test atlandı. MCP derlemesi,
üretim derlemesi ve kardeş depolarla uyumluluk tablosu denetimi geçti.
Derleme mevcut import.meta ve Browserslist uyarılarını verdi.
Canlı Hub deneyi ve paketleme bu kayda dahil değildir.
