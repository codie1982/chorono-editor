# Modifier execution

The shared abstraction is `Modifier<TValue, TContext, TDescriptor>`, not a
geometry base class. `Modifier`, `ModifierRegistry`, `ModifierStack` and their
portable records have no scene, spline, mesh, React, renderer or filesystem
imports. The geometry adapter supplies those domain contracts separately.

## Ownership and execution

- `Modifier.ts`: one immutable runtime operation. Owns a detached, deeply frozen
  settings record; validates its settings and implements `evaluate`. Public
  `execute(input, context)` skips disabled operations. Algorithms borrow input,
  return new data and must not mutate the input or allocate platform resources.
- `ModifierRegistry.ts`: composition-owned factories, descriptors and defaults.
  Type identifiers are unique. Registration order is chooser order. Categories
  are general strings; geometry registrations use `spline` and `mesh`.
- `ModifierStack.ts`: owns a detached source and an ordered list of immutable
  instances. `execute(context, stopBefore?)` starts from that source every time,
  runs active instances in order, validates intermediate values through an
  injected domain policy, and returns only the final successful value. Errors
  identify the responsible instance. It writes no object and retains no result.
  `toRecord()` returns portable data, never runtime instances.
- `GeometryStackEvaluator.ts`: geometry admission adapter for the general stack.
  Validates shape/Spline/Mesh kinds, topology and budgets. Wrong conversion order
  fails; disabling an operation preserves its input representation. A new Mesh
  strategy can change connectivity if it returns valid Mesh data within budgets.
- `builtins.ts`: registers concrete classes. Each class owns its descriptor,
  defaults, setting validation and algorithm. Neither the runner nor the form
  switches on concrete operation names. Conversion entries are non-addable and
  remain in the viewport Convert menu.
- `ModifierStackService.ts`: Layer adapter. Captures original geometry once,
  migrates legacy conversion-v1 on explicit edits, executes the stack and returns
  one final Layer retaining ID, placement, paint and lifetime. The command layer
  commits that result once after complete success; Undo restores the exact source.
- `mesh/MeshTransformModifier.ts`: Edit Mesh applies a bounded positive-scale
  local affine to positions, preserving layer TRS/origin, UVs, topology and IDs.
  An Edit session owns one stable stage ID shared by drags and arrow nudges.
  Each movement composes AFTER existing settings and keeps its own Undo/Redo.
  Point/Edge edits optionally persist `vertexEdits: { topologyHash, offsets }`
  after the affine, using stable IDs and local-pixel deltas. Whole-object edits
  transform these deltas as vectors; partial edits accumulate selected IDs only.
  Stale connectivity or collapsed/reversed faces refuse atomically. See
  [Spline/Mesh Edit and paint contracts](../../../docs/tr/spline-edit-and-paint.md).
  Entry reuses an enabled tail Edit Mesh; otherwise the first movement appends
  one. Non-tail/disabled stage updates and compositions requiring shear refuse
  atomically. Numeric settings use the same ordered Execute pipeline. Clip/pin/fracture ownership rules remain
  enforced by the Mesh adapter; bake/remove incompatible ownership first.
- `mesh/MeshUVMapModifier.ts`: planar UV Map maps a unit texture rectangle
  through the inverse of its local-pixel offset, positive scale, clockwise
  rotation and U/V flips about a normalized pivot. Evaluation changes indexed
  UVs and records their rest-local bounds. Layer placement, position arrays,
  connectivity, IDs, pin and deformation rest identity remain independent.
  Add UV Map to a mesh and click Edit UV or press T in Flat view. The checker
  provides a live reference until an image is assigned. The same evaluated UVs
  feed the assigned image in Canvas, GPU and supported exports. Legacy texture
  placement stays serialized and composes during image sampling. UVs outside
  the source rectangle are sampled with the existing transparent cutoff.
  This follows the independent UV attribute and inverse affine technique in
  the 2D Spline and Mesh topology handbook (§8.7, p. 19 and §11.5, p. 27).
- `editor/modifiers/commands.ts`: add, settings, execute, enable, move, remove,
  source rebuild and bake. `makeExecuteModifierStackCmd(scene, id, patches)`
  stages all supplied settings, executes the entire stack, and returns one CAS
  command. Stale source or any invalid step leaves scene/history untouched.

Representation entry delegates to `paint/geometryConversionPaint.ts`: Spline
conversion disables fill and admits a visible contour; Mesh conversion restores
remembered paint (or uses stroke color). `ShapeFill.disabledType` retains the last
active mode alongside inactive payloads. Same-kind Execute and viewport projection
preserve explicit paint edits. Appearance stays outside the generic modifier base.

## Minimal general example

This example intentionally uses numbers, showing that the base is not tied to
geometry. The concrete Mesh Smooth and Subdivision algorithms use the same classes
with `ModifierGeometry` and `GeometryModifierDescriptor` instead.

