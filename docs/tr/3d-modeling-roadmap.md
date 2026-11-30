# Chorono 3D Mode — ana geliştirme yol haritası

**28 Kasım 2026 · Rig, Animation içine alındı:** Ayrı Rig/Rig Setup workspace
kaldırılır. Animation içindeki İskelet, Ağırlık, Poz/Yüz ve Hareket görevleri
aynı kaynağı düzenler. [Üç fazlı karakter planı](plans/3d-animation-character-plan.md):
AN-F1 v0.6.5 / V6-A, AN-F2 ve AN-F3 sürümü atanmamış devam işleridir.

**28 Kasım 2026 · 3D simülasyon ve partikül kapsamı:**
[v0.10.0 ana planı](plans/v0.10.0-master-plan.md), Model bağlamından açılan
**Simülasyonlar ve Deformasyonlar** çalışma alanını ekler. Seçili model,
scene/kamera/zaman korunur; ilk ana kabul 3D particle emitter/force/collision →
preview → Bake/Apply → Render/cache playback'tir. Cloth/rope, rigid/prefracture,
liquid/surface ve bounded gas/volume kendi kapılarında ilerler. Aynı ortak alan
2D'den de açılır; particle graph yalnız particle bağlamında görünür.

**28 Kasım 2026 · Game3D tüketicisi:** [v0.9.0 Game3D V1](plans/v0.9.0-master-plan.md)
mesh/material/texture ve destekli clip kaynaklarını mevcut 3D Mode'dan referanslar.
Gameplay component/collider/controller ve runtime capability Game'e aittir;
Game içinde ikinci modelleme/rig editörü kurulmaz. Kaynak üretim programı
bu sürüme topluca taşınmış sayılmaz.

Tarih: 19 Kasım 2026. Son ürün kararı: 28 Kasım 2026. Durum: ürün planı.
Genel mimari için [üç ana mod planı](product-mode-master-plan.md), teknik 3D
geliştirme ve kalite programı için [3D uygulama planı](production-3d-roadmap.md)
esas alınır.

25 Kasım 2026. G3D0–G3D5 ekranları, kutulu 3D detay editörünün model
komutlarını paylaşır. Yeni ekranın yerleşimi, durumları ve giriş kuralları
[3D UI sözleşmelerinde](plans/3d-ui-contracts.md), algoritma ve kabul başvuruları
[el kitabı uygulama dizininde](plans/3d-technical-handbook-index.md) tutulur.

26 Kasım 2026. G3D0, [v0.6.0 Electron sürümünün](plans/v0.6.0-master-plan.md)
ilk bağımsız Model çalışma alanı hedefidir. Q0'da doğrulanan kutulu 3D model
komutlarını ve viewport'u paylaşır. Bağımsız belge kaydı masaüstü ortak
proje omurgasına bağlanır. G3D1–G3D5 aşağıdaki geliştirme sırasını korur.

## 1. Kullanıcı amacı

3D Mode, model ve rig-ready varlık üretiminden animasyon, kamera ve görüntü
çıktısına kadar 3D üretim akışını taşır. Bağımsız çalışma alanı ve kutulu 3D
detayı aynı model çekirdeğini kullanır.

## 2. Workspace'ler

| Workspace | Sorumluluk |
| --- | --- |
| Model | Primitive, select, edit poly, extrude/lathe/sweep ve modifier stack |
| Sculpt | Multires, brush, mask ve kontrollü topology yaşam döngüsü |
| UV | Çoklu yüz-köşesi UV seti, planar/box/silindirik/küresel projeksiyon, seam, island, unwrap, pack ve texel yoğunluğu. [UV teknik planı](plans/uv-channel-texture-plan.md) |
| Texture | Paint/layer, channel ve source image bağlantısı |
| Material | PBR/stylized material, slot bazında UV seti ve sampler, node graph, preview ve instance |
| Animation | İskelet/rest/bind, skin weight, socket, poz/yüz ve nesne/kamera/skeleton/morph klipleri; Timeline ve Curve/Dope. Rig araçları bu alanın görevleridir. [Üç fazlı plan](plans/3d-animation-character-plan.md) · [Timeline](plans/model3d-animation-timeline-plan.md) |
| Simülasyonlar ve Deformasyonlar | 2D/3D ortak system overview, 3D particle ve türe özel cloth/fracture/liquid/gas araçları, cache ve Jobs/Bake. [v0.10.0 SIM10](plans/v0.10.0-master-plan.md) |
| Render | Kamera/ışık/stage, realtime önizleme, tek kare, kalite profili ve turntable. Çıktı kuyruğu ve sequence/video 3D4/Q5 ile genişler. [Render alt planı](render-mode-roadmap.md) |
| Export | Portable asset, GLB ve animation/game import profile |

