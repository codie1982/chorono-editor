import { SimulationClock } from '@/lib/simulation/SimulationClock'
import { FractureBondGraphValidator } from '@/lib/fracture/FractureBondGraphValidator'
import { FractureBondActionSchedule } from '@/lib/fracture/FractureBondActionSchedule'
import type { RigidBodyBakeRecipe } from '@/lib/types/physics'

/**
 * Validates atomic body-replacement events independently from geometry authoring.
 *
 * Events must land on a fixed solver tick, be strictly ordered, own distinct
 * fragment bodies, and match every activation descriptor. A source may be a
 * root body or a fragment produced by an earlier event, but it can be consumed
 * only once. This explicit active-body walk is the FRACTURE3 parent→child
 * contract and prevents a child from activating before its parent exists.
 */
export function assertRigidFractureEvents(
  recipe: RigidBodyBakeRecipe,
  options: { readonly requireRealized?: boolean } = {},
): void {
  const events = recipe.fractureEvents ?? []
  if (events.length > 32) throw new RangeError('Rigid fracture event budget exceeded')
  if (recipe.appliedFracture) assertAppliedBinding(recipe)
  const clock = new SimulationClock(recipe)
  const bodyById = new Map(recipe.bodies.map(body => [body.bodyId, body]))
  const eventIds = new Set<string>(), ownedFragments = new Set<string>()
  const activeBodies = new Set(recipe.bodies.filter(body => !body.activation).map(body => body.bodyId))
  const consumedSources = new Set<string>()
  let previousTick = 0
  events.forEach(event => {
    if (!event.id || eventIds.has(event.id)) throw new Error(`Rigid fracture event id is missing or duplicated: ${event.id}`)
    eventIds.add(event.id)
    const unresolvedImpact = event.trigger?.kind === 'impact' && event.tick === 0
      && event.timeMs === 0 && !event.realization
    const missed = event.outcome === 'not-triggered' && !!recipe.appliedFracture && unresolvedImpact
    if (event.outcome !== undefined && !missed) throw new Error(`Fracture event ${event.id} has an invalid outcome`)
    if (options.requireRealized && unresolvedImpact && !missed) {
      throw new Error(`Impact fracture event ${event.id} was not realized by the simulation`)
    }
    if (!unresolvedImpact && (!Number.isSafeInteger(event.tick) || event.tick <= previousTick || event.tick > clock.totalTicks
      || Math.abs(clock.timeMsForTick(event.tick) - event.timeMs) > 1e-7)) {
      throw new Error(`Rigid fracture event ${event.id} is not aligned to an ordered fixed tick`)
    }
    if (!unresolvedImpact) previousTick = event.tick
    const source = bodyById.get(event.sourceBodyId)
    if (!source || source.motionType !== 'dynamic' || !activeBodies.has(source.bodyId)
      || consumedSources.has(source.bodyId)) {
      throw new Error(`Rigid fracture source is invalid: ${event.sourceBodyId}`)
    }
    consumedSources.add(source.bodyId)
    assertTrigger(event, bodyById, source.bodyId, unresolvedImpact, !!recipe.appliedFracture)
    assertExplosion(event)
    assertAppliedImpulse(event, !!recipe.appliedFracture)
    if (event.fragmentBodyIds.length < 2 || event.fragmentBodyIds.length > 256
      || new Set(event.fragmentBodyIds).size !== event.fragmentBodyIds.length) {
      throw new Error(`Rigid fracture event ${event.id} has an invalid fragment set`)
    }
    event.fragmentBodyIds.forEach(bodyId => {
      const body = bodyById.get(bodyId)
      if (!body || body.motionType !== 'dynamic' || !['convexPolygon', 'compoundPolygon'].includes(body.collider)
        || body.activation?.kind !== 'fractureFragment' || body.activation.eventId !== event.id
        || body.activation.sourceBodyId !== source.bodyId || ownedFragments.has(bodyId)
        || activeBodies.has(bodyId)) {
        throw new Error(`Rigid fracture fragment is invalid: ${bodyId}`)
      }
      ownedFragments.add(bodyId)
    })
    activeBodies.delete(source.bodyId)
    event.fragmentBodyIds.forEach(bodyId => activeBodies.add(bodyId))
  })
  recipe.bodies.filter(body => body.activation).forEach(body => {
    if (!ownedFragments.has(body.bodyId)) throw new Error(`Rigid fragment has no owning event: ${body.bodyId}`)
  })
  assertClusters(recipe, events)
  assertBondBreakEvents(recipe)
}

/** Keep the applied profile explicitly scoped to one complete generation
 * and an invertible, positive-uniform borrowing frame. */
