import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {copyFile,readFile} from 'node:fs/promises'
import {expect} from 'playwright/test'
import {unzipSync} from 'fflate'
import {openExportFormat,resizeWindow} from '../../packages/desktop/smoke.mjs'
import {waveform} from './testWaveform.mjs'

/** Inspect the actual delivered streams independently of UI and MCP metadata. */
function check(path,codec,frames,audio) {
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',path],{encoding:'utf8'}))
  assert.equal(streams[0].codec_name,codec)
  assert.equal(Number(streams[0].nb_read_frames),frames)
  assert.equal(streams.length,audio?2:1)
  if(audio) {
    assert.equal(streams[1].codec_name,'aac')
    assert.equal(streams[1].channels,2)
    assert.equal(Number(streams[1].sample_rate),audio)
  }
}

/** Run after v063-render has verified a private box and two cameras. Use
 * only the temporary project's render IDs and an authored test tone. */
export async function exerciseDelivery({ctx,call,write,read,dir,record,finish,settings,layerId,cameraId,cameraB,target}) {
  const {application,page}=ctx
  const shots=[{cameraId,firstFrame:0,lastFrame:4},{cameraId:cameraB,firstFrame:4,lastFrame:7}]
  const film=await finish(call,await call('start_model3d_render',{layerId,shots,target,background:'transparent',fps:24,
    settings:{...settings,width:64,height:64},passes:['beauty','mask']}),'delivery-input')
  const added=await write('apply_model3d_render',{operation:'add_layers',jobId:film.jobId,
    passes:['beauty','mask'],expectedOutputRevision:film.outputRevision})
  const request={intent:'video',container:'mov',codec:'hevc',renderJobIds:[film.jobId],renderSource:'original',
    expectedOutputRevision:added.outputRevision}
  await assert.rejects(call('render_2d',{...request,expectedOutputRevision:film.outputRevision}),/outputRevision/)
  await assert.rejects(call('render_2d',{...request,renderJobIds:['00000000-0000-0000-0000-000000000000']}),/owned/)
  const video=await call('render_2d',{...request,name:'Original'})
  check(video.path,'hevc',8)
  await copyFile(video.path,join(dir,'original.mov'))
  const archive=await call('render_2d',{intent:'video',container:'png-sequence',renderSource:'layer',
    renderClipId:added.clips.find(c=>c.pass==='mask').id,renderJobIds:[film.jobId],
    expectedOutputRevision:added.outputRevision,name:'Layer'})
  const pictures=Object.values(unzipSync(await readFile(archive.path)))
  assert.equal(pictures.length,10)
  assert.notDeepEqual(pictures[0],pictures.at(-1))
  await record('retained',{original:video.frameCount,layer:pictures.length,staleRejected:true,foreignRejected:true})
  await write('update_composition',{durationMs:6000,frameRate:24,width:640,height:360})
  const timelineId='sound'
  await write('create_timeline',{id:timelineId,durationMs:6000})
  await write('import_asset',{name:'tone.wav',mimeType:'audio/wav',data:waveform(),timelineId,startMs:0})
  const args={intent:'video',timelineIds:[timelineId],fps:24,startTimeMs:2000,endTimeMs:5000,includeAudio:true,
    sampleRate:48000,container:'mp4',codec:'h264'}
  await assert.rejects(call('render_2d',{...args,startTimeMs:5500,endTimeMs:6000}),/silent|unmuted/)
  await assert.rejects(call('render_2d',{...args,container:'png-sequence'}),/video settings/)
  const mixed=await call('render_2d',{...args,name:'Mixed'})
  check(mixed.path,'h264',72,48000)
  assert.equal(mixed.audio.frames,144000)
  await copyFile(mixed.path,join(dir,'mix.mp4'))
  await record('mixed',{codec:mixed.codec,frames:mixed.frameCount,audio:mixed.audio})
  const dialog=await openExportFormat(page,'Render')
  const format=dialog.getByRole('combobox',{name:'Delivery format',exact:true})
  await expect(format).toBeVisible({timeout:12000}).catch(async error=>{console.log((await dialog.ariaSnapshot()).slice(0,3200));throw error})
  await format.selectOption('mov')
  await dialog.getByLabel('Video codec').selectOption('hevc')
  await dialog.getByLabel('Render timeline').selectOption(timelineId)
  await dialog.getByLabel('Include audio').check()
  await dialog.getByLabel('Audio sample rate').selectOption('44100')
  await dialog.getByRole('radio',{name:/Image Sequence/}).press('Space')
  await expect(format).toHaveCount(0)
  await dialog.getByRole('radio',{name:/^Video/}).press('Space')
  await expect(format).toHaveValue('mov')
  await expect(dialog.getByLabel('Include audio')).toBeChecked()
  const rate=dialog.getByRole('spinbutton',{name:'Video frame rate'})
  await rate.fill('29.97')
  await rate.press('Tab')
  await expect(dialog.getByText(/final frame extends 6.01 ms/)).toBeVisible()
  await rate.fill('4')
  await rate.press('Tab')
  for(const [w,h] of [[820,560],[1440,900]]) {
    await resizeWindow(application,page,w,h)
    await dialog.getByLabel('Include audio').scrollIntoViewIfNeeded()
    assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
    await page.screenshot({path:join(dir,'delivery-'+w+'.png')})
  }
  const filename=join(dir,'ui.mov')
  await application.evaluate(({BrowserWindow},path)=>{
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_e,item)=>item.setSavePath(path))
  },filename)
  await dialog.getByRole('button',{name:'Render MOV',exact:true}).click()
  await expect(dialog).toBeHidden({timeout:60000})
  await expect.poll(async()=>{try{check(filename,'hevc',24,44100);return true}catch{return false}},{timeout:10000}).toBe(true)
  await record('userInterface',{container:'MOV',codec:'hevc',stereo:44100,keyboard:true,widths:[820,1440]})
}
