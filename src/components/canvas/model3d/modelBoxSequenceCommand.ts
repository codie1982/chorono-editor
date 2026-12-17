import type { DesktopRenderJob, desktopRender } from '@/components/desktop/desktopRender'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { makeImportAssetsCmd } from '@/lib/editor/commands-import'
import { modelBoxSourceHash } from '@/lib/model3d/render/modelBoxOutput'
import { checkSequence, packSequence, type SequenceMask } from '@/lib/model3d/render/boxSequence/archive'
import { sequenceAssets, type SequenceView } from '@/lib/model3d/render/boxSequence/manifest'
import { selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import type { Asset, Layer } from '@/lib/types'
import { modelBoxPictureCommand } from './modelBoxPictureCommand'
import type { QuickRenderHost } from './quickModelRender'

type Queue = Pick<NonNullable<ReturnType<typeof desktopRender>>, 'frame'|'list'>

/** Return enabled scene camera IDs only. The active camera is not changed by
 * sequence playback or by evaluating a cut in an output job. */
export function boxCameras(layer: Layer) {
  return new Set(layer.model3d?.sceneObjects?.objects.filter(o => o.kind==='camera' && o.renderable!==false).map(o=>o.id))
}

/** Import one or two complete sequences as one ordinary undoable picture edit.
 * The native queue verifies PNG hashes. No scene edit happens until all reads
 * and final source checks succeed. The caller owns cancellation and the scene
 * adopts Blob leases synchronously. Discard late completions after navigation. */
export async function applyModelBoxSequence(host: QuickRenderHost, layer: Layer, job: DesktopRenderJob,
  mask: SequenceMask | undefined, api: Queue, signal: AbortSignal, progress?: (done:number,total:number)=>void) {
  const scene=host.getScene(),revision=host.getRevision()
  const lifetime=AbortSignal.any([host.document,signal])
  const check=()=>{
    lifetime.throwIfAborted()
    if (host.getRevision()!==revision || host.getScene()!==scene || !scene.layers.includes(layer) || host.scope[1]!==layer.id)
      throw new Error('Document changed. Select the sequence again.')
  }
  check()
  if (!host.apply) throw new Error('Sequence binding requires an editable 2D box.')
  const hash=modelBoxSourceHash(scene,layer)
  checkSequence(job,hash,boxCameras(layer),mask)
  const assets:Asset[]=[]
  const releases:(()=>void)[]=[]
  const separate=!!mask && mask.job.id!==job.id
  const total=job.frameCount*(separate?2:1)
  const importJob=async (item:SequenceMask['job'])=>{
    const existing=scene.assets.find(a=>a.type==='modelRenderSequence' && a.metadata?.modelSequence?.ownerId===layer.id &&
      a.metadata.modelSequence.jobId===item.id && a.metadata.modelSequence.sourceHash===hash && !!a.url)
    if (existing) return existing
    const base=assets.length*job.frameCount
    const result=await packSequence(layer.id,item,i=>api.frame(...host.scope,item.id,i),check,n=>progress?.(base+n,total))
    releases.push(result.release)
    assets.push(result.asset)
    return result.asset
  }
  try {
    const color=await importJob(job)
    const matte=mask && (separate ? await importJob(mask.job) : color)
    check()
    const available=await api.list(...host.scope)
    check()
    const current=(id:string)=>{
      const output=available.find(j=>j.id===id)
      if (!output) throw new Error('Sequence job is no longer available.')
      return output
    }
    checkSequence(current(job.id),hash,boxCameras(layer),mask && {...mask,job:current(mask.job.id)})
    const view:SequenceView={kind:'sequence',assetId:color.id,
      mask:mask && matte ? {assetId:matte.id,pass:mask.pass,invert:mask.invert} : undefined}
    const next=selectModelBoxPicture(layer,view,[...scene.assets,...assets])
    const picture=modelBoxPictureCommand(scene,layer,next)
    host.apply(assets.length ? makeBatchCmd('Use 3D render sequence',[makeImportAssetsCmd(assets,[]),picture]) : picture)
    return {assetId:color.id,maskAssetId:matte?.id,frameCount:job.frameCount,fps:job.fps}
  } finally { for (const release of releases) release() }
}

/** Re-select a stored sequence without requiring a surviving native job.
 * Assets retained in the project remain immutable after Live Preview. */
export function savedSequenceView(asset:Asset, layer:Layer, assets:readonly Asset[],hash:string,mask?:SequenceView['mask']) {
  const view:SequenceView={kind:'sequence',assetId:asset.id,mask}
  const {source}=sequenceAssets(view,assets)
  if (source.ownerId!==layer.id || source.sourceHash!==hash) throw new Error('Sequence source changed. Render it again.')
  return selectModelBoxPicture(layer,view,assets)
}