function assertAppliedBinding(recipe: RigidBodyBakeRecipe): void {
  const binding = recipe.appliedFracture!
  const event = recipe.fractureEvents?.[0]
  if (binding.schemaVersion !== 1 || typeof binding.worldId !== 'string' || !binding.worldId || binding.worldId.length > 256
    || typeof binding.generationId !== 'string' || !/^[\w-]{1,110}$/.test(binding.generationId)
    || typeof binding.topologyHash !== 'string' || !/^[0-9a-f]{16}$/.test(binding.topologyHash)
    || binding.groupLayerId !== binding.generationId + '-group' || !event || recipe.fractureEvents?.length !== 1
    || recipe.bodies.length > 512
    || event.id !== binding.generationId + ':event' || !event.trigger || event.explosion
    || recipe.fractureAppearance || recipe.fractureHierarchy || typeof event.waitForTrigger !== 'boolean'
    || !Number.isFinite(binding.groupAngleDeg) || !Array.isArray(binding.worldToGroup)
    || binding.worldToGroup.length !== 6 || !binding.worldToGroup.every(Number.isFinite)) {
    throw new Error('Invalid applied fracture recipe binding')
  }
  const [a, b, c, d] = binding.worldToGroup
  const scale = Math.hypot(a, b)
  const angle = -binding.groupAngleDeg * Math.PI / 180
  if (!(scale > 0) || Math.abs(d - a) > scale * 1e-7 || Math.abs(c + b) > scale * 1e-7
    || Math.abs(a / scale - Math.cos(angle)) > 1e-7 || Math.abs(b / scale - Math.sin(angle)) > 1e-7) {
    throw new Error('Applied fracture frame must be positive and uniformly scaled')
  }
}

function assertClusters(
  recipe: RigidBodyBakeRecipe,
  events: readonly NonNullable<RigidBodyBakeRecipe['fractureEvents']>[number][],
): void {
  const clusters = recipe.fractureClusters ?? []
  if (clusters.length > events.length) throw new RangeError('Rigid fracture cluster budget exceeded')
  const eventIds = new Set<string>()
  clusters.forEach(cluster => {
    if (cluster.strategy !== 'compoundBody' || eventIds.has(cluster.eventId)) {
      throw new Error(`Rigid fracture cluster is invalid: ${cluster.eventId}`)
    }
    eventIds.add(cluster.eventId)
    const event = events.find(candidate => candidate.id === cluster.eventId)
    if (!event || event.explosion) throw new Error(`Rigid fracture cluster event is invalid: ${cluster.eventId}`)
    new FractureBondGraphValidator().validatePortable(cluster.graph)
    const actions = new FractureBondActionSchedule().compile(cluster.graph, new SimulationClock(recipe), {
      forcedBreaks: cluster.forcedBreaks,
      damageResets: cluster.damageResets,
    })
    if (JSON.stringify(actions.forcedBreaks) !== JSON.stringify(cluster.forcedBreaks ?? [])
      || JSON.stringify(actions.damageResets) !== JSON.stringify(cluster.damageResets ?? [])) {
      throw new Error(`Rigid fracture cluster actions are not canonical: ${cluster.eventId}`)
    }
    const fragmentLayerIds = event.fragmentBodyIds.map(bodyId => (
      recipe.bodies.find(body => body.bodyId === bodyId)?.layerId
    )).sort()
    if (cluster.graph.generationId !== cluster.eventId.replace(/:event$/, '')
      || JSON.stringify(cluster.graph.fragmentIds) !== JSON.stringify(fragmentLayerIds)) {
      throw new Error(`Rigid fracture cluster ownership is stale: ${cluster.eventId}`)
    }
  })
}

