import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCornerEdit } from '../uvCornerEdit'
import { assertUvResolution } from '../uvMetricSpace'
import type { UvTopology } from '../uvTopology'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { buildUvPackCharts, type UvPackChart } from './uvPackCharts'
import { searchUvPack, type UvPackItem, type UvPackPlacement } from './searchUvPack'
import { packRectangle, scalePackShape, uvPackShape, type PackRect } from './uvPackGeometry'
import { PACK_PIXEL_TOLERANCE, validateUvPack, type PackFootprint, type PackGap } from './validateUvPack'
import { buildUvPackBins, packHolePolicy, type UvPackDestination } from './uvPackBins'
import { uvPackPivot, uvPackPointTransform } from './uvPackPlacement'
import { uvPackPolicyIndex, uvPackTiles, validUvPacking, type UvPackingSource } from './uvPackingSource'

export interface UvPackOptions {
  readonly profile: 'contour' | 'rectangle'
  readonly rotate: boolean
  readonly allowHoles: boolean
  readonly gap: number
  readonly border: number
  readonly rasterCell: number
  /** Tile-local region and exclusions repeated over the destination tiles. */
  readonly region?: PackRect
  readonly reserved?: readonly PackRect[]
  readonly targetTiles?: readonly number[]
  readonly scale?: number
}

export interface UvPackRequest {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly pins: Readonly<Record<string, UvPin>>
  readonly packing?: UvPackingSource
  readonly resolution: UvPoint
  readonly options: UvPackOptions
}

export interface UvPackTileReport {
  readonly tile: number
  readonly resolution: UvPoint
  readonly count: number
  readonly minimumGap?: PackGap
  readonly edgeClearance: number
}

export interface UvPackTransfer {
  readonly id: string
  readonly from: number
  readonly to: number
  readonly scale: number
}

export interface UvPackResult extends UvCornerEdit {
  readonly placements: readonly UvPackPlacement[]
  readonly protected: readonly { readonly id: string; readonly reason: NonNullable<UvPackChart['fixed']> }[]
  readonly attempts: number
  readonly minimumGap?: PackGap
  readonly edgeClearance: number
  readonly placedCoverage: number
  readonly tiles: readonly UvPackTileReport[]
  readonly transfers: readonly UvPackTransfer[]
  readonly region?: PackRect
  readonly reserved: readonly PackRect[]
}

/** Find complete whole-island placements in each destination's pixel space.
 * Constraints are compiled into the search, then rechecked with exact
 * coordinates before publication. Legacy channels use implicit tile 1001. */
export function planUvPack({ topology, faceIds, pins, packing, resolution, options }: UvPackRequest): UvPackResult {
  const { profile, gap, border, rasterCell, region, reserved = [], scale = 1 } = options
  assertUvResolution(resolution)
  if (!validUvPacking(packing)) throw new Error('Invalid UV pack metadata.')
  if (profile !== 'contour' && profile !== 'rectangle') throw new Error('Choose a UV pack profile.')
  if (![gap, border].every(value => Number.isFinite(value) && value >= 0)) throw new Error('UV gap and border must be nonnegative pixels.')
  if (!Number.isInteger(rasterCell) || rasterCell < 1 || rasterCell > 512) throw new Error('Choose a raster cell size from 1 to 512 pixels.')
  if (!Number.isFinite(scale) || scale < .01 || scale > 4) throw new Error('Choose a UV pack scale between 1% and 400%.')
  const tileSizes = uvPackTiles(packing, resolution)
  const charts = buildUvPackCharts(topology, faceIds, pins, tileSizes, uvPackPolicyIndex(packing))
  const active = charts.filter(chart => !chart.fixed)
  if (!active.length) throw new Error('Select movable UV islands. Hard pins and shared points protect their islands.')
  const protectedCharts = charts.flatMap(({ id, fixed }) => fixed ? [{ id, reason: fixed }] : [])
  const bins = buildUvPackBins(tileSizes, charts.filter(chart => chart.fixed), options)
  const byTile = new Map(bins.map(bin => [bin.tile, bin]))
  const moving = active.map(chart => buildPackItem(chart, Array.from(byTile.keys()), options))
  const { placements, attempts } = searchUvPack({ moving, bins, gap, rasterCell })
  if (!placements) throw new Error(`No complete ${profile} layout found at ${scale === 1 ? 'the current texel density' : 'the requested texel scale'} (${attempts.toLocaleString('en-US')} trials).`)

  const byId = new Map(active.map(chart => [chart.id, chart]))
  const corners: Record<string, UvPoint> = {}, points: Record<string, UvPoint> = {}
  const pinPatch: Record<string, UvPin> = { ...pins }
  let movedPins = false
  const footprints = new Map<number, PackFootprint[]>()
  const transfers: UvPackTransfer[] = []
  for (const placement of placements) {
    const chart = byId.get(placement.id)!, target = byTile.get(placement.tile)!
    const { corners: chartCorners, triangles, source, policy, id } = chart
    const factor = policy.scale ? 1 : scale
    const map = uvPackPointTransform(placement, source, target, factor)
    for (const corner of chartCorners) {
      const uv = map(corner.uv)
      if (uv[0] !== corner.uv[0] || uv[1] !== corner.uv[1]) {
        corners[corner.id] = uv
        points[corner.pointId] = uv
      }
      const pin = pins[corner.id]
      if (pin?.weight !== undefined) {
        const coord = map(pin.uv)
        if (coord[0] !== pin.uv[0] || coord[1] !== pin.uv[1]) {
          pinPatch[corner.id] = { ...pin, uv: coord }
          movedPins = true
        }
      }
    }
    const shape = uvPackShape(triangles.map(triangle => ({ ...triangle, uv: [map(triangle.uv[0]), map(triangle.uv[1]), map(triangle.uv[2])] })),
      target.resolution, target.origin)
    if (!shape) throw new Error(`Packed UV island ${id} has no usable area.`)
    verifyTilePlacement(chart, placement, map, factor, shape.area)
    const list = footprints.get(target.tile) ?? []
    list.push({ id, shape })
    footprints.set(target.tile, list)
    if (source.tile !== target.tile || factor !== 1) transfers.push({ id, from: source.tile, to: target.tile, scale: factor })
  }
  const validation = verifyDestinationBins(bins, footprints, options)
  validateUvCoordinateEdit(topology, corners)
  if (!Object.keys(points).length) throw new Error('The UV islands already match this packed layout.')
  return { corners, points, pins: movedPins ? pinPatch : undefined, placements, protected: protectedCharts,
    attempts, ...validation, transfers, region, reserved }
}

