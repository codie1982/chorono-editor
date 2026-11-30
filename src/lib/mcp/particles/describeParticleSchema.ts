const descriptions: Record<string, string> = {
  version: 'Serialized schema version; only the declared constant is supported.', mode: 'simple preserves the analytical evaluator; simulation selects the versioned SI graph.',
  simulation: 'Complete versioned editable graph source. Dense solver/capture/playback state is not stored here.',
  edit: 'One atomic graph edit; operation kind selects its exact fields. Invalid edits preserve the original source.',
  kind: 'Exact operation/node kind from the declared enum or constant.', id: 'Stable portable identifier, unique within its owning scope.',
  asset: 'Embedded editable graph asset, distinct from its runtime instance.', instance: 'Source instance identity and independent deterministic seed.',
  assetId: 'Exact referenced asset identifier.', topology: 'Typed same-tick DAG; card coordinates never determine execution order.',
  spatialMode: 'plane2d uses XY; world3d uses XYZ with no implicit projection.', nodes: 'Bounded node records; IDs are stable through layout edits.',
  links: 'Typed directed socket links; one writer per input unless an explicit combine policy is selected.', types: 'Explicit socket unit, space, sampling and attribute configuration.',
  unit: 'SI socket unit; incompatible dimensions cannot connect.', space: 'world or emitter coordinate basis; conversion is explicit.',
  attribute: 'Named particle channel. Age is derived and cannot be patched.', numeric: 'Scalar or exact dimensionless integer; no silent rounding.',
  sampling: 'uniform literal or explicit per-particle field.', windMode: 'Acceleration field or target-velocity exponential damping.',
  parameters: 'Per-node validated SI parameters. Discover exact kind-specific fields with get_particle_node_catalog.',
  positions: 'Per-node saved graph card coordinates, independent of execution and source physics hash.',
  seed: 'Unsigned 32-bit deterministic physics seed.', generation: 'Nonnegative source generation; runtime resets use distinct generations.',
  settings: 'Bounded CPU-reference physics settings, independent of display/export FPS.', stepHz: 'Integer fixed physics ticks per second, 1..240.',
  durationSeconds: 'Positive simulation duration in seconds; product with stepHz must be an exact bounded integer.',
  metersPerPixel: 'Explicit 2D scene-pixel to physics-metre conversion.', maxParticles: 'Hard live particle capacity; overflow stops visibly.',
  maxEventsPerTick: 'Hard per-tick event capacity; no silent event loss.', colliders: 'Explicit one-way scene-object physics bindings.',
  objectId: 'Existing scene object whose evaluated geometry/root pose supplies this collider.', enabled: 'Explicit physics/playback activity; render hidden state is independent.',
  profile: 'Declared CPU/reference or real collider geometry profile; unsupported combinations fail explicitly.',
  thicknessMeters: 'Nonnegative collider surface thickness in metres.', primitive: 'Explicit model-root local 3D primitive proxy, not imported mesh bounds.',
  center: 'XYZ proxy centre in model-root local metres.', normal: 'XYZ unit plane normal in model-root basis.', halfExtents: 'Positive XYZ box half-extents in metres.', radius: 'Positive sphere radius in metres.',
  from: 'Output socket endpoint.', to: 'Input socket endpoint.', target: 'Input socket to disconnect.', node: 'Node record or stable endpoint node ID as declared by the operation.',
  port: 'Exact socket identifier from the node catalogue.', position: 'Saved card position in graph coordinates.', x: 'Horizontal graph coordinate.', y: 'Vertical graph coordinate.',
  ids: 'Selected stable node IDs.', idMap: 'Original node ID to fresh unique node ID mapping for copy/paste.',
  nodeId: 'Existing node being edited.', patch: 'Per-node parameter patch; omitted fields are preserved.', combine: 'Explicitly add a writer to an integrator with a declared field-combine policy.',
  fragment: 'Owned copied source fragment; external scene bindings are preserved and validated before execution.',
  recordedTick: 'Exact capture tick; omitted reads the live requested time.', particleId: 'Canonical positive uint64 decimal string; never a pool index or JS Number.',
  offset: 'Zero-based result offset; pagination never changes recorded data.', limit: 'Maximum returned records per channel, 1..200.',
  operation: 'Declared runtime lifecycle action; does not itself change authored source.',
  startTick: 'Inclusive first full tick to capture.', endTick: 'Inclusive last full tick to capture.',
  firstTick: 'Inclusive first baked tick; solver warmup still starts at tick zero.', lastTick: 'Inclusive last baked tick.',
  maxBytes: 'Explicit encoded byte budget; overflow reports failure/last complete tick, never a complete partial result.',
  maxEvents: 'Explicit diagnostic event budget.', format: 'Diagnostic JSON or CSV file representation.',
  tick: 'Exact complete fixed physics tick to inspect in the prepared candidate.',
}

/** Own documentation for the particle transport vocabulary. Adds descriptions only, preserving every validation keyword and caller's schema identity. */
export function describeParticleSchema<T>(schema: T): T {
  const copy = structuredClone(schema)
  const visit = (node: Record<string, any>) => {
    for (const [key, value] of Object.entries(node.properties ?? {}) as [string, Record<string, any>][]) {
      value.description ??= descriptions[key] ?? `Particle ${key} source field; inspect the owning node schema for its unit and supported values.`
      visit(value)
    }
    if (node.items && !Array.isArray(node.items)) visit(node.items)
    for (const key of ['oneOf', 'anyOf', 'allOf']) for (const child of node[key] ?? []) visit(child)
    if (node.additionalProperties && typeof node.additionalProperties === 'object') visit(node.additionalProperties)
  }
  visit(copy as Record<string, any>); return copy
}
