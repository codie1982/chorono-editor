import { emptyScene, newRectLayer } from '@/lib/defaults'
import { PhysicsBakeRecipeFactory } from '@/lib/physics/PhysicsBakeRecipeFactory'
import type { RigidBodySolverEvent } from '@/lib/physics/PhysicsBackend'
import { hashRigidBodyBakeRecipe, RigidBodySceneCompiler } from '@/lib/physics/RigidBodySceneCompiler'
import type { ChronoScene, Layer } from '@/lib/types'
import type { RigidBodyAuthoring, RigidBodyBakeRecipe } from '@/lib/types/physics'

const material = { densityKgPerSquareMeter: 8, friction: .2, restitution: 0, airFriction: .01 }

function authored(layerId: string, motionType: 'dynamic' | 'static'): RigidBodyAuthoring {
  return { layerId, motionType, collider: 'rectangle', material,
    initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0 }
}

/** Shared deterministic falling-box scene for adapter and commit tests. */
export function rigidBakeFixture(): { scene: ChronoScene; box: Layer; floor: Layer; recipe: RigidBodyBakeRecipe } {
  const box = { ...newRectLayer(), id: 'box', size: { width: 100, height: 100 },
    transform: { x: 400, y: 50, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 50, anchorY: 50 } }
  const floor = { ...newRectLayer(), id: 'floor', size: { width: 800, height: 40 },
    transform: { x: 50, y: 400, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 400, anchorY: 20 } }
  const base = emptyScene()
  const scene = { ...base, composition: { ...base.composition, width: 900, height: 500, durationMs: 3000, frameRate: 30 },
    layers: [box, floor], timelines: [{ id: 'main', durationMs: 3000, autoplay: false, loop: false, tracks: [], layerIds: [] }] }
  const recipe = new RigidBodySceneCompiler().compile(scene, {
    timelineId: 'main', startTimeMs: 0, durationMs: 3000, stepHz: 120, sampleFps: 30,
    pixelsPerMeter: 100, gravityMetersPerSecondSquared: { x: 0, y: 9.81 },
    bodies: [authored('box', 'dynamic'), authored('floor', 'static')],
  })
  return { scene, box, floor, recipe }
}

/** 100 Hz fixed ticks, 20 fps regular samples. Simulated transitions at
 * ticks 2 and 7 test distinct inserted rows; a fracture and a bond break
 * share tick 2. The same valid body/bond descriptors serve the Worker tests. */
export function rigidAppliedFractureScheduleFixture(): {
  recipe: RigidBodyBakeRecipe; events: readonly RigidBodySolverEvent[]
} {
  const fixture = rigidBakeFixture()
  const scene = { ...fixture.scene, layers: fixture.scene.layers.map(layer => layer.id === 'box'
    ? { ...layer, style: { ...layer.style, cornerRadius: 0 } } : layer) }
  const prepared = new PhysicsBakeRecipeFactory().compileVoronoi(scene, {
    sourceLayerId: 'box', timelineId: 'main', durationMs: 100, fractureTimeMs: 20,
    generationId: 'pose-schedule', fragmentCount: 3, seed: 42, stepHz: 100, sampleFps: 20, cluster: {},
  })
  const { recipeHash: _priorHash, ...source } = prepared.recipe
  const profile: Omit<RigidBodyBakeRecipe, 'recipeHash'> = {
    ...source, appliedFracture: {
      schemaVersion: 1, worldId: 'fixture-world', generationId: prepared.generation.generationId,
      topologyHash: prepared.generation.topologyHash, groupLayerId: prepared.generation.generationId + '-group',
      worldToGroup: [1, 0, 0, 1, 0, 0], groupAngleDeg: 0,
    },
    fractureEvents: source.fractureEvents?.map(event => ({ ...event, waitForTrigger: true })),
  }
  const recipe = { ...profile, recipeHash: hashRigidBodyBakeRecipe(profile) }
  const fracture = recipe.fractureEvents![0]
  const graph = recipe.fractureClusters![0].graph
  const bondEvents = [2, 7].map((tick, index): RigidBodySolverEvent => {
    const { bondId, fragmentAId, fragmentBId } = graph.bonds[index]
    const bodyIds = [fragmentAId, fragmentBId].map(layerId => recipe.bodies.find(body => body.layerId === layerId)!.bodyId).sort()
    return {
      kind: 'bond-break', tick, timeMs: tick * 10, bodyIds,
      bondBreak: { graphId: graph.graphId, bondId, load: 1, accumulatedDamage: 1, reason: 'impulse', componentIds: ['fixture-component'] },
    }
  })
  return { recipe, events: [
    { kind: 'fracture', tick: 2, timeMs: 20, bodyIds: [fracture.sourceBodyId], fracture: { eventId: fracture.id, triggerKind: 'time' } },
    bondEvents[0],
    { kind: 'sleep-start', tick: 3, timeMs: 30, bodyIds: [fracture.sourceBodyId] },
    bondEvents[1],
  ] }
}
