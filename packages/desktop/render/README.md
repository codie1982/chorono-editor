# Masaüstü 3D Import, Render ve Export

**3D Modeling → File → Import → 3D Model or Scene…** içe aktarmayı başlatır. Masaüstü dosya seçicisinden gelen kaynak, Chorono Render dönüştürücüsünde hazırlanır ve editörün mevcut 3D import komutuna girer. Uygun formatlar kurulu paket tarafından bildirilir. BLEND/ZIP seçimleri ve dönüşüm uyarıları içe aktarma sırasında görünür.

**3D Modeling → Render** çekim kamerasını, ortamı, HDRI’yi, cihazı, kaliteyi ve üretilecek kare aralığını seçer. Aktif taslaktan dondurulan pozlar, seçili klibin yerel milisaniye zamanında örneklenir. Kuyruk kaynak hash’lerini, profil ve cihazı, çözünürlüğü, FPS’i ve üretilen karelerin hash’lerini saklar. İşler masaüstü sürecinde çalışır. Yarım kalan işler doğrulanmış karelerden sürdürülebilir. HDRI, taslak aşamasında kullanıcı profilinde tutulur ve klasör projesi kaydedilirken `assets/other` dizinine alınır. CPU, Chorono Render’ın ortam aydınlatması yaklaşımını kullanır. GPU, HDR ortamını ve istenirse arka planı kullanır.

Render sekmesinin orta alanındaki **Render View**, seçili kameranın canlı önizlemesini ve **Render queue** görünümünü içerir. Kuyrukta her iş, gönderim sırasına göre tek bir önizleme kartıyla görünür. Örneğin on karelik bir animasyon işi ile onu izleyen tek karelik işin ayrı kartları vardır. Animasyon kartı seçildiğinde işin üretilmiş kareleri kare seçiciyle gezilir. Her işin son seçilen karesi oturum boyunca hatırlanır. Tamamlanmış bir işte **Open Export**, görüntülenen işi ve kareyi dosya teslimi için seçer.

Canlı önizleme editörün mevcut gerçek zamanlı çizicisini kullanır. Kuyruk, masaüstü sürecindeki iş kayıtlarını okur. Önizleme yalnızca iş kaydına eklenen ve hash’i doğrulanan PNG karelerine erişir. Görünür kuyruk kartları ilk kareyi küçük resim olarak alır. Export, tamamlanmış işin orijinal çıktı dosyalarını kullanır.

**3D Modeling → Export** tamamlanan işi ve teslim biçimini seçer. PNG, JPEG, WebP, PNG dizisi ZIP, MP4/H.264 ve WebM/VP9 çıktı alınabilir. RGBA32F, CPU’nun tuttuğu little-endian dört kanallı float verisidir. Yeniden kodlama orijinal kareleri korur. Mesh teslimi aynı sekmede ayrı bir eylemdir. GLB şu anki pozu taşır ve başka biçimler Chorono Render’ın desteklediği dönüşümü ve kayıp raporunu kullanır.

İş verileri klasör projesinde `output/render` altında saklanır. Kaydedilmemiş proje işleri yerel uygulama profiline aittir. Editör modeli olarak açılan dosyalarda mevcut 16 MiB GLB sınırı uygulanır. `.crproj` proje turu, çekim kütüphanesi ve katmanlı Video Studio bu entegrasyon diliminden sonra ele alınır.

## Derleme ve doğrulama

Masaüstü hedefi macOS ARM64’tür. Build, `chorono-render` deposunun `a0730fd` revizyonundaki JS/worker modüllerini kullanır. Aynı checkout’ta derlenmiş CPU/Assimp çıktıları gerekir. Repo yolu gerekirse `CHORONO_RENDER_CHECKOUT` ile verilir. Blender paketi `CHORONO_BLENDER_APP` veya `/Applications/Blender.app` yolundan gelir. FFmpeg, `CHORONO_PORTABLE_FFMPEG` veya `/opt/homebrew/bin/ffmpeg` yolundan alınır ve macOS sistem kitaplıkları dışındaki dinamik bağımlılıkları pakete taşınır. H.264 ve VP9, paketlenmiş ikiliyle sorgulanır. Dağıtımda yeniden dağıtım lisansları ve notarization ayrı sürüm kontrolünden geçer.

`npm run desktop:build` sonrasında `npm run desktop:smoke -- --render-3d` uygulamanın Import menüsünden OBJ açar, HDRI ile on karelik CPU işi ve tek karelik WebGL2 işi üretir. Test işlerin kuyrukta ayrı görünmesini, klavyeyle kare seçimini, Export’a kare aktarımını ve teslim dosyalarının biçimlerini denetler. Tarayıcı ve mevcut MCP tek kare yolu kendi yerel servis sözleşmesiyle çalışmaya devam eder.

30 Kasım 2026 macOS ARM64 kabulünde paketli editörün OBJ girişi, HDRI, CPU ve WebGL2 çıktıları ve PNG, RGBA32F, MP4, WebP, WebM ile PNG ZIP teslimleri geçti. Paketli Blender, Assimp ve 3MF adaptörüyle FBX, DAE ve 3MF dosyalarının dışa aktarımı ve yeniden içe aktarımı doğrulandı. Editörün 4.641 testi, MCP derlemesi ve masaüstü paket derlemesi geçti.
