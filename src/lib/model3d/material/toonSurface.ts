import { validToonFace, type ToonFace } from './toonFace'
import { supportsToonGI, type ModelRenderSettings } from '../renderSettings/modelRenderSettings'

export const surfaceFamilies = ['pbr','unlit','softToon','celToon'] as const
export const toonViews=['composite','base','normal','lighting','contour','mask'] as const
export interface ToonEdges {
  version:1
  silhouette:boolean
  depth:boolean
  normal:boolean
  depthPercent:number
  normalDegrees:number
}
/** Legacy CPU values, stored only after a source or threshold is edited. */
export const defaultEdges:Readonly<ToonEdges>=Object.freeze({
  version:1,silhouette:true,depth:true,normal:true,depthPercent:1,normalDegrees:45,
})
export interface RegionMark { u:number; v:number; radius:number; value:number }
export interface ToonRegion {
  source:'paint'|'occlusion'
  marks:RegionMark[]
  palette:string[]
  amount:number
  ink:number
  light:string
  shadow:string
  threshold:number
}

/** Start with no affected texels. No semantic skin detection or automatic
 * palette extraction is involved. All colors are stored in sRGB. */
export function newToonRegion(): ToonRegion {
  return {source:'paint',marks:[],palette:['#e8ae92'],amount:0,ink:1,threshold:.37,shadow:'#787083',light:'#ffffff'}
}

/** Explicit output choice. Omission preserves the legacy GLB import path. */
export interface ToonSurface {
  family: typeof surfaceFamilies[number]
  bands: number
  threshold: number
  softness: number
  shadow: string
  light: string
  specular: number
  rim: number
  outline: number
  ink: string
  /** Additional band transitions, excluding the existing first threshold. */
  stops?:number[]
  keyGain?:number
  fillGain?:number
  receiveShadow?:boolean
  castShadow?:boolean
  view?:typeof toonViews[number]
  face?:ToonFace|null
  edges?:ToonEdges
  region?:ToonRegion|null
}
export const cartoonFilm: Readonly<ToonSurface> = Object.freeze({
  family:'celToon',bands:2,threshold:0.37,softness:0,shadow:'#787083',light:'#ffffff',
  specular:0,rim:0,outline:1,ink:'#241b30',
})

/** Validate authored linear band controls, sRGB colors and output pixel width. */
export function validToonSurface(t:ToonSurface) {
  const range = (n:number,max=1)=>Number.isFinite(n) && n>=0 && n<=max
  const color=(c:string)=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c)
  if(t?.face!=null && (t.family!=='celToon'||!validToonFace(t.face)))return false
  const e=t?.edges
  if(e!==undefined && (!e || e.version!==1 || Object.keys(e).some(k=>!Object.hasOwn(defaultEdges,k))
    || ![e.silhouette,e.depth,e.normal].every(v=>typeof v==='boolean')
    || !range(e.depthPercent,100) || !range(e.normalDegrees,180))) return false
  const r=t?.region
  if (r!=null && (typeof r!=='object' || !['paint','occlusion'].includes(r.source) ||
    Object.keys(r).some(k=>!['source','marks','palette','amount','ink','light','shadow','threshold'].includes(k)) ||
    !Array.isArray(r.marks) || r.marks.length>256 || r.marks.some(m=>!m || Object.keys(m).length!==4 ||
      !range(m.u) || !range(m.v) || !range(m.radius) || m.radius===0 || !range(m.value)) ||
    !Array.isArray(r.palette) || r.palette.length<1 || r.palette.length>8 || !r.palette.every(color) ||
    !range(r.amount) || !range(r.ink) || !range(r.threshold) || !color(r.light) || !color(r.shadow))) return false
  return !!t && (t.stops===undefined || Array.isArray(t.stops) && t.stops.length===t.bands-2 &&
      t.stops.every((v,i)=>range(v) && v<1 && v>(i?t.stops![i-1]:t.threshold)))
    && (t.view===undefined || toonViews.includes(t.view))
    && (t.keyGain===undefined || range(t.keyGain,4)) && (t.fillGain===undefined || range(t.fillGain,4))
    && (t.castShadow===undefined || typeof t.castShadow==='boolean') && (t.receiveShadow===undefined || typeof t.receiveShadow==='boolean')
    && surfaceFamilies.includes(t.family) && Number.isInteger(t.bands) && t.bands>=2 && t.bands<=5
    && range(t.threshold,.99) && t.threshold>=.01 && range(t.softness) && range(t.outline,16)
    && range(t.specular) && range(t.rim) && [t.shadow,t.light,t.ink].every(c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c))
}

