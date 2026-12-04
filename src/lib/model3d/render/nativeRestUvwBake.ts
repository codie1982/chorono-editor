import { CanvasTexture, LinearFilter, MeshStandardMaterial, SRGBColorSpace, type Mesh } from 'three'
import { editorResourceBudget } from '../../resources/budget'
import { modelTextureCanvas } from '../texture/modelTexturePixels'
import { visitTextureUvTriangle } from '../texture/rasterTextureUvTriangles'
import { dilateReprojection } from '../texture/reproject/reprojectionPadding'
import { encodeTextureSample } from '../texture/textureLayerSamples'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { minimumUvDoubleArea, signedUvDoubleArea, visitUvOverlaps, type UvLayoutTriangle } from '../uv/validateUvLayout'
import { modelTextureFaceSource } from './modelTextureFaceSource'
import { NATIVE_REST_UVW_ATTRIBUTE, NATIVE_REST_UVW_DARK, NATIVE_REST_UVW_LIGHT } from './nativeRestUvwMaterial'

const MIN_SIZE = 256, MAX_SIZE = 1024, TEXEL_WORK_LIMIT = 24_000_000, OVERLAP_BUDGET = 500_000
type Vec3 = readonly [number, number, number]
interface BakeFace extends UvLayoutTriangle { readonly rest: readonly [Vec3, Vec3, Vec3] }

export interface NativeRestUvwBakePlan {
  readonly size: number
  readonly uvSet: number
  readonly faces: readonly BakeFace[]
}

type BakeAdmission = { readonly plan: NativeRestUvwBakePlan } | { readonly reason: string }

/** Capture a static bake plan from the exact native render attributes. The
 * same admission is used in the export report and on the export clone.
 * Supported output is a single opaque material and a complete nonoverlapping
 * tile 1001. No GPU texture, image or source mutation is needed here. */
export function planNativeRestUvwBake(mesh: Mesh): BakeAdmission {
  const { material, geometry } = mesh
  if (!(material instanceof MeshStandardMaterial) || material.map || material.alphaMap || material.alphaTest > 0
    || material.transparent || material.vertexColors || geometry.index) {
    return { reason: 'Use a single opaque native material without a Base Color image, alpha map, or vertex colors.' }
  }
  const rest = geometry.getAttribute(NATIVE_REST_UVW_ATTRIBUTE)
  const uvSet = geometry.userData.choronoRestUvwBakeSet
  if (!rest || rest.itemSize !== 4 || !Number.isInteger(uvSet) || !MODEL_UV_ATTRIBUTES[uvSet] || !geometry.hasAttribute(MODEL_UV_ATTRIBUTES[uvSet]))
    return { reason: 'Choose a UV channel with coordinates on the evaluated mesh.' }
  try {
    const domain = modelTextureFaceSource(geometry, uvSet, geometry.uuid, 'base').read()
    if (!domain.triangles.length || domain.triangles.length * 3 !== rest.count || domain.partial)
      return { reason: 'Bake needs complete UV and XYZ coordinates over the whole mesh.' }
    const faces: BakeFace[] = []
    const coordinate = (i: number): Vec3 => [rest.getX(i), rest.getY(i), rest.getZ(i)]
    let resolution = MIN_SIZE, work = 0
    for (const { id, ordinal, uv } of domain.triangles) {
      const index = ordinal * 3
      if (rest.getW(index) !== 1 || rest.getW(index + 1) !== 1 || rest.getW(index + 2) !== 1)
        return { reason: 'Apply XYZ to UVW to all faces for a complete GLB bake.' }
      const determinant = signedUvDoubleArea(uv)
      if (Math.abs(determinant) <= Math.max(minimumUvDoubleArea(uv), 1e-14)
        || uv.some(point => point.some(value => !Number.isFinite(value) || value < 0 || value > 1))) {
        return { reason: 'The target UV channel needs finite, nondegenerate faces entirely inside tile 1001.' }
      }
      const vertices = [coordinate(index), coordinate(index + 1), coordinate(index + 2)] as const
      if (vertices.some(point => point.some(value => !Number.isFinite(value)))) return { reason: 'The XYZ coordinates exceed the bake range.' }
      const face: BakeFace = { faceId: id, uv, rest: vertices }
      resolution = Math.max(resolution, requiredRestCheckerResolution(face, determinant))
      if (resolution > MAX_SIZE) return { reason: 'The XYZ checker exceeds the bounded bake resolution of 1024 pixels.' }
      faces.push(face)
    }
    const size = 2 ** Math.ceil(Math.log2(resolution))
    for (const { uv } of faces) {
      const du = Math.max(uv[0][0], uv[1][0], uv[2][0]) - Math.min(uv[0][0], uv[1][0], uv[2][0])
      const dv = Math.max(uv[0][1], uv[1][1], uv[2][1]) - Math.min(uv[0][1], uv[1][1], uv[2][1])
      work += (Math.ceil(size * du) + 1) * (Math.ceil(size * dv) + 1)
      if (work > TEXEL_WORK_LIMIT) return { reason: 'The target UV triangle footprints exceed the bake work budget.' }
    }
    let overlaps = false
    if (!visitUvOverlaps(faces, [], () => { overlaps = true }, OVERLAP_BUDGET) || overlaps)
      return { reason: 'Pack the bake UV channel into tile 1001 without overlapping faces.' }
    return { plan: { size, uvSet, faces } }
  } catch (error) {
    return { reason: error instanceof Error ? error.message : 'A complete XYZ bake plan could not be prepared.' }
  }
}

