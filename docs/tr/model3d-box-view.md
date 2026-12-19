# 2D sahnedeki 3D kutunun görüntü kaynağı

2D kompozisyonda bir `model3d` katmanı seçin. **Window → 3D Preview** panelini açın. Paneli kenetleyebilir veya ayrı bir pencereye taşıyabilirsiniz. **Quick Appearance → Viewport** aynı görünüm listesini açar. **Properties → Open 3D Preview** paneli öne getirir.

## Görünüm ve boyut

1. **Perspective** veya altı ortografik yönden birini seçin. **Material Preview**, **Solid**, **Wireframe** ve birlikte açılıp kapanan ızgara ve eksenler yalnızca düzenleme sırasında seçili kutuda görünür. Bu seçimler 3D kamera, ışık ve nesne verilerini değiştirmez. Sahnenin içeriğini değiştirmek için kutuya çift tıklayın.
2. **Scene cameras** listesinden bir kamera seçin. Örneğin 100 × 100 piksel render ayarıyla kutunun eni ve boyu 100 × 100 piksele kilitlenir. %41 yakınlaştırma bu değeri değiştirmez. Sahne kameraları bugün modelin render ölçüsünü paylaşır. 3D düzenleyicide çözünürlük değişikliği uygulandığında kilitli kutu da güncellenir.
3. **Project media** ile projeye alınmış bir görsel veya video seçtiğinizde kutu medya boyutuna geçer. Uygulama varsa çözülmüş karenin piksel ölçüsünü, aksi halde içe aktarılan dosyanın ölçüsünü kullanır. Ölçü bilinmiyorsa veya bir kenar 4096 pikseli aşıyorsa seçim uygulanmaz.
4. Serbest görünüme dönmek için **Perspective** veya yönlerden birini seçin. Kamera ve medya arasında kaç defa geçiş yaparsanız yapın, önceki serbest ölçüler geri gelir. Kutunun 2D konumu, dönüşü, ölçeği, opaklığı ve karışım modu ayrı kalır.

Boyut kilidi etkinken kenar tutamaçları ve sayısal en ve boy alanları kapalıdır. Kutu boyutunu anahtar kare, ifade veya bağlantı yönetiyorsa kilitlemeden önce bu ilişkiyi düzenleyin. Kaynak seçimi ve kutu ölçüsü tek adımda geri alınır.

## Kaynaklar

- Alan yoksa eski projelerdeki gibi etkin, render edilebilir sahne kamerası kullanılır. Kamera yoksa kutunun eski orbit kamerası kullanılır.
- `scene-camera` kamerayı kimliğiyle seçer. 3D sahnenin etkin kamerası değişmez. Seçilen kamera silinirse kutu otomatik kaynağa ve önceki serbest ölçüsüne döner.
- `box-camera` kutunun kaydedilen orbit kamerasını kullanır. Ortografik önizleme ve perspektif düzenleyiciye özeldir. Dışa aktarımda kutunun kaydedilen kamerası kullanılır.
- `image` veya `video` proje varlığını kimliğiyle seçer. Video sessizdir ve 2D kompozisyon zamanını izler. Her kutunun video çözücüsü bağımsızdır.
- `Layer.model3d.boxView.freeSize` kilit öncesi serbest ölçüyü kompozisyon pikseli olarak saklar. Önceden kaydedilmiş kamera ve medya seçimlerinde bu alan yoksa mevcut yerleşim korunur. **Match source size** ile ölçüyü kaynağa eşleyebilirsiniz.

## Quick Render

1. Masaüstünde **Window → 3D Preview** panelinden kareyi, kaliteyi ve arka planı seçin. Kare numarası sıfırdan başlar. Varsayılan değer 2D kompozisyonun oynatma kafasını izler. Örneğin 60 FPS’de 12. kare 200 ms’ye karşılık gelir.
2. **Quick Render** düğmesine basın. Kutuda seçili sahne kamerası yoksa bir kamera seçip **Lock and render** ile onaylayın. **Cancel** bu noktada kaynak seçimini değiştirmez ve kuyrukta iş açmaz. Uygun kamera yoksa **Open 3D editor** ile 3D sahneye geçip kamera ekleyin veya mevcut kamerayı etkinleştirin.
3. Şeffaf arka plan CPU · Embree ile 4, 32 veya 64 örnek kullanır. Opak arka plan GPU · WebGL2 ile standart veya yüksek kenar yumuşatma kullanır. Kaynak sahnede HDRI atanmışsa GPU arka planı olarak da seçebilirsiniz. Bu seçimler 3D sahnenin render ayarlarını değiştirmez.
4. **Cancel render** hazırlığı veya kuyruktaki işi iptal eder. CPU hesabında hazır olan bölge sayısı, GPU hesabında ise kare durumu görüntülenir. Gönderimi biten iş masaüstü kuyruğuna aittir. Hazırlık sırasında panel kapanırsa henüz gönderilmemiş iş iptal edilir.

Kamera ve çözünürlük onaylandıktan sonra `quickModelRender.ts` kompozisyonun o revizyonunu ve varlıklarını tutar. `src/lib/model3d/render/prepareModelRenderGlb.ts` değerlendirilmiş kareyi ve varsa önceden hesaplanan parçacık karelerini aynı GLB yakalama akışına iletir. Kamera kimliği açıkça verilir. MCP çağrılarında mevcut etkin kamera davranışı korunur. Kaynak revizyonu hazırlık sırasında değişirse yakalama sonucu gönderilmez. Ayrılmış bir iş varsa kendi proje ve sahne kimliğiyle iptal edilir.