/** Compile independent rotation, scale, center and tile requirements before
 * starting search. An allowed tile list intersects the requested bins. */
function buildPackItem(chart: UvPackChart, destinations: readonly number[], options: UvPackOptions): UvPackItem {
  const { id, policy, source } = chart
  const tiles = destinations.filter(tile => (policy.tile === undefined || policy.tile === tile)
    && (!policy.allowed || policy.allowed.includes(tile)) && (!policy.position || tile === source.tile))
  if (!tiles.length) throw new Error(`No requested tile satisfies the pack locks for UV island ${id}.`)
  const factor = policy.scale ? 1 : options.scale ?? 1
  const scaled = scalePackShape(chart.shape, factor)
  const shape = options.profile === 'rectangle' ? packRectangle(scaled.bounds) : packHolePolicy(scaled, options.allowHoles)
  const pivot = uvPackPivot(chart.shape.bounds)
  const anchor = policy.position ? { at: pivot, from: uvPackPivot(scaled.bounds) } : undefined
  return { id, shape, tiles, anchor, turns: options.rotate && !policy.rotation ? [0, 1, 2, 3] : [0] }
}

/** Check exact authored locks and pixel-area conservation after conversion
 * into the target UV frame. Positions use the center in source pixels. */
function verifyTilePlacement(chart: UvPackChart, placement: UvPackPlacement, map: (uv: UvPoint) => UvPoint,
  factor: number, area: number): void {
  const { policy, source, shape, id } = chart
  if (policy.rotation && placement.turn !== 0 || policy.scale && factor !== 1
    || policy.tile !== undefined && policy.tile !== placement.tile || policy.allowed && !policy.allowed.includes(placement.tile))
    throw new Error(`Packed UV island ${id} would violate a lock.`)
  if (policy.position) {
    const [px, py] = uvPackPivot(shape.bounds), [w, h] = source.resolution, [u, v] = source.origin
    const [u2, v2] = map([u + px / w, v + py / h])
    if (placement.tile !== source.tile || Math.hypot((u2 - u) * w - px, (v2 - v) * h - py) > PACK_PIXEL_TOLERANCE)
      throw new Error(`Packed UV island ${id} would move its locked center.`)
  }
  const expected = shape.area * factor ** 2
  if (Math.abs(area - expected) > Math.max(1e-7, expected * 1e-9))
    throw new Error(`Packed UV island ${id} would change its requested texel area.`)
}

/** Validate the placed shapes per destination, counting only used target
 * bins for coverage and reporting gaps in each bin's own pixels. */
function verifyDestinationBins(bins: readonly UvPackDestination[], footprints: ReadonlyMap<number, readonly PackFootprint[]>, options: UvPackOptions) {
  const tiles: UvPackTileReport[] = []
  let area = 0, capacity = 0, edgeClearance = Infinity, minimumGap: PackGap | undefined
  for (const bin of bins) {
    const moved = footprints.get(bin.tile)
    if (!moved?.length) continue
    const exact = moved.map(({ id, shape }) => ({ id, shape: packHolePolicy(shape, options.allowHoles) }))
    const validation = validateUvPack(exact, bin.actualObstacles, bin.region, options.gap, options.border)
    const [l, b, r, t] = bin.region
    const gap = validation.minimumGap
    area += moved.reduce((sum, item) => sum + item.shape.area, 0)
    capacity += (r - l) * (t - b)
    edgeClearance = Math.min(edgeClearance, validation.edgeClearance)
    if (gap && (!minimumGap || gap.pixels < minimumGap.pixels)) minimumGap = gap
    tiles.push({ tile: bin.tile, resolution: bin.resolution, count: moved.length, ...validation })
  }
  return { tiles, edgeClearance, minimumGap, placedCoverage: area / capacity }
}
