import { waveform } from './testWaveform.mjs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { smoke, openGraphicsCanvas } from '../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'

const dir = resolve(process.argv[2]??'build/c234')
const fixture = process.argv[3]
await mkdir(dir,{recursive:true})
const action = (name,args)=>({name,arguments:args})

/** Use the editor's renderer, history and portable storage. A proposal must
 * return pixels without consuming an undo step or changing the draft. */
async function images(call,write,read) {
  const opened = await write('run_script',{code:'scene.image.open({width:32,height:32,name:"Paint"})'})
  const layerId = opened.layers[0].id, draftId = opened.draftId
  const edit = (draftRevision,edit,previewOnly=false)=>write('edit_image_document',{draftId,draftRevision,edit,previewOnly})
  const selection = {lasso:[{x:4,y:4},{x:12,y:4},{x:12,y:12},{x:4,y:12}]}
  await edit(0,{kind:'fill',layerId,color:'#ff0000',selection})
  const copy = {kind:'movePixels',layerId,copy:true,selection:{seed:{x:6,y:6},tolerance:0},delta:{x:22,y:0}}
  const preview = await edit(1,copy,true)
  assert.equal(preview.draftRevision,1)
  await edit(1,copy)
  const after = await call('get_image_document',{draftId,preview:true})
  assert.equal(after.pngBase64,preview.pngBase64)
  await writeFile(join(dir,'selection.png'),Buffer.from(after.pngBase64,'base64'))
  await edit(2,{kind:'transformPixels',layerId,selection,degrees:45,scaleX:.75,scaleY:1})
  const pixels = async ()=>(await call('get_image_document',{draftId,preview:true})).pngBase64
  const transformed = await pixels()
  assert.notEqual(transformed,after.pngBase64)
  await edit(3,{kind:'undo'})
  assert.equal(await pixels(),after.pngBase64)
  await edit(4,{kind:'redo'})
  assert.equal(await pixels(),transformed)
  await edit(5,{kind:'undo'})
  const a = await write('apply_image_document',{draftId,draftRevision:6,mode:'saveAs',addLayer:true})
  const open = async assetId=>{
    const {draftId,draftRevision} = await write('open_image_document',{assetId})
    return {draftId,draftRevision}
  }
  const b = await write('apply_image_document',{...await open(a.assetId),mode:'save',name:'Shared',addLayer:true})
  assert.equal(b.assetId,a.assetId)
  const c = await write('apply_image_document',{...await open(a.assetId),mode:'saveAs',name:'Copy',targetLayerId:b.layerId})
  assert.notEqual(c.assetId,a.assetId)
  const sprite = await open(a.assetId)
  await write('edit_image_document',{...sprite,edit:{kind:'addFrame'}})
  await assert.rejects(write('apply_image_document',{...sprite,draftRevision:1,mode:'save'}),/format/)
  const sheet = await write('apply_image_document',{...sprite,draftRevision:1,mode:'saveAs',addLayer:true})
  await call('save_project',{name:'ImageTest'})
  await write('load_project',{name:'ImageTest'})
  const {scene} = await read()
  assert.equal(scene.layers.find(l=>l.id===a.layerId).image.assetId,a.assetId)
  assert.equal(scene.layers.find(l=>l.id===b.layerId).image.assetId,c.assetId)
  assert.equal(scene.layers.find(l=>l.id===sheet.layerId).frameSequence.assetId,sheet.assetId)
  const reopened = await open(a.assetId)
  assert.equal((await call('get_image_document',{draftId:reopened.draftId,preview:true})).pngBase64,after.pngBase64)
  await write('discard_image_document',reopened)
  console.log('C2 reopened shared and independent image, layered sprite and clipped copy')
}

/** Render a frozen shot with three profiles. Preserve the input project by
 * loading a private copy and keep only PNGs and compact diagnostic values. */
