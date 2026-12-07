import { SimulationClock } from '../SimulationClock'
import { MAX_GAS_BYTES, MAX_GAS_GRID_CELLS, MAX_GAS_SUBSTEPS, MAX_GAS_TICKS } from './GasLimits'

const MAGIC = {
  1: new TextEncoder().encode('CHGS2D01'),
  2: new TextEncoder().encode('CHGS2D02'),
}
const MAGIC_BYTES = MAGIC[1].byteLength
const PREFIX_BYTES = MAGIC_BYTES + 4
const MAX_HEADER_BYTES = 4096
const SAMPLE_TIME_EPSILON_MS = 1e-8
const DECODED_DATA = Symbol('owned gas playback arrays')

/** Identifies one complete renderer-independent grid generation. Visual placement is scene-owned. */
export interface GasPlaybackHeader {
  readonly solverVersion: 1 | 2
  readonly recipeHash: string
  readonly generationId: string
  readonly stepHz: number
  readonly durationMs: number
  readonly pixelsPerMeter: number
  readonly columns: number
  readonly rows: number
}

/** Solver-run diagnostics preserved without recomputing a physical solve during playback. */
export interface GasPlaybackDiagnostics {
  readonly divergenceBefore: number
  readonly divergenceAfter: number
  readonly relativePressureResidual: number
  readonly maxCfl: number
  readonly maxSubsteps: number
  /** Injected 2D cross-section mass in kilograms per meter of depth. */
  readonly injectedSmokeKgPerMeter: number
  readonly clippedEmitterFraction: number
  /** Paired combustion diagnostics, in kg per meter of slab depth. */
  readonly burnedFuelKgPerMeter?: number
  readonly reactionSmokeKgPerMeter?: number
}

/** Dense, sample-major and then row-major cells, +X right and +Y down. */
export interface GasPlaybackData {
  readonly sampleTimesMs: Float64Array
  /** Smoke density in kg/m³. */
  readonly smoke: Float32Array
  /** Absolute temperature in K. */
  readonly temperature: Float32Array
  /** Fuel mass fraction and instantaneous consumption rate (fraction/s), present together in v2. */
  readonly fuel?: Float32Array
  readonly emission?: Float32Array
  readonly diagnostics: GasPlaybackDiagnostics
}

export interface GasPlaybackFrame {
  readonly timeMs: number
  /** Borrowed row-major density and temperature views. Do not mutate or transfer them. */
  readonly smoke: Float32Array
  readonly temperature: Float32Array
  readonly fuel?: Float32Array
  readonly emission?: Float32Array
}

interface CombustionChannels {
  readonly fuel: Float32Array
  readonly emission: Float32Array
}

interface FileHeader extends GasPlaybackHeader {
  readonly sampleCount: number
  readonly diagnostics: GasPlaybackDiagnostics
}

type ScalarBlock = Float64Array | Float32Array

/**
 * Owns a complete fixed-grid Smoke playback generation. It records raw physics
 * channels, with no appearance, velocity, pressure or checkpoint/resume data.
 * Frame reads hold the preceding sample and borrow channel views without copying.
 *
 * CHGS2D01 wire format: magic, little-endian uint32 JSON metadata length, UTF-8
 * metadata, Float64 times then separate Float32 smoke and temperature blocks.
 * CHGS2D02 appends Float32 fuel and emission blocks in the same sample-major
 * order. The matching solver version is required. Decode owns all typed arrays.
 */
export class GasPlaybackClip {
  readonly header: GasPlaybackHeader
  readonly sampleCount: number
  readonly diagnostics: GasPlaybackDiagnostics
  /** Retained playback arrays and encoded metadata in bytes. */
  readonly byteLength: number
  private readonly cellCount: number
  private readonly mediaBytes: number
  private readonly metadata: Uint8Array
  private readonly times: Float64Array
  private readonly smoke: Float32Array
  private readonly temperature: Float32Array
  private readonly combustion?: CombustionChannels

