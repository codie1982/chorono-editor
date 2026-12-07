export interface MeshSoftSelection {
  readonly enabled: boolean
  /** Radius in the mesh adapter's local length unit. */
  readonly falloff: number
  readonly pinch: number
  readonly bubble: number
}

/** Evaluate the shared chart and transform curve at normalized distance t.
 * Neutral settings use Mesh2D Topology §4.4's quartic profile. Pinch changes its
 * exponent. Bubble raises or lowers only the curve interior. */
export function meshSoftInfluence(t: number, settings: MeshSoftSelection): number {
  if (t <= 0) return 1
  if (t >= 1) return 0
  const base = (1 - t * t) ** (2 * 2 ** settings.pinch)
  return Math.max(0, Math.min(1, base + 2 * settings.bubble * t * (1 - t)))
}

type PointTree = { point: number; axis: number; left?: PointTree; right?: PointTree }
type Coordinate = (index: number, axis: number) => number

/** Compute nearest-seed Euclidean weights in two or three local axes. A
 * balanced k-d tree per optional group bounds stack depth and prunes queries.
 * Direct selections weigh one. Positive results follow source ID order. */
export function meshSoftWeightsForCoordinates(ids: readonly string[], selectedIds: readonly string[], settings: MeshSoftSelection,
  dimensions: 2 | 3, coordinate: Coordinate, group?: (index: number) => number): ReadonlyMap<string, number> | undefined {
  const { enabled, falloff } = settings
  if (!enabled || !Number.isFinite(falloff) || falloff <= 0 || !selectedIds.length || selectedIds.length === ids.length) return undefined
  const selected = new Set(selectedIds), seeds = new Map<number, number[]>()
  ids.forEach((id, index) => {
    if (!selected.has(id)) return
    const key = group?.(index) ?? 0, members = seeds.get(key) ?? []
    members.push(index)
    seeds.set(key, members)
  })
  if (!seeds.size) return undefined
  const trees = new Map(Array.from(seeds, ([key, members]) => [key, buildTree(members, 0, dimensions, coordinate)]))
  const weights = new Map<string, number>(), limit = falloff ** 2
  ids.forEach((id, index) => {
    const tree = trees.get(group?.(index) ?? 0)
    if (!tree) return
    const weight = selected.has(id) ? 1
      : meshSoftInfluence(Math.sqrt(nearestDistance(tree, index, limit, dimensions, coordinate)) / falloff, settings)
    if (weight > 0) weights.set(id, weight)
  })
  return weights
}

/** Split seed indices around each axis median. The caller owns coordinates. */
function buildTree(points: number[], axis: number, dimensions: 2 | 3, coordinate: Coordinate): PointTree | undefined {
  if (!points.length) return undefined
  points.sort((a, b) => coordinate(a, axis) - coordinate(b, axis))
  const median = Math.floor(points.length / 2), next = (axis + 1) % dimensions
  return { point: points[median], axis, left: buildTree(points.slice(0, median), next, dimensions, coordinate),
    right: buildTree(points.slice(median + 1), next, dimensions, coordinate) }
}

/** The split plane excludes a subtree when it is farther than the closest hit. */
function nearestDistance(tree: PointTree | undefined, point: number, best: number, dimensions: 2 | 3, coordinate: Coordinate): number {
  if (!tree) return best
  let distance = 0
  for (let axis = 0; axis < dimensions; axis++) distance += (coordinate(point, axis) - coordinate(tree.point, axis)) ** 2
  const axisDistance = coordinate(point, tree.axis) - coordinate(tree.point, tree.axis)
  const near = axisDistance < 0 ? tree.left : tree.right
  const far = axisDistance < 0 ? tree.right : tree.left
  const next = nearestDistance(near, point, Math.min(best, distance), dimensions, coordinate)
  return axisDistance ** 2 < next ? nearestDistance(far, point, next, dimensions, coordinate) : next
}
