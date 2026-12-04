# Voronoi fracture foundation

This directory owns deterministic generation geometry, the portable FRACTURE2
bond-graph domain and the first FRACTURE3 precomputed parent→child hierarchy.
It does not own React controls, the Matter world, rendering or file I/O.

## Static geometry preparation and publication

`prepareFractureGeometry(scene, settings)` compiles one static 2D source into a
validated region generation. The source and all recorded rings, centers and
fragments use layer-local composition pixels. `fractureGeometrySourceInput`
checks the document for dependencies, then projects the layer, its ancestor
chain and the referenced texture identity into a transferable worker input.
The default minimum component area is 0.005 times the mean cell area. The
existing hierarchy budget admits up to 256 realized fragments, 4096 triangles
and 8 MiB of portable topology for the result.

`makeApplyFractureGeometryCmd(preview, settings)` checks the current source
fingerprint and settings. It keeps the original layer hidden and publishes
an adjacent source-aligned group with one authored Mesh2D per component.
The original draw placement and texture coordinates are preserved. Fragments
can be selected, transformed and modeled through their ordinary Mesh2D tools.
The immutable generation is stored under `physics.fractureGenerations` with
its geometry authoring provenance. The operation retains the Timeline and
existing rigid bake records. Undo restores the original scene state in one
command. The existing combined bake route continues to publish its own pose
and playback data.

The geometry profile accepts opaque solid-filled shapes and closed splines,
static Mesh2D and valid Image assets. Active outlines, geometry animation,
modifiers and incompatible appearance or hierarchy dependencies report an
explicit preparation diagnostic. Closed source holes are preserved by clipping
against source triangles. This follows Simulation and Deformation handbook
v1.1 pp. 24–26 for Voronoi proximity half-planes, connected pieces, material
coverage and source-triangle UV interpolation. A 240 × 90 px rectangle
fixture expects 21,600 px² across eight cells. An independent 300 × 200 px
image case verifies `u = x / 300` and `v = y / 200` for every realized point.
The generator reuses D3's equivalent cell boundary
`2(s_j − s_i) · x ≤ |s_j|² − |s_i|²`. The clipper interpolates the source's
UVs within each original triangle, equivalent to `u = Σ b_i u_i` with
`Σ b_i = 1`. The manifest retains realized UVs for static playback.

The isolated EditorPage fixture can be prepared with
`node scripts/perf/destruction-geometry.mjs /tmp/chorono-destruction-geometry`.
It runs the real worker, verifies repeatable paths and stale/cancel behavior,
applies the recorded topology with unchanged Timeline keys, and exercises
toolbar Undo/Redo plus the native Scene JSON download and import. A four-color
Image fixture checks one independent viewport pixel per swatch across Apply and
portable reopen.

## Entry points and data flow

1. `FractureSourceBoundaryCompiler.compile` converts a root closed shape,
   closed spline, convex Mesh2D or image rectangle through the canonical
   Mesh2D boundary generators/validator. It extracts one ordered boundary ring and rejects open,
   branching, disconnected, holed or concave topology with an authoring
   diagnostic. Image rectangles preserve their historical four-corner source.
2. `VoronoiFractureGenerator.generate` validates the compiled convex polygon,
   realizes deterministic seeds with the compiler-owned PRNG, obtains cells
   from pinned `d3-delaunay@6.0.4`, clips them to the actual source, rejects
   slivers by retrying the whole generation and returns `FractureGeneration`.
3. `FractureManifestValidator.validate` verifies stored geometry, derived
   area/centroid/bounds and provenance without regenerating D3 cells. Saved
   polygons are authoritative across future library versions.
4. `RigidBodyLayerCompiler` adapts the source layer and rectangle environment
   bodies independently of recipe orchestration. `FractureRigidRecipeCompiler`
   supplies the compiled rectangle or convex-polygon source collider, then
   adds centroid-relative convex fragment colliders and either a fixed-tick or
   explicit-collider impact event.
5. `RigidBodyBakeAdapter` runs the extended `MatterPhysicsBackend`. At the
   event tick the source body is removed, fragment bodies are added, and each
   receives source linear velocity plus the angular tangential component.
   Impact jobs first realize the exact qualifying contact into immutable recipe
   evidence; unresolved impact placeholders cannot compile tracks or commit.
