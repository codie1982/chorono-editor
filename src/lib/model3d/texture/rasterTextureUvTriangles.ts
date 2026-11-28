import { uvTileOrigin } from '../uv/uvTiles'
import { textureScreenBounds, textureTriangleBasis, type ScreenBounds, type TextureUvTriangle } from './textureSurfaceProjection'

/** Write binary triangle union into a caller-owned, zeroed tile buffer. U is
 * right, V is up. Pixel rows are top-down. Degenerate UV triangles produce no
 * coverage. Box visits consume the caller's work cap, even for overlaps. */
export function rasterTextureUvTriangles(triangles: readonly { uv: TextureUvTriangle }[], tile: number,
  width: number, height: number, coverage: Float32Array, charge: (work: number) => void): ScreenBounds | undefined {
  const [u0, v0] = uvTileOrigin(tile)
  let minX = width, minY = height, maxX = -1, maxY = -1
  for (const { uv } of triangles) {
    const basis = textureTriangleBasis(uv, 1e-14)
    if (!basis) continue
    const [minU, minV, maxU, maxV] = textureScreenBounds(uv)
    const left = Math.max(0, Math.ceil((minU - u0) * width - .5))
    const right = Math.min(width - 1, Math.floor((maxU - u0) * width - .5))
    const top = Math.max(0, Math.ceil((v0 + 1 - maxV) * height - .5))
    const bottom = Math.min(height - 1, Math.floor((v0 + 1 - minV) * height - .5))
    if (left > right || top > bottom) continue
    charge((right - left + 1) * (bottom - top + 1))
    minX = Math.min(minX, left); minY = Math.min(minY, top); maxX = Math.max(maxX, right); maxY = Math.max(maxY, bottom)
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const [a, b, c] = basis(u0 + (x + .5) / width, v0 + 1 - (y + .5) / height)
      if (a >= -1e-9 && b >= -1e-9 && c >= -1e-9) coverage[y * width + x] = 1
    }
  }
  return maxX >= minX && maxY >= minY ? [minX, minY, maxX, maxY] : undefined
}
