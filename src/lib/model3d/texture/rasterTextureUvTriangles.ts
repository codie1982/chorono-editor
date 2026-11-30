import { uvTileOrigin } from '../uv/uvTiles'
import { textureScreenBounds, textureTriangleBasis, type ScreenBounds, type TextureUvTriangle } from './textureSurfaceProjection'

type TextureBarycentric = readonly [number, number, number]

/** Visit the texel centers inside one U-right/V-up triangle. Raster rows run
 * top-down. Degenerate triangles produce no visits. The work charge includes
 * all bounding-box texels, even those rejected by the barycentric test. A
 * half-open row range clips visits while preserving global texel indices. */
export function visitTextureUvTriangle(uv: TextureUvTriangle, tile: number, width: number, height: number,
  charge: (work: number) => void, visit: (pixel: number, weights: TextureBarycentric) => void, rows?: readonly [number, number]): ScreenBounds | undefined {
  const basis = textureTriangleBasis(uv, 1e-14)
  if (!basis) return undefined
  const [u0, v0] = uvTileOrigin(tile)
  const [minU, minV, maxU, maxV] = textureScreenBounds(uv)
  const left = Math.max(0, Math.ceil((minU - u0) * width - .5))
  const right = Math.min(width - 1, Math.floor((maxU - u0) * width - .5))
  const top = Math.max(rows?.[0] ?? 0, Math.ceil((v0 + 1 - maxV) * height - .5))
  const bottom = Math.min((rows?.[1] ?? height) - 1, Math.floor((v0 + 1 - minV) * height - .5))
  if (left > right || top > bottom) return undefined
  charge((right - left + 1) * (bottom - top + 1))
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const weights = basis(u0 + (x + .5) / width, v0 + 1 - (y + .5) / height)
    if (weights[0] >= -1e-9 && weights[1] >= -1e-9 && weights[2] >= -1e-9) visit(y * width + x, weights)
  }
  return [left, top, right, bottom]
}

/** Overlapping triangles contribute once to the caller's zeroed coverage. */
export function rasterTextureUvTriangles(triangles: readonly { uv: TextureUvTriangle }[], tile: number,
  width: number, height: number, coverage: Float32Array, charge: (work: number) => void): ScreenBounds | undefined {
  let minX = width, minY = height, maxX = -1, maxY = -1
  const cover = (pixel: number) => { coverage[pixel] = 1 }
  for (const { uv } of triangles) {
    const bounds = visitTextureUvTriangle(uv, tile, width, height, charge, cover)
    if (!bounds) continue
    minX = Math.min(minX, bounds[0]); minY = Math.min(minY, bounds[1])
    maxX = Math.max(maxX, bounds[2]); maxY = Math.max(maxY, bounds[3])
  }
  return maxX >= minX && maxY >= minY ? [minX, minY, maxX, maxY] : undefined
}
