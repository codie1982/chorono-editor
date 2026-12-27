# Assets, appearance and delivery

## Import and appearance

`import_asset` takes a file name, MIME type and base64 content, not an arbitrary local path or server-fetched URL. Read a user-authorized file using the host's file tools, encode its bytes, and send them through the import tool. Use returned asset/layer ids. Imported media appears in the real asset pipeline; examine the result before changing geometry or typography.

For fonts, import the actual supported font file, read the registered family from the asset metadata, then apply that family. Do not assume that a guessed font name loaded correctly. The pipeline supports WOFF, WOFF2, TTF and OTF. Check the current input size limits with `get_capabilities`.

`Layer.font`, `Layer.stroke` and `Layer.shapeParam` expose typography, strokes, geometry and appearance. Advanced native `replace_layer_fields` (legacy `patch_object`) accepts Layer fields through its discovered schema and `batch_actions`. For effects, masks, gradients, blend modes, repeaters and nested typography, inspect the property schema and `layer.data` first. Use `layer.patch` for recursive object merging. `Layer.set` and `replace_layer_fields` replace nested objects and can remove omitted fields.

## Basic Shape image paint and composition background

Discover the connected property schema first. Fill modes are `solid`, `gradient`, `image`, `none`; stroke has explicit `solid`, `gradient`, `none` with legacy omission preserved. Image paint uses a registered **image asset ID**, not a URL, file path or video. Example serializable fill:

```json
{"type":"image","image":{"version":1,"assetId":"RETURNED_IMAGE_ASSET_ID","fit":"cover","offsetX":0,"offsetY":0,"scale":1,"rotationDeg":0}}
```

`fit` is `cover`, `contain` or `fill` (UI Stretch). Offsets are layer-local pixels, scale a positive uniform factor, rotation clockwise degrees around the local paint-box centre after fitting. Offset/scale/rotation have numeric property paths `style.fill.image.*`; source asset and fit stay static. `none` is transparent and retains inactive payloads/keys. The editor's Import image paint button registers the image and assigns paint in one Undo without inserting an Image layer. MCP `import_asset` retains its normal layer insertion behavior; do not promise the new UI action as an MCP tool. For procedural edits use `layer.patch({style:{fill:...}})` through the existing read/revision/script-plan workflow and preserve inactive fields read from source; do not replace sibling stroke/style or existing keys.

Composition source uses `composition.backgroundFill` with the same fill payload and `composition.backgroundInExport` (default true); legacy `backgroundColor/backgroundGradient` still load. `backgroundInExport:false` keeps the editor background but excludes it from PNG, frame sequences, SVG and runtime/HTML source. Explicit export colors override it. Portable editable saves keep both settings. SVG's async output embeds imported blob-backed paint assets; a missing source rejects export explicitly. Static SVG evaluates the selected time. Animated SVG supports outer transform/opacity as before; animated internal image placement is frozen and warned. Inspect actual previews/exports; do not claim video fill, UV mapping or external native-player compatibility from this paint feature.

## Native spline sub-object editing

One selected spline exposes Point / Edge / Object in the separate Spline & Boolean panel,
plus viewport right-click entries. Object means an existing SubShape, including
its contours/holes. Point coordinates/handles, Edge line/curve type and Object
name/contour status have separate native inspectors. Done returns to outer layer
Properties/shared paint. Selection state is transient and never enters scene
JSON. Native source edits reject competing keyed/wired coordinates instead of
replacing evaluated poses. Existing source IDs, keys and times remain intact.
Headless MCP edits use explicit mode/IDs, not a persistent UI editing context.
Do not manufacture mode fields in serialized spline data. In native editing, Add
appends a fresh SubShape; Done restores separate-layer Add. Continue requires one
selected open endpoint. Local sub-object Move/Rotate/Scale, independent shared
Fill/Stroke and remembered Auto Close are available. In the editor Line tool,
right-click closes placed anchors when Auto Close is on (three anchors minimum);
when off it finishes open. Enter finishes open and Escape cancels. The preference
is shown in the separate Spline & Boolean panel before the first point. Start-point
acquisition also uses a 10 CSS-pixel
radius and at least three anchors. Native Topology now supports Attach/Detach/Copy, Join/Connect/Weld, Refine/Divide
and mode-owned Delete. Attach consumes a static, unreferenced source and uses
the active layer paint; Detach preserves outer tracks on a sibling. Unsafe
geometry drivers/references reject with a reason. The same source operations,
plus Offset/Chamfer/Fillet and owned Boolean recipes, are available through the
[native plan workflow](spline-editing.md). UI gestures, panel mode and global
Auto Close/snap preferences are not script-controlled scene data.

## Boxed 3D models

In the editor, use Layers → Add → **3D Objects → Import GLB / glTF**. With camera editing off, the Select tool's eight handles resize the 2D box; Properties → **2D Model Box · px** edits the same width/height. Box dimensions remain distinct from internal model scale and camera framing. A small original sample is shipped at `examples/3d/chorono-robot.glb`.

Import GLB 2 or self-contained glTF 2 with `import_asset`, MIME `model/gltf-binary` or `model/gltf+json`. Send raw base64 bytes, not a path or data URL. The encoded input limit accommodates a 16 MiB raw model; the importer still checks decoded size and workload. The result creates a `model3d` asset and layer through the native import transaction. Use its `addedLayerIds`, then read `get_scene` for the asset id and complete `Layer.model3d` before editing. The first slice has bounded decoded preparation, embedded PNG/JPEG/WebP textures, imported materials and default pose. The importer reports external companion files or compressed codecs as errors. Native embedded clip playback is available in Edit content after explicit part-editing promotion.

The outer `Layer.transform` remains 2D composition pixels. `model3d.position/rotation/scale` affect the internal model; rotation is degrees. Presentation framing normalizes the imported bounding sphere to radius one under a wrapper, preserving original node transforms. `model3d.camera` uses yaw/pitch degrees, distance, targetX/Y/Z and fov. Use `update_model3d` to deep-merge static model pose, camera and lighting, with optional `box.width/height` in 2D pixels; discover its exact schema with `get_capabilities({toolName:'update_model3d'})`. It keeps the asset id, source version, omitted fields, outer transform and tracks. Read `get_scene` immediately before the edit and pass its revision/readToken. For example, `{layerId:'MODEL_ID',patch:{rotation:{y:30},camera:{yaw:45}},box:{width:600}}` changes only those values. Thin instances must be edited through their source layer id. The viewport control strip's explicit **3D camera** toggle changes saved output framing; it is not an inspection-only view. Its off state retains ordinary 2D movement. Driven camera source gestures/reset refuse rather than erase keys/bindings/expressions. Imported clips stay in the source asset and are not expanded into Timeline tracks by this slice.

**2D key scope:** animate only the outer layer (2D position/rotation/scale/opacity and supported outer compositing fields). Internal `model3d.*` placement/camera/light fields remain available as static Properties; never key them through `Layer.key`, `Timeline.key` or keyframe tools on the main 2D Timeline. Native authoring rejects those targets. Existing saved internal tracks are preserved for round-trip/evaluation compatibility but excluded from 2D authoring views and bulk clear. The native UI now offers a shared static content detail host for Shape, Bezier Path and model placement: Layers/Explorer/viewport right-click → Edit content; shape/model viewport double-click also opens it. Path double-click keeps the existing Pen behavior. Apply is one source Undo; Cancel preserves source; any intervening source revision blocks stale Apply. This is a native UI workflow, not a new MCP tool. For model content, the native detail UI now has a private **Content Timeline**: create/select/name clips, set duration/loop/default clip, key numeric placement/camera channels, edit Keys/Curve, and Apply/Cancel. Main 2D keys are not copied there. Inspector edits with a clip selected write keys at its local playhead; lighting stays static. The first authored clip upgrades only `model3d.version` to 2; unedited v1 models stay v1. Generic patches cannot replace private clips or write their owned base channels; use Edit content. This manual UI capability is not a new MCP/script method. Never manufacture a public inner-context flag or overwrite clip JSON to bypass it. The native detail editor now supports explicit v3 part editing: SHA-256/index-bound node tree and XYZ translation, separate inspection/output cameras with orthographic presets, per-instance PBR overrides using existing embedded UV/texture slots, native skeleton/morph clip select/play/scrub/in-out/speed/loop, private node/visibility/native-time keys, up to eight shared-depth model slots, exposed typed Wire/expression inputs, turntable and assembly explode. Native-owned channels cannot gain a competing authored writer. Inspection never saves the output camera without Use view for output. Apply/Cancel remains one main Undo; a newer source revision blocks Apply. Thin instances may own only exposed input values (`model3dInputValues`), with source definitions retained. Full rig editing, external HDRI/texture import and UV authoring remain separate. These are native UI capabilities: do not invent MCP node/clip/structural mutation methods or overwrite private content JSON.

The native Modeling Add menu arms mouse creation. Box/Cylinder/Cone use base drag → release → free mouse height → second click; Sphere/Plane and Rectangle/Circle curves use one drag; Ellipse uses two radii. XY/XZ/YZ planes, scene units, numeric completion and Escape cancellation share one local Undo, then one main Apply. Native parametric meshes use source v4, editable meshes/stacks v5, and scenes carrying independent Shape curves v6 (modeling v1 or v2). Shape source is `model3d.shapes` version1; derived lines/cubic snapshots are not ordinary JSON caches. Curves support selection, Inspector, independent Duplicate and portable/raster output. Their initial GLB profile explicitly requires a generated surface; native curves use Classic WebGL2 and are unsupported in Player/runtime/SDK. The Curve3D profile snapshot preserves local controls and displays any increased sampling tolerance; existing sample/collision budgets still apply. In a source checkout, see the creation contract in `src/lib/model3d/modeling/creation/README.md`.

