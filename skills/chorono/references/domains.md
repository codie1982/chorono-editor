# Particle, spline and Scene Explorer scripting

Read the connected `chorono://scripting` contract, capabilities and scene first. These namespaces edit the same native scene data as the editor. Use them through isolated MCP `run_script`, inspect a dry-run plan, commit that plan, then inspect real previews. Times on timelines are milliseconds; spline coordinates are layer-local; particle life positions are normalized to 0..1.

## 2D bone chains

Use stable IDs from the returned layer handles. The coordinates are composition
pixels. An optional `parentId` places a root inside a group. Extensions inherit
their driver's parent and start exactly at the driver's evaluated tip.

```js
const upper = scene.addRigBone({ start: { x: 80, y: 100 }, end: { x: 160, y: 100 } });
const lower = scene.addRigBone({ driverId: upper.id, start: { x: 160, y: 100 }, end: { x: 210, y: 145 } });
const target = scene.addRigIKTarget({ boneIds: [upper.id, lower.id] });
scene.log(upper.get('bone2d').length, target.id);
```

`timelineId` can select a timeline explicitly. Otherwise these methods use the
script's active or first timeline. `timeMs` is local on that timeline and
composition time if the scene has no timeline. It defaults to 0. Bone length
is static local-pixel source data. Animate bone/target transforms and the
existing IK/FK weight channel. Select or move the target in the editor as an
ordinary layer. The drawn bone guides belong to the editor viewport.

## Editing Mesh2D topology and modifiers

Before changing topology read the current `get_scene` and `get_mesh2d_selection`.
Use the freshly returned topology hash and stable component IDs. Never infer
IDs from screen positions, indices or another mesh. Re-read after each change.
For `edit_mesh2d_topology` provide `layerId`, `topologyHash`, `ids`, and
`action`. The isolated script equivalent is
`scene.get(layerId).geometry2d('edit_mesh2d_topology', options)`.
The following actions are available in the Edit Mesh source stage.

- Connect two opposite logical quad edges with `connectEdges`. Set
  `segments` to 1–32, and optionally use `pinch` and `slide` in percent
  from −99 to 99. Three segments add three cuts. UV seam loss is rejected.
- Use `addVertex` with one face and local pixel coordinates `x`, `y`.
  For a point on an edge, use `split_mesh2d_edge`. Vertex actions include
  `connectVertices`, `breakVertices`, `collapseVertices` and `deleteVertex`.
  Deleting a vertex also removes its incident faces.
- Edge actions include `divideEdge`, `loopCut`, `slideEdge`, `bridgeEdges`,
  `extrudeEdge`, `chamferEdge`, `collapseEdge`, `removeEdge` and `flipEdge`.
  Face actions include `insetFace`, `extrudeFace`, `subdivideFace`,
  `triangulateFace`, `detachFace`, `flipFace` and `mapFaceUV`. Use local
  pixels for distances. Use one border for `extrudeBorder` or
  `createBorderShape`, two compatible borders for `bridgeBorders`.
- For `assignFaceMaterial`, pass one face and either a color or the ID of
  a compatible texture asset. On a multi-face mesh, the command separates
  that face into a static sibling to preserve material ownership. Animated
  meshes reject this operation. Flip Face changes the diagonal of a quad.
- Query supported stack descriptors before `edit_2d_modifier_stack`.
  The planar tools are `meshBend`, `meshTwist`, `meshTaper`, `meshStretch`,
  `meshSqueeze`, `meshSkew`, `meshWave`, `meshRipple`, `meshNoise`,
  `meshRelax`, `meshUVWarp` and `meshMirror`. Check units and scope per
  descriptor. A topology command cannot be keyframed as a scalar channel.
- Add a mesh cage using `edit_2d_modifier_stack` with operation
  `{kind:'add',type:'meshFFD'}`. Re-read the row ID, then send
  `{kind:'settings',modifierId,values:{p0_0X:12,p0_0Y:-8}}`.
  Control names use zero-based row and column, then X or Y in local pixels.
  Only active offsets support Timeline and Wire. Structural `rows` and
  `columns` count controls, each 2–8. Change them only on a reset, undriven
  cage. Add another cage to preserve a driven one. The mesh needs interior
  vertices for interior handles to affect the rendered geometry.
  `{kind:'duplicate',modifierId}` copies settings with a new ID and leaves
  drivers on the original. QuickJS uses the same operation in
  `layer.geometry2d('edit_2d_modifier_stack',{operation})`.

Keep the existing user's edits intact. Use a fresh `get_scene` read token
before each independent mutation, and confirm the actual result with
`render_preview` before export.

## Mesh2D and simulation bake

Use `create_layer({kind:'mesh2d'})` for a structured grid. To derive fixed
topology from an existing supported closed shape or closed spline, use
`create_mesh2d_from_source`; the source remains separate and authoritative.
After editing that source, call `regenerate_mesh2d` explicitly. Both flatten
tolerance and texture offsets are layer-local composition pixels, independent
of viewport zoom.

