import { Triangle, Vector3 } from 'three'

/** Return the maximum nearest squared distance of up to 128 deterministic
 * face centroids in one direction. Stream the destination triangles once.
 * A bound in any axis can skip an exact Three closest-point query. Samples
 * use authored triangle order as in scripts/qa/v063-mesh-accuracy.mjs. */
function sampledErrorSquared(points: Float32Array, from: Uint32Array, to: Uint32Array): number {
  const count = Math.min(128, from.length/3)
  const face = new Triangle(), closest = new Vector3()
  const load = (ids: Uint32Array, index: number) => {
    face.a.fromArray(points, 3*ids[index])
    face.b.fromArray(points, 3*ids[index+1])
    face.c.fromArray(points, 3*ids[index+2])
  }
  const samples = Array.from({length:count}, (_,i) => {
    load(from, 3*Math.floor((i+.5)*(from.length/3)/count))
    return { point:face.getMidpoint(new Vector3()), radius:Infinity, squared:Infinity }
  })
  for (let i=0; i<to.length; i+=3) {
    load(to,i)
    const { a, b, c } = face
    const x0=Math.min(a.x,b.x,c.x), x1=Math.max(a.x,b.x,c.x)
    const y0=Math.min(a.y,b.y,c.y), y1=Math.max(a.y,b.y,c.y)
    const z0=Math.min(a.z,b.z,c.z), z1=Math.max(a.z,b.z,c.z)
    for (const sample of samples) {
      const { point:p, radius:r } = sample
      if (p.x < x0-r || p.x > x1+r || p.y < y0-r || p.y > y1+r || p.z < z0-r || p.z > z1+r) continue
      const squared = face.closestPointToPoint(p, closest).distanceToSquared(p)
      if (!Number.isFinite(squared)) throw Error('Invalid LOD sample surface.')
      if (squared < sample.squared) {
        sample.squared = squared
        sample.radius = Math.sqrt(squared)
      }
    }
  }
  return Math.max(...samples.map(s => s.squared))
}

/** Independent, sampled geometric error in primitive-local units. Both
 * index lists reference original rows, including after applying a full
 * sampled skin or morph pose. This is not a Hausdorff bound. The weighted
 * simplifier error includes normals and UVs and cannot be projected as
 * a distance. The caller owns all buffers and already checked index bounds. */
export function sampleLodDistance(points: Float32Array, source: Uint32Array, candidate: Uint32Array): number {
  if (source === candidate) return 0
  return Math.sqrt(Math.max(sampledErrorSquared(points,source,candidate), sampledErrorSquared(points,candidate,source)))
}
