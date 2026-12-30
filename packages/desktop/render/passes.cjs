/** Only modern WebGL2 Toon captures preserve coverage alongside Beauty.
 * @param {{shader?:string,device:string,toonProfile?:string}} settings
 * @param {string|undefined} renderer */
function supportsTransparentToon(settings,renderer) {
  return renderer==='gpu-webgl2'&&settings.device==='gpu'&&settings.shader==='toon'&&
    ['linear','geometry','material','ramp'].includes(settings.toonProfile)
}

/**
 * Single source of truth for data plane storage. The JS frontend and IPC
 * admit only these names. PNG-derived coverage consumes no extra disk.
 * @typedef {'primary'|'directD'|'directG'|'indirectD'|'indirectG'|'contactDelta'|'denoiseDelta'|'rawBeauty'|'sampleAO'|'objectId'|'materialId'|'visibleMask'|'depth'|'normal'|'ao'|'faceShadow'|'indirectDiffuse'|'directBeautyLinear'|'diffuseGiRaw'|'diffuseGiApplied'|'giEligibleCoverage'|'giDepthMean'|'specular'|'reflection'|'dof'|'clean'|'outline'} DataPass
 * @typedef {'beauty'|'alpha'|'mask'|DataPass} RenderPass
 */
const planeFormats = {
  primary:'f32', directD:'f32', directG:'f32', indirectD:'f32', indirectG:'f32', contactDelta:'f32', denoiseDelta:'f32', rawBeauty:'f32', sampleAO:'f32',
  objectId: 'u32', materialId: 'u32', visibleMask: 'f32', depth: 'f32', normal: 'f32', ao: 'f32', faceShadow:'f32', indirectDiffuse:'f32', directBeautyLinear:'f32', diffuseGiRaw:'f32', diffuseGiApplied:'f32', giEligibleCoverage:'f32', giDepthMean:'f32', specular: 'f32', reflection: 'f32', dof: 'f32', clean: 'f32', outline: 'f32',
}

/** @param {unknown} pass @returns {pass is DataPass} */
function isDataPass(pass) {
  return typeof pass === 'string' && Object.hasOwn(planeFormats, pass)
}

/** @param {string} pass */
function isColorPlane(pass) { return pass === 'rawBeauty' || pass === 'dof' || pass === 'clean' || pass === 'outline' }

/** Validate post-render ink before updating a clip or touching frame data.
 * @param {{opacity:number,color?:string}} value */
function inkSettings(value) {
  if (!value || typeof value !== 'object' || Object.keys(value).some(k=>k!=='opacity' && k!=='color') ||
      !Number.isFinite(value.opacity) || value.opacity < 0 || value.opacity > 1 ||
      (value.color !== undefined && (typeof value.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.color))))
    throw Error('Choose ink opacity 0–1 and an optional #RRGGBB color.')
  return value
}

/** @param {string} pass */
function planeBytes(pass) { return isColorPlane(pass) ? 16 : isDataPass(pass) ? ['primary','directD','directG','indirectD','indirectG','contactDelta','denoiseDelta','normal','indirectDiffuse','directBeautyLinear','diffuseGiRaw','diffuseGiApplied','specular','reflection'].includes(pass) ? 12 : 4 : 0 }

/** @param {boolean} cpu @param {boolean} isolated
 * @param {boolean} [transparentToon] @param {boolean} [visible] @param {string} [shader]
 * @returns {RenderPass[]} */
function supportedPasses(cpu, isolated, transparentToon = false, visible = false, shader = 'toon', diffuse = false, transport = false) {
  /** @type {RenderPass[]} */
  const passes = ['beauty']
  if (cpu || transparentToon) {
    passes.push('alpha')
    if (isolated) passes.push('mask')
  }
  if (cpu) {
    passes.push('objectId', 'materialId')
    if (visible) passes.push('visibleMask')
    passes.push('depth', 'normal', 'ao')
    passes.push('dof')
    if (shader === 'toon') passes.push('clean','outline','indirectDiffuse','faceShadow')
    if (shader === 'pbr' && transport) passes.push('primary','directD','directG','indirectD','indirectG','contactDelta','denoiseDelta','rawBeauty','sampleAO')
    else if (shader === 'pbr') passes.push('specular', 'reflection')
    if (diffuse) passes.push('directBeautyLinear','diffuseGiRaw','diffuseGiApplied','giEligibleCoverage','giDepthMean')
  }
  return passes
}

/** Reject incompatible selections before capture. A visible target keeps
 * all occluders and must request the corresponding mask.
 * @param {readonly string[] | undefined} values
 * @param {boolean} cpu @param {boolean} isolated
 * @param {boolean} [transparentToon] @param {boolean} [visible] @param {string} [shader] */