For in-place conversion call `convert_layer_to_mesh2d({layerId})`. Read the
same layer again. Pick two consecutive indices from a mesh2d.boundaryRings
loop and look up their IDs in geometry.topology.vertexIds. Call
`split_mesh2d_edge({layerId, topologyHash, fromVertexId, toVertexId, t:0.5})`
with the current geometry.topology.topologyHash. Then call
`apply_mesh2d_subdivision({layerId, algorithm:"delaunay", levels:1, cellSizePx:40})`.
This executes the stack. Supply the returned scene's Subdivision row id as
`modifierId` to switch the same row to `grid`. Delaunay retains the split
boundary vertex. Grid can resample straight boundaries. Each mutation requires
its own fresh get_scene revision and readToken when called separately.

`set_mesh2d_texture` accepts image/sprite-sheet assets plus `stretch`,
`contain`, `cover`, `fitX`, `fitY` and `original` placement. Offset, positive
scale, clockwise rotation, normalized pivot and flip flags are portable
appearance data; they do not mutate UVs/connectivity. `set_mesh2d_pins` accepts
the deterministic `topEdge`, `corners`, `boundary` or `clear` preset, or an
explicit stable vertex-id list from the current topology. `set_mesh2d_deformation`
references an existing binary `meshDeformation` asset with start time,
positive playback rate and loop settings. Missing/wrong asset types and stale
vertex ids fail before mutation. These native commands are batchable; obtain a
fresh `get_scene` token and put authorization only on the outer batch.

Use `prepare_rigid_body_bake` for supported root, non-instanced rectangle layers.
At least one body is `dynamic`; `static` bodies act as colliders. A reviewed
commit publishes ordinary x/y/rotation tracks and a versioned ownership record
in one undo step. Use `prepare_voronoi_fracture_bake` for a fully opaque root
solid closed shape/spline, fixed-topology Mesh2D, or image rectangle with
positive persisted asset dimensions. Convex solid sources retain deterministic
fragment path layers. Concave, holed and multi-ring sources clip canonical
Mesh2D triangles into edge-connected fragment meshes; every connected component
gets a non-overlapping compound collider. Image and Mesh2D UVs are interpolated
at new clip edges and retain their texture-reference space. Shape/spline sources
reuse the canonical Mesh2D flatten/contour validator. Deformation-bound Mesh2D
must be baked to static geometry before preview.
Enabled effects, masks and motion blur are
rejected before Preview. The commit also publishes visibility/pose tracks and
topology provenance atomically. The fracture time must align to an interior
fixed solver tick. Alternatively choose an impact trigger with a positive
relative-normal-speed threshold and one or more explicit static collider layer
ids. The Worker records the first qualifying contact's exact tick/time,
collider, point, normal and measured speed; a missing qualifying contact fails
instead of publishing an unresolved recipe. Optional artistic explosion adds
deterministic one-shot radial/directional velocity and spin from a source-local
centre, composition-space direction, bounded variation and unsigned seed. It
is disclosed external energy, not contact force or an ongoing field. Generation
ids, record ids and layer ids are stable model
identities, not display names. `generationId` is 1–110 ASCII word characters or
hyphens so generated seed and fragment ids remain valid portable scene ids;
do not use colons, spaces, paths, or display labels.

Add `cluster` to the Voronoi request to keep generated fragments in bonded
compound connected components. It is mutually exclusive with `explosion`.
Defaults control positive impulse strength/damage threshold, non-negative
damage decay and relative-normal-speed load, seeded 0..1 variation and seed.
Pair overrides use generated fragment ids to customize, disable or explicitly
add a manual bond; `unbreakable:true` prevents contact damage from breaking it.
The Worker applies one contact load per fixed tick, splits the intact bond graph
into canonical components and verifies mass, centre and both momenta before
publishing poses. Review `clusterCount`, `bondCount`, `bondBreakCount` and
`clusterSplitCount` in job status. After commit, `inspect_physics_bake` exposes
`bondedCluster` and its portable realized break sequence. These are an artistic
scalar bond model, not FEM stress or crack-tip propagation.

Use `cluster.forcedBreaks` for an explicit fixed-tick break and
`cluster.damageResets` to clear accumulated damage for one bond or the complete
graph. Each action uses simulation-local `timeMs`, must align to `stepHz`, and
records `source:"timeline"` or `source:"user"`. A forced break intentionally
overrides `unbreakable`; a reset runs before contact load on that tick. The
Inspector returns both canonical schedules and the realized `reason:"forced"`
event. Product Canvas bond selection and Re-bake use these same portable fields.

Add `secondary` to precompute one FRACTURE3 child generation. Supply a
zero-based `parentFragmentIndex`, a later fixed-step `fractureTimeMs`, child
`fragmentCount`/`seed`, and optionally a stable child `generationId`. The first
slice requires a convex root and timed root event and cannot combine with a
bonded root cluster. Optional `budgets` bound realized `maxDepth`,
`maxGenerations`, `maxFragments`, `maxTriangles` and `maxPortableBytes` before
the Worker starts. Preview returns both topology events and uses the merged
root-fragment visibility interval. After commit, `inspect_physics_bake` returns
`topologyEvents` and `recursiveHierarchy` with entries, limits, usage and hash;
Clear/Re-bake owns every generation atomically.

