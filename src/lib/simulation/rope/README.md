# Physics Scene Rope

Create a Physics Scene, select **Rope**, and place the two endpoints in the
viewport. The editor creates one ordinary Mesh2D ribbon and an explicit
Physics Scene membership. Rest endpoints, rest length and width use
ribbon-local pixels. An optional rest length separates the physical length
from the distance at drawing time. Each endpoint may be free, fixed at
its rest position, or linked to an independent root layer's Timeline anchor.
The world supplies fixed step Hz, sample FPS, gravity, linked wind and
gravity fields, and static box, circle and Ground collisions. Moving linked
pins are prescribed inputs. Contact is one-way.

## Data and ownership

- `PhysicsRopeAuthoring` records stable source and layer IDs in the Physics
  Scene. `RopeRibbon` turns a centerline into two vertices per node using the
  neighboring chord and consistent per-node strip UVs.
- `compilePhysicsRopeBake` captures sparse XY anchor tracks, world units,
  static colliders and the source-to-world basis. Prepared geometry remains
  detached from active editor state. Changing a scene dependency makes an
  unfinished preview stale.
- `simulatePhysicsRope` uses the shared point XPBD solver in metres, seconds
  and kilograms. Stretch uses consecutive node distances. Bend uses the
  distance across two segments, so both compliance fields are in m/N. A
  fixed endpoint has zero inverse mass. A linked endpoint receives the
  sampled anchor once per solver step. The shared worker transfers one
  packed XY sample buffer. The bounded inline adapter uses the same solver.
- The installed **Apply Bake** command uses a managed CHMD2D01 clip and
  ordinary Mesh2D playback. Each baked sample maps back into ribbon-local
  pixels. The portable binding stores its source recipe hash alongside the
  asset ID. Sample buffers, decoded clips and jobs stay outside Undo history.
  A repick or segment-count change updates source geometry in one Undo step.
  Source-only solver edits let the inspector flag retained playback as stale.

Preview and Cancel leave the document untouched. Apply, Clear and Undo use
the existing binary asset and deformation lifecycle. The sample clock starts
at the selected Physics Scene range start in composition milliseconds.
Playback uses the saved clip and its interpolation at arbitrary times.

## Numerical contract and limits

Handbook v1.1 pp. 34–35 defines
`α̃ = α/h²`, `Δλ = (−C − α̃λ) / (Σ wᵢ|∇ᵢC|² + α̃)`, and
`Δxᵢ = wᵢ∇ᵢC Δλ`. Each fixed step resets the constraint multipliers
and resolves ordered distances and unilateral contacts. A pinned pair with an
infeasible fixed distance stays pinned and contributes a diagnostic metric.
Pages 47–49 specify source/candidate separation and p. 52 defines the
measured acceptance profile.

The independent two-node check starts with equal 1 kg masses at 0 m and 2 m
and a 1 m rest distance. One rigid correction gives 0.5 m and 1.5 m. At
`h = 0.1 s` and `α = 0.01 m/N`, the result is 1/3 m and 5/3 m.
Semi-implicit free fall follows `g h² n(n+1)/2`. A pinned, 15-edge
10-second check at 120 Hz reached 0.3013 m sag, 0.103% maximum length error
after settling, and zero penetration. A separate swept contact fixture with
100 m/s incoming fall retained its 1 m/s tangential motion on ground.

The editor admits at most 128 segments, 32 iterations, 14,401 samples and
32 million ordered solver work units per preparation. Contacts cover
static boxes and circles and the node radius defined by ribbon width.
The model represents planar stretch and bend. Self-collision and torsion
require different constraint profiles.
