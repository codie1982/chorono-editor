import type { UvCornerEdit } from '../uvCornerEdit'
import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCorner, UvTopology } from '../uvTopology'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { measureUvSurface, uvAreaTotals } from './uvMeasuredSurface'
import { uvPackTiles, type UvPackingSource } from '../pack/uvPackingSource'
import { uvTileForPoints } from '../uvTiles'

export type UvDensityMethod = { readonly kind: 'target'; readonly target: number }
  | { readonly kind: 'equalize'; readonly weight: 'area' | 'island' }

export interface UvDensityRequest {
  readonly topology: UvTopology
  readonly islands: readonly string[]
  readonly pins: Readonly<Record<string, UvPin>>
  readonly world?: readonly number[]
  readonly resolution: UvPoint
  readonly method: UvDensityMethod
  readonly packing?: UvPackingSource
}

export interface UvDensityResult extends UvCornerEdit {
  readonly target: number
  readonly islands: readonly { readonly id: string; readonly before: number; readonly after: number; readonly locked: boolean }[]
  readonly moved: number
}

/** Uniformly scale complete islands to a physical texel density without
 * changing shape or welding corners. A single hard position anchors scale.
 * Equalize skips multiply anchored islands and derives an area-preserving
 * RMS target from the movable group, with explicit weighting. */
export function planUvDensity({ topology, islands, pins, world, resolution, method, packing }: UvDensityRequest): UvDensityResult {
  if (!world) throw new Error('Texel density needs a mesh world transform in metres.')
  if (!islands.length) throw new Error('Select UV islands to scale.')
  const measured = measureUvSurface(topology, resolution, world, packing)
  const tiled = uvPackTiles(packing, resolution).size > 1
  const pointIsland = new Map<string, string | null>()
  for (const face of Array.from(topology.faces.values())) {
    const island = topology.faceIsland.get(face.id)!
    for (const corner of face.corners) {
      if (!pointIsland.has(corner.pointId)) pointIsland.set(corner.pointId, island)
      else if (pointIsland.get(corner.pointId) !== island) pointIsland.set(corner.pointId, null)
    }
  }
  const selected = Array.from(new Set(islands), id => {
    const faceIds = topology.islands.get(id)
    if (!faceIds) throw new Error(`UV island ${id} is no longer available.`)
    const corners = faceIds.flatMap(face => topology.faces.get(face)!.corners)
    const tile = tiled ? uvTileForPoints(corners.map(corner => corner.uv)) : undefined
    if (tiled && tile === undefined) throw new Error(`Split island ${id} along its UDIM boundary before scaling density.`)
    const triangles = faceIds.flatMap(face => measured.get(face) ?? [])
    if (triangles.some(value => value.issues.length)) throw new Error(`Isolate and repair invalid faces on island ${id} before scaling density.`)
    const area = uvAreaTotals(triangles)
    if (!area.density) throw new Error(`Island ${id} has no measurable texel density.`)
    let hard: UvPoint | undefined, locked = false
    for (const corner of corners) {
      const pin = pins[corner.id]
      if (pin && pin.weight === undefined) {
        if (corner.uv[0] !== pin.uv[0] || corner.uv[1] !== pin.uv[1])
          throw new Error(`Island ${id} has a hard pin away from its authored UV point.`)
        if (hard && (hard[0] !== pin.uv[0] || hard[1] !== pin.uv[1])) locked = true
        hard = pin.uv
      }
      if (pointIsland.get(corner.pointId) !== id) locked = true
    }
    return { id, corners, density: area.density, surface: area.surfaceArea, hard, locked, tile }
  })
  const movable = selected.filter(island => !island.locked)
  if (!movable.length) throw new Error('The selected islands are locked by hard pins or shared point ownership.')
  let target: number
  if (method.kind === 'target') {
    target = method.target
  } else {
    let sum = 0, weight = 0
    for (const island of movable) {
      const importance = method.weight === 'area' ? island.surface : 1
      sum += island.density ** 2 * importance
      weight += importance
    }
    target = Math.sqrt(sum / weight)
  }
  if (!Number.isFinite(target) || target <= 0) throw new Error('Enter a positive target density in px/m.')
  const corners: Record<string, UvPoint> = {}, points: Record<string, UvPoint> = {}
  let moved = 0
  const rows = selected.map(island => {
    const unchanged = Math.abs(island.density / target - 1) <= 1e-10
    if (method.kind === 'target' && island.locked && !unchanged)
      throw new Error(`Island ${island.id} cannot scale with its hard pins or shared UV ownership.`)
    if (island.locked || unchanged) return { id: island.id, before: island.density, after: island.density, locked: island.locked }
    const [u, v] = island.hard ?? uvIslandCenter(island.corners), scale = target / island.density
    for (const corner of island.corners) {
      const point: UvPoint = [u + (corner.uv[0] - u) * scale, v + (corner.uv[1] - v) * scale]
      if (point[0] === corner.uv[0] && point[1] === corner.uv[1]) continue
      corners[corner.id] = point
      points[corner.pointId] = point
    }
    if (island.tile !== undefined && uvTileForPoints(island.corners.map(corner => corners[corner.id] ?? corner.uv)) !== island.tile)
      throw new Error(`Scaling UV island ${island.id} would cross its UDIM boundary.`)
    moved++
    return { id: island.id, before: island.density, after: target, locked: false }
  })
  if (!moved) throw new Error('The movable islands already have the requested texel density.')
  validateUvCoordinateEdit(topology, corners)
  return { target, islands: rows, moved, corners, points }
}

/** Bounds midpoint in unnormalized atlas coordinates. */
function uvIslandCenter(corners: readonly UvCorner[]): UvPoint {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity
  for (const { uv: [u, v] } of corners) {
    left = Math.min(left, u); right = Math.max(right, u)
    bottom = Math.min(bottom, v); top = Math.max(top, v)
  }
  return [(left + right) / 2, (bottom + top) / 2]
}