Both prepare tools are standalone and cannot run inside `batch_actions`. Read
`get_scene` immediately before prepare and pass its revision/readToken. Keep the
returned job id in the same MCP connection/editor session: poll `get_bake_job`,
inspect `preview_bake_job`, and either `cancel_bake_job`/`discard_bake_job` or
read `get_scene` again and call `commit_bake_job`. Prepare, status, preview,
cancel and discard do not write scene source; commit publishes exactly one undo
step. Existing transform writers or target collisions are rejected rather than
overwritten. To re-simulate a committed record, first call
`inspect_physics_bake`. Fracture inspection also returns the atomic
`topologyEvent` and exact-event `renderColliderQuality`; review its textual
status, body counts and maximum/mean pixel delta together with rendered frames.
For bonded output also review `bondedCluster` material/break/split evidence.
Then prepare with `replaceRecordId`. A current ownership set replaces safely;
edited/incomplete/legacy output remains untouched unless
the user explicitly chooses `replaceEdited:true` on `commit_bake_job`.
`clear_physics_bake` has the same safe default and requires
`discardEdited:true` to delete changed output. Duplicate targets remain blocked;
both commit and clear are one undoable source edit. The compatibility calls `bake_rigid_bodies` and
`bake_voronoi_fracture` retain the older one-request prepare+publish workflow.
Browser execution uses a dedicated one-shot
Worker with progress, cooperative cancellation, a finite deadline, and
transferable dense buffers; unsupported runtimes retain the deterministic
bounded-yield inline runner. Start with short duration and moderate sample FPS,
inspect representative `render_preview` frames before/at/after collision or
fracture. For impact recipes, inspect the returned realized trigger evidence as
well as the pixels; for explosion, compare the same seed before/after activation.
Then validate and save. Dense solver buffers and Matter.js handles
are never persisted in ordinary scene JSON.

### Destruction geometry and applied physics

Start with `prepare_fracture_geometry({settings,previewWidth?})` for an
explicit editable layer or fragment. Supply the native Voronoi, Point
distribution, Spline, pattern or Mask Map settings. Review the fragment
manifest and PNG. Call `apply_fracture_geometry` with the plan's bound
revision and token, or `discard_fracture_geometry` to release it. Apply
publishes geometry in one Undo and preserves existing Timeline keys.
`inspect_fracture_geometry` pages applied fragments and topology.

`scene.prepareFractureGeometry({settings,previewWidth?})` requests the same
plan from QuickJS. `scene.inspectFractureGeometry({generationId,offset?,limit?})`
reads an applied manifest. With an applied generation and saved Physics Scene,
use `prepare_applied_fracture_bake` or `scene.prepareAppliedFractureBake(request)`
for Time or Impact with optional radial impulse and Bonds. Inspect the
standard bake preview before committing. A missed impact reports
`outcome:'not-triggered'` and preserves intact playback. Host requests use
their own script without source edits.

## Animated 2D gradients

Read the current scene, then use the **Gradient key paths** in `get_layer`
(`describe_layer` on older clients). Use the returned relative path with
`upsert_keyframes`, an existing timeline ID and the layer ID. For example,
`timeline.key(layerId, "style.fill.gradient.stops.g0.color", 500, "#800080")`
is valid only when that stop exists. Never address stops by array position.
Check the current layer again after deleting, adding or moving a stop.

Fill, stroke and text ramps expose color, offset (0–1), opacity (0–100)
and midpoint (0.001–0.999 before the last stop). Angles use degrees and
are omitted for radial ramps. Keep color alpha and stop opacity separate.
Verify intermediate frames and portable reopen. External players must
support `gradient-stop-keys-v1` before promising animated ramp playback.

## Particle emitters

The 2D desktop Particle panel opens **Open Particle Graph** in a separate
window. Opening it leaves the analytical source intact. Only activate a
graph when requested. Use the existing particle commands for source data,
not window controls. Scale the layer for the whole effect. For the birth
area use local pixel radius for circles or full width and height for boxes.
Do not increase generation count to compensate for a small birth area.

`scene.particlePresets` lists detached preset metadata: `id`, `name`, `category`, `description`, `tags`, `mobileSafe`, and `complexity`. Pass the metadata `id` to preset methods; a display name is not necessarily a recognized alias. Create an emitter with `scene.addEmitter(presetId,options)` and access its particle domain with `emitter.particles`.

| Read or operation | Signature and behavior |
| --- | --- |
| Full config | `particles.data` returns detached `ParticleEmitterData` |
| Presets | `particles.presets`; `getPreset(name)` returns a detached native config; `applyPreset(name)` replaces only the particle config, preserving the layer's name, transform and timing |
| Merge config | `patch(deepPartial)` recursively merges objects and replaces arrays; `Layer.configureParticles` uses this same validated deep merge |
| Config sections | `emission(patch)`, `visual(patch)`, `animation(patch)`, `random(patch)`, `rendering(patch)` |
| Deterministic seed | `seed(unsigned32BitIntegerOrString)`; repeated strings produce the same seed |
| Life channels | `life('scale'|'opacity'|'color',stops)`, `lifeKey(channel,t,value,easing?)`, `removeLifeKey(channel,t)`, `clearLife(channel)` |
| Motion modifiers | `motionModifiers` returns a copy; `addMotionModifier(type,options?)` returns an array index; `updateMotionModifier(index,patch)`, `removeMotionModifier(index)` |

