# Cloth in Physics Scene

Select an existing Mesh2D and choose **Physics → Cloth → Add Selected Mesh**.
Cloth keeps the mesh's topology, appearance and existing stable vertex pins.
A mesh with no authored pin selection starts with its top corners pinned.
**Pin preset → None** explicitly allows every vertex to move.

Use **Open Mesh Edit** to select custom vertices and choose **Pin selected
vertices** under Pins. A **Pin target** translates all pinned points by
an independent root layer's X and Y movement from the start of the
Physics Scene Timeline. With no target, the selected pins hold their
rest positions.

Set gravity, wind, static colliders and the time range in **Rigid → Edit
Source**. Cloth density is in kg/m², stretch, shear and bend compliance
are in m/N, and collision radius uses source-local pixels.

**Cloth Preview** draws the actual deformed triangles and pin positions
from the retained clip. **Apply Cloth Bake** binds the portable deformation
clip to the existing Mesh2D. The ordinary Timeline then plays it using the
original texture and UVs. **Clear Cloth Bake** removes the playback binding,
and **Remove Cloth Setup** leaves the mesh in the scene.

Cloth and Rope use the same workspace job hook, editor bake executor,
preview controls and managed CHMD2D01 asset publication. Their solver inputs
and editor commands remain separate.
