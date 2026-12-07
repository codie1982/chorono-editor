import type { ChronoScene, Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { Matrix2D } from '../../geometry/Matrix2D'
import { meshModifierRestIdentity } from '../../modifiers'
import { assertMeshSkin2D } from './SkinWeights'
import { requireSkinBones, skinLayerMatrix } from './SkinBinding'
import { evaluateSkinPositions } from './SkinEvaluation'
import { isMesh2DPinSelectionCurrent } from '../Mesh2DAuthoring'

export interface MeshSkinDiagnostic {
  readonly status: 'unbound' | 'ready' | 'invalid' | 'stale' | 'missingBone' | 'singular' | 'clipConflict'
  readonly message?: string
  readonly unweighted?: number
}

/** Diagnose evaluated or authored data without mutation. Optional frame
 * overrides inspect animated bone/mesh transforms before live deformation;
 * this catches singular output frames even when the source pose is valid.
 * Missing bones/stale rest remain saveable; invalid records fail admission. */
export function inspectMeshSkin(layer: Layer, layers: readonly Layer[], overrides?: OverrideMap): MeshSkinDiagnostic {
  const mesh = layer.mesh2d, skin = mesh?.skin
  if (!mesh || !skin) return { status: 'unbound' }
  try { assertMeshSkin2D(skin) } catch (error) { return { status: 'invalid', message: String(error) } }
  if (mesh.deformation) return { status: 'clipConflict', message: 'Clear the absolute deformation clip or live skin.' }
  if (mesh.geometry.topology.topologyHash !== skin.topologyHash || meshModifierRestIdentity(mesh.geometry) !== skin.restIdentity
    || mesh.geometry.topology.vertexIds.length !== skin.vertices.length
    || skin.vertices.some((vertex, i) => vertex.vertexId !== mesh.geometry.topology.vertexIds[i])) return { status: 'stale', message: 'Mesh rest geometry changed. Rebind skin.' }
  try { requireSkinBones(layer, layers, skin.bones.map(b => b.layerId)) } catch (error) { return { status: 'missingBone', message: String(error) } }
  if (Math.abs(skinLayerMatrix(layer, overrides).determinant()) < 1e-9 || skin.bones.some(bone => {
    const m = skinLayerMatrix(layers.find(l => l.id === bone.layerId)!, overrides)
    return Math.abs(m.determinant()) < 1e-9
  })) return { status: 'singular', message: 'Mesh or bone has a singular transform.' }
  return { status: 'ready', unweighted: skin.vertices.filter(v => !v.influences.length).length }
}

// Marks only immutable transient projections; no source, buffer or history is
// retained. Repeated render/bounds materialization cannot skin a frame twice.
const projected = new WeakSet<ChronoScene>()

/** Apply live skin after Timeline/link/IK materialization. Parent coordinates
 * cancel for sibling rigs; ancestor movement is applied once by the existing
 * compositor. Failed bindings remain at rest with explicit inspector/export
 * diagnostics. Absolute clips are exclusive. Source geometry is never changed. */
export function projectMeshSkins(scene: ChronoScene): ChronoScene {
  if (projected.has(scene) || !scene.layers.some(l => l.mesh2d?.skin)) return scene
  const layers = scene.layers.map(layer => {
    const mesh = layer.mesh2d, skin = mesh?.skin
    if (!mesh || !skin || inspectMeshSkin(layer, scene.layers).status !== 'ready') return layer
    const inverse = skinLayerMatrix(layer).invert()
    const palette = new Map(skin.bones.map(bone => [bone.layerId,
      inverse.multiply(skinLayerMatrix(scene.layers.find(l => l.id === bone.layerId)!)).multiply(new Matrix2D(...bone.inverseBind))]))
    const pins = mesh.pins?.vertexIds.length && isMesh2DPinSelectionCurrent(layer) ? new Set(mesh.pins.vertexIds) : undefined
    return { ...layer, mesh2d: { ...mesh, geometry: { ...mesh.geometry, positions: evaluateSkinPositions(mesh.geometry, skin, palette, pins) } } }
  })
  const result = { ...scene, layers }
  projected.add(result)
  return result
}
