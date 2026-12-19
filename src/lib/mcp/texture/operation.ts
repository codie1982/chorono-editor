import { startTextureBake, controlTextureBake } from './bake'
import { texturePng } from './texturePng'
import { resolveModelOwner, makeModel3DContentCommand } from '../../editor/geometryAuthoring/Model3DContentCommand'
import type { ChronoScene } from '../../types'
import { withModelInspector, type InspectorSnapshot } from '../model3d/modelExchange'
import { modelBakeSources } from '../../model3d/inspection/modelBakeSources'
import { PRIMITIVE_SELECTION_INSTANCE } from '../../model3d/modeling/poly/primitiveSource'
import { evaluatePolyObject } from '../../model3d/modeling/poly/evaluatePolyObject'
import { withModelContent } from '../../model3d/content/modelContent'
import { importedUvChannels } from '../../model3d/uv/importedUvChannels'
import { assertTextureSetInventory, modelTextureTileSizes, modelTextureSet, writeModelTextureSet,
  type ModelTextureAssignment, type ModelTextureSet } from '../../model3d/texture/modelTextureSets'
import { usesTextureFaceIds } from '../../model3d/texture/textureFaceIds'
import { textureLayerWorker } from '../../model3d/texture/TextureLayerWorkerClient'
import { fitTexturePreview } from '../../model3d/texture/textureStackAtlas'
import { paintTexture, type Surface } from './paint'
import type { JsonObject } from '../protocol'
import { textureMethods } from './tools'

export interface TextureContext {
  scene:ChronoScene
  revision:number
  lifetime:AbortSignal
  signal:AbortSignal
  writable:()=>void
  commit:(next:ChronoScene,label:string)=>JsonObject
}

/** Return the editable stack only. Material image inputs and lighting are
 * intentionally excluded so coverage can be inspected across seams. */
async function previewStack(set:ModelTextureSet,surface:Surface,args:JsonObject,signal:AbortSignal){
  const {port,tile=1001,maskLayerId}=args
  if(!port){
    if(maskLayerId||args.tile!==undefined)throw Error('Choose the channel to preview.')
    return
  }
  const resolution=surface.sizes[tile]
  if(!resolution)throw Error('Unknown texture tile.')
  if(maskLayerId&&!set.layers?.some(layer=>layer.id===maskLayerId&&layer.mask&&layer.port===port))
    throw Error('Unknown channel mask.')
  const [width,height]=fitTexturePreview(resolution)
  const pixels=await textureLayerWorker.execute({width,height,resolution,tile,port,maskLayerId,
    layers:set.layers??[],faceIds:surface.faces},signal)
  return {width,height,tile,port,scope:'layers',pngBase64:texturePng(pixels,width,height)}
}

/** Read or edit one assignment through its mesh owner. Only operations that
 * need a decoded mesh borrow the inspector. Apply uses the same set validator
 * as the workspace and rechecks the caller revision after asynchronous work. */