  /** Admits an exact schedule and the entire worker result before publication. */
  constructor(header: GasPlaybackHeader, result: GasPlaybackData, ownership?: typeof DECODED_DATA) {
    const { sampleTimesMs, smoke, temperature } = result
    if (!(sampleTimesMs instanceof Float64Array) || !(smoke instanceof Float32Array) || !(temperature instanceof Float32Array)) {
      throw new RangeError('Smoke playback needs typed times, smoke and temperature')
    }
    const { solverVersion, recipeHash, generationId, stepHz, durationMs, pixelsPerMeter, columns, rows } = header
    this.header = Object.freeze({ solverVersion, recipeHash, generationId, stepHz, durationMs, pixelsPerMeter, columns, rows })
    this.sampleCount = sampleTimesMs.length
    this.diagnostics = freezeDiagnostics(result.diagnostics, solverVersion)
    const file = { ...this.header, sampleCount: this.sampleCount, diagnostics: this.diagnostics }
    const { clock, cellCount } = validateHeader(file)
    this.cellCount = cellCount
    const values = cellCount * this.sampleCount
    if (smoke.length !== values || temperature.length !== values) throw new RangeError('Smoke playback channel lengths are invalid')
    const combustion = validateCombustion(result, solverVersion, values)
    this.metadata = new TextEncoder().encode(JSON.stringify(file))
    this.mediaBytes = mediaLength(this.sampleCount, cellCount, this.metadata.byteLength, solverVersion)
    this.byteLength = this.mediaBytes - PREFIX_BYTES
    this.times = ownership === DECODED_DATA ? sampleTimesMs : sampleTimesMs.slice()
    this.smoke = ownership === DECODED_DATA ? smoke : smoke.slice()
    this.temperature = ownership === DECODED_DATA ? temperature : temperature.slice()
    if (combustion) {
      this.combustion = ownership === DECODED_DATA ? combustion
        : { fuel: combustion.fuel.slice(), emission: combustion.emission.slice() }
    }
    validateSamples(clock, this.times, this.smoke, this.temperature, this.combustion)
  }

  /** Returns a recorded sample's local milliseconds, or undefined outside the clip. */
  sampleTimeAt(index: number): number | undefined {
    return this.times[index]
  }

  /** Clamps local milliseconds to the complete clip and holds the previous recorded grid. */
  frameAt(timeMs: number): GasPlaybackFrame {
    const time = Number.isFinite(timeMs) ? Math.min(this.header.durationMs, Math.max(0, timeMs)) : 0
    let low = 0, high = this.sampleCount
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2)
      if (this.times[middle] <= time) low = middle
      else high = middle
    }
    const start = low * this.cellCount, end = start + this.cellCount
    const frame = { timeMs: this.times[low], smoke: this.smoke.subarray(start, end), temperature: this.temperature.subarray(start, end) }
    if (!this.combustion) return frame
    return { ...frame, fuel: this.combustion.fuel.subarray(start, end), emission: this.combustion.emission.subarray(start, end) }
  }

  /** Creates a new transferable portable byte buffer without exposing owned samples. */
  encode(): ArrayBuffer {
    const buffer = new ArrayBuffer(this.mediaBytes)
    const bytes = new Uint8Array(buffer), view = new DataView(buffer)
    bytes.set(MAGIC[this.header.solverVersion])
    view.setUint32(MAGIC_BYTES, this.metadata.byteLength, true)
    bytes.set(this.metadata, PREFIX_BYTES)
    let offset = PREFIX_BYTES + this.metadata.byteLength
    const write = (block: ScalarBlock, set: typeof view.setFloat64) => {
      for (let index = 0; index < block.length; index++, offset += block.BYTES_PER_ELEMENT) {
        set.call(view, offset, block[index], true)
      }
    }
    write(this.times, view.setFloat64)
    write(this.smoke, view.setFloat32)
    write(this.temperature, view.setFloat32)
    if (this.combustion) {
      write(this.combustion.fuel, view.setFloat32)
      write(this.combustion.emission, view.setFloat32)
    }
    return buffer
  }

  /** Validates dimensions and exact file length before allocating typed channel blocks. */
  static decode(buffer: ArrayBuffer): GasPlaybackClip {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < PREFIX_BYTES || buffer.byteLength > MAX_GAS_BYTES) {
      throw new RangeError('Smoke playback media size is invalid')
    }
    const bytes = new Uint8Array(buffer), view = new DataView(buffer)
    const version = bytes[MAGIC_BYTES - 1] === MAGIC[2][MAGIC_BYTES - 1] ? 2 : 1
    if (!MAGIC[version].every((value, index) => bytes[index] === value)) throw new Error('Smoke playback magic is invalid')
    const length = view.getUint32(MAGIC_BYTES, true)
    const start = PREFIX_BYTES + length
    if (length < 2 || length > MAX_HEADER_BYTES || start > buffer.byteLength) throw new RangeError('Smoke playback header length is invalid')
    let file: FileHeader
    try {
      file = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(PREFIX_BYTES, start))) as FileHeader
    } catch {
      throw new Error('Smoke playback header JSON is invalid')
    }
    const { cellCount } = validateHeader(file)
    if (file.solverVersion !== version) throw new Error('Smoke playback solver version does not match magic')
    freezeDiagnostics(file.diagnostics, version)
    if (mediaLength(file.sampleCount, cellCount, length, version) !== buffer.byteLength) {
      throw new RangeError('Smoke playback media length does not match header')
    }

    let offset = start
    const read = <T extends ScalarBlock>(block: T, get: typeof view.getFloat64): T => {
      for (let index = 0; index < block.length; index++, offset += block.BYTES_PER_ELEMENT) {
        block[index] = get.call(view, offset, true)
      }
      return block
    }
    const values = file.sampleCount * cellCount
    const sampleTimesMs = read(new Float64Array(file.sampleCount), view.getFloat64)
    const smoke = read(new Float32Array(values), view.getFloat32)
    const temperature = read(new Float32Array(values), view.getFloat32)
    const combustion = version === 2
      ? { fuel: read(new Float32Array(values), view.getFloat32), emission: read(new Float32Array(values), view.getFloat32) }
      : undefined
    return new GasPlaybackClip(file, { sampleTimesMs, smoke, temperature, ...combustion, diagnostics: file.diagnostics }, DECODED_DATA)
  }
}

