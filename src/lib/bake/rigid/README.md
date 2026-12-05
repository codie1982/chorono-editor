# Rigid simulation execution

This directory owns the execution boundary for deterministic 2D rigid-body
bakes. It does not own scene publication, resource budgeting, track
compilation, React UI, or MCP transport.

## Entry points and data flow

- `RigidBodySimulationExecutor` is the small contract consumed by
  `RigidBodyBakeAdapter`.
- `RigidBodySimulationRunner` executes a versioned `RigidBodyBakeRecipe` with
  fixed ticks and produces transient `Float64Array` sample times and poses.
- `RigidBodyWorkerClient` runs that executor in a one-shot browser Worker.
- `rigidBodySimulation.worker.ts` owns the Worker-side runner and transfers
  the two result buffers back without serializing dense pose data as JSON.

The complete flow is:

1. `BakeService` validates source revision and asks the adapter to prepare.
2. The adapter reserves a bounded preview budget.
3. The Worker performs fixed-step Matter simulation and reports tick progress.
4. The main thread validates the transferred dimensions, creates a
   `RigidPoseClip`, and compiles ordinary editable tracks.
5. Preview ownership remains transient until the caller explicitly commits.
6. Commit publishes the tracks and versioned bake record in one undo step.

The dense solver buffers, Worker instance, Matter bodies, timers, and abort
listeners are runtime-owned resources. They are never stored in normal scene
JSON or undo snapshots. Every success, failure, timeout, and cancellation path
terminates the one-shot Worker and detaches its listeners. A Worker failure
after simulation starts is reported; it is not silently rerun inline because
that would duplicate expensive work and blur failure semantics.

## Coordinates and time

- positions are composition pixels with positive Y downward;
- angles are clockwise, unwrapped degrees;
- recipe gravity is metres per second squared and uses `pixelsPerMeter` at the
  physics adapter boundary;
- `stepHz` defines deterministic integer solver ticks;
- `sampleFps` selects editable output samples and does not change solver time.

Physics on an already applied fracture also records actual post-step poses
at off-grid fracture and bond-break ticks. Effects in the same tick share
one pose row. The preview and editable tracks can therefore use the exact
transition without interpolation across a topology change. Timed and
solver-observed impact events use their realized tick. Legacy bake sampling
and the portable regular sample count remain unchanged. The adapter reserves
upper-bound rows for at most one occurrence per fracture event or bond. The
worker transfers the bounded buffers and validates the used ordered sample
schedule against the realized events before making the clip.

For **Wait for trigger**, the clip retains the initial pose of its held
fragments up to the exact release time and returns the post-step pose at that
time. A contact correction at release therefore cannot leak back into
fractional playback before impact. Unheld and unrelated bodies continue to
interpolate normally.

Simulation handbook v1.1 pp. 24–26 separates fixed topology and physical
replacement, and pp. 40–42 require keeping breaks when sampling or reducing
keys. At 100 Hz with a 20 fps regular output, a tick-2 fracture (20 ms) and a
tick-7 break (70 ms) add exact poses to the ordinary 0/50/100 ms schedule.

Cancellation is cooperative and checked at fixed ticks. Worker execution uses
a finite deadline. The inline compatibility path yields to the host at a
bounded tick interval and preserves the same recipe/result meaning.

Kinematic bodies borrow a sparse copy of the selected Timeline's numeric
`transform.x`, `transform.y` and `transform.rotationDeg` tracks. Their source
origin and angle are evaluated before each step with the native Timeline
sampler. Contact velocity uses the actual displacement and rotation delta
for the step. Kinematic bodies keep infinite solver mass and their original
tracks remain author-owned. Dynamic bodies can remain asleep until a contact
wakes them. The first wake applies their configured starting velocity and
per-step motion then comes from Matter. Closing speed uses the two contact
velocities `v + ω × r`, projected on the native pair normal. Matter handles
normal and friction impulses.

Circle contact uses Matter's bounded polygon approximation. Dynamic mass
uses the authored circle area so density and the inspector's mass agree.
Explicit collision filters apply to regular contacts and Kinematic wake.
Static bodies explicitly authored in a Physics Scene use their configured
friction and restitution while keeping infinite mass. An omitted filter,
activation, or static contact policy keeps the historical solver defaults.

An explicitly linked Gravity helper replaces the baseline world gravity.
Wind adds to the active acceleration. The fixed-step backend samples linked
fields at the centre of each awake dynamic body and converts them once from
m/s² to composition px/ms². Local fields outside their radius contribute
zero. See the [simulation handbook](../../../../docs/tr/references/Chorono_Simulasyon_ve_Deformasyon_Teknik_Kitapcik_v1.pdf), pp. 9, 33–34, 40–45.

## Minimal use

```ts
const executor = RigidBodyWorkerClient.isSupported()
  ? new RigidBodyWorkerClient()
  : new RigidBodySimulationRunner()

const result = await executor.simulate(recipe, {
  signal: abortController.signal,
  reportProgress: ({ tick, totalTicks }) => updateProgress(tick / totalTicks),
})
```

Callers normally construct `RigidBodyBakeAdapter` instead. In a supported
browser it selects the Worker automatically; tests and non-browser runtimes use
the inline runner or inject an executor explicitly.

## Current limits

The Worker moves solver execution only. Resource reservation, clip validation,
track compilation, preview ownership, and the final scene transaction remain
on the owning application layers. The Worker is deliberately one-shot; shared
pools and cross-job caches require measured demand and explicit stale-result
ownership before they are introduced.
