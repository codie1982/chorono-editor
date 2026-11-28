import type { UvPoint } from './modelUvChannels'

export const MAX_UV_COORDINATE = 4096
export const BASE_UV_TILE = 1001
export const UDIM_COLUMNS = 10
const UV_TILE_TOLERANCE = 1e-9

/** Check a standard UDIM number within the editor's supported UV domain. */
export function validUvTile(tile: unknown): tile is number {
  return typeof tile === 'number' && Number.isInteger(tile) && tile >= BASE_UV_TILE
    && tile < BASE_UV_TILE + UDIM_COLUMNS * MAX_UV_COORDINATE
}

/** Integer U-right, V-up origin for a validated standard UDIM tile. */
export function uvTileOrigin(tile: number): UvPoint {
  if (!validUvTile(tile)) throw new Error('Enter a valid UDIM tile number.')
  const index = tile - BASE_UV_TILE
  return [index % UDIM_COLUMNS, Math.floor(index / UDIM_COLUMNS)]
}

/** Resolve a nonempty chart to its containing tile. Upper edges may lie on
 * a shared boundary, while the chart's interior belongs to one tile. UVs
 * that span tiles or lie outside the UDIM grid require explicit repair. */
export function uvTileForPoints(points: readonly UvPoint[]): number | undefined {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity
  for (const [u, v] of points) {
    left = Math.min(left, u); right = Math.max(right, u)
    bottom = Math.min(bottom, v); top = Math.max(top, v)
  }
  const u = Math.floor(left + UV_TILE_TOLERANCE), v = Math.floor(bottom + UV_TILE_TOLERANCE)
  if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u >= UDIM_COLUMNS || v < 0 || v >= MAX_UV_COORDINATE
    || right > u + 1 + UV_TILE_TOLERANCE || top > v + 1 + UV_TILE_TOLERANCE) return undefined
  return BASE_UV_TILE + u + v * UDIM_COLUMNS
}
