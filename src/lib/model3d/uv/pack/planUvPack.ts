import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCornerEdit } from '../uvCornerEdit'
import { assertUvResolution } from '../uvMetricSpace'
import type { UvTopology } from '../uvTopology'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { buildUvPackCharts, type UvPackChart } from './uvPackCharts'
import { searchUvPack, type UvPackPlacement } from './searchUvPack'
import { unionPackShapes, uvPackShape, type PackRect } from './uvPackGeometry'
import { PACK_PIXEL_TOLERANCE, validateUvPack, type PackFootprint, type PackGap } from './validateUvPack'
import { buildUvPackBins, packHolePolicy, type UvPackDestination } from './uvPackBins'
import { uvPackPivot, uvPackPointTransform } from './uvPackPlacement'
import { uvPackPolicyIndex, uvPackTiles, validUvPacking, type UvPackingSource } from './uvPackingSource'
import { buildUvPackUnits, compileUvPackUnit, scopeUvPackGroups, type UvPackProtection } from './uvPackUnits'
import { inspectUvStacks } from './uvStackAdmission'
import type { UvPackClearance, UvPackMipSettings } from './uvPackClearance'

export interface UvPackOptions {
  readonly profile: 'contour' | 'rectangle'
  readonly rotate: boolean
  readonly allowHoles: boolean
  readonly gap: number
  readonly border: number
  readonly rasterCell: number
  readonly mip?: UvPackMipSettings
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

export interface UvPackTileReport extends UvPackClearance {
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
  readonly protected: readonly { readonly id: string; readonly reason: UvPackProtection }[]
  readonly attempts: number
  readonly minimumGap?: PackGap
  readonly edgeClearance: number
  readonly placedCoverage: number
  readonly tiles: readonly UvPackTileReport[]
  readonly transfers: readonly UvPackTransfer[]
  readonly groups?: readonly { readonly id: string; readonly kind: 'rigid' | 'stack'; readonly members: readonly string[]; readonly tile: number }[]
  readonly region?: PackRect
  readonly reserved: readonly PackRect[]
  readonly unavailable?: readonly { readonly tile: number; readonly border: number }[]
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
  const scope = scopeUvPackGroups(topology, faceIds, packing?.groups)
  const charts = buildUvPackCharts(topology, scope.faceIds, pins, tileSizes, uvPackPolicyIndex(packing))
  const units = buildUvPackUnits(charts, scope.groups)
  const active = units.filter(unit => !unit.fixed)
  if (!active.length) throw new Error('Select movable UV islands. Hard pins and shared points protect their islands.')
  const fixed = units.filter(unit => unit.fixed)
  const protectedCharts = fixed.flatMap(unit => unit.members.map(chart => ({ id: chart.id, reason: chart.fixed ?? 'group constraint' as const })))
  const obstacles = fixed.flatMap(unit => unit.kind === 'stack' ? unit.members.slice(0, 1) : unit.members)
  const { bins, unavailable } = buildUvPackBins(tileSizes, obstacles, options)
  const byTile = new Map(bins.map(bin => [bin.tile, bin]))
  const moving = active.map(unit => compileUvPackUnit(unit, bins, options))
  const scales = new Map(moving.map(({ id, factor }) => [id, factor]))
  const { placements, attempts } = searchUvPack({ moving, bins, rasterCell })
  if (!placements) {
    const mip = options.mip ? ' with the selected mip clearance' : ''
    throw new Error(`No complete ${profile} layout found at ${scale === 1 ? 'the current texel density' : 'the requested texel scale'}${mip} (${attempts.toLocaleString('en-US')} trials).`)
  }

