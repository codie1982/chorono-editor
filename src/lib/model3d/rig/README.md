# Animation skeleton and pose tools

Animation uses the joint hierarchy and morph targets inventoried from the
imported glTF revision. In **Skeleton**, inspect joints and edit Wire Parameters.
In **Pose / Face**, select a joint to test it in the Inspector. Motion Rig
applies a local XYZ rotation offset in degrees. **Motion** opens the clip editor.
Face Rig offers raw morph previews and saved Face Controls on imported models.
Open Face bindings, map a control to its source target, set a value and choose
Save face rig. Apply & return publishes the portable pose.
For IK, select a tip with one or two consecutive bone parents, enable
**Preview IK**, then set the target and pole offsets and the influence.
Target offsets are relative to the sampled tip. Pole offsets are relative
to the sampled chain root. Both use the normalized model's local axes and
units. The solver preserves segment lengths, clamps unreachable targets
and needs uniform ancestor scale to solve the chain. The pole controls the
bend of a two-link chain.

`ModelRigPreview` is transient workspace state bound to an instance and
imported revision. The viewport applies it to its render-owned pose after
sampling the model. The renderer projects the resulting joints, target and
pole into the viewport overlay. Reset Test Pose clears the preview.

Wire Parameters in **Skeleton** persists in the model content using the existing exposed
parameter commands. To connect two rotations, select the destination joint,
expose Rotation Z, choose another joint's Rotation Z as Wire Source and set
the multiplier and offset. Choosing the manual source lets the exposed
value drive the destination. Numeric source and target channels use the
existing local position, degree rotation and scale units. The animation
clock computes `source × multiplier + offset`, clamps to the destination
limits and evaluates upstream exposed inputs before their dependants.
Sources must belong to the same instance. Validation rejects cycles,
channels owned by a native clip and conflicting writers. Apply saves the
connection to the Chorono project.

