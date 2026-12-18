import {afterEach,expect,it,vi} from 'vitest'
import {modelBoxScene} from '../../model3d/__tests__/modelBoxScene'
import {startTextureBake,controlTextureBake} from '../texture/bake'
import {textureBakePreviewWorker} from '../../model3d/texture/bake/TextureBakePreviewWorker'
import type {TextureBakeOutputRequest} from '../../model3d/texture/bake/textureBakeOutput'
import {previewTextureBake} from '../../model3d/texture/bake/previewTextureBake'
import type {TextureContext} from '../texture/operation'
import type {ModelTextureSet} from '../../model3d/texture/modelTextureSets'
import {validateToolCall} from '../catalog'

const normal=[0,0,1] as const
const request:TextureBakeOutputRequest={tile:1001,mode:'normal',outward:.1,inward:.1,width:8,height:8,targetKey:'0'.repeat(16),
  target:[{ordinal:0,positions:[[0,0,0],[1,0,0],[0,1,0]],uv:[[0,0],[1,0],[0,1]],normals:[normal,normal,normal]}],
  source:[{ordinal:0,positions:[[0,0,.04],[1,0,.04],[0,1,.04]],normals:[normal,normal,normal]}]}
const set:ModelTextureSet={id:'texture_layer',assignment:{kind:'primitive',objectId:'Low',slotId:'base'},
  images:{map:'source'},uvChannelId:'uv_0',resolution:[8,8],normalBakes:[{profile:'mikk-gltf-v1',assetId:'previous',
    tile:1001,size:[8,8],uvChannelId:'uv_0',targetKey:'0'.repeat(16),sourceName:'High',inward:.1,outward:.1,
    counts:{hit:36,miss:0,multiple:0,uvOverlap:0}}]}
const address={owner:'one',assignment:set.assignment,ownerId:'box'}
const args={...address,edit:{sourceId:'High'}}
/** Simulate a document with an existing baked map. No test job may publish it. */
function context(){
  const lifetime=new AbortController()
  const scene=modelBoxScene(0)
  scene.layers[0].model3d!.textureSets={version:1,sets:[set]}
  const commit=vi.fn(()=>({}))
  const ctx:TextureContext={scene,lifetime:lifetime.signal,revision:2,signal:lifetime.signal,writable:()=>{},commit}
  return {ctx,lifetime,commit}
}
afterEach(()=>vi.restoreAllMocks())

it('aborts a running job, rejects cross-client access, ignores late workers and releases on document replacement',async()=>{
  const {ctx,lifetime,commit}=context()
  const worker=vi.spyOn(textureBakePreviewWorker,'execute').mockImplementation(async()=>previewTextureBake(request))
  const {jobId}=startTextureBake(ctx,args,request,'High')
  expect(()=>startTextureBake(ctx,args,request,'High')).toThrow(/existing/)
  expect(()=>controlTextureBake(ctx,{...address,owner:'two',jobId})).toThrow(/Unknown/)
  const cancel={...address,edit:{kind:'cancelBake',jobId}}
  expect(controlTextureBake(ctx,cancel).state).toBe('cancelled')
  expect(worker.mock.calls[0][1]?.aborted).toBe(true)
  const other=startTextureBake(ctx,args,request,'High')
  lifetime.abort()
  await Promise.resolve()
  expect(worker.mock.calls[1][1]?.aborted).toBe(true)
  expect(()=>controlTextureBake(ctx,{...address,jobId:other.jobId})).toThrow(/expired/)
  expect(commit).not.toHaveBeenCalled()
  expect(ctx.scene.layers[0].model3d?.textureSets?.sets[0]).toEqual(set)
})

it('keeps failed and stale jobs detached from scene sources',async()=>{
  const {ctx,lifetime,commit}=context()
  try{
    vi.spyOn(textureBakePreviewWorker,'execute').mockRejectedValue(Error('Trace budget'))
    const {jobId}=startTextureBake(ctx,args,request,'High')
    await vi.waitFor(()=>expect(controlTextureBake(ctx,{...address,jobId})).toMatchObject({state:'failed',error:'Trace budget'}))
    const apply={...address,edit:{kind:'applyBake',jobId}}
    expect(()=>controlTextureBake(ctx,apply,set)).toThrow(/Trace budget/)
    expect(()=>controlTextureBake({...ctx,revision:3},apply,set)).toThrow(/Stale/)
    expect(commit).not.toHaveBeenCalled()
    expect(ctx.scene.layers[0].model3d?.textureSets?.sets[0].images.map).toBe('source')
    expect(set.normalBakes?.[0].assetId).toBe('previous')
  }finally{lifetime.abort()}
})

it('bounds bake requests and never admits an injected high mesh or image path',async()=>{
  const input={ownerId:address.ownerId,assignment:set.assignment,readToken:'a'.repeat(64),expectedRevision:1}
  const edit={kind:'startBake',mode:'normal',outward:.1,inward:.1,sourceId:'High',resolution:[64,64]}
  await validateToolCall('edit_model3d_texture',{...input,edit})
  for(const change of [{resolution:[4097,4]},{source:[]},{path:'/tmp/map.png'},{inward:-1}]){
    await expect(validateToolCall('edit_model3d_texture',{...input,edit:{...edit,...change}})).rejects.toThrow()
  }
})
