import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import type { UvPoint } from '../modelUvChannels'
import { packBoundsDistance, rotatePackPoint, rotatePackShape, translatePackShape, type PackRect, type PackShape, type PackTurn } from './uvPackGeometry'
import { packPairFits, PACK_PIXEL_TOLERANCE, type PackFootprint } from './validateUvPack'
import { UvPackRaster } from './UvPackRaster'

export interface UvPackPlacement {
  readonly id: string
  readonly tile: number
  readonly turn: PackTurn
  /** Translation after rotation around the target pixel origin. */
  readonly offset: UvPoint
}

export interface UvPackBin {
  readonly tile: number
  readonly fixed: readonly PackFootprint[]
  readonly resolution: UvPoint
  /** Exact effective clearance in this tile’s base texels. */
  readonly gap: number
  /** Already inset by the region border margin. */
  readonly usable: PackRect
}

export interface UvPackItem extends PackFootprint {
  readonly tiles: readonly number[]
  readonly turns: readonly PackTurn[]
  /** Part coordinates before rotation and the fixed pivot in the same bin. */
  readonly anchor?: { readonly from: UvPoint; readonly at: UvPoint }
}

export interface UvPackSearchInput {
  readonly moving: readonly UvPackItem[]
  readonly bins: readonly UvPackBin[]
  readonly rasterCell: number
}

interface Candidate {
  readonly placement: UvPackPlacement
  readonly shape: PackShape
}

interface SearchBudget { attempts: number; remaining: number; expired?: () => boolean }
interface PreparedBin extends UvPackBin { raster: UvPackRaster; placed: PackShape[] }
const MAX_GRID_TRIES_PER_TURN = 4096
const MAX_ANCHORS_PER_AXIS = 48
export const UV_PACK_PLACEMENT_BUDGET = 100_000

/** Deterministic greedy search with two stable island orders. Grid proposals
 * use conservative footprints; exact contact candidates supplement the grid
 * near holes, notches and tile borders. Every trial is tested at full pixel
 * precision. Failure means no complete layout was found in the search budget. */
export function searchUvPack(input: UvPackSearchInput): { placements?: readonly UvPackPlacement[]; attempts: number } {
  const budget: SearchBudget = { attempts: 0, remaining: UV_PACK_PLACEMENT_BUDGET }
  for (let index = 0; index < 2 && budget.remaining; index++) {
    const placements = packInOrder(input, packOrder(input.moving, index, 0), budget)
    if (placements) return { placements, attempts: budget.attempts }
  }
  return { attempts: budget.attempts }
}

/** Run one bounded candidate. An interrupted candidate returns no layout,
 * even if its last partial island placement would satisfy local clearance. */
export function searchUvPackPass(input: UvPackSearchInput, index: number, seed: number, expired: () => boolean) {
  const budget: SearchBudget = { attempts: 0, remaining: UV_PACK_PLACEMENT_BUDGET, expired }
  const placements = packInOrder(input, packOrder(input.moving, index, seed), budget)
  return { placements, attempts: budget.attempts }
}

/** Start with established box and span priorities. Later candidates perturb
 * size ordering with a counter-based seed keyed by candidate and stable ID.
 * Resume needs only the next candidate index. Anchors and tile scarcity
 * always precede the size priority. */
function packOrder(items: readonly UvPackItem[], index: number, seed: number): UvPackItem[] {
  const entries = items.map(item => {
    const [l, b, r, t] = item.shape.bounds
    const area = (r - l) * (t - b), span = Math.max(r - l, t - b)
    const fraction = index < 2 ? 0 : Number.parseInt(hashCanonicalRecords('uv-pack-order-v1',
      [item.id, String(index), String(seed)]).slice(0, 8), 16) / 0x100000000
    const priority = index === 0 ? area : index === 1 ? span
      : (index % 2 ? span : area) * (.45 + 1.1 * fraction)
    return { item, area, priority }
  })
  return entries.sort((a, b) => Number(!!b.item.anchor) - Number(!!a.item.anchor)
    || a.item.tiles.length - b.item.tiles.length || b.priority - a.priority || b.area - a.area
    || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0)).map(({ item }) => item)
}

/** Install fixed shapes once per pass. Candidate variants are prepared on
 * demand within the same tile's resolution, never rotated from a raster. */
function packInOrder(input: UvPackSearchInput, moving: readonly UvPackItem[], budget: SearchBudget): UvPackPlacement[] | undefined {
  const bins = input.bins.map((bin): PreparedBin => {
    const [w, h] = bin.resolution
    const raster = new UvPackRaster(input.rasterCell, Math.ceil(w / input.rasterCell), Math.ceil(h / input.rasterCell))
    const placed = bin.fixed.map(item => item.shape)
    placed.forEach(shape => raster.occupy(shape))
    return { ...bin, raster, placed }
  })
  const result: UvPackPlacement[] = []
  for (const item of moving) {
    if (budget.expired?.()) return undefined
    const eligible = bins.filter(bin => item.tiles.includes(bin.tile)).sort(compareBins)
    let accepted = false
    for (const bin of eligible) {
      let best: Candidate | undefined
      for (const turn of item.turns) {
        const next = choosePlacement(item, turn, bin, budget)
        if (next && (!best || comparePosition(next, best) < 0)) best = next
      }
      if (!best) continue
      bin.placed.push(best.shape)
      bin.raster.occupy(best.shape)
      result.push(best.placement)
      accepted = true
      break
    }
    if (!accepted) return undefined
  }
  return result
}

/** Prefer occupied tiles, then minimize additional texture pixels. Tile
 * number breaks ties independent of the authored metadata order. */