Life stops have `{t,value,easing?}`. Scale and opacity values are numbers; color values accept supported CSS colors or canonical `{r,g,b,a}` channels, each 0..255. Stops are sorted and positions must be unique. Removing the last key clears that channel. Life-gradient easing belongs to the **destination stop**, unlike timeline easing, which belongs to the starting keyframe. `clearLife('color')` restores single-color mode.

Native motion modifier types are `noiseDrift`, `sineWave`, and `spiral`; options include `enabled`, `amount`, `speed`, and `phase`. Re-read indices after removing modifiers. This is serialized configuration, not a callback API.

Emitter shapes include point, line, circle, rectangle, path, and sourceLayer. Path emission uses `emitter.area.pathLayerId`; source-layer emission uses `area.sourceLayerId`. Create the referenced geometry first. Path/spline geometry and its hierarchy transforms drive actual emission. `area.emitFromEdge` selects circle/rectangle edges instead of interiors. Animated emitter configuration is evaluated deterministically for the requested frame; it does not integrate a separate configuration history over previous frames.

The v0.6.6 `cpu-reference-v1` simulation profile is separate from analytical presets. Discover `particleSimulation` capabilities and `get_particle_node_catalog` before authoring it. `particles.simulation('plane2d'|'world3d')` creates an owned editable SI graph; `particles.editGraph(edit)` uses the native atomic transaction, also available as `edit_particle_graph`. `seed()` addresses the active profile. All lengths are metres and times seconds in graph parameters; display/export FPS does not change physics ticks. Existing analytical methods retain pixel/ms contracts.

In 2D, `source.emitBurst` accepts `shape:'grid'`, `gridColumns`, `gridRows`, `gridSpacingX`, and `gridSpacingY`. Spacing and center position are emitter-local metres. The burst derives its count from rows × columns. Disconnect the count socket for Grid. Connect `state.ageAndKill → output.distanceToPoint → output.particles` for draw-only linear distance scaling. Choose one `pointHelperId` or `targetLayerId` (a 2D Target layer), then set `distanceMeters`, `minVisualScale`, and `maxVisualScale`. The current target pose scales drawn particles, including during baked playback. Positions, collisions and physical recording identity are unchanged. Use portable scene JSON and prepared raster output.

For exact runtime channels use `inspect_particle_simulation({layerId, timeMs, particleId})`; IDs are decimal strings, never row indices. `recordedTick` reads full capture or explicitly reports missing data. `control_particle_capture` starts/stops a full inclusive tick window with explicit byte/event budgets. Pagination limits returned rows, not captured IDs. `export_particle_capture` returns complete JSON/CSV with source/generation/time/unit/completion metadata. View selection never changes seed. Use `control_playback` for pause/step/seek clocks and inspect real `render_preview` PNGs.

Use `set_particle_appearance({layerId,source?,displayLimits?})` or `layer.particles.appearance({source?,displayLimits?})` for 2D graph draw settings. A source is `{kind:'primitive'}`, `{kind:'sceneLayer',layerId}` for supported vector art, or `{kind:'image',assetId}`. Set `displayLimits` to `{viewport,final}` with integer limits from 0 to 4096. These settings leave particle identity and physics unchanged.

Use `measure_particle_geometry({layerId,particleId,timeMs?,recordedTick?,target:{kind,id}})` for a living 2D particle at one exact tick. Choose `kind:'layer'` with a live time, or `kind:'collider'` with a live time or a compatible capture tick. Center distance, signed surface clearance, and nearest world point use metres. Instantaneous intersection is separate from recorded swept hits.

`scene.inspectParticleSimulation(request)` and `scene.measureParticleGeometry(request)` submit one host read from QuickJS and return `particleRead` in the tool response. They use the matching MCP tool schemas. Use `scene.controlParticleCapture(request)` with the MCP capture schema to start, stop or reset runtime capture. Its result is `particleCapture`. Run one host request per script after publishing source edits. A dry run reports `pendingParticleRead` or `pendingParticleCapture` and executes the operation on `apply_script_plan` with its bound revision and token. Use the native `export_particle_capture` tool for JSON/CSV.

`prepare_particle_bake` creates a document-owned candidate shared with Jobs & Bake. `scene.prepareParticleBake({layerId,firstTick?,lastTick?,maxBytes?})` requests that same job from an authorizing QuickJS script with no source edits. A dry run waits for `apply_script_plan` before starting. Poll `get_particle_bake({jobId})`, inspect its exact tick preview, then call `commit_particle_bake({jobId})` with a new scene read/token. Apply is one Undo. Playback uses CHPTCL01 data. Source, stale and capacity errors are explicit. Thin layer instances share graph source but have independent live runtime IDs. Make an independent copy before baking an instance.

