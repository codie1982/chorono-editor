import { Mesh, type BufferGeometry, type Object3D } from 'three'
import { importedUvChannels, importedUvOwnsVertex, IMPORTED_UV_FACE_LIMIT, IMPORTED_UV_POINT_LIMIT, type ImportedUvMesh, type ImportedUvSource, type ImportedUvChannel } from '../uv/importedUvChannels'
import type { ModelMeshMaterialSlots } from './indexModelMaterialSlots'
import { MODEL_UV_ATTRIBUTES, type UvPoint } from '../uv/modelUvChannels'
import { evaluateImportedUvMaps } from '../uv/importedUvMap'
import type { UvPosition } from '../uv/uvProjection'
import type { UvMeshFace } from '../uv/uvTopology'
import type { ModelUvEditableMesh, ModelUvLayout } from '../inspection/modelUvLayout'

const previewTriangleLimit = 8192


/** Read standard glTF UV sets from the selected source subtree. Sample dense
 * charts deterministically, without modifying geometry or borrowing its arrays. */
export function readModelUvLayouts(root: Object3D, nodeId: string): readonly ModelUvLayout[] {
  const meshes: Mesh[] = []
  root.traverse(owner => {
    if (owner.userData.choronoNode === nodeId) owner.traverse(node => { if (node instanceof Mesh) meshes.push(node) })
  })
  return MODEL_UV_ATTRIBUTES.flatMap((attribute, channel) => {
    const inputs = meshes.flatMap(({ geometry }) => {
      const uv = geometry.getAttribute(attribute)
      return uv ? [{ uv, index: geometry.index, count: Math.floor((geometry.index?.count ?? uv.count) / 3) }] : []
    })
    const triangleCount = inputs.reduce((count, input) => count + input.count, 0)
    if (!triangleCount) return []
    const stride = Math.ceil(triangleCount / previewTriangleLimit)
    const triangles = new Float32Array(Math.ceil(triangleCount / stride) * 6)
    let start = 0, offset = 0
    for (const input of inputs) {
      for (let t = (stride - start % stride) % stride; t < input.count; t += stride) {
        for (let corner = 0; corner < 3; corner++) {
          const i = 3 * t + corner, vertex = input.index?.getX(i) ?? i
          triangles[offset++] = input.uv.getX(vertex)
          triangles[offset++] = 1 - input.uv.getY(vertex)
        }
      }
      start += input.count
    }
    return [{ name: `UV${channel}`, triangleCount, triangles }]
  })
}

/** Borrow one decoded mesh within the current media lease. Projection and
 * atlas editing share stable source triangle and corner ordinals. */
function importedUvProjectionFaces(geometry: BufferGeometry): readonly UvMeshFace[] {
  const positions = geometry.getAttribute('position'), index = geometry.index
  const triangleCount = Math.floor((index?.count ?? positions.count) / 3)
  if (triangleCount > IMPORTED_UV_FACE_LIMIT || positions.count > IMPORTED_UV_POINT_LIMIT)
    throw new Error('The imported mesh exceeds the editable UV projection profile.')
  return Array.from({ length: triangleCount }, (_, triangle) => {
    const corners = Array.from({ length: 3 }, (_, corner) => {
      const ordinal = triangle * 3 + corner, vertex = index?.getX(ordinal) ?? ordinal
      const position: UvPosition = [positions.getX(vertex), positions.getY(vertex), positions.getZ(vertex)]
      return { id: `c${ordinal}`, vertexId: `v${vertex}`, position }
    })
    return { id: `f${triangle}`, corners }
  })
}

const projectedChannels = new WeakMap<ImportedUvSource, WeakMap<BufferGeometry, readonly ImportedUvChannel[]>>()

/** Resolve the same evaluated UV channels for atlas, viewport and GLB.
 * Cache entries belong to immutable authored source and decoded geometry. */
export function evaluatedImportedUvChannels(geometry: BufferGeometry, descriptor: ImportedUvMesh,
  source?: ImportedUvSource, faces?: readonly UvMeshFace[]): readonly ImportedUvChannel[] {
  const base = importedUvChannels(descriptor, source)
  if (!source?.maps?.some(map => map.enabled)) return base
  const cache = projectedChannels.get(source) ?? new WeakMap()
  const previous = cache.get(geometry)
  if (previous) return previous
  const result = evaluateImportedUvMaps(base, source.maps, faces ?? importedUvProjectionFaces(geometry))
  cache.set(geometry, result)
  projectedChannels.set(source, cache)
  return result
}

/** Read bounded editable UV coordinates and triangle provenance for one
 * direct mesh. The displayed triangulation is sampled, never used for writes. */
export function readModelUvMesh(root: Object3D, ownerId: string, descriptor: ImportedUvMesh,
  source?: ImportedUvSource): ModelUvEditableMesh | undefined {
  if (!descriptor.uvSets.length || descriptor.vertexCount > IMPORTED_UV_POINT_LIMIT) return
  let mesh: Mesh | undefined
  root.traverse(node => {
    if (!(node instanceof Mesh)) return
    const binding: ModelMeshMaterialSlots | undefined = node.userData.choronoMaterialSlots
    if (binding?.ownerId === ownerId && binding.meshId === descriptor.id) mesh = node
  })
  if (!mesh) return
  const { geometry } = mesh
  const triangleCount = Math.floor((geometry.index?.count ?? descriptor.vertexCount) / 3)
  const projectionFaces = triangleCount <= IMPORTED_UV_FACE_LIMIT ? importedUvProjectionFaces(geometry) : undefined
  const channels = evaluatedImportedUvChannels(geometry, descriptor, source, projectionFaces).map(channel => {
    const uv = geometry.getAttribute(MODEL_UV_ATTRIBUTES[channel.sourceSet])
    const points: Record<string, UvPoint> = {}
    for (let i = 0; i < descriptor.vertexCount; i++) {
      if (!importedUvOwnsVertex(descriptor, i)) continue
      const id = `p${i}`
      points[id] = channel.points[id] ?? [uv.getX(i), 1 - uv.getY(i)]
    }
    return { ...channel, points: { ...points, ...channel.corners } }
  })
  const stride = Math.max(1, Math.ceil(triangleCount / previewTriangleLimit))
  const triangles = new Uint32Array(Math.ceil(triangleCount / stride) * 3)
  let offset = 0
  for (let triangle = 0; triangle < triangleCount; triangle += stride) {
    for (let corner = 0; corner < 3; corner++) {
      const ordinal = triangle * 3 + corner
      triangles[offset++] = geometry.index?.getX(ordinal) ?? ordinal
    }
  }
  return { channels, triangles, triangleCount, triangleStride: stride, projectionFaces }
}
