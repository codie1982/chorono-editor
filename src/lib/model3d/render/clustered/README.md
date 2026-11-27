# Clustered WebGPU render yüzeyi

Paylaşılan tarayıcı çekirdeğinin girişi `index.ts` ve dağıtım girişi `@chorono/runtime/render3d` üzerinden sunulur. Masaüstü ve web katmanları değerlendirilmiş Three.js sahnesini, kamerayı ve çıktı boyutunu sağlar.

```ts
const renderer = await ClusteredRenderer.create(document.createElement('canvas'))
try {
  const options = { intent: 'image', environment: 0.65, shadows: true } as const
  renderer.resize(1920, 1080)
  await renderer.prepare(scene, camera, options)
  renderer.render(scene, camera, options)
  destinationContext.drawImage(renderer.canvas, 0, 0)
  await renderer.validate()
} finally {
  await renderer.dispose()
}
```

- İlk profil pozitif dönüşümlü, opak ve önden çizilen PBR üçgenleri, perspektif ana kamera ve bir gölge üreten yönlü ışık kabul eder. Destek dışındaki girdilerin gerekçesi `clusteredSceneSupport` ve `clusteredCameraSupport` ile sorgulanır.
- Three.js MeshletDrawingPipeline, Meshoptimizer ile geometri ve malzeme aralıklarının ayrıntı seviyelerini hazırlar ve geometri başına önbelleğe alır. GPU görünürlük seçimi ve dolaylı çizim için aynı hazırlanmış geometri kullanılır. Gerçek zamanlı eşik bir ekran pikselidir. Görüntü ve gölge geçişleri tam geometri kullanır.
- `create`, ilk cihaz seçimini gerçek bir dolaylı çizimle doğrular. `prepare`, geometri değiştirildiğinde tekrar çalıştırılır ve seçenek verilirse yeni malzeme ve ışıklarla bir kare ısıtır. Kareyi çizen çağrıdan hemen sonra aynı JavaScript görevi içinde canvas'ı tüketin. `lost` cihaz kaybını bildirir.
- Yüzey kendi WebGPU cihazını, küme tamponlarını ve stüdyo ortam dokusunu serbest bırakır. Sahne, kamera ve kaynak varlıklar çağırana aittir. WebGL ile paylaşılabilen ışık ve kamera durumları her çizim sonunda geri yüklenir.
- `diagnostics`, GPU compute çağrıları, dolaylı çizim tamponları ve yaklaşık tahsis boyutunu sağlar. Çizilen küme ve üçgen sayıları asenkron Three.js sayaçlarıdır.

Donanım karşılaştırması için `node scripts/model3d/benchmark-clustered.mjs` çalıştırılır. Test yerel Chrome'u ve masaüstü reposundaki Playwright kurulumunu kullanır. 1080p'de aynı kamera rotası ve aynı canvas okuma işlemiyle iki motoru karşılaştırır. Sonuç dosyası `test-results/clustered/benchmark.json` altındadır.
