const {test}=require('node:test')
const assert=require('node:assert/strict')
const {shotHistory,resumeFrame}=require('./shotHistory.cjs')
test('even same-camera cuts discard prior motion',()=>{
  const job={id:'a',revision:1,frameCount:4,settings:{history:{weight:.6}},shots:Array(2).fill({frameCount:2,cameraId:'a'})}
  const frames=[0,1,2,3].map(i=>shotHistory(job,i,'cache').spec)
  assert.deepEqual(frames.map(f=>f.cut),[true,false,true,false])
  assert.equal(frames[0].token,frames[1].token)
  assert.notEqual(frames[1].token,frames[2].token)
  assert.notEqual(frames[0].token,shotHistory({...job,revision:2},0,'cache').spec.token)
  assert.throws(()=>shotHistory(job,4,'cache'))
  assert.deepEqual([0,1,2,3,4].map(n=>resumeFrame(job,n)),[0,0,2,2,4])
  assert.equal(resumeFrame({...job,shots:[]},3),0)
  assert.equal(resumeFrame({...job,settings:{}},3),3)
  assert.throws(()=>resumeFrame(job,5))
})

test('PBR restarts accumulation and resume at the start of each cut',()=>{
  const state={id:'b',revision:1,frameCount:5,settings:{transport:{temporal:true,denoise:.8}},
    shots:[{frameCount:2,cameraId:'A'},{frameCount:3,cameraId:'A'}]}
  const frames=Array.from({length:5},(_,i)=>shotHistory(state,i,'private').spec)
  assert.deepEqual(frames.map(f=>[f.cut,f.index]),[[true,0],[false,1],[true,0],[false,1],[false,2]])
  assert.ok(frames.every(f=>f.method==='pbr-denoise' && f.version===1))
  assert.notEqual(frames[1].token,frames[2].token)
  assert.equal(frames[2].token,frames[4].token)
  assert.deepEqual([0,1,2,3,4,5].map(n=>resumeFrame(state,n)),[0,0,2,2,2,5])
  assert.equal(resumeFrame({...state,shots:[]},4),0)
  assert.equal(resumeFrame({...state,settings:{transport:{denoise:.8}}},4),4)
})

test('sequential GPU geometry ink starts fresh on cuts and replays a partial shot', () => {
  const { gpuSequence } = require('./shotHistory.cjs')
  const settings = { device: 'gpu', shader: 'toon', renderer: 'gpu-webgl2', toonProfile: 'linear' }
  const state = { settings, frameCount: 6, shots: Array(2).fill({ frameCount: 3, cameraId: 'same' }) }
  assert.equal(gpuSequence(state), true)
  assert.deepEqual(Array.from({length:7}, (_, i) => resumeFrame(state,i)), [0,0,0,3,3,3,6])
  assert.deepEqual([0,1,2,3,4,5].map(i => shotHistory(state,i).spec.cut), [true,false,false,true,false,false])
  assert.equal(gpuSequence({...state, frameCount:1}), false)
  for (const patch of [{device:'cpu'}, {shader:'pbr'}, {renderer:'remote'}, {toonProfile:'geometry'}]) {
    const other = {...state,settings:{...settings,...patch}}
    assert.equal(gpuSequence(other),false)
    assert.equal(resumeFrame(other,4),4)
  }
})
