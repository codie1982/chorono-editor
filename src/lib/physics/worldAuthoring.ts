import type { RigidBakeRecipeInput } from './PhysicsBakeRecipeFactory'
import { isPhysicsHelperKind } from '@/lib/geometry/guides/physicsHelper'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsWorldAuthoring, PhysicsWorldBody, PhysicsWorldSettings } from '@/lib/types/physics'
import { assertRigidBodyMaterial, assertRigidBodyPolicies, DEFAULT_RIGID_BODY_MATERIAL, getRigidBodyCollider } from './RigidBodyLayerCompiler'
import { assertPhysicsRope, MAX_PHYSICS_ROPES } from '@/lib/simulation/rope/PhysicsRopeAuthoring'
import { assertPhysicsCloth, MAX_PHYSICS_CLOTHS } from '@/lib/simulation/cloth/PhysicsClothAuthoring'
import { assertPhysicsFluid, MAX_PHYSICS_FLUIDS } from '@/lib/simulation/fluid/PhysicsFluidAuthoring'
import { assertPhysicsGas, MAX_PHYSICS_GASES } from '@/lib/simulation/gas/PhysicsGasAuthoring'

/** Maximum matches the existing persisted solver snapshot budget. */
const WORLD_BODY_LIMIT = 512

export type PhysicsWorldEdit =
  | { readonly kind: 'create'; readonly timelineId?: string }
  | { readonly kind: 'add'; readonly layerId: string; readonly motionType: PhysicsWorldBody['motionType'] }
  | { readonly kind: 'update'; readonly body: PhysicsWorldBody }
  | { readonly kind: 'remove'; readonly layerId: string }
  | { readonly kind: 'helper'; readonly helperId: string; readonly enabled: boolean }
  | { readonly kind: 'settings'; readonly settings: PhysicsWorldSettings }

/** Applies one explicit authoring edit in source space. Only Add checks current
 * collider eligibility. Persisted rows can outlive a missing/ineligible layer
 * so the editor can diagnose and remove it, without rebinding it implicitly.
 * This operation neither prepares geometry nor runs the simulation.
 */
export function applyPhysicsWorldEdit(scene: ChronoScene, edit: PhysicsWorldEdit): PhysicsWorldAuthoring {
  const world = scene.physics?.world
  if (edit.kind === 'create') {
    if (world) throw new Error('This composition already has a Physics Scene.')
    return { schemaVersion: 1, id: 'physics-scene', bodies: [],
      settings: physicsWorldSettings(scene, edit.timelineId) }
  }
  if (!world) throw new Error('Create a Physics Scene before editing bodies.')
  if (edit.kind === 'settings') {
    const next = { ...world, settings: { ...edit.settings } }
    assertPhysicsWorld(next)
    return next
  }
  if (edit.kind === 'helper') {
    const previous = world.helperIds ?? []
    if (edit.enabled && !scene.editorGuides?.helpers?.some(helper => helper.id === edit.helperId && isPhysicsHelperKind(helper.kind))) {
      throw new Error('Choose an existing physics helper.')
    }
    const helperIds = edit.enabled ? Array.from(new Set([...previous, edit.helperId])) : previous.filter(id => id !== edit.helperId)
    const next = { ...world, helperIds }
    assertPhysicsWorld(next)
    return next
  }
  if (edit.kind === 'add') {
    const layer = scene.layers.find(candidate => candidate.id === edit.layerId)
    const collider = layer && getRigidBodyCollider(layer)
    if (!collider) throw new Error('Choose a root rectangle, circle or image with positive uniform scale.')
    const body: PhysicsWorldBody = { layerId: edit.layerId, motionType: edit.motionType, collider,
      material: { ...DEFAULT_RIGID_BODY_MATERIAL },
      initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0 }
    return checkedWorld(world, [...world.bodies, body])
  }
  const layerId = edit.kind === 'update' ? edit.body.layerId : edit.layerId
  if (!world.bodies.some(body => body.layerId === layerId)) throw new Error('This layer is not a Physics Scene member.')
  return checkedWorld(world, edit.kind === 'update'
    ? world.bodies.map(body => body.layerId === layerId ? structuredClone(edit.body) : body)
    : world.bodies.filter(body => body.layerId !== layerId))
}

/** Validate bounded portable fields without resolving scene, solver or assets.
 * Motion is composition px/s and deg/s; density uses kg/m² as in the bake
 * compiler. Duplicate body identity is rejected before publication.
 */
