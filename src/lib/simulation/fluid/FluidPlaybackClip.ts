import { MAX_FLUID_BYTES, MAX_FLUID_EVENTS, MAX_FLUID_PARTICLES, MAX_FLUID_TICKS } from './FluidLimits'

const MAGIC = new TextEncoder().encode('CHFL2D01')
const PREFIX_BYTES = MAGIC.byteLength + 4
const MAX_HEADER_BYTES = 4096
const TICK_EPSILON = 1e-9
const DECODED_DATA = Symbol('owned fluid playback arrays')

/** Identifies a complete Liquid solver generation and its meters-to-pixels mapping. */
export interface FluidPlaybackHeader {
  readonly solverVersion: 1
  readonly recipeHash: string
  readonly generationId: string
  readonly stepHz: number
  readonly durationMs: number
  readonly pixelsPerMeter: number
  readonly spacingM: number
}

/**
 * Worker output for one complete clip. Packed IDs and interleaved meter positions are
 * sample-major. Every sample stores IDs in ascending order; offsets delimit its rows.
 * Events carry exact completed physics ticks and globally unique positive IDs.
 */
export interface FluidPlaybackData {
  readonly sampleTimesMs: Float64Array
  readonly frameOffsets: Uint32Array
  readonly ids: Uint32Array
  readonly positionsM: Float32Array
  readonly eventTicks: Uint32Array
  readonly eventIds: Uint32Array
  readonly eventKinds: Uint8Array
  /** Calibrated mass of one particle, in kilograms. */
  readonly massKg: number
  readonly maxDensityRatio: number
}

export interface FluidPlaybackFrame {
  readonly timeMs: number
  /** Borrowed typed views. Consumers must read them without mutation or transfer. */
  readonly ids: Uint32Array
  readonly positionsM: Float32Array
}

export interface FluidPlaybackStatistics {
  readonly emitted: number
  readonly drained: number
  readonly active: number
  /** Total mass of active particles at the completed physics tick, in kilograms. */
  readonly massKg: number
}

interface FileHeader extends FluidPlaybackHeader {
  readonly sampleCount: number
  readonly particleRows: number
  readonly eventCount: number
  readonly massKg: number
  readonly maxDensityRatio: number
}

type ScalarBlocks = Float64Array | Float32Array | Uint32Array

/**
 * Owns immutable-by-convention physical Liquid playback during preview, apply or
 * portable playback. Worker arrays are copied on admission; decode owns its new arrays.
 * Frames hold the preceding sample, preserving variable particle identity instead of
 * interpolating between different populations. This stores playback, without solver
 * resume state, renderer resources or a derived fluid surface.
 *
 * CHFL2D01 stores a little-endian uint32 UTF-8 JSON-header length, the header, and
 * consecutive LE typed blocks in FluidPlaybackData field order. The final event-kind
 * block needs no endian conversion. Decode bounds dimensions before allocating.
 */
export class FluidPlaybackClip {
  readonly header: FluidPlaybackHeader
  readonly sampleCount: number
  readonly eventCount: number
  readonly massKg: number
  readonly maxDensityRatio: number
  /** Bytes retained by payload, encoded metadata and the derived event count index. */
  readonly byteLength: number
  private readonly data: FluidPlaybackData
  private readonly headerBytes: Uint8Array
  private readonly mediaBytes: number
  private readonly emittedByTick: Uint32Array
  private readonly drainedByTick: Uint32Array

  /** Validates a complete worker result; caller buffers remain independently owned. */
  constructor(header: FluidPlaybackHeader, result: FluidPlaybackData, ownership?: typeof DECODED_DATA) {
    const totalTicks = validateHeader(header)
    validateBufferShapes(result)
    const { solverVersion, recipeHash, generationId, stepHz, durationMs, pixelsPerMeter, spacingM } = header
    this.header = Object.freeze({ solverVersion, recipeHash, generationId, stepHz, durationMs, pixelsPerMeter, spacingM })
    this.sampleCount = result.sampleTimesMs.length
    this.eventCount = result.eventTicks.length
    this.massKg = result.massKg
    this.maxDensityRatio = result.maxDensityRatio
    const file = {
      ...this.header, sampleCount: this.sampleCount, particleRows: result.ids.length,
      eventCount: this.eventCount, massKg: this.massKg, maxDensityRatio: this.maxDensityRatio,
    }
    validateDimensions(file, totalTicks)
    this.headerBytes = new TextEncoder().encode(JSON.stringify(file))
    this.mediaBytes = checkMediaLength(file, this.headerBytes.length)
    this.data = ownership === DECODED_DATA ? result : copyData(result)
    validateSamples(this.data, this.header)
    const counts = indexEvents(this.data, this.header, totalTicks)
    this.emittedByTick = counts.emitted
    this.drainedByTick = counts.drained
    this.byteLength = this.mediaBytes - PREFIX_BYTES + counts.emitted.byteLength + counts.drained.byteLength
  }

