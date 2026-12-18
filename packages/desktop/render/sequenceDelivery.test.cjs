const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const {join}=require('node:path')
const {tmpdir}=require('node:os')
const {Zip,ZipPassThrough,unzipSync}=require('fflate')
const {rangeOf,writeSequenceFolder}=require('./sequenceDelivery.cjs')
const frameName=i=>'frame_'+String(i).padStart(6,'0')+'.png'

test('include the last selected frame but reject overflow and fractions',()=>{
  assert.deepEqual(rangeOf(192,{from:48,count:72}),{from:48,count:72})
  for(const r of [{from:-1},{count:193},{count:0},{from:1.5,count:1}]) assert.throws(()=>rangeOf(192,r))
})

test('stage a partial sequence, preserve existing directories and remove failed work',async t=>{
  const dir=await fs.mkdtemp(join(tmpdir(),'sequence-test-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const target=join(dir,'frames')
  const file=join(dir,'input')
  await fs.writeFile(file,'PNG')
  const controller=new AbortController()
  const save=frame=>writeSequenceFolder(target,{frame,frameCount:2},frameName,controller.signal)
  await assert.rejects(save(i=>i?join(dir,'missing'):file))
  assert.deepEqual(await fs.readdir(dir),['input'])
  await save(()=>file)
  assert.deepEqual((await fs.readdir(target)).sort(),[frameName(0),frameName(1)])
  await assert.rejects(save(()=>file),/exists/)
  await assert.rejects(writeSequenceFolder(join(dir,'cancel'),{frameCount:2,frame(){controller.abort();return file}},frameName,controller.signal))
  assert.deepEqual((await fs.readdir(dir)).sort(),['frames','input'])
})

/** Bind the desktop file picker to the current test's temporary destination. */
function transferFor(t,dialog) {
  const id=require.resolve('electron'),key=require.resolve('./transfer.cjs')
  const old=require.cache[id],previous=require.cache[key]
  require.cache[id]={exports:{dialog},loaded:true}
  delete require.cache[key]
  t.after(()=>{
    if(old)require.cache[id]=old;else delete require.cache[id]
    if(previous)require.cache[key]=previous;else delete require.cache[key]
  })
  return require(key)
}

test('output and composition retain selected PNG bytes in folder and ZIP without an encoder',async t=>{
  const dir=await fs.mkdtemp(join(tmpdir(),'sequence-save-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const archive=join(dir,'delivery.zip')
  const dialog={showSaveDialog:async()=>({filePath:archive}),showOpenDialog:async()=>({filePaths:[dir]})}
  const {exportOutput,beginCompositeDelivery}=transferFor(t,dialog)
  const vendor={frameName,Zip,ZipPassThrough,checkPNG(){}}
  const signal=new AbortController().signal
  const jobs={artifact:async(_,i)=>join(dir,frameName(i))}
  const job={state:{id:'test',frameCount:4,settings:{width:33,height:33},fps:24}}
  for(let i=0;i<4;i++) await fs.writeFile(join(dir,frameName(i)),Buffer.from([i]))
  await exportOutput(null,vendor,null,jobs,job,'sequence',0,signal,{from:1,count:2})
  const entries=unzipSync(await fs.readFile(archive))
  assert.deepEqual(Object.keys(entries),[frameName(0),frameName(1)])
  assert.equal(entries[frameName(0)][0],1)
  assert.equal(entries[frameName(1)][0],2)
  const session=await beginCompositeDelivery(null,vendor,null,{format:'folder',frameCount:2,fps:24,width:33,height:33,name:'Test'},signal)
  try {
    await session.put(0,Buffer.from([3]))
    await assert.rejects(session.finish(),/missing/)
    await session.put(1,Buffer.from([4]))
    await session.finish()
    assert.equal((await fs.readFile(join(dir,'Test',frameName(1))))[0],4)
  }finally{await session.dispose()}
})

test('discard a partially copied folder on disk-full without touching an existing delivery',async t=>{
  const dir=await fs.mkdtemp(join(tmpdir(),'sequence-space-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const saved=join(dir,'saved.png')
  await fs.writeFile(saved,'original')
  const copy=fs.copyFile
  const key=require.resolve('./sequenceDelivery.cjs'),original=require.cache[key]
  const mock=t.mock.method(fs,'copyFile',async (from,to)=>{
    await copy(from,to)
    if(to.endsWith(frameName(1)))throw Object.assign(new Error('Disk full'),{code:'ENOSPC'})
  })
  // Limit the injected filesystem error to this copy of the module.
  delete require.cache[key]
  const isolated=require(key)
  require.cache[key]=original
  mock.mock.restore()
  await assert.rejects(isolated.writeSequenceFolder(join(dir,'frames'),{frameCount:2,frame:()=>saved},
    frameName,new AbortController().signal),{code:'ENOSPC'})
  assert.deepEqual(await fs.readdir(dir),['saved.png'])
  assert.equal(await fs.readFile(saved,'utf8'),'original')
})

test('preserve 192 and 72 actual transparent PNGs including camera cuts in folder and ZIP',
  {skip:!process.env.CHORONO_TEST_VIDEO,timeout:60000},async t=>{
    const {execFileSync}=require('node:child_process')
    const {nativeTool}=require('./toolPaths.cjs')
    const binary=nativeTool(require('node:path').resolve(process.env.CHORONO_TEST_VIDEO),'ffmpeg')
    const dir=await fs.mkdtemp(join(tmpdir(),'sequence-actual-'))
    t.after(()=>fs.rm(dir,{recursive:true,force:true}))
    // Generate RGBA sources only. Neither the archive nor folder writer has a runtime.
    const rgba=Buffer.alloc(192*32*32*4)
    for(let i=0;i<192;i++)for(let x=0;x<1024;x++) {
      const p=4*(i*1024+x)
      rgba[p]=i
      rgba[p+1]=i<44?50:i<160?100:150
      rgba[p+3]=x%32===0?0:x%32===1?128:255
    }
    execFileSync(binary,['-v','error','-f','rawvideo','-pixel_format','rgba','-video_size','32x32','-i','pipe:0',
      '-start_number','0',join(dir,'frame_%06d.png')],{input:rgba})
    const jobs={artifact:async(_,i)=>join(dir,frameName(i))}
    const job={state:{id:'test',frameCount:192,settings:{width:32,height:32},fps:24}}
    const vendor={frameName,Zip,ZipPassThrough}
    const signal=new AbortController().signal
    const dialog={}
    const {exportOutput}=transferFor(t,dialog)
    for(const [from,count] of [[0,192],[48,72]]) {
      const name='frames-'+count,archive=join(dir,name+'.zip')
      dialog.showSaveDialog=async()=>({filePath:archive})
      dialog.showOpenDialog=async()=>({filePaths:[dir]})
      for(const format of ['folder','sequence'])await exportOutput(null,vendor,null,jobs,job,format,0,signal,{from,count,name})
      const files=unzipSync(await fs.readFile(archive))
      assert.equal(Object.keys(files).length,count)
      assert.deepEqual((await fs.readdir(join(dir,name))).sort(),Object.keys(files))
      for(let i=0;i<count;i++){
        const source=await fs.readFile(join(dir,frameName(from+i)))
        assert.deepEqual(Buffer.from(files[frameName(i)]),source)
        assert.deepEqual(await fs.readFile(join(dir,name,frameName(i))),source)
      }
      const decoded=execFileSync(binary,['-v','error','-i',join(dir,name,'frame_%06d.png'),'-pix_fmt','rgba','-f','rawvideo','-'])
      assert.ok(decoded.equals(rgba.subarray(from*4096,(from+count)*4096)))
    }
  })

test('original layer files preserve float coverage, source frames and both camera cuts atomically',async t=>{
  const dir=await fs.mkdtemp(join(tmpdir(),'layer-cuts-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const {exportOutput}=transferFor(t,{showOpenDialog:async()=>({filePaths:[dir]})})
  const {modelRenderShotSample}=await import('../../../src/lib/model3d/render/modelRenderSequence.ts')
  const vendor={modelRenderShotSample,frameName:(i,ext)=>String(i)+'.'+ext}
  const raw=Buffer.alloc(16)
  raw.writeFloatLE(.375,12)
  await fs.writeFile(join(dir,'raw'),raw)
  await fs.writeFile(join(dir,'png'),Buffer.from('original'))
  const job={state:{id:'cuts',state:'completed',fps:24,frameCount:192,
    settings:{width:1,height:1,device:'cpu'},passes:['beauty','alpha'],
    frames:Array(192).fill({raw:{}}),sourceHashes:Array(192).fill('source'),
    shots:[{cameraId:'a',firstFrame:0,frameCount:44},{cameraId:'b',firstFrame:20,frameCount:116},
      {cameraId:'c',firstFrame:160,frameCount:32}]}}
  const jobs={vendor,artifact:async(_,i,float)=>join(dir,float?'raw':'png')}
  const controller=new AbortController()
  const save=(name,from)=>exportOutput(null,vendor,null,jobs,job,'layers',0,controller.signal,
    {from,count:2,name,passes:['beauty','alpha']})
  for(const [from,cameras,frames] of [[43,['a','b'],[43,20]],[159,['b','c'],[135,160]]]){
    const name='Cut'+from
    await save(name,from)
    const {files}=JSON.parse(await fs.readFile(join(dir,name,'layers.json'),'utf8'))
    assert.equal(files.length,4)
    for(const pass of ['beauty','alpha']){
      const rows=files.filter(row=>row.pass===pass)
      assert.deepEqual(rows.map(row=>row.cameraId),cameras)
      assert.deepEqual(rows.map(row=>row.sourceFrame),frames)
      for(const row of rows) {
        const bytes=await fs.readFile(join(dir,name,row.path))
        if(pass==='beauty')assert.equal(bytes.toString(),'original')
        else assert.equal(bytes.readFloatLE(),.375)
      }
    }
    await assert.rejects(save(name,from),/exists/)
  }
  job.state.frames[44]=undefined
  await assert.rejects(save('Incomplete',43),/Missing rendered frame/)
  controller.abort()
  await assert.rejects(save('Cancelled',159),{name:'AbortError'})
  assert.deepEqual((await fs.readdir(dir)).sort(),['Cut159','Cut43','png','raw'])
})
