import type { UvPoint } from '../modelUvChannels'
import type { UvPackPlacement } from './searchUvPack'
import type { UvPackTileSpace } from './uvPackCharts'
import { rotatePackPoint, type PackRect } from './uvPackGeometry'

/** Pixel center of an authored island. Position-locked edits rotate and
 * scale about this pivot in the same source tile. */
export function uvPackPivot([l, b, r, t]: PackRect): UvPoint { return [(l + r) / 2, (b + t) / 2] }

/** Convert source → source pixels → rigid placement → target tile. Pixel
 * area changes only by the authorized squared scale, regardless of either
 * tile's aspect. Borrow the original point for exact identity placements. */
export function uvPackPointTransform({ turn, offset: [x, y] }: UvPackPlacement,
  { origin: [su, sv], resolution: [sw, sh] }: UvPackTileSpace,
  { origin: [tu, tv], resolution: [tw, th] }: UvPackTileSpace, scale: number): (uv: UvPoint) => UvPoint {
  if (turn === 0 && x === 0 && y === 0 && su === tu && sv === tv && sw === tw && sh === th && scale === 1) return uv => uv
  return ([u, v]) => {
    const [px, py] = rotatePackPoint([(u - su) * sw * scale, (v - sv) * sh * scale], turn)
    return [tu + (px + x) / tw, tv + (py + y) / th]
  }
}
