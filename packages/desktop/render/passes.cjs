/** Only modern WebGL2 Toon captures preserve coverage alongside Beauty.
 * @param {{shader?:string,device:string,toonProfile?:string}} settings
 * @param {string|undefined} renderer */
function supportsTransparentToon(settings,renderer) {
  return renderer==='gpu-webgl2'&&settings.device==='gpu'&&settings.shader==='toon'&&
    ['material','ramp'].includes(settings.toonProfile)
}

/** The same pure channel rules run at form, MCP and native admission boundaries.
 * Alpha and isolated coverage read the verified PNG. No duplicate frame data.
 * @param {boolean} cpu
 * @param {boolean} isolated
 * @returns {Array<'beauty'|'alpha'|'mask'>}
 */
function supportedPasses(cpu, isolated) {
  return cpu ? isolated ? ['beauty', 'alpha', 'mask'] : ['beauty', 'alpha'] : ['beauty']
}

/** Normalize channel order with Beauty first. Reject an ambiguous
 * or unsupported request instead of dropping data. Omission means a single
 * new Beauty pass. Older manifests are interpreted by the reader separately.
 * @param {readonly string[] | undefined} values
 * @param {boolean} cpu
 * @param {boolean} isolated
 */
function renderPasses(values, cpu, isolated) {
  const available = supportedPasses(cpu, isolated)
  if (values === undefined) return available.slice(0, 1)
  if (!Array.isArray(values) || values[0] !== 'beauty' || values.length > available.length ||
      new Set(values).size !== values.length || values.some(value => !available.includes(value)))
    throw new Error('Start with Beauty. Choose transparent CPU or GPU Toon for Alpha and an isolated model for Mask.')
  return available.filter(value => values.includes(value))
}

/** Historical CPU jobs offered an implicit Alpha preview. A new manifest
 * must declare each channel, even for a job that only requested Beauty.
 * @param {{ settings: { device: string, renderer?:string, shader?:string, toonProfile?:string }, transparentToon?:boolean, target?: { mode: string }, passVersion?: number, passes?: readonly string[] }} job
 */
function deliveredPasses(job) {
  const cpu = job.settings.device === 'cpu'
  if(job.transparentToon&&!supportsTransparentToon(job.settings,job.settings.renderer))throw Error('Unsupported GPU transparency manifest.')
  if (job.passVersion !== undefined && (job.passVersion !== 1 || !job.passes))
    throw new Error('Unknown or incomplete render layer manifest.')
  return job.passes === undefined ? supportedPasses(cpu, false) : renderPasses(job.passes, cpu || job.transparentToon === true, job.target?.mode === 'only')
}

/** The queue reserves RGBA8 plus a CPU RGBA32F buffer per frame. PNG size
 * on disk varies with content. Derived passes share the same allocation.
 * @param {number} pixels
 * @param {number} frames
 * @param {boolean} cpu
 */
function estimatedFrameBytes(pixels, frames, cpu) {
  return pixels * frames * (cpu ? 20 : 4)
}

const MAX_OUTPUT_BYTES = 4 * 1024 ** 3
module.exports = { supportsTransparentToon, supportedPasses, renderPasses, deliveredPasses, estimatedFrameBytes, MAX_OUTPUT_BYTES }
