import { assertTransport, type TransportSettings } from './transport'
import { assertToonFinish, type ToonFinish } from './toonFinish'
import { assertDiffuseGI, type DiffuseGI, type GIPreferences } from './giPreferences'

/** Serializable Chorono Render request. The GPU PBR lighting and anti-aliasing
 * values also drive the live WebGL renderer in the editor and web player. */
export interface ModelRenderSettings {
  transport?: TransportSettings
  gi?: DiffuseGI
  giPreferences?: GIPreferences
  history?: InkHistorySettings
  toonFinish?: ToonFinish
  toonGI?: ToonGISettings
  device: 'cpu' | 'gpu'
  shader: 'pbr' | 'toon'
  antiAliasing: 'standard' | 'high'
  width: number
  height: number
  format: 'png' | 'jpeg' | 'webp'
  samples: number
  threads: number
  pbrProfile: 'balanced' | 'legacy'
  pbrExposure: number
  pbrAmbient: number
  pbrDirectional: number
  pbrEnvironment: number
  toonProfile: 'linear' | 'geometry' | 'ramp' | 'material' | 'legacy'
}

export type InkHistorySettings = {version:1;method:'ink-coverage';weight:number;relativeDepth:number;normalDegrees:number}
export const defaultInkHistory: Readonly<InkHistorySettings> = {version:1,method:'ink-coverage',weight:.6,relativeDepth:.01,normalDegrees:20}

// Optional on older scenes. Preserve the choice when switching to an incompatible profile.
export type ToonGISettings = { enabled: boolean; quality: 'eco' | 'balanced' | 'high' | 'reference'; strength: number; reference?: ReferenceGI }
export interface ReferenceGI { samples:number; seed:number; maxDistance:number; saturation:number; shadowMix:number }
export const defaultReferenceGI:Readonly<ReferenceGI>={samples:8,seed:0,maxDistance:10,saturation:1,shadowMix:.5}
export const defaultToonGI: Readonly<ToonGISettings> = { enabled: false, quality: 'balanced', strength: 1 }

/** The browser CLI uses WebGL2 for GPU Toon. Desktop passes the selected output renderer. */
export function supportsToonGI({ device, shader, toonProfile }: ModelRenderSettings, renderer?: string) {
  if (shader !== 'toon') return false
  if (device === 'cpu') return renderer === undefined || renderer === 'cpu-embree'
  return device === 'gpu' && (renderer === undefined || renderer === 'gpu-webgl2') &&
    (toonProfile === 'linear' || toonProfile === 'ramp' || toonProfile === 'geometry')
}

/** Summarize active GI for CLI presets. The native Desktop worker also receives reference parameters. */
export function activeToonGI(settings: ModelRenderSettings, renderer?: string) {
  const { toonGI } = settings
  if (toonGI?.enabled && supportsToonGI(settings, renderer))
    return { quality: toonGI.quality, strength: toonGI.strength }
}

/** Authored live preference. The output request to the desktop service is independent. */
export type ModelRealtimeEngine = 'gpu-webgl2' | 'gpu-webgpu-clustered'

/** The actual live engine, plus any reason it differs from the requested engine. */
export interface ModelRealtimeStatus {
  readonly engine: ModelRealtimeEngine
  readonly state: 'ready' | 'preparing' | 'fallback'
  readonly reason?: string
}

export const defaultModelRealtimeStatus: ModelRealtimeStatus = { engine: 'gpu-webgl2', state: 'ready' }

export const balancedPbrLighting = { pbrExposure: -.35, pbrAmbient: .5, pbrDirectional: .9, pbrEnvironment: .3 } as const
export const legacyPbrLighting = { pbrExposure: 0, pbrAmbient: 1, pbrDirectional: 1, pbrEnvironment: .5 } as const

/** Detached defaults match the renderer's GPU PBR balanced profile. The frame
 * size is explicit and independent of the 2D canvas dimensions. */