```ts
import { Modifier, ModifierRegistry, ModifierStack } from '@/lib/modifiers'
import type { ModifierDescriptor } from '@/lib/modifiers'

class Gain extends Modifier<number, void> {
  static readonly descriptor: ModifierDescriptor = {
    type: 'gain', label: 'Gain', category: 'signal', addable: true,
    fields: [{ key: 'factor', label: 'Factor', kind: 'number' }],
  }
  readonly descriptor = Gain.descriptor
  validate() {
    if (typeof this.settings.factor !== 'number' || !Number.isFinite(this.settings.factor))
      throw new Error('A finite factor is required.')
  }
  protected evaluate(value: number) { return value * Number(this.settings.factor) }
}
const registry = new ModifierRegistry<number, void>().register({
  descriptor: Gain.descriptor, create: record => new Gain(record),
  defaults: () => ({ factor: 2 }),
})
const pending = new ModifierStack({ version: 1, source: 10,
  modifiers: [registry.newRecord('gain', 'gain-1', 10)],
}, registry, { validateValue(value) {
  if (!Number.isFinite(value)) throw new Error('Invalid result.')
} })
const result = pending.execute() // 20; commit only after successful execution
```

Production classes currently registered: Convert Spline, Convert 2D Mesh,
Offset, Outline, Chamfer, Fillet, Smooth, Subdivision, Deformation Clip, Offset
Path, Round Corners, Path Simplify, Path Smoothing, Path Resample, Zig Zag, Noise,
Pucker & Bloat and the same-spline Repeater.
Subdivision defaults to constrained Delaunay and separately offers Grid/Karelaj;
it does not use midpoint 1→4 triangle splitting.
[Mesh modeling algorithms and limits](../../geometry/mesh2d/modeling/README.md). `MeshExtension.test.ts`
registers a test-only grid detail strategy using the existing grid generator,
verifying that new connectivity works without changing runner or panel.

The four Spline modeling classes (Offset, Outline, Chamfer, Fillet) are now
compatibility-only UI entries (`descriptor.legacySplineTool`). Old records and
programmatic callers retain their contracts and evaluator. Native spline Edit
tools still commit source geometry with Apply. Modern static Spline choices use
distinct `offsetPath`, `roundCorners`, `pathSimplify`, `pathSmoothing` type IDs.
The Phase 1 continuation adds `pathResample`, `zigZag`, `puckerBloat` and
`splineRepeater` through the same registry/command pipeline. Arc-length tables,
polyline construction, radial coordinate mapping and RepeaterResolver placement
are owned by `spline/modeling/parametric`; no time/cache runner is introduced.
See [Phase 1 delivery](../../../docs/tr/spline-phase1-modifiers.md) for precise
units, algorithms, defaults and limits.
Offset Path shares the offset adapter but preserves Object identity; Round
Corners shares Fillet validation/solver/splice. Its modern domain adapter targets
Corner/Bézier Corner points and replaces existing straight-flanked circular
corner radii absolutely; Smooth/Bézier points are not implicit targets.
Legacy Fillet/Chamfer retain their old target policy. Simplify/Smoothing share native pure
Object algorithms. [Contracts, defaults and limits](../../../docs/tr/spline-static-modifiers.md).

Modern `SplineModifier` operations apply the native locked-point/handle record
guard before publishing output. Compatibility descriptors retain their previous
lock behavior; no old recipe is silently changed by the new adapters.

The combined Edit panel uses descriptor fields to filter the add menu in
Point, Edge and Object mode. `prepareAddModifier(scene, id, 'zigZag',
{ mode: 'edge', segmentIds: [edgeId] })` captures exact stage-input edges.
Zig Zag and Noise sample those edges in local arc-length units, pin connected
endpoints and preserve every unselected segment, including its Bézier
controls. Edge target identity records connectivity only for the selected IDs.
Editing unrelated edges retains the recipe. Resetting or reordering an upstream
stage that replaces a targeted edge requires reselecting that edge.

Zig Zag has amplitude and maximum peak spacing in local pixels, plus a
0–100% randomness amount and a 31-bit seed. Older settings default to uniform
peaks and seed 1. Noise (`splineNoise`) uses seeded smooth value noise across
distance along the curve, sampled at one quarter of its scale in local pixels.
Object scope can independently preserve sharp corners and open endpoints.
Zero amplitude preserves inputs, with final lock, topology and polyline
budgets shared across authoring, preview and export.

## Data, units and compatibility

`Layer.modifierStack` v1 stores `{ source, modifiers }`. Editable modern
Spline layers keep the authored input in their ordinary `spline` field.
Existing v1 sessions with a derived spline snapshot recover the original
editable source when the editor opens them. Rendering recomputes from the
canonical recipe. An instance ID
is layer-local, stable across save/undo/clone; classes never enter scene JSON.
Legacy `geometryConversion` v1 remains readable and migrates on the next explicit
stack edit. Two simultaneous recipes are rejected. Flat scenes retain behavior.

Geometry is source-local, x-right/y-down pixels; transforms and paint are outside
the pipeline. Offset/Outline reuse existing planar/Boolean algorithms, Chamfer
and Fillet use native corner solvers with identity local-to-working matrices.
Single conversion preserves Bézier curves; multi-object union samples at the
saved local tolerance. Mesh sampling reuses `SplineToMeshConverter` and Earcut.
Existing numerical limits and degeneracy refusals remain in those owners.

