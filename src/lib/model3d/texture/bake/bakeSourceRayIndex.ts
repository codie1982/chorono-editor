import { Box3, Ray, Vector3 } from 'three'
import type { BakeTriangle } from './textureBakeSource'

interface BakeRayTriangle {
  readonly source: BakeTriangle
  readonly ordinal: number
  readonly a: Vector3
  readonly b: Vector3
  readonly c: Vector3
  readonly bounds: Box3
  readonly center: Vector3
}

interface BakeRayBranch {
  readonly box: Box3
  readonly first?: BakeRayBranch
  readonly second?: BakeRayBranch
  readonly triangles?: readonly BakeRayTriangle[]
}

/** Build a deterministic median-split index over detached source triangles.
 * Bounds are closed, and leaf size caps exact intersection work. Only Three's
 * vector and intersection math is used. No decoded geometry is retained. */
export function buildBakeRayIndex(source: readonly BakeTriangle[]): BakeRayBranch {
  const triangles = source.map(triangle => {
    const { ordinal, positions: [p0, p1, p2] } = triangle
    const a = new Vector3(...p0), b = new Vector3(...p1), c = new Vector3(...p2)
    const bounds = new Box3().expandByPoint(a).expandByPoint(b).expandByPoint(c)
    return { source: triangle, ordinal, a, b, c, bounds, center: bounds.getCenter(new Vector3()) }
  })
  return split(triangles)
}

/** Balance by triangle centroid along the longest node axis. */
function split(triangles: BakeRayTriangle[]): BakeRayBranch {
  const box = new Box3()
  for (const triangle of triangles) box.union(triangle.bounds)
  if (triangles.length <= 8) return { box, triangles }
  const extent = box.getSize(new Vector3())
  const axis = extent.x >= extent.y && extent.x >= extent.z ? 'x' : extent.y >= extent.z ? 'y' : 'z'
  triangles.sort((a, b) => a.center[axis] - b.center[axis] || a.ordinal - b.ordinal)
  const mid = Math.floor(triangles.length / 2)
  return { box, first: split(triangles.slice(0, mid)), second: split(triangles.slice(mid)) }
}

export type CageRayHit = 0 | 1 | 2

/** Count distinct intersections along a finite cage segment. Hits at the same
 * position, such as a shared source edge, count once within the ray tolerance.
 * A callback receives the deterministic hit only when the cage is unambiguous. */
export function countCageRayHits(index: BakeRayBranch, ray: Ray, far: number, charge: (work: number) => void,
  onHit?: (source: BakeTriangle, point: Vector3) => void): CageRayHit {
  const epsilon = Math.max(1e-8, far * 1e-7)
  let first: number | undefined, chosen: BakeTriangle | undefined
  const hitPoint = onHit ? new Vector3() : undefined
  const multiple = visitRayHits(index, ray, far + epsilon, charge, (source, point, distance) => {
    if (first !== undefined && Math.abs(first - distance) > epsilon) return true
    if (first === undefined || onHit && source.ordinal < chosen!.ordinal) {
      first = distance
      chosen = source
      hitPoint?.copy(point)
    }
    return false
  })
  if (multiple) return 2
  if (!chosen) return 0
  if (onHit) onHit(chosen, hitPoint!)
  return 1
}

/** Test finite visibility in either winding. Discard hits within the surface
 * bias and exit on the first blocker. All lengths are in scene units. */
export function hasBakeOccluder(index: BakeRayBranch, ray: Ray, far: number, bias: number, charge: (work: number) => void): boolean {
  return visitRayHits(index, ray, far, charge, (_source, _point, distance) => distance > bias)
}

/** Visit intersections in deterministic BVH order and charge each bound and
 * triangle test. The callback borrows one point until its next invocation. */
function visitRayHits(index: BakeRayBranch, ray: Ray, far: number, charge: (work: number) => void,
  visit: (source: BakeTriangle, point: Vector3, distance: number) => boolean): boolean {
  const pending = [index]
  const point = new Vector3()
  const farSquared = far ** 2
  for (let node = pending.pop(); node; node = pending.pop()) {
    charge(1)
    if (!node.box.containsPoint(ray.origin)
      && (!ray.intersectBox(node.box, point) || ray.origin.distanceToSquared(point) > farSquared)) continue
    if (node.first && node.second) { pending.push(node.first, node.second); continue }
    for (const { a, b, c, source } of node.triangles ?? []) {
      charge(1)
      if (!ray.intersectTriangle(a, b, c, false, point)) continue
      const distanceSquared = point.distanceToSquared(ray.origin)
      if (distanceSquared <= farSquared && visit(source, point, Math.sqrt(distanceSquared))) return true
    }
  }
  return false
}