For structural MCP authoring, discover the actual schemas of `extrude_model3d_face`, `edit_model3d_poly`, `transfer_model3d_mesh`, `edit_model3d_modifier_stack`, `duplicate_model3d_objects` and `array_model3d_objects`. Native mouse creation/Shape addition has no scripting tool; do not invent one. Get a fresh scene revision/readToken before supported structural edits.

Use prepared raster previews/image sequences and portable source. Basic/native runtime and standalone HTML exports reject boxed 3D; SVG reports unsupported-layer warnings. Internal surfaces cap the long side at 2048 pixels in this first slice. A boxed scene can display its active output camera, a chosen scene camera, a movable box camera, or an imported image/video in the same 2D layer. Full rig/IK editing, 3D physics and a separate full 3D workspace remain outside this scope. Native clip playback and scoped private key editing do not imply bone-curve import to the main Timeline.

### Native Skin on procedural objects

In Animation, select a primitive and use **Skeleton → Add Skin**. Skeleton
owns bone creation, parent and rest. **Weights** edits normalized source
vertex weights. **Weight Paint** in the same task brushes only visible
logical vertices. Use the bone lock to preserve its weight during editing.
A stroke is one draft Undo step and Esc cancels it. **Pose / Face** edits local FK deltas and bind-space
correctives. Use **Rebind to Rest** after a rest or hierarchy edit.
**Commit rig** validates the result and writes one native draft edit.
Portable source retains the editable rig. Current-pose GLB exports the
deformed mesh. Native Skin authoring is a desktop editor workflow.

### Face Controls on imported models

In 3D Modeling, open **IK / Rig → Pose / Face → Face Rig** and select
the character. **Match named targets** previews unique, unassigned morphs.
Review **Face bindings** for ambiguous names and save the mapping.
Use **+ Add helper** for a connected patch of existing vertices. Drag an
ellipse, name it, review Weights and choose **Bind helper**. Use Closure to
bring the two sides together, or zero Closure and use Move X/Y/Z for a
translation. A native object requires **Save rig project** and reopening its
evaluated surface. Existing imported models keep the original asset.

Name each control and use **+ Add slider** or **+ Add button**. Each starts
unconnected. In **Wire Parameters**, select a Face input as source and a
helper or mapped role as target. Add a wire per eyelid for a shared slider.
Use multiplier 1 and offset 0 for direct motion, or −1 and 1 to invert.
A button alternates between 0 and 1. A wired target cannot also own keys.
Use Apply & return to publish the draft. Arrange existing controls in
**Face board → Arrange**. Pair two independent sliders for an XY pad.
Use `edit_model3d_character` or `scene.model.editCharacter` with
`edit:{kind:'face_board',rows:[{input:xId,y:yId},{input:buttonId,half:true}]}`
using actual input IDs, the owner, instance and current assetRevision.
The axes remain separate [0,1] Wire sources. Omitted inputs remain visible.
A button can occupy half a row and cannot be an axis. IDs must be unique.
Use empty rows to restore the default layout. Read back `face.board`.

For a 2D joint follower use `edit:{kind:'attach',layerId,jointId,socket,keepMotion:true}`
to retain the original XY curve at composition samples. For one still
position use `keepTimeMs` instead. Both require a live 3D box. Capture
requires visible points and allows at most 1,800 intervals for a path.
Inspect followers at several times. Use a pin for a linked 3D point light.

Read inputs, helpers and evaluated values with `get_model3d_character`.
Use `edit_model3d_character` or `scene.model.editCharacter` with
`kind:"face_input"`, a stable `input_` ID followed by 32 lowercase hex
digits, a `name`, `control:"slider"` or `"button"`, and `value` in [0,1].
Use `face_helper` for an existing picked ID and optional strength, falloff,
close, x, y, z percentages. Use `remove_face_endpoint` after disconnecting.
Surface picking is interactive. Read `get_model3d_wires` or
`scene.model.wires` for the exact paths. Save one model connection per
`edit_model3d_wire` or `scene.model.editWire` call.

### Look At

Read `get_model3d_wires` or `scene.model.wires({ownerId})` for the current
`lookAt`, `points` and numeric channels. Use **Link · Look At** in the Modeling, Animation or
Rig → Pose / Face Inspector to open the dockable **Look At** panel. Desktop
users can also use **Graph Editors → Look At** or **Window → Look At**.
The Weight link icon opens Wire Parameters in the current workspace.
Point helpers are viewport-only.
In the source owner's scene use `edit_model3d_wire` or `scene.model.editWire`.
The following examples use existing, editable imported nodes. Substitute
actual IDs from the owner's inventory. Use a fresh, unique helper ID.

```js
scene.model.editWire({ownerId:"actor",edit:{operation:"add_point",id:"gaze",
  name:"Gaze",position:{x:0,y:1.5,z:2}}})
```

```js
scene.model.editWire({ownerId:"actor",edit:{operation:"look_at",axis:"+Z",
  settings:{limits:{yaw:12,pitch:10},up:"+Y",weight:1},
  sources:[{instanceId:"primary",nodeId:"n4"},{instanceId:"primary",nodeId:"n5"}],
  target:{instanceId:"@scene",nodeId:"gaze"}}})
```

To attach an existing Point, supply its position in the **new** parent's local
units. Choose a verified parent outside the driven subtrees. Omit `parent`
to detach and pass world metres. The Inspector's **Point space** selector
converts the position automatically. Set the space before adding XYZ keys
or Wires, since a change with existing drivers is rejected.

```js
scene.model.editWire({ownerId:"actor",edit:{operation:"point_space",id:"gaze",
  parent:{instanceId:"primary",nodeId:"n2"},position:{x:0,y:0,z:1}}})
```

Each example is a separate write. Follow the normal read and apply protocol.
Use `move_point` with `id` and a full XYZ `position` in the active frame or drive
`model3d.sceneObjects.objectsById.gaze.position.x` and its Y/Z siblings.
Read the per-source Weight channel from the returned numeric channels.
Its value is 0–1. Use it for a private clip or Wire. Remove Weight keys and
Wires before `unlink_look_at` with one `source` address to restore its sampled
rotation. A new `look_at` replaces all options. Omit `settings` for shortest
arc, full influence, no correction and no angle limits. Optional `up` is a
signed world axis. Limits use symmetric yaw 0–180° and pitch 0–90° relative
to the sampled pose. Clamping preserves the roll relative to the projected
up vector, including a partial Weight or an intentional offset. A degenerate
up projection uses only the shortest rotation. Undo and Redo restore the
saved target and forward axis. The Inspector captures **Keep offset** per source.
For script and MCP edits pass the equivalent normalized local
`settings.offset` as `{kind:"quaternion",x:0,y:0,z:0,w:1}` for identity or the
measured inverse aim times sampled orientation. Use separate edits when
corrections differ.
Each source has a single outgoing aim. Linking again replaces it. Axes are
`+X`, `-X`, `+Y`, `-Y`, `+Z`, `-Z`. Native IDs use `@primitive` or `@shape`.
Imported addresses use a content instance ID with a node ID or `@instance`.
Cameras, lamps and helpers use `@scene` and can only be targets. Check
nearby frames and both pupils. Use a portable editor project or rendered
frames for delivery. A GLB freezes the current pose.

### Face masks, gaze and speech notes

In **Pose library**, select a face mask before saving or applying a partial pose.
Choosing no mask includes all stored channels. A stale mask disables application
until the selection is cleared or updated. Use `save_pose` with `mask` and
`apply_pose` with `poseId`, `mask` and optional `weight` in [0,1]. Each entry is
a bound role or exact input/helper ID. Select the Wire source. Joint offsets
and unselected face keys are preserved. A target driven by a Wire is rejected.

On **Face bindings**, bind both eyes and choose a separate **Near focus target**.
For `bind_face`, keep all existing bindings and add `eyes.focus` with
`nodeId`, local XYZ `offset` in asset units and `forward` equal to 1 or −1.
The forward axis is that sign times the horizontal axis crossed with the
vertical axis. A horizontal Y and vertical X pair uses −1 to look along +Z.
Animate or wire `eyeFocus` from manual look (0) to shared target (1).
**Look XY** previews manual channels. Release applies one edit and Escape
cancels. Driven or keyed fields retain their source. Check the viewport for
clamped eyes. The target uses the sampled hierarchy before the IK pass.

For a jaw-dependent field, use `face_helper` with `jawRange:{start:10,end:30}`
in degrees, or `null` to remove the gate. Bind the jaw first. The evaluated
helper weight is multiplied by a linear ramp over the absolute jaw offset
before skinning. The original mesh and authored weight remain unchanged.

To time a saved pose manually, add single-letter `note` markers to a private
clip. Use the **Speech notes** selector with a saved pose and face mask, or
call `edit_model3d_animation` with this edit. QuickJS uses the same edit
through `scene.model.editAnimation`. Substitute real IDs from the document.

```json
{
  "operation": "speech_notes", "clipId": "dialogue", "instanceId": "primary",
  "poseId": "<saved pose ID>", "letter": "M",
  "mask": ["jawOpen", "viseme.MBP"], "weight": 1
}
```

The groups are M/B/P, A/E, O/Ö/U/Ü, I/ı, İ/i and a dash for rest. The
operation samples the original clip at each note, blends the saved pose on
the mask and writes up to 250 matching times in one edit. Any existing key
in the mask protects its entire cue. If no writable notes remain, the
command reports an error. Labels and calibration belong to the artist.
No transcription, speech generation or external service runs in the editor.