Generated Spline IDs are deterministic per modifier and retained source IDs stay
stable. Explicit point/contour/Object targets capture connectivity identity; changed
upstream topology refuses instead of silently rebinding those IDs. Mesh pins
protect connectivity/rest positions. Deformation clips capture both topology
and rest identity: upstream changes require explicitly rebinding the clip.
Disabled clip asset references still count in `AssetIndex` for orphan protection.

Registered numeric, boolean and enum settings are Timeline channels. Each
target uses `layers.<layerId>.modifierStack.<modifierId>.settings.<field>`,
where the modifier ID survives renaming and reordering. Set values in the
modifier settings and use the adjacent key icon at the Timeline playhead, or
choose the setting under **Add animation → Modifiers**. Continuous values use
the native easing and are clamped to the field's range at frame evaluation.
Integer samples round to the nearest integer. Boolean and enum fields hold
until their next key. Deleting a modifier removes only its own channels in the
same undoable command.
The editor can explicitly **Collapse stack at playhead** when it has the
current evaluated frame. It materializes that frame, removes the collapsed
modifier channels in one command and restores those exact channels on Undo.
Headless collapse without a frame still requires a static recipe.

Scope selections, underlying geometry, asset references and names remain
authored settings. The stage uses timeline-local milliseconds and keeps its
sampled geometry out of portable source and Undo. Instances use the authored
source geometry and do not inherit the source's independently animated
parameter tracks. Outer transform and paint animation keep their existing
channels. Deformation Clip uses the existing composition-ms resolver.

Point, Edge and Object modes edit the original Spline while modern geometry
modifiers are active. For converted shapes the edit is stored in the Convert
Spline stage's authored override. Collapse materializes generated points as
ordinary editable geometry. Source rebuild explicitly clears conversion overrides.
The Source row shows **Rebuild from source** when a Convert Spline row contains
an override. It preserves row identities and revalidates downstream targets
before committing. The Mesh add menu admits whole-mesh modifiers in Object or
layer mode. Native mesh component edits continue through their scoped tools.

## Render/output lifecycle and verification

`scene.ts` projects stacks before Boolean operands and instance resolution;
render, bounds and picking share the evaluated modifier geometry. Editable
Scene JSON stores and validates the recipe and its parameter tracks. Raster
output and a static SVG at a specific time use the evaluated result. Runtime
JSON flattens static recipes. It rejects animated modifier geometry, as does
animated SVG. Lottie and the After Effects bridge require ordinary geometry.
Viewport projection hides a failed recipe, and strict output reports the failure.

The derived-result cache holds at most eight weak-source entries and an estimated
16 MiB payload. Sampled recipes and their geometry are owned by the current
frame. The cache retains no scenes, workers, DOM or GPU resources.
`clearModifierGeometryCache()` releases it explicitly; entries are otherwise
bounded/evicted. Source/history contain no dense per-frame caches. Maximum stack
length is 32; domain source/output budgets apply before publication.

Run `npm test`, `npm run mcp:build`, `npm run build` with Next stopped. Core tests
exercise a non-geometric registry, immutable settings, order, failure atomicity
and repeated execution. Geometry/Mesh tests cover non-cumulative settings,
multiple pending changes, arbitrary removal/toggle/order, topology extension,
source migration, source editing/bake, persistence, clone, render/runtime and
asset lifetime. The isolated native Canvas/Edit host is prepared with
`node scripts/perf/geometry-conversion.mjs /tmp/chorono-conversion-qa` and served
with `node scripts/perf/serve.mjs /tmp/chorono-conversion-qa 2012`.

## Stroke to Path / native Outline

`strokeToPath` is a modern spline strategy sharing the pure band engine in
`lib/spline/band` with the native Edge/Object Outline preview/Apply tool.
Legacy `outline` is unchanged. Local width/alignment/caps/joins/dashes/spacing
are static settings; all/explicit Object targets use the existing source-first
stack. Independent Object paint belongs to Properties and survives Execute
through stable output IDs. Native Outline now creates/updates a `liveOutline` recipe; the old band plan API remains destructive. See
[the band contract](../../../docs/tr/spline-outline-band.md) for module entry
points, budgets, serialization, lifecycle, output and remaining v2 scope.

## Live input source editing

`sourceEditing: 'inputSpline'` is separate from result identity preservation.
`sourceEditingIndex` admits one terminal owner with only a source-preserving
conversion prefix. `ModifierStackService.execute` validates the output but
stores the Spline input in the authored Layer; frame projection uses
`withGeometry` for generated output. `splineEditingPrefix` finds the native
input or Convert Spline prefix for modern Spline stacks, and reconciliation
updates that owner. `bake` explicitly materializes output. Portable load
validates the recipe and retains stricter canonical source admission for
legacy terminal Live Outline. The source guide belongs to controller UI state.
See [live contract](../../../docs/tr/spline-live-outline.md).
