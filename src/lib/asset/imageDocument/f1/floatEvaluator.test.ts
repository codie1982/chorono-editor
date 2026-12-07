import { describe, expect, it } from 'vitest'
import { editImageDocument, imageId, newImageDocument } from '../operations'
import type { ImageDocumentLayer, LayeredImageDocument } from '../types'
import { createImageEffect } from './effects'
import { FloatImageEvaluator } from './floatEvaluator'
import { FloatImageMemory } from './floatMemory'

/** Evaluate a complete production frame without a DOM or Canvas2D adapter. */
function render(doc:LayeredImageDocument, frame=doc.frames[0]):Uint8ClampedArray {
  const memory=new FloatImageMemory(32*1024**2)
  const result=new Uint8ClampedArray(doc.width*doc.height*4)
  try{new FloatImageEvaluator(doc,frame,new Map(),memory).write(result,{kind:'composite'});return result}
  finally{memory.dispose()}
}

/** Push native fill through the same validation path as editor commands. */
function fill(doc:LayeredImageDocument,id:string,color:string,opacity=1,mask=false):LayeredImageDocument {
  return editImageDocument(doc,{kind:'operation',id,frame:doc.frames[0],mask,
    operation:{kind:'fill',id:imageId(),mode:mask?'erase':'paint',color,opacity}})
}

/** Patch a layer with the native immutable command. */
function patch(doc:LayeredImageDocument,id:string,value:Partial<ImageDocumentLayer>):LayeredImageDocument {
  return editImageDocument(doc,{kind:'patchLayer',id,patch:value})
}

describe('v5 float image frame',()=>{
  it('composites an isolated group and applies its opacity exactly once',()=>{
    let doc=newImageDocument(2,2),red=doc.layers[0].id
    doc=editImageDocument(doc,{kind:'addLayer',group:true,name:'Group'})
    const group=doc.layers[1].id
    doc=patch(doc,red,{parentId:group})
    doc=editImageDocument(doc,{kind:'addLayer',name:'Blue',parentId:group})
    doc=fill(fill(doc,red,'#ff0000',.5),doc.layers[2].id,'#0000ff',.5)
    doc=patch(doc,group,{opacity:.5,blendSpace:'linear-srgb-v1'})
    expect(render(doc)[3]).toBe(96)
  })
  it('keeps a common mask through a new frame and duplicates it only when scoped by frame',()=>{
    let doc=newImageDocument(2,2),id=doc.layers[0].id
    doc=fill(doc,id,'#ff0000')
    doc=editImageDocument(doc,{kind:'mask',id,action:'add'})
    doc=fill(doc,id,'#000000',.75,true)
    doc=editImageDocument(doc,{kind:'addFrame',from:doc.frames[0]})
    expect(render(doc,doc.frames[1])[3]).toBe(64)
    const original=doc.layers[0].mask!.allCel!.operations[0].id
    doc=editImageDocument(doc,{kind:'maskScope',id,scope:'frame',frame:doc.frames[0]})
    expect(doc.layers[0].mask!.cels[doc.frames[1]].operations[0].id).not.toBe(original)
    doc=patch(doc,id,{mask:{...doc.layers[0].mask!,density:.5}})
    expect(render(doc,doc.frames[1])[3]).toBe(159)
  })
  it('reads the opposite document edge on a repeat blur and has no tile seam',()=>{
    let doc=newImageDocument(520,1),id=doc.layers[0].id
    const shape=(x:number)=>[{x,y:0},{x:x+1,y:0},{x:x+1,y:1},{x,y:1}]
    for(const x of [0,255])doc=editImageDocument(doc,{kind:'operation',id,frame:doc.frames[0],mask:false,
      operation:{kind:'fill',id:imageId(),mode:'paint',color:'#ff0000',opacity:1,clip:shape(x)}})
    const blur=createImageEffect('boxBlur',imageId())
    doc=patch(doc,id,{effects:[{...blur,params:{...blur.params,radius:1,iterations:1},boundary:'repeat'}]})
    const result=render(doc),alpha=(x:number)=>result[x*4+3]
    expect([alpha(254),alpha(255),alpha(256),alpha(519),alpha(0),alpha(1)]).toEqual(Array(6).fill(85))
    expect(alpha(257)).toBe(0)
  })
})