/** Budget two samples per rest checker cell along each UV axis, plus
 * enough raster resolution for every covered triangle to own a texel center. */
function requiredRestCheckerResolution({ uv: [a, b, c], rest: [origin, first, second] }: BakeFace, determinant: number): number {
  const du1 = b[0] - a[0], du2 = c[0] - a[0], dv1 = b[1] - a[1], dv2 = c[1] - a[1]
  let alongU = 0, alongV = 0
  for (let axis = 0; axis < 3; axis++) {
    const d1 = first[axis] - origin[axis], d2 = second[axis] - origin[axis]
    alongU += Math.abs(d1 * dv2 - d2 * dv1)
    alongV += Math.abs(du1 * d2 - du2 * d1)
  }
  const perimeter = Math.hypot(du1, dv1) + Math.hypot(du2, dv2) + Math.hypot(du2 - du1, dv2 - dv1)
  return Math.ceil(Math.max(alongU * 2, alongV * 2, perimeter) / Math.abs(determinant))
}

/** Render the same XYZ checker as the native shader into a caller-owned
 * sRGB texture. Raster coordinates are top-left, while UV input is V-up.
 * A bounded gutter protects linear sampling at UV island boundaries. */
export function bakeNativeRestUvwTexture(plan: NativeRestUvwBakePlan): CanvasTexture<HTMLCanvasElement | OffscreenCanvas> {
  const bytes = plan.size ** 2
  // Canvas, RGBA staging, coverage and gutter distance/queue.
  const allocation = editorResourceBudget.reserve('derived', bytes * 14)
  if (!allocation) throw new Error('XYZ checker baking exceeds the managed texture budget.')
  try {
    const texture = rasterNativeRestUvwTexture(plan)
    allocation.commit()
    allocation.resize(bytes * 4)
    texture.addEventListener('dispose', () => allocation.release())
    return texture
  } catch (error) {
    allocation.release()
    throw error
  }
}

/** Own the staging buffers until the final browser canvas is assembled. */
function rasterNativeRestUvwTexture(plan: NativeRestUvwBakePlan): CanvasTexture<HTMLCanvasElement | OffscreenCanvas> {
  const { faces, size, uvSet } = plan
  const { canvas, context } = modelTextureCanvas(size, size)
  const pixels = context.createImageData(size, size)
  const coverage = new Uint8Array(size * size)
  const dark = encodeTextureSample('texture-color', NATIVE_REST_UVW_DARK)
  const light = encodeTextureSample('texture-color', NATIVE_REST_UVW_LIGHT)
  let work = 0
  const charge = (count: number) => {
    work += count
    if (work > TEXEL_WORK_LIMIT) throw new Error('XYZ baking exceeded its texel work budget.')
  }
  for (const { uv, rest: [first, second, third] } of faces) {
    visitTextureUvTriangle(uv, BASE_UV_TILE, size, size, charge, (pixel, [a, b, c]) => {
      let parity = 0
      for (let axis = 0; axis < 3; axis++) parity += Math.floor(first[axis] * a + second[axis] * b + third[axis] * c)
      const value = parity % 2 ? dark : light, offset = pixel * 4
      pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = value
      pixels.data[offset + 3] = 255
      coverage[pixel] = 1
    })
  }
  dilateReprojection(pixels.data, coverage, size, size, 2)
  context.putImageData(pixels, 0, 0)
  const texture = new CanvasTexture(canvas)
  texture.channel = uvSet
  texture.colorSpace = SRGBColorSpace
  texture.flipY = false
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  texture.name = 'XYZ to UVW · baked rest-space checker'
  return texture
}
