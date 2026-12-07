import type { Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { getLayerValue } from '../../evaluator'
import { Matrix2D } from '../../geometry/Matrix2D'
import { supportsPivotLink } from '../../rig2d/frame'
import { rigBoneLocalSegment } from '../../rig2d/boneGeometry'
import { meshModifierRestIdentity } from '../../modifiers'
import { assertMeshSkin2D } from './SkinWeights'
import type { MeshSkin2D, MeshSkinBone2D, SkinAffine2D } from './types'

/** TRS in common-parent pixels, including evaluated rig overrides. Does not
 * include parent transforms, which cancel between sibling mesh and bones. */
export function skinLayerMatrix(layer: Layer, overrides: OverrideMap = new Map()): Matrix2D {
  const v = (key: keyof Layer['transform']) => getLayerValue(overrides, layer.id, 'transform.' + key, layer.transform[key])
  return Matrix2D.identity().translate(v('x') + v('anchorX'), v('y') + v('anchorY')).rotate(v('rotationDeg'))
    .scale(v('scaleX'), v('scaleY')).translate(-v('anchorX'), -v('anchorY'))
}

/** Store an immutable Canvas-order matrix without runtime class instances. */
export function skinAffine(matrix: Matrix2D): SkinAffine2D { return [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f] }

/** Require explicit sibling planar controls, matching Link & IK. A skinned
 * mesh cannot be a bone or use path ownership; these would introduce feedback
 * or a second transform writer. Ancestor transforms remain unrestricted. */
export function requireSkinBones(mesh: Layer, layers: readonly Layer[], ids: readonly string[]): Layer[] {
  if (mesh.type !== 'mesh2d' || !mesh.mesh2d || !supportsPivotLink(mesh)) throw new Error('Skin requires an independent Mesh2D without path motion.')
  if (!ids.length || ids.length > 256 || new Set(ids).size !== ids.length) throw new Error('Select 1..256 unique skin bones.')
  return ids.map(id => {
    const bone = layers.find(layer => layer.id === id)
    if (!bone || bone === mesh || bone.id === mesh.id || bone.parentId !== mesh.parentId || !supportsPivotLink(bone) || bone.mesh2d?.skin) {
      throw new Error('Skin bones must be independent unskinned siblings of the mesh.')
    }
    return bone
  })
}

/** Capture inverse binds from the displayed evaluated pose. Rest mesh UV and
 * topology stay unchanged. Existing absolute-position clips must be cleared
 * explicitly. Auto-weighting is separate; a fresh binding is visibly unbound. */
export function bindMeshSkin(mesh: Layer, layers: readonly Layer[], boneIds: readonly string[], overrides: OverrideMap = new Map()): Layer {
  if (mesh.mesh2d?.deformation) throw new Error('Clear the deformation clip before binding a live skin.')
  const bones = requireSkinBones(mesh, layers, boneIds), matrix = skinLayerMatrix(mesh, overrides)
  matrix.invert()
  const bindings: MeshSkinBone2D[] = bones.map(bone => {
    const inverse = skinLayerMatrix(bone, overrides).invert()
    const segment = rigBoneLocalSegment(bone, overrides)
    const child = layers.find(layer => layer.pivotLink2d?.driverId === bone.id && layer.parentId === bone.parentId)
    const origin = segment?.start ?? { x: bone.transform.anchorX, y: bone.transform.anchorY }
    const tip = segment?.end ?? (child ? inverse.applyToPoint(skinLayerMatrix(child, overrides).applyToPoint({ x: child.transform.anchorX, y: child.transform.anchorY }))
      : { x: bone.transform.anchorX + (bone.size?.width || 40), y: bone.transform.anchorY })
    return { layerId: bone.id, inverseBind: skinAffine(inverse.multiply(matrix)), origin, tip }
  })
  const geometry = mesh.mesh2d!.geometry
  const skin: MeshSkin2D = { schemaVersion: 1, topologyHash: geometry.topology.topologyHash, restIdentity: meshModifierRestIdentity(geometry),
    bones: bindings, vertices: geometry.topology.vertexIds.map(vertexId => ({ vertexId, influences: [], envelope: 1 })), lockedBoneIds: [], envelope: 1 }
  assertMeshSkin2D(skin)
  return { ...mesh, mesh2d: { ...mesh.mesh2d!, skin } }
}
