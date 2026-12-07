import { ImageDocumentRenderer,newImageDocument,editImageDocument,imageId,imagePixelMoveEdit,ImageDocumentStore,type LayeredImageDocument,type ImageOperation,type ImageFill } from '@/lib/asset/imageDocument'
import { acquireImageDocumentRaster } from '@/lib/asset/imageDocument/output'
import { createImageEffect } from '@/lib/asset/imageDocument/f1/effects'
import { withFloatImage } from '@/lib/asset/imageDocument/f1/FloatImagePresentation'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import { editorResourceBudget } from '@/lib/resources/budget'

/** Real native Canvas checks for the private browser acceptance entry. Runs
 * shared production recipes/compositor/encoder, comparing interior pixels with
 * one-byte alpha tolerance. Returns diagnostics; no editor document is changed. */
export async function imagePixelAcceptance():Promise<string[]> {
  const checks:string[]=[],renderer=new ImageDocumentRenderer(),canvas=document.createElement('canvas')
  canvas.width=canvas.height=64
  const ctx=canvas.getContext('2d')!
  const pixel=(x:number,y:number)=>Array.from(ctx.getImageData(x,y,1,1).data)
  const expect=(condition:boolean,name:string)=>{if(!condition)throw new Error('Pixel acceptance failed: '+name);checks.push(name)}
  const draw=(doc:LayeredImageDocument,frame=doc.frames[0])=>{ctx.clearRect(0,0,64,64);renderer.render(ctx,doc,frame,new Map())}
  const fill=(color:string):ImageFill=>({kind:'fill',id:imageId(),mode:'paint',color,opacity:1})
  const op=(doc:LayeredImageDocument,operation:ImageOperation,mask=false)=>editImageDocument(doc,{kind:'operation',id:doc.layers[0].id,frame:doc.frames[0],mask,operation})
  let source=newImageDocument(64,64,'Mask compatibility','legacy')
  source=op(source,fill('#ff0000'))
  source=editImageDocument(source,{kind:'mask',id:source.layers[0].id,action:'add'})
  source=op(source,{kind:'stroke',id:imageId(),mode:'erase',color:'#ffffff',size:16,opacity:1,flow:1,hardness:1,points:[{x:32,y:32,pressure:1}]},true)
  draw(source);expect(pixel(32,32)[3]===0&&pixel(8,8).join() ==='255,0,0,255','alpha mask hides only painted region')
  const inverted=editImageDocument(source,{kind:'mask',id:source.layers[0].id,action:'invert'})
  draw(inverted);expect(pixel(32,32).join()==='255,0,0,255'&&pixel(8,8)[3]===0,'inverted mask preserves interior')
  const two=editImageDocument(source,{kind:'addFrame'})
  draw(two,two.frames[1]);expect(pixel(8,8)[3]===0,'blank sprite frame is independent')
  draw(two);expect(pixel(8,8)[0]===255&&pixel(8,8)[3]===255,'first sprite frame survives new frame')
  let group=newImageDocument(64,64,'Group compatibility','legacy')
  group=op(group,fill('#ff0000'))
  group=editImageDocument(group,{kind:'addLayer',name:'Group',group:true})
  const groupId=group.layers[1].id
  group=editImageDocument(group,{kind:'patchLayer',id:group.layers[0].id,patch:{parentId:groupId}})
  group=editImageDocument(group,{kind:'patchLayer',id:groupId,patch:{opacity:.5}})
  draw(group);expect(Math.abs(pixel(8,8)[3]-128)<=1,'group opacity is isolated')
  let clipped=newImageDocument(64,64,'Pixel move compatibility','legacy')
  clipped=op(clipped,{...fill('#0000ff'),clip:[{x:0,y:0},{x:16,y:0},{x:16,y:64},{x:0,y:64}]})
  draw(clipped);expect(pixel(8,8).join()==='0,0,255,255'&&pixel(32,8)[3]===0,'selection clips source pixels')
  const selected={x:0,y:0,width:16,height:16},move=imagePixelMoveEdit(clipped,clipped.layers[0].id,clipped.frames[0],selected,{x:24,y:0})!
  const moved=editImageDocument(clipped,move)
  draw(moved);expect(pixel(8,8)[3]===0&&pixel(32,8).join()==='0,0,255,255'&&pixel(8,32).join()==='0,0,255,255','selected pixels move without changing the rest of the layer')
  const copy=editImageDocument(clipped,imagePixelMoveEdit(clipped,clipped.layers[0].id,clipped.frames[0],selected,{x:24,y:0},true)!)
  draw(copy);expect(pixel(8,8).join()==='0,0,255,255'&&pixel(32,8).join()==='0,0,255,255','copy preserves source and destination')
  const overlap=editImageDocument(clipped,imagePixelMoveEdit(clipped,clipped.layers[0].id,clipped.frames[0],selected,{x:8,y:0})!)
  draw(overlap);expect(pixel(2,8)[3]===0&&pixel(12,8).join()==='0,0,255,255'&&pixel(20,8).join()==='0,0,255,255','overlapping move captures before clearing')
  const history=new ImageDocumentStore(clipped);history.start()
  try{history.edit(move);history.undo();draw(history.getSnapshot().document);expect(pixel(8,8).join()==='0,0,255,255'&&pixel(32,8)[3]===0,'pixel move Undo restores original pixels');history.redo();draw(history.getSnapshot().document);expect(pixel(8,8)[3]===0&&pixel(32,8).join()==='0,0,255,255','pixel move Redo reproduces pixels')}
  finally{history.stop()}
  const output=await acquireImageDocumentRaster(two,[],{sheet:true})
  try{
    const bitmap=await createImageBitmap(output.value.blob)
    try{canvas.width=bitmap.width;canvas.height=bitmap.height;ctx.drawImage(bitmap,0,0);expect(bitmap.width===128&&pixel(8,8).join()==='255,0,0,255'&&pixel(72,8)[3]===0&&pixel(32,32)[3]===0,'encoded atlas preserves frame order and mask')}
    finally{bitmap.close()}
  }finally{output.release();canvas.width=canvas.height=1}
  const movedOutput=await acquireImageDocumentRaster(moved,[])
  try{const bitmap=await createImageBitmap(movedOutput.value.blob);try{canvas.width=bitmap.width;canvas.height=bitmap.height;ctx.drawImage(bitmap,0,0);expect(pixel(8,8)[3]===0&&pixel(32,8).join()==='0,0,255,255','encoded frame preserves selected-pixel move')}finally{bitmap.close()}}
  finally{movedOutput.release();canvas.width=canvas.height=1}
  let float=newImageDocument(7,5,'Float atlas')
  const clip=[{x:0,y:0},{x:3,y:0},{x:3,y:5},{x:0,y:5}]
  float=op(float,{...fill('#800000'),clip})
  const exposure=createImageEffect('exposure',imageId())
  float=editImageDocument(float,{kind:'patchLayer',id:float.layers[0].id,
    patch:{effects:[{...exposure,params:{...exposure.params,ev:1}}]}})
  float=editImageDocument(float,{kind:'addFrame'})
  float=editImageDocument(float,{kind:'operation',id:float.layers[0].id,frame:float.frames[1],mask:false,
    operation:{...fill('#000080'),clip}})
  canvas.width=7;canvas.height=5
  await renderer.renderAsync(ctx,float,float.frames[0],new Map())
  const preview=pixel(1,4)
  expect(preview[0]>128&&preview[3]===255&&pixel(6,4)[3]===0,'v5 worker evaluates exposure on a clean frame')
  const floatAtlas=await acquireImageDocumentRaster(float,[],{sheet:true})
  try{
    const bitmap=await createImageBitmap(floatAtlas.value.blob)
    try{canvas.width=bitmap.width;canvas.height=bitmap.height;ctx.drawImage(bitmap,0,0)
      expect(bitmap.width===14&&bitmap.height===5&&pixel(1,4).join()===preview.join()&&pixel(8,4)[2]===preview[0]&&pixel(13,4)[3]===0,
        'v5 PNG atlas matches worker preview and uses explicit cell offsets')
    }finally{bitmap.close()}
  }finally{floatAtlas.release();canvas.width=canvas.height=1}
  const large=op(newImageDocument(2048,2048,'Cancellation probe'),fill('#805020'))
  const baseline=editorResourceBudget.getSnapshot()
  const abort=new AbortController()
  const pending=withFloatImage(large,large.frames[0],new Map(),renderSurfacePool,{kind:'composite'},()=>true,abort.signal)
  const settled=pending.then(()=>false,(error:unknown)=>error instanceof Error&&error.name==='AbortError')
  await Promise.resolve() // Let the queue admit and post the work before cancelling it.
  const active=editorResourceBudget.getSnapshot()
  abort.abort()
  const cancelled=await settled,ended=editorResourceBudget.getSnapshot()
  const delta=ended.chargedBytes-baseline.chargedBytes
  expect(cancelled&&active.protectedBytes>baseline.protectedBytes&&delta===0&&ended.entries===baseline.entries,
    `active 2048² worker cancelled with ${delta} bytes remaining above budget baseline`)
  return checks
}
