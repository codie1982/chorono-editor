# Scripting

Chorono scripts use JavaScript to create and edit native layers, timelines and interactions. The result stays editable. Scripts run once during authoring; the player evaluates the resulting animation on each frame.

For Claude and Codex, use MCP `run_script`. It executes synchronous code in isolated QuickJS with no Node, DOM, network, imports or filesystem access. Prepare external data with the agent's normal tools, then include JSON in the script or import assets with MCP. The manual Script Console still uses the legacy browser runner and does not have the MCP sandbox's isolation or execution limits.

## Discover and execute

Start with `list_sessions`, `get_capabilities`, `chorono://scripting` and `get_scene`. Choose an explicit `sessionId` when multiple editors are connected. Capabilities describe the running version's object kinds, property schemas, particle presets and limits.

1. Read the current scene and revision; preserve unrelated work.
2. Call `run_script({code,dryRun:true,expectedRevision,requestId})`.
3. Inspect the returned objects, timelines, logs and `planId`.
4. Commit with `apply_script_plan({planId,expectedRevision,requestId})` through the same running MCP server. Do not replay the script: the plan preserves generated ids. Plans expire after five minutes, a scene change, or a server restart; separate short-lived stdio server processes do not share plans.
5. Inspect actual `render_preview` images, validate, then `save_project`.

An error discards the working scene. A successful commit is one undo step. Separate import, playback, runtime-event, preview, save and export operations use MCP tools; these are not filesystem or browser APIs inside `scene`.

## Read and safely update existing data

`scene.snapshot()` returns a full detached scene snapshot. `scene.assets`, `assetCollections`, `parameters`, `triggers`, `bindings`, `parameterWires`, `stateMachines` and `initialState` expose detached data. `scene.composition()` and `scene.timelines` also return copies.

`scene.get(id)` and `scene.find(name)` return layer handles; `scene.layers` lists handles. `layer.data` returns the complete detached layer. `layer.get(path)` reads a nested property.

```js
const hero = scene.find('Hero card');
if (!hero) throw new Error('Hero card not found');
scene.log(hero.data, hero.get('style.fill.color'));
hero.patch({style:{stroke:{color:'#ffffff',width:2}}});
scene.log(scene.snapshot().layers.length, scene.assets.length);
```

`layer.patch(partial)` recursively merges objects and replaces arrays, preserving unspecified nested fields. `layer.set(partial)` keeps its original shallow replacement behavior: replacing `audio`, `style`, `transform` or another nested object replaces that whole object. Changing a detached snapshot does not edit the scene. Use handles or entity commands to commit edits. Layer identity cannot be changed through a patch.

`set`, `patch` and static shortcuts share source guards: locked/frozen layers or ancestors, animated fields in any timeline, and existing bindings/wires/formulas/path drivers reject conflicting writes. Use `key()` to edit an animated value. Explicit unlocking must be a separate flag-only edit. Existing formula/binding records cannot be removed through raw replacement to bypass ownership. Changed values are checked without coercion; untouched legacy fields stay unchanged. Incomplete shallow containers such as `set({transform:{x:10}})` are refused; use a complete transform or a deep patch on an unowned field.

Script writes are limited to 2D source. Existing boxed 3D layers may receive outer 2D transform/size/opacity edits and keys; their internal payloads, tracks and references remain read-only. Use native tools for creating/copying/deleting 3D content or changing its internal camera/model. Capabilities expose this distinction under `scriptAuthoring`. The manual console uses the same facade guards but remains a legacy JavaScript runner, not a security sandbox. See the [source-guard implementation contract](../tr/script-source-guards.md).

## Create a scene with several animations

Adapt composition settings and ids when extending existing work. All times are milliseconds and rotations are degrees.

```js
scene.composition({width:960,height:540,durationMs:4000,frameRate:30,backgroundColor:'#0b1220'});
const intro = scene.createTimeline({id:'intro',durationMs:2000});
const idle = scene.createTimeline({id:'idle',durationMs:Math.PI*1000,loop:true});
const hero = scene.add('rect');
hero.set({name:'Hero card'});
hero.pos = [90,160];
hero.size = [300,180];
hero.fill = '#2563eb';
hero.cornerRadius = 24;
intro.key(hero,'transform.x',0,90,'easeOut').key(hero,'transform.x',1800,480);
intro.key(hero,'style.fill.color',0,'#2563eb').key(hero,'style.fill.color',1800,'#f97316');
idle.track('layers.'+hero.id+'.transform.y',{
  controller:{type:'waveform',waveform:{shape:'sine',amplitude:12,frequency:1/Math.PI,phase:0,offset:160,duty:0.5}}
});
scene.log(hero.id,intro.data,idle.data);
```

