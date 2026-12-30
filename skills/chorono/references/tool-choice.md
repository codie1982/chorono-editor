# Choose a native tool

Use the tool names actually advertised by the connected MCP client. In MCP
2.1.0 the 0.6.3 `standard` catalog exposes 196 focused tools. Older clients or
the `legacy` profile may advertise the original names. The `tools` array in
`get_capabilities({})` remains the original compatibility inventory. For the
current discovery surface, use `get_capabilities({summary:true})` and read
`catalog.advertisedToolNames` and `catalog.aliases`. Request one schema with
`get_capabilities({toolName:'...'})` rather than fetching every tool definition.
`summary:true` and `toolName` are alternative discovery modes, not combined
arguments. Script signatures remain in `chorono://scripting`.

If the summary includes `catalog.domains`, use a separate filtered request such as
`get_capabilities({domain:'motion2d',category:'audio',limit:10})`. The same server
owns `common`, `motion2d`, `3d` and `image`. Use `query` for a text search.
Follow `nextCursor` as `cursor` with unchanged filters and page size until null.
Fetch the exact schema with `toolName`. Respect each result's `target`, `access`
and `limitation`. Image/texture assigns scene images, image/document owns
private pixel drafts and image/surface targets a 3D material assignment. Game is reserved.

| Goal | Preferred standard tool | Important distinction |
| --- | --- | --- |
| Paint a sprite | `open_image_document`, `get_image_document`, `edit_image_document`, `apply_image_document` | Work by layer and frame ID. Inspect pixels before Apply. |
| Pack native UVs | `get_model3d_uv`, `edit_model3d_uv` | Preview the selected tiles and preserve the fingerprint. |
| Paint a surface or bake a normal or AO map | `get_model3d_texture`, `edit_model3d_texture` | Inspect the exact assignment and high source. Jobs belong to one client and document. |
| Find and select a folder document | `list_project_documents`, `select_project_document` | Match `kind` and `id`. A 3D or image selection can open an independent user draft. |
| Organize 2D scenes | `edit_project_2d_scene` | Create opens the scene. Rename uses its history. Duplicate keeps focus. Only the latest removal can be restored by id within 15 seconds. |
| Organize 3D scenes | `list_project_documents({modelId})`, `edit_project_3d_scene` | Pass edit.id for rename, duplicate, link, unlink or remove. Link by assetId and group (models, textures, images). Review shared boxes before setting reviewedSharedBoxes for removal. |
| Inspect consumers | `get_project_dependencies` | List active records and collections. Use unusedOnly for cleanup or assetId for direct consumers and their other source IDs. Page with offset and limit. |
| Organize assets | `edit_project_assets` | Supply edit.assetIds. Create with name, add or detach with collectionId, move from fromId to collectionId. QuickJS scene.editAssetCollection accepts the same edit. Desktop-only remove rechecks project references and keeps disk files and other canvas copies. |
| Filter hierarchy | `query_scene_explorer` | Search by Explorer facets. Supply parentId, recursive and includeAncestors as needed. Use scene.explorer for reviewed edits. |
| Diagnose 3D memory pressure | `get_project_asset_usage` | For a model, `modelMemory.residency` reports editor-wide estimated bytes. Check `admission.retry` for the last reservation. Leave other views and drafts intact. |
| Review and refresh shared media | `get_project_asset_usage`, `reimport_asset` | Inspect all reported direct consumers and limitations. Pass the reviewed `sourceRevision` plus a fresh scene grant. |
| Replace or clear active 2D editor layer selection | `select_layers` | Pass `documentEpoch` and explicit `layerIds` from `get_scene`. `[]` clears. Optional `primaryLayerId` must belong to the new selection. UI focus only, with no source revision, Undo entry or read-token consumption. |
| Read current editable source and UI selection | `get_scene` | Includes revision, `selected` layer identities, timeline and playhead. Full selected-layer properties stay in `scene.layers`. Legacy `get_scene_json` returns only scene JSON. |
| List or inspect layers | `list_layers`, `get_layer` | Find ids and read a formatted summary. Legacy inspection is `describe_layer`; neither returns every nested Layer field. |
| Inspect one timeline | `get_timeline` | Reads its tracks and keys. Legacy name is `describe_timeline`. |
| Create a registered layer kind | `create_layer` | Takes the existing registry `kind` and optional layer `patch`; legacy name is `create_object`. Use real kinds from capabilities. |
| Change an ordinary exposed layer field | `update_layer` | Uses flat named fields such as `fillColor`; preserve other data. It is not a generic recursive object patch. |
| Edit a boxed 3D model | `update_model3d` | Deep-merges static pose/camera/light fields and optional 2D box size on an imported source model. Import bytes through `import_asset`. |
| Add or update typed keys | `upsert_keyframes` | Takes explicit `timelineId`, `layerId`, `property` and `keyframes`; legacy name is `set_keyframes`. It does not replace the entire track. |
| Discover Wire sources and targets | `list_wire_parameters` | Returns typed stable addresses. QuickJS: `scene.wireParameters(layerId)`. |
| Verify evaluated values | `evaluate_frame` | Includes bindings, parameter wires and runtime inputs. Legacy `evaluate_at_time` / `evaluate_timeline_values` is timeline-only. |
| Verify pixels | `render_preview` | Produces actual PNG content; evaluated values alone do not prove appearance. |
| Start a deliberately empty editable scene | `clear_scene` | Clears layers and timelines together with dependent physics, runtime and authoring records in one undo step. It preserves composition settings, assets, asset collections and editor guides. |
| Build/edit Mesh2D | `convert_layer_to_mesh2d`, `split_mesh2d_edge`, `apply_mesh2d_subdivision`, `create_mesh2d_from_source`, `regenerate_mesh2d`, `set_mesh2d_texture`, `set_mesh2d_pins`, `set_mesh2d_deformation` | Fixed topology, appearance placement, pins and deformation reference are separate contracts. |
| Review and bake rigid/fracture simulation | `prepare_rigid_body_bake` or `prepare_voronoi_fracture_bake`, then `get_bake_job`, `preview_bake_job` and `commit_bake_job` | Prepare binds a fresh source read but does not edit it; commit needs another fresh source read. For Re-bake pass `replaceRecordId`, inspect with `inspect_physics_bake`, and set `replaceEdited:true` only for an explicit destructive choice. `clear_physics_bake` is separately undoable. None are native batch sub-actions. |
| Final 2D render | `render_2d` | Use [delivery profiles](media-and-output.md#delivery-profiles) for video with optional audio or a retained render. Legacy auto can recover as PNG. |
| Read or test live behavior | `get_runtime`, `control_runtime` | Runtime state/parameters are separate from saved authoring definitions. |

The compatibility calls `bake_rigid_bodies` and `bake_voronoi_fracture` still
prepare and publish in one request. Prefer the persistent prepare/status/preview/
commit workflow whenever a person or agent must inspect the dense result, cancel
it independently, or surface it in the editor's Jobs & Bake queue. A bake job id
is private to the creating MCP connection and paired editor session.

Use `clear_scene` only when the requested workflow needs a true fresh start. Do
not emulate it by deleting visible layers alone: that can leave dependent bake,
runtime or provenance data behind. The command is undoable as one source edit;
read `get_scene` again before the next mutation.

Voronoi accepts either a fixed-time trigger or a qualifying impact against
explicit static colliders. Impact jobs must be reviewed after the Worker has
recorded exact contact evidence; they cannot commit an unresolved placeholder.
Optional explosion settings add deterministic one-shot radial/directional
velocity and spin, and must be presented as artistic external energy rather
than natural collision force.
Alternatively, `cluster` starts fragments as shared-boundary/manual bonded
compound components. It cannot be combined with explosion. Review job bond and
split counts, then inspect the committed `bondedCluster` break sequence; this
is the same Worker recipe used by the product UI.
For authored interaction, pass fixed-step-aligned `cluster.forcedBreaks` and
`cluster.damageResets`; inspect their counts/schedules and confirm a forced
break's realized tick before commit. Use `replaceRecordId` for the same
single-undo Re-bake workflow as Canvas Group/Split/Unbreakable editing.

Alternatively, `secondary` precomputes one convex child generation from a
root `parentFragmentIndex`. Its fixed-time event must follow the root event.
Use `budgets` to cap realized hierarchy depth, generation/fragment/triangle
counts and portable bytes. This first recursive slice is incompatible with an
impact root or bonded root cluster. Review both preview `events`; after commit
read `recursiveHierarchy` from `inspect_physics_bake` before Re-bake or Clear.

Committed bake lifecycle is ownership-guarded. Read `inspect_physics_bake`
before Re-bake or Clear. Untouched output can be replaced or cleared directly;
fracture inspection also exposes its atomic topology event and exact-event
render/collider quality, so validate those metrics together with rendered PNGs.
edited, incomplete or legacy output refuses by default. `replaceEdited:true` on
the first `commit_bake_job` call or `discardEdited:true` on
`clear_physics_bake` is an explicit destructive decision. Duplicate targets or
layer ids remain blocked because ownership is ambiguous. Both mutations require
a new `get_scene` authorization and create one undo step.

Before preserving or replacing nested effects, masks, particle or spline data,
read the complete source through `get_scene` (or `layer.data` inside a script).
The `get_layer` summary is useful for inspection but is not a complete record
from which to reconstruct that nested data.

For a single schema, `advertised` checks the exact spelling. If the client
only permits listed tools, follow `route`. For `direct`, call `advertisedName`
(e.g. `create_layer` for `create_object` in standard). For `batch_actions`,
use `implementationName` and `batchInputSchema`. For `legacy`, a standalone
call is needed. In standard this applies to
`get_scene_json` and `evaluate_at_time`. For full source with authorization,
use `get_scene`. On older servers inspect the advertised names and batch flag.

For an advanced native edit not advertised directly, request
`get_capabilities({toolName:'configure_particles'})` (or the exact intended
name). The result gives that callable schema, implementation/canonical names,
whether it is advertised and `callableInBatch`. When `callableInBatch:true`,
include the operation in advertised `batch_actions` using its exact name and
arguments. Discovery does not dynamically add a tool to the client's list.
Read/file/transport operations cannot be nested in a mutation batch. Use the
advertised read/export tool or the legacy profile when a required standalone
operation is unavailable.

Put `expectedRevision` and retry `requestId` on the **outer** `batch_actions`
call. They cover the whole atomic transaction; common fields inside individual
sub-actions do not establish independent revision checks. `normalize_audio_clip`
measures the trimmed source peak. Call it directly in either profile with fresh source
authorization. Its `callableInBatch` is false. QuickJS has no equivalent measurement.

Specialized operations remain useful when they express a different workflow:
for example native spline primitives produce editable point/handle topology,
while general shapes do not. Call `add_spline`, `add_path`, `assign_motion_path` and
`trim_path` directly or inside a batch. Use `scene.addSpline` for procedural
construction. A motion guide needs nonzero length. Do not convert a shape into an assumed
editable spline merely because their rendered outlines look alike.

`replace_layer_fields` is the clearer name for legacy `patch_object`; both
replace supplied nested objects rather than merging their leaves. Discover its
schema before a batch, read the complete affected record and preserve omitted
siblings. For a safe recursive merge, use script `layer.patch` or a focused
native command. The rename does not introduce a new deep-patch operation.

Names do not change semantics: legacy `add_keyframes` still has its own target
addressing and timeline auto-create behavior; it is not an interchangeable
spelling of `upsert_keyframes`. Exact-time upsert preserves IDs and omitted curve metadata; nearby fractional
keys stay separate. Legacy add_keyframes retains its easeInOut insertion default;
structured upsert defaults new keys to linear. Follow [collaborative-editing.md](collaborative-editing.md) when
preserving hand-edited keys.

All canonical and historical source mutations require `expectedRevision` and the one-use `readToken` from `get_scene`; plan commit uses its dry-run token. Put these on the outer batch only; use `batchInputSchema` for sub-actions. On an uncertain retry, keep the **same tool name, arguments (including token) and requestId**.
Switching to another spelling is not an identical retry. Catalog/profile changes
require reconnecting the MCP client; ask the operator to select the legacy
profile only when the workflow needs its direct tool list. Normal authoring does
not require changing local configuration.

`get_scene` preserves optional source attribution in `scene.authoring`; `get_layer` adds descriptive self/subtree contribution information. Actor metadata is not a write permission. Missing provenance stays unknown.

For Point/Edge/Object source edits and native spline CPU solvers, use the single prepare_spline_edit → inspect PNG/changeSummary → apply_spline_edit or discard_spline_edit workflow. It is not a mutation batch. Simple procedural source edits may use layer.spline.edit; asynchronous solvers are not synchronous script calls. Read [spline-editing.md](spline-editing.md) for exact boundaries.

To build an editable 2D bone chain, use `add_rig_bone_2d` with `start` and
`end` in composition pixels. For an extension add `driverId`; the start snaps
to the evaluated driver tip. Use `add_rig_ik_target_2d({boneIds:[id,id]})` for two
consecutive bones. It creates and binds the lower-tip goal in one Undo. Both
tools sample authored composition `timeMs` (default 0), work in native batches,
and return the new layer ID in `addedLayerIds`. Use an isolated script when
later steps need generated IDs, via `scene.addRigBone(options)` and
`scene.addRigIKTarget(options)`. The returned Layer handles expose the detached
bone record through `get('bone2d')`. [Example](domains.md#2d-bone-chains)

For manual joint setup use standalone pivot and IK tools at the paused playhead.
Link the lower to the upper with `link_layer_pivots_2d`, then call
`bind_two_bone_ik_2d` with a separate sibling target at the tip.
Animate that target using `upsert_keyframes`. Use `set_ik2d_joint_limits`
and `set_ik2d_bend` for constraints. Inspect `get_ik2d_diagnostics` live
or at an explicit time. `remove_two_bone_ik_2d` preserves the pivot link.
To detach, choose `unlink_layer_pivots_2d` with explicit mode `restoreSource`
or `keepPose`. Seek first for keepPose and refresh source authority before each edit.

For IK/FK blending, use `set_ik2d_weight` (0–1). To switch while retaining the current frame pose use `match_ik2d_pose` with to=fk or ik. The paused editor supplies the frame and Auto Key unless explicitly overridden. For a procedural sequence use `layer.rig2d({kind:'matchFK'}, {timelineId,timeMs})` on the upper segment. Script time defaults to zero.

Use `edit_2d_modifier_stack` for Smooth, live Outline and ordered geometry stages. Fetch its modifierDescriptors with get_capabilities. `edit_mesh2d_topology` takes a topology hash and explicit component IDs. `transform_mesh2d_vertices` uses local-pixel mesh edits and retains the layer origin. `resolve_spline_boolean` merges an existing recipe into its owner or separates its inputs. Scripts call registered geometry actions using `layer.geometry2d(toolName,options)`. The receiver supplies the layer ID. Discover exact script operations under scriptAuthoring in the capabilities summary.

### Native 3D modeling and animation

Start with `get_scene`. Use an existing `scene.projectModelScenes[].id`
or create a blank scene with `create_model3d_scene({name})`. For GLB or
self-contained glTF, `import_asset` accepts `projectSceneName` and returns
`addedProjectModelSceneIds`. Use the same stable ID as `ownerId` for new
3D tools, or as `layerId` for existing mesh and render tools. The write
examples below omit the required `expectedRevision` and `readToken` for
readability. Obtain both from a fresh `get_scene` before each write or once
for an enclosing `batch_actions`.

```text
edit_model3d_object({ownerId, edit:{operation:"add_primitive", objectId:"Cube", kind:"box"}})
edit_model3d_object({ownerId, edit:{operation:"set_segments", objectId:"Cube", axis:"x", count:2}})
get_model3d_mesh({ownerId, objectId:"Cube", domain:"faces", offset:0, limit:20})
edit_model3d_animation({ownerId, edit:{operation:"create_clip", clipId:"intro", durationMs:1000}})
edit_model3d_animation({ownerId, edit:{operation:"upsert_keys", clipId:"intro",
  property:"model3d.modeling.objectsById.Cube.position.x",
  keys:[{timeMs:0,value:0},{timeMs:1000,value:2}]}})
get_model3d_animation({ownerId, clipId:"intro", timeMs:500})
```

Use `get_model3d_mesh` for stable component IDs and the topology fingerprint
before Convert or Edit Poly. `edit_model3d_object` supports authored cameras,
lights and static undriven channels. `edit_model3d_animation` accepts clip
lifecycle operations, typed key upserts and exact key moves/deletes. For
move/delete, use the `layers.content.*` target and key ID returned by the
clip read. Times are private clip-local milliseconds. Use
`generate_curve_keys` for Sine, seeded Noise or an Expression on a scalar
keyed interval, with an explicit FPS and interior replacement policy.

`get_model3d_native_rig` lists unbound skeletons, bones and paged Skin input
vertices. `edit_model3d_native_rig` shares native draw, joint move, branch
deletion, binding, normalized weight and static local pose operations.
Use `inspect_model3d_ik` and `set_model3d_ik` for saved two-bone imported
IK. `get_model3d_wires` lists typed numeric endpoints; `edit_model3d_wire`
adds or removes a connection, with the same single-writer and cycle checks as
the 3D workspace. Use `scene.model.wires` and `scene.model.editWire` for the
same operations in separate scripts. Face input controls, helper weights
and mapped roles use the model-owned Wire graph. Exact operation schemas come from `get_capabilities`.

### Model inspection and exchange

Use one Desktop host operation per QuickJS script. The result is in the outer response. Include the fresh source authorization on the outer call. Private rig and animation edits use native MCP commands.

1. Call `scene.model.mesh({ownerId,objectId,domain:'edges'})` or `get_model3d_mesh`. Parse the returned `content` as JSON. Choose an edge ID from `items`. Request `measure:{fingerprint:measurementToken,space:'world',unit:'cm',edgeId}` with the same owner and object. Use one or two `vertexIds` instead of `edgeId` for a point or distance. Reread after topology changes. Object coordinates omit placement. World coordinates include the authored model and scene transforms. Units are m, cm, in or design px at the model PPI.
2. Use `scene.model.object({ownerId,edit})` or `edit_model3d_object`. For `rename` supply `kind`, `objectId` and `name`. An imported node requires `instanceId` too. Use `remove` for a primitive, shape, camera, light or instance only after checking dependencies. A frozen source, dependent clips and driven fields are protected. For independent copies use `edit:{operation:'mirror',objectIds:['Cube'],axes:['x'],space:'world',origin:{x:1,y:0,z:0}}`. This mirrors about X = 1 metre. Retain returned IDs.
3. Inspect `scene.model.exchange({ownerId,timeMs:0})` or `export_model3d_glb` for installed formats, material losses, blockers and `requiresBake`. To write a new pose use `scene.model.exchange({ownerId,timeMs:0,format:'glb',write:true,name:'Pair'})`. The self-contained Y-up GLB uses metres and the 16 MiB import limit. Review `reopened` and the file hash. Other installed converters are available through Desktop. Keep the portable project for timelines, simulation caches and editing history.

For one convex native 3D face, use `extrude_model3d_face` after a fresh scene read.
The signed `distanceMeters` is object-local and the operation retains its base.

Use `edit_model3d_modifier_stack` for Edit Poly, hard vertex Select, local
XForm, multi-axis Mirror, Catmull–Clark Subdivision, Mesh Optimize before Skin, Shell, Bevel, Array, UVW Map and ordered stack row operations. This targets a native modeling object
inside the specified Model3D layer or project 3D scene.

Use `scene.model.stack` for the same native edits in QuickJS and check `optimizations` on the next mesh read. For regional Cel Toon shading use the revision-bound material slot, `scene.material.edit` and a CPU Toon preview. See [Mesh Optimize and CPU Toon regions](media-and-output.md#mesh-optimize-and-cpu-toon-regions).

Use `duplicate_model3d_objects({layerId,objectIds,offset?})` for independent
native object Copy inside a 3D source. This differs from `clone_layer`, which
copies the outer 2D box. Requires a fresh expectedRevision/readToken.

For native 3D linear/radial independent object copies use
`array_model3d_objects`, with count including source and metre-based settings.
Use stack type `array` for M02 geometry occurrences within one native object.
Both use the same pattern solver; they have separate object/mesh production
budgets and the native command returns one Undo. Native viewport wire preview
is read-only runtime data; count1 creates no new occurrences.


Native Edit Poly also supports `edit_model3d_poly({layerId,objectId,edit})`.
Use the native editor or MCP for these operations. QuickJS `layer.geometry2d()`
accepts registered 2D geometry actions.
After a fresh scene read, pass exactly one version1 request:
`{kind:'inset-face',mode:'polygon',selectionIds:[faceId],parameters:{distance:0.1}}`,
`{kind:'target-weld',mode:'vertex',selectionIds:[sourceId,targetId],parameters:{}}`,
`{kind:'dissolve-edge',mode:'edge',selectionIds:[edgeId],parameters:{}}`, or
`{kind:'connect-edges',mode:'edge',selectionIds:[edgeA,edgeB],parameters:{}}`.
Connect accepts two or more distinct logical edges in a compatible planar convex
quad strip or ring, using optional `parameters.count` for 1–8 evenly spaced
cuts per matched quad. The default is one midpoint cut. Incident faces share
the new vertices and interpolate corner UVs independently. Crossing or
unmatched selections are rejected.
Distances are local metres. Inset uses equal planar edge offsets; Weld preserves
the target ID/coordinate and separate UV corners. Dissolve accepts two coplanar
faces and rejects UV/material/normal discontinuities. Removed pins/pack targets,
invalid topology, collisions and budgets reject atomically. Each command is one
Undo and persists with the Edit Poly recipe. Existing face Extrude remains valid.

Component Edit Poly offers single-strip `chamfer-edges` and circular-profile
`fillet-edges` on disjoint sharp edges in a closed convex mesh. Fillet takes
local-metre `radius` and 2–8 `segments`. It also offers
`extrude-boundary` in Edge/Border mode with
signed local-metre distance and normal or local-axis direction,
single-face `bevel-face` with signed height (`distance`), planar `inset`,
and optional uniform `capScale` about the cap centroid (0.01–10, default 1),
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

### Character animation

For a face check, use `inspect_model3d_face({ownerId,instanceId:"primary",timeMs:750})`
or the single QuickJS host request `scene.model.face({ownerId:"box",instanceId:"primary",timeMs:750})`.
Substitute the exact source layer or project scene ID from a fresh read. Time is
scene milliseconds (0–3600000, default 0). Check `localTimeMs`, `clipId`,
`nativeClipId` and `nativeTimeMs` before comparing. The seven core roles
and three optional visemes return exact targets, ranges, sampled normalized
values, writer, lock and next step. An unassigned bone is not proof of a jaw.
A partial gaze maps only one eye. A native clip can own all weights on a mesh.
Treat stale, missing, unbound or locked targets as diagnostics, never guess by name.

Use `nextOffset` as `offset` with the same `assetRevision` until null.
`limit` counts node, morph and primitive rows (1–100, default 40). Merge
continued node groups by node ID. Restart if the document epoch, scene
revision, owner, instance or asset changes. A read does not authorize a write.

1. Read the current scene, then `get_model3d_character({ownerId, instanceId:"primary"})`. Check roles, bones, morphs, diagnostic and assetRevision. Never guess a jaw from a body bone. Copy the revision for `edit_model3d_character`. Supply a new readToken and expectedRevision for every source edit.
2. Use face_board to arrange existing inputs or pair two sliders, and Wire Parameters to assign their outputs. The edit kind may also be bind_face, pose, save_pose, apply_pose, neutral, clear_face, driver or clear_driver. Use distinct available targets for eyeBlink.L/R, mouthSmile.L/R and optional viseme.AA, viseme.O, viseme.MBP. Supply exact bound role names as a save_pose mask. Driver rotations use {kind:"quaternion",x,y,z,w} with unit norm. Inspect driverAngle in degrees.
3. Use `get_model3d_animation` for crossfade or mix samples in ms. `edit_model3d_animation` supports mixdown to a new clip, dope_time, note and remove_note. Later strips win within their keyed masks. Choose one root owner. Compare the start, overlap and end. Preserve the source clips.
4. Use `get_model3d_native_rig` with testBend, then `edit_model3d_native_rig` with operation set_weights and stable vertexIds. Inspect the result. For imported two-bone IK use `inspect_model3d_ik` and `set_model3d_ik`. Contacts are non-overlapping free, plant or slide ranges in ms with local metre anchors. A propId targets a native object. Consume each plant cue once.
5. In edit_model3d_character, attach uses layerId, jointId and socket in bone coordinates. The default xyMode "pin" suspends existing XY curves. Choose "offset" only to add their change from base. Omit xyMode and set keepMotion:true to preserve the authored path at composition samples or keepTimeMs to preserve a single pose. Never combine the two. Inspect followers with timeMs for the parent-local pixel translation and visibility. Use camera_cuts with fps and continuous source shots from zero. Preview either side of a cut. Use detach at timeMs, bake_link with timelineId and fps, or clear_link to restore original curves. Use clear_cuts to remove the sequence.

QuickJS exposes scene.model.character, editCharacter, animation, editAnimation,
rig, editRig, ik, setIk and package. Use one host request per script.
For example, `scene.model.character({ownerId:"box",instanceId:"primary",timeMs:500})`
reads the current sampled face after replacing the example IDs.

For [Toon edges and film effects](media-and-output.md#toon-edges-and-film-effects)
use material surface controls before CPU rendering, apply_model3d_render for
retained ink, and edit_2d_effect_stack for optional layer effects.
