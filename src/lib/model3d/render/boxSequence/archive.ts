import { sequenceFingerprint } from './reader'
import { assetSourcePool } from '../../../asset/sources'
import type { Asset } from '../../../types'
import { deliveredPasses, type RenderPass } from '../renderPasses'
import { assertMatchingClock, assertSequenceClock, type CoveragePass, type SequenceClock,
  type SequenceManifest } from './manifest'

export interface SequenceJob extends SequenceClock {
  id: string
  name?: string
  modelSourceHash?: string
  state: string
  completed: number
  settings: {width:number; height:number; device:string; format:string}
  target?: {mode:string}
  passes?: readonly RenderPass[]
}

export interface SequenceMask {job: SequenceJob; pass: CoveragePass; invert?: boolean}

/** Validate queue ownership independently of the mutable inspector. Both
 * channels must have the same source and sample the same camera at each cut. */
export function checkSequence(job: SequenceJob, hash: string, cameras: ReadonlySet<string>, mask?: SequenceMask) {
  for (const item of mask ? [job,mask.job] : [job]) {
    if (item.state !== 'completed' || item.completed !== item.frameCount) throw new Error('Render sequence is incomplete.')
    if (!item.modelSourceHash || item.modelSourceHash !== hash) throw new Error('Source changed. Render this sequence again.')
    if (item.settings.format !== 'png') throw new Error('Choose a PNG sequence.')
    assertSequenceClock(item)
    if (!(item.shots ? item.shots.every(s=>cameras.has(s.cameraId)) : cameras.has(item.cameraId!)))
      throw new Error('Sequence camera unavailable.')
    deliveredPasses(item)
  }
  if (!mask) return
  if (!['alpha','mask'].includes(mask.pass) || !deliveredPasses(mask.job).includes(mask.pass))
    throw new Error('Requested coverage was not rendered.')
  if (mask.job.settings.width !== job.settings.width || mask.job.settings.height !== job.settings.height)
    throw new Error('Mask dimensions differ.')
  assertMatchingClock(job,mask.job)
}

/** Import verified PNG bytes sequentially without decoding a whole film.
 * The returned creator lease must be released after adoption or failure.
 * Only byte ranges and checksums go in the manifest. No filesystem paths. */
export async function packSequence(ownerId: string, job: SequenceJob, read: (index:number)=>Promise<Uint8Array>,
  check:()=>void, progress?:(done:number)=>void) {
  const {width,height} = job.settings
  // This portable archive contains PNG pixels only. Native planes stay with the render job.
  const passes = deliveredPasses(job).filter(p => p === 'beauty' || p === 'alpha' || p === 'mask')
  const parts:Blob[] = []
  const entries:SequenceManifest['entries'][number][]=[]
  let offset=0
  for (let i=0; i<job.frameCount; i++) {
    check()
    try {
      const data = new Uint8Array(await read(i))
      check()
      if (!data.length || data.length>96*1024**2) throw new Error('Missing or oversized PNG.')
      const sha256=await sequenceFingerprint(data,width,height,passes.length>1)
      check()
      entries.push({offset,length:data.length,sha256})
      parts.push(new Blob([data]))
      offset+=data.length
      progress?.(i+1)
    } catch (error) {
      check()
      throw new Error('Sequence frame '+(i+1)+': '+(error instanceof Error ? error.message : 'unavailable'))
    }
  }
  const {fps,frameCount,startMs,cameraId,shots}=job
  const manifest:SequenceManifest={version:1,ownerId,jobId:job.id,sourceHash:job.modelSourceHash!,
    fps,frameCount,startMs,cameraId,shots,passes,entries}
  const blob=new Blob(parts,{type:'application/octet-stream'})
  const source=assetSourcePool.create(blob)
  const asset:Asset={id:'seq_'+crypto.randomUUID(), type:'modelRenderSequence',name:(job.name??'Render')+' · '+frameCount+' frames',
    width,height,frameRate:fps,durationMs:frameCount*1000/fps,url:source.url,
    storage:{mode:'embedded',originalFileName:job.id+'.bin'},
    metadata:{filesize:offset,importedAt:Date.now(),modelSequence:manifest}}
  return {asset,release:source.release}
}