Read the mapped roles with `inspect_model3d_face` or `scene.model.face`.
The optional roles `browRaise.L`, `browRaise.R`, `cheekPuff.L` and
`cheekPuff.R` use the normalized range 0–1. For existing targets, use
`edit_model3d_character` or `scene.model.editCharacter` with the current
owner, instance and revision. Use `bind_face` for explicit node/index pairs
and `pose` for values. Preserve unrelated assignments and check ownership.
Map jaw and eye bones or map blink and smile controls to the imported
mesh's morph targets. Choose **Save face rig** for changed bindings and drive their values through Wire Parameters. Neutral previews
zero values. Portable projects, raster output and current-frame GLB
preserve the saved expression. Web Player Scene rejects this profile.
With a private clip selected,
**Set current pose keys** keys the mapped scalar face controls and imported
local joint quaternion offsets at its playhead. **Pose library** stores
named control poses. **Motion → Crossfade** previews an overlap between two
authored clips. Key and pose authoring uses the native editor. In its
Motion Inspector, **Character Package** exports the selected imported
character's original assets, editable rig/keys and sampled pose clips.
Projects with helpers need decoder `chorono-local-trs-morph-helpers-v2`.
It samples effective helper weights and replays the original fields. Keep
the editable source to change the bindings. Without helpers the original
decoder remains in use. **Open Character Package** verifies an offline file. **Save
editable 3D scene** extracts ordinary portable scene JSON.

### Pose Driver on imported skeletons

Use **IK / Rig → Pose / Face → Pose Driver** and **Angle measurement** to
select **Start bone**, its child **End bone**, **Reference node**, and a local
reference direction. The panel reads the angle after the FK or IK pose is
evaluated. Teach FK test or named bone poses at normalized sample positions.
For the grip example, angle 90° maps to open pose 0, angle 35° to closed
pose 1, and position 0.5 contains the cup grip. Set **Hold pose** to 1 and
**Held pose position** to 0.5 to keep that grip as the arm rises.

Private Animation clips key **Hold weight** and **Held pose position**.
The numeric 3D Wire catalogue exposes the same `hold` and `holdPosition`
channels. The measured angle is currently a panel readout. The
`inspect_model3d_ik` returns the detached authored `poseDriver` record
or null. Setups and samples use the native editor. The MCP tool exposes no mutation
or SceneAPI mutation for this record.

Portable source keeps the editable setup. Raster, current-pose GLB and
Character Package bake share the pose evaluator. Disconnect enabled
incoming scene wires from outside the selected character before packaging.
Web Player Scene rejects the live pose driver profile. In a source checkout, see the
Pose Driver section of `src/lib/model3d/rig/README.md`.

### Saved IK on imported skeletons

Use `inspect_model3d_ik({ownerId, instanceId})` to read the imported chains,
their exact asset SHA-256 revision and the current saved setting. `ownerId`
comes from `get_scene.scene.layers` or `get_scene.scene.projectModelScenes`.
Use the explicit content instance id. A single imported model uses `primary`.

To save a chain, choose a returned `tipId`. Read `get_scene` again to obtain
fresh source authority. Call `set_model3d_ik` directly with `ownerId`,
`instanceId`, `assetRevision`, the new `expectedRevision` and `readToken`, and
`ik: {tipId, targetOffset: {x, y, z}, poleOffset: {x, y, z}, influence}`.
Offsets use normalized instance XYZ axes from the sampled FK tip and chain
root, respectively. Influence is 0–1. Pass `ik: null` to remove the control.
For foot contacts, `set_model3d_ik` and `scene.model.setIk` accept
`ik.contacts` with ordered, non-overlapping intervals. On a level moving
platform choose a plant with its native `propId`, local `anchor`, `sole`
in metres and `preserveOrientation:true`. Also specify a unique ID,
`startMs`, exclusive `endMs`, `releaseMs` and `weight`. This preserves the
sampled FK ankle orientation during IK. Calibrate the sole in a loaded
pose. Check sliding and penetration separately in a preview. It does not
follow the slope of a rotating platform. Keep prop contacts in the full
project. Use a ground anchor for a standalone character.
Each changed edit is one Undo step. The scene source and Animation inspector
use the same imported-chain validation and 3D pose evaluator. Edit a thin
layer through its source owner.

### Desktop render layers

Read the source using `get_scene`. For a 2D box, time is composition milliseconds. A standalone project 3D scene uses its scene ID as `layerId` and model-local milliseconds. For CPU PNG choose an enabled camera without changing the active camera. Supply the complete saved render settings with device `cpu` and format `png`. The Desktop queue uses the panel's environment. Older still requests for other formats or implicit GPU settings use the local Render service.

```js
const request = { layerId, cameraId, timeMs: 500, settings,
  background: 'transparent', target: {mode:'only', instanceId},
  passes: ['beauty','alpha','mask'] }
```

1. Call `start_model3d_render({...request,checkOnly:true})` to validate and estimate uncompressed bytes. Select an existing instance ID or use `primitiveId` for a native object. Omit target for the entire scene. Mask requires an isolated transparent model. CPU and transparent WebGL2 Toon (material or ramp profile) provide Alpha. Choose GPU with shader toon, PNG and background transparent for that path. Select CPU when WebGL2 alpha is unavailable. Alpha and Mask use coverage from the verified RGBA frame. For sequences supply fps and frameCount, or replace cameraId, timeMs and frameCount with ordered shots. Both shot endpoints are inclusive. At a shared boundary the incoming shot wins.
2. Submit `start_model3d_render(request)` and poll `get_model3d_render_job({jobId})` from the same connection and editor. Inspect the saved still or use previewIndex with previewPass for a small display thumbnail of a delivered pass. Report missing channels or an interrupted job. Cancel active work with `cancel_model3d_render`. Desktop handles expire after one hour and are limited to 128 per broker.
3. Read the source again before each `apply_model3d_render` and include expectedRevision and readToken. Use operation `use_render` with a zero-based index to put one frame in the unchanged source box. Use `use_sequence` without an index to bind all 2–1800 frames to the box start. The last frame holds. Optionally select a delivered `maskPass` of alpha or mask. Omit `maskJobId` for the same job. Another owned job needs a matching source, resolution, frame rate and identical camera/time per sample. Re-read before applying. Example QuickJS request `scene.render.edit({jobId,operation:'use_sequence',maskPass:'mask'})`. Use `live_preview` with the current zero-based index to restore its camera. Standalone scenes have no box. Use portable editor projects or raster outputs for sequences.
4. For Export, pass the latest outputRevision as expectedOutputRevision. Use `add_layers` for delivered Beauty, baked DOF or coverage. Coverage clips start hidden. Use `edit_clip` with clipId, opacity in 0–1, blend, visible, layerIndex or a half-open inFrame/outFrame range. Supply maskJobId and maskClipId for an owned mask. A visibleMask clip can mask the same job. Alpha and isolated mask require a different job. Use invertMask when needed. Use `remove_clip` to remove an existing clip. Reread after a conflict. Original PNGs stay intact.
5. QuickJS supports one deferred `scene.render` request per script. Use capabilities, start, list, status, outputs, preview, composition, export, edit or cancel with the corresponding input object. Status, preview, outputs and composition address one jobId. Include authorization only on the outer script. Check pendingRender on a dry run, then apply its plan using the plan-bound read token. Inspect the result on the outer response.

### Desktop CPU transport

With a current local runtime, choose CPU, PBR, transparent background and PNG. Use the complete settings object for the project. Remove enabled Toon GI, legacy GI, history and Toon finish before setting `settings.transport`. An example profile follows.

```js
settings.transport = {
  version: 2, maxBounces: 2, environmentSamples: 2, lightSamples: 1,
  denoise: 0.8, guides: 'prefilter', sobol: false, adaptive: false
}
```

Check `start_model3d_render` with `checkOnly:true` or `scene.render.capabilities(request)` first. Look for `capacity.transport.version === 2` and for `capacity.transport.oidn` when denoise is positive. Submit through the same MCP tool or `scene.render.start(request)`. The saved HDR asset and authored lights drive the job. Without an HDR the world is black. No derived sun or studio sky is added. A scene with no emitters can look black.

CPU v2 samples a continuous HDR luminance distribution to reduce isolated bright pixels even with denoising off. With an active HDR dome, adaptive sampling below 256 base SPP can soften the first indirect reflection on rough, diffuse-bearing receivers. Use fixed sampling for a comparison with unmodified secondary roughness. Camera-visible materials are preserved. Keep a shot on one engine revision because identical seeds can produce different directions and adaptive sample counts after this change.

Use 0–4 additional bounces, 1–64 samples for each light count, denoise 0–1, and guides `prefilter`, `preview` or `none`. Denoising is spatial by default and can change small highlights. Sobol and adaptive sampling are independent opt-ins. Adaptive sampling discards four pilot rays per pixel and normally uses at most four times the selected SPP. With `adaptive:true`, set `glossyMinSamples` to an integer from 1 to 4096 to request a higher minimum on smooth surfaces. Check `capacity.transport.glossyMinSamples` for the supported maximum. Omit the field to keep the standard budget. A pilot hit with perceptual roughness ≤ 0.2 can trigger that minimum even above the normal limit. High settings such as 1024 can make glassy surfaces expensive. With OIDN enabled, the renderer estimates local filter bias. When the film budget permits, it also filters the diffuse contribution with symmetric same-surface samples to preserve the local reflection. This uses the existing sampling and denoise settings. Inspect both the reflection and the signed correction before raising the sample floor. This option works on any qualifying material. Optional `contact:{instanceId,nodeId,slotId,strength}` goes inside transport and requires one visible imported primitive with an occlusion texture. Use existing source IDs and strength 0–1. Binding is verified on the frozen pose.