/** State precisely which fields reach the selected integrator. A profile
 * selects GPU rendering behavior. Report the local Desktop capture path. */
export function shaderReport(settings:ModelRenderSettings, surface?:ToonSurface) {
  const {device,shader,toonProfile} = settings
  const toon = shader==='toon'
  const cpu = device==='cpu'
  const unsupported:string[] = []
  const slot=surface?.family==='celToon'||surface?.family==='softToon'
  const geometry=toon && !cpu && (toonProfile==='geometry'||toonProfile==='linear')
  const linear=toon && !cpu && toonProfile==='linear'
  const composite=linear && (surface?.view??'composite')==='composite'
  const slotGeometry = cpu || toonProfile==='geometry' || (composite &&
    !!(surface?.edges || (surface?.region && surface.region.ink!==1)))
  if(linear && !composite) unsupported.push('Diagnostic views require CPU Toon. Choose Composite for GPU Linear.')
  if(surface?.edges && !cpu && !geometry) unsupported.push('Per-slot edges require CPU Toon or GPU Geometry v4.')
  if(surface?.face && (!toon || (!cpu && !composite))) unsupported.push('Face Shadow requires Desktop CPU or GPU Linear Cel Toon with UV0 and a directional key.')
  if(surface?.region && !cpu && !composite) unsupported.push('Painted regions, palette and diagnostic views require CPU Toon.')
  if (toon && cpu) unsupported.push('toonProfile is GPU-only. CPU uses material stops per key-light sample.')
  if (!toon && surface && surface.family!=='pbr' && surface.family!=='unlit') unsupported.push('PBR uses the retained PBR factors. Toon controls are dormant.')
  if (toon && cpu && surface?.family==='pbr') unsupported.push('A PBR slot uses Soft Toon in a Toon pass.')
  if (toon && !cpu && surface && !linear) unsupported.push('GPU GLB import does not bind per-slot CPU overrides. Use CPU PNG for authored stops.')
  if (toon && !cpu && toonProfile!=='ramp' && !geometry) unsupported.push('GPU contour profiles do not evaluate the Cel ramp.')
  const face=surface?.face
  const faceInfo=face && {headId:face.headId,keyId:face.keyId,size:face.size,directions:face.directions.length,amount:face.amount}
  const {toonGI,history,gi,transport}=settings
  const diffuse=!!gi && cpu && !toonGI?.enabled
  if(gi && !diffuse)unsupported.push('Diffuse GI needs CPU and only one active lighting method.')
  const activeGI=toonGI?.enabled && supportsToonGI(settings)
  if(toonGI?.enabled&&!activeGI)unsupported.push('Indirect lighting is inactive for this output profile.')
  return {requested:{device,shader,toonProfile,...(transport&&{transport}),...(faceInfo&&{face:faceInfo}),...(toonGI&&{toonGI}),...(gi&&{gi}),...(history&&{history}),...(surface?.edges && {edges:surface.edges}),family:surface?.family??'inherit'},
    effective:{shader,...(transport&&{transport}),...(faceInfo&&{face:(cpu||composite)&&toon&&surface?.family==='celToon'?faceInfo:null}),
      ...(toonGI&&{toonGI:activeGI?toonGI:null}),...(gi&&{gi:diffuse?(toon?gi:{...gi,toonCap:.15}):null}),...(history&&{history}),...(slot && {edges:slotGeometry && toon && surface.outline>0 &&
      ['composite','contour'].includes(surface.view??'composite') ? surface.edges??defaultEdges : null}),profile:transport?'pbr-transport-v2':diffuse?shader+'-diffuse-gi-v1':toon?(cpu?'toon-direct-v1.2':toonProfile):null,
      family:surface?.family==='unlit'?'unlit':!toon?'pbr':!cpu&&(!linear||surface?.family==='pbr')?(toonProfile==='ramp'||geometry?'from GLB':'contours'):surface?.family==='pbr'?'softToon':surface?.family??'from GLB'},
    delivery:{project:'native',glb:'Desktop CPU and GPU Linear read Toon overrides. Generic viewers retain PBR or Unlit.',
      advanced:{height:'Needs texel scale and tangent conversion',surfaceMix:'Only two shaded Toon colors',coat:'unsupported',transmission:'unsupported',subsurface:'unsupported'}},
    unsupported}
}