Timeline names do not sequence animations. Use absolute key times on one master timeline for a continuous film, or explicit state-machine transitions for interactive sequences. With overlapping tracks, inspect the combined result; do not assume values add.

`scene.useTimeline(id)` chooses the target of subsequent `Layer.key`, `scene.clone` and `scene.array` calls. Without a script selection, the first timeline is used. The editor's selected tab does not choose this target. `Timeline.key` always uses its own id. Clone/array can explicitly override the timeline; inspect the current scripting resource for their signatures. `scene.cloneTimeline(id,newId)` duplicates tracks with fresh keyframe ids while sharing the objects.

## Appearance and animation values

Use `scene.add(kind)` with a kind from capabilities. Handles provide `pos`, `size`, `opacity`, `rotation`, `scale`, `fill`, `text`, `cornerRadius`, `blendMode`, plus `font`, `stroke`, `shapeParam`, `parent`, `interactive`, `followPath`, `configureParticles` and `key`.

Frame evaluation applies animated layer properties before rendering. This includes shape parameters, typography, effects, masks, repeater configuration and particle configuration. Values must fit the actual property schema. A property must exist in the renderer/model; an arbitrary property name does not create a new rendering feature.

Exact-time key updates preserve the existing ID, tangents, segment settings and omitted easing; supply easing explicitly to change it. New keys default to linear. Equality uses `1e-6 ms`; neighbouring fractional keys remain separate and ambiguous coincident keys are rejected. Inserting a sampled value does not promise to preserve an entire nonlinear segment. Driven controllers/bindings require their explicit bake/edit workflow.

Numeric values interpolate with easing. Color properties interpolate color channels; ordinary strings and booleans change at key boundaries. Vec2 values interpolate their components. Numeric controllers and modifiers remain numeric. Use scalar coordinate paths to animate existing path/spline points and handles while preserving topology; arbitrary whole-object/topology morphing is not supported.

Easing belongs to the starting keyframe: `linear`, `hold`, `easeIn`, `easeOut`, `easeInOut`, or `{type:'customBezier',bezier:{cx1:0.2,cy1:0,cx2:0.3,cy2:1}}`.

`Timeline.data` reads a full timeline. `set`, `key`, `track`, `removeTrack`, `modifier` and `bake` edit it. `key` takes layer-local properties such as `transform.x`; track methods take full targets such as `layers.<id>.transform.x`. Track patches expose out-of-range behavior, controllers, time warps, multiplier curves and modifiers. Bake numeric tracks when sampled keys are required.

## Paths, particles and interactions

Create paths with `scene.addPath(points,{role:'motion',name:...})` or `scene.addSpline(kind,params,options)`. Attach `layer.followPath(path.id,{orientToPath:true})`, then animate `followPath.progress` from 0 to 1. Use capability schemas for spline trim/style and particle/repeater data.

`scene.addEmitter(preset,options)` and `configureParticles` create native particle animations. Choose a real preset and inspect representative frames. Animated emitter settings are evaluated deterministically at the requested frame; scripts do not register particle callbacks.

## Particle, spline and Scene Explorer domains

| Namespace | Structured script access |
| --- | --- |
| `scene.particlePresets`, `layer.particles` | Detached config/preset reads; validated deep config edits; emission, visuals, animation, randomness and rendering sections; deterministic integer/string seeds; scale/opacity/color life keys; native motion-modifier CRUD |
| `layer.spline` | Detached geometry/bounds reads; primitive/contour creation; point and handle editing/locking; line/cubic/quadratic segment editing and splitting; contour closing/reversing; sub-shape removal/renaming; affine geometry transforms; `offsetContour`, `outlineContour`, `chamferCorners`, `filletCorners` (see [spline modeling](spline-modeling.md)) |
| `scene.explorer` | Tree/node/relationship reads; faceted search; grouping, ungrouping and reparenting; sibling render order; rename and bulk visibility/lock/solo/pin flags |

