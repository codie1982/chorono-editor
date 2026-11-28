import type { TextureFaceIdDomain } from './textureFaceIds'
import { rasterTextureUvTriangles } from './rasterTextureUvTriangles'
import type { TextureMaskSource } from './textureLayerSource'

/** Convert exact categorical IDs to binary coverage at texel centers. UV
 * overlap takes the union of all selected triangles. A missing or stale
 * topology yields zero and cannot silently rebind to reused face ordinals. */
export function rasterTextureFaceIds(source: Extract<TextureMaskSource, { kind: 'faceIds' }>,
  domain: TextureFaceIdDomain | undefined, tile: number, width: number, height: number, charge: (work: number) => void): number | Float32Array {
  if (!domain || domain.topology !== source.topology || !source.ids.length) return 0
  const selected = new Set(source.ids)
  const result = new Float32Array(width * height)
  return rasterTextureUvTriangles(domain.triangles.filter(face => selected.has(face.id)), tile, width, height, result, charge) ? result : 0
}
