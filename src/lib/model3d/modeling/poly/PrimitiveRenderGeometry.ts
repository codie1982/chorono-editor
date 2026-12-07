import { BufferGeometry, Float32BufferAttribute } from 'three'
import { MODEL_UV_ATTRIBUTES } from '../../uv/modelUvChannels'
import type { NativeRestUvw } from '../../uv/nativeRestUvw'
import { NATIVE_REST_UVW_ATTRIBUTE } from '../../render/nativeRestUvwMaterial'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import type { MeshSnapshot } from './meshSnapshot'
import { triangulateConvexMesh, triangulateMesh } from './meshTriangulation'

/** Three adapter for a logical primitive snapshot. Render vertices are
 * deliberately duplicated at UV/normal boundaries while corner.vertexId
 * continues to identify the same geometric point across those boundaries.
 * Returned geometry is owned and disposed by PrimitiveScene. */
export function primitiveRenderGeometry(mesh: MeshSnapshot, sourceUv?: PrimitiveUvSource, editable = false, restUvw?: NativeRestUvw): BufferGeometry {
  const positionById = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const positions: number[] = [], normals: number[] = [], faceIds: string[] = [], cornerIds: string[] = []
  const uvs = (sourceUv?.channels ?? []).map(channel => ({ channel, values: [] as number[] }))
  const legacyUvs: number[] = [], restCoordinates: number[] = []
  for (const triangle of editable ? triangulateMesh(mesh) : triangulateConvexMesh(mesh)) {
    faceIds.push(triangle.faceId)
    for (const corner of triangle.corners) {
      const point = positionById.get(corner.vertexId)
      if (!point) throw new Error(`Missing logical vertex ${corner.vertexId}.`)
      cornerIds.push(corner.halfEdgeId)
      positions.push(point.x, point.y, point.z)
      normals.push(corner.normal.x, corner.normal.y, corner.normal.z)
      if (restUvw) {
        const sample = restUvw.vertices.get(corner.vertexId)
        if (!sample) throw new Error('An XYZ to UVW rest vertex is missing.')
        restCoordinates.push(sample[0], sample[1], sample[2], restUvw.faces.has(triangle.faceId) ? 1 : 0)
      }
      if (!sourceUv) legacyUvs.push(corner.uv[0], corner.uv[1])
      for (const { channel, values } of uvs) {
        const point = channel.points[channel.corners[corner.halfEdgeId]]
        values.push(point[0], 1 - point[1])
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  if (restUvw) {
    geometry.setAttribute(NATIVE_REST_UVW_ATTRIBUTE, new Float32BufferAttribute(restCoordinates, 4))
    geometry.userData.choronoRestUvwBakeSet = restUvw.bakeUvSet
  }
  if (!sourceUv) geometry.setAttribute('uv', new Float32BufferAttribute(legacyUvs, 2))
  for (const { channel, values } of uvs)
    geometry.setAttribute(MODEL_UV_ATTRIBUTES[channel.set], new Float32BufferAttribute(values, 2))
  geometry.userData.choronoFaceIds = faceIds
  geometry.userData.choronoCornerIds = cornerIds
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