async function character(call,write,read,profile) {
  const projects = join(profile,'mcp','projects')
  await mkdir(projects,{recursive:true})
  const local = join(projects,'Ada-Test.chorono.json')
  const portrait = process.argv.includes('--portrait')
  if (portrait) {
    // Reframe the orthographic Ada test shot around the head at 500 ms.
    // Never write these camera coordinates back into the supplied project.
    const copy = JSON.parse(await readFile(fixture,'utf8'))
    const objects = copy.layers.find(l=>l.type==='model3d').model3d.sceneObjects
    const camera = objects.objects.find(o=>o.id===objects.activeCameraId)
    assert.equal(camera.id,'ada_camera')
    assert.equal(camera.projection,'orthographic')
    for (const point of [camera.position,camera.target]) Object.assign(point,{x:-1.32,y:-.36})
    camera.orthoHeight = .9
    await writeFile(local,JSON.stringify(copy))
  } else await copyFile(fixture,local)
  await write('load_project',{name:'Ada-Test'})
  const ada = (await read()).scene.layers.find(l=>l.type==='model3d')
  const target = {ownerId:ada.id,instanceId:'primary'}
  const {assetRevision,slots} = await call('get_model3d_material',target)
  const {nodeId,slotId,materialId} = slots[0]
  const address = {...target,nodeId,slotId}
  const slot = ()=>call('get_model3d_material',address)
  const set = edit=>write('edit_model3d_material',{...address,materialId,assetRevision,edit})
  const first = await slot()
  console.log('C3',nodeId,slotId,materialId,first.surface.map)
  const settings = {...ada.model3d.render,width:640,height:360,format:'png',samples:8,device:'cpu',shader:'toon'}
  const render = async (name,shader='toon',hd=false)=>{
    const options = {layerId:ada.id,settings:{...settings,shader,...(hd?{width:1280,height:720,samples:16}:{})},cameraId:ada.model3d.sceneObjects.activeCameraId,timeMs:500,
      background:'transparent',passes:['beauty','alpha'],target:{mode:'only',instanceId:'primary'},name}
    const check = await call('start_model3d_render',{...options,checkOnly:true})
    assert.equal(check.shaderReport.effective.shader,shader)
    const started = await call('start_model3d_render',options)
    let job = started
    for(let i=0;i<500 && job.state==='rendering';i++){
      await delay(300)
      job = await call('get_model3d_render_job',{jobId:started.jobId})
    }
    assert.equal(job.state,'complete',job.error)
    await copyFile(job.path,join(dir,name+'.png'))
    console.log(name,job.cameraId,job.sha256)
    return job.sha256
  }
  if (first.surface.toon?.family==='unlit') await render('original-unlit')
  await set({kind:'surface',toon:{family:'softToon',outline:0}})
  const base = await render('soft')
  await set({kind:'cartoonFilm'})
  const cartoon = await slot()
  assert.equal(cartoon.surface.toon.threshold,.37)
  assert.equal(cartoon.surface.map,first.surface.map)
  const cel = await render('cel')
  if (portrait) {
    await set({kind:'surface',toon:{light:'#a6a6a6',shadow:'#504961',outline:1.25}})
    assert.notEqual(await render('balanced'),cel)
  }
  if (process.argv.includes('--hd')) await render('ada-film','toon',true)
  assert.notEqual(cel,base)
  await set({kind:'surface',toon:{outline:0}})
  assert.notEqual(await render('no-ink'),cel)
  await set({kind:'surface',toon:{family:'pbr'}})
  const back = await slot()
  assert.equal(back.surface.map,first.surface.map)
  assert.deepEqual(back.graph,first.graph)
  assert.notEqual(await render('pbr','pbr'),cel)
  await write('undo')
  assert.equal((await slot()).surface.toon.family,'celToon')
  // Generate a separate untextured diagnostic fixture from the portable
  // scene. Only this copy loses the map, so the source look remains intact.
  const saved = await call('save_project',{name:'ToonDiagnostic'})
  const copy = JSON.parse(await readFile(saved.path,'utf8'))
  const data = copy.layers.find(l=>l.id===ada.id).model3d.content.instances.primary
  const white = data.materials[materialId]
  assert.equal(white.toon.family,'celToon')
  Object.assign(white,{color:'#ffffff',map:-1,normalMap:-1,emissiveMap:-1})
  Object.assign(white.toon,{outline:0,shadow:'#000000',light:'#ffffff'})
  await writeFile(join(projects,'White.chorono.json'),JSON.stringify(copy))
  await write('load_project',{name:'White'})
  assert.equal((await slot()).surface.map,-1)
  const whiteBands = await render('white-bands')
  await set({kind:'surface',toon:{threshold:.75}})
  assert.notEqual(await render('white-shift'),whiteBands)
}

/** Check real PCM and state-machine ticks with the same desktop client. */
async function sound(call,write,read) {
  const timelineId = 'soundtrack'
  await write('update_composition',{frameRate:24,durationMs:6000})
  await write('create_timeline',{id:timelineId,durationMs:6000})
  const imported = await write('import_asset',{name:'tone.wav',mimeType:'audio/wav',data:waveform(),timelineId,startMs:0})
  const layerId = imported.addedLayerIds[0]
  await write('trim_audio_clip',{layerId,startMs:5500,endMs:6000})
  const silent = await write('normalize_audio_clip',{layerId})
  assert.equal(silent.normalization.sourcePeak,0)
  assert.ok(silent.normalization.warnings.length)
  await write('undo')
  if ((await read()).scene.layers.find(l=>l.id===layerId).startMs===5500) await write('undo')
  await write('trim_audio_clip',{layerId,startMs:2000,endMs:5000})
  const result = await write('normalize_audio_clip',{layerId,targetDbFS:-6})
  assert.ok(Math.abs(result.normalization.sourcePeak-.25)<.01)
  const actions = [action('set_audio_gain',{layerId,gainDb:-6}),action('set_audio_fades',{layerId,fadeInMs:100,fadeOutMs:100}),
    action('split_audio_clip',{layerId,timeMs:3500,rightLayerId:'part_b'})]
  await write('batch_actions',{actions})
  const range = {timelineIds:[timelineId],startMs:2000,durationMs:3000,sampleRate:48000}
  const preview = await call('render_audio_preview',{...range,name:'preview'})
  const wav = await call('export_audio',{...range,name:'mix'})
  assert.equal(wav.frames,144000)
  const bytes = await readFile(wav.path)
  assert.deepEqual(bytes,await readFile(preview.path))
  assert.equal(bytes.length,44+144000*4)
  assert.ok(bytes.subarray(44).some(byte=>byte!==0))
  await writeFile(join(dir,'mix.wav'),bytes)
  console.log('C4 WAV',wav.frames,wav.stats)
  await write('undo')
  assert.ok(!(await read()).scene.layers.some(l=>l.id==='part_b'))
  const smId = 'actor',states = ['idle','walk','run']
  await write('batch_actions',{actions:[
    ...states.map(id=>action('create_timeline',{id,durationMs:6000})),action('create_state_machine',{id:smId}),
    ...states.map(id=>action('create_state_machine_state',{smId,id,name:id,timelineId:id})),
    ...states.slice(1).map((to,i)=>action('create_state_machine_transition',{smId,from:states[i],to,event:'go'})),
  ]})
  await call('control_playback',{action:'pause',timelineIds:[]})
  for(const expected of states){
    if(expected!=='idle') await call('control_runtime',{machineId:smId,event:'go'})
    let actual
    for(let i=0;i<40 && actual!==expected;i++){
      await delay(100)
      actual = (await call('get_runtime')).stateMachines.find(s=>s.id===smId)?.stateId
    }
    assert.equal(actual,expected)
    console.log('C4 runtime',actual)
  }
  await call('control_runtime',{testMode:false})
  await write('undo')
  assert.ok(!(await read()).scene.stateMachines?.some(s=>s.id===smId))
}