6. `FractureAppearanceCompiler` keeps solid convex shape/spline sources as
   editable paths and converts image rectangles into fixed-topology Mesh2D
   fragments. `FractureMesh2DClipper` clips each validated source triangle and
   interpolates authored UVs into the fragment topology. Image UVs
   stay normalized in the complete source-rectangle space; every fragment
   carries the same texture asset, fit mode and `textureReferenceBounds`.
7. `FractureAppearanceQualityAnalyzer` measures exact-event source/fragment
   alignment, preserved area, shared boundaries and triangle count. It reports
   current mask scratch and the existing four-surface full-frame alternative
   without confusing later physical separation with an event seam.
8. `FractureExplosionImpulseResolver` computes deterministic one-shot radial,
   directional and spin velocity deltas in stable fragment order. This is
   optional artistic external energy, not contact force or a per-frame field.
9. `makeApplyVoronoiFractureBakeCmd` creates the appropriate fragment layers,
   normal transform/visibility tracks, topology persistence and ownership
   atomically. Undo restores the exact prior layer, timeline and physics
   envelopes.
10. `FractureSharedBoundaryAnalyzer` measures length, midpoint and an oriented
    normal without changing the FRACTURE1 adjacency manifest. The
    `FractureBondGraphCompiler` adds automatic/manual overrides, seeded policy
    materialization and a portable hash. `FractureClusterComponents` resolves
    canonical intact components after any deterministic bond set is removed.
11. `FractureGenerationHierarchyCompiler` validates stable parent-fragment
    lineage and admits realized depth/generation/fragment/triangle/portable-byte
    usage. `FractureRecursiveRecipeCompiler` adds ordered fixed-tick child body
    replacement events to the same canonical Matter recipe.

## Contracts

- Geometry is source-layer local pixels with +Y down. Polygons have no repeated
  closing vertex, are strictly convex and use positive shoelace area.
- Simulation is composition pixels with +Y down and clockwise degrees. Recipe
  gravity remains metres/s² and uses an explicit pixels-per-metre conversion.
- Timed fracture uses local simulation milliseconds and must equal an interior
  integer fixed-step tick. Impact fracture requires a positive relative-normal
  speed threshold and one or more explicit static colliders; the first
  qualifying contact supplies exact tick, time, collider, point, normal and
  measured speed evidence. Preview samples can use a lower FPS that divides
  the solver rate.
- Runtime Matter objects and dense pose samples never enter scene JSON. The
  project stores realized topology, recipe provenance and generated track
  ownership; normal tracks drive player/render/export without a solver.
- Compiler v2 accepts a 1–116 character ASCII generation prefix and emits
  `generation-fragment-N` scene layer ids plus `generation-seed-N` seed ids.
  This keeps every generated layer inside the portable scene id contract.
  Compiler v1 manifests remain readable as topology data, but their legacy
  colon-delimited fragment ids cannot be inserted into a current scene.
- V1 supports one closed, hole-free, strictly convex root shape, spline or
  fixed-topology Mesh2D, or a root image rectangle with positive persisted
  asset dimensions. Deformation-bound Mesh2D must first be baked into static
  geometry. It supports
  one generation, 2–100 convex fragments and static rectangle environment
  bodies. Solid fragments are paths; image fragments are bake-owned Mesh2D
  layers with full-source normalized UVs and the source
  `fill`/`contain`/`cover`/`none` fit semantics. Mesh2D fragments preserve
  source triangle UV interpolation and appearance metadata.
- Fracture sources must be fully opaque. Enabled effects, masks and motion blur
  are rejected before Preview instead of being silently discarded.
- Artistic explosion stores a source-local centre, a composition-space
  direction, radial/directional velocity, spin, bounded variation and an
  unsigned seed. It is applied once as fragments activate and the editor
  discloses it as added external energy.
