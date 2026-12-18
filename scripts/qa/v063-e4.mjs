import assert from 'node:assert/strict'
import { mkdtemp,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas,smoke } from '../../packages/desktop/smoke.mjs'

const root=await mkdtemp(join(process.cwd(),'build/qa-v063-e4-'))
console.log(root)
const save=(name,data)=>writeFile(join(root,name+'.png'),Buffer.from(data,'base64'))

/** Compare the preview with actual, copied and reopened PNGs. Sample interior
 * pixels independently of the renderer to catch inverted flood and erase. */
async function images({call,write,read,page}){
  const {draftId,frame,layers}=await write('open_image_document',{width:128,height:96,name:'Sprite QA'})
  const layerId=layers[0].id
  let revision=0
  const edit=async (edit,previewOnly=false)=>{
    const result=await write('edit_image_document',{draftId,draftRevision:revision,edit,previewOnly})
    assert.equal(result.draftRevision,previewOnly?revision:++revision)
    return result
  }
  const raster=async frameId=>(await call('get_image_document',{draftId,frameId,preview:true})).pngBase64
  const outline={kind:'stroke',layerId,color:'#172441',size:6,
    points:[[64,10],[110,48],[64,86],[18,48],[64,10]].map(([x,y])=>({x,y,pressure:1}))}
  await edit(outline)
  const flood={kind:'flood',layerId,color:'#fc7430',seed:{x:64,y:48},tolerance:0}
  const proposed=await edit(flood,true)
  await edit(flood)
  assert.equal(await raster(frame),proposed.pngBase64)
  await edit({...outline,erase:true,points:[{x:64,y:48}],size:18})
  const erase=await raster(frame)
  const samples=await page.evaluate(async encoded=>{
    const image=new Image()
    image.src='data:image/png;base64,'+encoded
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=image.width
    canvas.height=image.height
    const ctx=canvas.getContext('2d')
    ctx.drawImage(image,0,0)
    return [5,46,64].map(x=>[...ctx.getImageData(x,48,1,1).data])
  },erase)
  assert.deepEqual(samples,[[0,0,0,0],[252,116,48,255],[0,0,0,0]])
  await edit({kind:'levels',layerId,channel:1,params:{outWhite:.5}})
  const painted=await raster(frame)
  assert.notEqual(erase,painted)
  await save('paint',painted)
  const second=(await edit({kind:'addFrame'})).frame
  await edit({kind:'copyCel',layerId,from:frame,frameId:second})
  assert.equal(await raster(second),painted)
  await edit({kind:'setFrameDuration',frameId:second,ticks:3})
  const asset=await write('apply_image_document',{draftId,draftRevision:revision,mode:'saveAs',addLayer:true})
  assert.equal((await read()).scene.layers.find(l=>l.id===asset.layerId).frameSequence.frameCount,4)
  const reopened=await write('open_image_document',{assetId:asset.assetId})
  assert.equal(reopened.frameInfo[1].ticks,3)
  assert.equal((await call('get_image_document',{draftId:reopened.draftId,preview:true,frameId:second})).pngBase64,painted)
  await write('discard_image_document',{draftId:reopened.draftId,draftRevision:reopened.draftRevision})
  console.log('Sprite pixel, duration and reopen checks passed',samples)
  return asset.assetId
}

/** Two coincident unit planes have neutral tangent normals. Check cage
 * diagnostics, explicit binding, cancellation and source durability. */
