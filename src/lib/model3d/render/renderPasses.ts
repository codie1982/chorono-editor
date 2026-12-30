import { renderPasses, supportedPasses, deliveredPasses } from '../../../../packages/desktop/render/passes.cjs'
export { renderPasses, supportedPasses, deliveredPasses }
export { inkSettings, isColorPlane, focusSettings, bakeSettings, aoSettings, isDataPass, supportsTransparentToon, estimatedFrameBytes, MAX_OUTPUT_BYTES } from '../../../../packages/desktop/render/passes.cjs'
export type RenderPass = ReturnType<typeof renderPasses>[number]
export const transportPasses = ['primary','directD','directG','indirectD','indirectG','contactDelta','denoiseDelta','rawBeauty','sampleAO'] as const
export const passNames = {
  rawBeauty:'Raw Beauty', primary:'Primary', directD:'Direct diffuse', directG:'Direct glossy', indirectD:'Indirect diffuse',
  indirectG:'Indirect glossy', contactDelta:'Contact correction', denoiseDelta:'Denoise correction', sampleAO:'Sampled AO',
  faceShadow:'Face shadow SDF', directBeautyLinear:'Direct Beauty', diffuseGiRaw:'Raw diffuse GI', diffuseGiApplied:'Applied diffuse GI',
  giEligibleCoverage:'GI coverage', giDepthMean:'Mean bounce depth', beauty: 'Beauty', alpha: 'Alpha', mask: 'Mask',
  objectId: 'Object ID', materialId: 'Material ID', visibleMask: 'Visible Mask', depth: 'Depth / Z', normal: 'Normal', ao: 'AO', indirectDiffuse:'Indirect Diffuse', specular: 'Specular', reflection: 'Reflection', dof: 'Depth of Field', clean:'Clean', outline:'Outline' } as const
export type DataPass = Exclude<RenderPass, 'beauty' | 'alpha' | 'mask'>

/** Data planes are inspection inputs. Only coverage can also drive a mask. */
export function compositable(pass: RenderPass) {
  return pass === 'beauty' || pass === 'dof' || pass === 'clean' || pass === 'outline' || pass === 'alpha' || pass === 'mask' || pass === 'visibleMask'
}

/** Replace each RGBA sample of the caller's preview buffer with opaque
 * grayscale coverage. The verified frame and its own alpha stay untouched. */
export function visualizeCoverage(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i + 3]
    data[i + 3] = 255
  }
}
