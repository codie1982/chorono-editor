import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {beginFolder} from '../../packages/desktop/document-smoke.mjs'
import {exerciseDesktopMCP} from '../../packages/desktop/mcp-smoke.mjs'
import {openGraphicsCanvas,saveProject,smoke} from '../../packages/desktop/smoke.mjs'

// Invoke with <new evidence directory> <portable scene> <phase>.
// prepare → sample (three-frame proof) → film → export / verify (reopen).
// Only the isolated local editor renders and encodes. The input stays intact.
const [, , destination, fixture, phase='prepare']=process.argv
assert.ok(destination&&fixture,'Provide an unused output folder and the local Ada scene.')
const dir=resolve(destination)
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const input=digest(await readFile(fixture))
await mkdir(dir,{recursive:false})

/** Keep evidence and portable scenes outside the disposable profile. Never
 * include the MCP session, request authorization or asset payloads in logs. */
async function evidence(name,value) {
  console.log(name,JSON.stringify(value))
  await writeFile(join(dir,name+'.json'),JSON.stringify(value,null,2),{flag:'wx'})
}

/** Wait for a real desktop job. Photo and sequence jobs have the same
 * ownership rules, only a single still is returned directly as a PNG. */
async function render(call,options,name) {
  const start=Date.now()
  const check=await call('start_model3d_render',{...options,checkOnly:true})
  assert.equal(check.shaderReport.effective.shader,'toon')
  let job=await call('start_model3d_render',{...options,name})
  let progress=-1
  while(job.state==='rendering'&&Date.now()-start<75*60*1000){
    await delay(job.frameCount>1?1500:300)
    job=await call('get_model3d_render_job',{jobId:job.jobId})
    const next=job.phase==='preparing'?-job.prepared:job.completed
    if(progress!==next){
      progress=next
      console.log(name,job.phase,Math.abs(progress),'/',job.frameCount,Math.round((Date.now()-start)/1000),'s')
    }
  }
  assert.equal(job.state,'complete',job.error)
  assert.equal(job.completed,job.frameCount)
  if(job.path)await copyFile(job.path,join(dir,name+'.png'))
  await evidence(name,{frameCount:job.frameCount,shots:job.shots,cameraId:job.cameraId,
    passes:job.passes,sha256:job.sha256,elapsedMs:Date.now()-start,settings:options.settings})
  return job
}

/** Use the original GLB bitmap as a graph input. Apply a cool night tint
 * without rewriting any texels in the source and test it independently of
 * the later two-band override. The source has one imported material slot. */
async function prepare({call,write,read,ada,options}) {
  const owner={ownerId:ada.id,instanceId:'primary'}
  const {assetRevision,slots}=await call('get_model3d_material',owner)
  assert.equal(slots.length,1)
  const {nodeId,slotId,materialId}=slots[0]
  const address={...owner,nodeId,slotId}
  const slot=()=>call('get_model3d_material',address)
  const edit=edit=>write('edit_model3d_material',{...address,materialId,assetRevision,edit})
  const original=await slot()
  assert.equal(original.graph.nodes.length,0)
  const still={...options,cameraId:ada.model3d.sceneObjects.activeCameraId,timeMs:500}
  const first=await render(call,still,'original')
  const nodes=[{kind:'bitmap',id:'ada_albedo',image:original.surface.map},
    {kind:'color',id:'ada_moonlight',color:'#42458a'},
    {kind:'mix',id:'ada_twilight',factor:0.065}]
  for(const node of nodes)await edit({kind:'addNode',node})
  for(const [from,to,port] of [['ada_albedo','ada_twilight','image1'],['ada_moonlight','ada_twilight','color2'],
    ['ada_twilight','output','map']])await edit({kind:'connect',from:{node:from,port:port==='color2'?'color':'image'},to:{node:to,port}})
  const texture=await render(call,still,'texture')
  assert.notEqual(first.sha256,texture.sha256)
  await write('undo')
  assert.equal((await slot()).graph.links.length,2)
  await write('redo')
  assert.equal((await slot()).graph.links.length,3)
  await edit({kind:'cartoonFilm'})
  await edit({kind:'surface',toon:{light:'#a6a6a6',shadow:'#504961',outline:1.25}})
  const final=await slot()
  assert.equal(final.surface.toon.family,'celToon')
  assert.equal(final.surface.map,original.surface.map)
  const cel=await render(call,still,'toon')
  assert.notEqual(texture.sha256,cel.sha256)
  const {revision,scene}=await read()
  const saved=await call('save_project',{name:'Ada-D3-Source',expectedRevision:revision})
  await copyFile(saved.path,join(dir,'Ada-D3-Source.chorono.json'))
  assert.deepEqual(scene.layers.find(l=>l.id===ada.id).model3d.content.instances.primary.native,
    ada.model3d.content.instances.primary.native)
  await evidence('material',{revision,assetRevision,nodeId,slotId,materialId,graph:final.graph,toon:final.surface.toon})
}

/** Pair with a temporary, independently launched desktop. No manual scene,
 * commercial generation service or original input is ever modified. */
