# Animation skeleton and pose tools

Animation uses the joint hierarchy and morph targets inventoried from the
imported glTF revision. In **Skeleton**, inspect joints and edit Wire Parameters.
In **Pose / Face**, select a joint to test it in the Inspector. Motion Rig
applies a local XYZ rotation offset in degrees. **Motion** opens the clip editor.
Face Rig sets the weights of named morph targets on a supported mesh.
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


In Weights, enable **Weight Paint** and paint visible source vertices.
A stroke uses the largest swept falloff once per vertex from the starting
weights. Smooth blends connected neighbors from the same snapshot.
Release records one draft Undo step and Escape cancels the stroke. Use the
vertex selector and exact weight input as a keyboard alternative. **Lock
active bone** persists that influence's protection in portable source.
Set weights and the brush share scalar normalization. The depth-tested
guide and brush cursor are inspection-only.
