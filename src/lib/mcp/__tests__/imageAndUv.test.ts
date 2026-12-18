import { expect,it } from 'vitest'
import { fakeEditor } from './support/fakeEditor'
import { withModelContent } from '../../model3d/content/modelContent'
import { imageDocumentFromAsset, makeApplyImageDocumentCmd } from '../../asset/imageDocument/sceneAdapter'
import { newImageLayer } from '../../defaults'
import { initHistory } from '../../editor/history'
import { inspectProjectAsset } from '../project/assets'
import { modelBoxScene } from '../../model3d/__tests__/modelBoxScene'
import { newImageDocument, editImageDocument } from '../../asset/imageDocument/operations'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'

it('isolates image histories, preserves mask ownership, rejects empty clips and releases expired drafts', async()=>{
  const app = fakeEditor()
  try {
    const plan = await app.call('run_script',{code:'scene.image.open({width:20,height:16})',dryRun:true})
    expect(plan.pendingOperation.name).toBe('open_image_document')
    const start = await app.call('apply_script_plan',{planId:plan.planId,expectedRevision:plan.revision,readToken:plan.readToken})
    const {draftId} = start, layerId = start.layers[0].id
    const edit = (draftRevision:number,edit:object)=>app.call('edit_image_document',{draftId,draftRevision,edit})
    await expect(app.createClient().rawCall('get_image_document',{draftId})).rejects.toThrow(/draft/)
    await edit(0,{kind:'mask',layerId,action:'add'})
    await edit(1,{kind:'duplicateLayer',layerId})
    await edit(2,{kind:'moveLayer',layerId,direction:1})
    const moved = await edit(3,{kind:'mask',layerId,action:'invert'})
    expect(moved.layers[1]).toMatchObject({id:layerId,mask:{inverted:true}})
    expect(moved.layers[0].mask.inverted).toBe(false)
    await expect(edit(3,{kind:'undo'})).rejects.toThrow(/revision/)
    await expect(edit(4,{kind:'fill',layerId,color:'#ff0000',selection:{start:{x:2,y:1},end:{x:2,y:1}}})).rejects.toThrow(/Empty/)
    await edit(4,{kind:'fill',layerId,color:'#ff0000',selection:{lasso:[{x:1,y:1},{x:4,y:1},{x:4,y:3}]}})
    await edit(5,{kind:'undo'})
    const redo = await edit(6,{kind:'redo'})
    expect(redo.lastEdit.selection.lasso).toHaveLength(3)
    expect(app.historyLength()).toBe(0)
    await app.call('discard_image_document',{draftId,draftRevision:7})
    await expect(app.call('get_image_document',{draftId})).rejects.toThrow(/draft/)
    const next = await app.call('open_image_document')
    app.replaceDocument(modelBoxScene(0))
    await expect(app.call('get_image_document',{draftId:next.draftId})).rejects.toThrow(/draft/)
  } finally { await app.close() }
})

it('renews subtree and mask operation IDs without changing the original',()=>{
  const base = newImageDocument(4,4)
  const group = editImageDocument(base,{kind:'addLayer',name:'Group',group:true})
  const parentId = group.layers[1].id
  const child = editImageDocument(group,{kind:'addLayer',parentId,name:'Ink'})
  const id = child.layers[2].id
  const masked = editImageDocument(child,{kind:'mask',id,action:'add'})
  const painted = editImageDocument(masked,{kind:'operation',id,mask:true,frame:base.frames[0],
    operation:{id:'maskpaint',kind:'fill',mode:'paint',opacity:1,color:'#abcdef'}})
  const next = editImageDocument(painted,{kind:'duplicateLayer',id:parentId})
  expect(next.layers[3].parentId).toBe(next.layers[2].id)
  expect(next.layers[3].mask?.allCel?.operations[0].id).not.toBe('maskpaint')
  expect(painted.layers).toHaveLength(3)
})

it('checks the evaluated mesh, pin and seam ownership, deterministic LSCM, Relax, Undo and reload',async()=>{
  const app = fakeEditor()
  try {
    const scene = modelBoxScene(0)
    scene.layers[0].model3d = withModelContent(scene.layers[0].model3d!,{
      revision:'0'.repeat(64),nodes:[],clips:[],materials:{},textures:[],textureColorSpaces:[]})
    app.replaceDocument(scene)
    const ownerId = scene.layers[0].id, objectId = 'Plane'
    const target = {ownerId,objectId}
    const object = (edit:object)=>app.call('edit_model3d_object',{ownerId,edit:{objectId,...edit}})
    await object({operation:'add_primitive',kind:'plane'})
    const read = async(preview?:object)=>JSON.parse((await app.call('get_model3d_uv',{...target,...(preview?{preview}:{})})).content)
    const write = (basis:{fingerprint:string,channelId:string},edit:object)=>app.call('edit_model3d_uv',
      {...target,fingerprint:basis.fingerprint,channelId:basis.channelId,edit})
    const initial = await read()
    const face = initial.faces[0]
    const mark = {kind:'mark',edgeIds:[face.edges[0].id]}
    await object({operation:'set_segments',axis:'x',count:2})
    await expect(write(initial,mark)).rejects.toThrow(/changed/)
    const twoX = await read()
    await object({operation:'set_segments',axis:'x',count:1})
    await object({operation:'set_segments',axis:'z',count:2})
    expect((await read()).count).toBe(twoX.count)
    await expect(write(twoX,mark)).rejects.toThrow(/changed/)
    await object({operation:'set_segments',axis:'z',count:1})
    await write(initial,mark)
    const marked = await read()
    expect(marked.faces[0].edges[0].seam).toBe(true)
    await expect(write(initial,mark)).rejects.toThrow(/changed/)
    const pin = {kind:'pin',cornerIds:[face.corners[0].id,face.corners[2].id],enabled:true}
    await write(marked,pin)
    const pinned = await read()
    const unwrap = {kind:'unwrap',method:'lscm',faceIds:[face.id]}
    const preview = await read(unwrap)
    expect(preview.fingerprint).toBe(pinned.fingerprint)
    await write(preview,unwrap)
    const solved = await read()
    expect(solved.faces).toEqual(preview.faces)
    const points = solved.faces[0].corners.map((c:{uv:number[]})=>c.uv)
    const area = points.reduce((s:number,[x,y]:number[],i:number)=>s+x*points[(i+1)%4][1]-y*points[(i+1)%4][0],0)/2
    expect(Math.abs(area)).toBeCloseTo(1,6)
    expect(solved.faces[0].corners[0].uv).toEqual(face.corners[0].uv)
    const relax = {kind:'relax',faceIds:[face.id],preserveBoundary:false}
    await write(solved,relax)
    const current = await read()
    const viaScript = await app.call('run_script',{code:'scene.uv.read('+JSON.stringify(target)+')'})
    expect(JSON.parse(viaScript.content)).toEqual(current)
    expect(parseSceneJson(JSON.stringify(app.host.editor.getScene()))).toBeDefined()
    await app.call('undo')
    expect((await read()).faces).toEqual(solved.faces)
  } finally {await app.close()}
})

