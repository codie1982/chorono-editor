import {execFileSync} from 'node:child_process'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {basename,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {chooseCommand,openExportFormat,saveProject} from '../../packages/desktop/smoke.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

/** Check the real composited raster at the first frame of each shot and
 * on both sides of the two cuts. Exact frame time follows the source clock. */
export async function inspectAda(helpers,phase) {
  const {call,dir,evidence}=helpers
  const frames=phase==='sample'?[0,1,2]:[0,43,44,159,160,191]
  const hashes={}
  for(const i of frames) {
    const result=await call('render_preview',{timeMs:i*1000/24,width:1280,timelineIds:['ada_timeline']})
    const bytes=Buffer.from(result.data,'base64')
    assert.equal(result.mimeType,'image/png')
    await writeFile(join(dir,'preview-'+i+'.png'),bytes)
    hashes[i]=createHash('sha256').update(bytes).digest('hex')
    console.log('preview',i,bytes.length)
  }
  // Full snapshots in MCP are limited to 32 MiB. Raster operations do not
  // transfer the document, so test them independently of that boundary.
  const validation=await call('validate_scene').catch(async error=>{
    if((await stat(join(dir,'Ada-D3.chorono.json'))).size<=32*1024**2 ||
      !error.message.includes('JSON size limit exceeded'))throw error
    return {limited:true,reason:error.message}
  })
  await evidence('preview',{hashes,validation})
  if(!validation.limited)assert.deepEqual(validation.errors.map(issue=>issue.code),['UNSUPPORTED_3D'])
  // Full portable media can exceed the broker's snapshot budget. Verify the
  // bytes actually saved on disk instead of reflecting them over stdio.
  const saved=JSON.parse(await readFile(join(dir,'Ada-D3.chorono.json'),'utf8'))
  await evidence('portable',verifyPortable(saved,phase==='sample'?3:192))
}

/** Reopen the portable project through the public menu. The editor resolves
 * large embedded media locally without sending the file to the MCP broker. */
export async function openAda(page,source) {
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),chooseCommand(page,'File','Open Scene JSON…')])
  const replace=prompt=>prompt.type()==='confirm'&&prompt.message().startsWith('Replace the current workspace?')
    ?prompt.accept():prompt.dismiss()
  page.on('dialog',replace)
  try{
    await picker.setFiles(source)
    await page.getByText('Loaded scene from '+basename(source),{exact:true}).waitFor({timeout:60000})
  }finally{page.off('dialog',replace)}
}

/** Exercise the real File → Export surface and save Electron's download.
 * ffprobe only reads the finished file. No external encoder is invoked. */
export async function exportMovie({ctx:{application,page},dir,evidence}) {
  const dialog=await openExportFormat(page,'Render')
  await dialog.getByText(/Chorono Render · Integrated .*FFmpeg/).waitFor()
  await dialog.getByLabel('Render timeline').selectOption('ada_timeline')
  await dialog.getByRole('combobox',{name:'Delivery format',exact:true}).selectOption('mp4')
  await dialog.getByLabel('Video codec').selectOption('h264')
  await dialog.getByLabel('Video quality').selectOption('high')
  await dialog.getByLabel('Include audio').check()
  await dialog.getByLabel('Audio sample rate').selectOption('48000')
  await dialog.getByText(/192 PNG frames/).waitFor()
  const button=dialog.getByRole('button',{name:'Render MP4',exact:true})
  await button.scrollIntoViewIfNeeded()
  await page.screenshot({path:join(dir,'settings.png')})
  const file=join(dir,'Ada-Gece-Lambasi-D3.mp4')
  await application.evaluate(({BrowserWindow},path)=>{
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_e,item)=>item.setSavePath(path))
  },file)
  await button.click()
  for(let n=0;n<360;n++){
    if(!await dialog.isVisible())break
    const details=dialog.getByText('Render details',{exact:true})
    if(await details.isVisible())throw Error(await dialog.locator('details').textContent())
    if(n%5===0)console.log('video',await dialog.getByRole('progressbar').getAttribute('aria-valuenow',{timeout:500}).catch(()=>'-'))
    await delay(1000)
  }
  assert.ok(!await dialog.isVisible(),'Export did not complete')
  for(let n=0;n<100;n++){
    if(await stat(file).then(s=>s.size>32,()=>false))break
    await delay(200)
  }
  await verifyMovie(file,evidence)
}

