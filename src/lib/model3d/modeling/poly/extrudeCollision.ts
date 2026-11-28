import { orient2d } from 'robust-predicates'
import type { ModelVector } from '../../content/types'
import type { MeshSnapshot } from './meshSnapshot'
import { triangulateMesh } from './meshTriangulation'

type Point = readonly [number, number, number]
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const point = (p: ModelVector): Point => [p.x, p.y, p.z]

/** Validate changed extrusion faces against retained surfaces. Expected shared
 * vertices/edges may touch, while crossings and positive coplanar overlap fail.
 * Works in local metres with the caller's scale-relative length tolerance.
 * A 2M triangle-pair budget bounds synchronous work. No candidate is mutated.
 * This is a local operation guard, independent of full imported-mesh auditing. */
export function assertExtrudeCollisionFree(mesh: MeshSnapshot, changed: ReadonlySet<string>, epsilon: number, operationId: string): void {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, point(vertex.position)]))
  const triangles = triangulateMesh(mesh).map(triangle => ({ face: triangle.faceId,
    ids: triangle.corners.map(corner => corner.vertexId), points: triangle.corners.map(corner => positions.get(corner.vertexId)!) }))
  const added = triangles.filter(triangle => changed.has(triangle.face)), retained = triangles.filter(triangle => !changed.has(triangle.face))
  if (added.length * retained.length > 2_000_000) throw new Error('Extrude collision budget exceeded.')
  for (const a of added) for (const b of retained) {
    if ([0, 1, 2].some(axis => Math.max(...a.points.map(p => p[axis])) < Math.min(...b.points.map(p => p[axis])) - epsilon
      || Math.max(...b.points.map(p => p[axis])) < Math.min(...a.points.map(p => p[axis])) - epsilon)) continue
    const shared = a.ids.filter(id => b.ids.includes(id)).map(id => positions.get(id)!)
    const allowed = (p: Point) => shared.some(q => Math.hypot(...subtract(p, q)) <= epsilon)
      || shared.length === 2 && onSegment(p, shared[0], shared[1], epsilon)
    if (crosses(a.points, b.points, epsilon, allowed) || crosses(b.points, a.points, epsilon, allowed))
      throw new Error(`SELF_INTERSECTION: Extrude ${operationId} intersects face ${b.face}.`)
  }
}

/** Closed segment membership only permits the exact shared topological edge. */
function onSegment(p: Point, a: Point, b: Point, epsilon: number): boolean {
  const direction = subtract(b, a), delta = subtract(p, a), length2 = dot(direction, direction)
  const t = dot(direction, delta) / length2
  return t >= 0 && t <= 1 && Math.hypot(...cross(direction, delta)) <= epsilon * Math.sqrt(length2)
}

/** Segment-plane crossing and coplanar positive-area triangle overlap. Robust
 * planar signs determine inside/crossing, with explicit distance tolerance. */
function crosses(a: readonly Point[], b: readonly Point[], epsilon: number, allowed: (p: Point) => boolean): boolean {
  const normal = cross(subtract(b[1], b[0]), subtract(b[2], b[0])), magnitude = Math.hypot(...normal)
  const distance = (p: Point) => dot(subtract(p, b[0]), normal) / magnitude
  const axis = Math.abs(normal[0]) >= Math.abs(normal[1]) && Math.abs(normal[0]) >= Math.abs(normal[2]) ? 0 : Math.abs(normal[1]) >= Math.abs(normal[2]) ? 1 : 2
  const orient = (p: Point, q: Point, r: Point) => orient2d(p[(axis + 1) % 3], p[(axis + 2) % 3], q[(axis + 1) % 3], q[(axis + 2) % 3], r[(axis + 1) % 3], r[(axis + 2) % 3])
  const inside = (p: Point, triangle: readonly Point[], strict: boolean) => {
    const signs = triangle.map((q, i) => Math.sign(orient(q, triangle[(i + 1) % 3], p)))
    return strict ? signs.every(sign => sign === 1) || signs.every(sign => sign === -1)
      : signs.every(sign => sign >= 0) || signs.every(sign => sign <= 0)
  }
  if (a.every(p => Math.abs(distance(p)) <= epsilon)) {
    const centroid = (triangle: readonly Point[]): Point => [(triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3,
      (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3, (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3]
    if (a.some(p => inside(p, b, true)) || b.some(p => inside(p, a, true)) || inside(centroid(a), b, true) || inside(centroid(b), a, true)) return true
    return a.some((p, i) => b.some((q, j) => {
      const r = a[(i + 1) % 3], s = b[(j + 1) % 3]
      return orient(p, r, q) * orient(p, r, s) < 0 && orient(q, s, p) * orient(q, s, r) < 0
    }))
  }
  return a.some((p, i) => {
    const q = a[(i + 1) % 3], d0 = distance(p), d1 = distance(q)
    if (Math.abs(d0) <= epsilon && inside(p, b, false) && !allowed(p)) return true
    if (d0 * d1 >= 0) return false
    const t = d0 / (d0 - d1)
    const hit: Point = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])]
    return inside(hit, b, false) && !allowed(hit)
  })
}