Use domain commands for structural edits and reuse returned ids. A spline's coordinates are layer-local; its transform, parent and pivot are preserved. Deleting spline elements also removes their animation tracks in the same undoable edit. Instance domain data is readable, while edits require explicitly opening the source layer. Point/handle locks and locked/frozen affected hierarchies are respected.

Particle life keys use normalized positions 0..1; their easing belongs to the **destination stop**. `life('color',stops)` accepts supported CSS colors or 0..255 RGBA data. Native motion types are `noiseDrift`, `sineWave`, and `spiral`; modifier indices must be re-read after removal. Path/source-layer emitters reference existing geometry through `area.pathLayerId` / `area.sourceLayerId`. Circle/rectangle `emitFromEdge` and modifier phase are evaluated by the native engine. Flow graphs and extra `burstMarkers` are not implemented; the particle API rejects them.

Explorer reads use authored scene order and the script-selected timeline (or first timeline) at time 0 by default. `node(id,{timelineId,timeMs})` includes complete layer data; `nodes`, `tree` and `query` return metadata. `query({search:'type:spline',includeAncestors:true})` uses the same search grammar as the panel. Children/ancestors/descendants are id lists. UI selection, collapse, columns and temporary sorting/filter state are separate. World-preserving reparent/ungroup defaults to `keepWorld:true`; animated/bound transforms, shear, singular transforms and lossy group compositing require baking or an explicit local-space move.

See the [domain API reference and complete path-emitter example](../../skills/chorono/references/domains.md) for method signatures, returned ids and constraints.

## Interaction definitions

`scene.addParam`, `scene.addTrigger`, `scene.wire`, `scene.addBinding` and `scene.addStateMachine` define interactions. Read existing definitions before editing them. `scene.stateMachine(id)` opens an existing machine. Machine handles expose detached `data`, metadata/state/transition editing and `setInitial`. Scene entity commands update/remove parameters, triggers, wires and bindings. Consult `chorono://scripting` for exact signatures.

Dispatch runtime events and parameter overrides with `control_runtime`, then inspect `get_runtime` and live previews. Authoring scripts do not provide `scene.on`, `scene.update`, asynchronous event listeners, macro recording or per-frame callbacks.

## Audio and files

`scene.audioClip(assetId,{timelineId,startMs,name})` reuses an imported audio asset. Its returned handle supports `audioGain`, `audioFades`, `moveAudio`, `trimAudio` and `splitAudio`; these share the editor's native non-destructive audio commands. `splitAudio` returns the right-hand clip. Set a key time when changing animated gain. Raw layer timing patches do not implement audio trimming semantics.

Import new files with MCP `import_asset`. `render_preview` produces PNG; audio preview/export produces WAV. Validate and save a portable project with `save_project`; report its returned path and warnings. Three.js/modeling APIs are outside this script surface.

## Limits

The current MCP limits are 128 KiB script text, 2 seconds, 32 MiB QuickJS memory and 20,000 commands per run; scene totals are 5,000 layers, 100 timelines and 50,000 keyframes. Read connected capabilities for exact limits. These are workload limits, not a playback frame-rate guarantee.

See the [MCP reference](../tr/mcp.md) and [authoring skill](../../skills/chorono/SKILL.md).


## Procedural graph, expressions and bake

The waveform above is `160 + 12*sin(2*tSec)` (Hz frequency, radian phase). Layer `Timeline.track` calls ensure membership. Zero-key numeric controllers appear in Curve Editor with evaluated ranges and bounded display samples. Those graph probes are not source keys. Use the track's **Bake…** button to preview source/baked paths and measured sample/midpoint errors before applying one undoable edit.

`timeline.bake(target,60,0.005,{startMs:0,endMs:1000})` and native `bake_track` optional `startMs`/`endMs` use timeline-local milliseconds; omitted bounds use the full timeline. FPS is positive up to 240, at most 20,000 samples, tolerance 0..1 is normalized vertical simplification error at samples. Existing keys outside the window and unrelated metadata stay; controller/OOR/modifiers/time remapping are removed globally. Remaining keys/constant endpoints drive outside the window. Sampling error depends on FPS, so tolerance is not a continuous accuracy guarantee. Invalid/non-finite/stale source is rejected; Cancel does not change source.

