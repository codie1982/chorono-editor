import { readImageHeader } from '../../../asset/metadata'
import type { Asset } from '../../../types'
import { sequenceManifest } from './manifest'

/** Enforce the advertised raster size before decode. A declared alpha or
 * mask source must carry a real alpha channel, including fully opaque frames. */
export async function sequenceFingerprint(data: Uint8Array<ArrayBuffer>, width:number, height:number, coverage:boolean) {
  const header = readImageHeader({data,complete:true})
  if (header.format !== 'png' || header.width !== width || header.height !== height)
    throw new Error('Invalid render PNG dimensions.')
  if (coverage && data[25] !== 4 && data[25] !== 6) throw new Error('PNG coverage channel missing.')
  const hash = await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,'0')).join('')
}

/** Read one PNG only. Bound base64 conversion to 3-byte groups intersecting
 * this range. A Blob host must support byte ranges. Refuse external URLs and
 * ignored ranges rather than fetching an entire movie on each seek. */
export async function sequencePng(asset:Asset,index:number,signal:AbortSignal) {
  signal.throwIfAborted()
  const manifest=sequenceManifest(asset)
  const entry=manifest.entries[index]
  if (!entry) throw new Error('Missing render sequence frame.')
  const {offset,length}=entry
  const end=offset+length
  let data:Uint8Array<ArrayBuffer>
  if (asset.url.startsWith('data:')) {
    const start=asset.url.indexOf(',')+1
    if (start<1 || start>256 || !asset.url.slice(0,start).endsWith(';base64,')) throw new Error('Invalid embedded sequence.')
    const block=asset.url.slice(start+4*Math.floor(offset/3),start+4*Math.ceil(end/3))
    const text=atob(block).slice(offset%3,offset%3+length)
    data=Uint8Array.from(text,c=>c.charCodeAt(0))
  } else if (/^chorono-sequence:[a-f0-9]{64}$/.test(asset.url)) {
    const project=(globalThis as {choronoProjects?:{readSequenceFrame?(hash:string):Promise<Uint8Array>}}).choronoProjects
    if(!project?.readSequenceFrame)throw Error('Open the Desktop project folder to read this sequence.')
    data=new Uint8Array(await project.readSequenceFrame(entry.sha256))
  } else if (asset.url.startsWith('blob:')) {
    const response=await fetch(asset.url,{signal,headers:{Range:'bytes='+offset+'-'+(end-1)}})
    if (response.status!==206 || Number(response.headers.get('content-length'))!==length) {
      await response.body?.cancel()
      throw new Error('Render sequence byte range unavailable.')
    }
    data=new Uint8Array(await response.arrayBuffer())
  } else throw new Error('Open a local or embedded render sequence.')
  signal.throwIfAborted()
  if (data.length!==length || await sequenceFingerprint(data,asset.width!,asset.height!,manifest.passes.length>1)!==entry.sha256)
    throw new Error('Damaged render sequence frame '+(index+1)+'.')
  signal.throwIfAborted()
  return new Blob([data],{type:'image/png'})
}
