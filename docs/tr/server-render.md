# Sunucuda 3D render

3D sahnenin **Render → Render settings → Render on server** sekmesini açın.
Yerel render varsayılandır. Sunucuyu seçmek yerel GPU ayarını değiştirmez.
Çıktı kamerasını seçin veya **Add Camera from View** ile görünümden oluşturun.
Sunucuda CPU Embree, PBR veya Toon, standart veya yüksek AA ve piksel başına 1–256 örnek kullanılabilir.

## Sunucuda Toon ışığı

**Render on server → Shader → Toon** altında **Indirect light (GI)** kutusunu açın.
Eco, Balanced veya High ile örnekleme kalitesini, **Strength** ile yansıyan ışığın
şiddetini (0,1–12×) ayarlayın. CPU Embree her karede bir ışık sekmesi hesaplar.
Panel önce sahnenin GI ayarlarını gösterir. Sunucudaki seçimler panel açıkken
korunur ve yerel ayarları değiştirmez. Yerel Reference etkinse işe başlamadan
önce bir sunucu kalitesi seçin veya GI kutusunu kapatın. PBR ve GI kapalı
işlerde sunucuya GI parametresi gönderilmez.

## Oturum ve iş

Masaüstünde **Home → Sign in**, web Editor'da sol üst menüden **Sign in to Chorono**
ile oturum açın. Render paneli aynı Editor hesabını gösterir. Önceden giriş
yaptıysanız ikinci bir onay gerekmez. Misafir olarak panelden giriş yaparsanız
aynı Editor hesabı açılır. Pilot erişimini Chorono Server denetler.

Masaüstünde Hub oturumunu Electron ana süreci geri yükler. Web'de
`/api/editor/account/me` üzerinden aynı `/api/v1/desktop-hub/me` profili
doğrulanır. Oturum, sayfa yenilenene veya hesaptan çıkılana kadar sekmenin
belleğinde kalır. Render paneli kapanıp yeniden açıldığında hesaba bağlı
işler tekrar listelenir. Çıkış veya hesap değişimi açık bağlantıları kapatır,
önceki iş geçmişini ve önizlemeleri panelden kaldırır. Sunucudaki işler
sürer. Editor oturumu sahneye, geçmişe, betiklere, MCP'ye veya Player'a aktarılmaz.

Yerel web Editor'da Chorono giriş penceresine izin verin. HTTP üzerinden
localhost veya 127.0.0.1 kullanırken web onayı aynı portta 127.0.0.1 üzerindeki
`/oauth/callback` yoluna döner. Editörü o adresten de erişilebilir çalıştırın.
HTTPS üzerinde barındırılan Editor, Keycloak Authorization Code ve PKCE kullanır.
`chorono-editor-desktop` istemcisinde ilgili HTTPS kaynağının tam
`/oauth/callback` adresi kayıtlı olmalıdır. Servis parolasını editöre koymayın.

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
npm test -- src/lib/editor/account src/components/detail/model3d/useServerRender.test.tsx src/lib/model3d/render/server
node --test packages/desktop/hub/tests/render.test.cjs packages/desktop/hub/tests/web-login.test.cjs
node packages/desktop/server-render-smoke.mjs
```

Son kontrol paketlenmiş macOS uygulamasını ayrı bir test profiliyle açar.
