/** Serializable Chorono Render request. The GPU PBR lighting and anti-aliasing
 * values also drive the live WebGL renderer in the editor and web player. */
export interface ModelRenderSettings {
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
  toonProfile: 'ramp' | 'material' | 'legacy'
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
  if (!value || keys.length !== exact.length || keys.some(key => !exact.includes(key))
    || !['cpu', 'gpu'].includes(value.device) || !['pbr', 'toon'].includes(value.shader)
    || !['standard', 'high'].includes(value.antiAliasing) || !['png', 'jpeg', 'webp'].includes(value.format)
    || !integer(value.width, modelRenderIntegerLimits.resolution.min, modelRenderIntegerLimits.resolution.max) || !integer(value.height, modelRenderIntegerLimits.resolution.min, modelRenderIntegerLimits.resolution.max)
    || !integer(value.samples, modelRenderIntegerLimits.samples.min, modelRenderIntegerLimits.samples.max) || !integer(value.threads, modelRenderIntegerLimits.threads.min, modelRenderIntegerLimits.threads.max)
    || !['balanced', 'legacy'].includes(value.pbrProfile)
    || !number(value.pbrExposure, -6, 6)
    || ![value.pbrAmbient, value.pbrDirectional, value.pbrEnvironment].every(n => number(n, 0, 4))
    || !['ramp', 'material', 'legacy'].includes(value.toonProfile)) throw new Error('Invalid 3D render settings.')
}

/** Fixed-option CLI argument mapping. Inapplicable settings are omitted rather
 * than sent to a device/shader combination that rejects them. Paths are supplied
 * separately by the trusted server; no user string becomes a command flag. */
export function modelRenderCliArgs(value: ModelRenderSettings): string[] {
  assertModelRenderSettings(value)
  const args = ['--device', value.device, '--shader', value.shader, '--size', `${value.width}x${value.height}`,
    '--format', value.format, '--anti-aliasing', value.antiAliasing, '--accept-warnings']
  if (value.device === 'cpu') args.push('--samples', String(value.samples), '--threads', String(value.threads))
  else if (value.shader === 'pbr') args.push('--pbr-profile', value.pbrProfile,
    '--pbr-exposure', String(value.pbrExposure), '--pbr-ambient', String(value.pbrAmbient),
    '--pbr-directional', String(value.pbrDirectional), '--pbr-environment', String(value.pbrEnvironment))
  else args.push('--toon-profile', value.toonProfile)
  return args
}