This profile supports real 2D shape/path/spline/Mesh2D and an explicitly limited single normal glyph outline, plus world3d point/box/sphere and explicit model-root plane/sphere/box proxies. Complex/styled text should be converted to native spline. Collider kinematics require continuous physics-aligned linear translation/vertex keys; nonlinear motion must first be baked. The legacy 2D particle-layer world3d view uses an explicitly labelled isometric projection. The desktop editor provides **3D Modeling → Simulation**, with model-owned `Model3DData.simulation` sources and actual depth-tested 3D geometry; add systems or the bounce/hit demo through that workspace. The layer-addressed MCP and Bake tools above currently address the legacy particle layers only; do not claim they author or inspect the new model-owned systems. The new 3D inspector supports exact ID/capture through the shared runtime, and native static box/sphere/infinite-plane collision. Imported mesh surfaces and animated primitive colliders are unsupported. Use portable editor projects or prepared raster output; do not promise basic/native/standalone/SVG or an unshipped external Player/SDK capability.

For a desktop model-owned system, **Simulation → Inspector → Bake** prepares and applies an inclusive fixed-tick playback range. **Apply & return** keeps the binding and its CHPTCL01 asset in the 3D scene. Desktop Render pins the applied generation for the requested output range. `start_model3d_render` reads the same applied data when rendering an addressable model layer with that binding. Active systems require a current bake covering the requested time. Model-owned Bake authoring is available in the desktop workspace.

In the desktop **Simulation → Particle Graph** dock, **Create Particle System** opens a graph tab for the new system. **Add Source** adds another emitter to that system's existing particle stream. Each emitter retains its own placement and parameters. This is a native 3D draft operation with Undo/Apply; the 2D particle tools and SceneAPI contracts are separate. Fluid, cloth, rigid body and fracture workspaces are scheduled for v0.7.0 and hidden in the v0.6.0 UI.

Current domain limits include 10,000 particles, 256 stops per life channel, 64 motion modifiers, and a one-hour emitter duration. Settings are validated against the actual model; unknown keys, invalid ranges, callbacks and native objects are rejected. Particle Flow graphs (`mode:'flow'`) and additional `burstMarkers` remain unimplemented and are rejected rather than stored as a working effect. Use separate native emitters for additional bursts.

## Spline geometry

Create a layer with `scene.addSpline(kind,params,options)`, then use `layer.spline`. Implemented primitive kinds are `line`, `rectangle`, `circle`, `ellipse`, `arc`, `donut`, `ngon`, and `star`; these primitive names differ from layer registry kinds such as `splineCircle`.

`spline.data` contains the complete detached sub-shape, contour, point, handle and segment records. `bounds` is the local geometry bounds. `getPoint(id)`, `getHandle(id)`, `getSegment(id)`, `getContour(id)` and `getSubShape(id)` return detached records or null.

| Operation | Signature |
| --- | --- |
| Append a primitive | `appendPrimitive(kind,params,{x?,y?,name?})` |
| Add a custom contour | `addContour(anchors,{closed?,subShapeId?,name?})`; an anchor has `{x,y,type?,in?,out?}` |
| Add/move/remove a point | `addPoint(contourId,{x,y,type?},{afterPointId?})`, `movePoint(id,x,y)`, `removePoint(id)` |
| Point type and lock | `setPointType(id,'corner'|'smooth'|'bezier'|'bezierCorner')`, `setPointLocked(id,boolean)` |
| Create/move a handle | `setHandle(pointId,'in'|'out',{x,y,locked?})` returns its handle id |
| Remove/lock a handle | `removeHandle(pointId,'in'|'out')`, `setHandleLocked(handleId,boolean)` |
| Segment editing | `setSegmentType(id,'line'|'cubic')`, `setQuadraticControl(id,{x,y})`, `splitSegment(id,t)` |
| Contour editing | `setContourClosed(id,boolean)`, `reverseContour(id)`, `removeContour(id)` |
| Sub-shapes and fill | `setSubShape(id,{name?})`, `removeSubShape(id)`, `setFillRule('nonzero'|'evenodd')` |
| Affine geometry edit | `transform({a,b,c,d,e,f},{subShapeId?})` |

Append/contour creation returns `{subShapeIds,contourIds,pointIds,handleIds,segmentIds}`; `addPoint` returns a point id; `splitSegment` returns `{pointId,segmentIds}`. Reuse these returned ids. Split progress must be strictly between 0 and 1. Read the resulting geometry after topology edits instead of guessing new ids.

Geometry edits preserve the layer's transform, parent, pivot and size. Handle movement follows the native point-type constraints. Hidden, locked or frozen ancestor layers and point/handle locks are respected. Instance geometry can be read, but edits require explicitly opening the source layer. Unsafe edits to keyed/driven geometry or removal of referenced element IDs refuse atomically; animation tracks are never implicitly deleted. This intentionally replaces the old destructive track-pruning behavior.

`spline.edit(operation)` shares native simple command policies for explicit Point/Edge/Object topology, append, Continue/Auto Close drawing, transforms, paint and Attach/Detach. It returns detached result IDs, not UI selection. Native worker solver plans use `prepare_spline_edit` → inspect → `apply_spline_edit` or `discard_spline_edit`; see [spline-editing.md](spline-editing.md). Those asynchronous plans are separate from the bounded, synchronous legacy modeling methods below.

