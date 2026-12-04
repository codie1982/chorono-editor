import type { SimulationClock } from '../SimulationClock'
import { MAX_FLUID_BYTES, MAX_FLUID_EVENTS } from './FluidLimits'
import type { FluidSimulationResult } from './FluidSimulation'

/** Complete-only fixed-step recording. All dense channels have upfront
 * bounded capacity. Finish copies the written prefixes into detached arrays
 * so worker transfer never exposes stale slots or padded sample data. */
export class FluidRecording {
  private readonly frameOffsets: Uint32Array
  private readonly ids: Uint32Array
  private readonly positions: Float32Array
  private readonly eventTicks: Uint32Array
  private readonly eventIds: Uint32Array
  private readonly eventKinds: Uint8Array
  private sampleEntries = 0
  private eventCount = 0

  constructor(private readonly clock: SimulationClock, maxParticles: number,
    emitter: Readonly<{ rate: number; initialCount: number }>, durationMs: number) {
    const maximumBirths = emitter.initialCount + Math.ceil(emitter.rate * durationMs / 1000)
    if (maximumBirths > MAX_FLUID_EVENTS) throw new RangeError('Fluid emitter exceeds its birth/event capacity.')
    const eventCapacity = Math.min(MAX_FLUID_EVENTS, 2 * maximumBirths)
    const entries = clock.sampleCount * maxParticles
    const bytes = entries * 12 + eventCapacity * 9 + clock.sampleCount * 12 + 4
    if (bytes > MAX_FLUID_BYTES) throw new RangeError('Fluid recording exceeds its byte capacity.')
    this.frameOffsets = new Uint32Array(clock.sampleCount + 1)
    this.ids = new Uint32Array(entries)
    this.positions = new Float32Array(entries * 2)
    this.eventTicks = new Uint32Array(eventCapacity)
    this.eventIds = new Uint32Array(eventCapacity)
    this.eventKinds = new Uint8Array(eventCapacity)
  }

  /** Preserve exact event ticks independently of recording sample stride. */
  event(tick: number, id: number, kind: 1 | 2): void {
    const offset = this.eventCount++
    if (offset >= this.eventTicks.length) throw new RangeError('Fluid recording exceeds its live birth/drain event capacity.')
    this.eventTicks[offset] = tick
    this.eventIds[offset] = id
    this.eventKinds[offset] = kind
  }

  /** Copy the completed live slots into an on-grid sample. */
  frame(tick: number, ids: Uint32Array, positions: Float64Array, count: number): void {
    this.ids.set(ids.subarray(0, count), this.sampleEntries)
    this.positions.set(positions.subarray(0, count * 2), this.sampleEntries * 2)
    this.sampleEntries += count
    this.frameOffsets[this.clock.sampleIndexForTick(tick) + 1] = this.sampleEntries
  }

  /** Return only the used region. Output ownership transfers to the caller. */
  finish(massKg: number, maxDensityRatio: number): FluidSimulationResult {
    return {
      sampleTimesMs: this.clock.sampleTimesMs(),
      frameOffsets: this.frameOffsets,
      ids: this.ids.slice(0, this.sampleEntries),
      positionsM: this.positions.slice(0, this.sampleEntries * 2),
      eventTicks: this.eventTicks.slice(0, this.eventCount),
      eventIds: this.eventIds.slice(0, this.eventCount),
      eventKinds: this.eventKinds.slice(0, this.eventCount),
      massKg,
      maxDensityRatio,
    }
  }
}