Wire expressions share one safe parser/evaluator in preview and runtime. `source`/`s` means the current pre-wire evaluated input; no implicit time variable/multiplication. `2+3`, scientific notation and explicit multiplication work; `^` is right-associative and precedes unary sign (`-2^2=-4`, `(-2)^2=4`). Wrong arity, unknown names, non-finite/domain errors and cyclic dependencies are diagnosed; the target retains its pre-wire value. Wires read one common input frame, not iterative feedback. Layer sources are scalar numeric; scene parameters retain boolean/numeric-string coercion. Limits: 4096 characters, 1024 tokens/nodes, nesting depth 64. General free-time expression controllers remain a separate feature.

## 2D geometry and rig authoring

`layer.geometry2d(toolName, options?)` runs a registered geometry action in the working draft. Use the corresponding MCP schema and omit layerId/sourceLayerId. The result is the affected layer ID, including the new ID for independent mesh creation. For example, call `layer.geometry2d('convert_layer_to_mesh2d')`, then `layer.geometry2d('edit_2d_modifier_stack',{operation:{kind:'add',type:'meshSmooth'}})`. Read row IDs from `layer.data.modifierStack.modifiers`.

`layer.rig2d(action,{timelineId?,timeMs?,autoKey?})` samples the active script timeline (first by default) at local milliseconds (zero by default). Writes return null. The diagnostics action returns the chain record. Use `{kind:'link',driverId}` on the follower, `{kind:'ik',lowerId,targetId}` on the upper segment, and `{kind:'unlinkKeepPose'}` on the follower to detach. On the upper segment, `{kind:'setWeight',weight:0.4}` blends and `{kind:'matchFK'}` or `{kind:'matchIK'}` preserves the pose. Auto Key defaults off. Existing keyed channels still update. The numeric key path is `twoBoneIK2d.weight` in 0–1. Discover supported kinds and geometry tool names in `get_capabilities({summary:true}).scriptAuthoring`.

## Desktop 2D authoring tools

Use `get_capabilities({toolName})` for exact MCP arguments and `get_scene` for the revision and read token for source edits.

| Feature | MCP | QuickJS |
| --- | --- | --- |
| Motion Path | `assign_motion_path` | `layer.followPath(pathId, options)` |
| Appearance stacks | `edit_2d_effect_stack`, `edit_2d_masks`, `edit_2d_modifier_stack` | `layer.editEffect(operation)`, `layer.editMask(operation)`, `layer.geometry2d('edit_2d_modifier_stack', settings)` |
| Placement | `clone_layers`, `array_layer`, `mirror_layers` | `scene.cloneLayers(ids, options)`, `scene.array(ids, layout, options)`, `scene.mirror(ids, axes, options)` |
| Image and gradient | `assign_layer_image`, `replace_layer_fields` | `layer.assignImage(assetId)`, `layer.patch({style: ...})` |
| Measurements | `measure_2d`, `edit_viewport_helpers`, `set_spline_dimension` | `scene.measure(query)`, `scene.editViewportHelpers(operation)`, `layer.setSplineDimension(input)` |

Use the ID of an existing Path, Spline or Path Stroke with at least one segment. New bindings and guide changes place the follower's pivot on the guide. Older bindings without `attachment` keep their origin placement when editing settings on the same guide. Rebinding preserves omitted settings and existing progress keys. `seedIfEmpty` can populate an empty channel on an existing timeline.

`layer.followPath(guide.id, {offsetX:12, offsetY:-4})` moves only the follower 12 composition pixels right and 4 up. The same finite numeric fields are available in `assign_motion_path`. They default to zero, combine with the normal displacement `perpendicularOffset` and animate independently as `followPath.offsetX` and `followPath.offsetY`.

Use `{orientToPath:true, orientToNormal:false}` for tangent alignment. `{orientToNormal:true}` enables alignment to the normal (tangent minus 90°). `rotationOffset` adds degrees after alignment. Explicit `orientToPath:false` clears both flags. Rotation leaves the offset axes unchanged.

Effect and mask edits address stable row IDs. Legacy index-based animations can block stack reordering. Image assignment reuses an existing static image asset.

