# Wire Parameters

Wires → **New Wire** ile bir sahne parametresini veya katman kanalını seçin. Hedef, başka bir katman kanalıdır. Formülde kaynak değerin adı `source` veya `s` olur. Örneğin `source * 3` sayısal değeri üçle çarpar. Renkler için `source` doğrudan renk aktarır. Kaynak ve hedef tipleri seçicide görünür. Sayı ve eski Boolean eşlemelerinde Clamp kullanılabilir.

v0.6.0 adayında Timeline ve Wire aynı yerel kanal sözleşmelerinden yararlanır. Timeline kanal menüsünden **Wire This Parameter…** seçildiğinde hedef ve tipi hazır gelir.

| Alan | Bağlanabilen kanal ve adres |
| --- | --- |
| 2.5D | `depth25d.z`, mevcut kayıtlı kamera kanalları ve geçerli topoloji bağına sahip Mesh Vertex Z alanları |
| Spline | Sabit Point ve Handle kimliğine bağlı X/Y, örneğin `spline.points.<id>.x` |
| Modifier ve UV Map | Kayıtlı ayar, örneğin `modifierStack.<id>.settings.amplitudePx` veya `offsetX`. Satır sırası bağlantıyı değiştirmez. |
| Efektler ve renk | Yerleşik efekt slotunun sayı ve renk ayarları, örneğin `effectsChainById.<id>.params.radius`. Var olan indeksli proje alanları korunur. Slot tipi, sırası ve kimliği düzenleme komutuna aittir. |
| 2D Particle Graph | Aktif, tipli sayısal düğüm girdileri, örneğin `particleEmitter.simulation.asset.parameters.emit.rate` ve `gravity.acceleration.0`. Bağlı soketler kendi girdisini kullanır. |

State Machine, guard ve `setParam` eylemleriyle sahne parametrelerini yönetir. Görsel Wire, bu canlı değerleri ve aktif durumun değerlendirilmiş Timeline kanallarını okuyabilir. Wire hedefi katman kanalıdır. State Machine değişiklikleri mevcut eylem ve olay sözleşmesinden geçer.

Particle Graph aynı zaman noktasını önizleme, seek ve Bake’te fizik adımından örnekler. Kompozisyon zamanı `emitter.startMs + localSeconds * 1000` ile hesaplanır. Kaynak olarak kayıtlı sahne parametresi varsayılanları ve bağımsız sayısal Timeline kanalları kullanılabilir. Canlı parametre değişiklikleri, State Machine’e ait kaynak track’leri ve fizik çarpıştırıcılarının canlı geometri sürücüleri bu profilin dışında kalır. Fizik girdisinin sonucu saniye, parçacık/s, m/s², m/s veya 1/s cinsinden ilgili kanal sınırına tabi tutulur. Kaynak değer, track veya bağlantı değişirse önceki Bake geçersizleşir.

## MCP ve SceneAPI

MCP’de `list_wire_parameters({layerId})` ile güncel adresleri okuyun. `add_parameter_wire` oluşturur, `edit_entity` günceller veya siler. Kaynak yazımlarında güncel revizyon ve okuma token’ı gerekir.

QuickJS SceneAPI’de aynı adresleri `scene.wireParameters(layerId)` verir. Bu örnekte `art` var olan katman, `amount` var olan sayısal sahne parametresidir.

```js
const target = scene.wireParameters('art').layers[0].targets
  .find(ref => ref.propertyPath === 'effectsChainById.blur.params.radius');
scene.wire('amount', target.propertyPath, 'source * 3', {
  targetLayerId: target.layerId,
  targetValueType: target.valueType,
});
```

Önizleme ve raster çıktı aynı kare değerlendirmesini kullanır. Düzenlenebilir JSON bağlantıyı saklar. Canlı modifier ayarları düzleştirme sırasında kaybolacağı için Runtime JSON çıktısı bunları açıkça reddeder. Web Player JSON, tipli renk/vektör/metin bağlantıları ve sabit kimlikli efekt alanları için `typed-wire-properties-v1` gereksinimini taşır. Mevcut yayınlanmış Player ve SDK paketleri için uyumluluk kaydına bakın. [Playback uyumluluğu](../../../compatibility/playback.json)

3D Animation → Skeleton içindeki kemik Wire Parameters sözleşmesi, aynı model örneğinin yerel pozisyon, dönüş ve ölçek kanallarını kullanır. [3D rig sözleşmesi](../model3d/rig/README.md#animation-skeleton-and-pose-tools)

## Teknik doğrulama

- Simülasyon ve Deformasyon Kitapçığı v1.1, s.9, 23, 27, 41, 43, 47 ve 51–52. Particle Wire mevcut sabit adım örnekleyicisini ve Bake read-set hash’ini kullanır. 10 Hz’de beş sol uç örneği için `0.1 × (21 + 22.2 + 23.4 + 24.6 + 25.8) = 11.7` birikim, 11 doğum üretir. Ölçülen 11 parçacık ve Decode sonrası beşinci kare canlı kareyle eşleşti.
- Mesh2D Topology v1.0, s.4–8. Modifier ve UV Map kararlı slot kimliğini ve mevcut render projeksiyonunu kullanır. 21 px X kaymasının beklenen UV farkı `−21 / meshWidthPx` ve ölçülen UV bununla eşleşti. Kaynak konumları ve bağlantı topolojisi aynı tarifte kalır.
- 2D Effect Technical Handbook v1.0, ortak sözleşme s.7–16, C03/C04, B01 s.85–86 ve kabul s.174–179. Wire, mevcut blur profilinin `radius` girdisini piksel cinsinden değerlendirilmiş slota geçirir. `7 × 3 = 21` px için Chrome önizlemesi, elle girilmiş 21 px ve dışa aktarılan PNG aynı backend içinde sıfır RGBA farkı verdi. Canvas ve WebGL yolları ayrı ölçüldü.
- 4 Aralık 2026. `codex/editor-v0.6.0` ve `efa230c2` tabanlı çalışma ağacında Chrome, Flat görünümde ilk Wire’ın oluşturulmasını ve Undo’yu doğruladı. Derlenmiş STDIO sunucusunda standart ve legacy kataloglar doğrulandı.
- Aynı çalışma ağacında 803 dosyada 5.582 test, Next üretim derlemesi, MCP derlemesi ve kardeş Player/SDK uyumluluk envanteri geçti.
