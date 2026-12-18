/** Only modern WebGL2 Toon captures preserve coverage alongside Beauty.
 * @param {{shader?:string,device:string,toonProfile?:string}} settings
 * @param {string|undefined} renderer */
function supportsTransparentToon(settings,renderer) {
  return renderer==='gpu-webgl2'&&settings.device==='gpu'&&settings.shader==='toon'&&
    ['material','ramp'].includes(settings.toonProfile)
}

/**
 * Single source of truth for data plane storage. The JS frontend and IPC
 * admit only these names. PNG-derived coverage consumes no extra disk.
 * @typedef {'objectId'|'materialId'|'visibleMask'|'depth'|'normal'} DataPass
 * @typedef {'beauty'|'alpha'|'mask'|DataPass} RenderPass
 */
const planeFormats = {
  objectId: 'u32', materialId: 'u32', visibleMask: 'f32', depth: 'f32', normal: 'f32',
}

/** @param {unknown} pass @returns {pass is DataPass} */
function isDataPass(pass) {
  return typeof pass === 'string' && Object.hasOwn(planeFormats, pass)
}

/** @param {string} pass */
function planeBytes(pass) { return isDataPass(pass) ? pass === 'normal' ? 12 : 4 : 0 }

/** @param {boolean} cpu @param {boolean} isolated
 * @param {boolean} [transparentToon] @param {boolean} [visible]
 * @returns {RenderPass[]} */
function supportedPasses(cpu, isolated, transparentToon = false, visible = false) {
  /** @type {RenderPass[]} */
  const passes = ['beauty']
  if (cpu || transparentToon) {
    passes.push('alpha')
    if (isolated) passes.push('mask')
  }
  if (cpu) {
    passes.push('objectId', 'materialId')
    if (visible) passes.push('visibleMask')
    passes.push('depth', 'normal')
  }
  return passes
}

/** Reject incompatible selections before capture. A visible target keeps
 * all occluders and must request the corresponding mask.
 * @param {readonly string[] | undefined} values
 * @param {boolean} cpu @param {boolean} isolated
 * @param {boolean} [transparentToon] @param {boolean} [visible] */
function renderPasses(values, cpu, isolated, transparentToon = false, visible = false) {
  const available = supportedPasses(cpu, isolated, transparentToon, visible)
  if (values === undefined && !visible) return available.slice(0, 1)
  if (!Array.isArray(values) || values[0] !== 'beauty' || values.length > available.length ||
      new Set(values).size !== values.length || values.some(value => !available.includes(value)) ||
      visible !== values.includes('visibleMask'))
    throw new Error('Start with Beauty. Alpha requires transparency, Mask an isolated model, data layers CPU and Visible Mask a visible target.')
  return available.filter(value => values.includes(value))
}

/** v1 and pre-manifest PNGs never imply native data.
 * @param {{ settings: { device: string, renderer?:string, shader?:string, toonProfile?:string }, transparentToon?:boolean, target?: { mode: string }, passVersion?: number, passes?: readonly string[] }} job */
function deliveredPasses(job) {
  const cpu = job.settings.device === 'cpu'
  if (job.transparentToon && !supportsTransparentToon(job.settings,job.settings.renderer)) throw Error('Unsupported GPU transparency manifest.')
  if (job.passVersion !== undefined && (!job.passes || job.passVersion !== (job.passes.some(isDataPass) ? 2 : 1)))
    throw new Error('Unknown or incomplete render layer manifest.')
  if (job.passes === undefined) return supportedPasses(cpu, false).filter(pass => !isDataPass(pass))
  return renderPasses(job.passes, cpu, job.target?.mode === 'only', job.transparentToon, job.target?.mode === 'visible')
}

/** Estimate raw raster bytes before compression, excluding metadata.
 * @param {number} pixels @param {number} frames @param {boolean} cpu
 * @param {readonly string[]} [passes] */
function estimatedFrameBytes(pixels, frames, cpu, passes = []) {
  return pixels * frames * passes.reduce((bytes, pass) => bytes + planeBytes(pass), cpu ? 20 : 4)
}

const MAX_OUTPUT_BYTES = 4 * 1024 ** 3
module.exports = { supportsTransparentToon, supportedPasses, renderPasses, deliveredPasses, estimatedFrameBytes,
  isDataPass, planeFormats, planeBytes, MAX_OUTPUT_BYTES }
