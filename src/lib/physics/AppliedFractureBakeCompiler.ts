import { FractureBodySnapshotCompiler } from '@/lib/fracture/FractureBodySnapshotCompiler'
import { FractureBondGraphCompiler } from '@/lib/fracture/FractureBondGraphCompiler'
import { hashFractureRegionSource } from '@/lib/fracture/FractureManifestHash'
import { FractureRegionManifestValidator } from '@/lib/fracture/FractureRegionManifestValidator'
import { compoundSourceGeometry } from '@/lib/fracture/FractureRigidRecipeCompiler'
import { FractureSourceRegionCompiler } from '@/lib/fracture/FractureSourceRegionCompiler'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { layerTransformMatrix } from '@/lib/geometry/layerTransformMatrix'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import { SimulationClock } from '@/lib/simulation/SimulationClock'
import type { ChronoScene, Layer, Transform } from '@/lib/types'
import type { FractureRegionGeneration } from '@/lib/types/fracture'
import type { FractureBondDefaults } from '@/lib/types/fractureCluster'
import type {
  AppliedFractureBakeBinding, PhysicsWorldBody, RigidBodyBakeRecipe, RigidBodySnapshot, RigidFractureEvent, RigidFractureRadialImpulse,
} from '@/lib/types/physics'
import { DEFAULT_RIGID_BODY_MATERIAL } from './RigidBodyLayerCompiler'
import { createRigidBodyAuthoring, resolveBondDefaults } from './PhysicsBakeRecipeFactory'
import { hashRigidBodyBakeRecipe, RigidBodySceneCompiler } from './RigidBodySceneCompiler'
import { assertRigidFractureEvents } from './RigidFractureValidation'
import { physicsWorldSettings, resolvePhysicsWorldBody } from './worldAuthoring'

export interface AppliedFractureBakeInput {
  readonly generationId: string
  readonly trigger: { readonly kind: 'time'; readonly timeMs: number } | {
    readonly kind: 'impact'
    readonly colliderLayerIds: readonly string[]
    readonly minimumRelativeNormalSpeedPxPerSecond: number
  }
  readonly waitForTrigger: boolean
  readonly radialImpulse?: RigidFractureRadialImpulse
  readonly bonds?: { readonly defaults?: Partial<FractureBondDefaults> }
}

/** Prepare Matter snapshots for one already applied, complete generation.
 * Its geometry and existing fragment layers are borrowed. Peers, environment
 * and timing are compiled from the explicit Physics Scene. No new geometry,
 * runtime handle, track or layer is written by preparation. */