async function surfaces({call,write,read}){
  const {addedProjectModelSceneIds:[ownerId]}=await write('create_model3d_scene',{name:'Bake planes'})
  for(const objectId of ['Low','High'])
    await write('edit_model3d_object',{ownerId,edit:{operation:'add_primitive',objectId,kind:'plane'}})
  const objectId='Low'
  const assignment={kind:'primitive',objectId,slotId:'base'}
  const address={ownerId,assignment}
  const get=(options={})=>call('get_model3d_texture',{...address,...options})
  const edit=edit=>write('edit_model3d_texture',{...address,edit})
  const uv=async(preview)=>JSON.parse((await call('get_model3d_uv',{ownerId,objectId,...(preview?{preview}:{})})).content)
  const basis=await uv()
  const pack={kind:'pack',faceIds:basis.faces.map(f=>f.id),gap:2,border:4,resolution:[128,128],scale:.75}
  const preview=await uv(pack)
  await write('edit_model3d_uv',{ownerId,objectId,channelId:basis.channelId,fingerprint:basis.fingerprint,edit:pack})
  assert.deepEqual((await uv()).faces,preview.faces)
  await edit({kind:'create',uvChannelId:basis.channelId,resolution:[128,128]})
  const {faces,sources}=await get({inspect:true})
  const sourceId=sources.find(item=>item.mesh.nodeId==='High').id
  const layerId=(await edit({kind:'addLayer',name:'Seam',port:'map'})).set.layers[0].id
  await edit({kind:'faceMask',layerId,faceIds:[faces.triangles[0].id]})
  const brush={kind:'stroke',layerId,points:[[0,.5,1],[1,.5,1]],value:'#15adc9',diameter:24}
  const before=await get({preview:brush,port:'map'})
  await write('run_script',{code:'scene.texture.edit('+JSON.stringify({...address,edit:brush})+')'})
  const pixels=(await get({port:'map'})).preview.pngBase64
  assert.equal(pixels,before.preview.pngBase64)
  await save('face-mask',pixels)
  const bake=mode=>edit({kind:'startBake',mode,sourceId,resolution:mode==='ao'?[320,320]:[128,128],outward:.1,inward:.1,...(mode==='ao'?{aoRadius:.2}:{})})
  for(const mode of ['normal','ao']){
    const {jobId}=await bake(mode)
    let status
    for(let i=0;i<200;i++){
      status=await get({jobId,includePreview:true})
      if(status.state!=='running')break
      await delay(100)
    }
    assert.equal(status.state,'ready',status.error)
    // The chart covers 75% of each side. For AO, exercise full tracing
    // beyond the preview cap rather than attaching a rescaled thumbnail.
    const side=mode==='ao'?320:128
    assert.equal(status.preview.width,Math.min(side,256))
    assert.deepEqual(status.counts,{hit:(side*.75)**2,miss:0,multiple:0,uvOverlap:0})
    await save(mode,status.preview.map)
    await save(mode+'-cage',status.preview.diagnostics)
    const {assetId}=await edit({kind:'applyBake',jobId})
    console.log(mode,status.counts)
    const again=await bake(mode)
    assert.equal((await edit({kind:'cancelBake',jobId:again.jobId})).state,'cancelled')
    const saved=(await get()).set[mode+'Bakes'][0]
    assert.equal(saved.assetId,assetId)
    assert.deepEqual(saved.size,[side,side])
  }
  await call('save_project',{name:'TextureProof'})
  await write('load_project',{name:'TextureProof'})
  const scene=(await read()).scene
  const set=scene.projectModelScenes.find(item=>item.id===ownerId).model3d.textureSets.sets[0]
  assert.ok(set.aoBakes.length&&set.normalBakes.length)
  assert.equal(set.layers[0].mask.source.kind,'faceIds')
  console.log('Texture, normal and AO maps reopened')
}

/** Split a real plane along its shared edge. One screen stroke must produce
 * separate marks on the two packed islands while the padding stays clean. */
