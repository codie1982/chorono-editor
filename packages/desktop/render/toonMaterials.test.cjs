const { test } = require('node:test')
const assert = require('node:assert/strict')
const { stops } = require('./toonMaterials.cjs')

test('Cartoon Film changes at equality and has a linear-light midpoint for a third band',()=>{
  const t = {threshold:.37,shadow:'#000000',light:'#ffffff',bands:2}
  const ramp = stops(t)
  const sample = u=>ramp.filter(s=>s.position<=u).at(-1).value[0]
  assert.deepEqual([.36999,.37,.37001,1].map(sample),[0,1,1,1])
  assert.equal((sample(.2)+sample(.6))/2,.5)
  assert.equal(sample(.4),1)
  assert.equal(stops({...t,bands:3})[1].value[0],.5)
  assert.throws(()=>stops({...t,bands:6}))
})

test('MAT63 preserves ordered artist stops and rejects inverted bands',()=>{
  const t={threshold:.25,shadow:'#000000',light:'#ffffff',bands:4,stops:[.35,.82]}
  assert.deepEqual(stops(t).map(s=>s.position),[0,.25,.35,.82,1])
  assert.throws(()=>stops({...t,stops:[.9,.8]}))
})

test('soft cel studio leaves point lights and texture bindings intact',()=>{
  const {softCelStudio}=require('./softCelStudio.cjs')
  const point={kind:'point',role:'fill',intensity:1,castShadow:true}
  const key={kind:'directional',role:'key',intensity:3,castShadow:true}
  const m={id:'toon',family:'celToon',baseMap:{assetId:'tex'},outline:{enabled:true,widthPx:1}}
  const scene={lights:[key,point],materials:[m]}
  assert.throws(()=>softCelStudio(scene,new Set()),/Cel Toon/)
  softCelStudio(scene,new Set(['toon']))
  assert.equal(key.intensity,.31)
  assert.equal(key.castShadow,false)
  assert.deepEqual(point,{kind:'point',role:'fill',intensity:1,castShadow:true})
  assert.deepEqual(m.baseMap,{assetId:'tex'})
  assert.equal(m.toonControls.edges.normalDegrees,65)
  assert.equal(m.ramp.stops[1].position,.37)
})

test('frozen overrides are scoped to CPU Toon and local Linear WebGL2 capture',()=>{
  const {usesToonSlots}=require('./toonMaterials.cjs')
  const gpu={device:'gpu',shader:'toon',renderer:'gpu-webgl2',toonProfile:'linear'}
  assert.equal(usesToonSlots(gpu),true)
  for(const toonProfile of ['legacy','material','ramp','geometry',undefined])
    assert.equal(usesToonSlots({...gpu,toonProfile}),false)
  assert.equal(usesToonSlots({...gpu,renderer:'remote'}),false)
  assert.equal(usesToonSlots({...gpu,shader:'pbr'}),false)
  assert.equal(usesToonSlots({device:'cpu',shader:'toon'}),true)
  assert.equal(usesToonSlots({device:'cpu',shader:'pbr'}),false)
})
