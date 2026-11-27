import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { MeshSnapshot } from './meshSnapshot'
import { triangulateConvexMesh } from './meshTriangulation'

/** Three adapter for a logical primitive snapshot. Render vertices are
 * deliberately duplicated at UV/normal boundaries while corner.vertexId
 * continues to identify the same geometric point across those boundaries.
 * Returned geometry is owned and disposed by PrimitiveScene. */
export function primitiveRenderGeometry(mesh: MeshSnapshot): BufferGeometry {
  const positionById = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], faceIds: string[] = []
  for (const triangle of triangulateConvexMesh(mesh)) {
    faceIds.push(triangle.faceId)
    for (const corner of triangle.corners) {
      const point = positionById.get(corner.vertexId)
      if (!point) throw new Error(`Missing logical vertex ${corner.vertexId}.`)
      positions.push(point.x, point.y, point.z)
      normals.push(corner.normal.x, corner.normal.y, corner.normal.z)
      uvs.push(corner.uv[0], corner.uv[1])
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.userData.choronoFaceIds = faceIds
  geometry.computeBoundingBox(); geometry.computeBoundingSphere()
  return geometry
}

/** Convert logical face slots to contiguous Three draw ranges in vertex units.
 * Keep triangle order and the face picking map intact. The implicit base
 * surface stays in index 0. A single material needs no explicit ranges. */
export function primitiveMaterialGroups(geometry: BufferGeometry, faceSlots?: Readonly<Record<string, string>>) {
  const slots = ['base']
  const groups: { start: number; count: number; materialIndex: number }[] = []
  if (faceSlots && Object.keys(faceSlots).length) {
    const faces: readonly string[] = geometry.userData.choronoFaceIds
    const indices = new Map([['base', 0]])
    faces.forEach((face, triangle) => {
      const slot = faceSlots[face] ?? 'base'
      if (!indices.has(slot)) { indices.set(slot, slots.length); slots.push(slot) }
      const materialIndex = indices.get(slot)!
      const last = groups.at(-1)
      if (last?.materialIndex === materialIndex) last.count += 3
      else groups.push({ start: triangle * 3, count: 3, materialIndex })
    })
  }
  return { slots, groups }
}