For CPU PBR sequences use `settings.transport.temporal:true` with positive `denoise` when `capacity.transport.temporal` is true. Run the capability check before submitting. Keep the poses in one ordered job. The first pose of each shot and individual stills get spatial OIDN alone. Resume recomputes the partial shot from its start. Stable imported or primitive IDs and consistent triangle indexing allow reuse on opaque surfaces. Rapid changes and occlusions can reduce reuse. Use at most 2048 pixels per axis. Allow up to 192 MiB per history file including 40 bytes per pixel and frozen geometry. UHD exceeds this budget. Review blinks, moving reflections and cuts in the rendered sequence. Disable `temporal` alone for a matched spatial-only control.

Request `beauty` first. Additional v2 channels are `primary`, `directD`, `directG`, `indirectD`, `indirectG`, `contactDelta`, `denoiseDelta`, `rawBeauty` and `sampleAO`. Use `ao:{radius:1,samples:16}` for sampled accessibility. Raw Beauty includes the contact correction. The signed denoise correction includes both spatial and temporal steps. Add it once to the raw premultiplied linear RGB to reconstruct the filtered image. The v1 specular and reflection passes are unavailable in this profile. Inspect original data with the layer export and pixel requests. The live viewport, Player, GPU and server do not evaluate this profile. Render settings have no Timeline, FX, State Machine or Wire Parameters channels.

### Original layer files

`list_model3d_render_jobs({})` and `scene.render.list({})` return live handles owned by this client and editor for the active document. Check the latest `outputRevision` on the completed job. Each example below is a separate QuickJS host request. Replace identifiers with values from that read.

```js
scene.render.export({jobId,expectedOutputRevision:outputRevision,
  passes:['depth','objectId'],from:0,count:1,name:'shot-data'})
```

The equivalent MCP tool is `export_model3d_layers`. The ZIP contains verified original planes, ID dictionaries where required and `layers.json`. Beauty is optional. Indices start at zero and count defaults to one. Choose a new base name. Above 30 MiB, reduce the range or use **3D Export → Show layers → Separate layer files**. The folder picker accepts an inclusive one-based range. Keep linear channels as little-endian floats and IDs as unsigned 32-bit integers. Image Editor copies are display PNGs.

```js
scene.render.edit({jobId,expectedOutputRevision:outputRevision,operation:'batch',edits:[
  {operation:'edit_clip',clipId,focus:{distance:3,radius:8,protectEdges:true}},
  {operation:'edit_clip',clipId,opacity:0.85}
]})
```

Use `apply_model3d_render` for the native equivalent. A batch validates up to 32 add, edit or remove operations against one output and publishes once. A stale revision, an unavailable range or an invalid mask rejects the whole update. Focus requires Beauty and retained Depth. Use `clearFocus:true` to restore the original. A clip edit only changes the Export composition.

### Inspecting CPU data

Use `passes:['beauty','objectId','materialId','visibleMask','depth','normal']` with
`target:{mode:'visible',instanceId:'primary'}` to keep occluders in a CPU scene.
A primitive uses `primitiveId` instead of `instanceId`. Omit both the visible
target and visibleMask when only surface data is needed. Use the same
connection for `get_model3d_render_job` or the equivalent QuickJS operation.

```js
scene.render.preview({jobId,previewIndex:0,previewPass:'depth',pixel:{x:48,y:30}})
```

Pixel coordinates start at the top left of the full image. Read `pixel.value`
and `pixel.unit` for axial depth in scene units, signed world-space XYZ, or
coverage. For ID passes, `pixel.identity` gives instance and node, followed by
slot for materialId. Zero denotes an empty sample. Colors are only previews.
Depth, Normal and IDs cannot be inserted as color clips. Portable PNG
sequences retain only their original coverage channels.

## Save and export

