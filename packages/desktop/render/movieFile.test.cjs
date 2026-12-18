const test=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {join,resolve}=require('node:path')
const {tmpdir}=require('node:os')
const {mkdtemp,rm,writeFile,readFile,readdir}=require('node:fs/promises')
const {nativeTool}=require('./toolPaths.cjs')
const {beginMovieFile,validateFile}=require('./movieFile.cjs')
const runtime=resolve(process.env.CHORONO_TEST_VIDEO||'.')
const vendor={frameName:i=>'frame_'+String(i).padStart(6,'0')+'.png',checkPNG(b,w,h){
  assert.equal(b.readUInt32BE(16),w)
  assert.equal(b.readUInt32BE(20),h)
}}
const request={version:2,method:'direct',destination:'exports',format:'mp4',width:64,height:64,
  fps:4,startTimeMs:500,durationMs:1000,frameCount:4,sourceKey:'a'.repeat(64)}

test('refuse unsupported file settings before a picker or process starts',()=>{
  for(const change of [{method:'fast'},{destination:'/tmp'},{width:33},{startTimeMs:-1},{durationMs:1201,frameCount:6},
    {sampleRate:24000},{repairFrom:0},{fps:NaN},{frameCount:18001}]){
    assert.throws(()=>validateFile({...request,...change}))
  }
})

test('direct RGBA and recovered PNG files preserve order, cancellation and previous output',
  {skip:!process.env.CHORONO_TEST_VIDEO,timeout:90000},async t=>{
    const profile=await mkdtemp(join(tmpdir(),'file-movie-'))
    t.after(()=>rm(profile,{recursive:true,force:true}))
    const pick=async()=>join(profile,'prior.mp4')
    await writeFile(await pick(),'prior')
    const ffmpeg=(...args)=>execFileSync(nativeTool(runtime,'ffmpeg'),['-v','error',...args])
    const start=async (options,controller=new AbortController())=>{
      const session=await beginMovieFile({vendor,runtime,profile,pick},{...request,...options},controller.signal)
      t.after(()=>session.dispose())
      return session
    }
    const frames=[0,80,165,255].map(level=>{
      const bytes=Buffer.alloc(64*64*4,level)
      for(let i=3;i<bytes.length;i+=4)bytes[i]=255
      return bytes
    })
    const stop=new AbortController()
    const partial=await start({destination:'picker'},stop)
    await assert.rejects(partial.put(0,frames[0],0),/time/)
    await assert.rejects(partial.put(0,Buffer.alloc(9),500),/RGBA/)
    await partial.put(0,frames[0],500)
    await assert.rejects(partial.put(0,frames[0],500),/index/)
    await assert.rejects(partial.finish(),/Incomplete/)
    stop.abort()
    await partial.dispose()
    assert.equal(String(await readFile(await pick())),'prior')
    for(const method of ['direct','saved']){
      const job=await start({method})
      for(const [i,bytes] of frames.entries()){
        const png=method==='saved'?execFileSync(nativeTool(runtime,'ffmpeg'),['-v','error','-f','rawvideo',
          '-pixel_format','rgba','-video_size','64x64','-i','-','-c:v','png','-f','image2pipe','-'],{input:bytes}):bytes
        await job.put(i,png,500+i*250)
      }
      const result=await job.finish()
      await job.dispose()
      assert.equal(result.frameCount,4)
      const decoded=ffmpeg('-i',result.path,'-pix_fmt','gray','-f','rawvideo','-')
      assert.equal(decoded.length,4*4096)
      for(let i=0;i<4;i++)assert.ok(Math.abs(decoded[i*4096]-frames[i][0])<5)
      if(method==='direct')assert.equal((await readdir(profile)).includes('movie-frames'),false)
    }
    const repeat=await start({method:'saved',codec:'hevc',format:'mov'})
    assert.equal(repeat.info.resume,4)
    assert.equal((await repeat.finish()).codec,'hevc')
  })
