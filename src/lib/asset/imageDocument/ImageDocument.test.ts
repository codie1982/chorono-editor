import { describe,it,expect } from 'vitest'
import { newImageDocument,editImageDocument,imageId } from './operations'
import { assertImageDocument,assertEditableImages,imageDocumentAssetIds } from './validation'
import { ImageDocumentStore } from './ImageDocumentStore'
import { imageDocumentFromAsset,makeApplyImageDocumentCmd } from './sceneAdapter'
import { imageLayerMatrix } from './coordinates'
import { imageBrushDabs } from './brush'
import { imageSheetLayout,acquireImageDocumentPackage } from './output'
import { emptyScene, newRectLayer } from '../../defaults'
import type { Asset } from '../../types'
import type { ImageStroke } from './types'
import { assignedLayerImageId, withLayerImage } from '../../paint/layerImage'
import { AssetIndex } from '../AssetIndex'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { setMesh2DTexture, setMesh2DTextureTransform } from '../../mesh2d'
const stroke=():ImageStroke=>({kind:'stroke',id:imageId(),mode:'paint',color:'#ff0000',size:20,opacity:.5,flow:1,hardness:.5,points:[{x:5,y:10,pressure:1},{x:50,y:10,pressure:1}]})
const bitmap:Asset={id:'original',name:'Original',type:'image',url:'data:image/png;base64,AA==',width:100,height:50}