Modeling methods: `offsetContour(contourId,distance,direction)` and `outlineContour(contourId,distance,direction)` return a new sibling layer ID; use outward/inward for closed contours and left/right for open contours. `chamferCorners(contourId,pointIds,distance)` and `filletCorners(contourId,pointIds,radius)` replace one contour and refuse conflicting animation. Distances are positive layer-local pixels. Curves are sampled to 0.25 local pixels; curved fillets are tangent cubic approximations. Use the Spline Modeling dock tab for Preview/Apply/Cancel.

For animated geometry, first establish the topology, then key scalar coordinates such as `spline.points.<pointId>.x` or `spline.handles.<handleId>.y` on an explicit timeline. Whole-object/topology morphing is not a keyframe feature. `layer.followPath(splineLayer.id,options)` attaches another object to an editable spline.

## Scene Explorer hierarchy

`scene.explorer` exposes the hierarchy and relationships shown by the Explorer, with the same faceted search grammar. It reads scene data independently of panel selection, columns, temporary filters, collapsed rows, pin-first display order and UI sorting.

| Read or operation | Result and behavior |
| --- | --- |
| Root ids | `explorer.roots` |
| Flat nodes / tree | `explorer.nodes`, `explorer.tree`; tree nodes add `children` |
| One node | `node(id,{timelineId?,timeMs?})`; also includes complete `data` |
| Relationships | `children(idOrNull)`, `ancestors(id)`, `descendants(id)` return id arrays; ancestors are ordered root to parent |
| Search | `query(searchString,options?)` or `query({search,timelineId,timeMs,parentId,recursive,includeAncestors,offset,limit})` |
| Rename | `rename(id,name)` |
| Flags | `setFlags(idOrIds,{hidden?,locked?,solo?,pinned?})` |
| Group / ungroup | `group(ids,{name?})` returns the group id; `ungroup(id,{keepWorld?})` returns child ids |
| Reparent | `reparent(idOrIds,parentIdOrNull,{keepWorld?,timeMs?})` returns moved root ids |
| Order | `reorder(id,siblingIndex)`, `moveBefore(id,referenceId)`, `moveAfter(id,referenceId)` |

Nodes include parent/child/ancestor ids, sibling index, own/inherited flags, asset/source/path/mask links, effect data, selected-timeline track summaries and rendered `worldBounds`. Hidden geometry or audio can have null bounds. Default reads use the script-selected timeline (or the first timeline) at time 0; pass options to inspect a specific animation/time. `nodes`, `tree` and query results contain metadata; use `node(id).data` or `scene.get(id).data` for complete layer data.

Examples of queries are `type:spline`, `type:particleEmitter`, `has:keyframes`, `has:masks`, `is:locked`, `name:Hero` and `parent:<id>`. Query results contain matches by default; set `includeAncestors:true` to retain their parent chain. `parentId` restricts the scope; `recursive:true` includes descendants. Results follow authored scene order, and query pagination is bounded to 5,000 nodes.

Group sibling layers before adding transform animation. Reparent/ungroup preserve world placement by default, including anchors; lossy changes involving shear, singular transforms, animated/bound transforms or group compositing require baking first or an explicit `keepWorld:false` local-space move. Hierarchy edits reject cycles and locked/frozen affected layers. Sibling ordering changes render order, not the panel's temporary sorting preference.

## Build a path-emitter system with code

This example adds a small native system without clearing existing work. Choose a fresh timeline id and adapt coordinates to the current composition. The geometry is created and grouped before its point animation is authored.

```js
const timelineId = 'domain_demo';
if (scene.timelines.some(t => t.id === timelineId)) throw new Error('Choose a fresh timeline id');
const timeline = scene.createTimeline({id:timelineId,durationMs:3000,loop:true});
scene.useTimeline(timeline.id);

const guide = scene.addSpline('line',{x1:-140,y1:0,x2:140,y2:0},{x:360,y:260,name:'Emission guide'});
if (!guide) throw new Error('Line spline unavailable');
guide.patch({style:{fill:{type:'solid',color:'#526885',opacity:0},stroke:{color:'#526885',width:2}}});
const segmentId = Object.keys(guide.spline.data.segments)[0];
guide.spline.setQuadraticControl(segmentId,{x:0,y:-110});
const inserted = guide.spline.splitSegment(segmentId,0.5);
const point = guide.spline.getPoint(inserted.pointId);

const emitter = scene.addEmitter('magicDust',{name:'Path particles',x:360,y:260,durationMs:3000,loop:true});
emitter.particles.seed('editable-path-particles')
  .emission({shape:'path',ratePerSecond:24,maxParticles:96,area:{pathLayerId:guide.id}})
  .visual({shape:'circle',size:{min:2,max:5}})
  .random({positionRandomness:0})
  .animation({lifetimeMs:{min:900,max:1400},positionOffset:{x:{min:0,max:0},y:{min:-40,max:-20}}})
  .life('opacity',[{t:0,value:1},{t:1,value:0}])
  .life('color',[{t:0,value:'#5de0cf'},{t:1,value:'#9c9bff'}]);
const modifierIndex = emitter.particles.addMotionModifier('sineWave',{amount:5,speed:0.8,phase:0});
emitter.particles.updateMotionModifier(modifierIndex,{amount:8});

const systemId = scene.explorer.group([guide.id,emitter.id],{name:'Editable particle system'});
scene.explorer.setFlags(systemId,{pinned:true});
const pointY = 'spline.points.'+point.id+'.y';
timeline.key(guide,pointY,0,point.y,'easeInOut').key(guide,pointY,1500,point.y-25,'easeInOut').key(guide,pointY,3000,point.y);
timeline.key(emitter,'particleEmitter.emitter.ratePerSecond',0,12).key(emitter,'particleEmitter.emitter.ratePerSecond',1500,36).key(emitter,'particleEmitter.emitter.ratePerSecond',3000,12);
scene.log(systemId,scene.explorer.children(systemId),scene.explorer.query({search:'type:particleEmitter',parentId:systemId,recursive:true,timelineId}));
```