## 3. Sahiplik sınırı

Model, UV ve malzeme kendi görevlerinde; bind/rest ve ağırlık Animation
içindeki İskelet/Ağırlık görevlerinde varlık kaynağını düzenler.
**3D → Animation** poz, klip ve hareketi, **3D → Render** seçili 3D sahnenin
kamera/ışık önizlemesini, çıktı profilini, çekim ve final işlerini açar.
Render aynı 3D belge ve varlık kimlikleriyle çalışır. 2D kompozisyonun timeline
ve dışa aktarma eylemleri 2D'de erişilir. Collider, gameplay component,
prefab ve runtime shader variant'ı [Game Mode'a](game-engine-mode-roadmap.md)
aittir.

Material kaynağı burada oluşturulur. Game Engine aynı material asset'i runtime
quality/variant profiliyle tüketir; ayrı ve kopuk bir material kopyası üretmez.
Animasyon, modelin topology/bind revision'ını referanslar; güvenli eşleme yoksa
source güncellemesini sessizce uygulamaz.

## 4. Aşamalar

| Aşama | Teslim | Kabul |
| --- | --- | --- |
| G3D0 — mode ve viewport | Project Hub kartı, Model workspace, 3D selection/gizmo, portable asset ve Q0 ile doğrulanan Render önizleme/tek kare girişi | 2D → 3D → Model → Render geçişinde kaynak ve model seçimi korunur. Model kaydet/aç ve paket içi tek kare doğrulanır |
| G3D1 — hard-surface | Edit poly, extrude/lathe/sweep ve ilk modifier'lar | Gerçek ürün prop'u farklı açılarda düzenlenebilir |
| G3D2 — UV/material | 3D4/Q2 kaynak ve komutlarıyla Material Graph/PBR ve GLB raporu tamamlandı. UV/Texture sırası kalıcı kanal, projeksiyon ve unwrap, kontur pack/UDIM, Texture Paint, bake/repaint ve kalite kapıları | UV0/UV1, dikiş, texel yoğunluğu ve slot bağları editör, desteklenen render ve GLB çevriminde doğrulanır |
| G3D3 — organik üretim | Sculpt, retopology sınırı, subdivision ve morph kaynağı | Yüz/el fixture'ında topology ve detail korunur |
| G3D4 — Animation karakter üretimi | AN-F1 skeleton/skin/face/clip/socket; AN-F2 corrective/ileri kontrol/temas; AN-F3 uzmanlık paketleri | AN-F1 v0.6.5 F1-01–07; bind/rest round-trip, native bake ve dar Game önizlemesi. İleri fazlar ayrı kabul. |
| G3D5 — üretim paketi | LOD, import/export diagnostics, asset variant, Game handoff ve Q5 Render genişlemesi | GLB/portable kaynak, material ve skeleton gerçek projede tüketilir. Render kuyruk ve final çıktı kabulü geçer |

Bu aşamalar [3D4 kalite programındaki](production-3d-roadmap.md) Q0–Q5 teknik
teslimlerle eşlenir; iki ayrı geometri veya rig implementasyonu geliştirilmez.

## 5. İlk kabul projesi

Bir hard-surface prop, iki material, basit çevre parçası ve rig-ready karakter
üretilir. Turntable preview, portable save/open ve GLB çıktısı doğrulanır.
Karakter 3D Animation'da pozlanır ve 3D Render'da seçili kameradan çıktı
alınır. Prop ve material Game scene'inde prefab'a bağlanır. Kaynak revizyonu
değişince ilgili tüketicide stale/review tanısı görünür.
