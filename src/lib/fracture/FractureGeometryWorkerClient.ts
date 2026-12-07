import type { BakePreparationContext } from '../bake/BakeContracts'
import { measureJson } from '../format/json'
import { editorResourceBudget } from '../resources/budget'
import { OneShotWorkerClient } from '../resources/jobs'
import type { fractureGeometrySourceInput, FractureGeometryPreview, FractureGeometrySettings } from './FractureGeometryAuthoring'
import type { FractureMaskRaster } from './FractureMaskMap'
import { FRACTURE_MAX_MASK_DIMENSION, FRACTURE_MAX_MASK_PIXELS } from './FractureMaskTrace'

export interface FractureGeometryWorkerRequest {
  readonly source: ReturnType<typeof fractureGeometrySourceInput>
  readonly settings: FractureGeometrySettings
  readonly maskRaster?: FractureMaskRaster
}

export interface FractureGeometryCandidate {
  readonly preview: FractureGeometryPreview
  release(): void
}

const worker = new OneShotWorkerClient<FractureGeometryWorkerRequest, FractureGeometryPreview>({
  label: 'Destruction', timeoutMs: 15_000,
  createWorker: () => new Worker(new URL('./fractureGeometry.worker.ts', import.meta.url)),
})
const previewLimits = { maxBytes: 16 * 1024 ** 2, maxChars: 16 * 1024 ** 2, maxNodes: 1_000_000 }

/** Run a geometry-only worker within the caller's shared BakeService job.
 * The request is a source-only DTO. Admission covers IPC copies and detached
 * geometry. Cancellation terminates the one-shot worker. A successful job
 * holds the preview reservation until it is applied, cancelled or replaced. */
export async function prepareFractureGeometryCandidate(
  request: FractureGeometryWorkerRequest, context: BakePreparationContext,
): Promise<FractureGeometryCandidate> {
  const { maskRaster, ...sourceRequest } = request
  const input = measureJson(sourceRequest, previewLimits)
  const budget = editorResourceBudget.reserve('preview', 2 * 1024 ** 2 + input.chars * 4 + input.nodes * 64
    + maskWorkerBytes(maskRaster))
  if (!budget) throw new Error('Destruction preview exceeded the available memory budget.')
  budget.commit()
  try {
    context.reportProgress({ value: 0.15, phase: 'geometry', message: 'Generating fracture pieces.' })
    const preview = await worker.execute(request, context.signal)
    const output = measureJson(preview, previewLimits)
    if (!budget.resize(4096 + output.chars * 2 + output.nodes * 48))
      throw new Error('The resulting Destruction preview exceeds the available memory budget.')
    return { preview, release: () => budget.release() }
  } catch (error) { budget.release(); throw error }
}

/** Charge the IPC copy and padded tracing grid separately from JSON. The
 * decoded source readback is charged by the image adapter that owns it. */
function maskWorkerBytes(raster: FractureMaskRaster | undefined): number {
  if (!raster) return 0
  const { width, height, rgba } = raster
  if (![width, height].every(side => Number.isSafeInteger(side) && side > 0 && side <= FRACTURE_MAX_MASK_DIMENSION)
    || width * height > FRACTURE_MAX_MASK_PIXELS
    || !(rgba instanceof Uint8ClampedArray || rgba instanceof Uint8Array) || rgba.byteLength !== width * height * 4) {
    throw new RangeError('Mask Map raster exceeds its RGBA8 size budget.')
  }
  return rgba.byteLength + (width + 2) * (height + 2) * 12
}