- Concave/donut roots, bonded compound-body runtime, Canvas bond selection,
  per-bond Group/Split/Unbreakable policy, fixed-tick forced breaks and damage
  resets are supported. FRACTURE3 supports one precomputed convex child
  generation selected by root fragment index. The child event must be later
  than the timed root event; impact roots and bonded root clusters are rejected
  in this first recursive slice. Default admission is depth 3, 16 generations,
  256 fragments, 4096 triangles and 8 MiB portable topology, with lower
  per-request limits allowed.

## Lifecycle and ownership

Boundary compilation is stateless and allocates temporary topology only for
the call. The returned polygon, bounds and centroid are plain immutable source
data; no DOM, GPU or Matter handle is retained. Bake preparation owns its
runtime resources until commit, cancel or discard. Only the realized source
polygon, fragment manifest, recipe provenance and generated tracks enter the
portable scene. Dense poses and solver objects remain job-owned runtime data.

## Destruction workspace preview

In a paused Flat 2D viewport, open **Destruction** from the dock or the **Window**
menu. Select a source, set **Fragment count** and **Seed**, then click
**Preview**. Canvas shows a temporary color for each fragment, including the
outline of any hole. **Cancel** stops a running job or discards its result.
**Apply Fracture** publishes the editable fragments in one history operation.
Existing combined fracture records appear under **Legacy fracture bakes** in
Destruction. That section shows ownership and Canvas diagnostics and can
clear or replace an existing bake through the shared workspace controller.
Physics keeps the rigid workflow and the Particle panel link.

`useDestructionPreview` owns the current workspace draft and borrows
`editorBakeExecutor` through `BakeService`. The prepared source subset goes to
`fractureGeometry.worker.ts` through the cancellable `OneShotWorkerClient`.
`FractureGeometryWorkerClient` reserves bounded preview memory and transfers
ownership to the ready candidate. Cancel, invalidation, document replacement and
Apply release that reservation. A source or referenced asset edit, changes to
seed or count, a different playhead, or a different viewport mode invalidates
the candidate before publication. A transient geometry edit hides the overlay
while the edit transaction is open.

`DestructionViewportOverlay` sends source-local rings through
`createLayerWorldMatrixResolver` to composition pixels. Colors identify pieces
in the editor and preserve source material in the applied result. The
Simulation and Deformation handbook v1.1 pp. 24–26 specifies the region
geometry and UV transfer. Pages 40–41 inform job lifecycle and invalidation.
The overlay check independently projects a point using a nonzero anchor,
translation and scale, and verifies source preservation and ring rendering.

### Variable sizing and Point guides

In **Destruction → Distribution → Variable**, set the target size interval
in source-local pixels. **Fragment count** keeps the chosen site count.
**Target size** estimates the count from that interval and the source area.
Preview shows requested and admitted site counts, realized minimum, median
and maximum area-equivalent sizes, and any limits reached by the calculation.
**Uniform** retains the original source and seed behavior.

Choose **Add Point**, then click in the viewport to create and bind a
scene Point while keeping Destruction open. **Bind existing Point** links
one already in the scene. Bound points remain independent helpers.
**Unbind** keeps the Point in the scene and removes its influence from the
fracture draft. A guide's radius and center are in composition pixels.
Density controls the strength of the small-fragment influence and Falloff
controls its decay toward the edge. The viewport draws dashed influence
rings. Use the center and rim handles or the panel values to adjust them.
Moving a center commits one helper edit and Undo restores its previous
coordinates. Radius, density and falloff belong to the pending fracture
settings and reach scene source when the generation is applied.

Point placement shares the existing helper command and cancellation
lifecycle. A referenced Point move, binding or sizing edit invalidates the
exact candidate. Escape cancels an uncommitted placement or drag. Applying
stores the authored profile with the resulting generation. The rings and
handles are viewport feedback outside rendering and export.

The version 1 domain profile snapshots each bound Point's XY and the source's
anchored affine into the existing Destruction worker input. Guided sources
require static ancestor transforms so a circular composition-space influence
matches the displayed pose. The strongest radial influence
\(q=\mathrm{strength}\max(0,1-d/r)^{\mathrm{falloff}}\) supplies the target
size \(L=L_{max}-(L_{max}-L_{min})q\). Without Point guides two seeded smooth
noise axes supply the influence over the source bounds.

