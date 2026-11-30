import { BASE_UV_TILE } from '../../uv/uvTiles'
import { NEUTRAL_BAKE_NORMAL } from '../bake/bakeNormalSample'
import { visitTextureUvTriangle } from '../rasterTextureUvTriangles'
import { textureTriangleBasis } from '../textureSurfaceProjection'
import { encodeTextureSample, textureImageSample, type TextureSampleType } from '../textureLayerSamples'
import { dilateReprojection, validateReprojectionPadding } from './reprojectionPadding'
import { createReprojectNormal } from './reprojectNormal'
import { MAX_REPROJECT_EDGE, type TextureReprojectionRequest, type TextureReprojectionResult } from './textureReprojection'

const MAX_WORK = 24_000_000
const EDGE_EPSILON = 1e-9

/** Pull the source pixel under each destination texel by corresponding face
 * corners. UVs are U-right and V-up and pixels are top-left. Source colors
 * are bilinear-filtered in premultiplied linear space. Intersecting
 * destination interiors are flagged instead of picking a paint owner.
 * This bounded profile uses tile 1001 and preserves the source buffers. */
export function reprojectTexturePixels(request: TextureReprojectionRequest): TextureReprojectionResult {
  const { source, target, width, height, pixels, port, frames } = request
  if (![width, height].every(side => Number.isInteger(side) && side > 0 && side <= MAX_REPROJECT_EDGE)
    || pixels.length !== width * height * 4 || !source.triangles.length || source.partial || target.partial
    || source.topology !== target.topology || source.triangles.length !== target.triangles.length)
    throw new Error('Reprojection needs matching complete source and destination UVs.')
  if (port === 'normalMap' && !frames) throw new Error('Normal reprojection requires both tangent frames.')

  const normal = port === 'normalMap' && frames ? createReprojectNormal(frames.source, frames.target) : undefined
  const type = port === 'map' ? 'texture-color' : 'texture-normal'
  const sample = createBilinearSampler(type, pixels, width, height)
  const output = new Uint8ClampedArray(pixels.length)
  const owners = new Uint8Array(width * height)
  if (normal) for (let i = 0; i < output.length; i += 4) output.set(NEUTRAL_BAKE_NORMAL, i)
  const clear = (offset: number) => {
    if (normal) output.set(NEUTRAL_BAKE_NORMAL, offset)
    else output.fill(0, offset, offset + 4)
  }
  let work = 0, covered = 0, overlaps = 0
  const charge = (count: number) => {
    work += count
    if (work > MAX_WORK) throw new Error('Reprojection exceeded the texel budget. Reduce the texture size.')
  }

  const byOrdinal = new Map(source.triangles.map(face => [face.ordinal, face]))
  for (const face of target.triangles) {
    const old = byOrdinal.get(face.ordinal)
    if (!old || old.id !== face.id) throw new Error('The material slot changed between UV captures.')
    for (const uv of [old.uv, face.uv]) {
      if (!uv.flat().every(value => Number.isFinite(value) && value >= -EDGE_EPSILON && value <= 1 + EDGE_EPSILON))
        throw new Error('Reprojection currently requires source and destination faces in UV tile 1001.')
      if (!textureTriangleBasis(uv, 1e-14)) throw new Error('Repair degenerate UV triangles before reprojection.')
    }

    visitTextureUvTriangle(face.uv, BASE_UV_TILE, width, height, charge, (pixel, weights) => {
      const previous = owners[pixel]
      const interior = weights.every(weight => weight > EDGE_EPSILON)
      const offset = 4 * pixel
      if (previous === 3 || previous && !interior) return
      if (previous === 2) {
        owners[pixel] = 3
        overlaps++
        clear(offset)
        return
      }
      if (!previous) covered++
      owners[pixel] = interior ? 2 : 1
      const u = old.uv[0][0] * weights[0] + old.uv[1][0] * weights[1] + old.uv[2][0] * weights[2]
      const v = old.uv[0][1] * weights[0] + old.uv[1][1] * weights[1] + old.uv[2][1] * weights[2]
      const rgba = sample(u, v)
      if (!rgba[3]) { clear(offset); return }
      if (normal) {
        if (!normal(face.ordinal, weights, rgba, output, offset))
          throw new Error('Reprojection encountered an unusable tangent frame.')
        return
      }
      output[offset] = encodeTextureSample(type, rgba[0])
      output[offset + 1] = encodeTextureSample(type, rgba[1])
      output[offset + 2] = encodeTextureSample(type, rgba[2])
      output[offset + 3] = 255 * rgba[3]
    })
  }
  if (!covered) throw new Error('The destination UVs cover no texel centers at this resolution.')
  const mip = request.mip && !overlaps ? validateReprojectionPadding(target, width, height, request.mip) : undefined
  if (mip) dilateReprojection(output, owners, width, height, mip.requiredBorder)
  return { pixels: output, covered, overlaps, mip }
}

/** Predecode the source once. Each sample borrows the same straight RGBA
 * tuple until the next sample. Clamp at the outer texture boundary. */
function createBilinearSampler(type: TextureSampleType, pixels: Uint8ClampedArray, width: number, height: number) {
  const linear = new Float32Array(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3] / 255
    if (!a) continue
    const [r, g, b] = textureImageSample(type, pixels[i], pixels[i + 1], pixels[i + 2])
    linear.set([r * a, g * a, b * a, a], i)
  }
  const result = [0, 0, 0, 0]
  return (u: number, v: number): readonly number[] => {
    const x = Math.max(0, Math.min(width - 1, u * width - .5))
    const y = Math.max(0, Math.min(height - 1, (1 - v) * height - .5))
    const xx = Math.floor(x), yy = Math.floor(y), dx = x - xx, dy = y - yy
    const a = (yy * width + xx) * 4
    const b = a + (xx + 1 < width ? 4 : 0)
    const c = a + (yy + 1 < height ? width * 4 : 0)
    const d = c + (b - a)
    for (let i = 0; i < 4; i++) {
      result[i] = (linear[a + i] * (1 - dx) + linear[b + i] * dx) * (1 - dy)
        + (linear[c + i] * (1 - dx) + linear[d + i] * dx) * dy
    }
    const alpha = result[3]
    if (alpha > 0) for (let i = 0; i < 3; i++) result[i] /= alpha
    return result
  }
}
