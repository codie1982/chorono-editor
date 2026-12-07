import { assetSourcePool } from '../asset/sources'
import { visualAssetService } from '@/lib/asset/visual/VisualAssetService'
import type { BakePreparationContext } from '@/lib/bake/BakeContracts'
import type { FractureMaskRaster } from '@/lib/fracture/FractureMaskMap'
import { FRACTURE_MAX_MASK_DIMENSION, FRACTURE_MAX_MASK_PIXELS } from '@/lib/fracture/FractureMaskTrace'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import { editorResourceBudget, type ResourceReservation } from '@/lib/resources/budget'
import { cancelledJobError } from '@/lib/resources/jobs'
import type { Asset } from '@/lib/types'

/** Test a known extent against the readback budget. Unknown metadata may
 * proceed to the visual decoder, which supplies the authoritative dimensions. */
export function fractureMaskImageExceedsLimit(width = 0, height = 0): boolean {
  return width > FRACTURE_MAX_MASK_DIMENSION || height > FRACTURE_MAX_MASK_DIMENSION
    || width * height > FRACTURE_MAX_MASK_PIXELS
}

/** Borrow the registered image and read its original sRGB pixels in image
 * coordinates, top to bottom with unpremultiplied alpha. Dimensions are
 * exact; oversized masks fail before entering the fracture worker. The
 * readback budget stays with the consuming job after native leases release. */
export async function withFractureMaskImage<T>(
  asset: Asset, assetRevision: string, context: BakePreparationContext,
  useRaster: (raster: FractureMaskRaster) => Promise<T>,
): Promise<T> {
  const { signal } = context
  if (signal.aborted) throw cancelledJobError()
  if (asset.type !== 'image') throw new Error('Choose an image for the fracture mask.')
  if (fractureMaskImageExceedsLimit(asset.width, asset.height)) throw maskSizeError()
  context.reportProgress({ value: 0.06, phase: 'mask-image', message: 'Reading the mask image.' })
  let pixelsReservation: ResourceReservation | undefined
  try {
    const raster = await assetSourcePool.withAssets([asset], async () => {
      const image = await visualAssetService.acquire(asset, { signal })
      try {
        if (signal.aborted) throw cancelledJobError()
        const { width, height, element } = image.value
        if (fractureMaskImageExceedsLimit(width, height)) throw maskSizeError()
        pixelsReservation = editorResourceBudget.reserve('preview', width * height * 4) ?? undefined
        if (!pixelsReservation) throw new Error('The mask image exceeds the available preview memory.')
        pixelsReservation.commit()
        const surface = renderSurfacePool.acquire(width, height)
        try {
          surface.context.drawImage(element, 0, 0)
          const { data: rgba } = surface.context.getImageData(0, 0, width, height, { colorSpace: 'srgb' })
          return { assetRevision, width, height, rgba }
        } catch (error) {
          if (error instanceof DOMException && error.name === 'SecurityError') {
            throw new Error('This image does not allow pixel access. Import a local copy to use it as a mask.')
          }
          throw error
        } finally { surface.release() }
      } finally { image.release() }
    })
    if (signal.aborted) throw cancelledJobError()
    return await useRaster(raster)
  } finally { pixelsReservation?.release() }
}

/** Report the readback limit without resizing or changing the sampled cracks. */
function maskSizeError(): Error {
  return new RangeError(`Mask images must be no larger than ${FRACTURE_MAX_MASK_DIMENSION} × ${FRACTURE_MAX_MASK_DIMENSION} px.`)
}
