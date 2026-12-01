import type { LayeredImageDocument,ImageDocumentLayer,ImageCel } from './types'
import { renderSurfacePool,type CanvasSurfaceProvider } from '../../render/resources/CanvasSurfacePool'
import { layerTransformMatrix } from '../../geometry/layerTransformMatrix'
import { invertMaskAlpha } from '../../mask/invertMaskAlpha'
import { imageBrushDabs } from './brush'
import { clipImageRegion } from './renderGeometry'
import { renderImagePixelMove } from './renderPixelMove'
import { drawFloatImage, paintFloatImage, withFloatImage } from './f1/FloatImagePresentation'
import { imagePreviewBacking } from './f1/previewBacking'
/** Native Canvas2D document compositor; input is already validated source.
 * Coordinates are fixed canvas px, Y down. Every layer/group is isolated for
 * opacity/blend/eraser; mask is alpha with an opaque default. Decoded image
 * handles are borrowed for this synchronous call. No frame/cache is retained.
 * Scratch allocation uses the shared provider and returns every lease on error.
 * Group isolation is bounded to the document canvas, as is each raster cel. */
export class ImageDocumentRenderer {
  constructor(private readonly surfaces:CanvasSurfaceProvider=renderSurfacePool){}
  /** Paint one frame, optionally a single mask diagnostic (white on transparent).
   * The destination's outer transform is preserved; it is never resized/cleared. */
  render(ctx:CanvasRenderingContext2D,document:LayeredImageDocument,frame:string,images:ReadonlyMap<string,CanvasImageSource>,maskOnly?:string):void {
    if(!document.frames.includes(frame))throw new Error('Image frame is missing.')
    if(document.schemaVersion===5){
      drawFloatImage(ctx,document,frame,images,this.surfaces,maskOnly?{kind:'mask',layerId:maskOnly,raw:false}:{kind:'composite'})
      return
    }
    const children=new Map<string,ImageDocumentLayer[]>();const samples={count:0}
    for(const layer of document.layers){const key=layer.parentId??'';children.set(key,[...(children.get(key)??[]),layer])}
    const mask=(layer:ImageDocumentLayer)=>{
      const surface=this.surfaces.acquire(document.width,document.height)
      try{
        const c=surface.context;c.clearRect(0,0,document.width,document.height);c.fillStyle='#fff';c.fillRect(0,0,document.width,document.height)
        c.save();try{c.transform(...layer.mask!.matrix);this.replay(c,layer.mask!.cels[frame],document,images,samples,true)}finally{c.restore()}
        if(layer.mask!.inverted){c.save();try{invertMaskAlpha(c,document.width,document.height)}finally{c.restore()}}
        return surface
      }catch(error){surface.release();throw error}
    }
    const applyMask=(content:CanvasRenderingContext2D,layer:ImageDocumentLayer)=>{
      const surface=mask(layer)
      content.save();try{content.globalCompositeOperation='destination-in';content.filter=layer.mask!.feather?`blur(${layer.mask!.feather}px)`:'none';content.drawImage(surface.canvas,0,0)}finally{content.restore();surface.release()}
    }
    const draw=(parent:CanvasRenderingContext2D,layer:ImageDocumentLayer)=>{
      if(!layer.visible||!layer.opacity)return
      const content=this.surfaces.acquire(document.width,document.height)
      try{
        const c=content.context;c.clearRect(0,0,document.width,document.height)
        if(layer.kind==='group')for(const child of children.get(layer.id)??[])draw(c,child)
        else this.replay(c,layer.cels[frame],document,images,samples)
        const m=layerTransformMatrix(layer.transform)
        if(layer.mask?.enabled&&layer.mask.linked)applyMask(c,layer)
        const composite=(target:CanvasRenderingContext2D)=>{target.save();try{target.transform(m.a,m.b,m.c,m.d,m.e,m.f);target.drawImage(content.canvas,0,0)}finally{target.restore()}}
        parent.save();try{
          parent.globalAlpha*=layer.opacity;parent.globalCompositeOperation=layer.blend==='multiply'||layer.blend==='screen'?layer.blend:'source-over'
          if(layer.mask?.enabled&&!layer.mask.linked){const placed=this.surfaces.acquire(document.width,document.height)
            try{placed.context.clearRect(0,0,document.width,document.height);composite(placed.context);applyMask(placed.context,layer);parent.drawImage(placed.canvas,0,0)}finally{placed.release()}}
          else composite(parent)
        }finally{parent.restore()}
      }finally{content.release()}
    }
    if(maskOnly){const layer=document.layers.find(l=>l.id===maskOnly);if(!layer?.mask)throw new Error('Selected layer has no mask.');const surface=mask(layer);try{ctx.drawImage(surface.canvas,0,0)}finally{surface.release()}}
    else for(const layer of children.get('')??[])draw(ctx,layer)
  }

