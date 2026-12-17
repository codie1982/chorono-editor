import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'

/** Verify each output channel against the source translated 37 pixels on
 * white and composited at half opacity. Allow one 8-bit rounding step. */
async function verifyPlacement(page,first,moved) {
  const result=await page.evaluate(async codes=>{
    const [a,b]=await Promise.all(codes.map(async code=>{
      const img=new Image()
      img.src='data:image/png;base64,'+code
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=img.naturalWidth
      canvas.height=img.naturalHeight
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0)
      return ctx.getImageData(0,0,canvas.width,canvas.height)
    }))
    if(a.width!==b.width || a.height!==b.height) throw new Error('Output dimensions changed.')
    let painted=0,maxError=0
    for(let i=0;i<a.data.length;i+=4) {
      if (a.data[i+3]!==255 || b.data[i+3]!==255) throw new Error('Missing background.')
      if (a.data[i]!==255 || a.data[i+1]!==255 || a.data[i+2]!==255) painted++
      for (let c=0;c<3;c++) {
        const source=(i/4)%a.width<37 ? 255 : a.data[i-37*4+c]
        maxError=Math.max(maxError,Math.abs(b.data[i+c]-Math.floor((source+255)/2)))
      }
    }
    return {painted,maxError}
  },[first,moved].map(buffer=>buffer.toString('base64')))
  assert.ok(result.painted>0 && result.maxError<=1,JSON.stringify(result))
  return result
}

/** Exercise camera timing through the actual 2D media owner. Use the same
 * temporary profile and verified camera pair as v063-render, never the user's
 * open project. A 3-frame run exercises a separate matte before long tests. */
