import type { ParticleMeasurementFrame, ParticleRecordingIdentity } from '../inspection'
import { ParticleDeathIndex, type ParticleDeathRecord } from '../inspection/ParticleDeathIndex'
import { validateParticleMeasurementFrame } from '../inspection/ParticleMeasurementValidation'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'

export interface ParticlePlaybackBinding {
  readonly version: 1
  readonly assetId: string
  readonly generationId: string
  readonly enabled: boolean
  readonly sourceHash: string
  readonly dependencyHash: string
  /** Optional accepted active-physics Timeline digest for downstream particle sources. */
  readonly parameterTimelineHash?: string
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

/** Previous-tick hold in composition milliseconds. The epsilon absorbs only
 * numerical noise on exact tick boundaries. Visibility and incomplete-clip
 * handling remain with the caller. */
export function heldParticlePlaybackTick(timeMs: number, startMs: number, stepHz: number): number {
  return Math.floor(Math.max(0, timeMs - startMs) / 1000 * stepHz + 1e-9)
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
  private readonly deaths = new ParticleDeathIndex()

  constructor(data: ParticlePlaybackData) {
    if (data?.version !== 1 || data.kind !== 'particle-playback' || data.completion !== 'complete'
      || data.interpolation !== 'previous-tick-hold' || !Number.isSafeInteger(data.firstTick) || data.firstTick < 0
      || typeof data.dependencyHash !== 'string' || !data.dependencyHash || data.dependencyHash.length > 256
      || !Array.isArray(data.frames) || !data.frames.length || data.frames.length > 36001) throw new Error('Invalid particle playback manifest')
    const identity = canonicalJson(data.identity)
    let indexBytes = 0
    this.encoded = data.frames.map((frame, index) => {
      validateParticleMeasurementFrame(frame)
      if (frame.tick !== data.firstTick + index || canonicalJson(frame.identity) !== identity) throw new Error('Particle playback contains a gap or mixed identity')
      indexBytes += this.deaths.nextBytes(frame)
      this.deaths.append(frame)
      return JSON.stringify(frame)
    })
    this.identity = Object.freeze(structuredClone(data.identity)); this.dependencyHash = data.dependencyHash
    this.firstTick = data.firstTick; this.lastTick = data.firstTick + this.encoded.length - 1
    const frameBytes = this.encoded.reduce((sum, frame) => sum + frame.length * 2 + 64, 1024)
    if (frameBytes > 128 * 1024 ** 2) throw new Error('Particle playback exceeds decoded capacity')
    // Keep the established frame-size compatibility limit. The media owner
    // charges the derived terminal index in addition to decoded frame bytes.
    this.byteLength = frameBytes + indexBytes
  }

  /** Exact recorded tick lookup. Absence is explicit; callers must not synthesize missing intervals. */
  frame(tick: number): ParticleMeasurementFrame | undefined {
    const frame = this.encoded[tick - this.firstTick]
    return frame === undefined ? undefined : JSON.parse(frame) as ParticleMeasurementFrame
  }

  /** Read terminal state from the pinned clip at or before an available tick. */
  death(id: string, tick: number): ParticleDeathRecord | undefined {
    return tick >= this.firstTick && tick <= this.lastTick ? this.deaths.read(id, tick, index => this.frame(index)) : undefined
  }

  /** Encode the already validated owned frames without constructing another dense object graph. */
  json(): string {
    const header = JSON.stringify({ version: 1, kind: 'particle-playback', completion: 'complete', interpolation: 'previous-tick-hold',
      identity: this.identity, dependencyHash: this.dependencyHash, firstTick: this.firstTick })
    return `${header.slice(0, -1)},"frames":[${this.encoded.join(',')}]}`
  }
}