export function compileAppliedFractureBake(scene: ChronoScene, input: AppliedFractureBakeInput): RigidBodyBakeRecipe {
  const world = scene.physics?.world
  if (!world) throw new Error('Create a Physics Scene before simulating an applied fracture.')
  const generation = scene.physics?.fractureGenerations?.find(item => item.generationId === input.generationId)
  if (generation?.schemaVersion !== 2 || !generation.geometryAuthoring) throw new Error('Choose an applied fracture generation.')
  const index = new LayerIndex(scene.layers)
  const original = index.get(generation.source.ownerId)
  const group = index.get(generation.generationId + '-group')
  if (!original?.hidden || group?.type !== 'group') throw new Error('The applied fracture source or group is missing.')
  assertCompleteGeneration(scene, generation, group, index)
  const { flattened, worldToGroup } = captureGroupFrame(scene, group, index)
  const region = new FractureSourceRegionCompiler().compile(original)
  if (hashFractureRegionSource(original.id, region.geometry) !== generation.source.revision) {
    throw new Error('The original source geometry changed after fracture.')
  }
  const settings = physicsWorldSettings(scene)
  const compiler = new RigidBodySceneCompiler()
  const authored = world.bodies.find(body => body.layerId === group.id || body.layerId === original.id)
  const replacedActors = sourceFamilyActors(scene, generation)
  const proxy = compileProxy(scene, original, flattened, region, authored, settings.pixelsPerMeter, compiler)
  const timing = { timelineId: settings.timelineId, startTimeMs: settings.startTimeMs, durationMs: settings.durationMs,
    stepHz: settings.stepHz, sampleFps: settings.sampleFps, pixelsPerMeter: settings.pixelsPerMeter,
    gravityMetersPerSecondSquared: { x: settings.gravityX, y: settings.gravityY } }
  const peers = compiler.captureWorldBodies(scene, { ...timing, environmentHelperIds: world.helperIds,
    bodies: world.bodies.filter(body => !replacedActors.has(body.layerId)).map(body => {
      const layer = index.get(body.layerId)
      if (!layer) throw new Error(`Physics Scene member is missing: ${body.layerId}`)
      return resolvePhysicsWorldBody(body, layer, settings.pixelsPerMeter)
    }),
  })
  const eventId = generation.generationId + ':event'
  const fragments = new FractureBodySnapshotCompiler().compile(proxy, generation, eventId)
    .map(fragment => proxy.collisionFilter ? { ...fragment, collisionFilter: { ...proxy.collisionFilter } } : fragment)
  const clock = new SimulationClock(timing)
  const event = compileEvent(input, eventId, clock, proxy, peers.bodies, fragments)
  const binding: AppliedFractureBakeBinding = {
    schemaVersion: 1, worldId: world.id, generationId: generation.generationId, topologyHash: generation.topologyHash,
    groupLayerId: group.id, worldToGroup, groupAngleDeg: flattened.rotationDeg,
  }
  const graph = input.bonds ? new FractureBondGraphCompiler().compile(generation, {
    graphId: 'applied-bonds-' + generation.topologyHash,
    defaults: resolveBondDefaults(input.bonds.defaults, generation.rootSeed),
  }) : undefined
  const { recipeHash: _baseHash, ...base } = compiler.compileSnapshots(scene, { ...timing, ...peers,
    bodies: [proxy, ...peers.bodies, ...fragments] })
  const compiled = { ...base, appliedFracture: binding, fractureEvents: [event],
    ...(graph ? { fractureClusters: [{ eventId, strategy: 'compoundBody' as const, graph }] } : {}) }
  const recipe = Object.freeze({ ...compiled, recipeHash: hashRigidBodyBakeRecipe(compiled) })
  assertRigidFractureEvents(recipe)
  return recipe
}

/** Hidden sources of earlier generations are alternative geometry of the same
 * family. They must never become peer colliders in a child-only simulation. */
function sourceFamilyActors(scene: ChronoScene, generation: FractureRegionGeneration): Set<string> {
  const generations = new Map((scene.physics?.fractureGenerations ?? [])
    .filter((item): item is FractureRegionGeneration => item.schemaVersion === 2 && !!item.geometryAuthoring)
    .map(item => [item.generationId, item]))
  const seen = new Set<string>()
  const actors = new Set<string>()
  let current: FractureRegionGeneration | undefined = generation
  while (current) {
    if (seen.has(current.generationId)) throw new Error('Applied fracture generation ancestry is cyclic.')
    seen.add(current.generationId)
    actors.add(current.source.ownerId)
    actors.add(current.generationId + '-group')
    const parentId: string | undefined = current.geometryAuthoring?.lineage?.parentGenerationId
    current = parentId ? generations.get(parentId) : undefined
    if (parentId && !current) throw new Error('Applied fracture parent generation is missing.')
  }
  return actors
}

/** Recover the authored request from a portable recipe, including a missed
 * impact. Realization and exact bond timestamps stay playback evidence. */
export function appliedFractureBakeInput(recipe: RigidBodyBakeRecipe): AppliedFractureBakeInput {
  const binding = recipe.appliedFracture
  const event = recipe.fractureEvents?.[0]
  if (!binding || !event?.trigger) throw new Error('The applied fracture bake request is unavailable.')
  const trigger = event.trigger.kind === 'time' ? { kind: 'time' as const, timeMs: event.timeMs }
    : { kind: 'impact' as const, minimumRelativeNormalSpeedPxPerSecond: event.trigger.minimumRelativeNormalSpeedPxPerSecond,
      colliderLayerIds: event.trigger.colliderBodyIds.map(id => {
        const body = recipe.bodies.find(item => item.bodyId === id)
        if (!body) throw new Error('A fracture impact body is missing.')
        return body.layerId
      }) }
  const defaults = recipe.fractureClusters?.[0]?.graph.defaults
  return { generationId: binding.generationId, trigger, waitForTrigger: event.waitForTrigger === true,
    ...(event.radialImpulse ? { radialImpulse: event.radialImpulse } : {}), ...(defaults ? { bonds: { defaults } } : {}) }
}

/** Recompile live Physics Scene and geometry provenance while retaining only
 * the supplied recipe's solver-observed fields. Editing source or topology
 * therefore makes a previous preview ineligible for publication. */
