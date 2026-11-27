# Boxed 3D demo

`chorono-robot.glb` is an original static sample for Chorono's first 3D slice.
No external textures, companion files, cameras, rig or animation clips are needed.
Named head, body, arms and legs demonstrate imported parent/child hierarchy,
shared geometry, normals, PBR colors and binary buffer loading. Source axis is
Y-up; the face points toward +Z. The model is approximately 3.7 units tall;
Chorono adds its ordinary normalized presentation wrapper at import time.

1. Layers → Add → **3D Objects** → **Import GLB / glTF**.
2. Select this file. The imported box has independent 2D Width / Height.
3. With **3D camera** off in the viewport control strip, use the box's eight handles in Select mode, or
   edit Properties → **2D Model Box · px**. This changes framing/aspect, not mesh
   topology or the saved internal model pose. Undo restores the previous box.
4. Turn **3D camera** on for Orbit / Pan / Dolly. This edits the saved output
   camera; authored camera keys/bindings are protected from direct mouse edits.

Regenerate from the repository root with
`node scripts/model3d/create-demo-robot.mjs`. It uses the installed Three.js
primitive builders and GLTFExporter, with no network or third-party asset.
The sample and generator follow this repository's MIT license.

For an interactive browser demo with a radar model and directional controls,
see [Kıyı radarı](coastal-turntable/README.md).

## Door material study

[chorono-door-material-study.glb](chorono-door-material-study.glb) contains
two selectable doors using the same three-primitive mesh and the same three
named glTF materials. The terracotta paint, metallic handle and transmissive
window use separate material slots. The approximately 2.05 m model faces +Z
and uses Y-up. It is an original sample with no external images.

1. In **3D Modeling**, select **Open GLB / glTF** and open the sample.
2. Select **Door A** and choose **Edit material** in the Inspector.
3. Select **Terracotta paint** in **Material Slots**. Expand **2 parts use
   this material** and select the other door. In a compact window open the
   **Material Slots** tab to reach the same list.
4. In **Material Graph**, select **Base Material** and change **Base color**.
   The two doors in this model instance share the edit. The handle and glass
   retain their own colors. Choose **Apply & return** to keep the edit.
5. On **Door B**, select the paint slot and choose **Make Unique**. Change
   its **Base color** to blue. Door A keeps the shared terracotta surface.
   **Existing material** can bind Door B back to the original paint.

Regenerate with `node scripts/model3d/create-material-study.mjs` from the
repository root. The sample and generator follow the repository's MIT license.
[Material workflow](../../src/lib/model3d/material/WORKFLOW.md)
