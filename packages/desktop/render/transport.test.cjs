const { test } = require('node:test')
const assert = require('node:assert/strict')
const { prepareTransport, verifyTransport } = require('./transport.cjs')

/** A worker that silently omits, adds or changes a floor cannot satisfy a saved job. */
test('glossy sample floor survives preparation and must match before dispatch', async () => {
  const environment = { hdrHash:null, rotationDegrees:0, strength:1, visible:false }
  const settings = { maxBounces:2, environmentSamples:2, lightSamples:1, adaptive:true, sobol:true }
  const legacy = await prepareTransport(null, null, settings, environment)
  assert.equal(Object.hasOwn(legacy, 'glossyMinSamples'), false)
  const profile = await prepareTransport(null, null, { ...settings, glossyMinSamples:1024 }, environment)
  assert.deepEqual(profile, { ...legacy, glossyMinSamples:1024 })
  const sampling = { method:'mis', environmentSamples:2, rectangle:'mis', adaptive:'pilot-v1',
    sequence:'owen-sobol-v1', glossyMinSamples:1024 }
  const quality = { integratorVersion:'pbr-transport-v2', lightSamples:1,
    transport:{ version:2, lobes:'diffuseGlossy', maxBounces:2, world:environment, sampling } }
  assert.doesNotThrow(() => verifyTransport(quality, profile))
  assert.throws(() => verifyTransport(quality, legacy), /preserve/)
  sampling.glossyMinSamples = 256
  assert.throws(() => verifyTransport(quality, profile), /preserve/)
  delete sampling.glossyMinSamples
  assert.throws(() => verifyTransport(quality, profile), /preserve/)
  assert.doesNotThrow(() => verifyTransport(quality, legacy))
})

/** Temporal accumulation belongs to the ordered frame sidecar. It must
 * never change transport inputs, lighting or samples in the pose package. */
test('temporal denoise keeps all per-pose spatial settings unchanged', async () => {
  const environment = { hdrHash:null, rotationDegrees:0, strength:1, visible:false }
  const spatial = { maxBounces:2, environmentSamples:2, lightSamples:1, denoise:.8, guides:'prefilter' }
  const temporal = { ...spatial, temporal:true }
  const profile = await prepareTransport(null, null, spatial, environment)
  assert.deepEqual(await prepareTransport(null, null, temporal, environment), profile)
  assert.deepEqual(profile.denoise, {method:'oidnRT',strength:.8,guides:'prefilter'})
})