Candidates come from the shared filled-triangle area sampler and are accepted
with probability \((L_{floor}/L)^2\). A conservative floor comes from guide
distances to the transformed source bounds, or from the maxima at the smooth
noise cells' endpoints. The floor keeps the same relative density and avoids
wasted proposals when the authored minimum lies outside reachable influence.
Target size mode estimates
\(A\,\mathrm{mean}(1/L^2)\) with 1,024 independent seeded area probes, then
rounds and limits the site count to 2–100. Sampling preserves holes and uses
the existing source-pixel minimum seed separation. The 4,096-proposal limit
per site is explicit. Realized sizes are square roots of component areas.
The geometry budget and attainable area range have individual diagnostics.

Handbook v1.1 pp. 24–26 document the shared region bisector and UV transfer,
and pp. 47 and 52 document stale-result and output checks. The density field
above is the version 1 authoring policy. Independent examples for the
420×240 fixture give 28 sites at a fixed 60 px target and 7 at 120 px.
With two radius-100 Points and targets 12–50 px, each near-center median
cell area is under 70% of the exterior median, while total area remains
100,800 px². The legacy Uniform fixture preserves its original seed values.

### Open Spline cut

An open Spline cut is a zero-width constraint in source-local pixels. Its
sampled polyline and every authored source triangle edge form a planar
straight-line graph. The cut is split at each source edge contact with a
shared position on both sides. The pinned constrained Delaunay backend
triangulates all finite cells. Each cell's interior selects its original
material triangle, and the area per source triangle is verified before
publication. Neighboring cells connect across shared edges except where
the actual guide crosses them. No thickness or area is subtracted.

UVs use the original source triangles as interpolation domains, preserving
discontinuous seams. Handbook v1.1 p. 25 gives the transfer
\(\mathbf u=b_1\mathbf u_1+b_2\mathbf u_2+b_3\mathbf u_3\) with
\(b_1+b_2+b_3=1\). Pages 24–26 describe the shared region and appearance
contracts. Open-line constraints are a separate topology operation from
the handbook's Voronoi bisector. Pages 47 and 52 cover source and output
acceptance. The guide remains separate from material and renderer data.

An unclosed cut ending inside the material, an outline overlap or an
unsplit tangent reports a reason. A cut reaching a hole may still leave
the material connected. A 120×80 rectangle with a vertical cut at x=60
produces two 4,800 px² regions with centroids (30, 40) and (90, 40).
Focused checks cover a fractional oblique cut, an internal mesh diagonal, a
holed region, and both original UV values at a cut on a discontinuous seam.
The arrangement admits up to 1,024 sampled path points and the existing
4,096 material triangle budget. Contact identity uses a 1e-8 local-pixel
weld resolution. Unresolved finite constraints and area loss abort the cut.

### Spline guide controls

Select an existing open contour in **Destruction → Spline guide**, or choose
**Draw Guide** and place points in the viewport. Enter or **Finish Guide**
commits one open Spline in the editor's normal history. Escape or
**Cancel Drawing** discards the draft. The new Spline starts hidden in the
scene and appears as a dashed diagnostic guide. The fracture source and
Destruction panel remain selected. Scene Explorer still owns the Spline, so
its points can be edited through the ordinary visibility and Edit tools.

**Density Guide** uses the local start/end sizes along the spline's arc,
within a composition-pixel influence width. Reverse direction exchanges the
start and end of the size profile. **Cut** uses the physically separating
path and keeps the Density Guide settings available for when the mode is
switched back. An open line that ends inside the material receives a Preview diagnostic
when it does not separate the region. **Noise** introduces a seeded deviation
using the existing spline Noise procedure, with amplitude in composition
pixels and frequency per 100 composition pixels. The ready overlay uses the
same sampled line as its fracture job.

