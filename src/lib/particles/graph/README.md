> v0.6.6 güncellemesi: Bu ön uç ayrı tutulur; çalıştırılabilir source/compiler/runtime ve UI/Bake bağlantıları artık `../simulation` altındadır. Güncel sözleşme: [v1 rehberi](../../../../docs/tr/particle-simulation-v1.md). Aşağıdaki ilk dilim anlatısı topology ön ucunun kendi sınırıdır.

# Phase-one particle graph foundations

This module is the S6-0 / S6-1 compiler front end for v0.6.6. It is **not** an
executable graph, a completed node editor, or a new particle layer. The legacy
`ParticleEmitterData.flow` remains the `v3-stub`; no stored scene changes.

## Entry points and data flow

Import the public contract from `@/lib/particles/graph`:

```ts
import { ParticleGraphCompiler, type ParticleGraphTopology } from '@/lib/particles/graph'

const topology: ParticleGraphTopology = {
  version: 1,
  spatialMode: 'plane2d',
  nodes: [
    { id: 'rate', kind: 'data.scalar', types: { unit: 'particle/s' } },
    { id: 'emitter', kind: 'source.emitRate' },
    { id: 'draw', kind: 'output.particles' },
  ],
  links: [
    { from: { node: 'rate', port: 'value' }, to: { node: 'emitter', port: 'rate' } },
    { from: { node: 'emitter', port: 'particles' }, to: { node: 'draw', port: 'particles' } },
  ],
}

const result = new ParticleGraphCompiler().compile(topology)
// { ok: true, nodeOrder: ['rate', 'emitter', 'draw'], executable: false }
```

The compiler uses the installed Ajv boundary validator, catalogue socket
resolution, the existing `core/graph/dependencyOrder` Kahn implementation and
the fixed solver stage order. It borrows its input without mutation and returns
owned ID arrays or diagnostics. Nodes and links are sorted by stable ID before
dependency ordering, so changing card/serialization order does not affect the
plan. Invalid source returns diagnostics with node/port/link locations where
available. Schema errors include the JSON path in their message.

The 24 kind IDs match the phase-one plan. Numeric parameters and external
bindings are intentionally absent from the **topology draft** format; unknown
fields fail rather than entering scene JSON. Missing connections are allowed
here because graph editing needs incomplete drafts. A later executable
compiler must reject unbound required inputs and missing kernels/capabilities.

Type options default to dimensionless data, world space, position attributes
and acceleration wind. Ports distinguish scalar/vector literals, sampled
fields, events, selections, sets, meshes and colliders. SI units match exactly;
`particle/s` is distinct from `1/s`. Coordinates are emitter-local or world.
`data.transform.types.space` is the **destination**; its input is the opposite
space, with the same unit. `plane2d` and `world3d` are separate graph profiles,
not implicit vector casts. Actual transforms, geometry/proxy bindings and
plane bases still need runtime adapters.

One input accepts one wire. There is no implicit scalar/field broadcast,
field addition or coordinate projection. The topology source explicitly marks
wind acceleration versus drag-target velocity. A runtime integration layer
must provide the explicit binding/combination semantics required by the plan;
it cannot treat the current catalogue as a complete parameter schema.

## Stage and ownership limits

Order: data → birth → initialize → field → selection → integrate → query →
resolve → events → death → output. Same-tick backwards edges and all cycles
are rejected. `event.spawn` describes a next-tick birth request, and cannot be
wired back to a same-tick source. The current event-filter stage is after
resolve: pre-resolve filters and death-event downstream processing need the
later executable scheduling contract, not a bypass of stage checks.

Unordered writers of the same attribute in the same stage are rejected,
conservatively even for different selections. An explicit same-stage chain
orders attribute patches. Only one integrator owns the system, including when
two integrators would be connected serially. Set/mask lineage, immutable
query snapshots, hit payload/version checks, persistent state ownership and
backend support remain runtime compiler work. `executable: false` prevents
successful topology validation from claiming these capabilities.

There are no jobs, async tasks, GPU objects, retained documents, undo entries
or disposal obligations in this module. No second job queue is introduced.
Future execution/Bake uses the existing `SimulationClock` and `BakeService`.

## First numerical kernel

### 2D emission sources

Rate and Burst support primitive positions, Point Helpers, actual scene
outlines and filled surfaces, and an applied particle recording. Choose
**Scene geometry**, a geometry source, and **Surface emission** set to
**Boundary** or **Interior**. An open spline or path supplies a boundary.
Interior requires a closed material region. Existing seed and birth ordinals
still select the initial sample through the same world-length or triangle-area
distribution.

