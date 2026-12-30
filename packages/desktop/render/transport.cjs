const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { nativeTool } = require('./toolPaths.cjs')
const { captureBindings } = require('./captureBindings.cjs')

/** Query the installed binary before reserving a job. Old renderers and
 * builds without optional OIDN must never silently return unfiltered v1. */
async function transportCapabilities(runtime) {
  const command = nativeTool(runtime,'chorono-render')
  let caps
  try {
    const {stdout} = await promisify(execFile)(command,['transport-capabilities'],{ timeout:5000 })
    caps = JSON.parse(stdout)
  } catch {
    return null
  }
  if (caps?.version !== 2 || caps.rectangle !== 'mis' || caps.sequence !== 'owen-sobol-v1' || caps.adaptive !== 'pilot-v1') return null
  return { version:2, oidn: caps.oidn === '2.5.0',
    ...(caps.temporal === 'pbr-denoise-v1' && { temporal:true }),
    ...(caps.glossyMinSamples === 4096 && { glossyMinSamples:4096 }) }
}

/** Repeat at admission in case a queued request came from an older host. */
async function checkTransport(runtime, profile) {
  if (!profile) return
  const caps = await transportCapabilities(runtime)
  if (!caps)
    throw Error('The local renderer does not support the requested transport sampling.')
  if (profile.glossyMinSamples !== undefined &&
      (!profile.adaptive || !Number.isInteger(profile.glossyMinSamples) || profile.glossyMinSamples < 1 ||
       profile.glossyMinSamples > (caps.glossyMinSamples ?? 0)))
    throw Error('The requested glossy minimum needs adaptive sampling and a compatible local renderer.')
  if (profile.temporal !== undefined && (typeof profile.temporal !== 'boolean' ||
      (profile.temporal && (!caps.temporal || !(profile.denoise > 0)))))
    throw Error('Temporal denoise requires full-frame OIDN and a compatible CPU runtime.')
  if (profile.denoise > 0 && !caps.oidn)
    throw Error('Full-frame denoise requires a local OIDN 2.5.0 CPU build.')
}

/** Resolve a saved imported slot after each pose has been frozen. Occurrence
 * IDs depend on GLB content. Never transfer an ID between different poses. */
async function prepareTransport(root,scene,t,environment,bytes,signal) {
  const profile = {
    environment, bytes:bytes ?? null, maxBounces:t.maxBounces, lobes:'diffuseGlossy',
    environmentSamples:t.environmentSamples, lightSamples:t.lightSamples, rectangle:'mis',
    ...(t.glossyMinSamples !== undefined && {glossyMinSamples:t.glossyMinSamples}),
    ...(t.adaptive && {adaptive:'pilot-v1'}),
    ...(t.sobol && {sequence:'owen-sobol-v1'}),
    ...(t.denoise > 0 && {denoise:{method:'oidnRT',strength:t.denoise,guides:t.guides}}),
  }
  if (t.contact) {
    const {instanceId,nodeId,slotId,strength} = t.contact
    const {primitives,doc} = await captureBindings(root,scene,signal)
    const matches = primitives.filter(({instance,extras,slot}) => {
      const binding = extras?.choronoMaterialSlots
      const index = extras?.choronoRenderSlots?.[slot] ?? slot
      return instance === instanceId && binding?.ownerId === nodeId && binding.slots?.[index]?.id === slotId
    })
    if (matches.length !== 1 || !doc.materials?.[matches[0].primitive.material]?.occlusionTexture)
      throw Error('Contact AO needs one visible imported slot with an occlusion map. Rebind or remove the contact setting.')
    profile.contact = { mode:'artContactMap', strength, primitiveOccurrenceId:matches[0].primitiveOccurrenceId }
  }
  return profile
}

/** Compare the effective package against requested settings before dispatch. */
function verifyTransport(quality,profile) {
  const t = quality.transport
  const e = profile.environment
  if (quality.integratorVersion !== 'pbr-transport-v2' || t?.version !== 2 || t.lobes !== profile.lobes ||
      t.maxBounces !== profile.maxBounces || t.sampling?.environmentSamples !== profile.environmentSamples ||
      t.sampling.glossyMinSamples !== profile.glossyMinSamples ||
      t.sampling.adaptive !== profile.adaptive || t.sampling.rectangle !== profile.rectangle || t.sampling.sequence !== profile.sequence ||
      quality.lightSamples !== profile.lightSamples || t.world?.hdrHash !== e.hdrHash ||
      t.world.rotationDegrees !== e.rotationDegrees%360 || t.world.strength !== e.strength || t.world.visible !== e.visible ||
      !require('node:util').isDeepStrictEqual(t.denoise,profile.denoise) ||
      !require('node:util').isDeepStrictEqual(t.contact,profile.contact))
    throw Error('The local renderer did not preserve the CPU transport profile.')
}

module.exports = { transportCapabilities, checkTransport, prepareTransport, verifyTransport }