The path samples transformed composition coordinates with a 0.25 px Bézier
tolerance. The seed field projects each point onto the nearest sampled segment.
At arc fraction `t`, the local target side interpolates between its start
and end values. A point at distance `d` from the line mixes this target
into the background by `(1 - d / width)²` inside the influence width.
With targets 10 and 30 px, a 50 px background, and a 50 px width, a sample
25 px away at the arc midpoint has target 42.5 px. Portable Cut manifests
store exactly one triangle-interior representative for each connected piece
and retain the common region, UV, adjacency and ownership validation.

## Destruction patterns

Choose a source and a **Pattern** in Destruction, then use **Preview** to
inspect the geometry and **Apply Fracture** to keep the result. The panel
keeps each pattern's settings while you try others. Return to **Voronoi**
to use its own seed, size distribution, Point guides or Spline guide.

| Pattern | Controls |
| --- | --- |
| Grid | Columns, rows and angle |
| Brick | Columns, rows and angle, with alternate rows staggered |
| Angled | Number of parallel bands and their angle |
| Wood | Cell count, grain stretch, angle and seed |
| Glass | Spoke count and angle, with the source center or a Point |

Angles are measured in source-local degrees. Grid and Brick allow 2–100
candidate cells, including the extra partial bricks at staggered row ends.
For example, Grid with four columns and two rows on an unrotated 120 × 80 px
rectangle gives eight 1,200 px² fragments. In Glass, pick an existing Point
or use **Add Position** and click inside the source. That creates an
ordinary viewport Point in one Undo step and binds it to the Glass draft.

All five patterns enumerate convex cells in source-local pixels and use the
same triangle clipper, seam-preserving UV transfer and portable region
manifest as the other Destruction routes. The convex cells tile the source
before clipping. Empty cells have no representative. If one cell contains
disconnected material, its resulting pieces share the same cell identity.
The total area must agree with the source within \(\max(10^{-5},10^{-7}A)\)
square pixels. The existing fragment and triangle budgets still apply.

Brick shifts alternate rows by half a cell and clips the two end blocks.
Angled uses the visible cut direction as its angle. Wood samples seeded
sites inside source faces and divides grain-axis distance by the stretch.
The half-plane bisectors from handbook v1.1 pp. 24–25 are evaluated in that
metric and transformed back to local pixels. Glass reuses the same outer
vertices between neighbors. For equal angular steps and \(n\) spokes,
the farthest source-corner distance \(D\) determines the outer bound
\(R>D/\cos(\pi/n)\). This keeps the outer chords beyond the source.
Handbook p. 25 supplies original-face barycentric UV transfer, and pp. 47
and 52 supply the existing preview, apply and output separation.

On the 120 × 80 fixture, Brick gives seven 1,200 px² blocks and two
600 px² half-blocks. Angled at 45° divides it through (20, 0) and (100, 80).
Glass with four spokes at (25, 20) gives areas 500, 1,500, 1,900 and
5,700 px². The Wood check independently compares the metric distance to
the two sites at the common boundary, including the minimum two-site case.

## Fracture an applied fragment

In Destruction, select the fragment in the viewport or Scene Explorer.
Its source field shows the fragment's generation and parent. A plain
viewport click picks the visible fragment while Destruction is open,
including when **Fragment Colors** is off. Selecting a containing group
limits the source list to its available fragment descendants.

Choose the next pattern and use **Preview → Apply Fracture** again.
Apply replaces the selected fragment's visible geometry with a child
group while keeping its siblings and their Timeline tracks. The original
fragment remains part of the lineage, and one Undo restores it.

The child saves its immediate parent generation and fragment IDs in
`geometryAuthoring.lineage`. Portable scene import validates their owning
generation, order, depth and unique child assignment. Legacy solver topology
keeps its existing ownership. Each static family, including its hidden
ancestors, is limited to depth 3 after the root, 16 generations, 256 realized
fragments, 4,096 render triangles and 8 MiB of canonical UTF-8 topology. The
worker receives only the prior usage and a family fingerprint. Apply checks
the live family again before publishing geometry.

This follows handbook v1.1 pp. 24–26 for the independent source-local
geometry of each stage, pp. 40–41 for bounded data ownership, and pp. 47 and
52 for atomic authoring publication and portable validation. On a 120 × 80
source, the first two-cell grid has two 4,800 px² pieces. Dividing one at its
midpoint gives two 2,400 px² children, which conserve that parent's area.
The other piece and its authored animation retain their layer and key IDs.

