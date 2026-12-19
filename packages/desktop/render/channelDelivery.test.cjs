const test = require('node:test')
const assert = require('node:assert/strict')
const { Zip, ZipPassThrough, unzipSync } = require('fflate')
const { channelArchive } = require('./channelDelivery.cjs')

/** Use a deterministic decoded alpha plane to isolate the archive from the
 * platform PNG decoder. Opening the archive also verifies file boundaries. */
function gpuJob(size) {
  const jobs = {
    vendor: { Zip, ZipPassThrough, frameName:(i,ext)=>i+'.'+ext },
    artifact: async()=> 'verified.png',
  }
  const job = {state:{id:'gpu',state:'completed',passes:['beauty','alpha'],transparentToon:true,
    frameCount:2,frames:[{},{}],sourceHashes:['a','b'],fps:30,startMs:1000,cameraId:'view',
    settings:{renderer:'gpu-webgl2',device:'gpu',shader:'toon',toonProfile:'material',width:size,height:size}}}
  return (passes,signal,decode)=>channelArchive(jobs,job,{passes,from:0,count:2},signal,decode)
}

test('archive GPU coverage as unsigned bytes with original time and no unrequested color',async()=>{
  const archive=gpuJob(2)
  const signal=new AbortController().signal
  const files=unzipSync(await archive(['alpha'],signal,async()=>Buffer.from([0,64,128,255])))
  assert.deepEqual(Object.keys(files),['alpha/0.u8','alpha/1.u8','layers.json'])
  assert.deepEqual(Array.from(files['alpha/0.u8']),[0,64,128,255])
  const data=JSON.parse(Buffer.from(files['layers.json']).toString())
  assert.deepEqual(data.files.map(item=>item.sourceFrame),[30,31])
  assert.equal(data.files[0].source,'beauty.a')
  await assert.rejects(archive(['alpha','alpha'],signal),/completed/)
  await assert.rejects(archive(['ao'],signal),/completed/)
})

test('refuse a timed-out or oversized ZIP without returning a partial buffer',async()=>{
  const archive=gpuJob(4096)
  const timeout=AbortSignal.abort(new DOMException('Timed out','TimeoutError'))
  await assert.rejects(archive(['alpha'],timeout),{name:'TimeoutError'})
  const alpha=Buffer.alloc(4096*4096)
  await assert.rejects(archive(['alpha'],new AbortController().signal,async()=>alpha),/30 MiB/)
})
