const { test } = require('node:test')
const assert = require('node:assert/strict')
const { bindPlanes, previewPlane } = require('./dataPlanes.cjs')
const { estimatedFrameBytes, renderPasses } = require('./passes.cjs')

test('reordered draw groups retain their slot and instance across poses', () => {
  const extras = { choronoRenderSlots: [1, 0, 1], choronoMaterialSlots: {
    ownerId: 'mesh', meshId: 'g0', slots: [{id:'p0'}, {id:'p1'}],
  } }
  const primitives = ['a','a','a','b'].map((instance, i) => ({
    instance, extras, primitiveOccurrenceId: 'p' + i, slot: i % 3,
  }))
  const channels = ['visibleMask', 'objectId', 'materialId']
  const target = {mode: 'visible', instanceId:'a'}
  const { bindings: b, identities } = bindPlanes(primitives, channels, target)
  assert.deepEqual(b.p0, b.p2)
  const tracked = bindPlanes(primitives, channels, target, true)
  assert.deepEqual(tracked.identities, identities)
  assert.deepEqual(tracked.bindings.p2.slice(0,3), b.p0)
  assert.notEqual(tracked.bindings.p2[3], b.p0[1])
  assert.deepEqual(tracked.bindings, bindPlanes(primitives, channels, target, true).bindings)
  assert.equal(b.p0[0], b.p1[0])
  assert.notEqual(b.p0[1], b.p1[1])
  assert.notEqual(b.p0[0], b.p3[0])
  assert.deepEqual(identities[b.p0[1]], ['a','mesh','p1'])
  assert.equal(b.p0[2], true)
  assert.equal(b.p3[2], false)
  assert.deepEqual(bindPlanes(primitives.reverse(), channels, target).bindings, b)
  assert.throws(() => bindPlanes([], channels, target), /missing/)
  assert.throws(() => bindPlanes([{slot:0}], channels, target), /require captured/)
})

test('data previews preserve raw values and keep mask opacity separate', () => {
  const normal = Buffer.alloc(24)
  normal.writeFloatLE(-1, 0)
  const before = Buffer.from(normal)
  assert.deepEqual([...previewPlane(normal, 'normal')], [128,128,0,255,0,0,0,255])
  assert.deepEqual(normal, before)
  const mask = Buffer.alloc(4)
  mask.writeFloatLE(.5)
  assert.deepEqual([...previewPlane(mask, 'visibleMask', true)], [128,128,128,128])
  assert.deepEqual([...previewPlane(mask, 'visibleMask')], [128,128,128,255])
})

test('transport layers keep signed float data, exact byte budgets and their own profile', () => {
  const { aoSettings, deliveredPasses } = require('./passes.cjs')
  const passes = ['beauty','directD','indirectG','contactDelta','denoiseDelta','rawBeauty','sampleAO']
  assert.deepEqual(renderPasses(passes, true, false, false, false, 'pbr', false, true), passes)
  const settings = { device: 'cpu', shader: 'pbr', transport: { version: 2 } }
  assert.deepEqual(deliveredPasses({ settings, passes, passVersion: 2 }), passes)
  assert.throws(() => renderPasses(passes, true, false, false, false, 'pbr'))
  assert.throws(() => renderPasses(['beauty','reflection'], true, false, false, false, 'pbr', false, true))
  assert.equal(estimatedFrameBytes(9, 3, true, passes), 9 * 3 * (20 + 16 + 4 * 12 + 4))
  assert.deepEqual(aoSettings(passes), { radius: 1, samples: 16 })
  assert.throws(() => aoSettings(passes, { radius: 0, samples: 16 }))
  const delta = Buffer.alloc(12)
  delta.writeFloatLE(-.05, 0)
  delta.writeFloatLE(.05, 8)
  const before = Buffer.from(delta)
  for (const pass of ['contactDelta','denoiseDelta'])
    assert.deepEqual([...previewPlane(delta, pass)], [191,128,64,255])
  assert.deepEqual(delta, before)
})

test('charge only the requested planes, never derived alpha or isolated mask', () => {
  const all = renderPasses(['beauty','alpha','visibleMask','depth','normal','objectId','materialId'], true, false, false, true)
  assert.equal(estimatedFrameBytes(1280 * 720, 192, true, all), 48 * 1280 * 720 * 192)
  assert.equal(estimatedFrameBytes(1280 * 720, 192, true, ['beauty','alpha','mask']), 20 * 1280 * 720 * 192)
  assert.equal(estimatedFrameBytes(9, 3, false, ['beauty','alpha']), 108)
})

test('focus preserves a near edge, blurs the rear and rejects unconfirmed or invalid settings',async()=>{
  const {refocus}=require('./focus.cjs')
  const {bakeSettings,aoSettings}=require('./passes.cjs')
  const raw=Buffer.alloc(7*16),depth=Buffer.alloc(7*4)
  for(let i=0;i<7;i++){
    raw.writeFloatLE(i===2||i===5?1:0,16*i)
    raw.writeFloatLE(1,16*i+12)
    depth.writeFloatLE(i===2?2:4,i*4)
  }
  const settings={distance:2,radius:4,protectEdges:true}
  const near=await refocus(raw,depth,7,1,settings)
  assert.equal(near.readFloatLE(32),1)
  assert.ok(near.readFloatLE(80)>0&&near.readFloatLE(80)<1)
  assert.equal(near.readFloatLE(92),1)
  assert.throws(()=>bakeSettings(['beauty'],settings))
  assert.throws(()=>bakeSettings(['beauty','dof']))
  assert.throws(()=>aoSettings(['ao'],{samples:129,radius:1}))
  await assert.rejects(refocus(raw,depth,7,1,{...settings,distance:0}))
  await assert.rejects(refocus(raw,depth,7,1,settings,AbortSignal.abort()))
})