  /** Evaluate v5 off the main thread and publish once, after cancellation is
   * checked. The caller owns the destination through the awaited settlement. */
  async renderAsync(ctx:CanvasRenderingContext2D,document:LayeredImageDocument,frame:string,
    images:ReadonlyMap<string,CanvasImageSource>,maskOnly?:string,signal?:AbortSignal,quality:'reference'|'interactive'='reference'):Promise<void>{
    signal?.throwIfAborted()
    if(document.schemaVersion!==5){this.render(ctx,document,frame,images,maskOnly);return}
    const backing=quality==='interactive'?imagePreviewBacking(document):document
    const showRawMask=!!maskOnly && backing.layers.some(layer=>layer.id===maskOnly&&layer.mask?.enabled===false)
    await withFloatImage(backing,frame,images,this.surfaces,maskOnly?{kind:'mask',layerId:maskOnly,raw:showRawMask}:{kind:'composite'},
      bytes=>paintFloatImage(ctx,bytes,backing,this.surfaces,document),signal)
  }

  /** Read the transformed raw v5 mask before inversion, feather or density.
   * Legacy documents retain the original Canvas2D mask diagnostic. */
  renderMask(ctx:CanvasRenderingContext2D,document:LayeredImageDocument,frame:string,
    images:ReadonlyMap<string,CanvasImageSource>,layerId:string):void {
    if(document.schemaVersion!==5){this.render(ctx,document,frame,images,layerId);return}
    drawFloatImage(ctx,document,frame,images,this.surfaces,{kind:'mask',layerId,raw:true})
  }

  /** Inspect document pixels immediately before one effect. The reader borrows
   * straight sRGB bytes during the callback; results contain no view overlays. */
  async readEffectInput<T>(document:LayeredImageDocument,frame:string,
    images:ReadonlyMap<string,CanvasImageSource>,layerId:string,effectId:string,
    consume:(pixels:Uint8ClampedArray)=>T,signal?:AbortSignal):Promise<T>{
    if(document.schemaVersion!==5)throw new Error('Effect input requires a float image document.')
    return withFloatImage(document,frame,images,this.surfaces,{kind:'effectInput',layerId,effectId},consume,signal)
  }

  /** Render a visible row's image or raw mask thumbnail in a private low-res
   * inspector backing. Only this layer's immutable sources are decoded. */
  async renderLayerThumbnail(ctx:CanvasRenderingContext2D,document:LayeredImageDocument,frame:string,
    images:ReadonlyMap<string,CanvasImageSource>,layerId:string,mask:boolean,signal:AbortSignal):Promise<void>{
    const layer=document.layers.find(item=>item.id===layerId)
    if(!layer)return
    if(document.schemaVersion!==5){
      if(mask)this.renderMask(ctx,document,frame,images,layerId)
      else if(layer.kind==='raster')this.renderRasterCel(ctx,document,layerId,frame,images)
      return
    }
    const included=new Set([layerId])
    let parent=layer.parentId
    while(parent){
      const owner=document.layers.find(item=>item.id===parent)
      if(!owner)break
      included.add(owner.id);parent=owner.parentId
    }
    const descendants=new Set([layerId])
    if(!mask){
      for(let depth=0;depth<8;depth++)for(const item of document.layers){
        if(item.parentId&&descendants.has(item.parentId)){included.add(item.id);descendants.add(item.id)}
      }
    }
    const layers=document.layers.filter(item=>included.has(item.id)).map(item=>descendants.has(item.id)
      ?item:{...item,mask:undefined,cels:{},effects:[]})
    const backing=imagePreviewBacking({...document,layers},48)
    await withFloatImage(backing,frame,images,this.surfaces,mask?{kind:'mask',layerId,raw:true}:{kind:'layer',layerId},
      pixels=>paintFloatImage(ctx,pixels,backing,this.surfaces,document),signal)
  }