  /** Reads the previous recorded sample in clip-local milliseconds with borrowed zero-copy position and ID views. */
  frameAt(timeMs: number): FluidPlaybackFrame {
    const index = this.heldSample(normalizeTime(timeMs, this.header.durationMs))
    const { frameOffsets, ids, positionsM, sampleTimesMs } = this.data
    const start = frameOffsets[index], end = frameOffsets[index + 1]
    return { timeMs: sampleTimesMs[index], ids: ids.subarray(start, end), positionsM: positionsM.subarray(start * 2, end * 2) }
  }

  /** Reads a recorded sample's local milliseconds, or undefined for an invalid index. */
  sampleTimeAt(index: number): number | undefined {
    return this.data.sampleTimesMs[index]
  }

  /** Reads a birth (1) or drain (2) at its exact completed physics tick, in chronological event order. */
  eventAt(index: number): { tick: number; id: number; kind: 1 | 2 } | undefined {
    const kind = this.data.eventKinds[index]
    if (kind !== 1 && kind !== 2) return undefined
    return { tick: this.data.eventTicks[index], id: this.data.eventIds[index], kind }
  }

  /**
   * Counts and mass reflect the exact completed physics tick, including events
   * between samples. Geometry can still display the preceding frame at that time.
   */
  statisticsAt(timeMs: number): FluidPlaybackStatistics {
    const time = normalizeTime(timeMs, this.header.durationMs)
    const tick = Math.floor(toTick(time, this.header.stepHz) + TICK_EPSILON)
    const emitted = this.emittedByTick[tick], drained = this.drainedByTick[tick]
    const active = emitted - drained
    return { emitted, drained, active, massKg: active * this.massKg }
  }

  /** Encodes the validated clip to a new ordinary, transferable ArrayBuffer. */
  encode(): ArrayBuffer {
    const buffer = new ArrayBuffer(this.mediaBytes)
    const bytes = new Uint8Array(buffer), view = new DataView(buffer)
    bytes.set(MAGIC)
    view.setUint32(MAGIC.length, this.headerBytes.length, true)
    bytes.set(this.headerBytes, PREFIX_BYTES)
    let offset = PREFIX_BYTES + this.headerBytes.length
    const write = (block: ScalarBlocks, set: typeof view.setFloat64) => {
      for (let index = 0; index < block.length; index++, offset += block.BYTES_PER_ELEMENT) {
        set.call(view, offset, block[index], true)
      }
    }
    write(this.data.sampleTimesMs, view.setFloat64)
    write(this.data.frameOffsets, view.setUint32)
    write(this.data.ids, view.setUint32)
    write(this.data.positionsM, view.setFloat32)
    write(this.data.eventTicks, view.setUint32)
    write(this.data.eventIds, view.setUint32)
    bytes.set(this.data.eventKinds, offset)
    return buffer
  }

  /** Atomically rejects unsupported, over-budget or inconsistent assets before publication. */
  static decode(buffer: ArrayBuffer): FluidPlaybackClip {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < PREFIX_BYTES || buffer.byteLength > MAX_FLUID_BYTES) {
      throw new RangeError('Liquid playback media size is invalid')
    }
    const bytes = new Uint8Array(buffer), view = new DataView(buffer)
    if (!MAGIC.every((value, index) => bytes[index] === value)) throw new Error('Liquid playback magic is invalid')
    const headerLength = view.getUint32(MAGIC.length, true)
    const start = PREFIX_BYTES + headerLength
    if (headerLength < 2 || headerLength > MAX_HEADER_BYTES || start > buffer.byteLength) {
      throw new RangeError('Liquid playback header length is invalid')
    }
    let header: FileHeader
    try {
      header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(PREFIX_BYTES, start))) as FileHeader
    } catch {
      throw new Error('Liquid playback header JSON is invalid')
    }
    validateDimensions(header, validateHeader(header))
    if (checkMediaLength(header, headerLength) !== buffer.byteLength) {
      throw new RangeError('Liquid playback media length does not match header')
    }

    let offset = start
    const read = <T extends ScalarBlocks>(block: T, get: typeof view.getFloat64): T => {
      for (let index = 0; index < block.length; index++, offset += block.BYTES_PER_ELEMENT) {
        block[index] = get.call(view, offset, true)
      }
      return block
    }
    return new FluidPlaybackClip(header, {
      sampleTimesMs: read(new Float64Array(header.sampleCount), view.getFloat64),
      frameOffsets: read(new Uint32Array(header.sampleCount + 1), view.getUint32),
      ids: read(new Uint32Array(header.particleRows), view.getUint32),
      positionsM: read(new Float32Array(header.particleRows * 2), view.getFloat32),
      eventTicks: read(new Uint32Array(header.eventCount), view.getUint32),
      eventIds: read(new Uint32Array(header.eventCount), view.getUint32),
      eventKinds: bytes.slice(offset),
      massKg: header.massKg,
      maxDensityRatio: header.maxDensityRatio,
    }, DECODED_DATA)
  }

  /** Finds the last timestamp at or before normalized local milliseconds. */
  private heldSample(timeMs: number): number {
    let low = 0, high = this.sampleCount
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2)
      if (this.data.sampleTimesMs[middle] <= timeMs) low = middle
      else high = middle
    }
    return low
  }
}

