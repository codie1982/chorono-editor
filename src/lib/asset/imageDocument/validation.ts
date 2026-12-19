import { assertSceneGuides } from '../../geometry/guides/sceneGuideData'
import type { Asset } from '../../types'
import { IMAGE_CLIP_VERTEX_LIMIT,type LayeredImageDocument } from './types'
import { IMAGE_BLEND_MODES } from './f1/blend'
import { assertImageEffect } from './f1/effects'
import { imageDocumentSources } from './sourceReferences'
export const IMAGE_DOCUMENT_LIMITS = Object.freeze({dimension:4096,animatedDimension:2048,layers:64,frames:64,operations:10000,points:100000,sourceChars:12*1024**2})
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const finite=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&!['__proto__','prototype','constructor'].includes(v)
/** Validate an invertible Canvas2D affine within the image source limits. */
function affine(value:unknown):boolean {
  return Array.isArray(value)&&value.length===6&&value.every(v=>finite(v,-1000000,1000000))
    &&Math.abs(value[0]*value[3]-value[1]*value[2])>=1e-9
}
/** Check finite cel vertices within the same coordinate limit as strokes. */
function clipPoint(p:unknown):boolean {
  return record(p)&&finite(p.x,-1000000,1000000)&&finite(p.y,-1000000,1000000)
}
function fail():never {throw new Error('Invalid or oversized layered image source.')}
const legacyBlends=new Set(['source-over','multiply','screen'])
const f1Blends=new Set<unknown>(IMAGE_BLEND_MODES)
const blendSpaces=new Set<unknown>(['display-srgb-v1','linear-srgb-v1'])

/** Validate bounded, immutable alpha dependency coordinates in document px. */
function assertCoverage(value:unknown):void {
  if(!record(value)||value.kind!=='coverage'||!id(value.assetId)
    ||!finite(value.x,-1000000,1000000)||!Number.isInteger(value.x)
    ||!finite(value.y,-1000000,1000000)||!Number.isInteger(value.y)
    ||!finite(value.width,1,2048)||!Number.isInteger(value.width)
    ||!finite(value.height,1,2048)||!Number.isInteger(value.height)
    ||value.matrix!==undefined&&!affine(value.matrix))fail()
}
/** Validate untrusted document source before history, drawing or output. Limits
 * bound replay work; cyclic/missing parents, duplicate IDs and malformed masks
 * fail atomically. Empty documents/cels and transparent canvases are supported. */
