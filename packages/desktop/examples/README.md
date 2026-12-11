# Masaüstü editöründe örnek projeler

Chorono Editor v0.6.2 ana süreci yayımlanmış katalog projelerini açar. **Examples** alanı Proje Merkezi’nde yer alır. Açılan örnek düzenlenebilir bir proje kopyasıdır. Ayrı bir klasör kullanmak için editörün **Save as Folder Project** komutunu kullanın.

## Bağlantı ve katalog

Small Wins’in dikey biçimi yayımlandığında editörü şu adresle açabilirsiniz.

```text
chorono://open-example/style-animations/small-wins?v=1&variant=portrait
```

Web’den başlayan bağlantıda `attempt` vardır. Birincil Electron süreci `POST /api/v1/example-launches/{attempt}/accept` isteği gönderir ve `204` aldıktan sonra açma komutunu kuyruğa ekler. İstek `409` dönerse web kütüphane akışı ilerler. Doğrudan bağlantılar, `attempt` alanı olmadan kataloğu açabilir. Ana süreç, paketli editörün ana çerçevesine yalnızca doğrulanmış seçim ve proje verisini iletir.

`GET /api/v1/animation-samples/{collection}/{slug}` yanıtındaki `data.item.variants` dizisi `{key,label,project:{id,size,url}}` öğeleri taşır. `size` UTF-8 dosyasının bayt cinsinden boyutudur. Proje adresi yayımlanmış örnek ve dosya kimliğiyle eşleşen Chorono medya adresi olmalıdır. Eski tek dosyalı katalog kayıtları `media.json` üzerinden `default` varyantını sunar. Editör aynı yayımlanmış kataloğun sayfalama uçlarını Proje Merkezi için de kullanır.

## İşletim sistemi ve proje durumu

Paketleme yapılandırması macOS ve Linux için URI şemasını yayınlar. Windows ZIP paketinde ilk uygulama açılışı işletim sistemine protokol kaydını ekler. Ana süreç soğuk açılış argümanlarını, ikinci süreç argümanlarını ve macOS `open-url` olayını kuyruğa alır. Açık belge, mevcut değişiklik onayı ve revizyon denetiminden sonra portable proje yükleyicisiyle değiştirilir. Başlatılan açma isteği tamamlanana kadar yerel güncelleme yeniden başlatması ertelenir.

Katalog ve bağlantı işlemleri proje açma komutlarıdır. Sahne biçimini, zaman çizelgesini, Wire parametrelerini, MCP ve SceneAPI yeteneklerini veya oynatıcı uyumluluğunu değiştiren bir işlem içermez. Açılan proje var olan düzenleme ve dışa aktarma yollarından geçer.

`node --test packages/desktop/examples/launch.test.cjs` URI biçimini, kabul yarışını, yinelenen teslimi ve proje varyantı seçimini doğrular. İşletim sistemi kaydı ayrıca ilgili platformun dağıtım paketiyle denenmelidir. Tam web akışı Chorono Server’daki kabul, yayımlanmış varyant ve hesap kütüphanesi uçlarına bağlıdır.