function renderPasses(values, cpu, isolated, transparentToon = false, visible = false, shader = 'toon', diffuse = false, transport = false) {
  const available = supportedPasses(cpu, isolated, transparentToon, visible, shader, diffuse, transport)
  if (values === undefined && !visible) return available.slice(0, 1)
  if (!Array.isArray(values) || values[0] !== 'beauty' || values.length > available.length ||
      new Set(values).size !== values.length || values.some(value => !available.includes(value)) ||
      visible !== values.includes('visibleMask'))
    throw new Error('Start with Beauty. Alpha requires transparency, Mask an isolated model, data layers CPU, Clean and Outline CPU Toon, Specular and environment Reflection CPU PBR and Visible Mask a visible target.')
  return available.filter(value => values.includes(value))
}

/** v1 and pre-manifest PNGs never imply native data.
 * @param {{ settings: { device: string, renderer?:string, shader?:string, toonProfile?:string, gi?:object, transport?:object }, transparentToon?:boolean, target?: { mode: string }, passVersion?: number, passes?: readonly string[] }} job */
function deliveredPasses(job) {
  const cpu = job.settings.device === 'cpu'
  if (job.transparentToon && !supportsTransparentToon(job.settings,job.settings.renderer)) throw Error('Unsupported GPU transparency manifest.')
  if (job.passVersion !== undefined && (!job.passes || job.passVersion !== (job.passes.some(isDataPass) ? 2 : 1)))
    throw new Error('Unknown or incomplete render layer manifest.')
  if (job.passes === undefined) return supportedPasses(cpu, false).filter(pass => !isDataPass(pass))
  return renderPasses(job.passes, cpu, job.target?.mode === 'only', job.transparentToon, job.target?.mode === 'visible', job.settings.shader, !!job.settings.gi, !!job.settings.transport)
}

/**
 * Alpha and isolated coverage live in Beauty PNG. Preserve the linear
 * source for refocus and every data-pass job, independent of the preference.
 * @param {boolean} cpu @param {readonly string[]} passes @param {boolean} [compactBeauty]
 */
function retainRawBeauty(cpu, passes, compactBeauty = false) {
  return cpu && (!compactBeauty || passes.some(isDataPass))
}

/** Estimate retained raster bytes before compression, excluding metadata
 * and the single temporary CPU frame used while writing Beauty PNG.
 * @param {number} pixels @param {number} frames @param {boolean} cpu
 * @param {readonly string[]} [passes] @param {boolean} [compactBeauty] */
function estimatedFrameBytes(pixels, frames, cpu, passes = [], compactBeauty = false) {
  const raw = retainRawBeauty(cpu, passes, compactBeauty)
  return pixels * frames * passes.reduce((bytes, pass) => bytes + planeBytes(pass), raw ? 20 : 4)
}

/** Resolve optional settings once for capture, recall, recovery and the MCP preflight.
 * @param {readonly string[]} passes @param {{radius:number,samples:number}} [value] */
function aoSettings(passes, value) {
  if (!passes.includes('ao') && !passes.includes('sampleAO')) {
    if (value !== undefined) throw Error('Select AO before setting its radius and samples.')
    return
  }
  if (value === undefined) return { radius: 1, samples: 16 }
  if (!value || Object.keys(value).some(key => !['radius','samples'].includes(key)) ||
      !Number.isFinite(value.radius) || value.radius < .001 || value.radius > 10000 ||
      !Number.isInteger(value.samples) || value.samples < 1 || value.samples > 128)
    throw Error('AO requires a radius of 0.001–10000 scene units and 1–128 samples.')
  return { radius: value.radius, samples: value.samples }
}

/** Validate axial focus and the maximum pixel footprint for both bake and post.
 * @param {{distance:number,radius:number,protectEdges:boolean}} value */
function focusSettings(value) {
  if (!value || Object.keys(value).some(key => !['distance','radius','protectEdges'].includes(key)) ||
      !Number.isFinite(value.distance) || value.distance < .001 || value.distance > 1e6 ||
      !Number.isInteger(value.radius) || value.radius < 1 || value.radius > 24 || typeof value.protectEdges !== 'boolean')
    throw Error('DOF needs a focus distance of 0.001–1000000 scene units, a radius of 1–24 pixels and an edge policy.')
  return { distance: value.distance, radius: value.radius, protectEdges: value.protectEdges }
}

/** Require an explicit, reproducible focus configuration for baked frames.
 * @param {readonly string[]} passes @param {Parameters<typeof focusSettings>[0]} [value] */
function bakeSettings(passes, value) {
  if (passes.includes('dof') && value) return focusSettings(value)
  if (passes.includes('dof') || value !== undefined) throw Error('Select DOF and supply focus settings together.')
}

const MAX_OUTPUT_BYTES = 4 * 1024 ** 3
module.exports = { retainRawBeauty, isColorPlane, inkSettings, focusSettings, bakeSettings, aoSettings, supportsTransparentToon, supportedPasses, renderPasses, deliveredPasses, estimatedFrameBytes,
  isDataPass, planeFormats, planeBytes, MAX_OUTPUT_BYTES }