await smoke(async ctx=>{
  const {profile,page,port}=ctx
  // Only this disposable, freshly launched smoke window may discard its
  // recovery draft on exit. The fixture and saved results live outside it.
  await ctx.application.evaluate(({BrowserWindow})=>{
    BrowserWindow.getAllWindows()[0].webContents.on('will-prevent-unload',event=>event.preventDefault())
  })
  await beginFolder(ctx,'Ada D3')
  await openGraphicsCanvas(page)
  if(phase==='verify'||phase==='preview'){
    const {openAda,verifyReopen,inspectAda,mcpMovie}=await import('./v063-ada-output.mjs')
    return exerciseDesktopMCP(page,profile,dir,port,async call=>{
      const initial=await call('get_scene')
      assert.equal(initial.scene.layers.length,0)
      await openAda(page,resolve(fixture))
      if(phase==='verify')await verifyReopen(ctx,fixture,dir,evidence)
      else await copyFile(fixture,join(dir,'Ada-D3.chorono.json'))
      await inspectAda({call,dir,evidence},phase)
      await mcpMovie(call,dir,evidence)
    })
  }
  if(phase==='export'){
    const {openAda,exportMovie}=await import('./v063-ada-output.mjs')
    await openAda(page,resolve(fixture))
    return exportMovie({ctx,dir,evidence})
  }
  await exerciseDesktopMCP(page,profile,dir,port,async call=>{
    const read=()=>call('get_scene')
    const write=async(name,args={})=>{
      console.log('command',name,args.edit?.kind??'')
      const {revision,readToken}=await read()
      return call(name,{...args,expectedRevision:revision,readToken})
    }
    const projects=join(profile,'mcp','projects')
    await mkdir(projects,{recursive:true})
    await copyFile(fixture,join(projects,'Ada-Input.chorono.json'))
    await write('load_project',{name:'Ada-Input'})
    const {revision,scene}=await read()
    const ada=scene.layers.find(l=>l.type==='model3d')
    const native=ada.model3d.content.instances.primary.native
    assert.equal(native.channels.length,27)
    assert.equal(native.outMs,8000)
    assert.deepEqual(scene.layers.map(l=>l.type),['video','model3d','frameSequence','audio'])
    const {width,height,frameRate,durationMs}=scene.composition
    assert.deepEqual([width,height,frameRate,durationMs],[1280,720,24,8000])
    await evidence('input',{input,revision,clip:native.clipId,channels:native.channels.length,composition:scene.composition})
    const options={layerId:ada.id,background:'transparent',target:{mode:'only',instanceId:'primary'},
      settings:{...ada.model3d.render,width,height,format:'png',device:'cpu',shader:'toon',samples:8},
      passes:['beauty','alpha']}
    const helpers={call,write,read,ada,options,ctx,dir,evidence,render}
    if(phase==='planes')await (await import('./v063-ada-planes.mjs')).inspectPlanes(helpers)
    else if(phase==='prepare')await prepare(helpers)
    else if(phase==='film'||phase==='sample') {
      const owner={ownerId:ada.id,instanceId:'primary'}
      const {assetRevision,slots:[{nodeId,slotId,materialId}]}=await call('get_model3d_material',owner)
      const toon={threshold:0.20,light:'#a6a6a6',shadow:'#746786',outline:0.45,ink:'#392237'}
      await write('edit_model3d_material',{...owner,nodeId,slotId,materialId,assetRevision,edit:{kind:'surface',toon}})
      const authored=await read()
      const savedSource=await call('save_project',{name:'Ada-Source',expectedRevision:authored.revision})
      await copyFile(savedSource.path,join(dir,'Ada-Source.chorono.json'))
      const cameraId=ada.model3d.sceneObjects.activeCameraId
      // The forest and firefly already share the authored zooms and cuts.
      // Keep a single projection for all three ranges to avoid doubling them.
      const shots=[[0,44],[44,160],[160,191]].map(([firstFrame,lastFrame])=>({cameraId,firstFrame,lastFrame}))
      const range=phase==='film'?{shots}:{frameCount:3,cameraId,timeMs:0}
      const job=await render(call,{...options,...range,fps:24},'sequence')
      if(phase==='film')assert.deepEqual(job.shots.map(s=>s.frameCount),[44,116,32])
      const result=await write('apply_model3d_render',{operation:'use_sequence',maskPass:'alpha',jobId:job.jobId})
      assert.equal(result.frameCount,job.frameCount)
      const saved=await saveProject(ctx.application,page,join(dir,'Ada-D3.chorono.json'))
      const sequence=saved.assets.find(a=>a.type==='modelRenderSequence')
      assert.equal(sequence.metadata.modelSequence.entries.length,job.frameCount)
      await evidence('sequence-check',{frames:job.frameCount,bytes:sequence.metadata.filesize,
        alpha:sequence.metadata.modelSequence.passes,revision:result.revision})
      await (await import('./v063-ada-output.mjs')).inspectAda(helpers,phase)
    }else throw Error('Unknown phase')
  })
})
assert.equal(digest(await readFile(fixture)),input)
console.log('Ada',phase,'passed')