it('keeps the project 3D texture bound when Save As reassigns only one 2D image',()=>{
  const scene = modelBoxScene(0)
  const image = {id:'cloth',name:'Cloth',type:'image' as const,url:'blob:source',width:16,height:16}
  const layer = newImageLayer(image.id)
  scene.assets.push(image)
  scene.projectModelScenes = [{id:'wardrobe',name:'Wardrobe',model3d:{...scene.layers[0].model3d!,
    textureSets:{version:1,sets:[{id:'texture_coat',uvChannelId:'uv_source0',resolution:[512,512],
      assignment:{kind:'imported',instanceId:'primary',revision:'a'.repeat(64),nodeId:'n0',meshId:'g0',slotId:'p0'},
      images:{map:image.id}}]}}}]
  scene.layers = [layer,newImageLayer(image.id)]
  const draft = imageDocumentFromAsset(image,scene.assets)
  const save = makeApplyImageDocumentCmd(scene,draft.document,draft.assets,'blob:shared',32,{replaceId:image.id})
  const shared = save.command.execute(scene)
  expect(inspectProjectAsset(initHistory(shared),image.id).models3D).toEqual(['wardrobe'])
  const copy = makeApplyImageDocumentCmd(shared,{...draft.document,id:'independent'},draft.assets,'blob:copy',32,{targetLayerId:layer.id})
  const after = copy.command.execute(shared)
  expect(after.layers.map(l=>l.image?.assetId)).toEqual([copy.assetId,image.id])
  expect(after.assets.find(a=>a.id===image.id)?.url).toBe('blob:shared')
  expect(inspectProjectAsset(initHistory(after),copy.assetId).models3D).toEqual([])
  expect(inspectProjectAsset(initHistory(after),image.id).models3D).toEqual(['wardrobe'])
  expect(copy.command.undo(after)).toEqual(shared)
})

it('previews and commits an exact UDIM move, reports local density and respects locks',async()=>{
  const app=fakeEditor()
  try {
    const scene=modelBoxScene(0)
    scene.layers[0].model3d=withModelContent(scene.layers[0].model3d!,{
      revision:'0'.repeat(64),nodes:[],clips:[],materials:{},textures:[],textureColorSpaces:[]})
    app.replaceDocument(scene)
    const target={ownerId:scene.layers[0].id,objectId:'Plane'}
    await app.call('edit_model3d_object',{ownerId:target.ownerId,edit:{objectId:target.objectId,operation:'add_primitive',kind:'plane'}})
    const resolution=[512,512]
    const read=async(preview?:object)=>JSON.parse((await app.call('get_model3d_uv',{...target,qualityResolution:resolution,...(preview?{preview}:{})})).content)
    const write=async(edit:object)=>{
      const {fingerprint,channelId}=await read()
      await app.call('edit_model3d_uv',{...target,channelId,fingerprint,edit})
    }
    const initial=await read()
    const faceIds=[initial.faces[0].id]
    await write({kind:'tile',tile:1013,resolution})
    const pack={kind:'pack',faceIds,gap:4,border:8,resolution,scale:.5,targetTiles:[1013]}
    const result=await read(pack)
    expect(result.faces[0].tile).toBe(1013)
    expect(result.quality.overlap.area).toBe(0)
    expect(result.quality.totals.density).toBeCloseTo(initial.quality.totals.density/2)
    expect(result.pack.edgeClearance).toBeGreaterThanOrEqual(7.999)
    expect((await read()).faces).toEqual(initial.faces)
    await write(pack)
    expect((await read()).faces).toEqual(result.faces)
    await write({kind:'policy',faceIds,policy:{position:true}})
    await expect(read({...pack,targetTiles:[1001]})).rejects.toThrow(/movable|lock|protect/i)
    expect(parseSceneJson(JSON.stringify(app.host.editor.getScene()))).toBeDefined()
  }finally{await app.close()}
})
