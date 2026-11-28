import type { UvPoint } from '../modelUvChannels'
import { assertUvResolution } from '../uvMetricSpace'
import { uvTileOrigin } from '../uvTiles'
import type { UvPackOptions } from './planUvPack'
import type { UvPackBin } from './searchUvPack'
import type { UvPackChart, UvPackTileSpace } from './uvPackCharts'
import { clipPackShape, packBoundsDistance, packRectangle, solidPackShape, uvPackShape, type PackRect, type PackShape } from './uvPackGeometry'
import type { PackFootprint } from './validateUvPack'
import { uvPackClearance, type UvPackClearance } from './uvPackClearance'

export interface UvPackDestination extends UvPackBin, UvPackTileSpace, UvPackClearance {
  readonly region: PackRect
  readonly actualObstacles: readonly PackFootprint[]
}

/** Prepare each destination in its own texture pixels. Separate UDIM
 * images have independent padding and obstacles. Fixed charts crossing a
 * tile edge are clipped to each destination before reserving space. Tiles
 * with no interior after the margin are returned as unavailable. */
export function buildUvPackBins(tiles: ReadonlyMap<number, UvPoint>, fixed: readonly UvPackChart[], options: UvPackOptions) {
  const { targetTiles, profile, region, reserved = [], allowHoles } = options
  const bins: UvPackDestination[] = []
  const unavailable: { tile: number; border: number }[] = []
  const targets = targetTiles ? Array.from(new Set(targetTiles)) : Array.from(tiles.keys())
  if (!targets.length) throw new Error('Choose at least one pack destination tile.')
  for (const tile of targets) {
    const resolution = tiles.get(tile)
    if (!resolution) throw new Error(`Configure the resolution of tile ${tile} before packing.`)
    assertUvResolution(resolution)
    const clearance = uvPackClearance(resolution, options.gap, options.border, options.mip)
    const { border, gap } = clearance
    const origin = uvTileOrigin(tile)
    const destination = packPixelRect(region ?? [0, 0, 1, 1], resolution)
    const usable: PackRect = [destination[0] + border, destination[1] + border, destination[2] - border, destination[3] - border]
    if (usable[0] >= usable[2] || usable[1] >= usable[3]) {
      unavailable.push({ tile, border })
      continue
    }
    const actualObstacles: PackFootprint[] = []
    for (const chart of fixed) {
      const measured = chart.source.tile === tile ? chart.shape : uvPackShape(chart.triangles, resolution, origin)
      const shape = measured && tiles.size > 1 ? clipPackShape(measured, [0, 0, resolution[0], resolution[1]]) : measured
      if (shape && packBoundsDistance(shape.bounds, usable) <= gap)
        actualObstacles.push({ id: chart.id, shape: packHolePolicy(shape, allowHoles) })
    }
    reserved.forEach((rect, i) => actualObstacles.push({ id: `reserved region ${i + 1}`, shape: packRectangle(packPixelRect(rect, resolution)) }))
    const obstacles = actualObstacles.map(item => profile === 'rectangle' ? { ...item, shape: packRectangle(item.shape.bounds) } : item)
    bins.push({ tile, origin, resolution, ...clearance, region: destination, usable, fixed: obstacles, actualObstacles })
  }
  if (!bins.length) throw new Error(`The ${unavailable[0].border} px border margin leaves no room in UV tile ${unavailable[0].tile}.`)
  return { bins, unavailable }
}

/** Apply the same filled-hole rule to search and final contour admission. */
export function packHolePolicy(shape: PackShape, allowHoles: boolean): PackShape { return allowHoles ? shape : solidPackShape(shape) }

/** Convert a normalized, nonempty rectangle to one image's pixels. */
function packPixelRect([u0, v0, u1, v1]: PackRect, [w, h]: UvPoint): PackRect {
  if (![u0, v0, u1, v1].every(value => Number.isFinite(value) && value >= 0 && value <= 1) || u1 <= u0 || v1 <= v0)
    throw new Error('UV pack regions must be ordered rectangles inside the unit tile.')
  return [u0 * w, v0 * h, u1 * w, v1 * h]
}
