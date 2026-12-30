import { originalSkinRows } from '../modeling/organic/importedWeights'
import { SkinnedMesh, Mesh, type Object3D } from 'three'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import { IMPORTED_UV_FACE_LIMIT, IMPORTED_UV_POINT_LIMIT, type ImportedUvMesh } from '../uv/importedUvChannels'
import { uvEdgeId } from '../uv/uvTopology'
import type { ModelImportedMaterialSlot, ModelInventory } from '../content/types'

export interface ModelMeshMaterialSlots {
  ownerId: string
  meshId: string
  slots: readonly (ModelImportedMaterialSlot | null)[]
}

/** Tag decoded meshes with their direct glTF owner and slot per Three material
 * index. Slot IDs follow decoded primitive order within that owner and are valid
 * only for the exact asset revision. Geometry and material indices are preserved. */
export function indexModelMaterialSlots(root: Object3D, implicitMaterialId?: string): Pick<ModelInventory, 'materialSlots' | 'uvMeshes'> {
  const uvMeshes = new Map<string, ImportedUvMesh[]>()
  const owners = new Map<string, ModelImportedMaterialSlot[]>()
  const implicit: { ownerId: string; meshId: string; slots: (ModelImportedMaterialSlot | null)[]; index: number }[] = []
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return
    delete mesh.userData.choronoMaterialSlots
    let owner: Object3D | null = mesh
    while (owner && !owner.userData.choronoNode) owner = owner.parent
    const ownerId: string | undefined = owner?.userData.choronoNode
    if (!ownerId) return
    const direct = owners.get(ownerId) ?? []
    const meshes = uvMeshes.get(ownerId) ?? []
    const meshId = `g${meshes.length}`
    const vertexCount = mesh.geometry.getAttribute('position')?.count ?? 0
    const uvSets = MODEL_UV_ATTRIBUTES.flatMap((name, set) => {
      const attribute = mesh.geometry.getAttribute(name)
      return attribute?.itemSize === 2 && attribute.count === vertexCount ? [set] : []
    })
    const index = mesh.geometry.index
    const triangleCount = Math.floor((index?.count ?? vertexCount) / 3)
    const drawVertices = index && uvSets.length && vertexCount <= IMPORTED_UV_POINT_LIMIT ? new Uint32Array(Math.ceil(vertexCount / 32)) : undefined
    if (index && drawVertices) for (let i = 0; i < index.count; i++) {
      const vertex = index.getX(i)
      drawVertices[vertex >>> 5] |= 1 << (vertex & 31)
    }
    let edgeIds: Set<string> | undefined, cornerVertices: Uint16Array | undefined
    if (uvSets.length && vertexCount <= IMPORTED_UV_POINT_LIMIT && triangleCount <= IMPORTED_UV_FACE_LIMIT) {
      edgeIds = new Set<string>()
      if (index) cornerVertices = Uint16Array.from({ length: triangleCount * 3 }, (_, i) => index.getX(i))
      for (let i = 0; i < triangleCount * 3; i += 3) {
        const a = `v${cornerVertices?.[i] ?? i}`, b = `v${cornerVertices?.[i + 1] ?? i + 1}`, c = `v${cornerVertices?.[i + 2] ?? i + 2}`
        edgeIds.add(uvEdgeId(a, b)); edgeIds.add(uvEdgeId(b, c)); edgeIds.add(uvEdgeId(c, a))
      }
    }
    const joints = mesh instanceof SkinnedMesh ? mesh.skeleton?.bones.map(b => b.userData.choronoNode as string) : undefined
    const indices = mesh.geometry.getAttribute('skinIndex'), weights = mesh.geometry.getAttribute('skinWeight')
    const skinJoints = joints?.length && joints.every(id => /^n\d+$/.test(id)) && new Set(joints).size===joints.length
      && indices?.count===vertexCount && weights?.count===vertexCount && indices.itemSize===4 && weights.itemSize===4 ? Object.freeze(joints) : undefined
    meshes.push(Object.freeze({ ...(skinJoints && { skinJoints }), id: meshId, vertexCount, triangleCount, uvSets: Object.freeze(uvSets),
      ...(drawVertices && { drawVertices }), ...(edgeIds && { edgeIds }), ...(cornerVertices && { cornerVertices }) }))
    if(skinJoints)originalSkinRows.set(meshes[meshes.length-1],vertex=>[0,1,2,3].map(slot=>({
      boneId:skinJoints[indices.getComponent(vertex,slot)],weight:weights.getComponent(vertex,slot)
    })))
    uvMeshes.set(ownerId, meshes)
    const materialList = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const slots = materialList.map(material => {
      const materialId: string | undefined = material.userData.choronoMaterial
      if (!materialId || materialId === implicitMaterialId) return null
      const slot = Object.freeze({ id: `p${direct.length}`, materialId, meshId })
      direct.push(slot)
      return slot
    })
    if (direct.length) owners.set(ownerId, direct)
    mesh.userData.choronoMaterialSlots = { ownerId, meshId, slots } satisfies ModelMeshMaterialSlots
    materialList.forEach((material, index) => {
      if (implicitMaterialId && material.userData.choronoMaterial === implicitMaterialId) implicit.push({ ownerId, meshId, slots, index })
    })
  })
  // Append the new default slots after explicit bindings so existing saved
  // material assignations and Texture Sets keep their original pN addresses.
  if (implicitMaterialId) for (const { ownerId, meshId, slots, index } of implicit) {
    const direct = owners.get(ownerId) ?? []
    const slot = Object.freeze({ id: `p${direct.length}`, materialId: implicitMaterialId, meshId })
    slots[index] = slot
    direct.push(slot)
    owners.set(ownerId, direct)
  }
  return {
    materialSlots: Object.freeze(Object.fromEntries(Array.from(owners, ([id, slots]) => [id, Object.freeze(slots)]))),
    uvMeshes: Object.freeze(Object.fromEntries(Array.from(uvMeshes, ([id, meshes]) => [id, Object.freeze(meshes)]))),
  }
}
