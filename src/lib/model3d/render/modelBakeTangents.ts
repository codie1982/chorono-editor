import { BufferAttribute, Vector3, type BufferGeometry } from 'three'
import { generateTangents } from 'three/addons/libs/mikktspace.module.js'
import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'

interface BakeFrameInput {
  readonly positions: Float32Array<ArrayBuffer>
  readonly normals: Float32Array<ArrayBuffer>
  readonly uv: Float32Array<ArrayBuffer>
}

const keys = new WeakMap<BufferGeometry, Map<number, string>>()

/** Stable local bind/UV signature, independent of vertex indexing and world
 * pose. Evaluated UV geometries are replaced, never changed in place. */
export function modelBakeTargetKey(geometry: BufferGeometry, uvSet: number): string {
  let bySet = keys.get(geometry)
  if (!bySet) keys.set(geometry, bySet = new Map())
  const old = bySet.get(uvSet)
  if (old) return old
  const input = readBakeFrameInput(geometry, uvSet)
  const key = hashCanonicalRecords('mikk-gltf-bake-v1', [
    input.positions.join(','), input.normals.join(','), input.uv.join(','),
  ])
  bySet.set(uvSet, key)
  return key
}

/** Generate the same explicit per-corner Mikk frames for baking and drawing.
 * Chorono's logical UV convention is V-up. The exported texture retains the
 * byte layout and the explicitly supplied handedness in its glTF TANGENT. */
export function modelBakeFrames(geometry: BufferGeometry, uvSet: number) {
  const { positions, normals, uv } = readBakeFrameInput(geometry, uvSet)
  const tangents = generateTangents(positions, normals, uv)
  return { tangents, normals }
}

/** Write per-slot frames to an owned nonindexed geometry. A UV channel is
 * computed once for all ranges using it. Slots without maps have no consumer. */
export function writeModelBakeTangents(geometry: BufferGeometry, sets: readonly (number | undefined)[]): void {
  if (geometry.index) throw new Error('Baked normals require a detached triangle stream.')
  const first = sets.find(set => set !== undefined)
  if (first === undefined) return
  const base = modelBakeFrames(geometry, first)
  const stride = 4
  const bySet = new Map([[first, base.tangents]])
  for (const group of geometry.groups) {
    const set = sets[group.materialIndex ?? 0]
    if (set === undefined || set === first) continue
    let stream = bySet.get(set)
    if (!stream) {
      stream = modelBakeFrames(geometry, set).tangents
      bySet.set(set, stream)
    }
    const start = group.start * stride, end = (group.start + group.count) * stride
    base.tangents.set(stream.subarray(start, end), start)
  }
  if (!geometry.hasAttribute('normal')) geometry.setAttribute('normal', new BufferAttribute(base.normals, 3))
  geometry.setAttribute('tangent', new BufferAttribute(base.tangents, 4))
}

/** Detach bounded Float32 inputs in render corner order. A mesh without
 * vertex normals uses the geometric normal for each source triangle. */
function readBakeFrameInput(geometry: BufferGeometry, uvSet: number): BakeFrameInput {
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal')
  const coords = geometry.getAttribute(MODEL_UV_ATTRIBUTES[uvSet])
  const index = geometry.index, count = index?.count ?? position?.count ?? 0
  if (!position || !coords || !count || count % 3 !== 0 || count > 300_000)
    throw new Error('Baked normals need an evaluated triangle mesh with the target UV channel.')
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), uv = new Float32Array(count * 2)
  const a = new Vector3(), b = new Vector3(), n = new Vector3()
  for (let i = 0; i < count; i++) {
    const vertex = index?.getX(i) ?? i
    positions.set([position.getX(vertex), position.getY(vertex), position.getZ(vertex)], i * 3)
    uv.set([coords.getX(vertex), 1 - coords.getY(vertex)], i * 2)
    if (normal) n.fromBufferAttribute(normal, vertex).normalize().toArray(normals, i * 3)
  }
  if (!normal) for (let i = 0; i < positions.length; i += 9) {
    n.fromArray(positions, i)
    a.fromArray(positions, i + 3).sub(n)
    b.fromArray(positions, i + 6).sub(n)
    n.crossVectors(a, b).normalize().toArray(normals, i)
    normals.copyWithin(i + 3, i, i + 3)
    normals.copyWithin(i + 6, i, i + 3)
  }
  return { positions, normals, uv }
}
