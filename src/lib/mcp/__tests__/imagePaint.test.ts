import {it,expect} from 'vitest'
import {fakeEditor} from './support/fakeEditor'
import {proposedEdit} from '../image/edits'
import {newImageDocument} from '../../asset/imageDocument/operations'

it('keeps one stroke atomic, maps layer placement and rejects cancellation and bad input',async()=>{
  const document=newImageDocument(16,16)
  const layer=document.layers[0]
  layer.transform.x=2
  const request={kind:'stroke',layerId:layer.id,color:'#abcdef',points:[{x:4,y:5,pressure:.25},{x:6,y:6}],size:3,erase:true}
  const result=await proposedEdit({document,assets:[]},request)
  expect(result.layers[0].cels[document.frames[0]].operations).toMatchObject([{mode:'erase',points:[{x:2,pressure:.25},{x:4,pressure:1}]}])
  await expect(proposedEdit({document,assets:[]},request,AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'})
  expect(layer.cels).toEqual({})
})
it('uses the same private color stack in native MCP and QuickJS and preserves revision on rejection',async()=>{
  const app=fakeEditor()
  try {
    const {draftId,layers}=await app.call('open_image_document',{})
    const layerId=layers[0].id
    const edit=(draftRevision:number,fields:object)=>app.call('edit_image_document',{draftId,draftRevision,edit:{layerId,...fields}})
    const stroke={kind:'stroke',points:[{x:5,y:8}],color:'#ff2200',size:6}
    await expect(edit(0,{...stroke,flow:0})).rejects.toThrow()
    await edit(0,stroke)
    const first=await edit(1,{kind:'levels',params:{outWhite:.8}})
    const effectId=first.layers[0].effects[0].id
    await expect(edit(2,{kind:'levels',effectId,params:{inWhite:0}})).rejects.toThrow()
    const input={draftId,draftRevision:2,edit:{kind:'levels',effectId,layerId,params:{gamma:2},channel:2}}
    const updated=await app.call('run_script',{code:'scene.image.edit('+JSON.stringify(input)+')'})
    expect(updated.layers[0].effects).toMatchObject([{id:effectId,params:{outWhite:.8},channels:{green:{gamma:2}}}])
    const undo=await app.call('edit_image_document',{draftId,draftRevision:3,edit:{kind:'undo'}})
    expect(undo.layers).toEqual(first.layers)
  }finally{await app.close()}
})

it('edits cels by stable frame and layer keys, holding and removing frames without renumbering',async()=>{
  const app=fakeEditor()
  try {
    const {draftId,layers,frame:from}=await app.call('open_image_document',{})
    const layerId=layers[0].id
    const edit=(draftRevision:number,edit:object)=>app.call('edit_image_document',{draftId,draftRevision,edit})
    await edit(0,{kind:'fill',color:'#eeeeee',layerId})
    const {frame:second}=await edit(1,{kind:'addFrame'})
    const {frame:third}=await edit(2,{kind:'addFrame'})
    await edit(3,{kind:'copyCel',from,frameId:second,layerId})
    await expect(edit(4,{kind:'moveCel',from,frameId:second,layerId})).rejects.toThrow(/occupied/)
    await edit(4,{kind:'moveCel',from:second,frameId:third,layerId})
    await edit(5,{kind:'setFps',fps:20})
    const held=await edit(6,{kind:'setFrameDuration',frameId:third,ticks:3})
    expect(held.frameInfo[2]).toEqual({id:third,ticks:3,durationMs:150})
    const duplicate=await edit(7,{kind:'duplicateLayer',layerId})
    const removed=await edit(8,{kind:'removeFrame',frameId:second})
    expect(removed.layers[1].cels).toEqual(duplicate.layers[1].cels)
    expect(removed.layers[0].cels.map((c:{frameId:string})=>c.frameId)).toEqual([from,third])
    await expect(edit(9,{kind:'copyCel',from:second,frameId:third,layerId})).rejects.toThrow()
    const moved=await edit(9,{kind:'moveFrame',frameId:third,direction:-1})
    expect(moved.frames).toEqual([third,from])
  }finally{await app.close()}
})
