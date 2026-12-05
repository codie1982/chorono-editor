import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'

export const UV_ATLAS_TILE_SIZE = 280
export type UvAtlasBounds = readonly [minU: number, minV: number, maxU: number, maxV: number]
export const UNIT_UV_ATLAS_BOUNDS: UvAtlasBounds = [0, 0, 1, 1]

/** Frame every occupied repeat around the active unit square. The integer
 * bounds are relative to the tile origin, so negative repeats stay signed.
 * An edge coincident with a border does not open the next tile. */
export function uvAtlasRepeatBounds(points: Iterable<UvPoint>, [originU, originV]: UvPoint): UvAtlasBounds {
  const [baseU, baseV, endU, endV] = UNIT_UV_ATLAS_BOUNDS
  let minU = baseU, minV = baseV, maxU = endU, maxV = endV
  for (const [u, v] of Array.from(points)) {
    if (!Number.isFinite(u) || !Number.isFinite(v)) continue
    minU = Math.min(minU, u - originU)
    minV = Math.min(minV, v - originV)
    maxU = Math.max(maxU, u - originU)
    maxV = Math.max(maxV, v - originV)
  }
  const borderEpsilon = 1e-9
  return [Math.floor(minU + borderEpsilon), Math.floor(minV + borderEpsilon),
    Math.ceil(maxU - borderEpsilon), Math.ceil(maxV - borderEpsilon)]
}

/** Convert a relative tile rectangle to SVG user units, flipping V up to Y down. */
export function uvAtlasRect([minU, minV, maxU, maxV]: UvAtlasBounds, padding = 0) {
  return { x: atlasX(minU) - padding, y: atlasY(maxV) - padding,
    width: (maxU - minU) * UV_ATLAS_TILE_SIZE + padding * 2, height: (maxV - minV) * UV_ATLAS_TILE_SIZE + padding * 2 }
}

/** Translate source U-right, V-up coordinates into the atlas viewBox. */
export function atlasX(u: number): number { return 20 + u * UV_ATLAS_TILE_SIZE }
export function atlasY(v: number): number { return 300 - v * UV_ATLAS_TILE_SIZE }

/** Map a client-space pointer to source UVs through the SVG transforms. */
export function pointInUvAtlas(inverse: DOMMatrix, clientX: number, clientY: number): UvPoint {
  const point = pointInUvAtlasView(inverse, clientX, clientY)
  return [(point.x - 20) / UV_ATLAS_TILE_SIZE, (300 - point.y) / UV_ATLAS_TILE_SIZE]
}

/** Convert CSS pixels to SVG viewBox units. The inverse can be a legacy SVG
 * matrix without DOMMatrix methods in desktop browser engines. */
export function pointInUvAtlasView(inverse: DOMMatrix, clientX: number, clientY: number): DOMPoint {
  return new DOMPoint(clientX, clientY).matrixTransform(inverse)
}