Path Array defaults to one new copy per `count` and supports fixed, tangent and normal heading. Linear and Radial counts include the original by default. Grid defaults to including the original in its rows × columns. Multi-root placement copies tracks across all timelines by default. Use `timelineIds` to select the track scope and `timeMs` to place at an evaluated composition frame. Mirror origin coordinates are in composition pixels. Axis `x` reflects the X coordinate and axis `y` reflects the Y coordinate.

Measurements use composition-space points and project calibration in pixels per inch. For example, `scene.measure({kind:'distance',points:[{x:0,y:0},{x:30,y:40}]})` returns 50 px with the calibrated value. `setSplineDimension` supports generated circle radius, rectangle width/height and spline segment length. Use a stable segment ID for `segmentLength` and set `unit` to override the viewport unit.

For a Circle or an equal-axis Ellipse, `scene.measure({kind:'tangent',layerId:circle.id,points:[{x:250,y:150}]})` returns `contacts` in composition pixels. An external point gives two contacts, a point on the rim gives one, and an interior point gives none. The query leaves the scene unchanged.

Discover typed Wire source and destination addresses with `scene.wireParameters(layerId)` or the MCP tool `list_wire_parameters`. State machines drive visual Wires by writing scene parameters. Fixed-step particle Wires use authored defaults and independent numeric tracks.

## Desktop render requests in MCP QuickJS

For WebGL2 Toon PNGs, choose `device:"gpu"`, `shader:"toon"` and
`toonProfile:"material"` or `"ramp"` in the complete settings. Request
`background:"transparent"` for Alpha and `target.mode:"only"` for Mask.
These are job options. QuickJS has no file access. Use MCP `render_2d`
outside the script for 2D video with `encodingMethod:"saved"` or `"direct"`.

Use one deferred host operation per script, separately from scene edits.
`scene.render.capabilities(input)` checks a Desktop PNG request without
starting it. Use `scene.render.start(input)` with the start_model3d_render
schema. To inspect the job use `scene.render.status({jobId})`,
`scene.render.outputs({jobId})`, `scene.render.preview({jobId,previewIndex})`
or `scene.render.composition({jobId})`. The result arrives on the outer call.
`scene.render.edit(input)` uses the apply_model3d_render schema, including
expectedOutputRevision for clip edits. Use `scene.render.edit({jobId,operation:'use_sequence',maskPass:'alpha'})` on an unchanged box with a completed CPU sequence that delivered alpha. Omit maskPass for Beauty alone. `scene.render.cancel({jobId})` cancels
active work. Pass authorization only on the outer call. A dry run returns
pendingRender and a plan. Apply the plan to perform the request.

## Desktop image, UV and material requests

Inside MCP QuickJS, one script may send one Desktop operation. Its data is returned by the outer call. Scene edits and host requests run in separate scripts. Omit session and authorization fields in the request. A dry run returns `pendingOperation` and the plan credentials for `apply_script_plan`. To inspect pixels or UVs use the explicit preview options in a live call.

| QuickJS | Native operation |
| --- | --- |
| `scene.image.open/read/edit/apply/discard` | open/get/edit/apply/discard_image_document |
| `scene.uv.read/edit` | get/edit_model3d_uv |
| `scene.material.read/edit` | get/edit_model3d_material |
| `scene.model.face` | inspect_model3d_face (read only) |

On supported Desktop builds, request `scene.model.face({ownerId:"box",instanceId:"primary",timeMs:750})`
using the actual source layer or project scene ID. Time is scene milliseconds
(0–3600000, default 0). Inspect role targets, status, writer and normalized
value before editing. Continue with `offset:nextOffset` and the same
`assetRevision`. Stop at null. Each request returns up to 40 inventory rows
by default (limit 1–100), plus the full role report. No pose is applied.

For example, run `scene.image.open({name:"Ink",width:256,height:256})`. Copy the returned draftId, draftRevision and first layer ID into a second request. Use `scene.image.edit({draftId,draftRevision,edit:{kind:"fill",layerId,color:"#663399"}})` and the new revision for `scene.image.apply({draftId,draftRevision,mode:"saveAs",addLayer:true})`. Supply the actual IDs in each script. No bindings survive between scripts. Discard abandoned drafts. See [the MCP guide](mcp.md) for selection, mesh and surface limits.

