import {editorResourceBudget} from '../../resources/budget'
import {makeModel3DContentCommand} from '../../editor/geometryAuthoring/Model3DContentCommand'
import {textureAssignmentKey,writeModelTextureSet,type ModelTextureSet} from '../../model3d/texture/modelTextureSets'
import {fitTexturePreview} from '../../model3d/texture/textureStackAtlas'
import {textureBakePreviewWorker} from '../../model3d/texture/bake/TextureBakePreviewWorker'
import {textureBakeOutputWorker} from '../../model3d/texture/bake/TextureBakeOutputWorker'
import {encodedMeshBakeAsset} from '../../model3d/texture/bake/createMeshBakeAsset'
import {requireBakeOutputBytes,type TextureBakeOutputRequest,type TextureBakeOutput} from '../../model3d/texture/bake/textureBakeOutput'
import {MAX_AO_BAKE_SIDE,MAX_BAKE_NORMAL_SIDE,type BakeHitCounts} from '../../model3d/texture/bake/textureBakeSource'
import {validGeneratedTextureAsset,type MeshBakeRecordBase} from '../../model3d/texture/bake/meshBakeRecords'
import type {JsonObject} from '../protocol'
import type {TextureContext} from './operation'
import {texturePng} from './texturePng'

interface BakeJob {
  id:string
  owner:string
  revision:number
  ownerId:string
  assignment:string
  sourceId:string
  sourceName:string
  request:TextureBakeOutputRequest
  progress:number
  preview?:{width:number;height:number;map:string;diagnostics:string;counts:BakeHitCounts}
  output?:TextureBakeOutput
  error?:string
  close():void
}
const pending=new WeakMap<AbortSignal,BakeJob>()

/** Run the same one-shot workers as Texture View. Publish only detached PNGs,
 * never live renderer objects. A cancelled generation cannot populate a later job. */
async function trace(job:BakeJob,signal:AbortSignal){
  const request=job.request
  const cap=request.mode==='normal'?MAX_BAKE_NORMAL_SIDE:MAX_AO_BAKE_SIDE
  const [width,height]=fitTexturePreview([request.width,request.height],cap,cap)
  const result=await textureBakePreviewWorker.execute({...request,width,height},signal)
  signal.throwIfAborted()
  const pixels=request.mode==='normal'?result.normalPixels:result.aoPixels
  if(!pixels)throw Error('Missing bake preview.')
  const map=texturePng(pixels,width,height)
  job.preview={map,diagnostics:texturePng(result.pixels,width,height),width,height,counts:result.counts}
  const output=width===request.width&&height===request.height
    ?{url:'data:image/png;base64,'+map,counts:result.counts}
    :await textureBakeOutputWorker.execute(request,signal,{onProgress:value=>{job.progress=value}})
  signal.throwIfAborted()
  if(!output.counts.hit)throw Error('No cage hit. Review the diagnostic map.')
  job.output=output
  job.progress=1
}

/** Reserve the map, encoder and preview before launching one job per document.
 * Its owner may inspect/cancel it for ten minutes. Closing the document releases
 * the reservation and aborts both preview and full-size tracing. */
export function startTextureBake(ctx:TextureContext,args:JsonObject,request:TextureBakeOutputRequest,sourceName:string){
  const {lifetime,revision,signal}=ctx
  signal.throwIfAborted()
  ctx.writable()
  if(pending.has(lifetime))throw Error('Apply or cancel the existing texture bake first.')
  if(!request.targetKey||request.outward+request.inward<=0)throw Error('A valid target and positive cage distance are required.')
  const id=crypto.randomUUID()
  const bytes=requireBakeOutputBytes(request.width,request.height)
  const ticket=editorResourceBudget.reserve('scratch',bytes*3+16*1024**2)
  if(!ticket)throw Error('Texture bake memory budget exceeded.')
  const controller=new AbortController()
  const close=()=>{
    if(pending.get(lifetime)!==job)return
    pending.delete(lifetime)
    clearTimeout(timer)
    lifetime.removeEventListener('abort',close)
    controller.abort()
    ticket.release()
  }
  const job:BakeJob={id,revision,owner:args.owner,ownerId:args.ownerId,sourceId:args.edit.sourceId,sourceName,
    assignment:textureAssignmentKey(args.assignment),request,progress:0,close}
  const timer=setTimeout(close,600000)
  timer.unref?.()
  lifetime.addEventListener('abort',close,{once:true})
  pending.set(lifetime,job)
  void trace(job,controller.signal).catch(error=>{
    if(!controller.signal.aborted)job.error=error instanceof Error?error.message:String(error)
  })
  return {jobId:id,state:'running',revision}
}

/** Status never publishes. Apply swaps just this mode and tile and adds one
 * portable image in the same Undo. Failed, stale and incomplete jobs retain
 * the old scene, including any existing baked maps and linked image inputs. */
export function controlTextureBake(ctx:TextureContext,args:JsonObject,current?:ModelTextureSet):JsonObject{
  const {lifetime,revision,scene}=ctx
  const job=pending.get(lifetime)
  const {edit,owner,ownerId,assignment}=args
  if(!job||job.id!==(edit?.jobId??args.jobId)||job.owner!==owner||job.ownerId!==ownerId||
    job.assignment!==textureAssignmentKey(assignment))throw Error('Unknown or expired texture bake.')
  const {id:jobId,request,output,preview,progress,error,sourceId}=job
  const {width,height,tile,mode,outward,inward,targetKey,aoRadius}=request
  if(!edit){
    const state=revision!==job.revision?'stale':error?'failed':output?'ready':'running'
    return {jobId,state,progress,revision,sourceRevision:job.revision,sourceId,width,height,tile,mode,outward,inward,aoRadius,
      counts:output?.counts??preview?.counts,error,preview:args.includePreview?preview:undefined}
  }
  ctx.writable()
  if(edit.kind==='cancelBake'){
    job.close()
    return {jobId,state:'cancelled',revision}
  }
  if(revision!==job.revision||!current)throw Error('Stale texture bake. Cancel and capture again.')
  if(!output||!targetKey||error)throw Error(error??'Bake is not ready.')
  const {counts,url}=output
  if(!edit.allowPartial&&(counts.miss||counts.multiple||counts.uvOverlap))throw Error('Inspect coverage before accepting a partial bake.')
  const asset=encodedMeshBakeAsset(mode,url,width,height,job.sourceName+'-'+mode+'-'+tile)
  if(!validGeneratedTextureAsset(asset))throw Error('Invalid generated bake PNG.')
  const record:MeshBakeRecordBase={tile,assetId:asset.id,uvChannelId:current.uvChannelId,targetKey,
    sourceName:job.sourceName.slice(0,160),size:[width,height],counts,outward,inward}
  const set:ModelTextureSet=mode==='ao'
    ?{...current,aoBakes:[...(current.aoBakes??[]).filter(b=>b.tile!==tile),{...record,profile:'hemisphere-ao-v1',radius:aoRadius!}]}
    :{...current,normalBakes:[...(current.normalBakes??[]).filter(b=>b.tile!==tile),{...record,profile:'mikk-gltf-v1'}]}
  const command=makeModel3DContentCommand(scene,ownerId,'Apply texture bake',model=>writeModelTextureSet(model,assignment,set))!
  const result=ctx.commit({...command.execute(scene),assets:[...scene.assets,asset]},command.label)
  job.close()
  return {...result,jobId,state:'applied',assetId:asset.id,counts}
}