describe('layered image document source',()=>{
  it('keeps one stroke one history entry and restores exact immutable snapshots',()=>{
    const document=newImageDocument(),store=new ImageDocumentStore(document),source=store.getSnapshot()
    store.start();try{
      store.edit({kind:'operation',id:document.layers[0].id,frame:document.frames[0],mask:false,operation:stroke()})
      const painted=store.getSnapshot();expect(painted.document.layers[0].cels[document.frames[0]].operations).toHaveLength(1)
      expect(document.layers[0].cels).toEqual({});expect(store.canUndo).toBe(true)
      store.undo();expect(store.getSnapshot()).toBe(source);expect(store.dirty).toBe(false)
      store.redo();expect(store.getSnapshot()).toBe(painted)
    }finally{store.stop()}
  })
  it('copies frame recipes with independent operation IDs and preserves registration',()=>{
    let document=newImageDocument(300,200)
    document=editImageDocument(document,{kind:'operation',id:document.layers[0].id,frame:document.frames[0],mask:false,operation:stroke()})
    document=editImageDocument(document,{kind:'mask',id:document.layers[0].id,action:'add'})
    const copy=editImageDocument(document,{kind:'addFrame',from:document.frames[0]})
    const a=copy.layers[0].cels[copy.frames[0]].operations[0],b=copy.layers[0].cels[copy.frames[1]].operations[0]
    expect(a.id).not.toBe(b.id);expect(a.kind==='stroke'&&a.points).toEqual(b.kind==='stroke'&&b.points)
    expect(copy.width).toBe(300);expect(imageSheetLayout(copy)).toMatchObject({width:600,height:200,columns:2,rows:1})
    expect(()=>editImageDocument(document,{kind:'removeFrame',id:document.frames[0]})).toThrow(/at least one/)
  })
  it('protects locks and rejects cyclic or singular source without changing input',()=>{
    let document=newImageDocument(),id=document.layers[0].id
    document=editImageDocument(document,{kind:'patchLayer',id,patch:{locked:true}})
    expect(()=>editImageDocument(document,{kind:'operation',id,frame:document.frames[0],mask:false,operation:stroke()})).toThrow(/Unlock/)
    const unlocked=editImageDocument(document,{kind:'patchLayer',id,patch:{locked:false}})
    const group=editImageDocument(unlocked,{kind:'addLayer',name:'Group',group:true}),g=group.layers.at(-1)!
    expect(()=>editImageDocument(group,{kind:'patchLayer',id:g.id,patch:{parentId:g.id}})).toThrow(/Invalid/)
    expect(()=>editImageDocument(unlocked,{kind:'patchLayer',id,patch:{transform:{...unlocked.layers[0].transform,scaleX:0}}})).toThrow(/Invalid/)
    expect(unlocked.layers[0].transform.scaleX).toBe(1)
  })
  it('preserves mask world placement across unlink/relink under nonuniform rotation',()=>{
    let document=newImageDocument(),id=document.layers[0].id
    document=editImageDocument(document,{kind:'patchLayer',id,patch:{transform:{...document.layers[0].transform,x:40,y:30,rotationDeg:37,scaleX:2,scaleY:.6}}})
    document=editImageDocument(document,{kind:'mask',id,action:'add'})
    const a=imageLayerMatrix(document,id,true).applyToPoint({x:17,y:23})
    const unlinked=editImageDocument(document,{kind:'mask',id,action:'link'}),b=imageLayerMatrix(unlinked,id,true).applyToPoint({x:17,y:23})
    expect(b.x).toBeCloseTo(a.x,10);expect(b.y).toBeCloseTo(a.y,10)
    const linked=editImageDocument(unlinked,{kind:'mask',id,action:'link'}),c=imageLayerMatrix(linked,id,true).applyToPoint({x:17,y:23})
    expect(c.x).toBeCloseTo(a.x,10);expect(c.y).toBeCloseTo(a.y,10)
  })
  it('samples identical brush dabs across subdivided input segments and bounds replay',()=>{
    const a=stroke(),first:unknown[]=[],second:unknown[]=[]
    imageBrushDabs(a,p=>first.push(p));imageBrushDabs({...a,points:[a.points[0],{x:20,y:10,pressure:1},a.points[1]]},p=>second.push(p))
    expect(second).toEqual(first)
    expect(()=>imageBrushDabs({...a,size:.1,points:[a.points[0],{x:1000000,y:10,pressure:1}]},()=>{})).toThrow(/samples/)
  })
  it('validates masks, source IDs, invalid operations and bounded frame/atlas counts',()=>{
    const document=newImageDocument()
    expect(()=>assertImageDocument({...document,width:Infinity})).toThrow()
    expect(()=>assertImageDocument({...document,frames:['__proto__']})).toThrow()
    expect(()=>assertImageDocument({...document,frames:Array.from({length:65},()=>imageId())})).toThrow()
    expect(()=>imageSheetLayout({...document,width:2048,height:2048,frames:Array.from({length:64},()=>imageId())})).toThrow(/sheet/)
    const bad={...stroke(),clip:[{x:0,y:0}]}
    expect(()=>editImageDocument(document,{kind:'operation',id:document.layers[0].id,frame:document.frames[0],mask:false,operation:bad})).toThrow()
  })
  it('detaches bitmap source from its preview, protects dependencies and round-trips editable scene data',()=>{
    const draft=imageDocumentFromAsset(bitmap,[bitmap]),sourceId=imageDocumentAssetIds(draft.document)[0]
    expect(sourceId).not.toBe(bitmap.id);expect(draft.assets[0].url).toBe(bitmap.url)
    const scene={...emptyScene(),layers:[],assets:[bitmap]},result=makeApplyImageDocumentCmd(scene,draft.document,draft.assets,'blob:preview',100,{replaceId:bitmap.id,addLayer:true})
    const next=result.command.execute(scene),source=next.assets.find(a=>a.id===sourceId)!
    expect(source.url).toBe(bitmap.url);expect(next.assets.find(a=>a.id===bitmap.id)!.editableImage).toBe(draft.document)
    const index=new AssetIndex();index.build(next.layers,next.composition,next.assets)
    expect(index.isOrphan(sourceId)).toBe(false);expect(index.getSourceDocumentOwners(sourceId)).toEqual([bitmap.id])
    expect(parseSceneJson(JSON.stringify(next)).assets.find(a=>a.id===bitmap.id)!.editableImage).toEqual(draft.document)
    expect(()=>assertEditableImages(next.assets.filter(a=>a.id!==sourceId))).toThrow(/missing/)
    expect(result.command.undo(next)).toBe(scene)
  })
  it('keeps the linked layer and editable source after five saves, a copy and a reopen', () => {
    const initial = { ...emptyScene(), layers: [], assets: [] }
    const draft = newImageDocument(32, 16, 'Linked')
    const url = bitmap.url
    const first = makeApplyImageDocumentCmd(initial, draft, [], url, 1, { addLayer: true })
    let scene = first.command.execute(initial)
    for (let i = 1; i <= 5; i++) {
      const edit = makeApplyImageDocumentCmd(scene, { ...draft, name: 'Version ' + i }, [], url, i, { replaceId: first.assetId })
      scene = edit.command.execute(scene)
      expect(scene.assets).toHaveLength(1)
      expect(scene.layers[0].image?.assetId).toBe(first.assetId)
    }
    const copy = makeApplyImageDocumentCmd(scene, { ...draft, id: imageId(), name: 'Copy' }, [], url, 1)
    const reopened = parseSceneJson(JSON.stringify(copy.command.execute(scene)))
    expect(reopened.layers[0].image?.assetId).toBe(first.assetId)
    expect(reopened.assets.find(item => item.id === first.assetId)?.editableImage?.name).toBe('Version 5')
    expect(reopened.assets.find(item => item.id === copy.assetId)?.editableImage?.id).not.toBe(draft.id)
  })
  it('keeps source resolution and updates every reference in one bound Apply', () => {
    const wide = { ...bitmap, width: 3840, height: 2160 }
    const draft = imageDocumentFromAsset(wide, [wide])
    expect(draft.document).toMatchObject({ width: 3840, height: 2160 })
    const layers = [withLayerImage(newRectLayer(), wide.id), withLayerImage(newRectLayer(), wide.id)]
    const scene = { ...emptyScene(), layers, assets: [wide] }
    const result = makeApplyImageDocumentCmd(scene, draft.document, draft.assets, 'blob:updated', 100,
      { replaceId: wide.id, targetLayerId: layers[0].id })
    const resultScene = result.command.execute(scene)
    expect(resultScene.layers.map(assignedLayerImageId)).toEqual([wide.id, wide.id])
    expect(resultScene.assets.find(asset => asset.id === wide.id)).toMatchObject({ url: 'blob:updated', editableImage: draft.document })
    expect(result.command.undo(resultScene)).toBe(scene)
    expect(() => imageDocumentFromAsset({ ...wide, width: 4097 }, [])).toThrow(/original resolution/)
  })
  it('creates and assigns a transparent static image in one undoable operation', () => {
    const layer = newRectLayer(), source = { ...emptyScene(), layers: [layer] }
    const image = newImageDocument(320, 125, 'New fill')
    const result = makeApplyImageDocumentCmd(source, image, [], 'blob:new-image', 100, { targetLayerId: layer.id })
    const next = result.command.execute(source)
    expect(next.layers).toHaveLength(1)
    expect(assignedLayerImageId(next.layers[0])).toBe(result.assetId)
    expect(next.assets[0].editableImage).toBe(image)
    expect(result.command.undo(next)).toBe(source)
  })
  it('applies a sprite through the existing fixed-grid playback contract and refuses shared type changes',()=>{
    let document=newImageDocument(64,48);document=editImageDocument(document,{kind:'addFrame',from:document.frames[0]})
    const source=emptyScene(),result=makeApplyImageDocumentCmd(source,document,[],'blob:sheet',100,{addLayer:true}),next=result.command.execute(source)
    expect(next.layers.at(-1)).toMatchObject({type:'frameSequence',size:{width:64,height:48},frameSequence:{frameCount:2,columns:2,rows:1,fps:12}})
    const index=new AssetIndex();index.build(next.layers,next.composition,next.assets)
    expect(index.getLayerIds(result.assetId)).toEqual([result.layerId]);expect(index.isOrphan(result.assetId)).toBe(false)
    expect(()=>makeApplyImageDocumentCmd({...source,assets:[bitmap]},document,[],'blob:sheet',100,{replaceId:bitmap.id})).toThrow(/New asset/)
  })
  it('embeds original sources in the standalone package without flattening recipes',async()=>{
    const source=imageDocumentFromAsset(bitmap,[bitmap]),output=await acquireImageDocumentPackage(source.document,source.assets)
    try{const data=JSON.parse(await output.value.text());expect(data.format).toBe('chorono-image');expect(data.document).toEqual(source.document);expect(data.assets[0].url).toBe(bitmap.url)}finally{output.release()}
  })
  it('upgrades a legacy recipe once and preserves v5 while applying compound paths',()=>{
    const legacy=newImageDocument(8,8,'Legacy','legacy'),store=new ImageDocumentStore(legacy)
    const id=legacy.layers[0].id,frame=legacy.frames[0]
    store.edit({kind:'upgrade'})
    const upgraded=store.getSnapshot().document
    expect(upgraded).toMatchObject({schemaVersion:5,blendSpace:'display-srgb-v1',frames:[frame],layers:[{id,blend:'normal',fill:1}]})
    store.undo();expect(store.getSnapshot().document).toBe(legacy)
    store.redo();expect(store.getSnapshot().document).toBe(upgraded)
    store.edit({kind:'operation',id,frame,mask:false,operation:{...stroke(),clip:{rings:[[{x:0,y:0},{x:2,y:0},{x:2,y:2}]]}}})
    expect(store.getSnapshot().document.schemaVersion).toBe(5)
  })
  it('remaps coverage assets when applying a document sharing an older conflicting dependency',()=>{
    let doc=newImageDocument(2,2),id=doc.layers[0].id
    doc=editImageDocument(doc,{kind:'mask',id,action:'add'})
    const asset:Asset={...bitmap,id:'coverage',width:2,height:2}
    const reference={kind:'coverage' as const,assetId:asset.id,x:0,y:0,width:2,height:2}
    doc=editImageDocument(doc,{kind:'patchLayer',id,patch:{mask:{...doc.layers[0].mask!,base:reference}}})
    const scene={...emptyScene(),assets:[{...asset,url:'data:image/png;base64,AAA='}]}
    const result=makeApplyImageDocumentCmd(scene,doc,[asset],'blob:preview',16)
    const applied=result.command.execute(scene),saved=applied.assets.find(item=>item.id===result.assetId)!.editableImage!
    expect(imageDocumentAssetIds(saved)).toHaveLength(1)
    expect(imageDocumentAssetIds(saved)[0]).not.toBe(asset.id)
    expect(doc.layers[0].mask!.base).toBe(reference)
    assertEditableImages(applied.assets)
  })
  it('publishes a scoped Mesh2D copy or updates the shared asset with stable bindings',()=>{
    const mesh=setMesh2DTextureTransform(setMesh2DTexture(newStructuredGridMesh2DLayer(),bitmap.id,'nearest'),{offsetX:12})
    const other=setMesh2DTexture(newStructuredGridMesh2DLayer(),bitmap.id)
    const scene={...emptyScene(),layers:[mesh,other],assets:[bitmap]}
    const doc=newImageDocument(4,4)
    const copy=makeApplyImageDocumentCmd(scene,doc,[],'blob:mesh-copy',32,
      {meshTexture:{layerId:mesh.id,expectedAssetId:bitmap.id}})
    const next=copy.command.execute(scene)
    expect(next.layers[0].mesh2d?.appearance).toEqual({...mesh.mesh2d?.appearance,textureAssetId:copy.assetId})
    expect(next.layers[0].mesh2d?.geometry).toBe(mesh.mesh2d?.geometry)
    expect(next.layers[1]).toBe(other)
    expect(copy.command.undo(next)).toBe(scene)
    expect(()=>makeApplyImageDocumentCmd(scene,doc,[],'blob:mesh-copy',32,
      {meshTexture:{layerId:mesh.id,expectedAssetId:'wrong'}})).toThrow(/Mesh2D/)
    const shared=makeApplyImageDocumentCmd(scene,doc,[],'blob:shared-texture',32,{replaceId:bitmap.id})
    const updated=shared.command.execute(scene)
    expect(shared.assetId).toBe(bitmap.id)
    expect(updated.assets.find(asset=>asset.id===bitmap.id)).toMatchObject({url:'blob:shared-texture',editableImage:doc})
    expect(updated.layers[0]).toBe(mesh)
    expect(updated.layers[1]).toBe(other)
    expect(shared.command.undo(updated).assets[0]).toBe(bitmap)
  })
})
