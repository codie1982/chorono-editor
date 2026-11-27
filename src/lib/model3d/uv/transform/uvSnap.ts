import type { UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import type { UvTransformPoint, UvTransformSelection } from './uvTransformSelection'

export type UvSnapTarget = 'grid' | 'pixel-edge' | 'texel-center' | 'point' | 'edge'
export interface UvSnapOptions {
  readonly target: UvSnapTarget
  readonly tile: UvPoint
  readonly lockTile: boolean
  readonly reach: number
  readonly divisions: number
}
type UvSegment = readonly [UvPoint, UvPoint]

/** Snap each selected fan onto a tile-relative lattice or a nearby unselected
 * UV point/segment. Distance and reach are in actual texels. Stable topology
 * order breaks distance ties. A tile lock permits the inclusive tile bounds. */
export function snapUvPoints(topology: UvTopology, selection: UvTransformSelection, resolution: UvPoint, options: UvSnapOptions) {
  const { tile, target, reach, divisions, lockTile } = options
  if (!tile.every(Number.isInteger) || !Number.isFinite(reach) || reach <= 0 || !Number.isInteger(divisions) || divisions < 1 || divisions > 256)
    throw new Error('Snap needs integer tile coordinates, positive reach, and 1–256 grid divisions.')
  const [w, h] = resolution
  const texels = ([u, v]: UvPoint): UvPoint => [(u - tile[0]) * w, (v - tile[1]) * h]
  const toUv = ([x, y]: UvPoint): UvPoint => [tile[0] + x / w, tile[1] + y / h]
  const inside = ([x, y]: UvPoint) => x >= 0 && x <= w && y >= 0 && y <= h
  const targets = target === 'point' || target === 'edge' ? geometrySnapTargets(topology, selection, target, texels, lockTile ? resolution : undefined) : []
  const found = new Map<UvTransformPoint, UvPoint>()
  const lattice = (point: UvPoint): UvPoint => {
    const center = target === 'texel-center' ? .5 : 0
    const intervals = target === 'grid' ? [divisions, divisions] : [w, h]
    const snapAxis = (axis: 0 | 1) => {
      const cells = intervals[axis], pixels = resolution[axis]
      let value = Math.round(point[axis] * cells / pixels - center) + center
      if (lockTile) value = Math.max(center, Math.min(cells - center, value))
      return value * pixels / cells
    }
    return [snapAxis(0), snapAxis(1)]
  }
  for (const point of selection.points) {
    const origin = texels(point.point)
    if (lockTile && !inside(origin)) throw new Error('The UV selection is outside the locked tile.')
    const candidate = target === 'point' || target === 'edge'
      ? closestUvSegment(origin, targets, reach) : lattice(origin)
    if (candidate && Math.hypot(candidate[0] - origin[0], candidate[1] - origin[1]) <= reach)
      found.set(point, toUv(candidate))
  }
  return found
}

/** One sorted target per unselected point or geometric UV edge use. Keep
 * authored order for deterministic ties, including duplicate edge views. */
function geometrySnapTargets(topology: UvTopology, selection: UvTransformSelection, target: 'point' | 'edge',
  texels: (point: UvPoint) => UvPoint, tileSize?: UvPoint) {
  const segments: UvSegment[] = []
  if (target === 'point') {
    const used = new Set<string>()
    for (const face of Array.from(topology.faces.values())) for (const corner of face.corners) {
      if (selection.byCorner.has(corner.id) || used.has(corner.pointId)) continue
      used.add(corner.pointId)
      const point = texels(corner.uv)
      segments.push([point, point])
    }
  } else {
    for (const edge of Array.from(topology.edges.values())) for (const { from, to } of edge.uses) {
      if (!selection.byCorner.has(from.id) && !selection.byCorner.has(to.id)) segments.push([texels(from.uv), texels(to.uv)])
    }
  }
  return segments.flatMap((segment, order) => {
    const clipped = tileSize ? clipUvSegment(segment, tileSize) : segment
    if (!clipped) return []
    const [a, b] = clipped
    return [{ a, b, order, left: Math.min(a[0], b[0]), right: Math.max(a[0], b[0]),
      bottom: Math.min(a[1], b[1]), top: Math.max(a[1], b[1]) }]
  }).sort((a, b) => a.left - b.left || a.order - b.order)
}

/** Nearest clamped segment projection, with a bounding-box reach filter. */
function closestUvSegment([x, y]: UvPoint, targets: ReturnType<typeof geometrySnapTargets>, reach: number): UvPoint | undefined {
  let best = reach * reach, chosen: UvPoint | undefined, order = Infinity
  for (const target of targets) {
    const { a, b, left, right, bottom, top } = target
    if (left > x + reach) break
    if (right < x - reach || bottom > y + reach || top < y - reach) continue
    const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, (dx * (x - a[0]) + dy * (y - a[1])) / length))
    const point: UvPoint = [a[0] + dx * t, a[1] + dy * t]
    const distance = (point[0] - x) ** 2 + (point[1] - y) ** 2
    if (distance < best || distance === best && target.order < order) {
      best = distance
      chosen = point
      order = target.order
    }
  }
  return chosen
}


/** Intersect the segment parameter range with both tile slabs. Snap searches
 * the resulting finite segment, including its intersections with tile edges. */
function clipUvSegment([a, b]: UvSegment, limits: UvPoint): UvSegment | undefined {
  let enter = 0, leave = 1
  for (let axis = 0; axis < 2; axis++) {
    const delta = b[axis] - a[axis]
    if (delta === 0) {
      if (a[axis] < 0 || a[axis] > limits[axis]) return undefined
      continue
    }
    const low = -a[axis] / delta, high = (limits[axis] - a[axis]) / delta
    enter = Math.max(enter, Math.min(low, high))
    leave = Math.min(leave, Math.max(low, high))
    if (enter > leave) return undefined
  }
  const at = (t: number): UvPoint => [0, 1].map(axis =>
    Math.max(0, Math.min(limits[axis], a[axis] + (b[axis] - a[axis]) * t))) as [number, number]
  return [at(enter), at(leave)]
}