Uniform generation keeps the D3 cell path for valid convex shells. When
shell validation rejects numerically nonconvex D3 output, the same seeded
attempt reconstructs all cells with the Wood generator's exact metric
half-planes, evaluated in source-local Euclidean space. This preserves
a common bisector for adjacent parts. The default 160 × 80 rounded rectangle
with two sites and seed 1 verifies shared squared-distance equality and
coverage against the original tessellated ring.

## Mask Map authoring

Select **Mask Map** in Destruction and choose a registered image, including
a published Texture Edit image. White marks crack lines and black marks
the material. **Threshold** controls which visible tones form cracks.
**Gap tolerance** is measured in the original image pixels and can join
nearby crack ends. Images must fit within 1,024 × 1,024 pixels.

Mask placement stretches over the selected source bounds by default.
Offsets use source-local pixels. Scale, rotation and flips use the same
centered placement as Mesh2D textures. Placement affects the crack pattern
while the fragment appearance retains the original source UVs.

**Preview** shows the traced cracks and the resulting pieces. Publishing a
new revision of the mask invalidates its existing preview. **Apply Fracture**
publishes the resulting geometry and the image reference. Decoded pixels
and the viewport overlay remain outside the scene.

## Animate an applied fracture

Open **Destruction → Fracture Physics** after applying fracture geometry.
Select a complete fragment group, then open **Physics Scene** to configure
the scene's bodies, forces, timing and target Timeline. A group with a
fragment replaced by another fracture can use its complete child group.

**Time** is measured from the simulation start and snaps to a solver step.
**Impact** measures closing speed at contact in composition pixels per
second. Only selected Dynamic and Kinematic bodies can trigger the break.
**Wait for trigger** holds the assembled geometry until the event. An
impact below the threshold leaves the assembled geometry in place.

**Explosion** adds a radial impulse in N·s. Its center and radius use
composition pixels. **Bonds** connect adjacent fragments and allow clusters
to separate when contact impulse or accumulated damage reaches the
configured threshold.

**Physics Preview** computes and displays a scrubbable result. **Apply Bake**
publishes the motion and playback to the Physics Scene's Timeline.
**Inspect Bake** can re-bake or clear that output and show selected Canvas
diagnostics. Clearing the bake retains the original fragment geometry.

## Editor-only Canvas diagnostics

In the paused Flat 2D viewport, choose **View options → Fragment Colors** to
tint applied parts. **Fragment Topology** independently shows their current
Mesh2D triangles. Both options start off and are scoped to the viewport.
With colors on, clicking a fragment's visible mesh body selects that exact
layer in the scene tree. The regular topmost geometry hit still decides which
object was clicked. A hole has no mesh hit, and a covering object keeps its
own selection behavior. The selected fragment has its own two-tone boundary;
fragments also retain their generated names and ids in the scene tree.

The applied SVG projects current Mesh2D rings from the displayed pose in
composition pixels. Even-odd filling preserves holes. Stable colors follow
the portable generation and fragment ids. Legacy cluster colors derive from
the active connected component of the same bake record. The color,
topology, collider and bond displays can be controlled independently.
These view operations leave UVs, materials, history and exported pixels intact.
The render check projects an independent ring with corners at (3, 3) and
(7, 7), verifies it stays in the outer ring's even-odd path, and compares the
topology-only and selected states. Handbook v1.1 pp. 24–26 describe geometry
and payload transfer. Pages 40–41 describe diagnostic ownership.

`FractureOverlayGeometryResolver` is the geometry boundary for
**Legacy fracture bakes → Canvas diagnostics → Show on Canvas**. It consumes the source scene, current
timeline time, evaluated transform overrides and one owned fracture bake
record. Before the fracture event it resolves the source transform; at and
after the event it resolves the generated fragment transforms. All returned
polygons and points are in composition/world pixels.