/** Uses the same clip-local clamping as fixed-topology deformations. */
function normalizeTime(timeMs: number, durationMs: number): number {
  return Number.isFinite(timeMs) ? Math.min(durationMs, Math.max(0, timeMs)) : 0
}

/** Converts from local milliseconds to a potentially fractional physics tick. */
function toTick(timeMs: number, stepHz: number): number {
  return timeMs * stepHz / 1000
}

/** Checks solver identity, safe integral clock duration and positive physical conversion factors. */
function validateHeader(header: FluidPlaybackHeader): number {
  if (header?.solverVersion !== 1) throw new Error('Liquid playback solver version is unsupported')
  for (const value of [header.generationId, header.recipeHash]) {
    if (typeof value !== 'string' || !value.length || value.length > 256) throw new Error('Liquid playback identity is invalid')
  }
  if (!Number.isInteger(header.stepHz) || header.stepHz < 1 || header.stepHz > 1000) {
    throw new RangeError('Liquid playback step rate is invalid')
  }
  const ticks = toTick(header.durationMs, header.stepHz)
  if (!Number.isFinite(header.durationMs) || !Number.isSafeInteger(ticks) || ticks < 1 || ticks > MAX_FLUID_TICKS) throw new RangeError('Liquid playback tick count is invalid')
  for (const value of [header.pixelsPerMeter, header.spacingM]) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError('Liquid playback physical units are invalid')
  }
  return ticks
}

/** Checks typed-array slots and matching lengths before copying any supplied arrays. */
function validateBufferShapes(data: FluidPlaybackData): void {
  if (!(data?.sampleTimesMs instanceof Float64Array) || !(data.frameOffsets instanceof Uint32Array)
    || !(data.ids instanceof Uint32Array) || !(data.positionsM instanceof Float32Array)
    || !(data.eventTicks instanceof Uint32Array) || !(data.eventIds instanceof Uint32Array)
    || !(data.eventKinds instanceof Uint8Array) || data.frameOffsets.length !== data.sampleTimesMs.length + 1
    || data.positionsM.length !== data.ids.length * 2 || data.eventTicks.length !== data.eventIds.length
    || data.eventTicks.length !== data.eventKinds.length) {
    throw new RangeError('Liquid playback buffers have invalid shapes')
  }
}

/** Rejects unsafe capture dimensions and nonfinite scalar diagnostics before allocating. */
function validateDimensions(header: FileHeader, ticks: number): void {
  const { sampleCount, particleRows, eventCount, massKg, maxDensityRatio } = header
  if (!Number.isSafeInteger(sampleCount) || sampleCount < 2 || sampleCount > ticks + 1
    || !Number.isSafeInteger(particleRows) || particleRows < 0 || particleRows > sampleCount * MAX_FLUID_PARTICLES
    || !Number.isSafeInteger(eventCount) || eventCount < 0 || eventCount > Math.min(MAX_FLUID_EVENTS, (ticks * 2 + 1) * MAX_FLUID_PARTICLES)) {
    throw new RangeError('Liquid playback frame or event dimensions are invalid')
  }
  if (!Number.isFinite(massKg) || massKg <= 0 || !Number.isFinite(massKg * MAX_FLUID_PARTICLES)
    || !Number.isFinite(maxDensityRatio) || maxDensityRatio < 0) {
    throw new RangeError('Liquid playback mass or density is invalid')
  }
}