export async function textureOperation(ctx:TextureContext,args:JsonObject,method:string):Promise<JsonObject>{
  const {scene,signal,revision}=ctx
  const {ownerId}=args
  const assignment:ModelTextureAssignment=args.assignment
  const write=method===textureMethods.edit
  if(write)ctx.writable()
  const edit=write?args.edit:args.preview
  const {model,layer}=resolveModelOwner(scene,ownerId)
  const current=modelTextureSet(model,assignment)
  if(args.jobId||edit?.kind==='applyBake'||edit?.kind==='cancelBake'){
    if(args.inspect||args.preview||args.port||args.tile!==undefined||args.maskLayerId)throw Error('Read texture bake status separately.')
    return controlTextureBake(ctx,args,current)
  }
  if(args.includePreview)throw Error('Supply a bake jobId.')
  const start=edit?.kind==='startBake'
  const wantsFaces=args.inspect||edit?.kind==='faceMask'||(usesTextureFaceIds(current?.layers)&&
    (args.port||edit?.kind==='surface'||edit?.kind==='stroke'))
  const run=async(snapshot?:InspectorSnapshot)=>{
    const native=assignment.kind==='primitive'
    const object=native?model.modeling?.objects.find(item=>item.id===assignment.objectId):undefined
    if(native&&(!object||object.referenceOf||assignment.slotId!=='base'&&!Object.hasOwn(object.materialSlots??{},assignment.slotId)))
      throw Error('Unknown native mesh or material slot.')
    if(write&&(layer.locked||object?.frozen))throw Error('Select an unlocked mesh.')
    const data=!native&&snapshot?.source.inventory?withModelContent(model,snapshot.source.inventory):model
    const instance=!native?data.content?.instances[assignment.instanceId]:undefined
    const inventory=!native&&snapshot?(assignment.instanceId==='primary'?snapshot.source:snapshot.lookup(instance?.assetId??''))?.inventory:undefined
    const mesh=!native?inventory?.uvMeshes?.[assignment.nodeId]?.find(m=>m.id===assignment.meshId):undefined
    const channels=object?evaluatePolyObject(object).uv.channels:!native&&mesh?importedUvChannels(mesh,instance?.meshUvs?.[assignment.nodeId]?.[mesh.id]):[]
    if(!native&&(!inventory||inventory.revision!==assignment.revision||!mesh||
      !inventory.materialSlots?.[assignment.nodeId]?.some(slot=>slot.id===assignment.slotId&&slot.meshId===mesh.id)))
      throw Error('Unknown or stale imported texture assignment.')
    const header={ownerId,assignment,revision,channels:channels.map(({id,name,set})=>({id,name,set}))}
    let set:ModelTextureSet|undefined=current
    if(edit?.kind==='create'){
      if(set)throw Error('A Texture Set already exists.')
      set={id:'texture_'+crypto.randomUUID().replaceAll('-',''),assignment,uvChannelId:edit.uvChannelId,resolution:edit.resolution,images:{}}
    }
    if(!set){
      if(edit||args.port||args.inspect)throw Error('Create a Texture Set first.')
      return {...header,set:null}
    }
    const channel=channels.find(item=>item.id===set!.uvChannelId)
    if(!channel)throw Error('Unknown UV channel.')
    const target=native?{instanceId:PRIMITIVE_SELECTION_INSTANCE,nodeId:assignment.objectId,slotId:assignment.slotId,uvSet:channel.set}
      :{...assignment,uvSet:channel.set}
    const sizes=modelTextureTileSizes(set,channel)
    const faces=wantsFaces&&snapshot?snapshot.source.inspector?.textureFaceIds?.(snapshot.model,target,snapshot.lookup):undefined
    if(wantsFaces&&(!faces||faces.partial))throw Error('Complete face coverage unavailable.')
    const surface={sizes,target,snapshot,faces}
    const sources=(args.inspect||start)&&snapshot?modelBakeSources(snapshot.model,snapshot.source,snapshot.lookup,target):undefined
    if(start){
      const high=sources?.find(source=>source.id===edit.sourceId)
      const tile=edit.tile??1001
      if(!high||!snapshot||!sizes[tile])throw Error('Choose a different source mesh and a registered tile.')
      if((edit.mode==='ao')!==(edit.aoRadius!==undefined))throw Error('Specify aoRadius only and always for AO.')
      const capture=snapshot.source.inspector?.captureTextureBake?.(snapshot.model,target,high.mesh,snapshot.lookup,edit.mode)
      if(!capture)throw Error('Mesh bake unavailable for this assignment.')
      return startTextureBake(ctx,args,{...capture,mode:edit.mode,tile,width:edit.resolution[0],height:edit.resolution[1],
        outward:edit.outward,inward:edit.inward,aoRadius:edit.aoRadius},high.label)
    }
    if(edit&&edit.kind!=='create')set=await paintTexture(set,edit,surface,signal)
    const next=writeModelTextureSet(data,assignment,set)
    if(inventory)assertTextureSetInventory(next,set,inventory)
    const preview=await previewStack(set,surface,args,signal)
    signal.throwIfAborted()
    const result={...header,set,tiles:sizes,preview,faces:args.inspect?faces:undefined,sources}
    if(!write)return result
    const command=makeModel3DContentCommand(scene,ownerId,'Edit 3D texture',()=>next)!
    return {...result,...ctx.commit(command.execute(scene),command.label)}
  }
  return assignment.kind==='imported'||start||wantsFaces||edit?.kind==='surface'
    ?withModelInspector(scene,ownerId,0,signal,run):run()
}
