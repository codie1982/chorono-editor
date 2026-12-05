# CPU XPBD point constraints

`Xpbd2DSolver` advances one two-dimensional substep in metre coordinates with
+Y down. Rope and cloth own their rest nodes, masses, constraint lists,
collider bindings and baked topology. The solver copies these inputs once
and owns only packed Float64 simulation buffers. The caller borrows
`positions` until the next step or copies a retained sample. Playback
buffers belong to the calling bake adapter.

The Simulation and Deformation handbook v1.1 pp. 34–35 supplies the XPBD
step. For (C=|x_b-x_a|-L), the gradient magnitudes are one. The solver
uses (\tilde{\alpha}=\alpha/h^2) and
(\Delta\lambda=-(C+\tilde{\alpha}\lambda)/(w_a+w_b+\tilde{\alpha})),
with metres, seconds, kilograms and compliance in m/N. Multipliers reset
each substep. Constraint corrections follow input order. Bend chords use
the same distance units as adjacent edges. At a collapsed edge, the
solver uses the authored rest direction, with +X for an authored
coincidence. Contradictory immovable distances count toward residual
diagnostics and leave both pins fixed.

The solver predicts with (v_{n+1}=v_n+h,a) and
(x_{n+1}=x_n+h,v_{n+1}). It reconstructs velocities after projection
and multiplies them by (\exp(-d,h)). A node with zero inverse mass
follows its finite kinematic target or its authored rest point. D Physics
Scene's shared gravity helpers replace fallback gravity. Wind and gravity
fields sample at the previous node position and use their authored
metre radius.

Node disks project against fixed circles and oriented boxes. Free
trajectories starting outside an obstacle sweep to their first contact,
retain tangent motion and stop that motion at a second obstacle. Initial
overlap and constraint corrections are handled by iterative position
projection. Velocity reconstruction excludes the projection offset and
removes inward normal velocity at contact, with zero restitution. Part
interactions use one-way contact. Angular rope torsion, self-collision and
obstacle reaction forces require separate solver capabilities.

The solver admits up to 16,384 nodes, 65,536 constraints, 256 colliders,
256 fields and 64 iterations, with an additional limit of 12 million
distance and node-collider projections per substep. Each feature owns its
clip size and total job budget. Simulation buffers stay outside saved
source and undo history, following the cache ownership in pp. 47 and 52.

```ts
const solver = new Xpbd2DSolver({
  restPositionsMeters: [0, 0, 2, 0],
  inverseMasses: [1, 1],
  distances: [{ a: 0, b: 1, restLengthMeters: 1, complianceMetersPerNewton: .01 }],
  gravityMetersPerSecondSquared: { x: 0, y: 0 },
  dampingPerSecond: 0,
  collisionRadiusMeters: 0,
  iterations: 4,
})
solver.step(.1)
// alpha/h² = 1. The node X coordinates are 1/3 and 5/3 metres.
```

The suspended 15-edge fixture at 120 Hz gives 0.30130556 m sag after ten
seconds, with 0.103% maximum relative edge error. The independent ground
fixture has a 0.1 m node radius and ground top at 1 m. Its centre stays at
0.9 m and advances 0.1 m tangentially per 0.1 s step.