/** Computes the complete v1 wire size using dimensions already checked against the clock. */
function checkMediaLength(header: FileHeader, headerLength: number): number {
  const length = PREFIX_BYTES + headerLength + header.sampleCount * 8 + (header.sampleCount + 1) * 4
    + header.particleRows * 12 + header.eventCount * 9
  if (headerLength > MAX_HEADER_BYTES || length > MAX_FLUID_BYTES) throw new RangeError('Liquid playback exceeds its media byte limit')
  return length
}

/** Takes one snapshot of bounded worker arrays without retaining the caller's buffers. */
function copyData(data: FluidPlaybackData): FluidPlaybackData {
  return {
    sampleTimesMs: data.sampleTimesMs.slice(), frameOffsets: data.frameOffsets.slice(),
    ids: data.ids.slice(), positionsM: data.positionsM.slice(), eventTicks: data.eventTicks.slice(),
    eventIds: data.eventIds.slice(), eventKinds: data.eventKinds.slice(),
    massKg: data.massKg, maxDensityRatio: data.maxDensityRatio,
  }
}

/** Validates exact clock coverage, ordered whole-tick timestamps and finite sample-major positions in meters. */
function validateSamples(data: FluidPlaybackData, header: FluidPlaybackHeader): void {
  const { sampleTimesMs, frameOffsets, ids, positionsM } = data
  if (sampleTimesMs[0] !== 0 || sampleTimesMs[sampleTimesMs.length - 1] !== header.durationMs
    || frameOffsets[0] !== 0 || frameOffsets[sampleTimesMs.length] !== ids.length) {
    throw new RangeError('Liquid playback is missing its initial or terminal frame')
  }
  let previousTick = -1
  for (let sample = 0; sample < sampleTimesMs.length; sample++) {
    const fractionalTick = toTick(sampleTimesMs[sample], header.stepHz), tick = Math.round(fractionalTick)
    if (!Number.isFinite(tick) || Math.abs(fractionalTick - tick) > TICK_EPSILON || tick <= previousTick
      || frameOffsets[sample + 1] < frameOffsets[sample] || frameOffsets[sample + 1] - frameOffsets[sample] > MAX_FLUID_PARTICLES) {
      throw new RangeError('Liquid playback sample time or frame offset is invalid')
    }
    previousTick = tick
  }
  for (let index = 0; index < positionsM.length; index++) {
    if (!Number.isFinite(positionsM[index])) throw new RangeError('Liquid playback position must be finite')
  }
}

/**
 * Validates ordered, never-recycled births and active-ID drains, and checks every
 * sampled ID against the reconstructed physics population. At a shared tick drains
 * precede births. The live set is bounded by 512, even between saved samples.
 */
function indexEvents(data: FluidPlaybackData, header: FluidPlaybackHeader, totalTicks: number) {
  const { eventTicks, eventIds, eventKinds, sampleTimesMs, frameOffsets, ids } = data
  const emitted = new Uint32Array(totalTicks + 1), drained = new Uint32Array(totalTicks + 1)
  const live = new Set<number>()
  let event = 0, sample = 0, births = 0, drains = 0, latestId = 0
  for (let tick = 0; tick <= totalTicks; tick++) {
    let sawBirth = false
    while (event < eventTicks.length && eventTicks[event] === tick) {
      const id = eventIds[event], kind = eventKinds[event]
      if (kind === 1 && id > latestId && live.size < MAX_FLUID_PARTICLES) {
        latestId = id
        sawBirth = true
        live.add(id)
        births++
      } else if (kind === 2 && tick > 0 && !sawBirth && live.delete(id)) {
        drains++
      } else {
        throw new RangeError('Liquid playback birth or drain event is invalid')
      }
      event++
    }
    if (event < eventTicks.length && (eventTicks[event] < tick || eventTicks[event] > totalTicks)) {
      throw new RangeError('Liquid playback event ticks are out of order or range')
    }
    emitted[tick] = births
    drained[tick] = drains
    if (sample < sampleTimesMs.length && Math.round(toTick(sampleTimesMs[sample], header.stepHz)) === tick) {
      const start = frameOffsets[sample], end = frameOffsets[sample + 1]
      if (end - start !== live.size) throw new RangeError('Liquid playback frame does not match active IDs')
      let previousId = 0
      for (let row = start; row < end; row++) {
        const id = ids[row]
        if (id <= previousId || !live.has(id)) throw new RangeError('Liquid playback frame IDs are invalid')
        previousId = id
      }
      sample++
    }
  }
  return { emitted, drained }
}