/** Decode the editor's PNGs in Chromium. Verify selection coverage and the
 * response of the two-band face to the threshold without relying on file hashes.
 * These face rectangles are specific to the two Ada camera fixtures. */
async function verifyPixels(page,hasImage,hasCharacter) {
  const files = [...(hasImage?['selection']:[]),...(hasCharacter?['white-bands','white-shift']:[])]
  const pngs = {}
  for (const file of files) pngs[file] = await readFile(join(dir,file+'.png'),'base64')
  const portrait = process.argv.includes('--portrait')
  const measured = await page.evaluate(async ({pngs,portrait})=>{
    const frames = {}
    for (const [key,base64] of Object.entries(pngs)) {
      const blob = new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'})
      const image = await createImageBitmap(blob)
      const {width,height} = image
      const canvas = new OffscreenCanvas(width,height)
      const context = canvas.getContext('2d')
      context.drawImage(image,0,0)
      image.close()
      frames[key] = context.getImageData(0,0,width,height)
    }
    const result = {errors:0,red:0,changed:0,white:[0,0]}
    if (frames.selection) {
      const {data,width,height} = frames.selection
      if (width!==32 || height!==32) throw Error('Unexpected image document bounds')
      for (let y=0;y<32;y++) for (let x=0;x<32;x++) {
        const i = 4*(y*width+x)
        const fill = y>=4 && y<12 && ((x>=4 && x<12) || x>=26)
        if (data[i]===255) result.red++
        if (data[i]!==255*fill || data[i+1] || data[i+2] || data[i+3]!==255*fill) result.errors++
      }
    }
    if (frames['white-bands']) {
      const bands = [frames['white-bands'],frames['white-shift']]
      if (bands.some(f=>f.width!==640 || f.height!==360)) throw Error('Unexpected Ada shot bounds')
      const [a,b] = bands.map(frame=>frame.data)
      for (let i=3;i<a.length;i+=4) if (a[i]!==b[i]) result.errors++
      const [left,top,right,bottom] = portrait?[294,165,382,241]:[108,107,145,140]
      for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
        const i = 4*(y*640+x)
        if (a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2]) result.changed++
        for (const [k,f] of bands.entries()) {
          if (f.data[i]===255 && f.data[i+1]===255 && f.data[i+2]===255) result.white[k]++
        }
      }
    }
    return result
  },{pngs,portrait})
  console.log('Pixel comparison',measured)
  assert.equal(measured.errors,0)
  if (hasImage) assert.equal(measured.red,112)
  if (hasCharacter) assert.ok(measured.changed>0 && measured.white[0]>measured.white[1] && measured.white[1]>0)
}

await smoke(async ctx=>{
  const {page,profile,port} = ctx
  await beginFolder(ctx,'Image, material and audio acceptance')
  await openGraphicsCanvas(page)
  await exerciseDesktopMCP(page,profile,dir,port,async call=>{
    const read = ()=>call('get_scene')
    const write = async (name,args={})=>{
      const {revision,readToken} = await read()
      return call(name,{...args,expectedRevision:revision,readToken})
    }
    if (!process.argv.includes('--skip-image')) await images(call,write,read)
    if (fixture && !fixture.startsWith('--')) {
      await call('save_project',{name:'PreAda'})
      await character(call,write,read,profile)
      await write('load_project',{name:'PreAda'})
    }
    await sound(call,write,read)
    await verifyPixels(page,!process.argv.includes('--skip-image'),fixture && !fixture.startsWith('--'))
  })
})
console.log('C2–C4 desktop acceptance passed')