export function isAppliedFractureBakeCurrent(scene: ChronoScene, recipe: RigidBodyBakeRecipe): boolean {
  try {
    const { recipeHash: _currentHash, ...current } = compileAppliedFractureBake(scene, appliedFractureBakeInput(recipe))
    const recorded = recipe.fractureEvents![0]
    const event = current.fractureEvents![0]
    const withEvidence = { ...current, fractureEvents: [{ ...event, timeMs: recorded.timeMs, tick: recorded.tick,
      ...(recorded.realization ? { realization: recorded.realization } : {}), ...(recorded.outcome ? { outcome: recorded.outcome } : {}),
    }], ...(recipe.fractureBondBreakEvents ? { fractureBondBreakEvents: recipe.fractureBondBreakEvents } : {}) }
    return hashRigidBodyBakeRecipe(withEvidence) === recipe.recipeHash
  } catch { return false }
}

/** Require visible manifest geometry in its source-aligned group coordinate
 * system. A parent generation partly replaced by F6 can simulate its complete
 * child generation using that child's group. */
function assertCompleteGeneration(scene: ChronoScene, generation: FractureRegionGeneration, group: Layer, index: LayerIndex): void {
  new FractureRegionManifestValidator().validate(generation)
  for (const fragment of generation.fragments) {
    const layer = index.get(fragment.id)
    if (!layer || layer.parentId !== group.id || layer.hidden || layer.type !== 'mesh2d'
      || layer.mesh2d?.geometry.topology.topologyHash !== fragment.geometry.topology.topologyHash
      || layer.mesh2d.geometry.positions.some((value, i) => value !== fragment.geometry.positions[i])
      || layer.mesh2d.geometry.positions.length !== fragment.geometry.positions.length) {
      throw new Error('Choose a complete fragment group with unchanged collider geometry.')
    }
    assertStaticPlacement(scene, layer)
    const { x, y, scaleX, scaleY, rotationDeg, anchorX, anchorY } = layer.transform
    if (x !== 0 || y !== 0 || scaleX !== 1 || scaleY !== 1 || rotationDeg !== 0
      || anchorX !== fragment.centroidPx.x || anchorY !== fragment.centroidPx.y) {
      throw new Error('Reset individually transformed fragments before preparing physics.')
    }
    if (layer.modifierStack?.modifiers.some(item => item.enabled) || layer.mesh2d.skin || layer.mesh2d.spatial
      || Object.keys(layer.paramBindings ?? {}).some(path => path.startsWith('mesh2d.geometry'))
      || Object.keys(layer.propertyExpressions?.fields ?? {}).some(path => path.startsWith('mesh2d.geometry'))) {
      throw new Error('Applied fracture physics requires static fragment collider geometry.')
    }
  }
}

/** Flatten the static positive-uniform ancestor chain and snapshot its
 * inverse, so world pose samples can become existing child-local keys. */
function captureGroupFrame(scene: ChronoScene, group: Layer, index: LayerIndex): {
  flattened: Transform; worldToGroup: AppliedFractureBakeBinding['worldToGroup']
} {
  const seen = new Set<string>()
  let layer: Layer | undefined = group
  let forward = Matrix2D.identity(), scale = 1, groupAngleDeg = 0
  while (layer) {
    if (seen.has(layer.id) || layer.hidden) throw new Error('Show the fracture group and use a valid parent hierarchy.')
    seen.add(layer.id)
    assertStaticPlacement(scene, layer)
    const transform = layer.transform
    if (!(transform.scaleX > 0) || Math.abs(transform.scaleX - transform.scaleY) > 1e-9) {
      throw new Error('Applied fracture physics requires positive uniform scale on the group and its parents.')
    }
    forward = layerTransformMatrix(transform).multiply(forward)
    scale *= transform.scaleX
    groupAngleDeg += transform.rotationDeg
    const parent: Layer | undefined = layer.parentId ? index.get(layer.parentId) : undefined
    if (layer.parentId && !parent) throw new Error('The fracture group parent is missing.')
    layer = parent
  }
  const inverse = forward.invert()
  return { flattened: { x: forward.e, y: forward.f, anchorX: 0, anchorY: 0, scaleX: scale, scaleY: scale,
    rotationDeg: groupAngleDeg }, worldToGroup: [inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f] }
}

