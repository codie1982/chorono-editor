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