  const byId = new Map(active.map(unit => [unit.id, unit]))
  const patch: PackPatch = { corners: {}, points: {}, pins: { ...pins }, movedPins: false }
  const footprints = new Map<number, PlacedUnit[]>()
  const transfers: UvPackTransfer[] = []
  const islandPlacements: UvPackPlacement[] = [], groups: NonNullable<UvPackResult['groups']>[number][] = []
  for (const placement of placements) {
    const unit = byId.get(placement.id)!, target = byTile.get(placement.tile)!, factor = scales.get(unit.id)!
    const pieces = unit.members.map(chart => {
      islandPlacements.push({ ...placement, id: chart.id })
      if (chart.source.tile !== target.tile || factor !== 1)
        transfers.push({ id: chart.id, from: chart.source.tile, to: target.tile, scale: factor })
      return stagePackMember(chart, placement, target, factor, patch, pins)
    })
    let insideGap: PackGap | undefined
    if (unit.kind !== 'island') {
      groups.push({ id: unit.id, kind: unit.kind, members: unit.members.map(chart => chart.id), tile: target.tile })
      if (unit.kind === 'rigid') insideGap = validateUvPack(pieces.map(({ id, shape }) => ({ id, shape: packHolePolicy(shape, options.allowHoles) })),
        [], target.region, target.gap, target.border).minimumGap
    }
    const shape = unit.kind === 'stack' ? pieces[0].shape : unionPackShapes(pieces.map(piece => piece.shape))
    const list = footprints.get(target.tile) ?? []
    list.push({ id: unit.id, shape, islands: pieces.length, insideGap })
    footprints.set(target.tile, list)
  }
  const validation = verifyDestinationBins(bins, footprints, options.allowHoles)
  const stacks = inspectUvStacks(topology, packing?.groups, patch.corners)
  if (groups.some(({ kind, id }) => kind === 'stack' && !stacks.statuses.some(status => status.id === id && status.valid)))
    throw new Error('Packing would break an approved UV stack.')
  validateUvCoordinateEdit(topology, patch.corners, {}, stacks.allow)
  if (!Object.keys(patch.points).length) throw new Error('The UV islands already match this packed layout.')
  return { corners: patch.corners, points: patch.points, pins: patch.movedPins ? patch.pins : undefined, placements: islandPlacements,
    protected: protectedCharts, attempts, ...validation, transfers, region, reserved, ...(unavailable.length ? { unavailable } : {}), ...(groups.length ? { groups } : {}) }
}

interface PackPatch {
  readonly corners: Record<string, UvPoint>
  readonly points: Record<string, UvPoint>
  readonly pins: Record<string, UvPin>
  movedPins: boolean
}

interface PlacedUnit extends PackFootprint { readonly islands: number; readonly insideGap?: PackGap }

/** Transform one chart with its unit's map. The edit retains true corner
 * ownership and validates its own locks and exact destination pixel area. */
function stagePackMember(chart: UvPackChart, placement: UvPackPlacement, target: UvPackDestination, factor: number,
  patch: PackPatch, pins: Readonly<Record<string, UvPin>>): PackFootprint {
  const { id, source, triangles } = chart
  const map = uvPackPointTransform(placement, source, target, factor)
  for (const corner of chart.corners) {
    const uv = map(corner.uv)
    if (uv[0] !== corner.uv[0] || uv[1] !== corner.uv[1]) {
      patch.corners[corner.id] = uv
      patch.points[corner.pointId] = uv
    }
    const pin = pins[corner.id]
    if (pin?.weight !== undefined) {
      const coord = map(pin.uv)
      if (coord[0] !== pin.uv[0] || coord[1] !== pin.uv[1]) {
        patch.pins[corner.id] = { ...pin, uv: coord }
        patch.movedPins = true
      }
    }
  }
  const shape = uvPackShape(triangles.map(triangle => ({ ...triangle, uv: [map(triangle.uv[0]), map(triangle.uv[1]), map(triangle.uv[2])] })),
    target.resolution, target.origin)
  if (!shape) throw new Error(`Packed UV island ${id} has no usable area.`)
  verifyTilePlacement(chart, placement, map, factor, shape.area)
  return { id, shape }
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
function verifyDestinationBins(bins: readonly UvPackDestination[], footprints: ReadonlyMap<number, readonly PlacedUnit[]>, allowHoles: boolean) {
  const tiles: UvPackTileReport[] = []
  let area = 0, capacity = 0, edgeClearance = Infinity, minimumGap: PackGap | undefined
  for (const bin of bins) {
    const moved = footprints.get(bin.tile)
    if (!moved?.length) continue
    const exact = moved.map(({ id, shape }) => ({ id, shape: packHolePolicy(shape, allowHoles) }))
    const validation = validateUvPack(exact, bin.actualObstacles, bin.region, bin.gap, bin.border)
    const [l, b, r, t] = bin.region
    let gap = validation.minimumGap
    for (const { insideGap } of moved) if (insideGap && (!gap || insideGap.pixels < gap.pixels)) gap = insideGap
    area += moved.reduce((sum, item) => sum + item.shape.area, 0)
    capacity += (r - l) * (t - b)
    edgeClearance = Math.min(edgeClearance, validation.edgeClearance)
    if (gap && (!minimumGap || gap.pixels < minimumGap.pixels)) minimumGap = gap
    tiles.push({ tile: bin.tile, resolution: bin.resolution, count: moved.reduce((sum, unit) => sum + unit.islands, 0),
      ...validation, minimumGap: gap, gap: bin.gap, border: bin.border, mip: bin.mip })
  }
  return { tiles, edgeClearance, minimumGap, placedCoverage: area / capacity }
}
