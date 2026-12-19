const {test}=require('node:test')
const assert=require('node:assert/strict')
const {reink}=require('./ink.cjs')
const {renderPasses,estimatedFrameBytes}=require('./passes.cjs')
const rgba=(...values)=>Buffer.from(new Float32Array(values).buffer)

test('ink edits replace only visible coverage before display conversion',async()=>{
  const clean=rgba(.5,.25,.125,.5),line=rgba(.25,0,0,.25),beauty=rgba(.5,.125,.0625,.5)
  assert.deepEqual(await reink(beauty,clean,line,{opacity:.5,color:'#00ff00'}),rgba(.375,.3125,.09375,.5))
  assert.deepEqual(await reink(beauty,clean,line,{opacity:0}),clean)
  assert.deepEqual(await reink(beauty,clean,line,{opacity:1}),beauty)
  await assert.rejects(reink(beauty,clean,line,{opacity:1.2}))
  await assert.rejects(reink(beauty,clean,line,{opacity:.3},AbortSignal.abort()))
  await assert.rejects(reink(beauty,clean,rgba(0,0,0,1),{opacity:.5}))
  const passes=['beauty','outline','clean']
  assert.throws(()=>renderPasses(passes,true,false,false,false,'pbr'))
  assert.equal(estimatedFrameBytes(128*128,2,true,passes),128*128*2*52)
})
