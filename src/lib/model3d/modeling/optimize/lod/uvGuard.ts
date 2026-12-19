import { minimumUvDoubleArea, signedUvDoubleArea, visitUvOverlaps, type UvLayoutTriangle } from '../../../uv/validateUvLayout'

/** Mark unchanged triangles by directed edge plus third index. The two index
 * arrays are in the same source domain before compaction. The dense reader
 * already ruled out duplicate directed edges. Even 8M² fits exactly in a
 * JS number. Cyclic permutations preserve the orientation. */
function retainedFaces(source: Uint32Array, candidate: Uint32Array, vertexCount: number) {
  const byEdge = new Map<number,number>(), retained = new Uint8Array(candidate.length / 3)
  for (let i=0; i<candidate.length; i+=3) byEdge.set(candidate[i]*vertexCount + candidate[i+1], i)
  for (let i=0; i<source.length; i+=3) {
    for (let j=0; j<3; j++) {
      const first = source[i+j], second = source[i+(j+1)%3]
      const offset = byEdge.get(first*vertexCount + second)
      if (offset !== undefined && candidate[offset+2] === source[i+(j+2)%3]) retained[offset/3] = 1
    }
  }
  return retained
}

/** LOD uses the existing UV validator's signed-area convention. The local
 * incidence at each surviving vertex preserves mirrored islands. Ambiguous
 * seam vertices cannot certify a changed triangle. Existing faces may keep
 * authored overlaps, but a new positive-area overlap involving a replacement
 * face always blocks publication. Tests run within each primitive and UV
 * channel. A supplied retry mask collects source indices of invalid faces
 * before returning false. The final attempt throws on the first failure.
 * No packing, coordinate adjustment or implicit texture bake. */
export function validateLodUv(source: Uint32Array, candidate: Uint32Array, vertexCount: number,
  channels: ReadonlyMap<string,Float32Array>, retry?: Uint8Array, allowEmptyChannel=false): boolean {
  if (!channels.size || source === candidate) return true
  if (candidate.length > 3 * 262144) throw Error('LOD exceeds the UV candidate budget.')
  const retained = retainedFaces(source, candidate, vertexCount)
  if (retained.every(Boolean)) return true
  let valid = true
  const lock = (face: number, mask: Uint8Array) => {
    valid = false
    for (let j=0; j<3; j++) mask[candidate[face*3+j]] = 1
  }
  for (const [channel, uv] of Array.from(channels)) {
    const signs = new Uint8Array(vertexCount)
    const triangle = (ids: Uint32Array, i: number): UvLayoutTriangle['uv'] => {
      const a=ids[i]*2, b=ids[i+1]*2, c=ids[i+2]*2
      return [[uv[a],uv[a+1]], [uv[b],uv[b+1]], [uv[c],uv[c+1]]]
    }
    for (let i=0; i<source.length; i+=3) {
      const points = triangle(source,i), area = signedUvDoubleArea(points)
      if (Math.abs(area) <= minimumUvDoubleArea(points)) continue
      const sign = area > 0 ? 1 : 2
      for (let j=0; j<3; j++) signs[source[i+j]] |= sign
    }
    if (allowEmptyChannel && !signs.some(Boolean)) continue
    const changed: UvLayoutTriangle[] = [], unchanged: UvLayoutTriangle[] = []
    for (let i=0; i<candidate.length; i+=3) {
      const points = triangle(candidate,i), face = {faceId: String(i/3), uv:points}
      if (retained[i/3]) {
        unchanged.push(face)
        continue
      }
      const area = signedUvDoubleArea(points), sign = area > 0 ? 1 : 2
      if (Math.abs(area) <= minimumUvDoubleArea(points) ||
          signs[candidate[i]] !== sign || signs[candidate[i+1]] !== sign || signs[candidate[i+2]] !== sign) {
        if (!retry) throw Error(`Unsafe LOD ${channel} face ${i/3}: UV fold, collapse or ambiguous winding.`)
        lock(i/3, retry)
      }
      changed.push(face)
    }
    if (!valid) continue
    const complete = visitUvOverlaps(changed, unchanged, (a,b) => {
      if (!retry) throw Error(`Unsafe LOD ${channel}: UV overlap at faces ${a.faceId} and ${b.faceId}.`)
      lock(Number(a.faceId), retry)
      lock(Number(b.faceId), retry)
    }, 2_000_000)
    if (!complete) throw Error('LOD exceeds the UV overlap comparison budget.')
  }
  return valid
}
