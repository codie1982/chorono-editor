import type { Asset } from '../../types'
import { Matrix2D } from '../../geometry/Matrix2D'
import { acquireOutputCanvas,editorOutputResources,encodeOutputCanvas } from '../../export/resources'
import type { ResourceLease } from '../../resources/residency'
import { assetSourcePool } from '../sources'
import { imageLayerMatrix } from './coordinates'
import { ImageDocumentRenderer } from './ImageDocumentRenderer'
import type { ImageDocumentStore } from './ImageDocumentStore'
import { editImageDocument,imageId } from './operations'
import { clipImageRegion } from './renderGeometry'
import { imageSelectionFromDrag,type ImageSelection } from './selection'
import type { LayeredImageDocument } from './types'

interface ImageClipboardEntry {
  readonly assetId:string
  readonly rect:ImageSelection
  readonly blob:Blob
}

/** One browser-session clipboard shared by Texture Mode documents. It owns
 * one bounded PNG lease and releases the old entry when replaced. Clipboard
 * changes never enter the document history or the operating system clipboard. */
class ImageClipboard {
  private entry:ResourceLease<ImageClipboardEntry>|null=null
  private readonly listeners=new Set<()=>void>()
  readonly getSnapshot=()=>this.entry!==null
  readonly subscribe=(listener:()=>void)=>{
    this.listeners.add(listener)
    return ()=>{this.listeners.delete(listener)}
  }

  /** Replace the current entry, taking full ownership of the supplied lease. */
  replace(entry:ResourceLease<ImageClipboardEntry>):void {
    this.entry?.release()
    this.entry=entry
    this.listeners.forEach(listener=>listener())
  }

  /** Add the clipboard PNG to the destination cel as one document edit. The
   * source origin is kept where it fits, otherwise clamped to the destination.
   * Pixels keep their document scale. The raster's existing bounds clip excess. */
  paste(store:ImageDocumentStore,layer:string,frame:string):ImageSelection|null {
    const entry=this.entry?.value
    if(!entry)return null
    const {document,assets}=store.getSnapshot(),{rect,blob,assetId}=entry
    const width=Math.min(rect.width,document.width),height=Math.min(rect.height,document.height)
    const x=Math.min(rect.x,document.width-width),y=Math.min(rect.y,document.height-height)
    const matrix=imageLayerMatrix(document,layer).invert().multiply(Matrix2D.translation(x,y)).toArray()
    const next=editImageDocument(document,{kind:'operation',id:layer,frame,mask:false,
      operation:{kind:'image',id:imageId(),assetId,width:rect.width,height:rect.height,matrix}})
    if(assets.some(asset=>asset.id===assetId))store.commit(next)
    else{
      const source=assetSourcePool.create(blob)
      try{
        const asset:Asset={id:assetId,type:'image',name:'Pasted pixels.png',url:source.url,
          width:rect.width,height:rect.height,storage:{mode:'embedded'},metadata:{filesize:blob.size}}
        store.commit(next,[...assets,asset])
      }finally{source.release()}
    }
    return {x,y,width,height}
  }
}

export const imageClipboard=new ImageClipboard()

/** Encode the selected document region of the raw active cel, sampled at
 * document resolution. Masks, layer opacity and siblings are omitted. Abort
 * rejects stale output; the caller transfers or releases the resulting lease. */
export function captureImageSelection(document:LayeredImageDocument,layer:string,frame:string,
  selection:ImageSelection,images:ReadonlyMap<string,CanvasImageSource>,signal:AbortSignal){
  const rect=imageSelectionFromDrag(selection,{x:selection.x+selection.width,y:selection.y+selection.height},document.width,document.height)
  if(!rect)throw new Error('Select pixels inside the document.')
  return editorOutputResources.run(async(scope,native)=>{
    const crop=acquireOutputCanvas(scope,rect.width,rect.height)
    try{
      const source=acquireOutputCanvas(scope,document.width,document.height)
      try{
        new ImageDocumentRenderer().renderRasterCel(source.context,document,layer,frame,images)
        crop.context.translate(-rect.x,-rect.y)
        if (!selection.coverage) clipImageRegion(crop.context,selection.path)
        imageLayerMatrix(document,layer).applyToCanvas(crop.context)
        crop.context.drawImage(source.canvas,0,0)
      }finally{source.release()}
      if (selection.coverage) {
        const captured = crop.context.getImageData(0, 0, rect.width, rect.height)
        const { values, width } = selection.coverage
        for (let y = 0; y < rect.height; y++) for (let x = 0; x < rect.width; x++) {
          const alpha = (y * rect.width + x) * 4 + 3
          captured.data[alpha] = Math.round(captured.data[alpha] * values[(rect.y + y) * width + rect.x + x])
        }
        crop.context.putImageData(captured, 0, 0)
      }
      const encoded=await encodeOutputCanvas(scope,crop.canvas,'png',1,native,16*1024**2)
      return {assetId:imageId(),rect,blob:encoded.value}
    }finally{crop.release()}
  },{signal})
}
