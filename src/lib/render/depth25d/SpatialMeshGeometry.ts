import { BufferGeometry,BufferAttribute,CanvasTexture,MeshBasicMaterial,DoubleSide,LinearFilter,NearestFilter,RepeatWrapping,SRGBColorSpace } from 'three'
import type { Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { getLayerValue } from '../../evaluator'
import type { AssetElementMap } from '../../asset/visual/AssetElementMap'
import type { CanvasSurfaceProvider } from '../resources/CanvasSurfacePool'
import { SpatialMesh } from '../../mesh2d/spatial25d/SpatialMesh'
import { resolveMesh2DTexturePlacement,mesh2DTextureSourceDimensions,mesh2DTextureSourcePoint,mesh2DTextureTriangleBasis } from '../../mesh2d/Mesh2DTextureMapping'
import { resolveRenderColor } from '../materializeOverrides'
import { buildEffectsFilter } from '../../types'

/** Pre-admission CPU recipe. Borrowed media stays owned by the media session;
 * GPU/Canvas objects are created only by acquireSpatialMeshDraw after admission. */
export interface SpatialMeshDrawPlan {layer:Layer;image?:CanvasImageSource;width:number;height:number;bytes:number}
/** UV textures and solid fills are explicit first capabilities. Screen-space
 * effects/masks would need spatial isolation; they are refused, never flattened.
 * Geometry bytes include XYZ/UV/index streams, separate from texture storage. */
export function planSpatialMeshDraw(layer:Layer,assets:AssetElementMap):SpatialMeshDrawPlan{
  if(layer.masks?.length||layer.effectsChain?.some(e=>e.enabled)||buildEffectsFilter(layer.effects)!=='none')throw new Error('Vertex Z requires a UV texture or solid fill without screen-space masks/effects. Bake the appearance to a UV texture first.')
  const mesh=layer.mesh2d!,image=mesh.appearance?.kind==='texture'?assets.get(mesh.appearance.textureAssetId??''):undefined
  const size=image?mesh2DTextureSourceDimensions(image):null
  if(!size&&layer.style?.fill&& !['solid','none'].includes(layer.style.fill.type))throw new Error('Vertex Z supports a mesh UV texture or solid fill. Bake this paint to a UV texture first.')
  const padding=mesh.geometry.textureWrap==='repeat'?0:2
  const width=size?size.width+padding:3,height=size?size.height+padding:3
  return {layer,image:size?image:undefined,width,height,bytes:width*height*4+mesh.geometry.topology.vertexIds.length*20+mesh.geometry.topology.triangleIndices.length*4}
}
/** Acquire one UV-faithful XYZ draw in local pixels. The shared surface budget
 * owns a one-pixel transparent image border (outside UVs remain transparent,
 * matching Canvas drawImage clipping). Repeated images use the unpadded
 * image dimensions and the GPU repeat sampler. Texture placement uses the existing UV
 * mapping helper, including offsets/fit/flips and skinned rest reference bounds.
 * No silhouette capture loses hidden/overlapping UV triangles. Caller releases
 * every acquired resource via dispose, including construction failures. */
export function acquireSpatialMeshDraw(plan:SpatialMeshDrawPlan,overrides:OverrideMap,surfaces:CanvasSurfaceProvider):{geometry:BufferGeometry;material:MeshBasicMaterial;dispose():void}{
  const lease=surfaces.acquire(plan.width,plan.height),layer=plan.layer,mesh=layer.mesh2d!,geometry=new BufferGeometry()
  let texture:CanvasTexture|undefined,material:MeshBasicMaterial|undefined
  const dispose=()=>{material?.dispose();texture?.dispose();geometry.dispose();lease.release()}
  try{
    const positions=new Float32Array(mesh.geometry.topology.vertexIds.length*3),uv=new Float32Array(mesh.geometry.topology.vertexIds.length*2),c=lease.context
    new SpatialMesh(mesh).writePositions(positions)
    c.clearRect(0,0,plan.width,plan.height)
    let textured=false
    const repeat=mesh.geometry.textureWrap==='repeat',border=repeat?0:1
    if(plan.image){
      c.drawImage(plan.image,border,border)
      const sourceWidth=plan.width-border*2,sourceHeight=plan.height-border*2,placement=resolveMesh2DTexturePlacement(mesh.geometry,sourceWidth,sourceHeight,mesh.appearance?.textureTransform)
      if(!placement)throw new Error('Invalid spatial mesh UV texture placement.')
      const indices=mesh.geometry.topology.triangleIndices
      textured=true
      for(let i=0;i<indices.length;i+=3)if(!mesh2DTextureTriangleBasis(mesh.geometry,indices.slice(i,i+3),placement)){textured=false;break}
      for(let i=0;i<uv.length/2&&textured;i++){
        const p=mesh2DTextureSourcePoint(mesh.geometry,i,placement)
        uv[i*2]=(p.x+border)/plan.width;uv[i*2+1]=1-(p.y+border)/plan.height
        if(!Number.isFinite(uv[i*2])||!Number.isFinite(uv[i*2+1]))throw new Error('Spatial UV exceeds render precision.')
      }
    }
    if(!textured){
      c.clearRect(0,0,plan.width,plan.height)
      const fill=layer.style?.fill
      if(fill&&!['solid','none'].includes(fill.type))throw new Error('This solid-fallback paint needs a UV texture for vertex Z.')
      c.fillStyle=fill&&fill.type!=='none'?resolveRenderColor(overrides,layer.id,'style.fill.color',fill.color??'#3B82F6'):'transparent';c.fillRect(0,0,plan.width,plan.height)
      for(let i=0;i<uv.length;i+=2){uv[i]=.5;uv[i+1]=.5}
    }
    geometry.setAttribute('position',new BufferAttribute(positions,3));geometry.setAttribute('uv',new BufferAttribute(uv,2));geometry.setIndex([...mesh.geometry.topology.triangleIndices])
    texture=new CanvasTexture(lease.canvas);texture.colorSpace=SRGBColorSpace;texture.minFilter=texture.magFilter=mesh.appearance?.sampling==='nearest'?NearestFilter:LinearFilter;texture.generateMipmaps=false
    if(textured&&repeat)texture.wrapS=texture.wrapT=RepeatWrapping
    const opacity=Math.max(0,Math.min(1,getLayerValue(overrides,layer.id,'opacity',layer.opacity)))*(layer.frozen ? .4 : 1)*Math.max(0,Math.min(100,getLayerValue(overrides,layer.id,'style.fill.opacity',layer.style?.fill?.opacity??100)))/100
    material=new MeshBasicMaterial({map:texture,transparent:true,side:DoubleSide,alphaTest:.001,depthWrite:true,opacity})
    return {geometry,material,dispose}
  }catch(error){dispose();throw error}
}
