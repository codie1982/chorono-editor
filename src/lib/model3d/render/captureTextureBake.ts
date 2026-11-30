import { InstancedMesh, Matrix3, Mesh, SkinnedMesh, Vector3 } from 'three'
import { MAX_BAKE_SOURCE_TRIANGLES, MAX_BAKE_TARGET_TRIANGLES, type BakePoint,
  type MeshBakeMode, type BakeTargetTriangle, type BakeTriangle, type TextureBakeMeshes } from '../texture/bake/textureBakeSource'
import { modelBakeFrames, modelBakeTargetKey } from './modelBakeTangents'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import type { SurfaceCorners } from '../texture/textureSurfaceProjection'

/** Borrow evaluated static low/high meshes in one scene. Material splits and
 * draw ranges respect exact low slot membership. The high mesh can be hidden.
 * Return detached world-space arrays that the preview Worker can own. */
export function captureTextureBake(target: Mesh, source: Mesh, uvSet: number,
  accepts: (ordinal: number, material: number) => boolean, mode?: MeshBakeMode): TextureBakeMeshes {
  if (target === source) throw new Error('Select a different mesh as the bake source.')
  requireStaticMesh(target)
  requireStaticMesh(source)
  const uv = target.geometry.getAttribute(MODEL_UV_ATTRIBUTES[uvSet])
  if (!uv) throw new Error('The target mesh does not have the selected UV channel.')
  const low: BakeTargetTriangle[] = [], high: BakeTriangle[] = []
  const normal = target.geometry.getAttribute('normal')
  const normalMatrix = new Matrix3().getNormalMatrix(target.matrixWorld)
  const a = new Vector3(), b = new Vector3(), direction = new Vector3()
  const includeNormals = mode === 'normal'
  const frames = includeNormals ? modelBakeFrames(target.geometry, uvSet) : undefined
  visitBakeMesh(target, accepts, MAX_BAKE_TARGET_TRIANGLES, (ordinal, vertices, positions) => {
    a.set(...positions[1]).sub(b.set(...positions[0]))
    direction.set(...positions[2]).sub(b).crossVectors(a, direction).normalize()
    if (target.matrixWorld.determinant() < 0) direction.negate()
    const fallback = coordinates(direction)
    const normalAt = (vertex: number): BakePoint => normal
      ? coordinates(a.fromBufferAttribute(normal, vertex).applyMatrix3(normalMatrix).normalize()) : fallback
    const pointAt = (vertex: number) => [uv.getX(vertex), 1 - uv.getY(vertex)] as const
    const [i, j, k] = vertices
    const normals = [normalAt(i), normalAt(j), normalAt(k)] as const
    const record = { ordinal, positions, normals, uv: [pointAt(i), pointAt(j), pointAt(k)] as const }
    if (!frames) { low.push(record); return }
    const frame = (corner: number) => {
      const index = ordinal * 3 + corner
      const n = b.fromArray(frames.normals, index * 3).applyMatrix3(normalMatrix).normalize()
      const t = a.fromArray(frames.tangents, index * 4).transformDirection(target.matrixWorld)
      const tangent = coordinates(t)
      const bitangent = coordinates(direction.crossVectors(n, t).normalize().multiplyScalar(frames.tangents[index * 4 + 3]))
      return { tangent, bitangent }
    }
    const [p, q, r] = [frame(0), frame(1), frame(2)]
    low.push({ ...record, tangents: [p.tangent, q.tangent, r.tangent], bitangents: [p.bitangent, q.bitangent, r.bitangent] })
  })
  const sourceNormals = source.geometry.getAttribute('normal')
  const sourceMatrix = new Matrix3().getNormalMatrix(source.matrixWorld)
  const mirroredSource = source.matrixWorld.determinant() < 0
  visitBakeMesh(source, () => true, MAX_BAKE_SOURCE_TRIANGLES, (ordinal, [i, j, k], positions) => {
    if (!includeNormals) { high.push({ ordinal, positions }); return }
    a.set(...positions[1]).sub(b.set(...positions[0]))
    direction.set(...positions[2]).sub(b).crossVectors(a, direction).normalize()
    if (mirroredSource) direction.negate()
    const fallback = coordinates(direction)
    const normalAt = (vertex: number): BakePoint => sourceNormals
      ? coordinates(a.fromBufferAttribute(sourceNormals, vertex).applyMatrix3(sourceMatrix).normalize()) : fallback
    high.push({ ordinal, positions, normals: [normalAt(i), normalAt(j), normalAt(k)] })
  })
  if (!low.length || !high.length) throw new Error('Both bake meshes must have triangles in their draw ranges.')
  return { target: low, source: high, ...(mode ? { targetKey: modelBakeTargetKey(target.geometry, uvSet) } : {}) }
}

/** Deformed shells need a pose-aware normal reader before they can bake. */
function requireStaticMesh(mesh: Mesh): void {
  if (mesh instanceof InstancedMesh || mesh instanceof SkinnedMesh || mesh.morphTargetInfluences?.some(weight => weight !== 0))
    throw new Error('Bake preview currently needs two static meshes.')
}

/** Read the configured draw stream while preserving original triangle identity. */
function visitBakeMesh(mesh: Mesh, accepts: (ordinal: number, material: number) => boolean, limit: number,
  visit: (ordinal: number, vertices: SurfaceCorners<number>, positions: SurfaceCorners<BakePoint>) => void): void {
  const { geometry } = mesh
  const position = geometry.getAttribute('position')
  if (!position) return
  const index = geometry.index, count = index?.count ?? position.count, draw = geometry.drawRange
  const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }]
  const point = new Vector3()
  const getVertex = (i: number) => index?.getX(i) ?? i
  const getPoint = (vertex: number) => coordinates(point.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld))
  let used = 0
  for (const group of groups) {
    const end = Math.min(count, draw.start + draw.count, group.start + group.count)
    for (let i = Math.max(draw.start, group.start); i + 2 < end; i += 3) {
      const ordinal = Math.floor(i / 3)
      if (!accepts(ordinal, group.materialIndex ?? 0)) continue
      if (++used > limit) throw new Error(`Bake mesh exceeds the ${limit} triangle preview limit.`)
      const a = getVertex(i), b = getVertex(i + 1), c = getVertex(i + 2)
      visit(ordinal, [a, b, c], [getPoint(a), getPoint(b), getPoint(c)])
    }
  }
}

/** Keep runtime vectors outside the worker DTO. Reject nonfinite geometry. */
function coordinates(vector: Vector3): BakePoint {
  if (![vector.x, vector.y, vector.z].every(Number.isFinite)) throw new Error('Bake mesh contains non-finite coordinates.')
  return [vector.x, vector.y, vector.z]
}
