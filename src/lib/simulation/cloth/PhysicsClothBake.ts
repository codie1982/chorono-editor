import { createMeshDeformationBakeRecipe, type MeshDeformationBakePreview,
  type MeshDeformationBakeRecipe } from '@/lib/bake/adapters/MeshDeformationBakeAdapter'
import type { BakePreparationContext } from '@/lib/bake/BakeContracts'
import { Mesh2DTopologyValidator } from '@/lib/geometry/mesh2d'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { isMesh2DPinSelectionCurrent } from '@/lib/mesh2d/Mesh2DAuthoring'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { ChronoScene } from '@/lib/types'
import type { Mesh2DGeometry, Mesh2DSource } from '@/lib/types/mesh2d'
import type { PhysicsClothAuthoring, PhysicsWorldSettings } from '@/lib/types/physics'
import {
  capturePlanarDeformationFrame, capturePlanarDeformationWorld, capturePlanarPinMotion,
  type PlanarDeformationFrame, type PlanarPinMotion,
} from '../deformation/PlanarDeformationSource'
import { preparePlanarDeformationBake } from '../deformation/preparePlanarDeformationBake'
import type { EnvironmentAcceleration2D } from '../SceneEnvironment2D'
import type { Xpbd2DCollider } from '../xpbd'
import { assertPhysicsCloth, isPhysicsClothMesh } from './PhysicsClothAuthoring'
import { runPhysicsCloth, XPBD_CLOTH_SOLVER_VERSION } from './ClothSimulationExecutor'

/** Detached world snapshot for a cloth job. Original local positions, vertex
 * order, UVs and triangle indices remain the authority for playback. */
export interface PhysicsClothBakeRecipe extends PlanarDeformationFrame {
  readonly kind: 'physics-cloth'
  readonly source: { readonly kind: 'physics-cloth'; readonly ownerId: string; readonly revision: string }
  readonly layerId: string
  readonly cloth: PhysicsClothAuthoring
  readonly world: PhysicsWorldSettings
  readonly geometry: Mesh2DGeometry
  readonly meshSource: Mesh2DSource
  readonly meshRecipe: MeshDeformationBakeRecipe
  readonly pinVertexIds: readonly string[]
  readonly pinMotion?: PlanarPinMotion
  readonly colliders: readonly Xpbd2DCollider[]
  readonly accelerations: readonly EnvironmentAcceleration2D[]
}

const MAX_CLOTH_SOLVER_WORK = 40_000_000
const MAX_CLOTH_OUTPUT_BYTES = 48 * 1024 ** 2
const topologyValidator = new Mesh2DTopologyValidator()

/** Capture a fixed-topology Cloth source and shared Physics Scene inputs.
 * The setup rejects a live geometry writer or stale stable-ID pin binding,
 * while material and texture edits can proceed independently. */
export function compilePhysicsClothBake(scene: ChronoScene, id: string): PhysicsClothBakeRecipe {
  const physics = scene.physics?.world
  const cloth = physics?.cloths?.find(item => item.id === id)
  if (!physics || !cloth) throw new Error('Choose a Cloth source in this Physics Scene.')
  assertPhysicsCloth(cloth)
  const index = new LayerIndex(scene.layers)
  const layer = index.get(cloth.layerId)
  const mesh = layer?.mesh2d
  if (!layer || !mesh || !isPhysicsClothMesh(layer) || layer.modifierStack?.modifiers.some(item => item.enabled)) {
    throw new Error('Choose a fixed-topology Mesh2D for Cloth.')
  }
  if (!isMesh2DPinSelectionCurrent(layer)) throw new Error('Cloth pin selection is outdated. Select the pins again.')
  const drivenGeometry = (path: string) => path === 'mesh2d.geometry' || path.startsWith('mesh2d.geometry.')
  const prefix = `layers.${layer.id}.`
  if (Object.keys(layer.paramBindings ?? {}).some(drivenGeometry) || Object.keys(layer.propertyExpressions?.fields ?? {}).some(drivenGeometry)
    || scene.timelines.some(item => item.tracks.some(track => track.keyframes.length > 0
      && track.target.startsWith(prefix) && drivenGeometry(track.target.slice(prefix.length))))) {
    throw new Error('Cloth needs static rest geometry. Clear existing mesh motion drivers first.')
  }
  const { geometry } = mesh
  if (!topologyValidator.validate(geometry).valid) throw new Error('Cloth requires valid nondegenerate Mesh2D triangles.')
  const { world, timeline, clock, colliders, accelerations } = capturePlanarDeformationWorld(scene, physics, index)
  const vertices = geometry.topology.vertexIds.length
  const estimatedPerIteration = vertices * (colliders.length + 2) + geometry.topology.triangleIndices.length * 2
  if (clock.totalTicks * cloth.iterations * estimatedPerIteration > MAX_CLOTH_SOLVER_WORK
    || clock.sampleCount * (vertices + 1) * 8 > MAX_CLOTH_OUTPUT_BYTES) {
    throw new RangeError('Cloth bake exceeds the solver or sample budget. Reduce grid density, iterations, or range.')
  }
  const basis = capturePlanarDeformationFrame(scene, layer, index, 'Cloth')
  const pinVertexIds = mesh.pins?.vertexIds ?? []
  const pinMotion = cloth.pinTargetLayerId && pinVertexIds.length
    ? capturePlanarPinMotion(scene, cloth.pinTargetLayerId, timeline, index, 'Cloth') : undefined
  const inputs = { cloth, world, ...basis, meshSource: mesh.source, pinVertexIds, pinMotion, colliders, accelerations }
  const sourceVersion = hashCanonicalRecords(XPBD_CLOTH_SOLVER_VERSION, [physics.id, canonicalJson(inputs)])
  const meshRecipe = createMeshDeformationBakeRecipe({ layerId: layer.id, geometry, componentCount: 2,
    sampleTimesMs: Array.from(clock.sampleTimesMs()), solverVersion: XPBD_CLOTH_SOLVER_VERSION, sourceVersion })
  return { kind: 'physics-cloth', source: { kind: 'physics-cloth', ownerId: id, revision: meshRecipe.sourceRecipeHash },
    layerId: layer.id, geometry, meshRecipe, ...inputs }
}

/** Freshness is checked against rest geometry, pins, fields and timing without
 * resampling. Existing appearance edits are never a solver dependency. */
export function isPhysicsClothBakeCurrent(scene: ChronoScene, recipe: PhysicsClothBakeRecipe): boolean {
  try { return compilePhysicsClothBake(scene, recipe.cloth.id).source.revision === recipe.source.revision }
  catch { return false }
}

/** Retain a clip through the shared fixed-topology encoding and memory owner. */
export function preparePhysicsClothBake(recipe: PhysicsClothBakeRecipe,
  context: BakePreparationContext): Promise<MeshDeformationBakePreview> {
  return preparePlanarDeformationBake(recipe, context, 'Cloth', () => runPhysicsCloth(recipe, context))
}