export function assertPhysicsWorld(world: PhysicsWorldAuthoring): void {
  if (!world || world.schemaVersion !== 1 || !validId(world.id)
      || !Array.isArray(world.bodies) || world.bodies.length > WORLD_BODY_LIMIT) {
    throw new Error('Invalid Physics Scene authoring record.')
  }
  if (world.settings !== undefined) validatePhysicsWorldSettings(world.settings)
  const helpers = world.helperIds
  if (helpers !== undefined && (!Array.isArray(helpers) || helpers.length > 256 || !helpers.every(validId)
      || new Set(helpers).size !== helpers.length)) {
    throw new Error('Invalid Physics Scene helper membership.')
  }
  const seen = new Set<string>()
  for (const body of world.bodies) {
    if (!body || !validId(body.layerId) || seen.has(body.layerId)) throw new Error('Invalid or duplicate Physics Scene member.')
    if (!['static', 'dynamic', 'kinematic'].includes(body.motionType)
        || !['rectangle', 'circle', 'convexPolygon', 'compoundPolygon'].includes(body.collider)) {
      throw new Error('Invalid Physics Scene body role or collider.')
    }
    const velocity = body.initialVelocityPxPerSecond
    if (!velocity || ![velocity.x, velocity.y, body.initialAngularVelocityDegPerSecond].every(Number.isFinite)) {
      throw new Error('Physics Scene motion values must be finite.')
    }
    assertRigidBodyMaterial(body.material, body.layerId)
    if (body.massKg !== undefined && (!Number.isFinite(body.massKg) || body.massKg <= 0)) {
      throw new Error('Physics body mass must be positive and finite.')
    }
    assertRigidBodyPolicies(body)
    seen.add(body.layerId)
  }
  if (world.ropes !== undefined) {
    if (!Array.isArray(world.ropes) || world.ropes.length > MAX_PHYSICS_ROPES) throw new Error('Invalid Physics Scene Rope list.')
    const ropeIds = new Set<string>()
    for (const rope of world.ropes) {
      assertPhysicsRope(rope)
      if (seen.has(rope.layerId) || ropeIds.has(rope.id)) throw new Error('Duplicate Physics Scene Rope identity or layer.')
      seen.add(rope.layerId)
      ropeIds.add(rope.id)
    }
  }
  if (world.cloths !== undefined) {
    if (!Array.isArray(world.cloths) || world.cloths.length > MAX_PHYSICS_CLOTHS) throw new Error('Invalid Physics Scene Cloth list.')
    const clothIds = new Set<string>()
    for (const cloth of world.cloths) {
      assertPhysicsCloth(cloth)
      if (seen.has(cloth.layerId) || clothIds.has(cloth.id)) throw new Error('Duplicate Cloth identity or active mesh simulation.')
      seen.add(cloth.layerId)
      clothIds.add(cloth.id)
    }
  }
  if (world.fluids !== undefined) {
    if (!Array.isArray(world.fluids) || world.fluids.length > MAX_PHYSICS_FLUIDS) throw new Error('Invalid Physics Scene Liquid list.')
    const fluidIds = new Set<string>()
    for (const fluid of world.fluids) {
      assertPhysicsFluid(fluid)
      if (seen.has(fluid.layerId) || fluidIds.has(fluid.id)) throw new Error('Duplicate Physics Scene Liquid identity or layer.')
      seen.add(fluid.layerId)
      fluidIds.add(fluid.id)
    }
  }
  if (world.gases !== undefined) {
    if (!Array.isArray(world.gases) || world.gases.length > MAX_PHYSICS_GASES) throw new Error('Invalid Physics Scene Smoke list.')
    const gasIds = new Set<string>()
    for (const gas of world.gases) {
      assertPhysicsGas(gas)
      if (seen.has(gas.layerId) || gasIds.has(gas.id)) throw new Error('Duplicate Physics Scene Smoke identity or layer.')
      seen.add(gas.layerId)
      gasIds.add(gas.id)
    }
  }
}

/** Keep the old world intact when validation rejects any member edit. */
function checkedWorld(world: PhysicsWorldAuthoring, bodies: readonly PhysicsWorldBody[]): PhysicsWorldAuthoring {
  const next = { ...world, bodies }
  assertPhysicsWorld(next)
  return next
}

/** Serialized body references use the existing bounded layer ID convention. */
function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 256
}