## Canvas collections and Explorer

Choose **Project → Dependency Viewer** to inspect both directions of a reference.
**Find References** starts at a library asset. **Select Unused Assets** checks
only records with no consumer across committed canvases, backgrounds, standalone
models, image sources and protected simulation or game sources. Collections
organize IDs and do not count as consumers. Search narrows the list. Checkboxes
control the action independently of the highlighted row.

`get_project_dependencies({assetId})` returns consumers with their source IDs.
Omit the ID to list the active library and collections. Use `unusedOnly` for
a removal preview. `edit_project_assets` takes one `edit` and a fresh scene
grant. Its `remove` operation rechecks all consumers and removes only unused
records in the active canvas. Other canvas copies and disk files survive.
Project-wide removal and 3D scene organization require Desktop MCP.

QuickJS and MCP share collection operations. Choose an existing asset ID,
a unique name and a fresh grant for the script plan.

```js
const assetIds = [scene.assets[0].id]
const collectionId = scene.editAssetCollection({operation:'create', name:'Props', assetIds})
scene.log(collectionId, scene.assetCollections)
```

Use `add` or `detach` with `collectionId`, or `move` with `fromId` and destination
`collectionId`. Always supply distinct `assetIds`. Adding an existing member
is harmless. Membership is canvas-local editor metadata with Undo. It has
no animation channels, runtime behavior or exported effect.

`query_scene_explorer({search:'type:rect',includeAncestors:true})` pages
through authored rows. Use `parentId:null` for roots, `recursive:true` for
descendants, `timelineId` and `timeMs` for evaluation. The tool returns
`total`, `offset` and `nodes` with a page size of 1–200. Use
`scene.explorer.query` in scripts. Review IDs before `rename`, `reorder` or
`reparent`. Locked hierarchies, cycles and invalid sibling indices fail.
Bake an unrepresentable world transform or explicitly choose a local move
with `keepWorld:false` if that change is intended.

## Timeline selections and baking

Read the destination timeline and exact key IDs first. All times are local milliseconds, including fractions. For example, `scene.timeline('intro').editKeys({operation:'scale',pivotMs:0,factor:1.5,keys:[{target:'layers.card.transform.x',keyId:'k1'}]})` moves that key to 1.5 times its original time. The same edit object works in `edit_timeline_keys({timelineId,edit})`.

- `stagger` uses `offsetMs` and `direction` of `forward` or `backward` in chronological order. Input order breaks ties. `alignToFrame` rounds to composition frames. `mirrorTiming` reflects times about the selection midpoint.
- `reverseValues` reflects numeric values about the range midpoint. `flatten` copies the first value into the next key on the same numeric track.
- `paste` takes existing key IDs, `timeMs` for the earliest copy and an optional `sourceTimelineId`. New IDs preserve spacing and curve data. Time transforms and paste reject occupied destinations by default. Use `collisionPolicy:'overwrite'` only for reviewed unselected destination keys.
- `scene.timeline('intro').editItem({kind:'marker',operation:'add',id:'cut',timeMs:125.5,label:'Cut'})` adds a marker. Use `kind:'event'` with `name` and optional `payload` for events. Update individual fields with `operation:'update'` or remove by kind and ID with `operation:'remove'`. The native equivalent is `edit_timeline_item({timelineId,edit})`.

Use `scene.editMotionBlurBake('card','bake')` with live blur enabled. Pass the same original ID and `'unbake'` to clear verified trails. Groups with missing ownership data or changed membership remain intact. MCP exposes `edit_motion_blur_bake({layerId,operation})`.

To turn an Inspector formula into keys, call `const p = scene.previewExpressionBake({layerId:'card',path:'size.width',startMs:0,endMs:1000,fps:24,tolerance:0})`. Inspect `p.resultType` and `p.report`. Call `scene.applyExpressionBake(p.previewId)` in the same script before any other change. QuickJS uses saved parameter defaults. Review the dry run before applying its plan. For live parameters use `preview_expression_bake`, then `apply_expression_bake` with the preview ID and a fresh source read. A new preview replaces the old one. IDs expire after five minutes, cannot be reused and require unchanged source and parameters. State-owned expressions require state-specific recording.