/** Check decoded video frames, audio layout and track durations separately. */
async function verifyMovie(file,evidence) {
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',file]))
  const [picture,sound]=streams
  assert.equal(streams.length,2)
  assert.deepEqual([picture.codec_name,picture.width,picture.height,picture.r_frame_rate,picture.nb_read_frames],
    ['h264',1280,720,'24/1','192'])
  assert.deepEqual([sound.codec_name,sound.sample_rate,sound.channels],['aac','48000',2])
  for(const track of streams)assert.equal(+track.duration,8)
  await evidence('movie',{video:picture.codec_name,frames:+picture.nb_read_frames,duration:+picture.duration,
    audio:sound.codec_name,channels:sound.channels,samplesPerChannel:+sound.sample_rate*sound.duration,bytes:(await stat(file)).size})
}

/** Hash the portable media, rig and animation independently. Walk the complete
 * frame manifest in order to catch holes, stale masks or missing PNG payloads. */
function verifyPortable(scene,expected) {
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
  const digest=value=>hash(JSON.stringify(value))
  const ada=scene.layers.find(layer=>layer.id==='ada').model3d
  const box=ada.boxView
  assert.equal(box.kind,'sequence')
  assert.equal(box.assetId,box.mask.assetId)
  assert.equal(box.mask.pass,'alpha')
  const asset=scene.assets.find(a=>a.id===box.assetId)
  const {entries,passes,frameCount,fps}=asset.metadata.modelSequence
  assert.deepEqual([frameCount,entries.length,fps,passes],[expected,expected,24,['beauty','alpha']])
  const bytes=Buffer.from(asset.url.split(',')[1],'base64')
  let offset=0
  for(const entry of entries){
    assert.equal(entry.offset,offset)
    const frame=bytes.subarray(offset,offset+entry.length)
    assert.equal(hash(frame),entry.sha256)
    assert.deepEqual([frame.readUInt32BE(16),frame.readUInt32BE(20)],[1280,720])
    offset+=entry.length
  }
  assert.equal(offset,bytes.length)
  const media=Object.fromEntries(scene.assets.map(a=>[a.id,hash(a.url)]))
  assert.equal(ada.content.instances.primary.native.channels.length,27)
  assert.equal(scene.timelines.find(t=>t.id==='ada_timeline').tracks.length,12)
  return {media,frames:entries.length,box:digest(box),motion:digest(ada.content.instances.primary.native),
    tracks:digest(scene.timelines),manifest:digest(asset.metadata.modelSequence)}
}

/** Save again in a clean editor and compare authored content, independent of
 * workspace/session identifiers. The caller owns both files in a fresh folder. */
export async function verifyReopen({application,page},source,dir,evidence) {
  const before=verifyPortable(JSON.parse(await readFile(source,'utf8')),192)
  const after=verifyPortable(await saveProject(application,page,join(dir,'Ada-D3.chorono.json')),192)
  await evidence('reopen',after)
  assert.deepEqual(after,before)
}

/** Deliver the same eight seconds through the read-only MCP operation.
 * The broker's temporary export belongs to this isolated test profile. */
export async function mcpMovie(call,dir,evidence) {
  const result=await call('render_2d',{intent:'video',timelineIds:['ada_timeline'],fps:24,startTimeMs:0,endTimeMs:8000,
    includeAudio:true,sampleRate:48000,container:'mp4',codec:'h264',quality:'high',name:'Ada-D3-MCP'})
  assert.equal(result.frameCount,192)
  assert.equal(result.codec,'h264')
  assert.equal(result.audio.frames,384000)
  const file=join(dir,'Ada-D3-MCP.mp4')
  await writeFile(file,await readFile(result.path),{flag:'wx'})
  await verifyMovie(file,evidence)
}