/** Area of a supported authored collider, in square metres. Matches the
 * recipe's x-right/y-down positive uniform layer scale and pixels-per-metre.
 * The circle uses the authored radius, independent of tessellation quality.
 */
export function physicsBodyAreaSquareMeters(layer: Layer, pixelsPerMeter: number): number {
  const collider = getRigidBodyCollider(layer)
  if (!collider || !layer.size || !Number.isFinite(pixelsPerMeter) || pixelsPerMeter <= 0) return 0
  const metersPerLocalPixel = layer.transform.scaleX / pixelsPerMeter
  const widthMeters = layer.size.width * metersPerLocalPixel
  return collider === 'circle' ? Math.PI * (widthMeters / 2) ** 2
    : widthMeters * layer.size.height * metersPerLocalPixel
}

/** Converts mass authoring to the solver's density contract without changing
 * persisted body settings. Existing density-only projects retain their value.
 */
export function resolvePhysicsWorldBody(body: PhysicsWorldBody, layer: Layer, pixelsPerMeter: number) {
  const { massKg, ...input } = body
  const collider = getRigidBodyCollider(layer)
  if (!collider || collider !== body.collider) throw new Error('This layer no longer has the selected rigid collider.')
  const resolved = { ...input, collider, ...(body.motionType === 'static' ? { contactMaterial: 'authored' as const } : {}) }
  if (massKg === undefined) return resolved
  const area = physicsBodyAreaSquareMeters(layer, pixelsPerMeter)
  if (area <= 0) throw new Error('A positive collider area is required to resolve body mass.')
  const material = { ...body.material, densityKgPerSquareMeter: massKg / area }
  assertRigidBodyMaterial(material, body.layerId)
  return { ...resolved, material }
}

/** Resolves saved timing and environment units before preview. Missing saved
 * timeline references stay explicit so reopening cannot redirect a bake. Drafts
 * without stored timing borrow the current or first valid scene timeline.
 */
export function physicsWorldSettings(scene: ChronoScene, selectedTimelineId?: string): PhysicsWorldSettings {
  const saved = scene.physics?.world?.settings
  if (saved) return saved
  const timeline = scene.timelines.find(candidate => candidate.id === selectedTimelineId) ?? scene.timelines[0]
  return { timelineId: timeline?.id ?? '', startTimeMs: 0,
    durationMs: Math.max(1, timeline?.durationMs ?? 3000), stepHz: 120, sampleFps: 30,
    pixelsPerMeter: 100, gravityX: 0, gravityY: 9.81 }
}

/** Resolve the saved world against current layer geometry and timing. This
 * prepares the native recipe inputs only; the existing job owner runs the solver.
 * Missing references fail explicitly and optional mass resolves to kg/m².
 */
export function physicsWorldBakeInput(scene: ChronoScene, selectedTimelineId?: string): RigidBakeRecipeInput {
  const world = scene.physics?.world
  if (!world?.bodies.some(body => body.motionType === 'dynamic')) throw new Error('Add a Dynamic body to the Physics Scene.')
  const { gravityX, gravityY, ...timing } = physicsWorldSettings(scene, selectedTimelineId)
  return { ...timing, gravity: { x: gravityX, y: gravityY }, environmentHelperIds: world.helperIds,
    bodies: world.bodies.map(body => {
      const layer = scene.layers.find(candidate => candidate.id === body.layerId)
      if (!layer) throw new Error('Physics body source is missing: ' + body.layerId)
      return resolvePhysicsWorldBody(body, layer, timing.pixelsPerMeter)
    }) }
}

/** Writable settings can be adjusted one field at a time. The recipe's
 * SimulationClock validates combined timing/divisibility before preparation. */
function validatePhysicsWorldSettings(settings: PhysicsWorldSettings): void {
  if (!settings || typeof settings.timelineId !== 'string' || settings.timelineId.length > 256
      || ![settings.startTimeMs, settings.durationMs, settings.pixelsPerMeter,
        settings.gravityX, settings.gravityY].every(Number.isFinite)
      || settings.startTimeMs < 0 || settings.durationMs <= 0 || settings.pixelsPerMeter <= 0
      || !Number.isSafeInteger(settings.stepHz) || settings.stepHz < 1 || settings.stepHz > 1000
      || !Number.isSafeInteger(settings.sampleFps) || settings.sampleFps < 1 || settings.sampleFps > 240) {
    throw new Error('Invalid Physics Scene time or world units.')
  }
}
