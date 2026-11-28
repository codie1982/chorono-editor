import { uvTileOrigin } from '../uv/uvTiles'
import type { TextureFaceIdDomain } from './textureFaceIds'
import { textureScreenBounds, textureTriangleBasis } from './textureSurfaceProjection'
import type { TextureMaskSource } from './textureLayerSource'

/** Convert exact categorical IDs to binary coverage at texel centers. UV
 * overlap takes the union of all selected triangles. A missing or stale
 * topology yields zero and cannot silently rebind to reused face ordinals. */
export function rasterTextureFaceIds(source: Extract<TextureMaskSource, { kind: 'faceIds' }>,
  domain: TextureFaceIdDomain | undefined, tile: number, width: number, height: number, charge: (work: number) => void): number | Float32Array {
  if (!domain || domain.topology !== source.topology || !source.ids.length) return 0
  const [u0, v0] = uvTileOrigin(tile)
  const selected = new Set(source.ids)
  const result = new Float32Array(width * height)
  for (const face of domain.triangles) {
    if (!selected.has(face.id)) continue
    const basis = textureTriangleBasis(face.uv, 1e-14)
    if (!basis) continue
    const [minU, minV, maxU, maxV] = textureScreenBounds(face.uv)
    const left = Math.max(0, Math.ceil((minU - u0) * width - .5))
    const right = Math.min(width - 1, Math.floor((maxU - u0) * width - .5))
    const top = Math.max(0, Math.ceil((v0 + 1 - maxV) * height - .5))
    const bottom = Math.min(height - 1, Math.floor((v0 + 1 - minV) * height - .5))
    if (left > right || top > bottom) continue
    charge((right - left + 1) * (bottom - top + 1))
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const [a, b, c] = basis(u0 + (x + .5) / width, v0 + 1 - (y + .5) / height)
      if (a >= -1e-9 && b >= -1e-9 && c >= -1e-9) result[y * width + x] = 1
    }
  }
  return result
}