Inspect actual `render_preview` images with `timelineIds:['domain_demo']` around 500, 1500 and 2500 ms. Check both the particle distribution and editable guide shape. Validate and save the portable project after inspection.


## Weighted Mesh2D skin

`bind_mesh2d_skin` captures inverse binds for ordinary sibling rig layers at
explicit composition `timeMs` (default 0, all authored timelines/default inputs).
`autoWeight:true` initializes nearest-segment weights. `edit_mesh2d_skin` supports
`configure` (envelope/lockedBoneIds), `replaceVertices`, `paint`, `autoWeight` and
`clear`. `get_mesh2d_skin` reads binding and stale/missing-bone diagnostics.
Discover exact schemas; writes use the normal fresh get_scene revision/readToken.
The two write tools also work through `layer.geometry2d` in isolated scripts.

Vertex records use stable `vertexId`, `envelope` and up to four normalized
`influences:[{boneId,weight}]`. An empty influence list leaves a vertex unbound.
Bones and mesh share a parent. Relative skin weights differ from IK/FK weight,
physics stiffness and the separate deformation envelope. Auto weights are a
starting distribution; fixed roots require explicit weights. Rebind after rest
or topology edits. Clear an absolute deformation clip before using live skin.
Full Copy remaps a rig's references; live skin instances are unsupported.
Portable source/raster preserve the result; basic runtime export is refused.
Web output declares `mesh-skin-2d`; published Player/SDK versions are not yet
verified. A skin rig does not imply wind/cloth simulation or a 2.5D camera.

## 2.5D cards and perspective camera

Discover `configure_depth25d`. `enabled` is saved output projection;
`viewportMode:flat2d|perspective` is transient editor inspection, outside source
history/revision. Perspective inspection can use a temporary editor camera.
First `enabled:true` creates/reuses an independent empty group camera without
entering the 3D workspace. Flat inspection locks spatial edits,
including their Timeline channels. Switch to Perspective before authoring them.
In QuickJS, `scene.configureDepth25D(options)` uses the same authored fields.
Use the native `configure_depth25d` tool for the transient inspection mode.

Layer `z`, `tiltXDeg`, `tiltYDeg`; camera `cameraZ`, `cameraX/Y`, and
`cameraRotationXDeg/YDeg/ZDeg` are scalar/keyable. `layerZRange:{min,max}` limits
new layer Z edits and explicit keys in pixels; existing playback and camera depth
are unchanged by range edits. Optical camera XY are offsets from composition
center; legacy camera group TRS stays non-optical. Defaults:
cameraZ -1000, focal 1000, near 1. Focal/near are static. Explicit timelineId/timeMs
keys through ordinary tracks; literal Apply refuses existing keys/drivers.
Never write transform.z or store projected XY/scale. Additive tilt/optical fields
use schema v2; old parallel v1 projects remain supported. Copy preserves pose.

Updated raster/portable paths support perspective cards, near clipping, exact
body picking and parent-plane translation. Geometry/pivot/skin/affine gizmos and
copy-drag require Flat inspection. Independent spatial children with group
mask/effect/opacity isolation, non-source-over card blend and live motion blur
are explicitly refused. Coplanar groups keep native 2D composition. Translucent
intersections use sorted alpha; there is no order-independent transparency.
Tilted keep-world reparent/ungroup needs an explicit bake. Per-vertex XYZ,
Bend/Twist, volumetric characters and 3D IK are separate capabilities.

Basic runtime/SVG refuse active perspective. Web output declares depth-25d and
v2 spatial-cards-25d; published Player/runtime/SDK versions remain unsupported.
Inspect actual render_preview frames, validate, and report real export warnings.

### Desktop 2D appearance and measurements

For a Circle or an equal-axis Ellipse, query `measure_2d` with `kind: "tangent"`, the layer ID in `layerId` and one origin in `points`. An external origin gives two contacts, a point on the rim gives one, and an interior point gives none. The same query works with `scene.measure`. Coordinates are composition pixels. A helper-only document can return `valid: true` with an `EMPTY_SCENE` warning because helpers do not render. `EXCESSIVE_LAYERS` indicates a layer count above the configured limit.

Use `edit_2d_effect_stack` and `edit_2d_masks`, or `layer.editEffect(operation)` and `layer.editMask(operation)`, for row-ID operations. Read ordered source rows first. Reordering or removing a row can be refused when an existing track, expression or binding uses its indexed address. For native geometry modifiers on shapes, splines and 2D meshes, inspect `edit_2d_modifier_stack` capability descriptors and use their supported source types. `assign_layer_image` and `layer.assignImage(assetId)` reuse an existing image asset. Gradient stops expose `offset`, `color`, optional `opacity` and optional `midpoint` through the layer style schema.

