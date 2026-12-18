import { renderPasses, supportedPasses, deliveredPasses } from '../../../../packages/desktop/render/passes.cjs'
export { renderPasses, supportedPasses, deliveredPasses }
export { supportsTransparentToon, estimatedFrameBytes, MAX_OUTPUT_BYTES } from '../../../../packages/desktop/render/passes.cjs'
export type RenderPass = ReturnType<typeof renderPasses>[number]
export const passNames = { beauty: 'Beauty', alpha: 'Alpha', mask: 'Mask' } as const

/** Replace each RGBA sample of the caller's preview buffer with opaque
 * grayscale coverage. The verified frame and its own alpha stay untouched. */
export function visualizeCoverage(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i + 3]
    data[i + 3] = 255
  }
}
