import type { Asset } from '../../../types'
import type { Matrix2D } from '../../../geometry/Matrix2D'
import { renderSurfacePool } from '../../../render/resources/CanvasSurfacePool'
import { editorOutputResources, encodeOutputCanvas } from '../../../export/resources'
import { assetSourcePool } from '../../sources'
import { imageId } from '../operations'
import type { ImageCoverageRef } from '../types'
import { imageCoverageBounds, type ImageCoverage, type ImageCoverageBounds } from './coverage'

/** Temporary cropped alpha canvas. The caller owns its pool lease through
 * all previews and until encoding settles. The source has no published URL. */
export interface PreparedImageCoverage {
  readonly assetId: string
  readonly canvas: HTMLCanvasElement
  readonly bounds: ImageCoverageBounds
  release(): void
}

/** Turn a frozen scalar plane into a cropped white R8-alpha source. An empty
 * active selection is represented by one transparent texel. RGBA color is
 * ignored by consumers. Allocation failures publish neither source nor edit. */
export function prepareImageCoverage(coverage: ImageCoverage, assetId = imageId()): PreparedImageCoverage {
  const area = imageCoverageBounds(coverage)
  const bounds = { ...area, width: Math.max(1, area.width), height: Math.max(1, area.height) }
  const { x, y, width, height } = bounds
  const surface = renderSurfacePool.acquire(width, height)
  try {
    const data = surface.context.createImageData(width, height)
    for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
      const offset = (row * width + column) * 4
      data.data[offset] = data.data[offset + 1] = data.data[offset + 2] = 255
      data.data[offset + 3] = Math.round(255 * coverage.values[(y + row) * coverage.width + x + column])
    }
    surface.context.putImageData(data, 0, 0)
    return { assetId, canvas: surface.canvas, bounds, release: () => surface.release() }
  } catch (error) {
    surface.release()
    throw error
  }
}

/** Describe how a cel-local coordinate samples the original document-space
 * plane, including the crop origin. An identity affine may be omitted. */
export function imageCoverageReference(source: PreparedImageCoverage, localToDocument: Matrix2D): ImageCoverageRef {
  return { kind: 'coverage', assetId: source.assetId, ...source.bounds,
    ...(localToDocument.isIdentity() ? {} : { matrix: localToDocument.toArray() }) }
}

/** Encode a document dependency without publishing it. The caller must adopt
 * it in the same store commit as the referencing recipe, then release this pin. */
export async function saveImageCoverage(source: PreparedImageCoverage, signal: AbortSignal): Promise<{ asset: Asset; release(): void }> {
  const output = await editorOutputResources.run(async (scope, active) => (
    await encodeOutputCanvas(scope, source.canvas, 'png', 1, active)
  ).value, { signal })
  try {
    const blob = output.value, pin = assetSourcePool.create(blob)
    return { asset: { id: source.assetId, url: pin.url, name: 'Selection coverage.png', type: 'image',
      width: source.bounds.width, height: source.bounds.height, metadata: { filesize: blob.size }, storage: { mode: 'embedded' } },
    release: () => pin.release() }
  } finally {
    output.release()
  }
}