async function seam({call,write,page}){
  const {addedProjectModelSceneIds:[ownerId]}=await write('create_model3d_scene',{name:'Split seam'})
  const objectId='Ribbon'
  for(const edit of [{operation:'add_primitive',kind:'plane'},{operation:'set_segments',axis:'x',count:2}])
    await write('edit_model3d_object',{ownerId,edit:{objectId,...edit}})
  const uv=async()=>JSON.parse((await call('get_model3d_uv',{ownerId,objectId})).content)
  const update=({channelId,fingerprint},edit)=>write('edit_model3d_uv',{ownerId,objectId,channelId,fingerprint,edit})
  const initial=await uv()
  const edge=initial.faces[0].edges.find(edge=>initial.faces[1].edges.some(other=>other.id===edge.id))
  await update(initial,{kind:'cut',edgeIds:[edge.id]})
  const cut=await uv()
  assert.equal(cut.islandCount,2)
  await update(cut,{kind:'pack',faceIds:cut.faces.map(f=>f.id),gap:16,border:4,resolution:[128,128],rotate:false,scale:.65})
  const address={ownerId,assignment:{kind:'primitive',objectId,slotId:'base'}}
  const edit=edit=>write('edit_model3d_texture',{...address,edit})
  await edit({kind:'create',uvChannelId:cut.channelId,resolution:[128,128]})
  const layerId=(await edit({kind:'addLayer',name:'Across seam',port:'map'})).set.layers[0].id
  const camera={yaw:0,pitch:90,distance:3,targetX:0,targetY:0,targetZ:0,projection:'orthographic',orthoHeight:1.5,fov:45}
  await edit({kind:'surface',camera,frame:[150,150],layerId,diameter:16,value:'#ff8300',points:[[50,75,1],[100,75,1]]})
  const {preview}=await call('get_model3d_texture',{...address,port:'map'})
  await save('seam',preview.pngBase64)
  const bands=await page.evaluate(async png=>{
    const image=new Image()
    image.src='data:image/png;base64,'+png
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=128
    const ctx=canvas.getContext('2d')
    ctx.drawImage(image,0,0)
    const {data}=ctx.getImageData(0,0,128,128)
    // Count connected regions irrespective of camera roll or atlas orientation.
    const marked=new Set()
    for(let index=0;index<128*128;index++)if(data[index*4+3])marked.add(index)
    const components=[]
    while(marked.size){
      const start=marked.values().next().value
      const queue=[start]
      marked.delete(start)
      for(const index of queue){
        const adjacent=[index-128,index+128]
        if(index%128)adjacent.push(index-1)
        if(index%128<127)adjacent.push(index+1)
        for(const next of adjacent)if(marked.delete(next))queue.push(next)
      }
      components.push(queue.length)
    }
    return components
  },preview.pngBase64)
  assert.equal(bands.length,2)
  assert.ok(bands.every(area=>area>100))
  console.log('Projected stroke reached both islands with a clear gap')
}

/** Use the visible timeline controls on the previously saved sprite. */
async function timeline(page,write,id){
  await write('select_project_document',{kind:'image',id})
  const region=page.getByRole('region',{name:'Sprite timeline'})
  const click=name=>region.getByRole('button',{name,exact:true}).click({timeout:8000})
  await click('＋ Frame')
  await click('Paint layer · Frame 1 · Has pixels')
  await click('Copy cel')
  await region.getByRole('button',{name:'Paint layer · Frame 3 · Has pixels'}).waitFor({timeout:4000})
  await click('＋ Frame')
  await click('Paint layer · Frame 3 · Has pixels')
  await click('Move cel')
  await region.getByRole('button',{name:'Paint layer · Frame 3 · Empty'}).waitFor({timeout:4000})
  const hold=region.getByLabel('Frame duration (ticks)',{exact:true})
  await hold.fill('6')
  await hold.press('Enter')
  await region.getByText('500.0 ms',{exact:true}).waitFor({timeout:4000})
  const input=await hold.boundingBox()
  for(const action of ['Increase','Decrease']){
    const button=region.getByRole('button',{name:action+' Frame duration (ticks)',exact:true})
    const bounds=await button.boundingBox()
    assert.ok(bounds.y>=input.y && bounds.y+bounds.height<=input.y+input.height)
  }
  await region.screenshot({path:join(root,'timeline.png')})
  console.log('Sprite timeline copied and moved cels and updated the frame hold')
}

await smoke(async ctx=>{
  const {page,profile,port}=ctx
  await beginFolder(ctx,'Texture acceptance')
  await openGraphicsCanvas(page)
  await exerciseDesktopMCP(page,profile,root,port,async call=>{
    const read=()=>call('get_scene',{})
    const write=async(name,input)=>{
      const {revision,readToken}=await read()
      return call(name,{...input,expectedRevision:revision,readToken})
    }
    const id=await images({call,write,read,page})
    await seam({call,write,page})
    await surfaces({call,write,read})
    await timeline(page,write,id)
  })
})