export function assertImageDocument(value:unknown):asserts value is LayeredImageDocument {
  if(!record(value)||![1,2,3,4,5].includes(Number(value.schemaVersion))||typeof value.schemaVersion!=='number'||!id(value.id)||typeof value.name!=='string'||value.name.length>200
    ||!finite(value.width,1,IMAGE_DOCUMENT_LIMITS.dimension)||!Number.isInteger(value.width)
    ||!finite(value.height,1,IMAGE_DOCUMENT_LIMITS.dimension)||!Number.isInteger(value.height)
    ||!finite(value.fps,1,60)||!Array.isArray(value.frames)||!value.frames.length||value.frames.length>64||!value.frames.every(id)
    ||new Set(value.frames).size!==value.frames.length||!Array.isArray(value.layers)||value.layers.length>64)fail()
  const version=value.schemaVersion, modern=version===5
  if(modern?!blendSpaces.has(value.blendSpace):value.blendSpace!==undefined)fail()
  if(value.frameHolds!==undefined){
    if(!record(value.frameHolds))fail()
    let total=value.frames.length
    for(const [frame,ticks] of Object.entries(value.frameHolds)){
      if(!value.frames.includes(frame)||!finite(ticks,1,60)||!Number.isInteger(ticks))fail()
      total+=ticks-1
    }
    if(total>256)throw Error('Sprite playback supports at most 256 ticks.')
  }
  if(value.frames.length>1 && ((value.width as number)>IMAGE_DOCUMENT_LIMITS.animatedDimension || (value.height as number)>IMAGE_DOCUMENT_LIMITS.animatedDimension)) {
    throw new Error('Sprite frames support at most 2048 × 2048 pixels.')
  }
  assertSceneGuides(value.editorGuides)
  if(value.editorGuides?.guides.some(guide=>!Number.isInteger(guide.position)))throw new Error('Texture guides require integer document-pixel positions.')
  const frames=new Set(value.frames as string[]),layers=new Map<string,Record<string,unknown>>(),ids=new Set<string>();let operations=0,points=0,clipVertices=0
  const assertCel=(cel:unknown,mask:boolean)=>{
      if(!record(cel)||!Array.isArray(cel.operations))fail()
      for(const op of cel.operations){
        if(++operations>10000||!record(op)||!id(op.id)||ids.has(op.id))fail();ids.add(op.id)
        if(op.clip!==undefined){
          if(op.kind==='image')fail()
          if(Array.isArray(op.clip)){
            if(op.clip.length!==4||!op.clip.every(clipPoint))fail()
          }else if(record(op.clip)&&op.clip.kind==='coverage'){
            if(!modern)fail()
            assertCoverage(op.clip)
          }else{
            if(version<4||!record(op.clip)
              ||!Array.isArray(op.clip.rings)||!op.clip.rings.length||op.clip.rings.length>IMAGE_CLIP_VERTEX_LIMIT/3)fail()
            let vertices=0
            for(const ring of op.clip.rings){
              if(!Array.isArray(ring)||ring.length<3||(vertices+=ring.length)>IMAGE_CLIP_VERTEX_LIMIT||!ring.every(clipPoint))fail()
            }
            if((clipVertices+=vertices)>IMAGE_DOCUMENT_LIMITS.points)fail()
          }
        }
        if(op.kind==='pixels'){
          if(value.schemaVersion===1||mask||op.clip===undefined||!record(op.delta)
            ||!finite(op.delta.x,-1000000,1000000)||!finite(op.delta.y,-1000000,1000000)||typeof op.copy!=='boolean'
            ||op.matrix!==undefined&&((value.schemaVersion===1||value.schemaVersion===2)||!affine(op.matrix)))fail()
          continue
        }
        if(op.kind==='fill'){if(!['paint','erase'].includes(String(op.mode))||!/^#[0-9a-f]{6}$/i.test(String(op.color))||!finite(op.opacity,0,1))fail();continue}
        if(op.kind==='image'&&!mask){
          if(!id(op.assetId)||!finite(op.width,1,16384)||!finite(op.height,1,16384)
            ||op.matrix!==undefined&&((value.schemaVersion===1||value.schemaVersion===2)||!affine(op.matrix)))fail()
          continue
        }
        if(op.kind!=='stroke'||!['paint','erase'].includes(String(op.mode))||!/^#[0-9a-f]{6}$/i.test(String(op.color))
          ||!finite(op.size,.1,1024)||!finite(op.opacity,0,1)||!finite(op.flow,.01,1)||!finite(op.hardness,0,1)||!Array.isArray(op.points)||!op.points.length||op.points.length>4096)fail()
        for(const p of op.points){if(++points>100000||!record(p)||!finite(p.x,-1000000,1000000)||!finite(p.y,-1000000,1000000)||!finite(p.pressure,.01,1))fail()}
      }
  }
  const cels=(input:unknown,mask=false)=>{
    if(!record(input))fail()
    for(const [frame,cel] of Object.entries(input)){
      if(!frames.has(frame))fail()
      assertCel(cel,mask)
    }
  }
  for(const layer of value.layers){
    if(!record(layer)||!id(layer.id)||layers.has(layer.id)||!['raster','group'].includes(String(layer.kind))||typeof layer.name!=='string'||layer.name.length>200
      ||typeof layer.visible!=='boolean'||typeof layer.locked!=='boolean'||!finite(layer.opacity,0,1)
      ||!(modern?f1Blends.has(layer.blend):legacyBlends.has(String(layer.blend)))
      ||!record(layer.transform)||!['x','y','rotationDeg','scaleX','scaleY','anchorX','anchorY'].every(k=>finite((layer.transform as Record<string,unknown>)[k],-1000000,1000000)))fail()
    if(Math.abs(Number(layer.transform.scaleX)*Number(layer.transform.scaleY))<1e-9)fail()
    if(!modern&&[layer.fill,layer.blendSpace,layer.dissolveSeed,layer.effects].some(field=>field!==undefined))fail()
    if(layer.fill!==undefined&&!finite(layer.fill,0,1)||layer.blendSpace!==undefined&&!blendSpaces.has(layer.blendSpace)
      ||layer.dissolveSeed!==undefined&&(!finite(layer.dissolveSeed,0,0xffffffff)||!Number.isInteger(layer.dissolveSeed)))fail()
    if(layer.effects!==undefined){
      if(!Array.isArray(layer.effects)||layer.effects.length>32)fail()
      for(const effect of layer.effects){
        if(!record(effect)||!id(effect.id)||ids.has(effect.id))fail()
        assertImageEffect(effect)
        ids.add(effect.id)
      }
    }
    layers.set(layer.id,layer);cels(layer.cels)
    if(layer.mask!==undefined){const m=layer.mask;if(!record(m)||!['enabled','inverted','linked'].every(k=>typeof m[k]==='boolean')||!finite(m.feather,0,100)
      ||!affine(m.matrix))fail()
      cels(m.cels,true)
      if(!modern&&[m.density,m.scope,m.base,m.frameBases,m.allCel].some(field=>field!==undefined))fail()
      if(m.scope!==undefined&&!['all','frame'].includes(String(m.scope))||m.density!==undefined&&!finite(m.density,0,1))fail()
      if(m.scope==='all'){
        if(Object.keys(m.cels as object).length||m.frameBases!==undefined)fail()
        if(m.base!==undefined)assertCoverage(m.base)
        if(m.allCel!==undefined)assertCel(m.allCel,true)
      }else{
        if(m.base!==undefined||m.allCel!==undefined)fail()
        if(m.frameBases!==undefined){
          if(!record(m.frameBases))fail()
          for(const [frame,base] of Object.entries(m.frameBases)){
            if(!frames.has(frame))fail()
            assertCoverage(base)
          }
        }
      }
    }
  }
  for(const layer of Array.from(layers.values())){const seen=new Set<string>([String(layer.id)]);let p=layer.parentId
    while(p!==undefined){if(!id(p)||seen.has(p)||seen.size>=8||layers.get(p)?.kind!=='group')fail();seen.add(p);p=layers.get(p)!.parentId}
  }
}
/** Enumerate source-image dependencies once, retaining even hidden/cel sources.
 * Rendered preview assets are not recursively sampled as editable documents. */
export function imageDocumentAssetIds(document:LayeredImageDocument):string[] {
  return Array.from(new Set(Array.from(imageDocumentSources(document),source=>source.assetId)))
}
/** Validate source references at a package/scene boundary; unrelated assets are
 * allowed. Preview-only consumers may ignore authoring source after admission. */
export function assertImageDocumentAssets(document:LayeredImageDocument,assets:readonly Asset[]):void {
  assertImageDocument(document)
  const index=new Map(assets.map(a=>[a.id,a]));for(const source of Array.from(imageDocumentSources(document))){
    const a=index.get(source.assetId);if(!a||!['image','spriteSheet','svg'].includes(a.type)||typeof a.url!=='string')throw new Error('An editable image source is missing: '+source.assetId)
    if(source.kind==='coverage'&&(a.type!=='image'||a.width!==source.width||a.height!==source.height
      ||!a.url.startsWith('blob:')&&!a.url.startsWith('data:image/png;base64,')))throw new Error('Invalid alpha coverage source: '+source.assetId)
  }
}
/** Validate additive authoring records without changing legacy scene assets. */
export function assertEditableImages(assets:readonly Asset[]):void {for(const a of assets)if(a.editableImage)assertImageDocumentAssets(a.editableImage,assets)}