The resolver reuses `createLayerWorldMatrixResolver` instead of duplicating
parent-transform evaluation. It returns fragment cells, current straight-path
or fracture-Mesh2D render boundaries, actual compiled dynamic/static colliders,
fragment centroids and a diagnostic convex triangle fan. Convex collider
vertices are converted from centre-relative composition pixels back through
the current layer matrix without applying the authored uniform scale twice.
That fan is only a topology inspection aid: image
fragments have their own validated Mesh2D topology and UV layout, and neither
renderer nor exporter consumes the diagnostic fan.

`FractureRenderColliderAnalyzer` compares the current visible boundaries with
the active compiled colliders in the same evaluated frame. Its symmetric
vertex-to-edge distance supports different boundary tessellations, reports
maximum/mean composition-pixel delta and emits at most 64 editor-only connector
lines. `analyzeCommittedEvent` uses the canonical frame evaluator at the exact
atomic source→fragment tick. Unsupported curved/legacy appearance returns an
explicit unavailable result rather than a guessed alignment. The Inspector and
MCP `inspect_physics_bake` response consume this one domain report.

Diagnostics are derived view state. They are not written to scene JSON,
history, portable files or exporter payloads. Missing or legacy ownership data
returns no overlay instead of guessing an approximate association. `SceneCanvas`
hides the overlay while playback is running, and the raster/runtime/export
render boundaries never consume it. This keeps editor diagnostics from leaking
into preview or final output.

## Minimal use

```ts
const boundary = new FractureSourceBoundaryCompiler().compile(scene, sourceLayer)
const generation = new VoronoiFractureGenerator().generate({
  generationId: 'panel-generation-v1',
  sourceOwnerId: 'panel',
  sourcePolygon: boundary.polygon,
  fragmentCount: 16,
  seed: 42,
})

const recipe = new FractureRigidRecipeCompiler().compile(scene, {
  generation,
  timelineId: 'main',
  startTimeMs: 0,
  durationMs: 3000,
  fractureTimeMs: 1000,
  sourceBody,
  staticBodies: [floorBody],
})
```

For contact-driven fracture, omit `fractureTimeMs` and provide an explicit
trigger. Optional explosion values are velocities because the resolver adds
one activation delta rather than integrating an ongoing force:

```ts
const impactRecipe = new FractureRigidRecipeCompiler().compile(scene, {
  generation,
  timelineId: 'main',
  startTimeMs: 0,
  durationMs: 3000,
  fractureTrigger: {
    kind: 'impact',
    minimumRelativeNormalSpeedPxPerSecond: 120,
    colliderLayerIds: ['floor'],
  },
  explosion: {
    centerLocalOffsetPx: { x: 0, y: 0 },
    radialVelocityPxPerSecond: 180,
    directionDeg: -90,
    directionalVelocityPxPerSecond: 20,
    spinVelocityDegPerSecond: 180,
    variation: 0.15,
    seed: 20261121,
  },
  sourceBody,
  staticBodies: [floorBody],
})
```

Prepare `recipe` through `RigidBodyBakeAdapter`, preview the returned clip, and
publish only through `makeApplyVoronoiFractureBakeCmd`. Release discarded bake
previews so their managed resource reservation is returned.

### Mask Map geometry authoring

Choose **Destruction → Fracture pattern → Mask Map**, then select an imported
image or the flattened preview asset published by Texture Edit. The raster
must fit within 1,024 × 1,024 image pixels. Preview borrows the managed image,
reads original sRGB RGBA8, and releases the decode and scratch surface before
the existing fracture worker takes its detached copy. The job releases the
readback on completion, failure, or cancellation.

`FractureMaskTrace` thresholds alpha-weighted sRGB luma
`a × (0.2126R + 0.7152G + 0.0722B)` with channels normalized to 0–1. The
centerline uses topology-preserving thinning, with symmetric axis-aligned
strokes recentered within their original run. Shared branch points remain
shared. Open ends supported by white all the way to the raster edge extend
to that edge. Gap tolerance is measured in original image pixels between
texel supports and only matches unobstructed, mutually facing ends. A closed
loop can separate a piece. An isolated or dangling crack only separates
material when a complete path disconnects it.