function compareBins(a: PreparedBin, b: PreparedBin): number {
  return Number(!!b.placed.length) - Number(!!a.placed.length)
    || a.resolution[0] * a.resolution[1] - b.resolution[0] * b.resolution[1] || a.tile - b.tile
}

/** Prefer low, compact placements. Iteration order breaks exact ties and
 * therefore prefers the original orientation when both fit equally. */
function comparePosition(a: Candidate, b: Candidate): number {
  return a.shape.bounds[3] - b.shape.bounds[3] || a.shape.bounds[2] - b.shape.bounds[2]
    || a.shape.bounds[1] - b.shape.bounds[1] || a.shape.bounds[0] - b.shape.bounds[0]
}

/** Search one orientation without allocating absolute contour copies where
 * the mask rejects the point or the candidate exceeds the tile bounds. */
function choosePlacement(item: UvPackItem, turn: PackTurn, { usable, raster, placed, tile, gap }: PreparedBin,
  budget: SearchBudget): Candidate | undefined {
  if (budget.expired?.()) return undefined
  const rotated = rotatePackShape(item.shape, turn)
  const [l, b, r, t] = rotated.bounds, width = r - l, height = t - b
  const [minX, minY, right, top] = usable, maxX = right - width, maxY = top - height
  if (maxX + PACK_PIXEL_TOLERANCE < minX || maxY + PACK_PIXEL_TOLERANCE < minY || !budget.remaining) return
  const local = translatePackShape(rotated, -l, -b), cell = raster.cell
  const remaining = (): boolean => budget.remaining > 0 && (budget.attempts % 32 !== 0 || !budget.expired?.())
  const spend = () => { budget.attempts++; budget.remaining-- }
  const candidate = (x: number, y: number): Candidate | undefined => {
    const bounds: PackRect = [x, y, x + width, y + height]
    const near = placed.filter(shape => packBoundsDistance(bounds, shape.bounds) <= gap)
    const shape = translatePackShape(local, x, y)
    if (near.every(obstacle => packPairFits(shape, obstacle, gap)))
      return { shape, placement: { id: item.id, tile, turn, offset: [x - l, y - b] } }
  }

  if (item.anchor) {
    const [u, v] = rotatePackPoint(item.anchor.from, turn)
    const x = l + item.anchor.at[0] - u, y = b + item.anchor.at[1] - v
    if (x < minX - PACK_PIXEL_TOLERANCE || x > maxX + PACK_PIXEL_TOLERANCE
      || y < minY - PACK_PIXEL_TOLERANCE || y > maxY + PACK_PIXEL_TOLERANCE) return
    spend()
    return candidate(x, y)
  }

  // Try one exact region corner even when it falls between raster lines.
  spend()
  const corner = candidate(minX, minY)
  if (corner) return corner

  // Continue along the current row or start a new row before sweeping the
  // grid. This keeps large, mostly empty bins from turning many independent
  // islands into repeated scans of the same packed lower rows.
  const last = placed.at(-1)
  if (last) {
    const [left, bottom, right, top] = last.bounds
    const upper = placed.reduce((max, shape) => Math.max(max, shape.bounds[3]), minY)
    const frontier = [[right + gap, Math.max(minY, bottom)], [Math.max(minX, left), top + gap], [minX, upper + gap]]
    for (const [x, y] of frontier) {
      if (!remaining()) return
      if (x < minX || x > maxX || y < minY || y > maxY) continue
      spend()
      const found = candidate(x, y)
      if (found) return found
    }
  }
  const mask = raster.prepare(local)
  let gridTries = 0
  for (let y = Math.ceil(minY / cell); y * cell <= maxY + PACK_PIXEL_TOLERANCE && remaining(); y++) {
    for (let x = Math.ceil(minX / cell); x * cell <= maxX + PACK_PIXEL_TOLERANCE && remaining();) {
      if (++gridTries > MAX_GRID_TRIES_PER_TURN) break
      spend()
      const next = raster.nextColumn(mask, x, y)
      if (next > x) { x = next; continue }
      const found = candidate(x++ * cell, y * cell)
      if (found) return found
    }
    if (gridTries > MAX_GRID_TRIES_PER_TURN) break
  }

  const anchors = contactCoordinates(placed, [minX, minY, maxX, maxY], width, height, gap)
  for (const y of anchors.y) for (const x of anchors.x) {
    if (!remaining()) return
    spend()
    const found = candidate(x, y)
    if (found) return found
  }
}

/** Edge-aligned trials against actual contour vertices and tile bounds.
 * Preserve both extremes if a dense outline offers more anchors than the
 * budget. Contour distance still decides diagonal and concave contacts. */
function contactCoordinates(placed: readonly PackShape[], [l, b, r, t]: PackRect, w: number, h: number, gap: number) {
  const x = new Set([l, r]), y = new Set([b, t])
  const add = (values: Set<number>, value: number, min: number, max: number) => {
    if (value >= min && value <= max) values.add(value)
  }
  for (const shape of placed) for (const polygon of shape.polygons) for (const ring of polygon) for (const [u, v] of ring) {
    for (const trial of [u + gap, u - gap - w]) add(x, trial, l, r)
    for (const trial of [v + gap, v - gap - h]) add(y, trial, b, t)
  }
  const ordered = (values: Set<number>) => {
    const list = Array.from(values).sort((a, b) => a - b)
    if (list.length <= MAX_ANCHORS_PER_AXIS) return list
    const half = MAX_ANCHORS_PER_AXIS / 2
    return [...list.slice(0, half), ...list.slice(-half)]
  }
  return { x: ordered(x), y: ordered(y) }
}
