import { Mesh, type Object3D } from 'three'

/** Index the nearest selectable owner of each decoded mesh material. A multi-primitive
 * glTF node can have unnamed mesh children. Those children count their common owner
 * once, and ancestors that merely expose aggregate slots are excluded. */
export function readModelMaterialUsers(root: Object3D): Readonly<Record<string, readonly string[]>> {
  const users = new Map<string, Set<string>>()
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return
    let owner: Object3D | null = mesh
    while (owner && !owner.userData.choronoNode) owner = owner.parent
    const id: string | undefined = owner?.userData.choronoNode
    if (!id) return
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const slot: string | undefined = material.userData.choronoMaterial
      if (!slot) continue
      const nodes = users.get(slot) ?? new Set<string>()
      nodes.add(id)
      users.set(slot, nodes)
    }
  })
  return Object.freeze(Object.fromEntries(Array.from(users, ([slot, nodes]) => [slot, Object.freeze(Array.from(nodes))])))
}
