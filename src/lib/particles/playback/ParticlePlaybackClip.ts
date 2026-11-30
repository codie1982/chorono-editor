import type { ParticleMeasurementFrame, ParticleRecordingIdentity } from '../inspection'
import { validateParticleMeasurementFrame } from '../inspection/ParticleMeasurementValidation'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'

export interface ParticlePlaybackBinding {
  readonly version: 1
  readonly assetId: string
  readonly generationId: string
  readonly enabled: boolean
  readonly sourceHash: string
  readonly dependencyHash: string
}
export interface ParticlePlaybackData {
  readonly version: 1
  readonly kind: 'particle-playback'
  readonly completion: 'complete'
  readonly interpolation: 'previous-tick-hold'
  readonly identity: ParticleRecordingIdentity
  readonly dependencyHash: string
  readonly firstTick: number
  readonly frames: readonly ParticleMeasurementFrame[]
}

/**
 * Immutable, solver-free playback. Owns encoded complete fixed-tick records,
 * preserving decimal uint64 IDs, world/local SI channels and precise events.
 * No resume/checkpoint state is promised. Frame reads return detached copies.
 * Previous-tick hold is explicit; no birth/death interpolation or extrapolation.
 */
export class ParticlePlaybackClip {
  readonly identity: ParticleRecordingIdentity
  readonly dependencyHash: string
  readonly firstTick: number
  readonly lastTick: number
  readonly byteLength: number
  private readonly encoded: readonly string[]

  constructor(data: ParticlePlaybackData) {
    if (data?.version !== 1 || data.kind !== 'particle-playback' || data.completion !== 'complete'
      || data.interpolation !== 'previous-tick-hold' || !Number.isSafeInteger(data.firstTick) || data.firstTick < 0
      || typeof data.dependencyHash !== 'string' || !data.dependencyHash || data.dependencyHash.length > 256
      || !Array.isArray(data.frames) || !data.frames.length || data.frames.length > 36001) throw new Error('Invalid particle playback manifest')
    const identity = canonicalJson(data.identity)
    this.encoded = data.frames.map((frame, index) => {
      validateParticleMeasurementFrame(frame)
      if (frame.tick !== data.firstTick + index || canonicalJson(frame.identity) !== identity) throw new Error('Particle playback contains a gap or mixed identity')
      return JSON.stringify(frame)
    })
    this.identity = Object.freeze(structuredClone(data.identity)); this.dependencyHash = data.dependencyHash
    this.firstTick = data.firstTick; this.lastTick = data.firstTick + this.encoded.length - 1
    this.byteLength = this.encoded.reduce((sum, frame) => sum + frame.length * 2 + 64, 1024)
    if (this.byteLength > 128 * 1024 ** 2) throw new Error('Particle playback exceeds decoded capacity')
  }

  /** Exact recorded tick lookup. Absence is explicit; callers must not synthesize missing intervals. */
  frame(tick: number): ParticleMeasurementFrame | undefined {
    const frame = this.encoded[tick - this.firstTick]
    return frame === undefined ? undefined : JSON.parse(frame) as ParticleMeasurementFrame
  }

  /** Encode the already validated owned frames without constructing another dense object graph. */
  json(): string {
    const header = JSON.stringify({ version: 1, kind: 'particle-playback', completion: 'complete', interpolation: 'previous-tick-hold',
      identity: this.identity, dependencyHash: this.dependencyHash, firstTick: this.firstTick })
    return `${header.slice(0, -1)},"frames":[${this.encoded.join(',')}]}`
  }
}
