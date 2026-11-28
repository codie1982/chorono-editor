import { Ray, Vector3 } from 'three'
import { validUvTile } from '../../uv/uvTiles'
import { textureTriangleBasis } from '../textureSurfaceProjection'
import { visitTextureUvTriangle } from '../rasterTextureUvTriangles'
import { buildBakeRayIndex, countCageRayHits } from './bakeSourceRayIndex'
import { MAX_BAKE_DISTANCE, MAX_BAKE_PREVIEW_SIDE, MAX_BAKE_SOURCE_TRIANGLES, MAX_BAKE_TARGET_TRIANGLES,
  type TextureBakePreview, type TextureBakePreviewRequest } from './textureBakeSource'

const MAX_BAKE_WORK = 20_000_000
const PALETTE = [[0, 0, 0, 0], [36, 185, 154, 255], [220, 70, 86, 255], [232, 165, 53, 255], [160, 112, 233, 255]] as const

/** Trace a normal-offset cage over registered target UV texel centers.
 * At a low-resolution shared UV edge, prefer an interior sample and otherwise
 * assign the edge in source order. Real overlapping interiors are ambiguous.
 * Distances use scene space. Only the explicitly supplied high mesh is tested. */
export function previewTextureBake(request: TextureBakePreviewRequest): TextureBakePreview {
  const { target, source, width, height, tile, outward, inward } = request
  if (!Number.isInteger(width) || width < 1 || width > MAX_BAKE_PREVIEW_SIDE
    || !Number.isInteger(height) || height < 1 || height > MAX_BAKE_PREVIEW_SIDE || !validUvTile(tile)
    || ![outward, inward].every(value => Number.isFinite(value) && value >= 0 && value <= MAX_BAKE_DISTANCE)
    || outward + inward <= 0 || !target.length || target.length > MAX_BAKE_TARGET_TRIANGLES
    || !source.length || source.length > MAX_BAKE_SOURCE_TRIANGLES) throw new Error('Invalid mesh, tile or cage preview limits.')
  const index = buildBakeRayIndex(source)
  const ownership = new Uint8Array(width * height)
  const result = new Uint8Array(ownership.length)
  const point = new Vector3(), direction = new Vector3(), scratch = new Vector3(), ray = new Ray()
  let work = 0, degenerateFaces = 0
  const charge = (count: number) => {
    work += count
    if (work > MAX_BAKE_WORK) throw new Error('Bake preview exceeded its ray budget. Simplify the source mesh.')
  }
  for (const triangle of target) {
    if (!textureTriangleBasis(triangle.uv, 1e-14)) { degenerateFaces++; continue }
    visitTextureUvTriangle(triangle.uv, tile, width, height, charge, (pixel, weights) => {
      const interior = weights.every(weight => weight > 1e-9)
      const existing = ownership[pixel]
      if (existing === 2 && interior) { result[pixel] = 4; return }
      if (existing && !interior) return
      ownership[pixel] = interior ? 2 : 1
      point.set(0, 0, 0)
      direction.set(0, 0, 0)
      for (let i = 0; i < 3; i++) {
        point.addScaledVector(scratch.set(...triangle.positions[i]), weights[i])
        direction.addScaledVector(scratch.set(...triangle.normals[i]), weights[i])
      }
      if (direction.lengthSq() <= 1e-20) { result[pixel] = 2; return }
      direction.normalize()
      ray.origin.copy(point).addScaledVector(direction, outward)
      ray.direction.copy(direction).negate()
      const hits = countCageRayHits(index, ray, outward + inward, charge)
      result[pixel] = hits === 1 ? 1 : hits === 0 ? 2 : 3
    })
  }
  const pixels = new Uint8ClampedArray(result.length * 4)
  const totals = [0, 0, 0, 0, 0]
  for (let i = 0; i < result.length; i++) {
    const status = result[i]
    totals[status]++
    pixels.set(PALETTE[status], i * 4)
  }
  return { pixels, degenerateFaces, counts: { hit: totals[1], miss: totals[2], multiple: totals[3], uvOverlap: totals[4] } }
}
