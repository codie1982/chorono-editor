import { Ray, Vector3 } from 'three'
import { validUvTile } from '../../uv/uvTiles'
import { textureTriangleBasis } from '../textureSurfaceProjection'
import { visitTextureUvTriangle } from '../rasterTextureUvTriangles'
import { createAmbientOcclusionSampler } from './bakeAmbientOcclusion'
import { encodeBakeNormal, NEUTRAL_BAKE_NORMAL } from './bakeNormalSample'
import { buildBakeRayIndex, countCageRayHits } from './bakeSourceRayIndex'
import { requireBakeOutputBytes, type TextureBakeOutputRequest } from './textureBakeOutput'
import { MAX_BAKE_DISTANCE, MAX_BAKE_NORMAL_SIDE, MAX_BAKE_PREVIEW_SIDE, MAX_BAKE_SOURCE_TRIANGLES, MAX_BAKE_TARGET_TRIANGLES, MAX_AO_BAKE_SIDE, MIN_AO_RADIUS,
  type BakeHitCounts, type TextureBakePreview, type TextureBakePreviewRequest } from './textureBakeSource'

const MAX_BAKE_WORK = 20_000_000
const MAX_MAP_BAKE_WORK = 80_000_000
const PALETTE = [[0, 0, 0, 0], [36, 185, 154, 255], [220, 70, 86, 255], [232, 165, 53, 255], [160, 112, 233, 255]] as const

/** Trace a fast cage or map preview. Its diagnostics and map share one
 * sampling pass and use full-tile texel centers for the preview dimensions. */
export function previewTextureBake(request: TextureBakePreviewRequest): TextureBakePreview {
  const cap = request.mode === 'normal' ? MAX_BAKE_NORMAL_SIDE : request.mode === 'ao' ? MAX_AO_BAKE_SIDE : MAX_BAKE_PREVIEW_SIDE
  if (request.width > cap || request.height > cap) throw new Error('Bake preview exceeds its image dimensions.')
  const solver = prepareBake(request, request.mode ? MAX_MAP_BAKE_WORK : MAX_BAKE_WORK)
  return { ...solver.rows(0, request.height, true), degenerateFaces: solver.degenerateFaces }
}

/** Trace the requested original map at the actual UDIM texel centers. The
 * sink receives top-down RGBA stripes in order. No full-size diagnostic image
 * or ownership buffer is built. The caller controls encoding and cancellation. */
export function bakeTextureRows(request: TextureBakeOutputRequest,
  write: (row: number, pixels: Uint8ClampedArray<ArrayBuffer>) => void): BakeHitCounts {
  requireBakeOutputBytes(request.width, request.height)
  const solver = prepareBake(request, Math.max(MAX_MAP_BAKE_WORK, request.width * request.height * 4096))
  const totals = { hit: 0, miss: 0, multiple: 0, uvOverlap: 0 }
  const stripeRows = Math.max(1, Math.min(128, Math.floor(262_144 / request.width)))
  for (let row = 0; row < request.height; row += stripeRows) {
    const result = solver.rows(row, Math.min(row + stripeRows, request.height), false)
    write(row, result.normalPixels ?? result.aoPixels!)
    totals.hit += result.counts.hit
    totals.miss += result.counts.miss
    totals.multiple += result.counts.multiple
    totals.uvOverlap += result.counts.uvOverlap
  }
  return totals
}

/** Prepare one immutable mesh pair and its ray index for preview or ordered
 * stripes. Scratch vectors and the work budget are shared across stripes.
 * Each stripe owns its UV coverage, so shared-edge tie order is unchanged. */
function prepareBake(request: TextureBakePreviewRequest, budget: number) {
  const { target, source, width, height, tile, outward, inward } = request
  const bakeNormal = request.mode === 'normal'
  const aoRadius = request.mode === 'ao' ? request.aoRadius : undefined
  if (request.mode === 'ao' && (aoRadius === undefined || !Number.isFinite(aoRadius) || aoRadius < MIN_AO_RADIUS || aoRadius > MAX_BAKE_DISTANCE))
    throw new Error('Invalid ambient occlusion distance.')
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1 || !validUvTile(tile)
    || ![outward, inward].every(value => Number.isFinite(value) && value >= 0 && value <= MAX_BAKE_DISTANCE)
    || outward + inward <= 0 || !target.length || target.length > MAX_BAKE_TARGET_TRIANGLES
    || !source.length || source.length > MAX_BAKE_SOURCE_TRIANGLES) throw new Error('Invalid mesh, tile or cage limits.')
  const index = buildBakeRayIndex(source)
  const triangles = target.filter(triangle => textureTriangleBasis(triangle.uv, 1e-14))
  const point = new Vector3(), direction = new Vector3(), scratch = new Vector3(), ray = new Ray()
  let work = 0
  const charge = (count: number) => {
    work += count
    if (work > budget) throw new Error('Texture bake exceeded its ray budget. Simplify the source mesh or reduce the output size.')
  }
  const sampleAo = aoRadius === undefined ? undefined : createAmbientOcclusionSampler(index, aoRadius, charge)
  /** Trace a half-open row range and count diagnostic states after ownership resolves. */
  const rows = (start: number, end: number, diagnostics: boolean) => {
    const ownership = new Uint8Array(width * (end - start))
    const result = new Uint8Array(ownership.length)
    const normalPixels = bakeNormal ? new Uint8ClampedArray(result.length * 4) : undefined
    if (normalPixels) for (let i = 0; i < normalPixels.length; i += 4) normalPixels.set(NEUTRAL_BAKE_NORMAL, i)
    const aoPixels = sampleAo ? new Uint8ClampedArray(result.length * 4).fill(255) : undefined
    for (const triangle of triangles) {
      visitTextureUvTriangle(triangle.uv, tile, width, height, charge, (globalPixel, weights) => {
        const pixel = globalPixel - start * width
        const interior = weights.every(weight => weight > 1e-9)
        const existing = ownership[pixel]
        const offset = pixel * 4
        if (existing === 2 && interior) {
          result[pixel] = 4
          normalPixels?.set(NEUTRAL_BAKE_NORMAL, offset)
          aoPixels?.fill(255, offset, offset + 4)
          return
        }
        if (existing && !interior) return
        ownership[pixel] = interior ? 2 : 1
        normalPixels?.set(NEUTRAL_BAKE_NORMAL, offset)
        aoPixels?.fill(255, offset, offset + 4)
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
        let valid = !request.mode
        const hits = countCageRayHits(index, ray, outward + inward, charge, request.mode ? (source, hit) => {
          if (normalPixels) valid = encodeBakeNormal(triangle, weights, source, hit, normalPixels, offset)
          if (aoPixels && sampleAo) {
            const visibility = sampleAo(source, hit, direction)
            valid = visibility !== undefined
            if (visibility !== undefined) aoPixels.fill(visibility, offset, offset + 3)
          }
        } : undefined)
        result[pixel] = hits === 1 && valid ? 1 : hits === 2 ? 3 : 2
      }, [start, end])
    }
    const pixels = new Uint8ClampedArray(diagnostics ? result.length * 4 : 0)
    const totals = [0, 0, 0, 0, 0]
    for (let i = 0; i < result.length; i++) {
      const status = result[i]
      totals[status]++
      if (diagnostics) pixels.set(PALETTE[status], i * 4)
    }
    return { pixels, normalPixels, aoPixels, counts: { hit: totals[1], miss: totals[2], multiple: totals[3], uvOverlap: totals[4] } }
  }
  return { rows, degenerateFaces: target.length - triangles.length }
}
