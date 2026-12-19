import { Mesh, Vector3, type BufferGeometry, type Object3D } from 'three'
import type { ModelMeshMaterialSlots } from '../resources/indexModelMaterialSlots'
import { indexedMeshSnapshot, type MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { MeshConnectivityError } from '../modeling/poly/meshConnectivity'
import { recoverTriangleQuads } from '../modeling/poly/triangleQuadRecovery'

import { IMPORTED_RIG_VERTEX_LIMIT, IMPORTED_RIG_TRIANGLE_LIMIT } from '../modeling/organic/importedSkinSource'
interface ImportedRigTopology {
  readonly mesh: MeshSnapshot
  /** Source draw vertex -> welded vertex ordinal, before any UV expansion. */
  readonly vertexMap: readonly number[]
}

const cached = new WeakMap<BufferGeometry, ImportedRigTopology | null>()
const guideCache = new WeakMap<BufferGeometry, ImportedRigTopology | null>()

/** Resolve the exact imported primitive by the loader's stable owner IDs. */
export function importedMeshIn(root: Object3D | undefined, nodeId: string, meshId: string): Mesh | undefined {
  let found: Mesh | undefined
  root?.traverse(node => {
    const binding: ModelMeshMaterialSlots | undefined = node.userData.choronoMaterialSlots
    if (node instanceof Mesh && binding?.ownerId === nodeId && binding.meshId === meshId) found = node
  })
  return found
}

/** Read a bounded GLB rest topology in decoded mesh-local glTF units. Exact
 * position seams weld for picking/weights only. The original renderer stream,
 * winding, indices, UVs, imported skin and morphs remain untouched.
 * Unsupported connectivity returns undefined for this optional rig mode.
 * Cache the negative result per geometry and mode just like a size rejection.
 * Unexpected errors still propagate. */
export function importedRigTopology(geometry: BufferGeometry, guide = false): ImportedRigTopology | undefined {
  // Previously saved Skin fingerprints use the original reconstruction.
  // Guide recovery can improve without invalidating any stored bind recipe.
  const cache = guide ? guideCache : cached
  const existing = cache.get(geometry)
  if (existing !== undefined) return existing ?? undefined
  const result = buildTopology(geometry, guide)
  cache.set(geometry, result ?? null)
  return result
}

function buildTopology(geometry: BufferGeometry, guide: boolean): ImportedRigTopology | undefined {
  const attr = geometry.getAttribute('position'), index = geometry.index
  const count = index?.count ?? attr?.count ?? 0
  if (!attr || attr.itemSize !== 3 || attr.count > IMPORTED_RIG_VERTEX_LIMIT || count % 3 || count / 3 > IMPORTED_RIG_TRIANGLE_LIMIT) return undefined
  const positions: Vector3[] = [], byPosition = new Map<string, number>()
  const vertexMap: number[] = []
  for (let i = 0; i < attr.count; i++) {
    const p = new Vector3().fromBufferAttribute(attr, i)
    if (![p.x, p.y, p.z].every(Number.isFinite)) return undefined
    const key = `${p.x},${p.y},${p.z}`, prior = byPosition.get(key)
    const ordinal = prior ?? positions.length
    if (prior === undefined) { byPosition.set(key, ordinal); positions.push(p) }
    vertexMap.push(ordinal)
  }
  const triangles: [number, number, number][] = []
  for (let i = 0; i < count; i += 3) {
    const a = vertexMap[index?.getX(i) ?? i], b = vertexMap[index?.getX(i + 1) ?? i + 1], c = vertexMap[index?.getX(i + 2) ?? i + 2]
    if (a === undefined || b === undefined || c === undefined) return undefined
    if (a !== b && b !== c && c !== a) triangles.push([a, b, c])
  }
  let offset = 0
  const faces = recoverTriangleQuads(positions, triangles, guide).map((ids, i) => {
    const start = offset; offset += ids.length
    const normal = positions[ids[1]].clone().sub(positions[ids[0]]).cross(positions[ids[2]].clone().sub(positions[ids[0]])).normalize()
    return { id: `f${i}`, outerHalfEdgeId: `h${start}`, corners: ids.map((id, c) => (
      { halfEdgeId: `h${start + c}`, vertexId: `v${id}`, normal: { x: normal.x, y: normal.y, z: normal.z }, uv: [0, 0] as const }
    )) }
  })
  if (!faces.length) return undefined
  try {
    return { vertexMap, mesh: indexedMeshSnapshot(positions, faces) }
  } catch (error) {
    if (error instanceof MeshConnectivityError) return undefined
    throw error
  }
}
