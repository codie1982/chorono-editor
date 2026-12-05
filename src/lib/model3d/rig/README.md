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

Select a native primitive, then use Animation → Skeleton → Add Skin.
Skeleton edits or adds joints in object-local metres and XYZ degrees.
Rebind to Rest captures inverse bind matrices and resets test deltas.
Weights edits the same stable source vertices across UV seams. Pose / Face
edits FK deltas and bind-space corrective targets, including a local-angle
driver. Commit rig records one native draft edit. Apply & return publishes
the draft to the owning project.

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

In Animation → Pose / Face → Face Rig, map Jaw bone and zero, one or two
eye bones, or choose a supported morph. For example, bind Smile left target
to the imported Smile index, move Smile left to 50% and select Save face rig.
Neutral resets the preview to zero. Cancel face preview restores the last
saved profile and Remove face rig removes the draft binding.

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
and mesh-local morph weights. A frame replaces authored node evaluations
before skinning. Live native clips, quaternion offsets, facial bindings
and IK are bypassed. Placement belongs to the caller. Package buffers and
transport state stay outside editable source and Undo.
