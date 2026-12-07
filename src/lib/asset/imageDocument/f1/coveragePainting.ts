import { editorResourceBudget } from '../../../resources/budget'
import { accumulateImageStrokeCoverage } from '../brush'
import type { ImageStroke } from '../types'
import type { ImageCoverage } from './coverage'

/** Edit a temporary Quick Mask as white (paint) or black (erase). Dab flow
 * accumulates by source-over, then opacity is applied once across the stroke.
 * The held selection is untouched if the dab or coverage budget is exceeded. */
export function paintImageCoverage(source: ImageCoverage, stroke: ImageStroke, pixelExact = false): ImageCoverage {
  const { width, height, values } = source
  const budget = editorResourceBudget.reserve('scratch', values.byteLength * 2)
  if (!budget) throw new RangeError('Quick Mask exceeds the available scratch budget.')
  try {
    const ink = new Float32Array(values.length)
    accumulateImageStrokeCoverage(ink,width,height,stroke,{samplesPerAxis:pixelExact?1:4,maxPixelSamples:64*1024**2})
    const gray = stroke.mode === 'erase' ? 0 : 1
    return { ...source, values: values.map((value, i) => value + (gray - value) * ink[i] * stroke.opacity) }
  } finally { budget.release() }
}
