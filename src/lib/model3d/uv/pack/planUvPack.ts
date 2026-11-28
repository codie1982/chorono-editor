import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCornerEdit } from '../uvCornerEdit'
import { assertUvResolution } from '../uvMetricSpace'
import type { UvTopology } from '../uvTopology'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { buildUvPackCharts, type UvPackChart } from './uvPackCharts'
import { searchUvPack, type UvPackPlacement } from './searchUvPack'
import { packBoundsDistance, packRectangle, rotatePackPoint, solidPackShape, uvPackShape, type PackRect, type PackShape } from './uvPackGeometry'
import { validateUvPack, type PackFootprint, type PackGap } from './validateUvPack'

export interface UvPackOptions {
  readonly profile: 'contour' | 'rectangle'
  readonly rotate: boolean
  readonly allowHoles: boolean
  readonly gap: number
  readonly border: number
  readonly rasterCell: number
  /** Optional subregion and exclusions in authored unit-tile coordinates. */
  readonly region?: PackRect
  readonly reserved?: readonly PackRect[]
}

export interface UvPackRequest {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly pins: Readonly<Record<string, UvPin>>
  readonly resolution: UvPoint
  readonly options: UvPackOptions
}

export interface UvPackResult extends UvCornerEdit {
  readonly placements: readonly UvPackPlacement[]
  readonly protected: readonly { readonly id: string; readonly reason: NonNullable<UvPackChart['fixed']> }[]
  readonly attempts: number
  readonly minimumGap?: PackGap
  readonly edgeClearance: number
  readonly placedCoverage: number
  readonly region?: PackRect
  readonly reserved: readonly PackRect[]
}

/** Search one texture tile at fixed pixel density. A successful result is a
 * detached rigid edit of whole charts. The final independent validator
 * rebuilds exact shapes from the proposed UV coordinates and checks padding,
 * containment and collisions. No partial placement is returned. */
export function planUvPack({ topology, faceIds, pins, resolution, options }: UvPackRequest): UvPackResult {
  const { profile, rotate, allowHoles, gap, border, rasterCell, region, reserved = [] } = options
  assertUvResolution(resolution)
  if (profile !== 'contour' && profile !== 'rectangle') throw new Error('Choose a UV pack profile.')
  if (![gap, border].every(value => Number.isFinite(value) && value >= 0)) throw new Error('UV gap and border must be nonnegative pixels.')
  if (!Number.isInteger(rasterCell) || rasterCell < 1 || rasterCell > 512) throw new Error('Choose a raster cell size from 1 to 512 pixels.')
  const destination = packPixelRect(region ?? [0, 0, 1, 1], resolution)
  const usable: PackRect = [destination[0] + border, destination[1] + border, destination[2] - border, destination[3] - border]
  if (usable[0] >= usable[2] || usable[1] >= usable[3]) throw new Error('The border margin leaves no room in the UV pack region.')
  const charts = buildUvPackCharts(topology, faceIds, pins, resolution)
  const active = charts.filter(chart => !chart.fixed)
  if (!active.length) throw new Error('Select movable UV islands. Hard pins and shared points protect their islands.')
  const protectedCharts = charts.flatMap(({ id, fixed }) => fixed ? [{ id, reason: fixed }] : [])
  const protect = (shape: PackShape) => allowHoles ? shape : solidPackShape(shape)
  const actualObstacles: PackFootprint[] = []
  for (const { id, shape, fixed } of charts) {
    if (fixed && packBoundsDistance(shape.bounds, usable) <= gap) actualObstacles.push({ id, shape: protect(shape) })
  }
  reserved.forEach((rect, i) => actualObstacles.push({ id: `reserved region ${i + 1}`, shape: packRectangle(packPixelRect(rect, resolution)) }))
  const searchShape = ({ id, shape }: PackFootprint): PackFootprint => ({ id, shape: profile === 'rectangle' ? packRectangle(shape.bounds) : protect(shape) })
  const { placements, attempts } = searchUvPack({ moving: active.map(searchShape), fixed: actualObstacles.map(searchShape),
    resolution, usable, gap, rasterCell, rotate })
  if (!placements) throw new Error(`No complete ${profile} layout found at the current texel density (${attempts.toLocaleString('en-US')} trials).`)

  const byId = new Map(active.map(chart => [chart.id, chart]))
  const corners: Record<string, UvPoint> = {}, points: Record<string, UvPoint> = {}
  const pinPatch: Record<string, UvPin> = { ...pins }
  let movedPins = false
  const placed = placements.map(placement => {
    const { corners: chartCorners, triangles, id } = byId.get(placement.id)!
    const map = uvPackPointTransform(placement, resolution)
    for (const corner of chartCorners) {
      const uv = map(corner.uv)
      if (uv[0] !== corner.uv[0] || uv[1] !== corner.uv[1]) {
        corners[corner.id] = uv
        points[corner.pointId] = uv
      }
      const pin = pins[corner.id]
      if (pin?.weight !== undefined) {
        const target = map(pin.uv)
        if (target[0] !== pin.uv[0] || target[1] !== pin.uv[1]) {
          pinPatch[corner.id] = { ...pin, uv: target }
          movedPins = true
        }
      }
    }
    const shape = uvPackShape(triangles.map(triangle => ({ ...triangle, uv: [map(triangle.uv[0]), map(triangle.uv[1]), map(triangle.uv[2])] })), resolution)
    if (!shape) throw new Error(`Packed UV island ${id} has no usable area.`)
    return { id, shape } satisfies PackFootprint
  })
  const validation = validateUvPack(placed.map(({ id, shape }) => ({ id, shape: protect(shape) })), actualObstacles, destination, gap, border)
  validateUvCoordinateEdit(topology, corners)
  if (!Object.keys(points).length) throw new Error('The UV islands already match this packed layout.')
  const area = placed.reduce((sum, item) => sum + item.shape.area, 0)
  const [, , right, top] = destination
  const placedCoverage = area / ((right - destination[0]) * (top - destination[1]))
  return { corners, points, pins: movedPins ? pinPatch : undefined, placements, protected: protectedCharts,
    attempts, ...validation, placedCoverage, region, reserved }
}

/** Convert a normalized, nonempty rectangle to the image's physical pixels. */
function packPixelRect([u0, v0, u1, v1]: PackRect, [w, h]: UvPoint): PackRect {
  if (![u0, v0, u1, v1].every(value => Number.isFinite(value) && value >= 0 && value <= 1) || u1 <= u0 || v1 <= v0)
    throw new Error('UV pack regions must be ordered rectangles inside the unit tile.')
  return [u0 * w, v0 * h, u1 * w, v1 * h]
}

/** Map corner and soft-pin targets through exactly the same pixel-space
 * rigid transform. A quarter turn preserves physical texture aspect. */
function uvPackPointTransform({ turn, offset: [x, y] }: UvPackPlacement, [w, h]: UvPoint): (uv: UvPoint) => UvPoint {
  if (turn === 0 && x === 0 && y === 0) return uv => uv
  return ([u, v]) => {
    const [px, py] = rotatePackPoint([u * w, v * h], turn)
    return [(px + x) / w, (py + y) / h]
  }
}
