# Sunucuda 3D render

3D sahnenin **Render → Render settings → Render on server** sekmesini açın.
Yerel render varsayılandır. Sunucuyu seçmek yerel GPU ayarını değiştirmez.
Çıktı kamerasını seçin veya **Add Camera from View** ile görünümden oluşturun.
Sunucuda CPU Embree, PBR veya Toon, standart veya yüksek AA ve piksel başına 1–256 örnek kullanılabilir.

## Oturum ve iş

Masaüstü uygulaması Hub hesabını kullanır. Erişim bilgilerini Electron ana süreci yönetir.
Yerel web editöründe Chorono giriş penceresine izin verin. HTTP üzerinden localhost
veya 127.0.0.1 kullanırken web onayı aynı portta 127.0.0.1 üzerindeki
`/oauth/callback` yoluna döner. Editörü o adresten de erişilebilir çalıştırın.
HTTPS üzerinde barındırılan Editor, Keycloak Authorization Code ve PKCE kullanır.
İstemci kimliği varsayılan olarak `chorono-editor-desktop` olur. Farklı bir
genel istemci kullanılıyorsa derlemede `NEXT_PUBLIC_CHORONO_RENDER_CLIENT_ID`
değerini ve geçidin kabul ettiği istemciyi eşleştirin. Keycloak'ta tam HTTPS
`/oauth/callback` adresi tanımlanmalıdır. Servis parolasını editöre koymayın.
Tarayıcı oturumu panelin belleğindedir. Geçit pilot dışındaki hesapları reddeder.

**Start server render** etkin kameradan sahnenin GLB kopyasını ve iş ayarlarını
Chorono Server'a iletir. İçe aktarma uyarıları kabul edilir. Motorun malzeme
dönüşümleri yerel görünümden farklı olabilir. Tek kare PNG o anki zamanı kullanır.
PNG dizisi ve MP4 için ilk zaman, FPS ve kare sayısı seçilir. MP4 boyutları çift
olmalıdır. İş başına en çok 256 MiB girdi, 1800 kare ve 4 GiB ham çıktı bütçesi vardır.
1920×1080 için en çok 86 kare gönderilebilir.

Animasyonda her poz aynı proje revizyonundan alınır. Düğüm dönüşümleri ve mevcut
morph ağırlıkları seçilen FPS ile GLB STEP kanallarına yazılır. Değişen geometri,
malzeme, ışık veya kamera algılanırsa yükleme öncesi uyarı verilir. Bu tür
dizilerde masaüstü yerel kuyruğunu kullanın. Sunucu tek renk çıktısını üretir.

## İzleme ve sonuçlar

İstemci `/api/v1/render/events` yolunu dinler. Yeniden bağlanırken son kalıcı
olay kimliğini iletir ve REST üzerinden iş durumunu karşılaştırır.
PNG dizisinde biten kareler sırayla alınır, son kare panelde görünür. Masaüstünde
İndirilenler/Chorono altında her iş için bir klasör açılır. Dizin seçimini
destekleyen tarayıcılarda hedefi seçin. Diğer tarayıcılarda kareler önizlemeye
alınır ve tamamlanınca tek ZIP indirilir. MP4 dosyası kodlamadan sonra indirilir.
Son dosya boyutu ve SHA-256 doğrulanır. Tarayıcı otomatik indirmeyi engellerse
paneldeki **Download** bağlantısını kullanın.

Ayar sekmesini değiştirmek takibi durdurmaz. Çalışma alanını kapatmak yerel
takibi durdurur. Kuyruktaki veya çalışan işe **Recent server jobs** üzerinden
yeniden bağlanabilirsiniz. Çıktılar 24 saat tutulur. İş iptali için **Cancel**
düğmesini kullanın. CMS yönetim menüsündeki **Render kullanımı** sayfası hesap,
iş ve kaliteye göre CPU, işçi, render ve kuyruk saatlerini gösterir.
Ücret veya kota kesintisi yapılmaz.

## Kontrol

```sh
npm test -- src/lib/model3d/render/server
node --test packages/desktop/hub/tests/render.test.cjs packages/desktop/hub/tests/web-login.test.cjs
node packages/desktop/server-render-smoke.mjs
```

Son kontrol paketlenmiş macOS uygulamasını ayrı bir test profiliyle açar.
