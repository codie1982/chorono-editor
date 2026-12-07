# Chorono Editor kullanım analitiği

27 Kasım 2026. Yalnız editör uygulaması; chorono-web ve chorono-render
depoları/etiketleri bu entegrasyonun dışında kalır. Ayrı GA4 mülkü
**Chorono Editor** (`566047002`), Web akışı `16428285834`, ölçüm kimliği
`G-XGVK2MVVP2` kullanılır. Kimlik herkese açık yapılandırmadır; API secret yoktur.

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

Welcome ve release notes bittikten, ayrı hata paylaşım sorusu çözüldükten
sonra bir kez kullanım izni sorulur. Varsayılan kapalıdır; Escape/Close
`dismissed`, Don't share `denied` kaydeder. Karar origin/profile localStorage'ında
`chorono.editor.analytics.v1.G-XGVK2MVVP2` altında saklanır. Eski diagnostics
onayı kullanım izni sayılmaz. Resources → Interaction → Editor usage analytics
tercihi değiştirir. Depolama kullanılamıyorsa gönderim ve izin kontrolü kapalıdır.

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
  reklam kişiselleştirme ve Google signals kapalıdır.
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

GA4 `566047002` mülkündeki Event kapsamlı özel boyutlar `workspace`,
`previous_workspace` ve `editor_command`. Explore içinde `workspace_changed`
veya `editor_command_used` olayını filtreleyip Event count ile dağılımı inceleyin.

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

GA4'te mevcut bağlantının kesin IPv4/IPv6 adresleri `traffic_type=internal`
olarak tanımlandı ve Internal Traffic / Exclude filtresi Active yapıldı.
IP değerleri kaynak koduna konmaz. Dinamik IP değiştiğinde GA4 kuralı
güncellenmelidir; aynı dış IP'yi paylaşan kullanıcılar da dışlanır. Geniş bir
localhost hostname filtresi **oluşturulmaz**, çünkü kurulu kullanıcıları siler.
IP dışlaması Google'ın veri işleme aşamasındadır; bu istemci kuralı istekleri
ağdan engellemez. İzin/test koruması ise etiketi yüklemeden önce uygulanır.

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