function assertBondBreakEvents(recipe: RigidBodyBakeRecipe): void {
  const realized = recipe.fractureBondBreakEvents ?? []
  if (realized.length > 100_000) throw new RangeError('Rigid fracture bond event budget exceeded')
  const clock = new SimulationClock(recipe)
  const bodyIds = new Set(recipe.bodies.map(body => body.bodyId))
  const seen = new Set<string>()
  let previousTick = 0
  realized.forEach(event => {
    const cluster = recipe.fractureClusters?.find(candidate => candidate.graph.graphId === event.graphId)
    const activation = recipe.appliedFracture ? recipe.fractureEvents?.find(candidate => candidate.id === cluster?.eventId) : undefined
    const bond = cluster?.graph.bonds.find(candidate => candidate.bondId === event.bondId)
    const expectedBodyIds = bond ? [bond.fragmentAId, bond.fragmentBId].map(layerId => (
      recipe.bodies.find(body => body.layerId === layerId)?.bodyId
    )).sort() : []
    if (!bond || seen.has(event.bondId) || !Number.isSafeInteger(event.tick)
      || event.tick < previousTick || event.tick < 1 || event.tick > clock.totalTicks
      || (activation && (activation.outcome === 'not-triggered' || event.tick < activation.tick))
      || Math.abs(clock.timeMsForTick(event.tick) - event.timeMs) > 1e-7
      || event.fragmentBodyIds.length !== 2 || event.fragmentBodyIds.some(id => !bodyIds.has(id))
      || JSON.stringify(event.fragmentBodyIds) !== JSON.stringify(expectedBodyIds)
      || !Number.isFinite(event.load) || event.load < 0
      || !Number.isFinite(event.accumulatedDamage) || event.accumulatedDamage < 0
      || !['impulse', 'damage', 'forced'].includes(event.reason)
      || !event.componentIds.length || event.componentIds.some(id => !id)) {
      throw new Error(`Rigid fracture bond event is invalid: ${event.bondId}`)
    }
    seen.add(event.bondId)
    previousTick = event.tick
  })
}

function assertTrigger(
  event: NonNullable<RigidBodyBakeRecipe['fractureEvents']>[number],
  bodyById: ReadonlyMap<string, RigidBodyBakeRecipe['bodies'][number]>,
  sourceBodyId: string,
  unresolvedImpact: boolean,
  applied: boolean,
): void {
  if (!event.trigger || event.trigger.kind === 'time') {
    if (event.realization) throw new Error(`Timed fracture event ${event.id} has impact evidence`)
    return
  }
  const trigger = event.trigger
  if (!Number.isFinite(trigger.minimumRelativeNormalSpeedPxPerSecond)
    || trigger.minimumRelativeNormalSpeedPxPerSecond <= 0
    || !trigger.colliderBodyIds.length
    || new Set(trigger.colliderBodyIds).size !== trigger.colliderBodyIds.length
    || trigger.colliderBodyIds.some(bodyId => {
      const body = bodyById.get(bodyId)
      return bodyId === sourceBodyId || !body || !!body.activation || (applied ? body.motionType === 'static' : body.motionType !== 'static')
    })) {
    throw new Error(`Impact fracture event ${event.id} has an invalid trigger`)
  }
  if (unresolvedImpact) return
  const realization = event.realization
  if (!realization || realization.kind !== 'impact'
    || !trigger.colliderBodyIds.includes(realization.contactBodyId)
    || realization.relativeNormalSpeedPxPerSecond + 1e-7 < trigger.minimumRelativeNormalSpeedPxPerSecond
    || !finitePoint(realization.contactPointPx) || !finitePoint(realization.contactNormal)) {
    throw new Error(`Impact fracture event ${event.id} has invalid realization evidence`)
  }
}

/** Validate the bounded, unit-bearing impulse profile and initial hold flag. */
function assertAppliedImpulse(event: NonNullable<RigidBodyBakeRecipe['fractureEvents']>[number], applied: boolean): void {
  const value = event.radialImpulse
  if (!applied && (event.waitForTrigger !== undefined || value)) {
    throw new Error('Held or radial fracture settings require applied geometry')
  }
  if (value && (!value.centerWorldPx || !finitePoint(value.centerWorldPx)
    || !Number.isFinite(value.radiusPx) || value.radiusPx <= 0
    || !Number.isFinite(value.impulseNewtonSeconds) || value.impulseNewtonSeconds <= 0
    || !Number.isFinite(value.falloff) || value.falloff <= 0)) {
    throw new Error(`Fracture radial impulse ${event.id} is invalid`)
  }
}

function assertExplosion(event: NonNullable<RigidBodyBakeRecipe['fractureEvents']>[number]): void {
  const value = event.explosion
  if (!value) return
  if (!finitePoint(value.centerLocalOffsetPx) || !Number.isFinite(value.directionDeg)
    || ![value.radialVelocityPxPerSecond, value.directionalVelocityPxPerSecond, value.spinVelocityDegPerSecond]
      .every(item => Number.isFinite(item) && item >= 0)
    || !Number.isFinite(value.variation) || value.variation < 0 || value.variation > 1
    || !Number.isSafeInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff
    || value.radialVelocityPxPerSecond + value.directionalVelocityPxPerSecond + value.spinVelocityDegPerSecond <= 0) {
    throw new Error(`Fracture explosion ${event.id} is invalid`)
  }
}

function finitePoint(value: { readonly x: number; readonly y: number }): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y)
}
