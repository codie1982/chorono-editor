import type { Asset,ChronoScene,Layer } from '../../types'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { assignSceneLayerImage } from '../../editor/commands-image-paint'
import type { LayeredImageDocument } from './types'
import { newImageDocument,editImageDocument,imageId } from './operations'
import { assertImageDocumentAssets,imageDocumentAssetIds,IMAGE_DOCUMENT_LIMITS } from './validation'
import { imageSheetLayout } from './output'
import { newImageLayer } from '../../defaults'
import { buildSpriteGrid } from '../../frameSequence/spriteGrid'
import { remapImageDocumentSources } from './sourceReferences'
import { setMesh2DTexture } from '../../mesh2d'

/** Source-safe draft entry: an ordinary bitmap becomes a separate dependency
 * asset so applying its flattened preview never makes the recipe read itself.
 * Existing editable records reopen directly; original pixels stay immutable. */
export function imageDocumentFromAsset(asset:Asset|undefined,assets:Asset[]){
  if(!asset)return {document:newImageDocument(),assets:[] as Asset[]}
  if(asset.editableImage){assertImageDocumentAssets(asset.editableImage,assets);return {document:asset.editableImage,assets:assets.filter(a=>imageDocumentAssetIds(asset.editableImage!).includes(a.id))}}
  if(!['image','spriteSheet'].includes(asset.type))throw new Error('Import a plain image or reopen an editable sprite sheet.')
  const dependency:Asset={...asset,id:imageId(),name:asset.name+' · source',editableImage:undefined}
  const width=asset.width ?? 512,height=asset.height ?? 512
  if(width>IMAGE_DOCUMENT_LIMITS.dimension||height>IMAGE_DOCUMENT_LIMITS.dimension) throw new Error('Texture Edit supports static images up to 4096 × 4096 pixels at their original resolution.')
  let document=newImageDocument(width,height,asset.name)
  document=editImageDocument(document,{kind:'operation',id:document.layers[0].id,frame:document.frames[0],mask:false,operation:{kind:'image',id:imageId(),assetId:dependency.id,width:document.width,height:document.height}})
  return {document,assets:[dependency]}
}
/** Build one atomic publication of source, flattened preview and optional native
 * layer. Shared replacement is explicit; incompatible consumer/layout changes
 * fail instead of turning ordinary image/UV references into a sprite atlas.
 * Borrowed source URLs must stay leased until the main editor adopts this result. */
export function makeApplyImageDocumentCmd(scene:ChronoScene,document:LayeredImageDocument,dependencies:Asset[],url:string,encodedBytes:number,options:{replaceId?:string;addLayer?:boolean;targetLayerId?:string;meshTexture?:{layerId:string;expectedAssetId:string}}={}):{command:EditorCommand;assetId:string;layerId?:string}{
  assertImageDocumentAssets(document,dependencies)
  const used=new Set(imageDocumentAssetIds(document));dependencies=dependencies.filter(a=>used.has(a.id))
  const remap=new Map(dependencies.filter(a=>scene.assets.some(old=>old.id===a.id&&old.url!==a.url)).map(a=>[a.id,imageId()]))
  if(remap.size){document=remapImageDocumentSources(document,remap);dependencies=dependencies.map(a=>({...a,id:remap.get(a.id)??a.id}))}
  const sprite=document.frames.length>1,layout=sprite?imageSheetLayout(document):{width:document.width,height:document.height,columns:1,rows:1,frameCount:1}
  if(options.targetLayerId && (sprite || options.addLayer || options.meshTexture)) throw new Error('A scene image assignment requires a single static image.')
  const previous=options.replaceId?scene.assets.find(a=>a.id===options.replaceId):undefined
  if(options.replaceId&&!previous)throw new Error('The target image asset was removed.')
  if(previous&&previous.type!==(sprite?'spriteSheet':'image'))throw new Error('Use New asset when switching image/sprite format.')
  if(previous&&sprite&&(previous.width!==layout.width||previous.height!==layout.height||previous.editableImage?.width!==document.width||previous.editableImage?.height!==document.height))throw new Error('Sprite layout changed. Apply as a new asset to preserve existing references.')
  const meshTarget=options.meshTexture
  const mesh=meshTarget&&scene.layers.find(layer=>layer.id===meshTarget.layerId)
  if(meshTarget&&(sprite||previous||!mesh||mesh.mesh2d?.appearance?.kind!=='texture'
    ||mesh.mesh2d.appearance.textureAssetId!==meshTarget.expectedAssetId))throw new Error('The Mesh2D texture target changed or requires a single-frame copy.')
  const asset:Asset={id:previous?.id??imageId(),name:document.name,type:sprite?'spriteSheet':'image',url,width:layout.width,height:layout.height,
    editableImage:document,storage:{mode:'embedded'},metadata:{filesize:encodedBytes}}
  for(const dependency of dependencies){const existing=scene.assets.find(a=>a.id===dependency.id);if(existing&&existing.url!==dependency.url)throw new Error('An image dependency changed. Reopen the current source.')}
  const config=()=>buildSpriteGrid(asset.id,{imageWidth:layout.width,imageHeight:layout.height,columns:layout.columns,rows:layout.rows,frameCount:layout.frameCount,fps:document.fps})
  const layer:Layer|undefined=options.addLayer?{...newImageLayer(asset.id,document.width,document.height),name:document.name,...(sprite?{type:'frameSequence',image:undefined,frameSequence:config()}:{} )}:undefined
  const dependencyIds=new Set(scene.assets.map(a=>a.id))
  const next:ChronoScene={...scene,assets:[...scene.assets.filter(a=>a.id!==asset.id),...dependencies.filter(a=>!dependencyIds.has(a.id)),asset],
    layers:[...scene.layers.map(l=>l===mesh?setMesh2DTexture(l,asset.id):previous&&l.frameSequence?.assetId===previous.id?{...l,frameSequence:{...l.frameSequence,...config(),loop:l.frameSequence.loop,objectFit:l.frameSequence.objectFit}}:l),...(layer?[layer]:[])]}
  const committed=options.targetLayerId ? assignSceneLayerImage(next,options.targetLayerId,asset.id) : next
  return {assetId:asset.id,layerId:options.targetLayerId ?? mesh?.id ?? layer?.id,command:{label:'Apply layered image',analyticsCommand:'edit_texture',execute:current=>{if(current!==scene)throw new Error('Scene changed before image Apply. Try again.');return committed},undo:()=>scene}}
}
