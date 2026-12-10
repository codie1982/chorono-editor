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

Olaylar komut/undo/sahne JSON'una girmez. `page.tsx` yaşam döngüsünü edinir;
proje işlemleri, başarılı import adoption ve ortak `useOutputOperation`
işlem sınırları sabit etiketler ile olay yollar. Ek bağımlılık, proxy, gizli
anahtar, per-frame kolektör, arka plan kuyruk veya yeniden deneme timer'ı yoktur.

| Olay | Gönderilen işlem alanları |
| --- | --- |
| `editor_open` | Sayfa ömründe en fazla bir kez, izin ve tag readiness sonrası |
| `project_created`, `project_opened`, `project_saved` | `source`: folder / scene-json / new |
| `asset_imported` | Sabit format kategorisi; başarılı adoption sonrası |
| `workspace_changed` | `workspace` ve `previous_workspace`. Home, Graphics (2d), 3D, Texture Edit, Game ve 3D alt çalışma alanları |
| `editor_command_used` | `editor_command` ve `workspace`. Kayıtlı katman, zaman çizelgesi, model/texture düzenlemeleri ve Undo/Redo |
| `export_started` | Sabit çıktı formatı |
| `export_completed`, `export_failed`, `export_cancelled` | Format ve 0–86.400.000 arası `duration_ms` |

Masaüstünde görünen çalışma alanı değiştiğinde tek geçiş kaydedilir. İlk
açılıştaki alan referans alınır. Aynı alanı tekrar seçmek olay üretmez.
`events.ts` kapalı değer listesini tutar. Komut üreticileri bu listeden
bir kimlik seçebilir. `useEditorState` değişiklik başarılı olduğunda bu
kimliği gönderir. Önizleme, iptal, başarısız komut, boş Undo/Redo ve açıkça
ajan olarak işaretlenmiş düzenlemeler gönderilmez. Kayıtlı komutu olmayan
menüler, salt okunur kontroller, SceneAPI Script ve MCP araç çağrıları bu
ölçümün kapsamı dışındadır. Sahne, Player ve export formatı değişmez.

GA4 `567715380` mülkündeki etkinlik kapsamlı boyutlar `workspace`,
`previous_workspace`, `editor_command`, `editor_platform` ve `format`.
Keşfet'te `editor_open` olayına göre Toplam kullanıcı ile açan profilleri sayın.
`workspace_changed` ve `editor_command_used` olaylarını çalışma alanı ve komut,
`asset_imported` ve `export_failed` olaylarını dosya biçimiyle inceleyin. Ülke,
cihaz ve yeni/geri dönen kullanıcı için GA4'ün toplu boyutlarını kullanın.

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
