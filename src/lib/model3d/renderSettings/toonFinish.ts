import type { ModelRenderSettings } from './modelRenderSettings'

/** Frozen CPU Toon controls in final raster pixels. The studio look is a
 * temporary lighting/material override for this output. GI-only parameters
 * stay dormant until Diffuse GI is active. No screen-space pass is baked
 * back into meshes or material slots. */
export interface ToonFinish {
  version: 1
  look: 'authored' | 'studio'
  shadowWidthPx: number
  /** Keep only PNG for Beauty plus optional alpha/mask. Data layers retain linear output. */
  compactBeauty?: boolean
  outline: boolean
  normalBlend: number
  terminator: boolean
  giSamples: number
  denoise: number
  giHistory: number
}

export const defaultToonFinish: Readonly<ToonFinish> = {
  version:1, look:'authored', shadowWidthPx:1.5, outline:true, normalBlend:0,
  terminator:false, giSamples:8, denoise:.8, giHistory:0,
}

/** Reject unknown fields, non-finite numbers and unsupported backend choices
 * before submitting a frame or writing a project. Zero GI samples disables
 * extra rays. History weight is inactive on stills and cuts. */
export function assertToonFinish(s:ModelRenderSettings) {
  const v=s.toonFinish
  const valid=(n:number,lo:number,hi:number)=>Number.isFinite(n) && n>=lo && n<=hi
  if(!v || Object.keys(v).some(key=>key!=='compactBeauty' && !Object.hasOwn(defaultToonFinish,key)) ||
    (Object.hasOwn(v,'compactBeauty') && typeof v.compactBeauty!=='boolean') || v.version!==1 ||
    !['authored','studio'].includes(v.look) || !valid(v.shadowWidthPx,1,2) ||
    typeof v.outline!=='boolean' || typeof v.terminator!=='boolean' || !valid(v.normalBlend,0,1) ||
    !Number.isInteger(v.giSamples) || (v.giSamples!==0 && !valid(v.giSamples,2,32)) ||
    !valid(v.denoise,0,1) || !valid(v.giHistory,0,.8))
    throw Error('Invalid CPU Toon finish settings.')
  if(s.shader!=='toon' || s.device!=='cpu' || s.samples<2 || s.width*s.height>2048**2)
    throw Error('Toon finish requires CPU Toon, at least two samples and up to 4,194,304 pixels.')
}

/** Convert validated scene data into the private render-data request.
 * Isolate history ownership and keep disabled GI fields out of native jobs. */
export function toonProcessing(s:ModelRenderSettings) {
  const v=s.toonFinish
  if(!v)return
  assertToonFinish(s)
  const {shadowWidthPx,outline,normalBlend,terminator,giSamples,denoise,giHistory}=v
  return {
    toonAA:{shadowWidthPx,outline,normalBlend,terminator,
      ...(s.gi && giSamples && {giSamples}),
      ...(s.gi && denoise && giHistory && s.history && {giHistory})},
    ...(s.gi && denoise && {giDenoiser:{version:1,method:'atrous',iterations:2,strength:denoise}}),
  }
}
