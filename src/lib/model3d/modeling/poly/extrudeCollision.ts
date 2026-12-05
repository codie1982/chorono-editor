import { orient2d } from 'robust-predicates'
import type { ModelVector } from '../../content/types'
import type { MeshSnapshot } from './meshSnapshot'
import { triangulateMesh } from './meshTriangulation'

type Point = readonly [number, number, number]
type Triangle = { face: string; ids: readonly string[]; points: readonly Point[]; min: Point; max: Point }
const collisionBudget = 2_000_000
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
  assertSurfaceCollisions(mesh, changed, epsilon, `Extrude ${operationId}`)
}

/** Full local-metre surface guard for topology-producing operations. Checks
 * every distinct-face triangle pair using the same robust predicates as
 * Extrude. Shared topological vertices/edges may touch; positive overlap and
 * crossings reject. Most authoring tools retain the 2M all-pairs admission
 * cap. Fixed-topology Skin can use a conservative sweep with the same cap
 * on visited candidates. Both paths run the same exact narrow phase. */
export function assertMeshSelfIntersectionFree(mesh: MeshSnapshot, epsilon: number, label: string,
  admission: 'all-pairs' | 'sweep' = 'all-pairs'): void {
  assertSurfaceCollisions(mesh, null, epsilon, label, admission)
}

/** Shared pair preparation and narrow phase. null selects a full-surface
 * audit; a face set retains Extrude's changed-versus-retained contract. */
function assertSurfaceCollisions(mesh: MeshSnapshot, changed: ReadonlySet<string> | null, epsilon: number, label: string,
  admission: 'all-pairs' | 'sweep' = 'all-pairs'): void {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, point(vertex.position)]))
  const triangles: Triangle[] = triangulateMesh(mesh).map(triangle => {
    const ids = triangle.corners.map(corner => corner.vertexId)
    const points = ids.map(id => positions.get(id)!)
    const [a, b, c] = points
    return { face: triangle.faceId, ids, points,
      min: [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2])],
      max: [Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]), Math.max(a[2], b[2], c[2])] }
  })
  if (admission === 'sweep' && !changed) { auditSweep(triangles, epsilon, label); return }
  const added = changed ? triangles.filter(triangle => changed.has(triangle.face)) : triangles
  const retained = changed ? triangles.filter(triangle => !changed.has(triangle.face)) : triangles
  if ((changed ? added.length * retained.length : triangles.length * (triangles.length - 1) / 2) > collisionBudget) throw new Error(`${label} collision budget exceeded.`)
  for (let i = 0; i < added.length; i++) for (let j = changed ? 0 : i + 1; j < retained.length; j++) {
    auditTrianglePair(added[i], retained[j], epsilon, label)
  }
}

/** Visit X-overlapping bounds in stable order (local metres). Once a start
 * lies beyond the first triangle's end plus tolerance, all later bounds are
 * disjoint. Charge each visited candidate, even if Y or Z rejects it. */
function auditSweep(triangles: Triangle[], epsilon: number, label: string): void {
  triangles.sort((a, b) => a.min[0] - b.min[0])
  let visited = 0
  for (let i = 0; i < triangles.length; i++) {
    const a = triangles[i]
    for (let j = i + 1; j < triangles.length; j++) {
      const b = triangles[j]
      if (a.max[0] < b.min[0] - epsilon) break
      if (++visited > collisionBudget) throw new Error(`${label} collision budget exceeded.`)
      auditTrianglePair(a, b, epsilon, label)
    }
  }
}

/** Apply the same contact rules after conservative bound rejection. */
function auditTrianglePair(a: Triangle, b: Triangle, epsilon: number, label: string): void {
  if (a.face === b.face) return
  for (let axis = 0; axis < 3; axis++) {
    if (a.max[axis] < b.min[axis] - epsilon || b.max[axis] < a.min[axis] - epsilon) return
  }
  const shared = a.points.filter((_point, index) => b.ids.includes(a.ids[index]))
  const allowed = (p: Point) => shared.some(q => Math.hypot(...subtract(p, q)) <= epsilon)
    || shared.length === 2 && onSegment(p, shared[0], shared[1], epsilon)
  if (crosses(a.points, b.points, epsilon, allowed) || crosses(b.points, a.points, epsilon, allowed))
    throw new Error(`SELF_INTERSECTION: ${label} intersects face ${b.face}.`)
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
