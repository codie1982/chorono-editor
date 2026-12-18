const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { validateComposition, verifyCompositionInputs } = require('./compositionStorage.cjs')

const focus = { distance: 3, radius: 8, protectEdges: true }
const id = '12345678-1234-1234-1234-123456789abc'
const clip = { id:'clip', jobId:id, start:0, inFrame:0, outFrame:2, hold:1, focus }

/** Use the identical persistence boundary for first write and JSON reload. */
function composition(changes = {}) {
  return validateComposition({version:1,fps:24,layers:[{
    id:'base',name:'Base',visible:true,clips:[{...clip,...changes}],
  }]})
}

test('preserve post focus across JSON reload, and reject invalid parameters and non-Beauty sources',()=>{
  const saved=JSON.parse(JSON.stringify(composition()))
  assert.deepEqual(validateComposition(saved).layers[0].clips[0].focus,focus)
  assert.throws(()=>composition({pass:'dof'}),/Beauty/)
  assert.throws(()=>composition({focus:{...focus,radius:25}}),/DOF/)
})

test('verify edited source ranges before saving, including retained depth and late missing frames',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'composition-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const record={byteLength:1}
  const frames=Array(2).fill({raw:record,planes:{depth:record}})
  const state={frameCount:2,frames,settings:{device:'cpu'},passes:['beauty','depth']}
  const jobs={vendor:{frameName:(i,ext)=>i+'.'+ext},completed:async()=>({state,directory})}
  const check=(next,prior)=>verifyCompositionInputs(jobs,directory,next,prior)
  const first=composition({outFrame:1})
  for(const path of ['0.rgba32f','0.depth.f32','1.rgba32f'])await writeFile(join(directory,path),'x')
  await check(first)
  await assert.rejects(check(composition(),first),{code:'ENOENT'})
  await writeFile(join(directory,'1.depth.f32'),'xx')
  await assert.rejects(check(composition(),first),/Invalid rendered frame/)
  await writeFile(join(directory,'1.depth.f32'),'x')
  await check(composition(),first)
  await assert.rejects(check(composition({outFrame:3})),/range/)
  state.passes=['beauty']
  await assert.rejects(check(composition()),/retained Depth/)
})
