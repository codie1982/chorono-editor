import { expect,it } from 'vitest'
import { deliveryComposition,deliveryKind } from './deliverySource'
import { renderCompositionFrame,type RenderComposition } from './renderComposition'

const clip={start:2,hold:1,inFrame:1,outFrame:4}
const edit:RenderComposition={version:1,fps:24,layers:[
  {id:'top',name:'Top',visible:true,clips:[{...clip,id:'a',jobId:'a',opacity:0.4,maskClipId:'b'}]},
  {id:'matte',name:'Mask',visible:false,clips:[{...clip,id:'b',jobId:'b',pass:'mask'}]},
  {id:'bg',name:'Background',visible:true,clips:[{...clip,id:'c',jobId:'c'}]},
]}
const sources=new Map(['a','b','c'].map(id=>[id,{id,fps:24,frameCount:5,startMs:0}]))
it('preserves the hidden matte and timing when isolating a layer',()=>{
  const solo=deliveryComposition(edit,'top')
  expect(renderCompositionFrame(solo,sources,3)).toEqual([{jobId:'a',index:2,opacity:0.4,mask:{jobId:'b',index:2,invert:false}}])
  expect(renderCompositionFrame(solo,sources,5)).toEqual([])
  expect(renderCompositionFrame(deliveryComposition(edit),sources,3)).toHaveLength(2)
  expect(edit.layers.map(l=>l.visible)).toEqual([true,false,true])
})
it('lets a hidden channel be inspected independently',()=>{
  expect(renderCompositionFrame(deliveryComposition(edit,'matte'),sources,2)).toEqual([{jobId:'b',index:1,pass:'mask'}])
  expect(['raw','sequence','mp4','webm'].map(deliveryKind)).toEqual(['still','sequence','video','video'])
})