The initial workflow references Blender's [Rigify body and face rigs](https://docs.blender.org/manual/en/3.0/addons/rigging/rigify/basics.html),
[IK targets and pole controls](https://docs.blender.org/manual/en/5.0/animation/constraints/tracking/ik_solver.html)
and [shape keys](https://docs.blender.org/manual/en/4.5/animation/shape_keys/introduction.html).

For an imported two-link chain, **Save IK** writes the control to the
selected instance's draft. Turn off Preview IK to inspect the saved pose.
**Apply & return** writes one editor Undo step. The binding stores source
revision, root/middle/tip IDs, target and pole offsets, and influence.
Preview and saved playback use one 3D solve. Unsupported scale, shear and
reflection are diagnosed in the viewport. Saved unsupported poses block
final render. Save an editor project or use raster output for this feature.

MCP's `inspect_model3d_ik` reads eligible chains by source layer or project
scene ID and content instance ID. Use its asset revision and a fresh
`get_scene` revision/read token with `set_model3d_ik`. Supply a full control
or `ik: null`. The host releases the decoded-asset lease before commit and
rechecks the scene revision and document lifetime after preparation. Both
entry points use `withModelIk` to write the same control. The source
authoring path owns Undo. A no-op removal leaves the revision unchanged.

## Native procedural objects

Select a native primitive, then open **IK / Rig → Skeleton** to draw or bind a chain.
Skeleton edits or adds joints in object-local metres and XYZ degrees.
Rebind to Rest captures inverse bind matrices and resets test deltas.
Weights edits the same stable source vertices across UV seams. Pose / Face
edits FK deltas and bind-space corrective targets, including a local-angle
driver. Commit rig records one native draft edit. Apply & return publishes
the draft to the owning project.

Select a joint in the main viewport or Skeleton list, then use **Move Joint**
or press **W**. The handles move the joint along the selected world axis or
plane. In **Skeleton**, the drag adjusts the rest joint. A bound joint
stages **Update Bind** for acceptance. In **Pose / Face**, moving a native
joint updates its pose translation in local metres without recapturing
inverse binds. Release applies one draft edit. Escape during a drag
discards the temporary pose. The same Pose / Face control moves authored
Loop Skin joints on an imported GLB mesh in its bind-local coordinate system.

Right-click an authored row in **Skeleton** and choose **Delete Bone**.
Deleting a parent confirms the full descendant count. One Undo restores
the entire branch, including affected weights, helpers and correctives.
A vertex with surviving influences keeps their relative proportions. An
unweighted vertex uses its undeformed input. A corrective whose driving
bone was removed keeps its deltas at zero weight for reassignment. An
imported GLB retains its original bones. This action applies to the
Chorono-authored skeleton, native Skin, or imported Loop Skin recipe.

Movement and deletion here edit the existing static rig recipe in the
private 3D draft. The rest and pose fields share the Inspector source and
portable project representation. The structural controls have no
Timeline, Wire Parameters, State Machine, MCP or SceneAPI authoring endpoints.

The v0.6.3 Q1-O Skin row and source version are preserved. This branch
accepts the single Skin row on its existing procedural primitive mesh.
The source, matrix, binding and corrective evaluation live in
`modeling/organic`. The mesh evaluator feeds selection, viewport, raster
and current-pose GLB. The render-owned skeleton guide is inspection-only.
GLB exports the deformed mesh. Portable editor JSON retains the rig source.


In **IK / Rig → Skin**, choose a joint and select **Bend active bone** to
test a local FK offset. For example, select the knee and inspect the mesh
at 90° around the joint's local Z axis. Set the axis and angle in the
test controls. Switching the active weight influence keeps the test on
its original joint. **End bend test** restores the current authored pose.
The bend is view-local, has no keyframe channel and stays outside history
and portable source.

Enable **Weight Paint** to paint the posed mesh. The viewport projects
the deformed vertices and returns logical source IDs, so UV seam copies
share one weight. A stroke uses the largest swept falloff per vertex from
the starting weights. Smooth blends connected neighbors from the same
snapshot. Release records one draft Undo step and Escape cancels the
stroke. Use the vertex selector and exact weight input as a keyboard
alternative. **Lock active bone** persists the influence protection.
The depth-tested guide and brush cursor are inspection-only. Ending a
bend test retains the recorded weights.

The bend test reuses the native Skin stack for the temporary frame.
The same mesh-local bind and deformation contract applies to picking and
viewport display (3D technical handbook §14, pp. 58–59, §15, pp. 62–65
and modeling/modifier specification M36, p. 22). The source command
receives only the edits made to the authored weights. Its ordinary
portable, render and current-pose GLB contracts still apply. Bend
settings are viewport inspection inputs, so they have no Wire, State
Machine, MCP, SceneAPI, runtime or export bindings.

## Loop chains on imported GLB geometry

Select the mesh node in Animation → Skeleton and choose **Chain from Loops**.
Pick shoulder, elbow and wrist loops on the bind surface or in the inspector.
**Add Bone Chain** saves the previewed rest centers as one draft command.
The separating shoulder ring scopes initial weights to the arm. Create
**FK Helpers** for one bone or its branch. Rotate a helper in local XYZ
degrees and select **Commit rig**.

Each recipe addresses a primitive in the current GLB revision. Exact position
seams weld in a temporary logical mesh used for picks. The render adapter
applies the authored FK in GLB mesh-local bind space, ahead of the original
morphs and skin. Editable controls travel with the project JSON. Current-pose
GLB export carries the edited geometry and the original glTF skin. The
[Animation plan](../../../../docs/tr/plans/3d-animation-character-plan.md#içe-aktarılan-glb-kol-meshi)
records budgets and the packaged arm check.

## Imported Face Controls

Open **Pose → Face Rig → Face inventory** for a read-only report of the
authored draft at the playhead. A temporary test pose stays out of this view.
Desktop MCP `inspect_model3d_face` and QuickJS `scene.model.face` inspect the
saved source at scene time. The [shared inspector](../face/inspectModelFace.ts)
samples the existing frame evaluator. Clip time accounts for the layer start
and loop. `clipIds` lists all private clips with that channel. Only the active
writer supplies the sampled value. The normalized control value is distinct
from a final bone matrix or a native glTF mixer weight.

Use `{ownerId:"box",instanceId:"primary",timeMs:750,limit:40}` with a real
source ID. `assetRevision` plus node, mesh and primitive IDs scope the topology
summary to decoded bytes. The primitive ID denotes the imported material slot.
Morph indices are local to their owning node. `savedNodeCount` counts authored
pose records, not the number of bones. Unbound means possible targets exist
without an explicit mapping. A partial gaze has one eye. A missing target,
stale binding, or conflicting channel owner never selects a replacement.
The inventory is derived, never serialized or added to history. It creates
no additional Timeline, FX, Wire, state-machine or playback properties.

In IK / Rig → Pose / Face → Face Rig, choose an existing imported morph
or bone in Face bindings, or pick connected vertices with Add helper.
Save face rig confirms imported mappings. Bind helper commits the selected
brush. Add slider and Add button each create an independent named input.
Use Wire Parameters to map a source to a destination, then Apply & return.

The stable paths `model3d.content.instances.<instance>.face.values.<key>`
accept a bound semantic role, a helper ID or an input ID. Dynamic IDs use
`helper_` or `input_` followed by 32 lowercase hexadecimal characters.
`face/helpers/source.ts` validates the optional v1 records. Up to 32
helpers and 64 inputs are local to each model instance. A widget has no
direct target. The shared Wire evaluator owns dependencies, single-writer
checks and clamping. Slider and button labels remain independent of paths.
A driven value is excluded from pose keys. Rest geometry and a sparse
displacement field are sampled in `face/helpers/FaceHelperDeformer.ts`.
The transient weights overlay has no scene ID. Character Package stores
the evaluated helper weights and reuses the source mesh fields on playback.

#### Arranging the Face board

Under **Pose / Face**, add two named sliders. Use **Wire Parameters** to
connect each independently to one or more weighted mesh helpers. Choose
**Face board → Arrange**, pair the first with the second on Y, then choose
**Done**. Dragging previews both normalized components in [0,1]. A release
commits a single edit. Escape, lost capture or a changed document aborts
the preview. Both underlying numeric controls remain accessible. Splitting
the pad, renaming, reordering, changing width and resetting the layout keep
the same IDs, keys and wires.

An instance's optional `face.board` is a list of `{input, y?, half?}` rows.
`face/faceBoard.ts` checks references. Only distinct sliders can form a
full-width pad. Each ID occurs at most once. Unlisted inputs remain visible
in creation order. Removing an endpoint keeps its surviving partner.
Old projects without a board show their existing inputs. The layout is
source metadata. It has no timeline, FX, Wire or state-machine channel.
Values use existing face input channels, key ownership and Wire evaluation.
Preview, save/reopen, clone and export do not require a board runtime.

Read the IDs and revision through `get_model3d_character`. For example,
given two existing slider IDs `x` and `y`, pass this edit to
`edit_model3d_character` or the QuickJS host.

```js
scene.model.editCharacter({ownerId, instanceId, assetRevision,
  edit:{kind:'face_board', rows:[{input:x, y}]}})
```

An empty list resets the layout. Neither command creates a helper or an
implicit connection.

The `face/modelFaceSource.ts` contract stores static v1 bindings and
normalized values per instance. It requires the exact decoded asset
revision, uses stable bone IDs and mesh-local morph indices, and excludes
native clip and IK rotation ownership collisions. Jaw and eyes apply
additive local quaternions over the sampled authored TRS. Eyes share
configured horizontal/vertical axes and signed degree limits. Morph
weights are absolute. Skinning consumes the morphed positions. Each
`ModelPose.sample` resets its pose before applying either the inspection
preview or the saved face through `face/applyModelFace.ts`. The pose owns
its mutable weights and poses. Shared glTF geometry remains immutable.

Portable projects retain source bindings. Raster and current-frame GLB
sample the authored pose. Web Player Scene reports this profile as
unsupported. Imported binding authoring is a native editor workflow.

### Pose keys and clip preview

Open an imported instance in **Animation → Pose / Face**. Change a joint
offset or mapped face value, then use **Set current pose keys** with a
clip selected. **Pose library** saves that control snapshot by name.
The same controls can be applied to the base pose when the document has
no clip. Joint quaternion channels travel as one key in the Dope Sheet.
The Curve Editor uses scalar face channels and the existing Euler tracks.
The model clip adapter samples private v3 keys before applying the joint
offset, face and 3D IK in the pose evaluator.

In **Motion**, choose a clip and open **Crossfade** to preview its overlap
with a second authored clip. The preview uses absolute milliseconds and
a shared authored fallback for missing channels. It does not modify the
source clips or add a transport to the serialized model.

### Pose Driver

Open **IK / Rig → Pose / Face → Pose Driver** for one imported instance.
Under **Angle measurement**, select a **Start bone**, its immediate child
as **End bone**, and a **Reference node** with a local **Reference direction**.
The measurement is the unsigned angle in degrees between the sampled bone
segment and this reference direction in world space. **Angle at pose 0**
and **Angle at pose 1** map distinct angles to the ends of the normalized
pose range. The defaults are 90° and 35°.

In **Teach Pose**, capture the **Current FK test pose** of one **Pose target**
or choose a named pose. A named pose can teach its entire bone selection.
**Teach pose sample** at a **Sample position** replaces only the taught
bones at that position. For a hand, teach the open pose at 0, the cup grip
at 0.5, and the closed pose at 1. At 62.5° the position is 0.5 with
the default angles. **Hold pose** mixes the measured position with
**Held pose position**. Set hold to 1 and the held position to 0.5 to
keep the cup grip as the arm rises to 90°.

Drive **Hold weight** and **Held pose position** in **Animation → Pose and
IK animation** or connect their numeric `hold` / `holdPosition` channels
through 3D Wire Parameters. An active Wire owns its target channel. **Measured
angle** and **Pose position** are readouts for the evaluated frame.
Changes use the 3D detail draft. **Apply & return** publishes one editor
Undo entry to the portable project.

[`modelPoseDriver.ts`](modelPoseDriver.ts) binds one v1 record to the
imported asset revision. The driver accepts up to 32 sample positions
and 64 driven bones. Each bone interpolates between its own taught local
quaternions. Invalid ownership or references fail validation. Sampling
an invalid direction preserves the evaluated base pose and clears the
readout. [`ModelPose`](../render/ModelPose.ts) applies the driver after
FK or IK sampling. An explicit FK test offset temporarily overrides the
driven output of that bone. Angles, readouts and preview offsets remain
derived.

Raster, current-pose GLB, and Character Package bake use this evaluator.
Current-pose GLB carries the sampled transform result. Verify numerical FK,
IK, hold and baked-frame parity in
[`applyModelPoseDriver.test.ts`](../render/applyModelPoseDriver.test.ts).
Character Package isolation keeps same-character Wire links. Disconnect
enabled incoming scene wires from outside the character before packaging.
MCP's `inspect_model3d_ik` returns the saved `poseDriver` source or null.
Use `get_model3d_character` with `driverAngle` in degrees to sample the response.
`edit_model3d_character` accepts the same tagged XYZW unit quaternions and
measurement as the Pose Driver editor. General post-IK Wire output,
portable rig parts, vehicle controls and live Web Player/runtime support
remain separate deliverables.

### Character Package v1

In **Animation → Motion**, open **Character Package** in the Inspector.
Export at 24, 30 or 60 samples/s to keep the original glTF, reachable
assets, editable source and baked clips in one local JSON file. Use
**Open Character Package** to verify a file and **Save editable 3D scene**
to extract a regular editable project. **Duplicate character** copies the
selected rig and its private keys in one draft edit.

`character/characterPackageIO.ts` provides the bounded portable writer and
reader. They own assets through scoped leases and share the decoded glTF
revision and inventory checks. The result pin belongs to the caller:

```ts
const pin = await acquireCharacterPackageFile(file)
try {
  const { baked, editable } = pin.value
  const frame = sampleBakedCharacter(baked, baked.clips[0].id, 250)
  // Borrow the exact original model asset and draw the isolated model with
  // frame as Model3DResource.draw's bakedFrame argument.
} finally {
  pin.release()
}
```

The baked layout is glTF node-local translation/rotation/scale, visibility
and mesh-local morph weights. The v1 envelope retains decoder
`chorono-local-trs-morph-v1` when there are no helpers. Otherwise require
`chorono-local-trs-morph-helpers-v2`. For each sample, append one [0,1]
scalar per ID in `baked.helperIds` order after **all** nodes. Store the
effective weight after Wire evaluation and jaw masking. Interpolate it
linearly on seek. Apply the original sparse displacement field once,
on a private copy of bind-space positions before skinning. A sampled frame
bypasses live clips, joint offsets, face drivers, IK and the jaw mask.
Re-bake after editing the source. A different decoder, asset revision,
ID order, stride or invalid value fails validation. Older readers cannot
replay v2. The 350,000-number and 32 MiB limits still apply. No per-frame
vertex buffers or new standalone SDK playback capability are implied. Placement belongs to the caller. Package buffers and
transport state stay outside editable source and Undo.

### Character performance and live 2D attachments

The Animation Mixer in the private clip editor stores a temporary ordered
list in the panel. `animation/modelMixer.ts` resolves absolute millisecond
seeks. The last active strip wins within its mask. A fade blends the lower
result into that strip, starting at its output start. In/out trim the
source, speed is a ratio and repeats count whole traversals. Exact repeat
boundaries start the next traversal except the final endpoint. Root
ownership by the scene omits model and instance translations. Use the clip
option when that motion belongs to the character. A mixdown creates an
independent active clip with ordinary linear keys, including the endpoint,
up to 6000 keys. Unkeyed channels remain unowned. Sampling may smooth a
discontinuity between consecutive keys. Use the same imported hierarchy
and explicitly rebind incompatible controls before mixing.

For example, inspect a named private clip in QuickJS, replacing the IDs
with ones returned by the connected Desktop. Send one host request per
script. Use a fresh source read for every edit.

```js
scene.model.animation({
  ownerId: "box",
  timeMs: 500,
  mix: { root: "clip", strips: [
    { clipId: "walk", startMs: 0, inMs: 0, outMs: 1000, speed: 1, repeats: 2, fadeMs: 0, curve: "linear" }
  ] }
})
```

Use `scene.model.editAnimation` with `edit.operation = "mixdown"`, a fresh
clipId, name, fps and the same mix. `dope_time` uses a selected list of
exact property paths. `note` and `remove_note` address clip markers by ID.
For native skin, `editRig` with `set_weights` applies one bone weight to
stable vertexIds atomically. `rig` with testBend previews positions without
saving the pose. Both use the ordinary skin evaluation and influence limits.

In IK / Rig, save one two-bone IK chain, then use **Foot contacts**.
`rig/footContacts.ts` samples non-overlapping [startMs,endMs) on the
content clock. The ground anchor is in model space. A prop anchor uses
the evaluated native prop transform. Coordinates and sole offset are in
local metres, before placement scale. Slide interpolates to destination,
releaseMs fades in the tail, and free or uncovered intervals use FK.
For **Keep foot orientation**, store `preserveOrientation:true` on the
contact. The default is false. For a supported two-bone chain, capture
the incoming world rotation before solving. After blending the hip and
knee, compute the tip's local quaternion as the inverse solved parent
world rotation times the captured tip world rotation. The contact release
already affects the parent. This compensates that change once. The
incoming FK orientation can change between frames. A tilting prop does
not determine the sole normal. The solver positions the ankle and does
not fit or collide the skinned shoe.

Nearly uniform imports may change link lengths after rotation. When the
contact residual exceeds the existing length-relative tolerance (1e-6
with 1e-8 absolute floor), solve once more with the measured lengths
before blending. Still reject shear and nonuniform transforms outside
the existing bounds. IK setup copies only missing chain poses from the
revision-matched inventory through `content/nodePose.ts`. Existing edits
are never replaced. Preview, guides and delivery use the evaluated model
for prop transforms and local time.

Use `set_model3d_ik` or `scene.model.setIk` with the verified revision
and the same contact record in `ik.contacts`. Inspect using
`inspect_model3d_ik`. This is a static cue option. The timeline samples
the cue interval and IK influence. It creates no independent FX, Wire,
state machine or Web Player channel.

Without a contact list the existing offset IK remains active. Plant IDs
are cues at startMs. Consumers can enumerate (previous,current] without
duplicating a paused contact. No sound asset or particle event is created.

In 2D, select an independent layer and choose **Follow 3D joint** in
Quick Appearance. A link stores an exact asset revision, instance, bone,
bone-local offset and original XY. Canvas projection uses the evaluated
model pose, active camera, box bounds and inverse parent transform.
**Pin to joint** (the default, `xyMode: "pin"`) suspends prior XY curves
without deleting keys. **Add XY as offset** (`xyMode: "offset"`) adds the
change from the original base in parent-local pixels.

**Keep position at playhead** captures the projected socket as the offset
origin at one composition time. **Keep original motion** captures the
socket path from zero through the endpoint at composition rate. For an
unlinked layer the displayed parent-local XY equals authored XY plus the
current projected socket translation minus its stored reference. The
translation already accounts for the follower anchor. Rebinding accounts
for the existing link at each sample. At fractional times the stored
projection is linearly interpolated, including the final short interval.
Outside the capture duration it holds the nearest endpoint. Original keys
and the reference are independent. Camera and pose edits affect the live
part only. Capture rejects clipped samples, rates outside 1–120 fps or
more than 1,800 intervals before changing the layer.

For the MCP and QuickJS character edit `kind:'attach'`, pass exactly one
of `keepTimeMs` (finite composition time in milliseconds) or
`keepMotion:true` for these modes. Omit both for the legacy modes. A client
cannot inject a raw reference array. Only a pinned socket defines the
depth for a linked 3D point light. The offset modes affect 2D only.
The binding is source data, not a new keyable property. Other animation stays
independent. With timeMs, get_model3d_character returns the follower's
sampled parent-local translation and visibility. Add the anchor to recover
the socket point when pinned. Off-frustum samples are hidden. A stale target requires
rebinding and stops strict delivery. Restore removes the link. Keep pose
and Bake XY reject conflicting XY keys and clipped samples. Bake emits
at most 1800 intervals and the endpoint on the chosen timeline. Bake
before replacing a live box with pre-rendered imagery. In Render, use
**Use cuts in 2D box** for a continuous sequence beginning at frame zero.
Shared cut frames belong to the incoming shot. The clock stays relative
to the layer start. Cuts never seek the character back to its first key.

Face bindings include optional viseme.AA, viseme.O and viseme.MBP morphs.
Old profiles can omit unmapped visemes. Capture a partial pose using a
mask of bound face roles. Neutral resets the static controls. Private keys
still override the base at playback. Bindings, links, contact ranges,
driver samples and mixer setup are authoring data, not numeric FX, Wire
or state-machine inputs. Existing keyed numeric controls, driver hold
and baked XY use the standard channel contracts. No new Web Player or
runtime support is declared. Live links and cuts require editor rendering.
A Character Package contains isolated editable source and sampled poses,
excluding the surrounding scene. Disconnect external wires and replace
moving prop contacts with ground anchors before packaging. Ground contacts
require identity instance placement because isolation resets placement. Use
`export_model3d_character` with write omitted for a bake and reopen check,
then write a new file explicitly. The broker transport limits bytes to
32 MiB. The native package workflow remains available for larger files.

## v0.6.4 · Imported skin, contacts and socket transfer

In **Rig → Skin**, select a skinned primitive, enter an inclusive source
vertex range, lock existing influences, choose one joint and set its weight.
Restore range removes the selected overrides, including locked rows.
The inspector shows the first vertex's effective weights. The primitive
ID and accessor indices are valid only for that GLB revision. No welding
or automatic transfer between nearby seams occurs. This is a range edit,
not an imported weight-paint brush. Native Skin painting is unchanged.

The material inventory lends a reader for each descriptor through a weak
map. `importedWeights.ts` records only changed source rows on the instance
(maximum 4096 edited vertices, four positive influences each). It reuses
`setNativeInfluence` and `scaleSkinInfluences`. For example a locked 0.25,
a requested 0.375 and one free joint give 0.25, 0.375 and 0.375.
An impossible lock budget fails the range as a unit. The admitted sum
tolerance is 1e-6. `ModelImportedSkinGeometry` owns regenerated attributes
and releases them with the pose. It copies rows to matching UV corners.
The original glTF inverse binds, topology, joint order and morph deltas
stay intact. This overlay does not require building a Loop FK topology.
See 3D handbook §§14–15 pp. 58–65 and modifier handbook p. 22 M36/M37.
The skin transform is still inverse(M(t)) J(t) inverse(J0) M0.

Foot contacts use [startMs,endMs) in the local clip. Optional engageMs
ramps linearly from FK. Release ramps back to FK. The two ramps must fit
without overlap. Zero onset preserves old files. Each plant owns one cue.
In **Follow 3D joint**, choose a landing joint on the same instance.
The flight follows both sampled sockets in world metres. For normalized
composition time t, u = t²(3−2t) and p = (1−u)A + uB + (0,4u(1−u)lift,0).
Projection and parent inversion follow interpolation. Pinned point-light
capture reads the same world position. Explicit capture bindings are
required for 3D emitters. The 2D sprite alone does not create a light.

All settings above are static source recipes under Undo, saved in portable
scene JSON. They do not add FX, Wire, Timeline or state-machine parameters.
Existing spatial channels, XY bake and current-frame raster remain available.
Web Player rejects edited skins. No new runtime, SDK or editable GLB
profile is advertised. A changed revision requires rebinding. See the
QA scripts in scripts/qa/v064-ada and the distributed skill for MCP usage.