/** Validate identity, SI mapping, bounded dimensions and an inclusive regular fixed-step schedule. */
function validateHeader(file: FileHeader) {
  if (file?.solverVersion !== 1 && file?.solverVersion !== 2) throw new Error('Smoke playback solver version is unsupported')
  for (const value of [file.recipeHash, file.generationId]) {
    if (typeof value !== 'string' || !value.length || value.length > 256) throw new Error('Smoke playback identity is invalid')
  }
  if (!Number.isFinite(file.pixelsPerMeter) || file.pixelsPerMeter <= 0) throw new RangeError('Smoke playback physical scale is invalid')
  const { columns, rows, durationMs, stepHz, sampleCount } = file
  if (!Number.isSafeInteger(columns) || !Number.isSafeInteger(rows) || columns < 1 || rows < 1 || columns * rows > MAX_GAS_GRID_CELLS) {
    throw new RangeError('Smoke playback grid dimensions exceed supported cells')
  }
  if (!Number.isFinite(durationMs) || !Number.isSafeInteger(stepHz) || stepHz <= 0 || stepHz > 1000
    || !Number.isSafeInteger(sampleCount) || sampleCount < 2) throw new RangeError('Smoke playback clock is invalid')
  const ticks = durationMs * stepHz / 1000
  if (!Number.isSafeInteger(ticks) || ticks < 1 || ticks > MAX_GAS_TICKS || sampleCount > ticks + 1 || ticks % (sampleCount - 1) !== 0) {
    throw new RangeError('Smoke playback clock exceeds supported fixed steps or sample cadence')
  }
  const clock = new SimulationClock({ durationMs, stepHz, sampleFps: stepHz / (ticks / (sampleCount - 1)) })
  return { clock, cellCount: columns * rows }
}

