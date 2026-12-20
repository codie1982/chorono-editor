# Ada · 64-02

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

**3D Modeling & Animation → IK / Rig → Pose / Face → Face Rig**. 64-02 GLB’sini aç, Skeleton içinde başı seç ve Face geometry bölümünde iris boyutunu (%85–105) ve dudak genişliğini (%90–105) ayarla. Create editable face copy, seçili karakteri ayrı bir 3D proje olarak kaydeder. `ModelClipDraft` ödünç aldığı asıl varlığı değiştirmez. Kopyayı açınca Eyes ve Mouth düğmeleriyle bölge bazlı poz dene, Save face rig ile taslağa ve Apply & return ile belgeye uygula. Test pozları otomatik anahtar yazmaz. Cancel face preview kayıtlı pozu geri getirir.

- [Panel](../../../src/components/detail/model3d/rig/ModelFaceTools.tsx) mevcut Face Rig içinde çalışır. [Eşleştirme](../../../src/lib/model3d/face/faceRigTools.ts) yalnız tekil ve boş isimleri önerir. Aynı isimli iki hedefi veya dolu bir hedefi kullanıcı seçer. Bağlı 3D karakterlerde göz ve ağız önizlemeleri birbirini korur. Kontrolün kullanılamaması eksik eşlemeyi gösterir. Nötr ve manuel eşleme önceki sözleşmeyi korur.
- [Üretici](../../../src/lib/model3d/face/geometry/adaGeometry.ts) yalnız SHA-256 ile tanıdığı 64-02 topolojisinde çalışır. Çıktı kaynak kopyasından okunur. n66 yüzünden 457 üçgen çıkar, üç delik tekil ve kapalı olmalıdır. Mevcut doku baytları korunur. Eski göz ve ağız çizimleri artık bu yüzeylerde örneklenmez. Yeni halkalar bağımsız bir PNG palet kullanır. Fiziksel doku boyama, genel amaçlı yüz tarama, kaş ve yanak düzeltmesi açık.
- [Geometri](../../../src/lib/model3d/face/geometry/features.mjs) X pozitif anatomik sol, Y yukarı, +Z öne, yerel ölçü mm, GLB metre. Göz merkezleri x=±51 mm, z=106 mm. Yarıçap 61 mm. Kapak kenarı orta açıdaki küre teğetiyle ilerler. 40 örnekli halkalar sabit sırada bağlanır. Ağız boşluğu geride kapanır. Üst diş başta, alt diş ve dil çenede. Yüz sınırı özgün ağırlık ve normalleri alır. Deri geçişlerinde yumuşatılmış yaklaşık normal kullanılır. Küre üzerindeki iris ve göz bebeği ayrı renk kabuklarıdır. Keskin açılarda ve aşırı eşzamanlı hedeflerde kesişme garantisi yoktur.
- [3D Teknik El Kitabı v1](../../../docs/tr/references/chorono-3d-teknik-el-kitabi-v1.pdf#page=40) §9.8 s.40, §10 s.42–43, §15.2/15.5 s.63,65 (15.10). [Model Edit ve Modifier v1](../../../docs/tr/references/chorono-3d-model-edit-modifier-teknik-el-kitabi-v1.pdf#page=14) s.14 M07/08 ve s.22–23 M36/37/40/42. Yerel hedef farkları önce p′ = p + Σ wᵢ Δpᵢ ile uygulanır. Sonra Σ aⱼ Jⱼ Bⱼ p′ kullanılır. En çok dört ağırlık, toplam hata <10⁻⁸. Örneğin 6° çene dönüşünde menteşenin 130 mm önündeki bir noktanın tam çene etkisiyle y değişimi −130 sin(6°) ≈ −13,59 mm. Etki yarıya inerse −6,79 mm. Bu örnek birim ve dönüş yönü kontrolüdür.
- [Teslim](../../../src/lib/model3d/face/geometry/faceGeometryDownload.ts) mevcut karakter izdüşümü, sınırlı okuyucu, çıktı kapsamı, GLB okuyucu ve `modelAssetService` kullanır. İptalde pinler bırakılır. Taslak değişmişse indirme başlamaz. Eski UV, skin, kalibrasyon ve poz düzeltmeleri otomatik taşınmaz. GLB sınırı 16 MiB. Filmdeki eski gövde kanallarına yeni dönüş yazılmaz. Tekil çalışma projesi bağlama pozunda başlar. Filmde klip etkin kalır.
- Mevcut on Face kanalı Inspector, önizleme, klip, MCP ve QuickJS’de aynı bağları kullanır. Hazır hedefler için `get_model3d_character`, `edit_model3d_character`, `scene.model.character` ve `scene.model.editCharacter` geçerlidir. İris boyutu ve dudak genişliği dosya üretim parametreleridir. Bunlar için yeni Timeline, FX, Wire Parameters, State Machine, MCP veya Script kanalı açılmadı. Temel Web Player dışa aktarımı `UNSUPPORTED_3D` verir.

```sh
node scripts/qa/v064-ada/geometry/prepare.mjs artifacts/Ada-64-02 artifacts/Ada-64-03
node scripts/qa/v064-ada/visual.mjs artifacts/Ada-64-03 artifacts/Ada-64-03/Gorseller --movie
node scripts/qa/v064-ada/geometry/face-tab.mjs artifacts/Ada-64-03 artifacts/QA64-03 tests
node scripts/qa/v064-ada/geometry/face-tab.mjs artifacts/Ada-64-03 artifacts/QA64-03 copy
```

Masaüstü deneyi için yukarıdaki ortam değişkeni ve ayrı bir mevcut QA klasörü gerekir. Blender ve desktop.mjs komutlarında da yeni çıktı klasörünü kullan. 20 Aralık 2026 kontrolünde 69 kemik, 9 mesh, 32.352 üçgen, yedi morph ve 27 klip kanalı okundu. Sekiz kare ve bind pozunda özgün gövde konum farkı 9,35 × 10⁻⁹ m altında kaldı. On rol ayrı denendi. Göz hareketi yüzdeki teni taşımadı. Blender ve film yeniden açıldı. Yeniden açılan filmin nötr PNG özeti aynı kaldı. 64-03 genel ürün kabulü açık.