**Follow Surface** captures the birth edge fraction or triangle barycentric
coordinate and follows the evaluated local geometry and world transforms.
It gives attached particles a kinematic world position and velocity. Free
particles use the usual emitter offset, forces, and collision integration.
On Follow, the saved Free offset remains available when switching back.
For a native spline Boundary, the birth sampler weights canonical segments by
world-pixel Bézier arc length and captures the directed segment ID and local
curve parameter t. It shares a 0.25 world-pixel length tolerance across source
segments and uses the exact curve for position. Animating handles can change
the tessellation while retaining the original material t. A removed or
reconnected segment, or a change in its curve degree, reports an invalid
attachment. Free retains the original flattened birth sampler and seed.
Mesh2D and legacy contour attachments retain their existing connectivity
checks. The fixed-profile environment supports baked Mesh2D deformation.
Live skinned geometry still requires a deformation clip.

**Recorded Particle** uses an independent emitter's applied 2D recording and
the stable decimal particle ID shown in its Inspector. Ordinary rate or burst
samples hold the previous complete recorded tick. Within a substep birth's
first interval they use its exact birth position. They skip unavailable or
dead particles. A Burst with a **Recorded event ID** uses the exact event
position and schedules its birth at the event time plus **Event delay (s)**.
The source event ID stays on the child birth. The applied clip is borrowed
through the media owner, with no producer solver startup. Older event records
without an exact point require a new bake for that event.

Technical handbook v1.1 pp. 8–9, 19, 23, 25 and 26–27 supply stable material
identity, staged events, barycentric interpolation, SI units and birth timing. Frame projection converts
evaluated composition pixels to metres once. At 100 px per second and
0.01 m/px, a particle following a rigidly moving surface travels 0.5 m after
0.5 s. The same Free particle at 0.25 m/s travels 0.125 m. For a cubic with
uniform x controls on 0..100 px, one outgoing y control at 40 px, and zero
other y controls, the follower at t = 0.25 has local position
(25, 16.875) px even if the newly curved shape tessellates into more samples.
An applied Mesh2D clip fixture interpolates each vertex to (1.5x, y + 10 px)
at 500 ms. The preserved barycentric weights give the same affine change
to the attached particle. The fixture goes through the binary clip codec,
the resource owner and a complete solver tick.

`runtime/ParticleEmissionAccumulator.ts` is an isolated stateful-profile birth
scheduler, not a replacement for `computeSpawnParams`. Each emitter generation
owns one instance. The caller passes `SimulationClock.stepDurationMs / 1000`
and an available capacity. Output is a compact uniform schedule, not allocated
particles. For each birth `i`, its active duration is
`h - (firstOffsetSeconds + i * intervalSeconds)`.

The compensated cumulative integral implements `A += R*h`, `B=floor(A)`,
`A-=B`. Rate may change between intervals but is constant within one interval.
Fractional births carry across ticks. Capacity uses an explicit stop policy:
throwing leaves all accumulator state unchanged. The whole runtime owner must
discard/replay a tick if a later kernel fails; this small scheduler is not a
solver checkpoint or a transaction coordinator. A new generation gets a new
accumulator and its own system/generation identity. Safe-integer exhaustion
is an error; IDs cannot silently wrap.

## Reference and evidence

Consulted: simulation handbook internal v1.1 (59 pages), SHA-256
`eb132c03f161b211bb40786179e5b5af3e9817227472808829964ae80f0357ee`.
Pages 6, 9–11: source/runtime/transaction ownership; 15–19: typed ports,
24-of-48 catalogue, stages, writers, events and inspection; 23: SI units and
single solver authority; 26–29: integration/birth/collision boundaries. Page
27 was also rendered to inspect the omitted equations.

Mapping: pp.16–19 → catalogue/type/stage validation; p.27 fractional-rate
equation → `ParticleEmissionAccumulator.advance`; existing `SimulationClock`
→ ms/s boundary in tests. No collision/integration equation is implemented
by this change. Handbook examples are not claimed as executed repository
acceptance.

Independent numerical expectations in tests: 2.5 particle/s over 1 second
produces births at 0.4 and 0.8 s, serials 1 and 2, remainder 0.5; 10 seconds
at 60 Hz produces 25 births and zero remainder. Tolerance for birth times is
1e-12 s, and counts/serials match exactly. Capacity retry cannot consume IDs.

`LegacyParticleBaseline.test.ts` freezes all eight accepted v0.6.0 presets at
five times (including loop/expiry boundaries), with full alive-set hashes,
counts, render-eligible counts, reverse seek and pool reuse. Numbers are
rounded to 9 decimals before hashing. It preserves the current renderer's raw
relative-time eligibility behavior, without silently correcting loop timing.
This is a numerical/render-input baseline, **not pixel or GPU acceptance**.

Full S6-0 still needs exact measurement/capture schemas, adapter capability
inventory, budgets and rendered golden fixtures. S6-1 still needs executable
parameter/binding validation, graph assets, commands/Undo, persistence and UI.
No Player/SDK/runtime playback capability or package version changes here.