export const modelRenderIntegerLimits = {
  resolution: { min: 32, max: 2048, step: 1, integer: true },
  samples: { min: 1, max: 256, step: 1, integer: true },
  threads: { min: 0, max: 256, step: 1, integer: true },
} as const

export const defaultModelRenderSettings = (): ModelRenderSettings => ({
  device: 'gpu', shader: 'pbr', antiAliasing: 'standard', width: 1080, height: 1080,
  format: 'png', samples: 32, threads: 0, pbrProfile: 'balanced',
  ...balancedPbrLighting,
  toonProfile: 'ramp',
})

export type LiveGpuPbrSettings = Readonly<Pick<ModelRenderSettings,
  'antiAliasing' | 'pbrExposure' | 'pbrAmbient' | 'pbrDirectional' | 'pbrEnvironment'>>

const defaultLivePbr = { antiAliasing: 'standard', ...balancedPbrLighting } as const

/** Read the authored GPU PBR controls for a live draw. Older scenes and jobs
 * targeting a different renderer use the established live defaults. */
export function liveGpuPbrSettings(settings?: ModelRenderSettings): LiveGpuPbrSettings {
  return settings?.device === 'gpu' && settings.shader === 'pbr' ? settings : defaultLivePbr
}

/** Validate the exact CLI-exposed subset before persistence and again at the
 * server boundary. Unknown keys are rejected so a scene cannot add CLI flags. */
export function assertModelRenderSettings(value: ModelRenderSettings): void {
  const exact = ['device', 'shader', 'antiAliasing', 'width', 'height', 'format', 'samples', 'threads',
    'pbrProfile', 'pbrExposure', 'pbrAmbient', 'pbrDirectional', 'pbrEnvironment', 'toonProfile']
  const keys = value && typeof value === 'object' ? Object.keys(value) : []
  const integer = (n: unknown, lo: number, hi: number) => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi
  const number = (n: unknown, lo: number, hi: number) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
  if (keys.includes('transport')) {
    exact.push('transport')
    assertTransport(value)
  }
  if (keys.includes('gi')) {
    exact.push('gi')
    assertDiffuseGI(value.gi)
    if (value.device !== 'cpu' || value.toonGI?.enabled) throw Error('Diffuse GI requires CPU and a single active GI method.')
  }
  if (keys.includes('giPreferences')) {
    exact.push('giPreferences')
    const prefs = value.giPreferences
    if (!prefs || prefs.version !== 1 || !['probe', 'reference', 'diffuse'].includes(prefs.selected) ||
        Object.keys(prefs).some(key => !['version','selected','probe','reference','diffuse'].includes(key)))
      throw Error('Invalid GI preferences.')
    if ('diffuse' in prefs) assertDiffuseGI(prefs.diffuse)
    for (const key of ['probe', 'reference'] as const) if (key in prefs) {
      const saved = prefs[key]
      if (!saved || (key === 'reference') !== (saved.quality === 'reference')) throw Error('Invalid saved GI method.')
      assertModelRenderSettings({ ...defaultModelRenderSettings(), device: 'cpu', shader: 'toon', toonGI: saved })
    }
  }
  if (keys.includes('toonFinish')) {
    exact.push('toonFinish')
    assertToonFinish(value)
  }
  if (keys.includes('history')) {
    exact.push('history')
    const v=value.history
    if(!v || Object.keys(v).length!==5 || v.version!==1 || v.method!=='ink-coverage' ||
       !number(v.weight,0,.95)||!number(v.relativeDepth,0,.1)||!number(v.normalDegrees,0,90)||
       value.device!=='cpu'||value.shader!=='toon'||value.samples<2||value.width*value.height>2048**2)
      throw Error('Contour stabilization requires CPU Toon, at least 2 samples and at most 4,194,304 pixels.')
  }
  if (keys.includes('toonGI')) {
    exact.push('toonGI')
    const g = value.toonGI
    if(g?.enabled&&g.quality==='reference'&&value.device!=='cpu')throw Error('Reference GI requires CPU Toon.')
    const ref=g?.reference
    if(ref!==undefined && (!ref||g?.quality!=='reference'||Object.keys(ref).length!==5||!integer(ref.samples,1,256)
       ||!integer(ref.seed,0,4294967295)||!number(ref.maxDistance,.001,1000000)||!number(ref.saturation,0,1)||!number(ref.shadowMix,0,1)))
      throw Error('Invalid reference bounce settings.')
    if (!g || typeof g !== 'object' || Object.keys(g).length !== (ref?4:3) || typeof g.enabled !== 'boolean'
      || !['eco', 'balanced', 'high','reference'].includes(g.quality) || !number(g.strength,g.quality==='reference'?0:.1,g.quality==='reference'?4:12))
      throw new Error('Invalid Toon GI settings.')
  }
  if (!value || keys.length !== exact.length || keys.some(key => !exact.includes(key))
    || !['cpu', 'gpu'].includes(value.device) || !['pbr', 'toon'].includes(value.shader)
    || !['standard', 'high'].includes(value.antiAliasing) || !['png', 'jpeg', 'webp'].includes(value.format)
    || !integer(value.width, modelRenderIntegerLimits.resolution.min, modelRenderIntegerLimits.resolution.max) || !integer(value.height, modelRenderIntegerLimits.resolution.min, modelRenderIntegerLimits.resolution.max)
    || !integer(value.samples, modelRenderIntegerLimits.samples.min, modelRenderIntegerLimits.samples.max) || !integer(value.threads, modelRenderIntegerLimits.threads.min, modelRenderIntegerLimits.threads.max)
    || !['balanced', 'legacy'].includes(value.pbrProfile)
    || !number(value.pbrExposure, -6, 6)
    || ![value.pbrAmbient, value.pbrDirectional, value.pbrEnvironment].every(n => number(n, 0, 4))
    || !['linear', 'geometry', 'ramp', 'material', 'legacy'].includes(value.toonProfile)) throw new Error('Invalid 3D render settings.')
}

