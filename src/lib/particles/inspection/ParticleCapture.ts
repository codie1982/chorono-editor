import { measureJson } from '@/lib/format/json'
import type { ResourceAllocator, ResourceReservation } from '@/lib/resources/budget/types'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import type { ParticleIdentity, ParticleMeasurementFrame, ParticleRecordingIdentity } from './ParticleMeasurement'
import { ParticleDeathIndex, type ParticleDeathRecord } from './ParticleDeathIndex'
import { PARTICLE_REFERENCE_LIMITS, validateParticleMeasurementFrame, validParticleSerial } from './ParticleMeasurementValidation'

/** The capture window is inclusive and measured in full physics ticks, never UI frames. */
export interface ParticleCaptureOptions {
  readonly startTick: number
  readonly endTick: number
  readonly maxBytes: number
  readonly maxEvents: number
}
export interface ParticleCaptureStatus {
  readonly state: 'recording' | 'complete' | 'budget-stopped' | 'stopped' | 'disposed'
  readonly lastCompleteTick: number | null
  readonly bytes: number
  readonly eventCount: number
  readonly missingFromTick: number | null
}
export type ParticleLookup =
  | { readonly status: 'not-recorded'; readonly reason: string }
  | { readonly status: 'not-present' }
  | { readonly status: 'found'; readonly frame: ParticleMeasurementFrame; readonly particle: ParticleMeasurementFrame['particles'][number] }

/**
 * Owns a bounded explicit diagnostic capture, separate from live state,
 * playback and resumable checkpoints. Each append is a complete tick or no-op.
 * Full encoded frames are retained, so every recorded ID is exactly readable;
 * pagination never selects which particles are captured. Strings detach from
 * producer buffers, and reads return owned JSON copies. Shared ResourceBudget
 * admission precedes storage; release happens after disposal. No globals/jobs.
 */
export class ParticleCapture {
  private readonly frames = new Map<number, string>()
  private readonly deaths = new ParticleDeathIndex()
  private readonly reservation: ResourceReservation
  private readonly identity: ParticleRecordingIdentity
  private readonly options: ParticleCaptureOptions
  private state: ParticleCaptureStatus['state'] = 'recording'
  private lastCompleteTick: number | null = null
  private bytes = 0
  private eventCount = 0
  private missingFromTick: number | null = null
  private memoryBytes = 256

  constructor(identity: ParticleRecordingIdentity, options: ParticleCaptureOptions, budget: ResourceAllocator) {
    if (![options.startTick, options.endTick, options.maxBytes, options.maxEvents].every(Number.isSafeInteger)
      || options.startTick < 0 || options.endTick < options.startTick || options.endTick > PARTICLE_REFERENCE_LIMITS.maxTicks
      || options.maxBytes < 1 || options.maxBytes > PARTICLE_REFERENCE_LIMITS.maxCaptureBytes
      || options.maxEvents < 0 || options.maxEvents > PARTICLE_REFERENCE_LIMITS.maxCaptureEvents) throw new RangeError('Invalid particle capture bounds')
    this.identity = structuredClone(identity)
    this.options = { ...options }
    const reservation = budget.reserve('derived', this.memoryBytes)
    if (!reservation) throw new Error('Particle capture memory admission refused')
    this.reservation = reservation
    reservation.commit()
  }

  /** Read detached counters; budget stop reports the first missing full tick. */
  getStatus(): ParticleCaptureStatus {
    return { state: this.state, lastCompleteTick: this.lastCompleteTick, bytes: this.bytes,
      eventCount: this.eventCount, missingFromTick: this.missingFromTick }
  }

  /** Inclusive start of the retained contiguous range, or null before its first frame. */
  get firstCompleteTick(): number | null { return this.lastCompleteTick === null ? null : this.options.startTick }

  /** First required full tick, including a future window with no captured frame yet. */
  nextRequiredTick(): number { return this.lastCompleteTick === null ? this.options.startTick : this.lastCompleteTick + 1 }

  /**
   * Append in contiguous tick order. Pre-window ticks are ignored. Identity/time
   * mismatches throw before mutation; budget refusal stops capture, preserves
   * the last complete tick and returns false. The solver may keep running.
   */
  append(frame: ParticleMeasurementFrame): boolean {
    if (this.state !== 'recording') return false
    if (frame.tick < this.options.startTick) return true
    if (frame.tick > this.options.endTick) throw new Error('Capture missed a required tick')
    validateParticleMeasurementFrame(frame)
    if (!this.matches(frame.identity)) throw new Error('Capture source/generation identity mismatch')
    if (frame.tick !== (this.lastCompleteTick === null ? this.options.startTick : this.lastCompleteTick + 1)) throw new Error('Capture requires contiguous full ticks')
    const measured = measureJson(frame, { maxBytes: 16 * 1024 ** 2, maxChars: 16 * 1024 ** 2, maxNodes: 1_000_000 })
    const nextBytes = this.bytes + measured.utf8Bytes, nextEvents = this.eventCount + frame.events.length
    const nextMemory = this.memoryBytes + measured.chars * 2 + 128 + this.deaths.nextBytes(frame)
    if (nextBytes > this.options.maxBytes || nextEvents > this.options.maxEvents || !this.reservation.resize(nextMemory)) {
      this.state = 'budget-stopped'; this.missingFromTick = frame.tick
      return false
    }
    let encoded: string
    try { encoded = JSON.stringify(frame) } catch (error) { this.reservation.resize(this.memoryBytes); throw error }
    this.frames.set(frame.tick, encoded)
    this.deaths.append(frame)
    this.memoryBytes = nextMemory; this.bytes = nextBytes; this.eventCount = nextEvents; this.lastCompleteTick = frame.tick
    if (frame.tick === this.options.endTick) this.state = 'complete'
    return true
  }

