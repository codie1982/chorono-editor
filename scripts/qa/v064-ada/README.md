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
