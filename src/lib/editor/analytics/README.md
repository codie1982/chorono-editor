# Chorono Editor kullanım analitiği

10 Aralık 2026. Editör, Firebase `chorono-editor` projesine bağlı GA4 mülkünü
(`567715380`), **Chorono Editor Desktop** Web akışını (`16495918292`) ve ölçüm
kimliğini `G-QRZXFTZG10` kullanır. Firebase Remote Config ve Google etiketi ayrı
görevler yürütür. Editör analitiği için herkese açık ölçüm kimliği yeterlidir.
[Firebase bağlantısı](https://console.firebase.google.com/project/chorono-editor/settings/integrations/analytics).
[GA4 akışı](https://analytics.google.com/analytics/web/#/a81292534p567715380/admin/streams/table/16495918292).

## Çalışma ortamı ve izin

`packages/desktop/build.mjs`, `NEXT_PUBLIC_CHORONO_ANALYTICS_ENABLED=1` ile
paketlenmiş renderer üretir. Build girdisi `0` yapılarak kapatılabilir.
`main.cjs`, yalnız `app.isPackaged` normal açılışına
`--chorono-analytics-production` verir; preload bunu salt okunur
`choronoAnalyticsEnvironment` olarak sunar. `CHORONO_DESKTOP_SMOKE_PORT`,
`CHORONO_DEV_MODE=1` veya `CHORONO_ANALYTICS_DISABLED=1` gönderimi kapatır.

Renderer ayrıca production build, açık build ayarı ve otomasyon olmamasını
(`navigator.webdriver`) ister. Browser localhost, *.localhost, IPv4/IPv6
loopback ve HTTP kapalıdır. **Paketlenmiş production desktop localhost'ta
çalıştığı için dahildir.** URL'nin localhost olması tek başına test işareti
değildir. Test/geliştirme Electron açılışları izin kaydı bulsa bile göndermez.
Self-hosted HTTPS editör açık build girdisiyle dahil edilebilir; dağıtıcı aynı
izin ve veri sözleşmesini korumalıdır.

Welcome, release notes ve varsa hata raporu sorusunun ardından ilk uygun
açılışta kullanım analitiği bildirimi görünür. “Allow usage analytics” tek
izin düğmesidir. Kapatma veya Escape `dismissed` olarak saklanır ve editör
analitik kapalı olarak kullanılabilir. Karar origin/profil localStorage'ında
`chorono.editor.analytics.v1.G-QRZXFTZG10` anahtarına kaydedilir. Önceki mülkün
izni ve hata raporu izni bu akış için geçerli değildir. İzin Resources →
Interaction → Editor usage analytics bölümünden değiştirilebilir. Tercih
kalıcı olarak kaydedilemiyorsa analitik kapalı kalır.

İzin öncesi Google script/istek/olay kuyruğu yoktur. Etiket hazırlanırken
olaylar tutulmaz. Her gönderim kalıcı izni yeniden okur; diğer sekmenin
storage değişimi/clear işlemi de uygulanır. İzin geri alındığında etiket
devre dışı bırakılır, bekleyen komutlar ve yalnız editöre ait GA çerezleri
silinir. Ulaşmış olaylar geri çekilmez. Normal unmount/yeniden açılış,
izin devam ediyorsa geri dönen kullanıcıyı tanıyan çerezleri silmez.

## Sahiplik ve veri akışı

- `src/lib/editor/analytics/index.ts`: uygulamanın public girişi.
- `EditorAnalytics`: izin, çalışma ortamı, sınırlı olay sözlüğü ve monotonic
  işlem süresi; storage/transport/clock enjekte edilir. Sahne veya dosya tutmaz.
- `policy.ts`: saf ortam kararı ve mülk/tercih anahtarları.
- `GoogleAnalyticsTransport`: ayrı `choronoEditorDataLayer` ve bir Google tag
  scripti. `send_to` yalnız Editor mülkünü hedefler. Normal sayfa görüntüleme,
  reklam onayı, reklam kişiselleştirme ve Google signals kapalıdır.
- `browser.ts`: ref-counted editor lifetime, storage olayları ve platform
  adaptörleri. Dock paneli açmak kolektör başlatmaz.
- `EditorAnalyticsControls.tsx`: mevcut Resources paneli ve klavye/focus
  kontrollü native consent dialog. Mevcut diagnostic dialog stilleri kullanılır.

## v0.6.2 olay kapsamı

| Olay | Alanlar ve gönderim noktası |
| --- | --- |
| `editor_open` | Sayfa ömründe en fazla bir kez, izin ve etiket hazır olduktan sonra |
| `project_created`, `project_opened`, `project_saved` | Sabit `source` kategorisi: `folder`, `scene-json` veya `new` |
| `project_open_failed`, `project_save_failed` | Açık proje eylemi başarısız olduğunda `source` ve `failure_reason`. Kategoriler `open_error`, `disk_conflict`, `project_busy`, `write_error`. |
| `mcp_connected`, `mcp_connection_failed` | Kullanıcının MCP eşleştirme isteği sonuçlandığında. Gerçek ajan işlemleri ayrı olaylarda `interaction_source=mcp` alır. |
| `timeline_created`, `state_machine_created`, `parameter_wire_created` | Başarılı 2D kaynak komutu ve kaynak atfı. Bir native MCP batch her oluşturma türü için bir olay üretir. |
| `model_scene_created` | Boş yerel 3D sahnenin başarılı oluşturulması. Kullanıcı ve native MCP komutu ayrı kaynak değerleri alır. |
| `model_render_submitted`, `model_render_submit_failed` | 3D masaüstü Render kuyruğuna teslim sonucu. Hazırlığı iptal edilen iş olay üretmez. |
| `game_created`, `game_level_created` | Game ya da ayrı bir Level oluşturma işlemi başarıyla kaydedildiğinde. Game şablonuyla birlikte gelen ilk bölüm ayrıca sayılmaz. |
| `asset_imported` | Başarılı kaynak eklemede `format`, `workspace`, `editor_mode`, `interaction_source` |
| `workspace_changed` | Görünen masaüstü geçişinde `workspace`, `previous_workspace`, `editor_mode`, `interaction_source=user` |
| `object_selected` | Değişen ve boş olmayan seçimde `selection_kind`, `workspace`, `editor_mode`, `interaction_source` |
| `editor_command_used` | Başarılı komutta `editor_command`, `workspace`, `editor_mode`, `interaction_source` |
| `editor_preview_started` | Kabul edilen açık oynatma isteğinde `workspace`, `editor_mode`, `interaction_source` |
| `export_started`, `export_completed`, `export_failed`, `export_cancelled` | İstenen `format`, çalışma alanı, mod ve kaynak. Sonuçta `duration_ms`. Render tesliminde ayrıca `delivered_format` ve `delivery_stage`. |

`editor_mode` değerleri `2d`, `3d`, `game`, `texture`, `home` ve `video` ile
sınırlıdır. `workspace` 3D alt alanını korur. `interaction_source` değerleri `user`
ve `mcp` ile sınırlıdır. Kaynak bilgisi gerçek UI girişinde veya yetkilendirilmiş
MCP köprüsünde atanır. MCP istemcisi bu değeri bir argüman olarak belirleyemez.

- **2D.** Tuval, Explorer ve Timeline katman seçimi, açık oynatma başlangıcı,
  Timeline, State Machine ve Wire Parameters oluşturma ve mevcut komut/çıktı ölçümü.
  `select_layers` aracı aynı `object_selected` olayını `mcp` ile üretir.
- **3D.** Görünen nesne seçimi, özel klip oynatma, mevcut Model/Texture komutları
  ve 3D dosya çıktısı, boş sahne oluşturma ve masaüstü Render kuyruğuna teslim.
  Yerel MCP 3D kaynak komutları 3D kapsamında ölçülür.
- **Game.** Game çalışma alanı etkin derlemelerde Actor seçimi, kabul edilen
  kaynak düzenlemesi, Game ve Level oluşturma, açık oyun önizlemesi ve Web Game paketi çıktısı ölçülür.

MCP kaynak yazımları commit sınırından ölçülür. Native batch, uygulanmış script
ve uygulanmış plan birer `apply_edit` komut değeri üretir. Native batch içindeki
Timeline, State Machine ve Wire oluşturma ayrıca işlem başına birer olay üretir. Karışık 2D/3D native batch
ana sahne kapsamında 2D sayılır. Okuma, dry-run, hatalı işlem, değişiklik
yapmayan seçim, boşaltma, otomatik odak ve kare başına işlemler kapsam dışındadır.
Game ve yerel 3D alt nesnelerinin MCP ile UI seçimi bu sürümde açık değildir.
MCP’nin brokere dosya yazdırdığı çıktı işlemleri ayrı bir teslim sınırında kalır.
SceneAPI, Inspector ve Timeline kaynak şemaları ile Player ve kaydetme biçimleri
aynı veriyi kullanır. Script ile doldurulan doğrudan çalışma alanı seçimi yoktur.

`select_layers({documentEpoch, layerIds, primaryLayerId?, expectedRevision?})`
`get_scene` içinden alınan belge kimliğini ve mevcut katman kimliklerini kullanır.
Örnek olarak `layerIds: [layerId]` seçer, `layerIds: []` temizler. Ana katman
tercihi seçime üye olmalıdır. Belge değişirse, bir sürükleme işlemi açıksa,
istenen revizyon tutmuyorsa veya host aktif 2D seçim yüzeyini sunmuyorsa komut
reddedilir. Başarılı çağrı `selected`, `changed`, `revision` ve `documentEpoch`
döndürür. Undo, proje verisi ve kaynak revizyonu UI seçiminden bağımsızdır.

GA4 özel boyutlarında var olan `workspace`, `previous_workspace`,
`editor_command`, `editor_platform` ve `format` alanlarını kullanın. Yeni raporlar
için `editor_mode`, `interaction_source`, `selection_kind`, `editor_version`,
`delivered_format`, `delivery_stage`, `failure_reason` ve `source` olay kapsamlı boyut olarak
tanımlanabilir. `duration_ms` olay kapsamlı milisaniye metriğidir. Keşfet'te
`object_selected` olayını `editor_mode` ve `interaction_source` ile kırın.
Video tesliminde `format=video`, `delivered_format=mp4` ve
`delivery_stage=download` birlikte gerçek MP4 teslimini gösterir. PNG dizisi
fallback'i `sequence` olarak, harici Render'a devir `handoff` olarak görünür.

Tüm olayların ortak yapılandırması uygulama adı, paket sürümü ve
`editor_platform` (desktop/web) içerir. Duration monotonic milisaniyedir;
aynı işin tamamlanması iki kez sayılmaz veya izin değişimini aşamaz.
Çıktı tamamlanması dosyanın/clipboard'un ilgili consumer'a başarılı teslimidir;
OS'nin dosyayı kalıcı diske yazdığına dair ayrı garanti değildir. Preview
işleri ölçülmez. Ayrı Chorono Render'a transfer, o uygulamadaki nihai encode
başarısı olarak sayılmaz; uygulamalar arası tamamlanma takibi bu kapsamda yoktur.

Dosya/proje/katman adları, ID'ler, kaynak URL'ler, sorgular, yerel dosya yolları,
ham hatalar ve sahne içeriği gönderilmez. URL/title/referrer yerine sabit
`https://www.chorono.com/editor`, `Chorono Editor`, boş referrer kullanılır;
bu mantıksal ekran URL'si gerçek hosting veya web sitesine etiket eklemez.
Google ağ IP'sini görür, analytics çerezleri profil tanıması sağlar;
tam anonimlik iddia edilmez.

```ts
import { editorAnalytics } from '@/lib/editor/analytics'

// Gerçek başarı sınırında; isim/URL/sahne/hata nesnesi verilmez.
editorAnalytics.project('opened', 'folder')
const finish = editorAnalytics.beginOutput('png')
// Mevcut çıktı consumer'ı tamamlandıktan sonra:
finish('completed')
```

## GA4 işletimi ve doğrulama

Yeni GA4 akışında geliştirilmiş ölçüm kapalıdır. Eski mülk (`566047002`)
10 Aralık 2026'da çöp kutusuna taşındı. Önceki veriler ve mülke özgü dahili
trafik ayarları akış değişikliğiyle taşınmaz. İzin ve test koruması etiketi
yüklemeden önce uygulanır. GA4'te bir ağın dış IP'sini dahili trafik olarak
tanımlamak o IP'yi paylaşan tüm kullanıcıları etkiler. Kurulu editör loopback
kullandığı için genel bir localhost filtresi kurulu kullanımı da dışlar.

Saf testler production desktop / dev / smoke / loopback ayrımını, izin ve
stale-callback sınırlarını, çıktı yaşam döngüsünü, güvenli parametreleri ve
cookie revocation davranışını doğrular. Tarayıcı kabulü Google'a veri
göndermeyen yerel transport ile yapılır. Gerçek GA4 ingestion/debug doğrulaması
hariç tutulmayan bir ağda, izinli kurulu production paketinde ayrıca yapılır.
Standart kontroller: `npm test`, `npm run mcp:build`, `npm run build`.

Yerel, Google'a erişmeyen arayüz kabulünü tekrar açmak için:

```sh
node scripts/analytics-browser-prepare.mjs
python3 -m http.server 47925 --bind 127.0.0.1 --directory test-results/editor-analytics-ui
```

`http://127.0.0.1:47925/` içindeki Packaged production seçeneği **yalnız
fixture belleğindeki ortamı** değiştirir; gerçek preload/config/izin değişmez.
İzin öncesi sıfır tag/olay, Escape, tercih değişimi, başarılı/başarısız çıktı,
development/smoke/browser localhost dışlaması ve revoke buradan incelenebilir.
`npm run desktop:smoke` gerçek paket preload'unun test olarak işaretlendiğini,
Google scripti ve kullanım izni sorusu açılmadığını ayrıca doğrular.

### Firebase akışına geçiş — 10 Aralık 2026

Firebase bağlantısı ve GA4 akış ayrıntıları aynı mülkü ve akışı gösterdi.
Beş etkinlik boyutu yeni mülkte kaydedildi. Çöp kutusundaki eski mülk için
GA4'ün gösterdiği kalıcı silme tarihi 14 Ocak 2027.

Sürüm dalındaki regresyon paketi 951 dosyada 6.390 testle geçti.
MCP derlemesi mevcut esbuild uyarılarıyla tamamlandı. Yerel Chrome kabulü
izin öncesi sıfır etiket/olay, Escape ve kapatmadan sonra ölçüm olmadan
devam, izinle açılış ve dışa aktarma hatası, ham hata içeriğinin dışlanması
ve izin iptalinden sonra yeni olay üretilmemesi durumlarını doğruladı.
Test transport'u Google'a bağlanmadı. Mülk değişikliği sahne JSON'u, Inspector,
Timeline, Wire Parameters, State Machine, MCP, SceneAPI ve Player sözleşmelerini
etkilemez. Çıktı ölçümü mevcut sabit kategori ve süre sözleşmesini kullanır.

### Kabul kaydı — 27 Kasım 2026

Dal: `codex/editor-v0.6.0`. Editör uygulama/test kaynak adayı `ac50e693`;
yerel paket adayı `9bc741ea`. İkinci commit yalnız standalone paketine
geliştirme `.bin` bağlantılarının alınmasını engeller; editör kodu aynıdır.

| Kontrol | Sonuç |
| --- | --- |
| `npm test` | 614 dosya, 4.360 test geçti; analitik/çıktı için 31 yeni test |
| `npm exec -- tsc --noEmit --pretty false` | Geçti |
| `npm run mcp:build` | Geçti; mevcut esbuild CJS/import.meta uyarıları sürüyor |
| Masaüstü girdileriyle `npm run build` | Standalone production build geçti |
| `packageMacApp()` / `codesign --verify --deep --strict` | Yerel macOS ARM64 paketi ve imza doğrulaması geçti |
| `npm run desktop:smoke` | Gerçek pakette proje/düzenleme/save/recovery/render akışları geçti; test ortamı ve sıfır Google scripti doğrulandı |
| Gerçek Chrome/native dialog kabulü | İzin öncesi 0 tag/0 olay; Escape/dismiss; allow sonrası open/project/output başarı+hata; development/smoke/browser loopback ve revoke sonrası sayaç sabit |

Test paketi `build/desktop/mac-arm64/Chorono Editor.app` konumunda üretildi.
Kurulu uygulama kopyası değiştirilmedi, dağıtım/publish yapılmadı. Paylaşılan
node_modules symlink'i Next tracing sırasında tüm geliştirme bağımlılıklarını
taşıdığı için son build gerçek yerel bağımlılık diziniyle tekrar üretildi;
standalone 45 MiB, uygulama yaklaşık 312 MiB oldu.
Canlı GA4 ingestion bu kabulün dışında: mevcut bağlantı zaten IP filtresinde;
yerel UI kabulü tamamen bellekte çalışan ve Google'a erişmeyen transport kullandı.

Referanslar: [Google tag kurulum](https://developers.google.com/tag-platform/gtagjs),
[gizlilik ayarları](https://developers.google.com/tag-platform/security/guides/privacy),
[dahili trafik](https://support.google.com/analytics/answer/10104470).
