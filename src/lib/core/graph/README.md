# Node editörlerinde Auto Layout

**Auto Layout** Material Graph, State Machine, 2D Particle Graph ve 3D
Simulation'daki Particle Graph'ta bulunur. Komut kartları soldan sağa
bağlantı akışına göre sıralar. Bağlantısız kartlar sağda alt alta yerleşir.
Material Output mevcut konumunu korur. Bir düzenleme tek Undo adımıdır.

`layoutDirectedGraph`, boyutları CSS pikseli olarak verilen kartları ve
yönlü bağlantıları alıp kart kimliği başına sol üst konumu hesaplar.
`dependencyOrder` ile ters topolojik katmanları kurar. Geri dönüş bağlantıları
hesaplanan katmanları kilitlemez. Komşu kartların ve portların sıraları,
katman içi sıralamaya yön verir. Yoğun grafiklerde ve geri dönüş
bağlantılarında kesişimler kalabilir.

```ts
const positions = layoutDirectedGraph(
  [{ id: 'source', width: 180, height: 120 }, { id: 'output', width: 180, height: 120 }],
  [{ from: 'source', to: 'output' }],
)
// source = { x: 32, y: 32 }, output = { x: 312, y: 32 }
```

Material Graph mevcut grafik konumlarını, State Machine mevcut durum
koordinatlarını, Particle Graph ise mevcut `move` komutunu kullanır.
Yerleşim grafiğin bağlantılarını, port tiplerini, simülasyon girdilerini
ve oynatma sırasını korur. UI komutu var olan konum alanlarını düzenler.
MCP `edit_particle_graph` ve SceneAPI `editGraph` aynı `move` sözleşmesini
kullanmayı sürdürür. Timeline, FX, Wire Parameters, Player ve export
hesaplarına yeni bir parametre eklenmez.

Simülasyon teknik kitapçığı v1.1 s. 12–22, özellikle s. 15, 18 ve 22,
grafik düzenlemesinin atomik olmasını ve konumun çözücü sonucuna
girmemesini tanımlar. Kamera, dünya, zaman ve çözücü birimleri bu
editör yerleşiminin parçası değildir.
