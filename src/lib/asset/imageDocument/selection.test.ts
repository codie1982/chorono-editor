import { describe,it,expect } from 'vitest'
import { newImageDocument,editImageDocument } from './operations'
import { imagePixelMoveEdit,imageSelectionFromDrag,imageSelectionPoints } from './selection'
import { imageLayerMatrix } from './coordinates'
import { assertImageDocument } from './validation'
import { ImageDocumentStore } from './ImageDocumentStore'
import { acquireImageDocumentPackage,readImageDocumentPackage } from './output'

describe('image pixel selection',()=>{
  it('normalizes reverse drags, rounds outward and clips to pixel edges',()=>{
    expect(imageSelectionFromDrag({x:20.1,y:24.2},{x:-10,y:4.8},16,20)).toEqual({x:0,y:4,width:16,height:16})
    expect(imageSelectionFromDrag({x:5,y:4},{x:5,y:20},64,64)).toBeNull()
    expect(imageSelectionFromDrag({x:-20,y:-20},{x:-2,y:-2},64,64)).toBeNull()
  })
  it('converts document selection and translation through rotated, scaled groups',()=>{
    let source=newImageDocument(64,64)
    source=editImageDocument(source,{kind:'addLayer',name:'Parent',group:true})
    const id=source.layers[0].id,parent=source.layers[1]
    source=editImageDocument(source,{kind:'patchLayer',id:parent.id,patch:{transform:{...parent.transform,x:12,y:20,rotationDeg:37,scaleX:2,scaleY:.7}}})
    source=editImageDocument(source,{kind:'patchLayer',id,patch:{parentId:parent.id}})
    const selection={x:3,y:4,width:20,height:15},edit=imagePixelMoveEdit(source,id,source.frames[0],selection,{x:8.2,y:-3.7},true)!
    if(edit.kind!=='operation'||edit.operation.kind!=='pixels')throw new Error('Missing pixel edit')
    const matrix=imageLayerMatrix(source,id),delta=matrix.applyToVector(edit.operation.delta)
    expect(delta.x).toBeCloseTo(8,10);expect(delta.y).toBeCloseTo(-4,10)
    edit.operation.clip.forEach((point,i)=>{const actual=matrix.applyToPoint(point),expected=imageSelectionPoints(selection)[i];expect(actual.x).toBeCloseTo(expected.x,10);expect(actual.y).toBeCloseTo(expected.y,10)})
    expect(edit.operation.copy).toBe(true)
  })
  it('promotes only new pixel operations to v2 and restores exact snapshots with Undo',()=>{
    const source=newImageDocument(64,64),store=new ImageDocumentStore(source),selection={x:0,y:0,width:16,height:16}
    expect(imagePixelMoveEdit(source,source.layers[0].id,source.frames[0],selection,{x:.1,y:.1})).toBeNull()
    store.start();try{
      store.edit(imagePixelMoveEdit(source,source.layers[0].id,source.frames[0],selection,{x:5,y:6})!)
      const moved=store.getSnapshot();expect(moved.document.schemaVersion).toBe(2);expect(source.schemaVersion).toBe(1)
      expect(()=>assertImageDocument({...moved.document,schemaVersion:1})).toThrow()
      store.undo();expect(store.getSnapshot().document).toBe(source);expect(store.canUndo).toBe(false)
      store.redo();expect(store.getSnapshot()).toBe(moved)
    }finally{store.stop()}
  })
  it('rejects mask, group and locked edits and invalid replay inputs atomically',()=>{
    let source=newImageDocument(64,64),id=source.layers[0].id
    const edit=imagePixelMoveEdit(source,id,source.frames[0],{x:0,y:0,width:16,height:16},{x:5,y:6})!
    if(edit.kind!=='operation'||edit.operation.kind!=='pixels')throw new Error('Missing pixel edit')
    const pixels=edit.operation
    source=editImageDocument(source,{kind:'mask',id,action:'add'})
    expect(()=>editImageDocument(source,{...edit,mask:true})).toThrow(/image target/)
    expect(()=>editImageDocument(source,{...edit,operation:{...pixels,delta:{x:NaN,y:0}}})).toThrow(/Invalid/)
    const locked=editImageDocument(source,{kind:'patchLayer',id,patch:{locked:true}})
    expect(()=>editImageDocument(locked,edit)).toThrow(/Unlock/)
    const grouped=editImageDocument(source,{kind:'addLayer',name:'Group',group:true})
    expect(()=>imagePixelMoveEdit(grouped,grouped.layers[1].id,source.frames[0],{x:0,y:0,width:16,height:16},{x:1,y:1})).toThrow(/raster/)
    expect(source.schemaVersion).toBe(1)
  })
  it('round-trips versioned pixel recipes through portable source without image buffers',async()=>{
    const source=newImageDocument(64,64),edit=imagePixelMoveEdit(source,source.layers[0].id,source.frames[0],{x:0,y:0,width:16,height:16},{x:5,y:6})!
    const next=editImageDocument(source,edit),lease=await acquireImageDocumentPackage(next,[])
    try{const file=new File([lease.value],'pixels.choronoimage.json'),loaded=await readImageDocumentPackage(file);expect(loaded.document).toEqual(next);expect(loaded.assets).toEqual([])}finally{lease.release()}
  })
})
