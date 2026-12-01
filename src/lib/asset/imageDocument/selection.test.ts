import { describe,it,expect } from 'vitest'
import { newImageDocument,editImageDocument } from './operations'
import { imageLassoSelection,imageSelectionContains,translateImageSelection,imagePixelMoveEdit,imagePixelTransformEdit,imageSelectionFromDrag,imageSelectionPoints } from './selection'
import { Matrix2D } from '../../geometry/Matrix2D'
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
    let source=newImageDocument(64,64,'Test','legacy')
    source=editImageDocument(source,{kind:'addLayer',name:'Parent',group:true})
    const id=source.layers[0].id,parent=source.layers[1]
    source=editImageDocument(source,{kind:'patchLayer',id:parent.id,patch:{transform:{...parent.transform,x:12,y:20,rotationDeg:37,scaleX:2,scaleY:.7}}})
    source=editImageDocument(source,{kind:'patchLayer',id,patch:{parentId:parent.id}})
    const selection={x:3,y:4,width:20,height:15},edit=imagePixelMoveEdit(source,id,source.frames[0],selection,{x:8.2,y:-3.7},true)!
    if(edit.kind!=='operation'||edit.operation.kind!=='pixels')throw new Error('Missing pixel edit')
    const matrix=imageLayerMatrix(source,id),delta=matrix.applyToVector(edit.operation.delta)
    expect(delta.x).toBeCloseTo(8,10);expect(delta.y).toBeCloseTo(-4,10)
    if('rings' in edit.operation.clip||'kind' in edit.operation.clip)throw new Error('Expected a legacy rectangle')
    edit.operation.clip.forEach((point,i)=>{const actual=matrix.applyToPoint(point),expected=imageSelectionPoints(selection)[i];expect(actual.x).toBeCloseTo(expected.x,10);expect(actual.y).toBeCloseTo(expected.y,10)})
    expect(edit.operation.copy).toBe(true)
  })
  it('promotes only new pixel operations to v2 and restores exact snapshots with Undo',()=>{
    const source=newImageDocument(64,64,'Test','legacy'),store=new ImageDocumentStore(source),selection={x:0,y:0,width:16,height:16}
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
    let source=newImageDocument(64,64,'Test','legacy'),id=source.layers[0].id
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
    const source=newImageDocument(64,64,'Test','legacy'),edit=imagePixelMoveEdit(source,source.layers[0].id,source.frames[0],{x:0,y:0,width:16,height:16},{x:5,y:6})!
    const next=editImageDocument(source,edit),lease=await acquireImageDocumentPackage(next,[])
    try{const file=new File([lease.value],'pixels.choronoimage.json'),loaded=await readImageDocumentPackage(file);expect(loaded.document).toEqual(next);expect(loaded.assets).toEqual([])}finally{lease.release()}
  })
  it('keeps rotation and independent scales in document space through group transforms',()=>{
    let source=newImageDocument(100,100,'Test','legacy')
    source=editImageDocument(source,{kind:'addLayer',name:'Rotated parent',group:true})
    const raster=source.layers[0],group=source.layers[1],frame=source.frames[0]
    source=editImageDocument(source,{kind:'patchLayer',id:group.id,
      patch:{transform:{...group.transform,x:21,y:8,rotationDeg:23,scaleX:.8,scaleY:1.1}}})
    source=editImageDocument(source,{kind:'patchLayer',id:raster.id,patch:{parentId:group.id}})
    const rect={x:20,y:32,width:20,height:12}
    expect(imagePixelTransformEdit(source,raster.id,frame,rect,360,1,1)).toBeNull()
    expect(()=>imagePixelTransformEdit(source,raster.id,frame,rect,0,0,1)).toThrow(/scales/)
    const {edit,outline,bounds}=imagePixelTransformEdit(source,raster.id,frame,rect,90,2,.5)!
    if(edit.kind!=='operation'||edit.operation.kind!=='pixels'||!edit.operation.matrix)throw new Error('Missing affine edit')
    const layer=imageLayerMatrix(source,raster.id),local=new Matrix2D(...edit.operation.matrix)
    if('rings' in edit.operation.clip||'kind' in edit.operation.clip)throw new Error('Expected a legacy rectangle')
    const actual=layer.applyToPoint(local.applyToPoint(edit.operation.clip[0]))
    expect(actual.x).toBeCloseTo(33,10)
    expect(actual.y).toBeCloseTo(18,10)
    expect(outline[0][0].x).toBeCloseTo(actual.x,10)
    expect(outline[0][0].y).toBeCloseTo(actual.y,10)
    expect(bounds).toEqual({x:27,y:18,width:6,height:40})
    const next=editImageDocument(source,edit)
    expect(next.schemaVersion).toBe(3)
    expect(()=>assertImageDocument({...next,schemaVersion:2})).toThrow()
    const moved=imagePixelMoveEdit(next,raster.id,frame,rect,{x:1,y:1})!
    expect(editImageDocument(next,moved).schemaVersion).toBe(3)
  })

  it('round-trips affine image placements as version 3 with a validated asset dependency',async()=>{
    const source=newImageDocument(64,64,'Test','legacy'),id=source.layers[0].id,frame=source.frames[0]
    const placement={kind:'image' as const,id:'placement',assetId:'embedded',width:16,height:16,
      matrix:[1,0,0,1,20,8] as const}
    const next=editImageDocument(source,{kind:'operation',id,frame,mask:false,operation:placement})
    expect(next.schemaVersion).toBe(3)
    expect(()=>assertImageDocument({...next,schemaVersion:2})).toThrow()
    expect(()=>editImageDocument(source,{kind:'operation',id,frame,mask:false,
      operation:{...placement,matrix:[0,0,0,0,20,8]}})).toThrow()
    const asset={id:'embedded',type:'image' as const,name:'Pixel crop',url:'data:image/png;base64,AA=='}
    const lease=await acquireImageDocumentPackage(next,[asset])
    try{
      const reopened=await readImageDocumentPackage(new File([lease.value],'clipboard.choronoimage.json'))
      expect(reopened.document).toEqual(next)
      expect(reopened.assets[0]).toMatchObject(asset)
    }finally{lease.release()}
  })

  it('keeps an open freehand path as a closed compound clip through v4 edits',()=>{
    const points=[{x:1,y:1},{x:9,y:1},{x:9,y:3},{x:3,y:3},{x:3,y:9},{x:1,y:9}]
    const lasso=imageLassoSelection(points,24,24)!
    expect(imageLassoSelection([{x:0,y:0},{x:1,y:1},{x:2,y:2}],24,24)).toBeNull()
    expect(imageSelectionContains(lasso,{x:2,y:8})).toBe(true)
    expect(imageSelectionContains(lasso,{x:8,y:8})).toBe(false)
    const shifted=translateImageSelection(lasso,{x:2,y:4})
    expect(imageSelectionContains(shifted,{x:4,y:12})).toBe(true)
    expect(imageSelectionContains(shifted,{x:10,y:12})).toBe(false)
    const source=newImageDocument(24,24,'Test','legacy'),id=source.layers[0].id,frame=source.frames[0]
    const moved=editImageDocument(source,imagePixelMoveEdit(source,id,frame,lasso,{x:2,y:4})!)
    expect(moved.schemaVersion).toBe(4)
    expect(()=>assertImageDocument({...moved,schemaVersion:3})).toThrow()
    const rotate=imagePixelTransformEdit(moved,id,frame,shifted,90,1,1)!
    expect(rotate.bounds?.path?.rings).toEqual(rotate.outline)
    expect(editImageDocument(moved,rotate.edit).schemaVersion).toBe(4)
  })

  it('keeps a frozen v5 coverage reference through a pixel transform',()=>{
    const source=newImageDocument(24,24),layer=source.layers[0],frame=source.frames[0]
    const area={x:3,y:4,width:5,height:6}
    const clip={kind:'coverage' as const,assetId:'coverage',...area,matrix:[1,0,0,1,2,0] as const}
    const change=imagePixelTransformEdit(source,layer.id,frame,area,90,1,1,clip)!
    const next=editImageDocument(source,change.edit)
    expect(next.schemaVersion).toBe(5)
    const operation=next.layers[0].cels[frame].operations[0]
    expect(operation).toMatchObject({kind:'pixels',clip})
    expect(next.layers[0].transform).toEqual(layer.transform)
    expect(source.layers[0].cels[frame]).toBeUndefined()
  })

})
