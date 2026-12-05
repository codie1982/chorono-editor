# Physics Scene Cloth

Select an existing Mesh2D layer, open **Physics → Cloth**, and choose **Add
Selected Mesh**. The setup preserves the authored mesh, texture, UVs and
current vertex pins. With a new pin selection it starts with the two upper
corners. Edit mode can select other stable pin IDs, and Cloth exposes top
corners, top edge, all corners, boundary and empty presets. An optional root
layer moves all pinned vertices by its Timeline anchor displacement from
the start of the bake. Individual pins retain their original offsets.

## Geometry and numerical model

`compilePhysicsClothBake` captures the authored mesh positions,
connectivity, pin IDs, selected Timeline, and shared Physics Scene
colliders and fields. The numerical state uses composition metres,
seconds and kilograms. An incident triangle contributes one third of
its area times the surface density to each vertex mass. Fixed pin
vertices have zero inverse mass. Distance compliance is in m/N.

The topology compiler uses logical quad perimeters for stretch, both
diagonals for shear and near-straight two-edge chords for bend. For
triangular regions, original triangle edges supply stretch and shared
edges supply opposing-vertex shear where a new connection exists. A
rendered 2×2 quad grid supplies nine vertices, 12 stretch distances,
eight shear distances and six bend distances under either renderer
diagonal. Coincident vertices remain separate across seams.

The fixed-step XPBD kernel uses
`α̃ = α/h²`, `Δλ = (−C − α̃λ) / (Σ wᵢ|∇ᵢC|² + α̃)`,
and `Δxᵢ = wᵢ∇ᵢCΔλ`. It uses the same static boxes, circles and
Ground, gravity, and wind as Rope. The collision radius is in local
pixels and scales with the mesh's static world frame. This model moves
vertices in the XY plane. Out-of-plane folds and self-collision require
their own geometry and solver profiles.

## Preview, bake and playback

The family worker owns the solver arrays and returns absolute
source-local XY samples in the original vertex order. Preview is
detached from the Mesh2D layer. A pin, world, timing or rest-geometry
change invalidates the candidate. Apply uses the shared CHMD2D01
deformation path and writes one binary asset binding in one history
step. The bitmap, UVs, indices and vertex IDs stay in the original
geometry. Clear removes the binding. Save, runtime export and the
Timeline play back through the mesh-deformation asset service.

Handbook v1.1 pp. 24–26 separates topology, appearance and planar
constraints. Pages 34–36 specify the distance solve and one-way
contacts. Pages 47–49 and 52–53 cover playback ownership and pin
verification. On a unit square with density 1 kg/m² and a top-left to
bottom-right diagonal, the four lumped masses sum to 1 kg, with
1/3 kg at the diagonal ends and 1/6 kg at the other corners.
With no pins, zero damping and no colliders, the vertical displacement
is `g h² n(n+1)/2` and every original edge length remains fixed.
Static or moving pin targets and scaled collision radii have separate
fixtures. The editor bounds runtime work, sample bytes and mesh
size before starting the worker.