export async function exerciseBoxSequence({page,call,write,read,script,dir,record,finish,settings,layerId,cameraId,cameraB,target}) {
  const render=async (name,shots,extra={})=>finish(call,await call('start_model3d_render',{
    name,layerId,settings:{...settings,width:64,height:64},fps:24,shots,background:'transparent',...extra}),name)
  const current=async()=> (await read()).scene.layers.find(layer=>layer.id===layerId).model3d
  const picture=async (index,prefix)=>{
    const png=await call('render_preview',{timeMs:Math.ceil(index*1000/24),width:1920})
    assert.equal(png.mimeType,'image/png')
    const data=Buffer.from(png.data,'base64')
    await writeFile(join(dir,prefix+'-'+index+'.png'),data)
    return data
  }
  const shots=[{cameraId,firstFrame:0,lastFrame:1},{cameraId:cameraB,firstFrame:1,lastFrame:2}]
  const color=await render('base-sequence',shots)
  const matte=await render('mask-sequence',shots,{target,passes:['beauty','mask']})
  const request={operation:'use_sequence',jobId:color.jobId,maskPass:'mask',maskJobId:matte.jobId}
  await assert.rejects(write('apply_model3d_render',{...request,maskPass:'alpha'}),/coverage/)
  await assert.rejects(write('apply_model3d_render',{...request,maskJobId:'00000000-0000-0000-0000-000000000000'}),/owned/)
  const previous=(await current()).boxView
  const bound=await write('apply_model3d_render',request)
  assert.equal(bound.frameCount,3)
  const view=(await current()).boxView
  assert.equal(view.kind,'sequence')
  assert.equal(view.mask.pass,'mask')
  assert.notEqual(view.assetId,view.mask.assetId)
  const frame0=await picture(0,'paired')
  assert.notDeepEqual(frame0,await picture(1,'paired'))
  await write('undo')
  assert.deepEqual((await current()).boxView,previous)
  await write('redo')
  assert.deepEqual((await current()).boxView,view)
  await script('edit',{operation:'live_preview',jobId:color.jobId,index:1})
  assert.equal((await current()).boxView.cameraId,cameraB)
  assert.equal((await current()).sceneObjects.activeCameraId,cameraId)
  await assert.rejects(write('apply_model3d_render',request),/revision/)
  await record('separateMask',{undo:true,redo:true,cameraB,oldRevisionRejected:true})
  if (process.argv.includes('--long')) {
    await write('update_composition',{durationMs:8000,frameRate:24})
    const [timeline]=(await read()).scene.timelines
    await write('update_timeline',{timelineId:timeline.id,patch:{durationMs:8000}})
    const cuts=[{cameraId,firstFrame:0,lastFrame:44},{cameraId:cameraB,firstFrame:44,lastFrame:160},
      {cameraId,firstFrame:160,lastFrame:191}]
    const film=await render('film',cuts,{target,passes:['beauty','alpha','mask']})
    assert.deepEqual(film.shots.map(s=>s.frameCount),[44,116,32])
    const plan=await script('edit',{jobId:film.jobId,operation:'use_sequence',maskPass:'mask'},true)
    assert.equal((await current()).boxView.kind,'scene-camera')
    const result=await call('apply_script_plan',{planId:plan.planId,expectedRevision:plan.revision,readToken:plan.readToken})
    assert.equal(result.frameCount,192)
    const linked=(await current()).boxView
    assert.equal(linked.assetId,linked.mask.assetId)
    const first=await picture(0,'film')
    const side=await picture(44,'film')
    assert.notDeepEqual(first,side)
    for (const i of [191,159,43,160]) assert.deepEqual(await picture(i,'film'),i===159?side:first)
    await call('save_project',{name:'SequenceTest'})
    await write('load_project',{name:'SequenceTest'})
    assert.deepEqual((await current()).boxView,linked)
    for (const i of [0,43,44,159,160,191]) assert.deepEqual(await picture(i,'restored'),[44,159].includes(i)?side:first)
    await record('portable',{frames:192,samples:[0,43,44,159,160,191],matched:true})
    // Preserve the 2D transform and apply opacity once after mask composition.
    const {transform}=(await read()).scene.layers.find(l=>l.id===layerId)
    await write('replace_layer_fields',{layerId,patch:{opacity:0.5,transform:{...transform,x:transform.x+37}}})
    await record('placement',await verifyPlacement(page,first,await picture(0,'moved')))
    await write('undo')
    assert.deepEqual(first,await picture(0,'reset'))
  }
  // Use the real panel after all script actions, including keyboard activation.
  const {documentEpoch}=await read()
  await call('select_layers',{layerIds:[layerId],documentEpoch})
  const panel=page.getByRole('region',{name:'3D Preview settings',exact:true})
  if (!await panel.isVisible()) await page.getByRole('button',{name:'Open 3D Preview',exact:true}).first().click()
  const outputs=panel.getByRole('region',{name:'3D Render Outputs'})
  const live=outputs.getByRole('button',{name:'Live Preview',exact:true})
  if (await live.isVisible()) await live.click()
  const use=outputs.getByRole('button',{name:process.argv.includes('--long')?/Use Sequence · 192 frames/:/Use Sequence · 3 frames/}).first()
  await expect(use).toBeEnabled({timeout:10000})
  const long=process.argv.includes('--long')
  if (long) {
    const row=outputs.getByRole('listitem').filter({has:page.getByRole('button',{name:/Use Sequence · 192 frames/})}).first()
    await row.getByRole('combobox',{name:/Sequence mask/}).selectOption({label:'Mask · This render'})
    await use.scrollIntoViewIfNeeded()
    await page.screenshot({path:join(dir,'choices.png')})
  }
  await use.press('Enter')
  await expect(live).toBeVisible({timeout:15000})
  if (long) {
    assert.equal((await current()).boxView.mask.pass,'mask')
    await call('control_playback',{action:'seek',timeMs:Math.ceil(44*1000/24)})
    await expect(outputs.getByText(/Frame 45 \/ 192/)).toBeVisible()
    await expect(outputs.getByText('Camera '+cameraB+' · source frame 44',{exact:true})).toBeVisible()
  }
  await live.scrollIntoViewIfNeeded()
  await page.screenshot({path:join(dir,'outputs.png')})
  assert.equal((await current()).boxView.kind,'sequence')
  await live.click()
  assert.equal((await current()).boxView.kind,'scene-camera')
  if (long) assert.equal((await current()).boxView.cameraId,cameraB)
  await record('sequenceUI',{enter:true,live:true,...(long?{mask:true,seekTo:44,cameraB}:{})})
}
