# Chorono 3D Mode — ana geliştirme yol haritası

**5 Aralık 2026 · IK / Rig ve Animation.** **IK / Rig**, izole seçimde
Skeleton, Skin ve Pose / Face kurulumunu açar. **Animation**, kameralar ve
rig'li karakterler dahil tüm sahnenin kliplerini düzenler. İki alan aynı
belge ve taslak geçmişini kullanır. [Karakter planı](plans/3d-animation-character-plan.md) ·
[Modüler Rig kabul sırası](plans/3d-modular-rig-plan.md)

**5 Aralık 2026 · 3D simülasyon ve partikül kapsamı.**
İki faz sınırı korunur: v0.6.0 V6-S, 24-node editör, tek yönlü nesne
etkileşimi, exact partikül konum/event/hit denetimi, sınırlı capture ve
3D primitive profilidir. İleri 3D aileler ve 48-node programı v0.10.0
Faz 2 kapsamıdır. [V6-S başlangıç kaydı](plans/v0.6.6-particle-simulation-phase1-plan.md)
bu sınırın kabul kanıtlarını taşır.

[v0.6.0 Simulation Studio planı](plans/v0.6.0-simulation-studio-build-plan.md), Model bağlamından açılan
**Simülasyonlar ve Deformasyonlar** çalışma alanını tarif eder. Seçili model,
scene/kamera/zaman korunur; ilk ana kabul 3D particle emitter/force/collision →
preview → Bake/Apply → Render/cache playback'tir. Cloth/rope, rigid/prefracture,
liquid/surface ve bounded gas/volume kendi kapılarında ilerler. Aynı ortak alan
2D'den de açılır; particle graph yalnız particle bağlamında görünür.
Bu geniş yapım taslağı, ileri ailelerin v0.6.0'da uygulandığı veya kabul
edildiği anlamına gelmez. [Belge uzlaştırma kaydı](../acceptance/editor-v060-local-documents-2026-12-05.json)
eski yerel metinleri ve korunan güncel kayıtları açıklar.

**28 Kasım 2026 · Game3D tüketicisi:** [v0.9.0 Game3D V1](plans/v0.9.0-master-plan.md)
mesh/material/texture ve destekli clip kaynaklarını mevcut 3D Mode'dan referanslar.
Gameplay component/collider/controller ve runtime capability Game'e aittir;
Game içinde ikinci modelleme/rig editörü kurulmaz. Kaynak üretim programı
bu sürüme topluca taşınmış sayılmaz.

Tarih: 19 Kasım 2026. Son ürün güncellemesi 5 Aralık 2026.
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

**New 3D scene** otomatik adla ve varsayılan 1080 × 1080 çıktı karesiyle
doğrudan Modeling’i açar. Çıktı boyutu Render’da değiştirilir. Galeride
GLB/glTF açma ve sağ tıkla yeniden adlandırma, kopyalama ve kaldırma
bulunur. [0.6.0 uygulama ve kabul envanteri](production-3d-roadmap.md#21-v060-uygulama-ve-kabul-envanteri)

| Workspace | Sorumluluk |
| --- | --- |
| Modeling | Primitive, select, Edit Poly, extrude/lathe/sweep, modifier stack, kısıtlı 3D Snap ve Object Tools. İleri multires, brush ve maskeler G3D3 kabulünde izlenir. |
| UVW Map | İzole 3D, UV Layout ve Texture Preview. Çoklu UV seti, projeksiyon, seam, island, unwrap, pack, texel yoğunluğu ve slot/PBR kanalına doku ekleme. [UV iş akışı](../../src/lib/model3d/uv/WORKFLOW.md) · [Image Editor bağlantısı](image-editor.md) |
| Material | Sabit Material Output, Node Properties, grafik düzenleme ve Auto Layout. Slot bazında Assign/Replace, Used By ve kaynak dokuyu Image Editor'da açma. |
| IK / Rig | İzole viewport ve bağımsız ek açılar. İskelet/rest, Skin bağlama ve ağırlık, yardımcılar ve Pose / Face. Parça şablonları, Poz Öğret ve ileri kontroller [Modüler Rig planında](plans/3d-modular-rig-plan.md). |
| Animation | Tüm sahnenin nesne/kamera/ışık/rig klipleri, Auto Key, Motion Paths, Ghost, Timeline/Curve/Dope düzenleri. [Timeline planı](plans/model3d-animation-timeline-plan.md) |
| Simulation | 3D Particle Graph, yerel statik collider, emitter yerleştirme ve partikül denetimi. İleri cloth/fracture/liquid/gas ve Bake/Jobs kapsamı SIM10'a bağlıdır. [Uygulanan 3D Simulation profili](plans/v0.6.6-3d-simulation-acceptance.md) |
| Render | Kamera/ışık/stage, realtime önizleme, tek kare, kalite profili ve turntable. Çıktı kuyruğu ve sequence/video 3D4/Q5 ile genişler. [Render alt planı](render-mode-roadmap.md) |
| Export | Portable asset, GLB ve animation/game import profile |

## 3. Sahiplik sınırı

Modeling, UVW Map ve Material varlık kaynağını kendi görevlerinde düzenler.
Bağlı doku kaynakları Image Editor'da açılır. Bind/rest ve ağırlık
**3D → IK / Rig** altındadır. **3D → Animation** klibi ve anahtarları,
**3D → Render** seçili 3D sahnenin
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
| G3D4 — Rig ve animasyon | AN-F1 skeleton/skin/face/clip/socket. AN-F2 corrective/ileri kontrol/temas ve genel Modüler Rig. AN-F3 uzmanlık paketleri. | v0.6.5 A8, bind/rest round-trip ve Character Bake. Dar Game önizlemesi v0.8.0 kapsamındadır. Genel Rig ve ileri fazlar kendi kabul senaryolarına sahiptir. |
| G3D5 — üretim paketi | LOD, import/export diagnostics, asset variant, Game handoff ve Q5 Render genişlemesi | GLB/portable kaynak, material ve skeleton gerçek projede tüketilir. Render kuyruk ve final çıktı kabulü geçer |

Bu aşamalar [3D4 kalite programındaki](production-3d-roadmap.md) Q0–Q5 teknik
teslimlerle eşlenir; iki ayrı geometri veya rig implementasyonu geliştirilmez.

## 5. İlk kabul projesi

Bir hard-surface prop, iki material, basit çevre parçası ve rig-ready karakter
üretilir. Turntable preview, portable save/open ve GLB çıktısı doğrulanır.
Karakter 3D Animation'da pozlanır ve 3D Render'da seçili kameradan çıktı
alınır. Prop ve material Game scene'inde prefab'a bağlanır. Kaynak revizyonu
değişince ilgili tüketicide stale/review tanısı görünür.
