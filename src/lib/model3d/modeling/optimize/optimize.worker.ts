import { optimizeGlb } from './dense'
import type { OptimizeTarget } from './target'
import type { LodBuild } from './lod/profile'
import type { LodSelection } from './lod/selection'

import { limitsFor } from '../../../resources/modelLimits'

type OptimizeJob = {file:File; digest?:string; tier?:string} & (
  | {settings:OptimizeTarget; lod?:never}
  | {lod:LodBuild & {selection:LodSelection}; settings?:never}
)

/** Disposable job. Inspect the header before reading the full file. The
 * client terminates this worker on cancellation, even inside a WASM call.
 * A profile request transfers only the selected GLB and its manifest. */
self.onmessage = async ({data}: MessageEvent<OptimizeJob>) => {
  try {
    const {file, digest} = data
    const limits = limitsFor(8, data.tier ?? 'standard')
    if (file.size<20 || file.size>limits.folderInput)
      throw Error(`Choose a binary GLB up to ${limits.folderInput/1024**2} MiB.`)
    const header=new DataView(await file.slice(0,20).arrayBuffer())
    if (header.getUint32(0,true)!==0x46546c67 || header.getUint32(4,true)!==2 || header.getUint32(8,true)!==file.size ||
        header.getUint32(12,true)>file.size-20 || header.getUint32(16,true)!==0x4e4f534a) throw Error('Invalid GLB header.')
    const source = await file.arrayBuffer()
    if (data.lod) {
      const { buildMeshLodProfile } = await import('./lod/profile')
      const profile = await buildMeshLodProfile(source, data.lod, digest, undefined, limits)
      const result = profile.select(data.lod.selection)
      self.postMessage(result,{transfer:[result.bytes]})
      return
    }
    const result=await optimizeGlb(source,data.settings,digest,undefined,limits)
    self.postMessage(result,{transfer:[result.bytes]})
  } catch (error) { self.postMessage({error:(error as Error).message}) }
}
