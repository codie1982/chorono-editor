import earcut, { deviation } from 'earcut'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { ringArea, ringContains } from '@/lib/geometry/planar/contours'
import type { FluidSurfaceGeometry } from './FluidSurfaceGeometry'

const MAX_CONTAINMENT_EDGE_VISITS = 2_000_000

interface RingRecord {
  readonly area: number
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
  points: Vec2[]
  depth: number
  parent: number
}

/** Classify disjoint nested marching rings by parity, preserving holes and
 * islands within holes. Earcut triangulates each material component using
 * local translated coordinates, then area checks and positive triangle
 * orientation prepare common render/export geometry. */
export function meshFluidSurface(rings: Vec2[][]): Omit<FluidSurfaceGeometry, 'gridSamples'> {
  const ordered = classify(rings)
  const positions: number[] = []
  const indices: number[] = []
  const holesByOuter = new Map<number, RingRecord[]>()
  let islands = 0, holes = 0
  ordered.forEach(record => {
    const hole = record.depth % 2 === 1
    if ((record.area < 0) !== hole) record.points = [record.points[0], ...record.points.slice(1).reverse()]
    if (!hole) {
      islands++
      return
    }
    holes++
    const siblings = holesByOuter.get(record.parent)
    if (siblings) siblings.push(record)
    else holesByOuter.set(record.parent, [record])
  })
  ordered.forEach((record, index) => {
    if (record.depth % 2 === 0) triangulateGroup(record, holesByOuter.get(index) ?? [], positions, indices)
  })
  return {
    rings: ordered.map(record => record.points),
    positionsPx: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    islands,
    holes,
  }
}

/** Descending area makes every possible parent precede its descendants.
 * Start search at the smallest previous ring and reject incoherent bounds
 * before an exact strict-interior query. The first containing ring is parent. */
function classify(rings: Vec2[][]): RingRecord[] {
  const ordered = rings.map(prepare).sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  let visits = 0
  for (let index = 0; index < ordered.length; index++) {
    const ring = ordered[index]
    for (let parentIndex = index - 1; parentIndex >= 0; parentIndex--) {
      const parent = ordered[parentIndex]
      if (ring.minX < parent.minX || ring.maxX > parent.maxX || ring.minY < parent.minY || ring.maxY > parent.maxY) continue
      visits += parent.points.length
      if (visits > MAX_CONTAINMENT_EDGE_VISITS) throw new RangeError('Metaball outline exceeds its nesting work capacity.')
      if (!ringContains(parent.points, ring.points[0])) continue
      ring.parent = parentIndex
      ring.depth = parent.depth + 1
      break
    }
  }
  return ordered
}

/** Measure ring winding and candidate bounds without extra coordinate copies. */
function prepare(points: Vec2[]): RingRecord {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const { x, y } of points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const area = ringArea(points)
  if (!Number.isFinite(area) || area === 0) throw new Error('Metaball outline has no representable area.')
  return { points, area, minX, minY, maxX, maxY, depth: 0, parent: -1 }
}

/** Triangulate one material region. Zero-area triangles can occur on a
 * mathematically straight run and contribute no coverage. All published
 * triangles are positive in Chorono's X-right/Y-down coordinate convention. */
function triangulateGroup(outer: RingRecord, holes: RingRecord[], positions: number[], indices: number[]): void {
  const offset = positions.length / 2
  const { x: originX, y: originY } = outer.points[0]
  const coordinates: number[] = []
  const holeStarts: number[] = []
  const group = [outer, ...holes]
  group.forEach((record, index) => {
    if (index > 0) holeStarts.push(coordinates.length / 2)
    for (const { x, y } of record.points) {
      coordinates.push(x - originX, y - originY)
      positions.push(x, y)
    }
  })
  const triangles = earcut(coordinates, holeStarts, 2)
  const error = deviation(coordinates, holeStarts, 2, triangles)
  if (!triangles.length || triangles.length % 3 !== 0 || !Number.isFinite(error) || error > 1e-8) {
    throw new Error('Metaball triangles do not cover the extracted contours.')
  }
  for (let index = 0; index < triangles.length; index += 3) {
    const a = triangles[index], b = triangles[index + 1], c = triangles[index + 2]
    const x = coordinates[a * 2], y = coordinates[a * 2 + 1]
    const cross = (coordinates[b * 2] - x) * (coordinates[c * 2 + 1] - y)
      - (coordinates[b * 2 + 1] - y) * (coordinates[c * 2] - x)
    if (cross > 0) indices.push(a + offset, b + offset, c + offset)
    else if (cross < 0) indices.push(a + offset, c + offset, b + offset)
  }
}
