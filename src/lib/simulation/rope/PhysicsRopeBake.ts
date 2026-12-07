import { createMeshDeformationBakeRecipe,
  type MeshDeformationBakePreview, type MeshDeformationBakeRecipe } from '@/lib/bake/adapters/MeshDeformationBakeAdapter'
import type { BakePreparationContext } from '@/lib/bake/BakeContracts'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { ChronoScene } from '@/lib/types'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import type { PhysicsRopeAuthoring, PhysicsWorldSettings } from '@/lib/types/physics'
import type { EnvironmentAcceleration2D } from '../SceneEnvironment2D'
import {
  capturePlanarDeformationFrame, capturePlanarDeformationWorld, capturePlanarPinMotion,
  type PlanarDeformationFrame, type PlanarPinMotion,
} from '../deformation/PlanarDeformationSource'
import { preparePlanarDeformationBake } from '../deformation/preparePlanarDeformationBake'
import type { Xpbd2DCollider } from '../xpbd'
import { assertPhysicsRope } from './PhysicsRopeAuthoring'
import { buildRopeRestGeometry } from './RopeRibbon'
import { runPhysicsRope, XPBD_ROPE_SOLVER_VERSION } from './RopeSimulationExecutor'

export type RopePinMotion = PlanarPinMotion

/** Detached Rope execution input. World coordinates are projected to metres
 * for XPBD and back to the existing source-local ribbon for the clip. */
export interface PhysicsRopeBakeRecipe extends PlanarDeformationFrame {
  readonly kind: 'physics-rope'
  readonly source: { readonly kind: 'physics-rope'; readonly ownerId: string; readonly revision: string }
  readonly layerId: string
  readonly rope: PhysicsRopeAuthoring
  readonly world: PhysicsWorldSettings
  readonly geometry: Mesh2DGeometry
  readonly meshRecipe: MeshDeformationBakeRecipe
  readonly colliders: readonly Xpbd2DCollider[]
  readonly accelerations: readonly EnvironmentAcceleration2D[]
  readonly startMotion?: RopePinMotion
  readonly endMotion?: RopePinMotion
}

const ROPE_MAX_ITERATION_WORK = 32_000_000
const ROPE_MAX_SAMPLE_COUNT = 14_401

/** Capture one explicit Rope member, its static draw frame and collision
 * environment, plus sparse authored endpoint motion from the Physics Scene
 * Timeline. The compiler neither changes source nor allocates solver state. */
export function compilePhysicsRopeBake(scene: ChronoScene, ropeId: string): PhysicsRopeBakeRecipe {
  const physicsWorld = scene.physics?.world
  const rope = physicsWorld?.ropes?.find(item => item.id === ropeId)
  if (!physicsWorld || !rope) throw new Error('Choose a Rope in this Physics Scene.')
  assertPhysicsRope(rope)
  const index = new LayerIndex(scene.layers)
  const { world, timeline, clock, colliders, accelerations } = capturePlanarDeformationWorld(scene, physicsWorld, index)
  if (clock.sampleCount > ROPE_MAX_SAMPLE_COUNT) throw new RangeError('Rope bake exceeds the fixed-topology sample budget.')
  const layer = index.get(rope.layerId)
  const rest = buildRopeRestGeometry(rope)
  const geometry = layer?.mesh2d?.geometry
  if (layer?.type !== 'mesh2d' || !geometry || geometry.topology.topologyHash !== rest.topology.topologyHash
    || geometry.positions.length !== rest.positions.length
    || geometry.positions.some((value, i) => value !== rest.positions[i])) throw new Error('The Rope artwork no longer matches its source ribbon.')
  if (layer.mesh2d?.skin || layer.mesh2d?.spatial || layer.modifierStack?.modifiers.some(item => item.enabled)) {
    throw new Error('Use an undeformed Rope ribbon as the rest geometry.')
  }
  const basis = capturePlanarDeformationFrame(scene, layer, index, 'Rope')
  if (clock.totalTicks * (rope.segments + 1) * rope.iterations * (colliders.length + 2) > ROPE_MAX_ITERATION_WORK) {
    throw new RangeError('Rope solver budget exceeded. Reduce the range, segment count, collider count, or iterations.')
  }
  const startMotion = rope.startPin.kind === 'layer' ? capturePlanarPinMotion(scene, rope.startPin.layerId, timeline, index, 'Rope') : undefined
  const endMotion = rope.endPin.kind === 'layer' ? capturePlanarPinMotion(scene, rope.endPin.layerId, timeline, index, 'Rope') : undefined
  const physicalSource = { rope, world, ...basis, startMotion, endMotion, colliders, accelerations }
  const sourceVersion = hashCanonicalRecords(XPBD_ROPE_SOLVER_VERSION, [physicsWorld.id, canonicalJson(physicalSource)])
  const meshRecipe = createMeshDeformationBakeRecipe({ layerId: layer.id, geometry, componentCount: 2,
    sampleTimesMs: Array.from(clock.sampleTimesMs()), solverVersion: XPBD_ROPE_SOLVER_VERSION, sourceVersion })
  return { kind: 'physics-rope', source: { kind: 'physics-rope', ownerId: ropeId, revision: meshRecipe.sourceRecipeHash },
    layerId: layer.id, geometry, meshRecipe, ...physicalSource }
}

/** Check source plus solver/attachment/environment settings against a live
 * document. Pure material edits can continue during compatible preparation. */
export function isPhysicsRopeBakeCurrent(scene: ChronoScene, recipe: PhysicsRopeBakeRecipe): boolean {
  try { return compilePhysicsRopeBake(scene, recipe.rope.id).source.revision === recipe.source.revision }
  catch { return false }
}

/** Solve Rope through the existing transferable clip preparation pipeline. */
export function preparePhysicsRopeBake(recipe: PhysicsRopeBakeRecipe,
  context: BakePreparationContext): Promise<MeshDeformationBakePreview> {
  return preparePlanarDeformationBake(recipe, context, 'Rope', () => runPhysicsRope(recipe, context))
}