| Goal | Tool and behavior |
| --- | --- |
| Editable portable project | `save_project`; local blob media is embedded and the scene remains editable |
| Reopen existing work | `list_projects`, then `load_project` by project name |
| Clean frame for inspection | `render_preview`; returns actual PNG image content |
| 3D frames and layers | `start_model3d_render`, `get_model3d_render_job`, then `apply_model3d_render` |
| Runtime playback data | `export_runtime`; preserves visual layers/visibility, embedded assets, timelines, parameters, wires, state machines and initial state. Physics ownership/recipes stay source-only because committed bake playback is carried by ordinary tracks. Inspect optimization and validation diagnostics. |
| Vector still | `export_svg`; report unsupported-feature/export warnings |
| Frame sequence | `export_sequence`; ZIP of images, bounded workload, no audio |
| Preferred final 2D output | `render_2d` with `backend:'auto'`; legacy auto delivery supports ZIP recovery. See [explicit profiles](#delivery-profiles) |
| Audio preview | `render_audio_preview`; real stereo PCM WAV plus peak/RMS/clipping, up to 10 seconds |
| Audio mix | `export_audio`; stereo PCM WAV with gain automation, fades, pan and master gain, up to 120 seconds / 24 MB |

Use the returned absolute path instead of inventing an output location. Only `save_project` accepts `overwrite:true`; exports never replace existing files, so use a fresh basename. Saved projects live under the configured project directory, with exports in its `exports/` subdirectory. Undo/redo affects scene history, not files. SVG defaults to time zero regardless of the live playhead; supply `timeMs` for a different vector frame and inspect all warnings.

Output work also shares the editor's managed resource budget and finite queue.
Complex geometry, dense runtime baking or large JSON/media copies can be refused
before allocation even when a tool's outer frame/duration/transport cap allows
them. These are admission policies, not a hard limit on native/browser process
RAM. Do not treat quota errors as permission to truncate data or silently lower
quality. Cancellation may keep a non-abortable encoder, renderer or consumer
active until it actually settles; the resource panel shows pending/protected and
failed-cleanup state. Legacy raw output helpers do not manage caller retention.

### Portable 3D sequences

After `use_sequence`, use **File → Save Scene JSON** in Desktop to keep the
editable model, its motion and the indexed PNG data together. A local editor
save accepts up to 32 MiB per indexed sequence within a 64 MiB JSON file.
Base64 and edit history count toward the file size. Other imported Blob
assets keep their 16 MiB limit. Keep an editable source copy before binding
a long sequence. A large embedded file can exceed the MCP scene limit
(32 Mi characters) on `get_scene` or `validate_scene`. Report that limitation.
Never reuse a previous write token. Read-only `render_preview` and explicit
`render_2d` video delivery can still run without transferring the scene.

### Delivery profiles

For Desktop 2D video, use the following request to measure the selected
output path on temporary samples. Remove `measurePerformance` for an
allocation-free plan. Remove both flags to save a verified movie in exports.

```json
{"intent":"video","container":"mp4","codec":"h264","encodingMethod":"saved","fps":24,"previewOnly":true,"measurePerformance":true}
```

`saved` keeps a verified PNG prefix across retries. To repair a visually
incorrect image pass `repairFromFrame` (one-based) on a saved delivery.
`direct` streams one RGBA frame at a time without recovery PNGs. An
interruption requires encoding the range again. File delivery accepts up to
720 seconds (86,400 frames at 120 fps), 120 fps and even dimensions from 32 through 4096. It returns
file metadata without inline video data. Use a client timeout appropriate for
the scene. Sample times include encoder startup, overlap in direct mode and
exclude new 3D source renders. Estimates are approximate. Neither method
applies to a retained 3D job or PNG ZIP. QuickJS cannot write movies.

Legacy inline MCP output is bounded to 300 frames, 4,194,304 pixels per frame and 24 MiB.
Large explicit desktop movies send one PNG at a time to the integrated encoder.
This does not raise the 24 MiB final movie limit. PNG archives and retained
render inputs keep their existing archive limits. No transport flag is needed.
Use an unused basename. The return value includes the exported path. Omitting
all new fields preserves legacy auto delivery with PNG archive recovery.

```json
{"intent":"video","container":"mov","codec":"hevc","includeAudio":true,"sampleRate":48000,"startTimeMs":2000,"endTimeMs":5000,"fps":24,"name":"shot-02"}
```

Send this to `render_2d` for an authored two-channel mix and 72 pictures in
[2000, 5000) ms. For state machines pass explicit `timelineIds`. MP4 and MOV
accept `h264` or `hevc` and AAC at 44100 or 48000 Hz. WebM uses `vp9` and
48 kHz Opus. Select `quality` (compact, balanced, high) or `bitrateKbps`
(100–100000). Explicit profiles fail if unavailable. Choose
`container:"png-sequence"` without video or audio options for a ZIP.
Keep embedded video sound muted and author audio layers separately.
Silence fails an explicit audio request. `export_audio` still delivers WAV.
The end time is exclusive. For an exact movie end, choose a duration of
an integer number of frames. Check `warnings` for extra picture time at
constant FPS. Audio covers only the requested interval.

To use retained 3D frames, send `intent:"video"`, `renderJobIds` (owned
job handles, including masks), `expectedOutputRevision` from the most
recent status read, and `renderSource` set to original, layer or composition.
For layer delivery set `renderClipId` from the first job. The first job sets
dimensions. The saved composition sets timing except for original delivery.
Use output-clock milliseconds starting on a frame boundary. Omit 2D controls
and audio. A box in a 2D scene can instead be included with the scene mix.
These are MCP file operations. QuickJS edits clips and cannot run an encoder.

## Editable audio clips

`import_asset` places audio in the requested/current timeline at `startMs` or the current playhead. `add_audio_clip` reuses an existing audio asset. Keep the returned clip id. An audio layer is one non-destructive clip: layer `startMs/endMs` are placement; `audio.startOffsetMs` is source-in. New clips have `audio.timelineId`; legacy clips without ownership are project audio.

Use `move_audio_clip`, `trim_audio_clip`, `split_audio_clip`, `set_audio_gain`, `set_audio_fades` and `patch_audio_clip`. Discover their exact schemas with `get_capabilities({toolName:...})` and choose direct calls or one atomic `batch_actions` edit in either profile. These share native editor commands and undo. Never use generic layer stretching for an audio trim. A left trim advances source-in; move preserves source-in; split shares the asset and preserves gain/fade continuity. Explicit timeline clones share existing objects/clips like visual layers; duplicate a clip for independent settings.

Inside a procedural script, `scene.audioClip(assetId,{timelineId,startMs,name})` reuses an imported asset. Layer handles expose `audioGain(gainDb,{timeMs,timelineId})`, `audioFades({fadeInMs,fadeOutMs})`, `moveAudio(startMs,options)`, `trimAudio({startMs,endMs},options)` and `splitAudio(timeMs,options)`. The split returns the right-hand handle; all use the same native audio commands. Read signatures before calling and supply a key time for animated gain. File import and WAV rendering remain separate MCP operations.

Gain is linear in project data (`audio.volume`, 0..4); use `set_audio_gain` for dB. 0 dB = 1, about -6.0206 dB = 0.5. Mute is separate and preserves the gain setting. `audio.pan` is -1..1; `fadeInMs/fadeOutMs` multiply gain automation. Use `upsert_keyframes` (legacy `set_keyframes`) with `audio.volume` on the owning timeline for envelopes. Split/move can preserve negative-time audio gain support keys; leave them intact to retain the audible easing curve.

`get_audio_state` reports actual live sources, decode failures and meters. `render_audio_preview` creates a playable WAV and measured levels; a PNG or `evaluate_frame` cannot verify sound. Specify `timelineIds` for deterministic state-machine previews. After editing, listen to representative WAVs, check clip timing and measured gain, then save the portable project. `normalize_audio_clip` measures the trimmed source peak (default -1 dBFS) and adjusts static gain; remove gain automation first. `set_audio_master` saves master gain/mute. WAV warnings report output clipping or silence. Runtime JSON is not a mixed soundtrack.

Both catalogs advertise the standalone measurement `normalize_audio_clip`.
It reports `callableInBatch:false`. Do not place it inside `batch_actions`
or invent a script peak-measurement method. Other native clip edits still use
the discovered batchable commands described above.

Run `validate_scene` and inspect representative image previews before saving the final handoff. A successful JSON save does not prove that media loaded, text fits or the animation loops cleanly.

Spline Properties offers No Fill, Solid Color, Linear/Radial/Angle/Reflected/Diamond
Gradient and Pattern Fill. These reuse existing `fill.type` values: gradients use
`gradient.type: 'linear'|'radial'|'angle'|'reflected'|'diamond'`, with 2–256 stops.
Each stop is `{offset:0..1,color,opacity?:0..100}`; stop opacity multiplies color
alpha. Fill opacity remains independent (0–100). Pattern uses image paint with
`image.repeat:true`, an image asset ID and the existing fit/offset/scale/rotation.
All payloads survive None and portable save/load. Angle SVG export reports its
720-sector vector approximation; Canvas/raster uses continuous native conic paint.
Diamond's transient Canvas texture follows render resolution up to 2048 px/side
and is governed by the shared render budget, never saved in scene JSON.

Spline Stroke paint additionally supports `type:'pattern'` with `image` placement
(the same versioned image asset contract, repeated along the painted line).
`dashArray` is local-pixel dash/gap data; optional `dashEnabled:false` retains its
sequence while painting solid. `lineCap` butt/round/square, `lineJoin` miter/round/
bevel and `alignment` inside/center/outside remain existing source fields. Closed
spline alignments use true fill-rule masks, independent of whether Fill is enabled;
open/mixed contours paint Center. Stroke width and opacity remain independent.

The native 3D detail editor can explicitly convert a primitive to an Editable Mesh
(v5/modeling v2). Vertex, edge and face selection share its logical topology,
with a view-local X-Ray option. Portable load and raster output accept this source.
Use `extrude_model3d_face({layerId,objectId,faceId,distanceMeters})` after a fresh
scene read with its expectedRevision/readToken. It appends the same retained-base
M48 operation as the native Extrude UI. Zero is a no-op. One convex planar face,
one segment and an open Plane base are supported. A new cap preserves its face ID
and source UV values. Side UVs use normalized perimeter and 0..1 height.
Undo restores the previous source. Other component edits use the Edit Poly tool
documented below. Mirror and stack baking use the stack tool.
Released Player/runtime packages require the `editable-poly-3d` feature and currently
report it unsupported.

Use `edit_model3d_modifier_stack({layerId,objectId,edit})` for a native 3D
object's retained-base stack. Read the source and use its expectedRevision/readToken.
`edit` supports add (`type: editPoly|select|xform|mirror|subdivision|optimize|shell|uvwMap`, stable new `id`), update
(`id,settings`), select (`id,vertexIds`), toggle (`id,enabled`), move
(`id,direction:-1|1`, toward base/output), remove, applyThrough, and collapse.
Storage order runs base to output. A Select row produces a hard vertex mask;
empty selects none, disabled passes the prior mask. XForm settings are complete
XYZ vectors: translation/pivot in local metres, rotation/gizmoRotation in XYZ
degrees, and signed scale. Query single-tool capabilities for defaults.
Singular scale and partial-mask reflection are rejected. Edit Poly replays
Extrude commands; new Extrude appends to an enabled tail Edit Poly or creates
one at output. Invalid topology/dependencies fail atomically with Needs Rebind.
Apply Through bakes a prefix while retaining its mask for remaining rows.
Collapse bakes the evaluated mesh/UV/slots. Both are undoable source commands.

For native UVW Map, add a row with `type:'uvwMap'` and a stable modifier ID.
The initial snapshot fits Box to the mesh. Update `channelId`, `mapping`
and `frame` to project another way. Mapping kinds are `planar`, `box`,
`cylinder`, `sphere`, `shrinkWrap`, `face` and `xyz`. Angular methods
take axis x/y/z. Cylinder uses `caps` to opt into planar cap projection.
The frame uses `space:'gizmo'`, object-local `origin` and optional
`dimensions` in metres, `rotation` in XYZ degrees and a positive
`size`. Optional U/V pairs are `tile`, `offset` and `physicalSize`
in metres per repeat for supported methods. A face subset carries
`scope:{faceIds,fingerprint}` from the current row input. Use one XYZ row
with `mapping:{kind:'xyz',cells:8}` for a rest-space 3D checker. Place
topology operations before that row. Its target UV channel provides the
layout for a 256–1024 px sRGB GLB export bake. The supported profile has
one opaque material, complete checker coverage and nonoverlapping UVs
in tile 1001. Export changes its cloned material only. Collapse still
requires a baked scene texture.


Mirror keeps legacy `{offset}` local-X separate copies (default -1 m). Advanced
optional settings: `axes` (unique x/y/z), `offsetY/Z` metres, `bisect`,
`flipAxes` (keep negative instead of positive side), `merge` and
`mergeThreshold` 0–1 m. Merge joins only boundary counterparts on the plane;
UV corners stay independent. Bisect crossing faces must be planar/convex;
affected pins/packing must be removed/rebound explicitly. `clipping` is null
or `{inputFingerprint,vertices:{x/y/z:[input boundary vertex IDs]}}`, captured
explicitly; those IDs stay on the plane after upstream position changes.
Native controls provide Capture/Clear clipping seam. Topology changes require
recapture. No automatic arbitrary surface repair or UV coordinate flip.

Subdivision retains `{levels,boundary,crease,edgeIds,inputFingerprint}` defaults
`1,edgeAndCorner,0,[],""`. Optional `renderLevels` is integer viewport Levels
through4 and requires the enabled tail; put topology-bound tools before it.
Render refines the same control mesh and propagates viewport-authored UV/slots
and texture face-mask ownership. Choose equal Levels before Apply/Collapse to
select one baked resolution explicitly. Absent renderLevels keeps shared quality.
`surface:'cage'|'limit'` defaults cage. Limit projects all-quad vertex stencils
with boundary/infinite-crease rules; finite sharpness must fully decay first.
These are limit vertex positions with mesh normals, not analytic patches,
adaptive tessellation or sculpt/multires. UV0–UV3 remain linear face-varying.
Crease0–10 decays1/level;10 stays infinite; captured input edges need their
current topology fingerprint. Budgets reject invalid output atomically.

`duplicate_model3d_objects` copies 1–15 visible, unfrozen native objects within
the current 16-object scene budget. Default offset is zero; optional XYZ offset
is scene-local metres. Mesh/stack/UV and texture-set records detach, scene
material/image assets stay shared, and private authored keys get new IDs and
object targets. One Undo restores everything. Imported nodes, linked object
instances and exposed-input objects are outside this first Copy profile.

Shell settings are `{inner,outer,mode,rim,miterLimit}`; defaults are
`{inner:0.05,outer:0.05,mode:'even',rim:true,miterLimit:4}`. Offsets are
nonnegative object-local metres. Even thickness fits incident face planes;
normal mode uses averaged unit face normals. Only open boundaries get rim quads.
Zero total thickness is identity. Collapsed/inverted shells, excessive miters,
self-intersections and geometry/collision budgets fail atomically. Inner UVs
retain source values with reversed winding; rim charts use boundary arclength.

Bevel settings are `{width,segments}`; defaults are `.05 m` radius and one
segment. Width is the circular rolling-ball radius, not edge-to-edge distance.
Segments 1–8 preserve face contacts and add radial junction patches. Bevel
includes every sharp edge of a closed outward convex polyhedron. A simple
warped quad can be split along its outward supporting diagonal for evaluation.
Open, concave, coplanar-edge or incompatible corner neighborhoods require
preparation; excessive width/overlap and budgets reject before source mutation.
Each output face has independent UV charts; retained faces interpolate existing
UV0–UV3 fields, new strips use normalized edge/profile arclength. Slots inherit
parent faces. Old pins/winding/packing policies survive on retained face/corner
IDs; changed island boundaries may require a packing-group rebind.

Native Object Mode also has viewport-only 3D Snap controls: physical grid, native
origins and visible logical vertices/edge midpoints, 10 CSS-pixel acquisition.
A move aligns only its constrained scene-local axis; it never welds geometry.
Angle15° and uniform scale5% gesture increments share 2D rounding math. Imported
nodes/cameras/lights are not supported targets in this first native profile.
These are UI preferences, not a new MCP source operation. Numeric position
commands remain exact; final snapped coordinates use ordinary Undo/portable data.

`array_model3d_objects({layerId,objectIds,settings?})` creates independent native
objects in one source-read-gated Undo. Defaults: linear count3 including source,
stepX2m, stepY/Z0, mode incremental, space world. `mode:total` treats XYZ as
total span. `pattern:radial` uses axis x|y|z (Y default), centerX/Y/Z metres,
angle total degrees±360 (default360), closed true divides by count. Space local
uses the primary object's uniform TRS; world uses pinned authored scene frame.
16 total objects/source/key budgets apply. Linear copies preserve private keys
with offset; radial transform keys require explicit baking.

Stack `array` (M02) uses the same settings except space: all coordinates are
mesh-local. Count1–128 includes source; count1 is identity. Output has independent
stable occurrence IDs and UV0–UV3/seam/pin/pack/material transfers. No implicit
merge/caps/relative offsets or lazy-instance PolyStage. 8192 V/F,32768 corners
and 2M validation work bound realization. Native Object Array's wire preview
allocates no source copies/IDs; Apply allocates prepared copies once.


Native Edit Poly also supports `edit_model3d_poly({layerId,objectId,edit})`.
After a fresh scene read, pass exactly one version1 request:
`{kind:'inset-face',mode:'polygon',selectionIds:[faceId],parameters:{distance:0.1}}`,
`{kind:'target-weld',mode:'vertex',selectionIds:[sourceId,targetId],parameters:{}}`,
`{kind:'dissolve-edge',mode:'edge',selectionIds:[edgeId],parameters:{}}`, or
`{kind:'connect-edges',mode:'edge',selectionIds:[edgeA,edgeB],parameters:{}}`.
Connect accepts two or more distinct logical edges in a compatible planar convex
quad strip or ring. Optional `parameters.count` adds 1–8 evenly spaced cuts
per matched quad. Omit it for the original single midpoint cut. Incident faces
share the new vertices and interpolate corner UVs independently. Crossing or
unmatched selections are rejected.
Distances are local metres. Inset uses equal planar edge offsets; Weld preserves
the target ID/coordinate and separate UV corners. Dissolve accepts two coplanar
faces and rejects UV/material/normal discontinuities. Removed pins/pack targets,
invalid topology, collisions and budgets reject atomically. Each command is one
Undo and persists with the Edit Poly recipe. Existing face Extrude remains valid.

Component Edit Poly offers single-strip `chamfer-edges` and circular-profile
`fillet-edges` on disjoint sharp edges in a closed convex mesh. Fillet accepts
`parameters:{radius,segments}`, with radius in object-local metres and 2–8
segments. It also offers `extrude-boundary` in Edge/Border mode with
signed local-metre distance and normal or local-axis direction,
single-face `bevel-face` with signed height (`distance`), planar `inset`, and
optional uniform `capScale` (0.01–10, default 1) about the cap centroid,
`cap-border` on one complete planar loop and `bridge` for two open edges,
two equal-arity interior faces or two complete matching boundary loops.
Bridge uses integer `twist` steps for face and border loops. Get current logical
IDs and use the published tool schema.

Use `transfer_model3d_mesh({layerId,objectId,edit})` for static native meshes.
`{kind:'attach-object',sourceId}` consumes the source mesh, preserving its
evaluated placement, UV and materials as elements of the target.
`{kind:'detach-element',faceIds}` moves whole connected elements to a new
object and leaves at least one behind. Both bake evaluated modifier stacks
and publish a single Undo. Resolve external object bindings first.

The native3D stack also accepts `splineExtrude`, `sweep`, `lathe`, `bend`,
`pathDeform`. Add one row, then update settings using the actual capability
contract. Curve3D v1 stores id/closed and segment id+2–4 XYZ metre controls;
profile is1–8 XY contours, path is one3D curve. Generators replace incoming mesh
with new UV0–UV3 charts; apply authored UV/material edits after them. Sweep and
Path Deform share adaptive arc/RMF math; Bend uses gizmo-local Z limits, XZ bend,
XYZ degrees. Topology-preserving deforms retain UV/material/IDs and rebuild
surface normals. Source snapshots and typed rows remain editable, portable and
Undoable. These are bounded native authoring/output profiles, not new standalone
Player/runtime support. See the modeling README for source schema and limits.

Experimental native `skin` stack rows implement the Q1-O static organic trial.
They are separate from imported glTF rig previews. Settings contain one typed
NativeSkinSourcev1: object-local stable bones, rigid restLocal then poseDelta,
explicit inverseBind/fingerprints, normalized≤4 influences by source vertex ID
and sparse bind-space corrective targets (optional local-angle drivers).
Rest/topology changes require explicit rebind; unweighted vertices stay at rest.
Use native Rig Setup or the same fresh-read-gated modifier stack command.
Portable Chorono JSON retains the editable rig recipe; current-pose GLB bakes
native posed geometry and reports that it omits native skeleton/weight/target
assets. No new keyframe engine, DQ, brush, IK or Player/runtime support is claimed.

The native Animation UI can save one revision-bound two-bone IK chain per imported instance. Portable editor projects and raster output preserve the pose. Current Web Player Scene export refuses saved 3D IK. Use the direct inspect and set MCP tools described above when authoring this binding with MCP.

## Editable images and 3D surfaces

Use one connection for a private draft. `open_image_document({assetId})` reads a scene image or sheet. Omit assetId to create a new document with optional name, width and height. If the editor has a manual draft, leave it untouched. Keep the returned draftId and draftRevision. Opening, editing, discarding and applying each require fresh source authorization. `get_image_document({draftId,preview:true})` reads layer IDs, frames and PNG bytes. Read and edit previews are limited to 4 MiB.

Send `edit_image_document({draftId,draftRevision,edit})` with a kind from its schema. A mask belongs to the layer ID through a reorder. Fill without selection covers the canvas. Use document pixels from the top left for rectangle corners, lasso points or the Magic Wand seed. Tolerance is 0–255 on the active cel. Empty selections fail. Moves and copies clip at the canvas. Preview a proposed operation with previewOnly before committing it. Undo and redo advance draftRevision. A successful `apply_image_document` closes the draft and creates one scene undo. Use mode save to replace the same asset for all consumers, or saveAs to make a separate asset. A changed source blocks Apply. Use `discard_image_document` to drop the private history. Closing the document or 15 minutes of inactivity also releases it.

Use stroke with layerId, frameId, hex color, local size and points such as `[{x:4,y:5,pressure:0.8}]`. Set erase or mask explicitly. Flood takes a document seed and tolerance. Levels and gainOffsetGamma take params and channel (0 RGB, 1 red, 2 green, 3 blue). Exposure and hsl use their own params. Corrections affect the layer across frames in the float profile. Omit effectId to append or pass its ID to update. Use get_capabilities for ranges.

Read frameInfo and layer cels. The cel address is the layer/frame pair. Use copyCel or moveCel with layerId, from and destination frameId. An occupied cell requires replace:true. Masks stay with their frames. Use addFrame, moveFrame, removeFrame, setFps or setFrameDuration. A hold of three ticks at 20 FPS lasts 150 ms. Holds take 1–60 ticks and the document accepts 256 ticks total. A sheet repeats held cells for fixed-rate playback. The 8192 px and 16 megapixel limits still apply. Tile import needs one tick per frame.

Read `get_model3d_uv` with ownerId and native objectId. Inspect page-local face, island, edge and corner IDs. Supply preview for mark, clear, cut, pin, unwrap, relax, tile, policy or pack. Use tile to register a UDIM resolution. Policy replaces the specified faces' locks. Preview pack with faceIds, resolution [width,height], gap and border in pixels. targetTiles must be registered. Fit may reduce density. Inspect fixed islands, transfers, clearances, overlap and density in object-local units. Request qualityResolution for a separate measurement. Packing and quality reports support meshes of up to 512 faces. Repeat the exact operation as edit in `edit_model3d_uv` with channelId and fingerprint. Changes to the evaluated rest mesh or channel invalidate the preview. Select up to 512 faces per solve. Use UV Editor for imported meshes.

Use `get_model3d_material` with ownerId and instanceId (primary or @primitive). Select the exact nodeId and slotId and read again. Check users, texture IDs, typed graph ports, assetRevision, materialId and shaderReport. Send `edit_model3d_material` with that address, revision, materialId and a closed edit. Use unique before changing one shared slot. Re-read IDs after assigning. Cycle and incompatible port errors leave the graph unchanged. Use kind cartoonFilm for a hard two-band Cel surface. Choose CPU, Toon and PNG in Render Settings. Render Settings shows the selected slot family and the effective output. Edit Material Output returns to this slot. The GPU profile selector does not change CPU bands. The experimental GPU import and ordinary GLB viewers cannot reproduce the CPU override. Check an actual rendered frame. Keep a source Unlit surface unchanged unless the user requests lighting.

Read `get_model3d_texture` with ownerId and assignment, for example `{kind:"primitive",objectId:"Low",slotId:"base"}`. Imported slots require the exact instanceId, nodeId, meshId, slotId and revision. Create a set with `edit_model3d_texture` using `edit:{kind:"create",uvChannelId,resolution:[512,512]}`. Add a layer with `{kind:"addLayer",port:"map",name:"Ink"}`. Omit fill for painting. Request inspect:true for evaluated face triangles and source choices at time zero. Preview edits via the read tool with preview and port. Its PNG shows the layer stack without external image inputs or lighting. Read each UDIM tile to check seams.

Use faceMask with exact faceIds before restricted strokes. Faces sharing texels with excluded faces require separate UVs. Alternatively use paintMask with scalar value and edit it with mask:true. Explicitly clearMask to replace a mask. A stroke takes layerId, value, diameter in texels and [u,v,pressure] points local to the tile with V up. Surface takes frame dimensions, an inspection camera and screen [x,y,pressure] in CSS pixels from the top left. It projects onto visible UV patches. Use patchLayer for enabled, opacity or blend.

For normal and AO select a different high mesh by its returned sourceId (sources[].id). Use startBake with mode normal or ao, sourceId, resolution, tile, nonnegative outward and inward cage distances in evaluated scene units and a positive aoRadius for AO only. One job per document expires in ten minutes. The longest requested side is 4096 px, subject to memory and work budgets. Read with jobId and includePreview:true. Inspect preview.map and preview.diagnostics (base64 PNG), counts and state. Use applyBake with jobId when ready. Partial coverage needs allowPartial:true. Use cancelBake for failed, stale or unwanted results. The old image stays bound until successful Apply. These commands use the same ownerId and assignment and a fresh source read for every write.

QuickJS offers scene.image.open/read/edit/apply/discard, scene.uv.read/edit, scene.texture.read/edit and scene.material.read/edit. Use one method per script and omit transport fields. Inspect pendingOperation on a dry run and use the plan token to commit. Returned data is available to the caller after the script finishes.

## Desktop format and range checks

Use `export_2d({format:'dotlottie',timelineId:'intro',workArea:true,previewOnly:true})` to run the desktop converter without writing. Inspect `supported`, `losses`, `requirements`, `warnings` and exact `bytes` on success. Remove `previewOnly` to write a new file under exports, up to 24 MiB. Unsupported conversions fail before publishing. Keep the editable project separately.

- `lottie` writes vector Lottie JSON. `dotlottie` writes a v2 archive. `after-effects` writes JSON for Chorono Bridge. These formats use one timeline and optional work area. Specify the timeline for a state-machine scene.
- `html` embeds a scene and loads the runtime from a CDN. `web-player-json` includes playback requirements. Both use the whole project. Omit timeline and work-area options. Export mixed audio separately.
- `export_sequence({startTimeMs:2000,endTimeMs:5000,fps:24,previewOnly:true})` plans 72 samples from 2000 through 4958.333 ms. The end is exclusive. The same options apply to `render_2d` with `intent:'video'`. Check `totalRawBytes` (RGBA8 images plus optional stereo WAV) and set `maxRawBytes` to cap work before sampling. The compressed size is measured during encoding. Local delivery allows 300 frames, 4,194,304 pixels per frame and 24 MiB per file. File writes are MCP operations outside QuickJS.

CPU accepts ao with ao:{radius:1,samples:16}. White means fully open. Lit PBR
also accepts specular and reflection (direct and uniform environment linear
RGB already in Beauty). No reflected scene geometry. Add dof with
focus:{distance:3,radius:6,protectEdges:true} for a separate RGBA color layer.
Choose depth explicitly to refocus a Beauty clip later via edit_clip and focus
or clearFocus:true. Distance uses axial scene units and radius is 1–24 px.
The filter cannot restore hidden surfaces. Use the same fields in scene.render.

### Mesh Optimize and CPU Toon regions

After a fresh scene read, use `scene.model.stack({layerId,objectId,edit:{kind:"add",type:"optimize",id:"lod"}})`
or `edit_model3d_modifier_stack`. Run one host operation per script. On the next
authorized edit use `{kind:"update",id:"lod",settings:{mode:"percent",target:60,error:0.04}}`.
Percent means remaining triangles. Count is an integer in 1…N. Read
`JSON.parse(result.content).optimizations` from `get_model3d_mesh` or
`scene.model.mesh({ownerId:layerId,objectId})`. Check actual count and stop
reason. For selected polygons capture faceIds and inputFingerprint together
at 100 percent. Keep Optimize before Skin. Apply Through bakes triangles.
The 8192-triangle editable profile does not accept dense buffers. For a large
self-contained GLB use the Desktop 3D gallery's Optimize and Import GLB.
Keep the original for every LOD. Standard MCP import budgets still apply.

Use `scene.material.edit` with the current slot address, materialId and
assetRevision. A surface patch may supply `toon:{family:"celToon",bands:3,threshold:0.37,stops:[0.72],keyGain:1,fillGain:0.8,castShadow:true,receiveShadow:true,view:"lighting"}`.
Set bands minus two additional strictly increasing stops. Read back the slot.
CPU views are base, normal, lighting, contour, mask and composite. Restore
composite before final output. For a painted region send the complete
`region:{source:"paint",marks:[{u:0.4,v:0.5,radius:0.05,value:1}],palette:["#e8ae92"],amount:0.3,ink:0.2,threshold:0.37,shadow:"#787083",light:"#ffffff"}`.
Marks use normalized GLB UV0. Last stamp wins. A value of zero protects eyes
or brows. Source occlusion needs a bound linear red channel. Null removes
the region. Use CPU Toon PNG to inspect. Ordinary GLB viewers, GPU preview,
Timeline, Wire and state actions cannot reproduce or drive these static controls.

For a local Desktop GPU capture, choose `device:"gpu"`, `shader:"toon"`,
`toonProfile:"linear"` and material `view:"composite"`. Linear v5 uses
the frozen per-slot ramp, key and fill gains, cast and receive permissions,
directional face mask and painted palette. Geometry edges and regional ink
require WebGL2 floating-point render targets. Use CPU for blended contours,
conflicting shadow flags on a single grouped mesh, diagnostics, and Diffuse
GI planes. Probe Toon GI remains separate. An external GLB service does
not bind the Editor's slot overrides. No new timeline parameter is required.

### Character delivery

Use `export_model3d_character({ownerId, instanceId, assetRevision, rate:24})`
or `scene.model.package` for a full dependency check, bake and reopen.
Inspect warnings, excludedTracks, dependencies, poses and clips. Resolve
missing assets, outside wires or moving contact props before retrying.
The isolated package omits surrounding actors, placement and cameras.
Use write:true and a fresh name only for requested output. Report the path
and SHA-256. The broker caps transfer at 32 MiB. Use the native package
writer for larger results. Preview live 2D links in the editor. Bake their
XY before switching to rendered media. Live cuts and followers require
editor rendering and do not add Web Player support.

### Toon edges and film effects

For a CPU Toon shot read the addressed material slot first. Preserve its existing
surface settings in a surface edit. Set a positive outline width and use
`view:"composite"`. The optional `toon.edges` object has this complete shape.

```js
{ version:1, silhouette:true, depth:true, normal:true, depthPercent:1, normalDegrees:45 }
```

Depth is relative camera Z (0–100 percent). Normal is the geometric crease
angle (0–180 degrees). These controls do not use the display Normal pass.
Use contour view to inspect edges, then return to composite. Leave edges
absent to keep the previous profile. WebGL2 Toon profile geometry also binds per-slot edges on compatible opaque or masked materials.

For post-render editing request CPU Toon PNG passes `["beauty","clean","outline"]`.
Use a new source read before each write. Add only Beauty to the composition,
then edit its returned clip with the new output revision. Example host request

```js
scene.render.edit({jobId,expectedOutputRevision,operation:"edit_clip",clipId,
  ink:{opacity:.55,color:"#512a48"}})
```

Opacity zero gives the clean surface. Omit color to retain the original hue.
Use `clearInk:true` in place of ink to undo the override. Use Clean and
Outline individually for inspection or delivery. Showing Outline over Beauty
applies ink twice. These extra layers use 16 bytes/pixel each before encoding.

For editable 2D finishing use `edit_2d_effect_stack` on a flat visual layer or
pass the same operation to `scene.get(layerId).editEffect(operation)`.

```js
scene.get(layerId).editEffect({kind:"add",id:"keyLight",type:"filmLight",
  params:{sourceId:guideId,gain:.6,spanX:.12,spanY:.2,color:"#ffc97a"}})
```

Use an existing visual anchor for guideId, including a joint follower, or omit
sourceId for a fixed point. The effect receives light on the edited surface.
Use contact with a dark tint for a ground shadow. Other rows are filmGrade,
filmVignette, filmOutline (alpha) and filmLines (luma, alpha or both).
Avoid a second outline on an already inked render. Grade and light first,
then add lines. Inspect the chosen times with render_preview. Deliver raster
frames for clients without these plug-ins.

### Directional face shadows, temporal ink and indirect light

For an imported slot in the material workspace, follow the slot and open
Face Shadow SDF → Edit masks → Find UV islands. Choose an island or the
minimum head weight, then preview protection. Gold cells lose face shading,
including any shared with the selected island. Gray protection is retained.
Use protection limits the draft brush. Apply masks commits the change.
Cancel preview or cancel the mask draft to discard it. The UV analysis is
local to the Editor. MCP and Script can read or replace the resulting
version 1 protection mask through the material API. They cannot open the
interactive picker or infer a character's anatomical regions.

Use `get_model3d_material` or `scene.material.read` to inspect the current
slot first. In a surface edit set `toon.family` to `celToon`. Preserve the
other fields. Use `toon.face:null` to disable face shading. A four-texel
test pattern for one rigid surface is shown below.

```js
const face = {
  version:1, encoding:"directional-sdf-texel", headId:"@surface", keyId:"@key",
  right:[1,0,0], forward:[0,0,1], amount:1, rangeTexels:16, softnessTexels:1,
  size:4, faceMask:"ffff", protectMask:"0000",
  directions:[{degrees:-180,mask:"0000"},{degrees:-90,mask:"cccc"},
              {degrees:0,mask:"ffff"},{degrees:90,mask:"3333"}]
}
```

Replace the pattern with authored UV0 masks. For a rig supply a stable head
node ID on that instance. The light must be directional. Use an unambiguous
key or a resolved light ID. White means face area, protected area or light
depending on the map. Encode rows from top left, four bits per lowercase
hex digit, high bit first. The square side must be a multiple of four from
4 to 1024. Supply 3–32 increasing yaw angles in [−180°,180°) with every gap
under 180°, including the seam. Distances are in mask texels. CPU creates
signed distances during capture. Check the head and the eyes at multiple
times before requesting a long sequence.

Desktop CPU Toon accepts the following fields in a complete render request.
Use the current scene's layer, camera and full saved settings. For a host
script call one method per invocation. Run a dry plan and apply its plan ID
with the returned revision and token. The same input works with
`start_model3d_render` and `checkOnly:true` for MCP preflight.

```js
scene.render.capabilities({
  layerId, cameraId, timeMs:0, frameCount:8, fps:24, background:"transparent",
  settings:{...savedSettings, device:"cpu", shader:"toon", format:"png", samples:8,
    history:{version:1,method:"ink-coverage",weight:0.6,relativeDepth:0.01,normalDegrees:20},
    toonGI:{enabled:true,quality:"reference",strength:1,
      reference:{samples:8,seed:0,maxDistance:10,saturation:1,shadowMix:0.5}}},
  passes:["beauty","clean","outline","indirectDiffuse"]
})
```

For local CPU Toon PNG, add the following complete optional `settings.toonFinish`
object to the saved settings before preflight. The finish is frozen for each job.

```js
{ version:1, look:"authored", shadowWidthPx:1.5, outline:true,
  normalBlend:0, terminator:false, giSamples:8, denoise:0.8,
  giHistory:0, compactBeauty:false }
```

Use 1–2 output pixels for the shadow transition. The `studio` look overrides
face controls and key shadows for this job. Denoising only runs with `gi`.
Omit `toonGI` when using Diffuse GI. Temporal GI also requires `history`.
Changing to GPU clears CPU finish and stroke history. The local CPU finish
is unavailable on Render Server. For explicit face keys use the authored
directional key ID. The frozen capture resolves it to a native light ID.

After preflight use `scene.render.start` with the same request in a fresh
script. A cut, including one with the same camera, starts empty history.
Depth tolerance 0.01 means 1%. Omit history for independent frames. Choose
at least two samples and at most 4,194,304 pixels. A single still starts
empty. In this profile indirectDiffuse is 12 bytes per pixel of linear,
premultiplied RGB before gain. Inspect or export it separately. Beauty
already contains the final contribution. Reference accepts exactly one
directional key and strength 0–4. For probe lighting use eco, balanced
or high with strength 0.1–12 and omit the reference object. WebGL2 Toon
supports probes with ramp and geometry. It cannot deliver this raw pass.
Live viewport, Player and ordinary GLB viewers cannot reproduce the final
CPU shading. Deliver rendered frames where exact appearance matters.

### Desktop CPU Diffuse GI and face diagnostics

Use the current camera and complete settings for the selected layer. Leave out
the editor-only giPreferences and any toonGI block when requesting Diffuse.
Inspect the effective profile and supported passes before starting a job.
Use a separate dry run and plan application for each QuickJS operation.

```js
const { giPreferences, toonGI, history, ...base } = savedSettings
const request = {
  layerId, cameraId, timeMs: 0, frameCount: 8, fps: 24, background: "transparent",
  settings: { ...base, device: "cpu", shader: "toon", format: "png", samples: 8,
    gi: { version: 1, enabled: true, bounces: 2, intensity: 1,
          colorBleed: 1, toonCap: 0.15, seed: 42 } },
  passes: ["beauty", "directBeautyLinear", "diffuseGiRaw", "diffuseGiApplied",
           "giEligibleCoverage", "giDepthMean", "faceShadow"]
}
scene.render.capabilities(request)
```

Use `start_model3d_render` with `checkOnly:true` for the same check over MCP.
Then use `scene.render.start` or submit without checkOnly. Poll the same job.
Direct plus applied gives linear premultiplied Beauty. Never add raw GI to
Beauty. Inspect native float planes separately. The gain is 0–3, color bleed
0–1, Toon luminance cap 0–2, path length 1–4 and seed an unsigned 32-bit
integer. The indirect path uses the camera sample count. For CPU PBR omit
faceShadow and use the canonical cap 0.15. The face plane is zero outside
the affected mask. Use CPU Cel Toon with UV0 and an active directional key.
GPU Diffuse, nonzero blended surfaces, live playback of final CPU shading
and keyframing the job options are unsupported. Keep Probe and Reference
requests on toonGI. A server needs an explicit matching capability before upload.

In Material Output, edit the face masks as a draft. Brush, Eraser, Undo stroke
and Redo act on that mask. The optional island lock follows four-connected
white texels of the face region. Apply publishes the draft. Cancel discards it.

Desktop render preflight can return `capacity` from both `start_model3d_render`
with `checkOnly:true` and `scene.render.capabilities`. Compare
`estimatedUncompressedBytes` with `maxOutputBytes`. The source allowance
`maxSourceBytes` shares that disk. Never add the values or send them back
as settings. Pressure is normal, elevated or critical. At critical pressure
Desktop waits between frames for up to one minute. Free memory before retrying
the saved job. Older hosts can omit capacity. Copy an entire project folder
to preserve hash-addressed GLBs and PNGs.

### Model instance capacity

Use `get_scene.modelCapacity` in the paired session or `scene.model.limits()`
in QuickJS. The result contains `storedInstances`, `activeInstances` and
`profile`. A scene stores up to 48 instances across profiles. Standard,
Medium and Studio evaluate up to 8, 24 and 48 respectively. Above the
active limit, preserve the project and switch profiles before rendering.
Other GLB, texture and memory limits still apply.

### Repeated model copies and imported weights

After a fresh scene read, use `duplicate_model3d_objects` or
`scene.model.duplicate({layerId:"actor",sourceKind:"instance",objectIds:["primary"],count:3,offset:{x:0.5,y:0,z:0},rotation:{x:0,y:15,z:0},scaleFactor:1})`.
The owner is a layer or project 3D scene. First verify the source instance
exists in its content. The count excludes originals and is per distinct ID.
Offsets are local metres, rotations are XYZ degrees and scale compounds.
Read the scene after committing to get new IDs. Continue from the last group.
The active host capacity can be smaller than the schema limit. Use
`sourceKind:"native"` for mesh/shape IDs. Only native meshes can use
`cloneMode:"reference"`. No asset file is rewritten. The corresponding
Desktop panel is **Modeling → Object Tools → Clone options…**.

`get_model3d_character` and `scene.model.character` report weightedMeshes
and edited skinWeights. An empty edited table means original GLB weights.
Pass ownerId, instanceId and the exact assetRevision to
`edit_model3d_character` or `scene.model.editCharacter` with an edit such as
`{kind:"set_weights",nodeId:"n0",meshId:"g0",first:0,last:4,boneId:"n3",weight:0.25,lockedBoneIds:["n2"]}`.
Use only actual joint IDs for that mesh. first and last are inclusive,
zero-based glTF indices. At most 4096 vertices per instance may be overridden.
`{kind:"reset_weights",nodeId:"n0",meshId:"g0",first:0,last:4}`
restores the source range. Both operations are single edits.

A saved IK contact can include engageMs for an onset ramp in clip
milliseconds. Together with releaseMs it must fit within the contact.
An attach edit may include
`handoff:{jointId:"n2",socket:{x:0,y:0,z:0},startMs:1000,endMs:1500,lift:0.1}`.
Use a bone on the same revision and instance, socket coordinates local to
that bone, composition time in ms and lift in world metres along +Y.
The camera projects the same flight used by pinned light capture. Screen
offsets cannot drive a 3D emitter. Bake XY only when explicitly requested.