  /** Replay a raster cel into a transparent document-sized scratch canvas in
   * layer-local pixels. Frame/layer IDs must exist. No opacity, mask or sibling
   * compositing is applied. The caller owns the canvas and decoded sources. */
  renderRasterCel(ctx:CanvasRenderingContext2D,document:LayeredImageDocument,
    layerId:string,frame:string,images:ReadonlyMap<string,CanvasImageSource>):void {
    const layer=document.layers.find(candidate=>candidate.id===layerId)
    if(layer?.kind!=='raster'||!document.frames.includes(frame))throw new Error('Choose a raster layer and frame.')
    if(document.schemaVersion===5){
      drawFloatImage(ctx,document,frame,images,this.surfaces,{kind:'cel',layerId})
      return
    }
    this.replay(ctx,layer.cels[frame],document,images,{count:0})
  }

  /** Replay one cel in local pixels, with a sample budget shared by the frame. */
  private replay(target:CanvasRenderingContext2D,cel:ImageCel|undefined,
    document:LayeredImageDocument,images:ReadonlyMap<string,CanvasImageSource>,samples:{count:number},mask=false):void {
    for(const op of cel?.operations??[]){
      if(op.kind==='pixels'){renderImagePixelMove(target,op,document.width,document.height,this.surfaces);continue}
      if(op.kind==='image'){
        const image=images.get(op.assetId);if(!image)throw new Error('Image source is not ready: '+op.assetId)
        if(op.matrix){
          target.save()
          try{target.transform(...op.matrix);target.drawImage(image,0,0,op.width,op.height)}
          finally{target.restore()}
        }else target.drawImage(image,0,0,op.width,op.height)
        continue
      }
      if(op.kind==='fill'){
        target.save();try{clipImageRegion(target,op.clip);target.globalAlpha=op.opacity;target.globalCompositeOperation=op.mode==='erase'?'destination-out':'source-over';target.fillStyle=mask?'#ffffff':op.color;target.fillRect(0,0,document.width,document.height)}finally{target.restore()};continue
      }
      const stroke=this.surfaces.acquire(document.width,document.height)
      try{
        const c=stroke.context;c.clearRect(0,0,document.width,document.height);c.save();clipImageRegion(c,op.clip);c.globalAlpha=op.flow
        imageBrushDabs(op,p=>{
          if(++samples.count>250000)throw new RangeError('Image frame exceeds 250,000 brush samples.')
          const radius=Math.max(.05,op.size*p.pressure/2),color=mask?'#ffffff':op.color
          if(op.hardness===1)c.fillStyle=color
          else{const gradient=c.createRadialGradient(p.x,p.y,radius*op.hardness,p.x,p.y,radius);gradient.addColorStop(0,color);gradient.addColorStop(1,color+'00');c.fillStyle=gradient}
          c.beginPath();c.arc(p.x,p.y,radius,0,Math.PI*2);c.fill()
        })
        c.restore()
        target.save();try{target.globalAlpha=op.opacity;target.globalCompositeOperation=op.mode==='erase'?'destination-out':'source-over';target.drawImage(stroke.canvas,0,0)}finally{target.restore()}
      }finally{stroke.release()}
    }
  }
}
