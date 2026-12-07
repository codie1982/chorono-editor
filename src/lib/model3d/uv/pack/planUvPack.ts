import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCornerEdit } from '../uvCornerEdit'
import { assertUvResolution } from '../uvMetricSpace'
import type { UvTopology } from '../uvTopology'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { buildUvPackCharts, type UvPackChart } from './uvPackCharts'
import { searchUvPack, type UvPackPlacement, type UvPackSearchInput } from './searchUvPack'
import { unionPackShapes, uvPackShape, type PackRect } from './uvPackGeometry'
import { PACK_PIXEL_TOLERANCE, validateUvPack, type PackFootprint, type PackGap } from './validateUvPack'
import { buildUvPackBins, packHolePolicy, type UvPackDestination } from './uvPackBins'
import { uvPackPivot, uvPackPointTransform } from './uvPackPlacement'
import { uvPackPolicyIndex, uvPackTiles, validUvPacking, type UvPackingSource } from './uvPackingSource'
import { buildUvPackUnits, compileUvPackUnit, scopeUvPackGroups, type UvPackProtection, type UvPackUnit } from './uvPackUnits'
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
  /** Find a common scale at or below 100% before packing. Locked scales stay fixed. */
  readonly fitToTile?: boolean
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

/** Run the quick two-order search and verify its first complete layout. */
export function planUvPack(request: UvPackRequest): UvPackResult {
  const plan = prepareUvPack(request)
  const { placements, attempts } = plan.fit ?? searchUvPack(plan.input)
  if (!placements) throw new Error(uvPackNoLayout(request.options, attempts))
  const { result } = validateUvPackCandidate(plan, placements, attempts)
  if (!Object.keys(result.points ?? {}).length) throw new Error('The UV islands already match this packed layout.')
  return result
}

/** Diagnostic for a search that produced no completely validated layout. */
export function uvPackNoLayout({ profile, scale = 1, mip, fitToTile }: UvPackOptions, attempts: number): string {
  const clearance = mip ? ' with the selected mip clearance' : ''
  const density = fitToTile ? 'the tested scales' : scale === 1 ? 'the current texel density' : 'the requested texel scale'
  const hint = attempts === 0 ? ` Check island size, border margins and position locks.${fitToTile ? '' : ' Try Fit to Tile.'}` : ''
  return `No complete ${profile} layout found at ${density}${clearance} (${attempts.toLocaleString('en-US')} trials).${hint}`
}

interface PreparedUvPack {
  readonly input: UvPackSearchInput
  readonly request: UvPackRequest
  readonly protectedCharts: UvPackResult['protected']
  readonly bins: readonly UvPackDestination[]
  readonly unavailable: NonNullable<UvPackResult['unavailable']>
  readonly byId: ReadonlyMap<string, UvPackUnit>
  readonly byTile: ReadonlyMap<number, UvPackDestination>
  readonly policies: ReadonlyMap<string, ReturnType<typeof compileUvPackUnit>>
  readonly fit?: { placements?: readonly UvPackPlacement[]; attempts: number }
}

/** Compile immutable constraints, contours and tile frames once per job.
 * The candidate search and exact source-space validator share this plan. */
export function prepareUvPack(request: UvPackRequest): PreparedUvPack {
  const { topology, faceIds, pins, packing, resolution, options } = request
  const { profile, gap, border, rasterCell, scale = 1 } = options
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
  const byId = new Map(active.map(unit => [unit.id, unit]))
  const atScale = (scale: number): PreparedUvPack => {
    const moving = active.map(unit => compileUvPackUnit(unit, bins, { ...options, scale }))
    return { input: { moving, bins, rasterCell }, request, bins, unavailable, protectedCharts,
      byTile, byId, policies: new Map(moving.map(item => [item.id, item])) }
  }
  return options.fitToTile ? fitUvPackScale(atScale, options) : atScale(scale)
}

/** Keep the largest verified common scale found by bounded bisection.
 * Greedy placement is heuristic. Each admitted result still goes through
 * exact contour, clearance, pin and group validation before being returned. */
function fitUvPackScale(atScale: (scale: number) => PreparedUvPack, options: UvPackOptions): PreparedUvPack {
  let attempts = 0
  const trial = (plan: PreparedUvPack) => {
    const result = searchUvPack(plan.input)
    attempts += result.attempts
    if (!result.placements) return undefined
    try { validateUvPackCandidate(plan, result.placements, attempts) }
    catch { return undefined }
    return { ...plan, fit: { placements: result.placements, attempts } }
  }
  const original = trial(atScale(1))
  if (original) return original
  const smaller = (scale: number) => {
    try { return trial(atScale(scale)) }
    catch { return undefined } // Lower scale can disqualify a rigid group's internal gap.
  }
  let high = 1, low = 1, best: ReturnType<typeof trial>
  for (const scale of [.8, .64, .5, .32, .16, .08, .04, .01]) {
    best = smaller(scale)
    if (best) { low = scale; break }
    high = scale
  }
  if (!best) throw new Error(uvPackNoLayout(options, attempts))
  for (let i = 0; i < 6; i++) {
    const scale = (low + high) / 2
    const next = smaller(scale)
    if (next) { low = scale; best = next }
    else high = scale
  }
  return { ...best, fit: { placements: best.fit.placements, attempts } }
}