Use `measure_2d` or `scene.measure({kind,points,layerId?,timeMs?})` to query composition-space points. A tangent query with a source layer uses one origin point and returns candidate contacts. A `circle` uses center and rim points and returns calibrated radius and diameter. A `guideLine` uses two endpoints of a finite segment. `edit_viewport_helpers` and `scene.editViewportHelpers(operation)` persist calibration and helper records, including optional display `color`, lock and visibility. Helpers remain available in editable projects and stay out of rendered output. `set_spline_dimension` and `layer.setSplineDimension({dimension,value,unit?,segmentId?,timeMs?})` use the viewport unit by default. Segment length uses a stable segment ID.

Read the current scene first and preserve every existing helper ID. Use three vertices for `triangle`, center and bounds corner for `ellipse`, and center and first vertex for `polygon` (optional `sides` from 3 to 64, default 6). A line can set `lengthLocked`. Unlock before changing its length. Keep `circleLabels` and `linePurpose` on the existing record.

For an explicit helper link use `scene.editViewportHelpers({kind:'link',id:distanceId,link:{kind:'measurement',source:fixedBoxId,other:movingBoxId}})`. Then `scene.editViewportHelpers({kind:'setGap',id:distanceId,lengthPx:200})` moves the second box only. Boxes must be separated horizontally with overlapping heights. Use `{kind:'unlink',id:distanceId}` to freeze the current measurement. Other links are `center` and `point` (source), `intersection` (two finite lines), `tangent` (circle source, origin Point as other, branch 0 or 1), and `gap` (box source, side and gapPx). Only helper IDs are supported. Do not send layer IDs, animated drivers or cyclic references.

### Saved Physics Scene and Dynamic Mesh jobs

Use `get_physics_world` and `edit_physics_world` for a persistent Physics Scene.
The matching SceneAPI calls are `scene.physicsWorld()` and
`scene.editPhysicsWorld(operation)`. Use explicit body roles and helper
membership. Gravity and wind magnitude are m/s². Placement and optional
helper radius are composition pixels. An optional body mass is converted to
density using current collider area and the saved pixels-per-metre scale.

Start that scene with `prepare_physics_world_bake`. For contact maps, add a
Dynamic Mesh modifier, set its targets and optional pattern and playback
images with `set_dynamic_mesh` or
`layer.geometry2d('set_dynamic_mesh', options)`, then call
`prepare_dynamic_mesh_bake({layerId, modifierId})`. Contact preview times are
composition milliseconds. Preview reports marked texels and minimum grayscale
intensity. Apply attaches the managed atlas to the modifier.

The QuickJS counterparts `scene.preparePhysicsWorldBake()` and
`scene.prepareDynamicMeshBake({layerId, modifierId})` request one native job
after the script returns. Run them in a separate script after committing source
edits. A dry run only records the request. Apply its plan to start preparation.
Both surfaces return a job ID for `get_bake_job`, `preview_bake_job`,
`cancel_bake_job`, `discard_bake_job` and `commit_bake_job`.


### Native 3D modeling controls

In Modeling, use W/E/S for Move/Rotate/Scale and 1–5 for Vertex, Edge,
Face, Border and Element on an editable native mesh. ⌘1–⌘5 switch Modeling,
UV, Texture, Material and Animation. For rectangular creation on a work plane,
⌘ locks a square base and Shift anchors it at the centre. Radial primitives
are centre-first. Sphere, Cylinder and Cone support 3–64 radial segments in the
creation panel (24 by default). The wire colour is an editor preview setting.
Native v5/v6 source stores a custom segment count in
`geometry.segments.radial` using modeling profile v2. Editor and mesh exports
use the authored topology. Released Web Player/Runtime packages reject
`editable-poly-3d` through the playback compatibility check.
MCP and QuickJS do not create primitives through this viewport gesture.

For a native object copy, use `duplicate_model3d_objects` with a fresh source
read, explicit object IDs and optional scene-local metre XYZ offset. The
optional `cloneMode` is `copy` by default. Use `reference` for a linked native
mesh occurrence with independent placement. In the editor, Shift-drag a Move
axis for Copy and ⌘+Shift-drag for Reference Clone.

Legacy v5/v6 radial-only records with `geometry.radialSegments` retain their v1 generator, vertex/face IDs and UV corners. New creation writes `geometry.segments.radial`. The two recipes cannot be combined on one primitive; legacy controls expose only the original 3–64 radial count.

### Desktop 3D rendering

Use the 3D render category for preflight, camera shots, ready channels
and authorized Export or box edits. [Render workflow and limitations](media-and-output.md#desktop-render-layers)
cover the native queue and the single-request QuickJS bridge.

### Image and surface ownership

Use `image/document` for editable pixels and `image/texture` for 2D assignments. A private draft stays local until Apply. The 3D source owns `3d/uv` and `3d/material`. Use a current UV fingerprint or a revision-bound slot address. See [media and output](media-and-output.md) for the exact QuickJS host methods, supported meshes and CPU render behavior.
