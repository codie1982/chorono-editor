import type { ParticleGeometryMeasurementTarget } from '@/lib/particles/adapters/ParticleGeometryMeasurement'

type ParticleFrameRequest = { readonly layerId: string; readonly timeMs?: number; readonly recordedTick?: number }

/** One asynchronous particle operation staged by an isolated script. Only
 * the broker can execute it, against the authorized editor document and revision. */
export type ScriptParticleHostRequest =
  | { readonly name: 'inspect_particle_simulation'; readonly input: ParticleFrameRequest & {
    readonly particleId?: string; readonly offset?: number; readonly limit?: number } }
  | { readonly name: 'measure_particle_geometry'; readonly input: ParticleFrameRequest & {
    readonly particleId: string; readonly target: ParticleGeometryMeasurementTarget } }
  | { readonly name: 'control_particle_capture'; readonly input: { readonly layerId: string } & (
    { readonly operation: 'start'; readonly startTick: number; readonly endTick: number;
      readonly maxBytes: number; readonly maxEvents: number }
    | { readonly operation: 'stop' | 'reset' }) }