export type UvPackScore = readonly [texturePixels: number, boundsPixels: number, movement: number]

/** Reconstruct normalized UVs and validate all raw contours and locks. Every
 * active unit must appear exactly once and use an admitted tile and turn.
 * Cleared candidates get a deterministic lexicographic score in pixel area
 * (tile cost, packed extent) and normalized UV movement. */
export function validateUvPackCandidate(plan: PreparedUvPack, placements: readonly UvPackPlacement[], attempts: number) {
  const { request: { topology, pins, packing, options }, bins, byId, byTile, policies, protectedCharts, unavailable } = plan
  const { region, reserved = [] } = options
  if (placements.length !== byId.size || new Set(placements.map(({ id }) => id)).size !== placements.length)
    throw new Error('The candidate does not place every UV pack unit exactly once.')
  const patch: PackPatch = { corners: {}, points: {}, pins: { ...pins }, movedPins: false, movement: 0 }
  const footprints = new Map<number, PlacedUnit[]>()
  const transfers: UvPackTransfer[] = []
  const islandPlacements: UvPackPlacement[] = [], groups: NonNullable<UvPackResult['groups']>[number][] = []
  for (const placement of placements) {
    const unit = byId.get(placement.id), target = byTile.get(placement.tile), policy = policies.get(placement.id)
    if (!unit || !target || !policy || !policy.tiles.includes(placement.tile) || !policy.turns.includes(placement.turn)
      || placement.offset.length !== 2 || !placement.offset.every(Number.isFinite))
      throw new Error('The candidate contains an invalid tile, orientation or offset.')
    const { factor } = policy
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
  const { boundsPixels, texturePixels, ...report } = validation
  const score: UvPackScore = [texturePixels, Math.round(boundsPixels * 100), Math.round(patch.movement * 1e6)]
  const result: UvPackResult = {
    corners: patch.corners, points: patch.points, pins: patch.movedPins ? patch.pins : undefined, placements: islandPlacements,
    protected: protectedCharts, attempts, ...report, transfers, region, reserved,
    ...(unavailable.length ? { unavailable } : {}), ...(groups.length ? { groups } : {}),
  }
  return { result, score }
}

interface PackPatch {
  readonly corners: Record<string, UvPoint>
  readonly points: Record<string, UvPoint>
  readonly pins: Record<string, UvPin>
  movedPins: boolean
  movement: number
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
      patch.movement += Math.hypot(uv[0] - corner.uv[0], uv[1] - corner.uv[1])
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
  let area = 0, capacity = 0, boundsPixels = 0, texturePixels = 0, edgeClearance = Infinity, minimumGap: PackGap | undefined
  for (const bin of bins) {
    const moved = footprints.get(bin.tile)
    if (!moved?.length) continue
    const exact = moved.map(({ id, shape }) => ({ id, shape: packHolePolicy(shape, allowHoles) }))
    const validation = validateUvPack(exact, bin.actualObstacles, bin.region, bin.gap, bin.border)
    const [l, b, r, t] = bin.region
    const bounds = moved.map(({ shape }) => shape.bounds)
    const width = Math.max(...bounds.map(rect => rect[2])) - Math.min(...bounds.map(rect => rect[0]))
    const height = Math.max(...bounds.map(rect => rect[3])) - Math.min(...bounds.map(rect => rect[1]))
    boundsPixels += width * height
    texturePixels += bin.resolution[0] * bin.resolution[1]
    let gap = validation.minimumGap
    for (const { insideGap } of moved) if (insideGap && (!gap || insideGap.pixels < gap.pixels)) gap = insideGap
    area += moved.reduce((sum, item) => sum + item.shape.area, 0)
    capacity += (r - l) * (t - b)
    edgeClearance = Math.min(edgeClearance, validation.edgeClearance)
    if (gap && (!minimumGap || gap.pixels < minimumGap.pixels)) minimumGap = gap
    tiles.push({ tile: bin.tile, resolution: bin.resolution, count: moved.reduce((sum, unit) => sum + unit.islands, 0),
      ...validation, minimumGap: gap, gap: bin.gap, border: bin.border, mip: bin.mip })
  }
  return { tiles, edgeClearance, minimumGap, placedCoverage: area / capacity, boundsPixels, texturePixels }
}