`FractureMaskMap` uses the shared Mesh2D UV placement matrix with the
selected source's local bounds. Offset uses local pixels. Scale and flips
are applied about the mask midpoint, with clockwise rotation in degrees.
This mask projection determines the cut, while appearance keeps UVs from
the original triangles. It does not remove the thickness of a white stroke.
The existing Cut graph triangulates the network with all original triangle
and seam constraints. Each new UV is the source-face interpolation
`b₁u₁ + b₂u₂ + b₃u₃` with `b₁ + b₂ + b₃ = 1`. Coverage tolerance is
`max(1e-8, 1e-7 × area)` in local px². The shared 1,024-point graph and
4,096-triangle budget still apply, with at most 100 connected pieces.

The viewport shows the extracted paths in composition pixels. Apply
publishes the exact geometry as one editable group using the shared
history command. The portable record includes the mask asset ID, captured
link and recipe revision, threshold, gap tolerance, and placement. Raster
and overlay data stay transient. Updating the linked mask or publishing a
Texture Edit update invalidates pending geometry. The saved applied geometry
remains valid across reopening or mask relinking. A new preview uses the
link available in that document session.

The handbook v1.1 pp. 24–26 covers constraints, barycentric UV and area
acceptance. Pages 40–41 and 47–48 cover ownership, stale data, and atomic
publication. The original raster thinning rules are described by
[Zhang and Suen](https://dl.acm.org/doi/10.1145/357994.358023). The independent
100 × 40 plate has a crack at x=50 px, so both pieces are 2,000 px². A white
stroke spanning several texels keeps those same areas, and a 20 × 10 hole
centered on the crack leaves two 1,900 px² pieces.

### Physics on applied geometry

After **Apply Fracture**, choose **Destruction → Fracture Physics** and select
the applied group. Timing, moving body membership, and Ground, Collider,
Gravity and Wind helpers come from the authored **Physics Scene**. The Time
trigger uses one local fixed tick. Impact checks the exact pre-solve normal
closing speed of the chosen Dynamic or Kinematic bodies. **Hold until
trigger** keeps the assembled wall in place. When no contact passes the
threshold, the result records a missed impact and remains playable.

`compileAppliedFractureBake` reads the existing fragment and topology IDs.
The original triangulation forms a transient whole-source proxy. Matter
places compound triangle parts at their own local centroids. An eligible
impact releases the pin before the native contact solve and transfers the
resolved linear and angular momenta at the replacement boundary. Bonds use
the existing shared-boundary graph. The initial solved collision transfer
can load the graph on the exact impact tick. **Explosion** measures distance
from the composition-space center. For radius `R`, exponent `p`, and peak
impulse `J₀` in N·s, `J = J₀ max(0, 1−d/R)^p` and `Δv = J/m`.
The solver converts m/s to composition px/s with Physics Scene scale.
At and beyond the radius, the external impulse is zero. An intact cluster
receives the sum of its fragment impulses and torques.

**Preview Physics** retains a transient clip. **Apply Bake** writes ordinary
X, Y and rotation tracks for existing pieces and Dynamic peers. Grouped
fragment keys use the captured group inverse; the hidden intact proxy owns
no keys. A held fragment's previous key holds until the exact post-contact
sample. Save, runtime export, and backward scrubbing use these ordinary
tracks. Clear or Replace removes only the bake's keys and Timeline
membership. The material, layer IDs and applied topology remain
author-owned. The legacy combined Voronoi recipe keeps its existing
geometry creation and artistic velocity profile.

Handbook v1.1 pp. 24–26 specifies source geometry, bond loads and SI
impulses. Pages 33–34 cover contact kinematics and momentum. Pages 40–41,
47 and 52 define sampling and lifecycle acceptance. In an independent
fixture with a 100 px/m world, a 2 N·s impulse changes 1 kg and 2 kg masses
by 200 and 100 px/s. A 2× rotated fracture group converts 200 world px/s
to 100 local px/s. A static 40 px tube with a retained hole uses the same
union of exactly positioned source triangles for contact.

This profile requires a complete generation and an unanimated,
positive-uniform group and parent chain. A complete F6 child group may be
simulated independently. A parent whose fragments have been replaced by
a child has to be restored or selected through its complete child group.