/** Preserve canonical v1 diagnostics, optionally extending v2 with a complete nonnegative reaction report. */
function freezeDiagnostics(input: GasPlaybackDiagnostics, version: GasPlaybackHeader['solverVersion']): GasPlaybackDiagnostics {
  if (!input) throw new Error('Smoke playback diagnostics are missing')
  const { divergenceBefore, divergenceAfter, relativePressureResidual, maxCfl, maxSubsteps,
    injectedSmokeKgPerMeter, clippedEmitterFraction } = input
  if (![divergenceBefore, divergenceAfter, relativePressureResidual, maxCfl, injectedSmokeKgPerMeter, clippedEmitterFraction]
    .every(value => Number.isFinite(value) && value >= 0)
    || clippedEmitterFraction > 1 || !Number.isSafeInteger(maxSubsteps) || maxSubsteps < 1 || maxSubsteps > MAX_GAS_SUBSTEPS) {
    throw new RangeError('Smoke playback diagnostics are invalid')
  }
  const common = { divergenceBefore, divergenceAfter, relativePressureResidual, maxCfl, maxSubsteps,
    injectedSmokeKgPerMeter, clippedEmitterFraction }
  const { burnedFuelKgPerMeter, reactionSmokeKgPerMeter } = input
  if (burnedFuelKgPerMeter === undefined && reactionSmokeKgPerMeter === undefined) return Object.freeze(common)
  if (version !== 2 || burnedFuelKgPerMeter === undefined || reactionSmokeKgPerMeter === undefined
    || !Number.isFinite(burnedFuelKgPerMeter) || burnedFuelKgPerMeter < 0
    || !Number.isFinite(reactionSmokeKgPerMeter) || reactionSmokeKgPerMeter < 0) {
    throw new RangeError('Smoke playback reaction diagnostics require a complete nonnegative version 2 pair')
  }
  return Object.freeze({ ...common, burnedFuelKgPerMeter, reactionSmokeKgPerMeter })
}

/** Check that version 2 has both dense channel blocks before copying any data. */
function validateCombustion(result: GasPlaybackData, version: GasPlaybackHeader['solverVersion'], values: number): CombustionChannels | undefined {
  const { fuel, emission } = result
  if (version === 1 && fuel === undefined && emission === undefined) return undefined
  if (version !== 2 || !(fuel instanceof Float32Array) || !(emission instanceof Float32Array)
    || fuel.length !== values || emission.length !== values) {
    throw new RangeError('Fire playback requires paired fuel and emission blocks matching the version 2 grid')
  }
  return { fuel, emission }
}

/** Calculate exact media size from already-bounded dimensions. */
function mediaLength(samples: number, cells: number, headerLength: number, version: GasPlaybackHeader['solverVersion']): number {
  const cellBytes = version === 2 ? 16 : 8
  const length = PREFIX_BYTES + headerLength + samples * (8 + cellBytes * cells)
  if (headerLength > MAX_HEADER_BYTES || length > MAX_GAS_BYTES) throw new RangeError('Smoke playback exceeds its media byte limit')
  return length
}

/** Check every recorded channel against its physical range and the exact inclusive sample schedule. */
function validateSamples(clock: SimulationClock, times: Float64Array, smoke: Float32Array, temperature: Float32Array,
  combustion: CombustionChannels | undefined): void {
  if (times[0] !== 0 || times[times.length - 1] !== clock.durationMs) throw new RangeError('Smoke playback is missing its initial or terminal frame')
  const expectedTimes = clock.sampleTimesMs()
  for (let index = 0; index < times.length; index++) {
    if (!Number.isFinite(times[index]) || Math.abs(times[index] - expectedTimes[index]) > SAMPLE_TIME_EPSILON_MS) {
      throw new RangeError('Smoke playback samples must match the fixed-step cadence')
    }
  }
  for (let index = 0; index < smoke.length; index++) {
    if (!Number.isFinite(smoke[index]) || smoke[index] < 0 || !Number.isFinite(temperature[index]) || temperature[index] < 0) {
      throw new RangeError('Smoke playback requires nonnegative finite density and absolute temperature')
    }
  }
  if (!combustion) return
  const { fuel, emission } = combustion
  for (let index = 0; index < fuel.length; index++) {
    if (!Number.isFinite(fuel[index]) || fuel[index] < 0 || fuel[index] > 1
      || !Number.isFinite(emission[index]) || emission[index] < 0) {
      throw new RangeError('Fire playback requires fuel fraction from 0 to 1 and nonnegative finite emission')
    }
  }
}
