# Kıyı radarı

Tarayıcıda çalışan etkileşimli 3D model örneği. **Sola dön** ve **Sağa dön**
düğmeleri veya klavyedeki ok tuşları modeli her basışta 45° döndürür.
Dönüş açısı tam turda başa sarar. Sistem hareket azaltmayı tercih ediyorsa
model hedef açıya doğrudan geçer.

Kurulu depo bağımlılıklarıyla kök dizinden çalıştırın.

```sh
node examples/3d/coastal-turntable/build.mjs
open outputs/coastal-turntable/index.html
```

Çıktı, WebGL 2 destekleyen tarayıcıda çevrimdışı açılabilen tek HTML dosyasıdır.
Depodaki Three.js ve esbuild kullanılır. Model ve uygulama dışarıdan dosya
istemez. Örnek, Chorono editörünün proje dışa aktarma biçimlerinden bağımsızdır.

## Uygulama

- `index.html` ve `styles.css` kontrol panelini ve duyarlı yerleşimi tanımlar.
- `main.mjs`, düğme ve klavye girdilerini `turntable.mjs` içindeki dönüş
  denetleyicisine bağlar. Denetleyici işaretli derecelerle hedefi biriktirir.
  Animasyon tamamlanınca açı ±360° sınırına alınır. Sıfır çizgisini geçerken
  işaretli ara değerler dönüş yönünü korur.
- `radar.mjs`, yerel koordinatları +Y yukarı ve +Z ön olacak şekilde özgün
  radar parçalarını kurar. Çanak, parabolik profilin eksen etrafında döndürülmesiyle oluşur.
- `scene.mjs`, kamera, ışık, platform ve WebGL kaynaklarının sahibidir. Dönüş
  yalnız model grubuna uygulanır. Sahne yeniden boyutlanınca son açı çizilir.
  Sayfa kapandığında model kaynakları ve dinleyiciler bırakılır.