/** Fixed-option CLI argument mapping. Inapplicable settings are omitted rather
 * than sent to a device/shader combination that rejects them. Paths are supplied
 * separately by the trusted server; no user string becomes a command flag. */
export function modelRenderCliArgs(value: ModelRenderSettings): string[] {
  assertModelRenderSettings(value)
  if (value.transport) throw Error('Transport v2 requires local Desktop CPU PBR.')
  if(activeToonGI(value) && value.toonGI?.quality==='reference' && (value.toonGI.reference||value.toonGI.strength<.1))
    throw Error('Custom reference controls require Desktop CPU Toon.')
  if(value.toonFinish)throw Error('Toon finish requires local Desktop rendering.')
  if(value.history)throw Error('Contour stabilization requires a Desktop frame sequence.')
  const args = ['--device', value.device, '--shader', value.shader, '--size', `${value.width}x${value.height}`,
    '--format', value.format, '--anti-aliasing', value.antiAliasing, '--accept-warnings']
  if (value.device === 'cpu') args.push('--samples', String(value.samples), '--threads', String(value.threads))
  else if (value.shader === 'pbr') args.push('--pbr-profile', value.pbrProfile,
    '--pbr-exposure', String(value.pbrExposure), '--pbr-ambient', String(value.pbrAmbient),
    '--pbr-directional', String(value.pbrDirectional), '--pbr-environment', String(value.pbrEnvironment))
  else args.push('--toon-profile', value.toonProfile)
  if (value.gi) {
    const g = value.gi
    args.push('--gi','diffuse-v1','--gi-bounces',String(g.bounces),'--gi-intensity',String(g.intensity),
      '--gi-color-bleed',String(g.colorBleed),'--gi-seed',String(g.seed))
    if (value.shader === 'toon') args.push('--gi-toon-cap',String(g.toonCap))
  }
  const gi = activeToonGI(value)
  if (gi) args.push('--gi-quality', gi.quality, '--gi-strength', String(gi.strength))
  return args
}
