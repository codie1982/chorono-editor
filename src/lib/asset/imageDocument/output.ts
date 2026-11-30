import type { Asset } from '../../types'
import type { LayeredImageDocument,ImageDocumentPackage } from './types'
import { assertImageDocumentAssets,imageDocumentAssetIds } from './validation'
import { visualAssetService,type VisualLease } from '../visual'
import { assetSourcePool } from '../sources'
import { editorOutputResources,acquireOutputCanvas,encodeOutputCanvas,outputJson,type OutputScope } from '../../export/resources'
import { embedAssetSourcesInScope } from '../../export/portable/PortableSceneOutput'
import { ImageDocumentRenderer } from './ImageDocumentRenderer'
import { BoundedTextReader } from '../../resources/io'
import { editorResourceBudget } from '../../resources/budget'

/** Fixed-grid atlas dimensions compatible with the existing frameSequence
 * runtime. No variable durations/trimmed packing are silently approximated. */
export function imageSheetLayout(document:LayeredImageDocument){
  const columns=Math.ceil(Math.sqrt(document.frames.length)),rows=Math.ceil(document.frames.length/columns)
  const width=columns*document.width,height=rows*document.height
  if(width>8192||height>8192||width*height>16777216)throw new RangeError('Sprite sheet exceeds 8192 px / 16 megapixels. Reduce canvas size or frames.')
  return {columns,rows,width,height}
}
/** Acquire only referenced immutable images. Caller releases on stale result,
 * decode error or consumption; no native element is stored in document source. */
export async function acquireImageDocumentSources(document:LayeredImageDocument,assets:Asset[],signal?:AbortSignal){
  assertImageDocumentAssets(document,assets)
  const leases:VisualLease[]=[],images=new Map<string,CanvasImageSource>()
  try{for(const id of imageDocumentAssetIds(document)){const lease=await visualAssetService.acquire(assets.find(a=>a.id===id)!,{signal});leases.push(lease);images.set(id,lease.value.element)}
    return {images,release:()=>leases.splice(0).forEach(l=>l.release())}
  }catch(error){leases.forEach(l=>l.release());throw error}
}
/** Render and encode a clean frame or uniform sheet inside the shared output
 * job. Decoded inputs/output canvas live through native encoder settlement;
 * the returned lease owns the blob until download/apply completes. */
export function acquireImageDocumentRaster(document:LayeredImageDocument,assets:Asset[],options:{frame?:string;sheet?:boolean;format?:'png'|'webp';signal?:AbortSignal}={}){
  return assetSourcePool.withAssets(assets,()=>editorOutputResources.run(async(scope,signal)=>{
    const sources=await acquireImageDocumentSources(document,assets,signal)
    try{
      const layout=options.sheet?imageSheetLayout(document):{width:document.width,height:document.height,columns:1,rows:1}
      const output=acquireOutputCanvas(scope,layout.width,layout.height),renderer=new ImageDocumentRenderer()
      try{
        const frames=options.sheet?document.frames:[options.frame??document.frames[0]]
        frames.forEach((frame,i)=>{scope.check(signal);output.context.save();try{
          output.context.translate(i%layout.columns*document.width,Math.floor(i/layout.columns)*document.height)
          output.context.beginPath();output.context.rect(0,0,document.width,document.height);output.context.clip()
          renderer.render(output.context,document,frame,sources.images)
        }finally{output.context.restore()}})
        const blob=await encodeOutputCanvas(scope,output.canvas,options.format??'png',.95,signal)
        return {blob:blob.value,...layout}
      }finally{output.release()}
    }finally{sources.release()}
  },{signal:options.signal}))
}
/** Portable standalone document: recipes and embedded original source images,
 * never flattened in place. Existing scene source embedding is reused. */
export function acquireImageDocumentPackage(document:LayeredImageDocument,assets:Asset[],signal?:AbortSignal){
  assertImageDocumentAssets(document,assets)
  const used=new Set(imageDocumentAssetIds(document))
  return assetSourcePool.withAssets(assets,()=>editorOutputResources.run(async(scope,native)=>{
    const originals=assets.filter(a=>used.has(a.id)),copy=scope.own(Math.max(1,originals.length*512),()=>originals.map(({runtime,editableImage,...asset})=>{void runtime;void editableImage;return {...asset}})).value
    await embedAssetSourcesInScope(copy,scope,native,globalThis.fetch,true)
    const data:ImageDocumentPackage={format:'chorono-image',version:1,document,assets:copy}
    const text=outputJson(scope,data,{maxChars:32*1024**2,maxBytes:48*1024**2})
    return scope.own(Math.max(1,text.value.length*3),()=>new Blob([text.value],{type:'application/json'})).value
  },{signal}))
}
/** Bounded portable import; validation precedes draft replacement. No URL or
 * source pixels are allocated. Data/remote URLs remain input descriptors. */
export async function readImageDocumentPackage(file:File,signal?:AbortSignal):Promise<ImageDocumentPackage>{
  const reader=new BoundedTextReader({maxInputBytes:48*1024**2,budget:editorResourceBudget})
  return reader.withBlob(file,text=>{if(text.length>32*1024**2)throw new RangeError('Image document exceeds the text limit.');const value=JSON.parse(text) as ImageDocumentPackage
    if(value?.format!=='chorono-image'||value.version!==1||!Array.isArray(value.assets)||value.assets.length>128||value.assets.some(a=>!a||typeof a.id!=='string'||typeof a.url!=='string'||!['image','spriteSheet','svg'].includes(a.type)||!/^data:image\//.test(a.url)))throw new Error('Invalid portable image document. Embedded image sources are required.')
    if(new Set(value.assets.map(a=>a.id)).size!==value.assets.length)throw new Error('Duplicate image source IDs.')
    assertImageDocumentAssets(value.document,value.assets);return value
  },{signal})
}