Paketli render çalışma dizini hazırsa `CHORONO_VERIFY_QUICK_RENDER=1 npm test -- src/components/canvas/model3d/quickModelRender.native.test.ts` ile ikinci kamera için 100 × 100 piksel gerçek CPU çıktısı doğrulanabilir. Test masaüstü iş kuyruğunu geçici bir dizinde çalıştırır. PNG ölçülerini ve RAW içindeki şeffaf ve dolu pikselleri denetler.

## Çıktılar ve canlı görüntü

**Outputs** seçili katmanın masaüstü kuyruğunda tamamlanmış işleri ve projeye alınan kareleri gösterir. Küçük resmin yanında kamera, kaynak karesi, piksel boyutu ve güncellik bilgisi yer alır. Bir dizide **Frame** seçicisi ilk kareyi 1 olarak sayar. Yanındaki kaynak kare numarası çekimin zamanına aittir. Örneğin bir dizinin ilk görüntüsü 3D sahnenin 12. karesi olabilir.

* **Quick Render** tamamlandığında panel hâlâ aynı proje ve katmana bağlıysa ve kaynak revizyonu ile kamera değişmediyse kare otomatik olarak aynı kutuda gösterilir. Paneli kapatmak veya değişiklik yapmak gecikmiş sonucun yeni çalışmanın üzerine yazılmasını önler. Tamamlanan çıktıyı daha sonra **Use Render** ile seçebilirsiniz.
* **Use Render** kareyi PNG olarak projeye alır ve katmanı gerçek piksel ölçüsüne kilitler. Kaynağı, kameraları ve 2D dönüşüm değerlerini korur. Aynı karenin yeniden kullanımı mevcut varlık kimliğine bağlanır. İlk içe aktarma ve görüntü değişimi tek geri alma adımıdır.
* **Live Preview** hâlâ mevcutsa kaydedilen kameraya döner. Kamera kaldırıldıysa serbest görünümü kullanır. **Perspective** önceki serbest kutu ölçülerini geri getirir.
* Çıktı okunamazsa veya ölçüler tutmazsa son geçerli seçim korunur. Bağlı görsel kaybolmuşsa ve özgün kare kuyrukta duruyorsa **Reconnect render** aynı kimlikle yeniden bağlar. Kuyruk taşınmamışsa görüntü seçicisinden başka bir proje varlığına geçebilirsiniz.

`modelBoxOutput.ts` 3D kaynak, 3D kanallar ve bağımlı varlıkların kaynak bilgilerini karşılaştırır. **Source changed** kaynaktan sonra değişiklik yapıldığını, **Source unverified** ise eski çıktı için karşılaştırma bilgisi bulunmadığını gösterir. İşaretleme, elle kullanım kararını kullanıcıya bırakır. 2D konum, görünüm seçimi ve geçici dosya adresleri bu karşılaştırmaya katılmaz. Kaynak karşılaştırması dışarıdaki dosya içeriğini taramaz.

`modelBoxOutputCommand.ts` kareyi `ImageHandler` ile doğrular. Proje `metadata.modelRender` alanında kaynak katmanı, işi, kareyi, kamerayı ve karşılaştırma bilgisini saklar. Taşınabilir kayıtta seçilen karenin görüntü verisi de taşınır. Diğer kuyruk işleri, RAW dosyaları ve geçici GPU kaynakları taşınmaz. Sabit kare gösterilirken o kutu yalnızca görüntüyü ister. Aynı modeli kullanan başka bir canlı kutu varsa `VisualMediaSession` ortak kaynağı kullanmaya devam eder. Son canlı talep bittiğinde oturum kaynağı bırakır.

## Kod akışı ve sahiplik

Kaynak sözleşmesi ve kamera yönlendirmesi `src/lib/model3d/source/modelBoxView.ts` içindedir. `modelBoxSizing.ts` kutu ölçüsünü çözer. `src/components/canvas/model3d/ModelPreviewPanel.tsx` ve hızlı görünüm aynı seçiciyi kullanır. `modelBoxPictureCommand` yalnız kutunun kaynak seçimini ve ölçüsünü kaydeder. `modelRendererPlugin` seçilen kamera için mevcut Three kompozisyonunu, görsel/video için mevcut medya çizim fonksiyonlarını kullanır. `VisualDemandResolver`, seçilen varlığı katman bağımlılığından hazırlar. `syncVideoFrame` ve `withMediaFrame` video kutularını normal video katmanlarıyla aynı kompozisyon zamanı ve final-kare arama akışına katar. `AssetIndex` hem 3D sahne hem seçilen medya varlığını referans sayar.

Kamera koordinatları Y-up dünya metreleri, açıları derecedir. 2D kutu boyutu kompozisyon pikselidir. Native Three nesneleri, video elementleri ve çözülmüş kareler proje JSON'una yazılmaz; mevcut medya oturumu onları oluşturur ve bırakır. Kayıtlı kaynak kimlikleri portable projeyle yeniden açılır.

Görünüm ve kilit seçimi bir editör işlemidir. Timeline, FX, Wire ve State Machine bu seçimi animasyon kanalı olarak kullanmaz. MCP `update_model3d` serbest kutunun ölçüsünü değiştirebilir. Kilitli kutuda boyut değişikliği reddedilir. SceneAPI için yeni bir görüntü kaynağı komutu eklenmedi.

Temel/native runtime JSON hâlen 3D katmanlarını dışa aktarmaz. Editörün hazırlanan raster kare ve video çıktı yolu seçilen kutu kaynağını kullanır. Video varlığının codec desteği tarayıcının çözebildiği formatlarla sınırlıdır.
