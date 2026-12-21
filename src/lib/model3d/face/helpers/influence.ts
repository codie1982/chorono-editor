import { Matrix3, Matrix4, MathUtils, Vector3, type BufferGeometry } from 'three'
import type { FaceHelper } from './source'
import type { pickSurface } from '../regions/surface'

/** Convert the rest pick to a compact, revision-local brush. Depth is 70%
 * of the larger radius. No renderer objects survive this conversion. */
export function surfaceBinding(hit:ReturnType<typeof pickSurface>) {
  const {mesh,triangle,center,bindToWorld,rx,ry,right,up,normal} = hit
  const slots = mesh.userData.choronoMaterialSlots
  if (!slots || triangle == null) throw Error('Select an imported triangle surface.')
  const frame = new Matrix4().makeBasis(right,up,normal).setPosition(center)
    .scale(new Vector3(rx,ry,.7*Math.max(rx,ry))).premultiply(bindToWorld.clone().invert())
  // Bind matrices can introduce floating point noise in the affine row.
  frame.elements[15] = 1
  return {nodeId:String(slots.ownerId),meshId:String(slots.meshId),triangle,
    vertexCount:mesh.geometry.getAttribute('position').count,frame:frame.toArray()}
}

export interface Influence {
  readonly indices: Uint32Array
  readonly weights: Float32Array
  readonly deltas: Float32Array
}

/** Same-topology Hook in rest space. Only the hit island inside the ellipsoid
 * participates. Unite exact position duplicates for UV seams, then adjacent
 * triangle vertices. Reject oppositely facing normals when available.
 * At radius q, w = strength * (1 - smoothstep(1-falloff,1,q)).
 * Deltas are mesh-local displacements at input 1, applied before morph/skin.
 * O(V+T) work up to union-find costs. No change to borrowed attributes. */
export function helperInfluence(base:BufferGeometry,h:FaceHelper):Influence {
  const pos = base.getAttribute('position'), normal = base.getAttribute('normal')
  const vertex = (i:number)=>base.index?.getX(i) ?? i
  const n = pos.count, count = base.index?.count ?? n
  if (n !== h.vertexCount || h.triangle*3+2 >= count) throw Error('The mesh topology changed. Rebind the face helper.')
  const frame = new Matrix4().fromArray(h.frame), inverse = frame.clone().invert()
  const toLocal = new Matrix3().setFromMatrix4(frame)
  const parent = new Int32Array(n).fill(-1), weights = new Float32Array(n)
  const point = new Vector3(), original = new Vector3(), direction = new Vector3()
  const reference = normal && new Vector3().fromBufferAttribute(normal,vertex(3*h.triangle))
  const roots = new Map<string,number>()
  const find = (i:number) => {
    while (i !== parent[i]) { parent[i] = parent[parent[i]]; i = parent[i] }
    return i
  }
  const join = (a:number,b:number) => {
    if (parent[a]>=0 && parent[b]>=0) parent[find(a)] = find(b)
  }
  for (let i=0;i<n;i++) {
    point.copy(original.fromBufferAttribute(pos,i)).applyMatrix4(inverse)
    const q = point.length()
    if (q >= 1 || (reference && direction.fromBufferAttribute(normal,i).dot(reference)<0)) continue
    weights[i] = .01*h.strength*(1-MathUtils.smoothstep(q,1-.01*h.falloff,1))
    const key = original.x+','+original.y+','+original.z
    parent[i] = roots.get(key) ?? i
    roots.set(key,i)
  }
  for (let i=0;i<count;i+=3) {
    const a = vertex(i), b = vertex(i+1), c = vertex(i+2)
    join(a,b); join(b,c); join(c,a)
  }
  const start = [0,1,2].map(k=>vertex(3*h.triangle+k)).find(i=>parent[i]>=0)
  if (start === undefined) throw Error('No vertices within reach. Draw a wider ellipse over the surface.')
  const root = find(start)
  let size = 0
  for (let i=0;i<n;i++) if (parent[i]>=0 && find(i)===root) size++
  const result = {indices:new Uint32Array(size), weights:new Float32Array(size), deltas:new Float32Array(size*3)}
  let j = 0
  for (let i=0;i<n;i++) {
    if (parent[i]<0 || find(i)!==root) continue
    result.indices[j] = i
    result.weights[j] = weights[i]
    const y = point.fromBufferAttribute(pos,i).applyMatrix4(inverse).y
    point.set(h.x,h.y-h.close*y,h.z).multiplyScalar(.01*weights[i]).applyMatrix3(toLocal).toArray(result.deltas,j*3)
    j++
  }
  return result
}
