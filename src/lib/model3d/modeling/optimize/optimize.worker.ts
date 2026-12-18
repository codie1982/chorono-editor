import { optimizeGlb } from './dense'
import type { OptimizeTarget } from './target'

/** Disposable job. Inspect the header before reading the full file. The
 * client terminates this worker on cancellation, even inside a WASM call. */
self.onmessage = async ({data:{file,settings,digest}}: MessageEvent<{file:File;settings:OptimizeTarget;digest?:string}>) => {
  try {
    if (file.size<20 || file.size>64*1024**2) throw Error('Choose a binary GLB up to 64 MiB.')
    const header=new DataView(await file.slice(0,20).arrayBuffer())
    if (header.getUint32(0,true)!==0x46546c67 || header.getUint32(4,true)!==2 || header.getUint32(8,true)!==file.size ||
        header.getUint32(12,true)>file.size-20 || header.getUint32(16,true)!==0x4e4f534a) throw Error('Invalid GLB header.')
    const result=await optimizeGlb(await file.arrayBuffer(),settings,digest)
    self.postMessage(result,{transfer:[result.bytes]})
  } catch (error) { self.postMessage({error:(error as Error).message}) }
}