  /** Owned full snapshot for exact seek; missing intervals stay missing, without interpolation. */
  frame(tick: number): ParticleMeasurementFrame | undefined {
    const encoded = this.frames.get(tick)
    return encoded === undefined ? undefined : JSON.parse(encoded) as ParticleMeasurementFrame
  }

  /** Match the complete recording identity before mixing diagnostics or exposing history. */
  matches(identity: ParticleRecordingIdentity): boolean { return canonicalJson(identity) === canonicalJson(this.identity) }

  /** Read one indexed terminal row at or before an available current capture tick. */
  death(id: string, tick: number): ParticleDeathRecord | undefined {
    return this.frames.has(tick) ? this.deaths.read(id, tick, index => this.frame(index)) : undefined
  }

  /** Exact lookup distinguishes wrong generation/unrecorded time from absence in a full recorded tick. */
  lookup(tick: number, identity: ParticleIdentity): ParticleLookup {
    if (identity.systemInstanceId !== this.identity.systemInstanceId || identity.generation !== this.identity.generation) return { status: 'not-recorded', reason: 'Different system or generation' }
    if (!validParticleSerial(identity.particleId)) throw new Error('Invalid particle ID')
    const frame = this.frame(tick)
    if (!frame) return { status: 'not-recorded', reason: 'This tick was not recorded' }
    const particle = frame.particles.find(p => p.particleId === identity.particleId)
    return particle ? { status: 'found', frame, particle } : { status: 'not-present' }
  }

  /** All recorded events/hits for an ID, including its last death event; no sampling. */
  history(identity: ParticleIdentity): { events: ParticleMeasurementFrame['events'][number][]; hits: ParticleMeasurementFrame['hits'][number][] } {
    const events: ParticleMeasurementFrame['events'][number][] = [], hits: ParticleMeasurementFrame['hits'][number][] = []
    if (identity.systemInstanceId !== this.identity.systemInstanceId || identity.generation !== this.identity.generation || !validParticleSerial(identity.particleId)) return { events, hits }
    this.frames.forEach(encoded => {
      const frame = JSON.parse(encoded) as ParticleMeasurementFrame
      events.push(...frame.events.filter(event => event.particleId === identity.particleId))
      hits.push(...frame.hits.filter(hit => hit.particleId === identity.particleId))
    })
    return { events, hits }
  }

  /** Bounded portable diagnostic JSON; completion and missing interval are explicit metadata. */
  exportJson(): string {
    if (this.state === 'disposed') throw new Error('Capture is disposed')
    const metadata = JSON.stringify({ version: 1, kind: 'particle-diagnostic-capture', identity: this.identity, options: this.options, status: this.getStatus() })
    return `${metadata.slice(0, -1)},"frames":[${Array.from(this.frames.values()).join(',')}]}`
  }

  /**
   * Typed rows preserve every particle/event/hit and attach metadata to each row.
   * JSON payload cells retain vector dimensions, units and unavailable reasons.
   * Prefix cells that could be spreadsheet formulas; always quote RFC4180 cells.
   */
  exportCsv(): string {
    if (this.state === 'disposed') throw new Error('Capture is disposed')
    const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? "'" + value : value).replace(/"/g, '""')}"`
    const rows = [['schema', 'system', 'generation', 'sourceHash', 'tick', 'snapshot', 'kind', 'particleId', 'units', 'payload'].map(cell).join(',')]
    rows.push(['1', this.identity.systemInstanceId, String(this.identity.generation), this.identity.sourceHash, '', '', 'metadata', '',
      JSON.stringify(this.identity.units), JSON.stringify({ version: 1, kind: 'particle-diagnostic-capture', identity: this.identity, options: this.options, status: this.getStatus() })].map(cell).join(','))
    this.frames.forEach(encoded => {
      const frame = JSON.parse(encoded) as ParticleMeasurementFrame
      for (const [kind, records] of [['particle', frame.particles], ['event', frame.events], ['hit', frame.hits]] as const) {
        for (const record of records) rows.push(['1', this.identity.systemInstanceId, String(this.identity.generation), this.identity.sourceHash,
          String(frame.tick), frame.snapshotId, kind, record.particleId, JSON.stringify(this.identity.units), JSON.stringify(record)].map(cell).join(','))
      }
    })
    return rows.join('\r\n')
  }

  /** Explicit stop/source invalidation preserves full recorded ticks and reports the first missing tick. */
  stop(): void {
    if (this.state !== 'recording') return
    this.state = 'stopped'
    this.missingFromTick = this.lastCompleteTick === null ? this.options.startTick : this.lastCompleteTick + 1
  }

  /** Dispose encoded storage before releasing its charge; repeat disposal is harmless. */
  dispose(): void {
    this.frames.clear(); this.deaths.clear(); this.reservation.release(); this.state = 'disposed'
  }
}
