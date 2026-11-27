import { Mesh, type Object3D } from 'three'
import type { ModelImportedMaterialSlot } from '../content/types'

export interface ModelMeshMaterialSlots {
  ownerId: string
  slots: readonly (ModelImportedMaterialSlot | null)[]
}

/** Tag decoded meshes with their direct glTF owner and slot per Three material
 * index. Slot IDs follow decoded primitive order within that owner and are valid
 * only for the exact asset revision. Geometry and material indices are preserved. */
export function indexModelMaterialSlots(root: Object3D): Readonly<Record<string, readonly ModelImportedMaterialSlot[]>> {
  const owners = new Map<string, ModelImportedMaterialSlot[]>()
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return
    delete mesh.userData.choronoMaterialSlots
    let owner: Object3D | null = mesh
    while (owner && !owner.userData.choronoNode) owner = owner.parent
    const ownerId: string | undefined = owner?.userData.choronoNode
    if (!ownerId) return
    const direct = owners.get(ownerId) ?? []
    const slots = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(material => {
      const materialId: string | undefined = material.userData.choronoMaterial
      if (!materialId) return null
      const slot = Object.freeze({ id: `p${direct.length}`, materialId })
      direct.push(slot)
      return slot
    })
    if (direct.length) owners.set(ownerId, direct)
    mesh.userData.choronoMaterialSlots = { ownerId, slots } satisfies ModelMeshMaterialSlots
  })
  return Object.freeze(Object.fromEntries(Array.from(owners, ([id, slots]) => [id, Object.freeze(slots)])))
}