/** Reject placement writers whose time-varying parent frame cannot be
 * represented by the fixed applied recipe. Visibility/material stay authored. */
function assertStaticPlacement(scene: ChronoScene, layer: Layer): void {
  const transformPath = (path: string) => path === 'transform' || path.startsWith('transform.')
  const prefix = 'layers.' + layer.id + '.'
  if (layer.locked || layer.frozen || layer.instanceOf || layer.motionPath || layer.followPath || layer.pivotLink2d
    || layer.twoBoneIK2d || layer.strand2d || layer.footContact2d || layer.depth25d?.z || layer.depth25d?.tiltXDeg || layer.depth25d?.tiltYDeg
    || Object.keys(layer.paramBindings ?? {}).some(transformPath) || Object.keys(layer.propertyExpressions?.fields ?? {}).some(transformPath)
    || scene.timelines.some(timeline => timeline.tracks.some(track => (
      track.keyframes.length && track.target.startsWith(prefix) && transformPath(track.target.slice(prefix.length))
    )))) throw new Error('Applied fracture physics requires an unlocked static group and fragment transforms.')
}

/** Create a transient whole-source collider using its pre-cut topology and
 * resolve authored kg mass against its actual scaled material area in m². */
function compileProxy(scene: ChronoScene, original: Layer, transform: Transform,
  region: ReturnType<FractureSourceRegionCompiler['compile']>, authored: PhysicsWorldBody | undefined,
  pixelsPerMeter: number, compiler: RigidBodySceneCompiler): RigidBodySnapshot {
  if (authored && authored.motionType !== 'dynamic') throw new Error('The fracture source must be Dynamic in its Physics Scene.')
  const areaMeters = region.areaPx2 * (transform.scaleX / pixelsPerMeter) ** 2
  const material = authored?.material ?? DEFAULT_RIGID_BODY_MATERIAL
  const body = createRigidBodyAuthoring({ layerId: original.id, motionType: 'dynamic',
    collisionFilter: authored?.collisionFilter, initialVelocityPxPerSecond: authored?.initialVelocityPxPerSecond,
    initialAngularVelocityDegPerSecond: authored?.initialAngularVelocityDegPerSecond, material: { ...material,
      ...(authored?.massKg !== undefined ? { densityKgPerSquareMeter: authored.massKg / areaMeters } : {}) },
  }, 'compoundPolygon')
  const proxyLayer = { ...original, parentId: undefined, transform }
  return compiler.compileBodySnapshot({ ...scene, layers: [proxyLayer] }, body, compoundSourceGeometry(region))
}

/** Align a timed split to its exact fixed tick, or resolve only explicitly
 * named moving Physics Scene colliders as the impact trigger set. */
function compileEvent(input: AppliedFractureBakeInput, eventId: string, clock: SimulationClock,
  source: RigidBodySnapshot, peers: readonly RigidBodySnapshot[], fragments: readonly RigidBodySnapshot[]): RigidFractureEvent {
  let tick = 0, timeMs = 0
  let trigger: NonNullable<RigidFractureEvent['trigger']>
  if (input.trigger.kind === 'time') {
    const requested = input.trigger.timeMs
    tick = Math.round(requested / clock.stepDurationMs)
    if (!Number.isFinite(requested) || tick < 1 || tick > clock.totalTicks || Math.abs(clock.timeMsForTick(tick) - requested) > 1e-7) {
      throw new Error('Choose a fracture time on a fixed solver tick inside the bake range.')
    }
    timeMs = clock.timeMsForTick(tick)
    trigger = { kind: 'time' }
  } else {
    const colliderBodyIds = input.trigger.colliderLayerIds.map(id => {
      const peer = peers.find(body => body.layerId === id && body.motionType !== 'static')
      if (!peer) throw new Error('Choose a Dynamic or Kinematic Physics Scene body to trigger impact.')
      return peer.bodyId
    })
    trigger = { kind: 'impact', colliderBodyIds, minimumRelativeNormalSpeedPxPerSecond: input.trigger.minimumRelativeNormalSpeedPxPerSecond }
  }
  return { id: eventId, tick, timeMs, sourceBodyId: source.bodyId, fragmentBodyIds: fragments.map(body => body.bodyId),
    trigger, waitForTrigger: input.waitForTrigger,
    ...(input.radialImpulse ? { radialImpulse: { ...input.radialImpulse, centerWorldPx: { ...input.radialImpulse.centerWorldPx } } } : {}) }
}
