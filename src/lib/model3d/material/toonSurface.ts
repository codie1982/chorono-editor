import type { ModelRenderSettings } from '../renderSettings/modelRenderSettings'

export const surfaceFamilies = ['pbr','unlit','softToon','celToon'] as const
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
}
export const cartoonFilm: Readonly<ToonSurface> = Object.freeze({
  family:'celToon',bands:2,threshold:0.37,softness:0,shadow:'#787083',light:'#ffffff',
  specular:0,rim:0,outline:1,ink:'#241b30',
})

/** Validate authored linear band controls, sRGB colors and output pixel width. */
export function validToonSurface(t:ToonSurface) {
  const range = (n:number,max=1)=>Number.isFinite(n) && n>=0 && n<=max
  return !!t && surfaceFamilies.includes(t.family) && Number.isInteger(t.bands) && t.bands>=2 && t.bands<=5
    && range(t.threshold,.99) && t.threshold>=.01 && range(t.softness) && range(t.outline,16)
    && range(t.specular) && range(t.rim) && [t.shadow,t.light,t.ink].every(c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c))
}

/** State precisely which fields reach the selected integrator. A profile
 * selects GPU rendering behavior. CPU material stops travel with the slot. */
export function shaderReport(settings:ModelRenderSettings, surface?:ToonSurface) {
  const {device,shader,toonProfile} = settings
  const toon = shader==='toon'
  const cpu = device==='cpu'
  const unsupported:string[] = []
  if (toon && cpu) unsupported.push('toonProfile is GPU-only. CPU uses material stops per key-light sample.')
  if (!toon && surface && surface.family!=='pbr' && surface.family!=='unlit') unsupported.push('PBR uses the retained PBR factors. Toon controls are dormant.')
  if (toon && surface?.family==='pbr') unsupported.push('A PBR slot uses Soft Toon in a Toon pass.')
  if (toon && !cpu && surface) unsupported.push('GPU GLB import does not bind per-slot CPU overrides. Use CPU PNG for authored stops.')
  if (toon && !cpu && toonProfile!=='ramp') unsupported.push('GPU contour profiles do not evaluate the Cel ramp.')
  return {requested:{device,shader,toonProfile,family:surface?.family??'inherit'},
    effective:{shader,profile:toon?(cpu?'toon-direct-v1.2':toonProfile):null,
      family:surface?.family==='unlit'?'unlit':!toon?'pbr':!cpu?(toonProfile==='ramp'?'from GLB':'contours'):surface?.family==='pbr'?'softToon':surface?.family??'from GLB'},
    unsupported}
}
