import { describe, expect, it } from 'vitest'
import { FluidPlaybackClip, type FluidPlaybackData, type FluidPlaybackHeader } from './FluidPlaybackClip'

const header: FluidPlaybackHeader = {
  solverVersion: 1,
  generationId: '72bbabacf8a854c1-generation',
  recipeHash: '72bbabacf8a854c1',
  durationMs: 40,
  stepHz: 100,
  pixelsPerMeter: 100,
  spacingM: 0.04,
}

/** A 20ms capture cadence with an absent-at-any-sample birth/drain between samples. */
function data(): FluidPlaybackData {
  return {
    sampleTimesMs: Float64Array.of(0, 20, 40),
    frameOffsets: Uint32Array.of(0, 2, 3, 3),
    ids: Uint32Array.of(1, 2, 3),
    positionsM: Float32Array.of(-1.5, 1.25, 3, -2, 5.25, 6),
    // Tick 0: 1 & 2 born. Tick 1: drain 1. Tick 2: drain 2, birth 3.
    // Tick 3: birth 4. Tick 4: drain 3 & 4.
    eventTicks: Uint32Array.of(0, 0, 1, 2, 2, 3, 4, 4),
    eventIds: Uint32Array.of(1, 2, 1, 2, 3, 4, 3, 4),
    eventKinds: Uint8Array.of(1, 1, 2, 2, 1, 1, 2, 2),
    massKg: 0.125,
    maxDensityRatio: 1.125,
  }
}

/** Rewrites only portable header bytes so bogus dimensions remain distinct from payload truncation. */
function withFileHeader(buffer: ArrayBuffer, patch: Record<string, unknown>): ArrayBuffer {
  const bytes = new Uint8Array(buffer)
  const oldSize = new DataView(buffer).getUint32(8, true)
  const metadata = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + oldSize)))
  const metadataBytes = new TextEncoder().encode(JSON.stringify({ ...metadata, ...patch }))
  const payload = bytes.subarray(12 + oldSize)
  const output = new Uint8Array(12 + metadataBytes.length + payload.length)
  output.set(bytes.subarray(0, 8))
  new DataView(output.buffer).setUint32(8, metadataBytes.length, true)
  output.set(metadataBytes, 12)
  output.set(payload, 12 + metadataBytes.length)
  return output.buffer
}

describe('FluidPlaybackClip v1 physical playback', () => {
  it('holds recorded sample IDs and meter coordinates and reports exact between-sample event statistics', () => {
    const clip = new FluidPlaybackClip(header, data())
    expect(clip.sampleCount).toBe(3)
    expect(clip.sampleTimeAt(2)).toBe(40)
    expect(clip.sampleTimeAt(3)).toBeUndefined()
    expect(clip.massKg).toBe(0.125)
    expect(clip.maxDensityRatio).toBe(1.125)
    expect(clip.frameAt(19.999)).toEqual({
      timeMs: 0, ids: Uint32Array.of(1, 2), positionsM: Float32Array.of(-1.5, 1.25, 3, -2),
    })
    expect(clip.frameAt(20)).toEqual({ timeMs: 20, ids: Uint32Array.of(3), positionsM: Float32Array.of(5.25, 6) })
    expect(clip.frameAt(1000).ids).toHaveLength(0)
    expect(clip.frameAt(Number.NaN).timeMs).toBe(0)
    expect(clip.frameAt(-0.01).timeMs).toBe(0)

    expect(clip.statisticsAt(9.999)).toEqual({ emitted: 2, drained: 0, active: 2, massKg: 0.25 })
    expect(clip.statisticsAt(10)).toEqual({ emitted: 2, drained: 1, active: 1, massKg: 0.125 })
    expect(clip.statisticsAt(30)).toEqual({ emitted: 4, drained: 2, active: 2, massKg: 0.25 })
    expect(clip.statisticsAt(40)).toEqual({ emitted: 4, drained: 4, active: 0, massKg: 0 })
    expect(clip.eventCount).toBe(8)
    expect(clip.eventAt(5)).toEqual({ tick: 3, id: 4, kind: 1 })
    expect(clip.eventAt(7)).toEqual({ tick: 4, id: 4, kind: 2 })
    expect(clip.eventAt(8)).toBeUndefined()
  })

  it('owns captured arrays and decoder media while frames are borrowed without copying', () => {
    const mutableInput = data()
    const mutableHeader = { ...header }
    const clip = new FluidPlaybackClip(mutableHeader, mutableInput)
    mutableInput.positionsM[0] = 900
    mutableInput.ids[0] = 99
    mutableInput.eventKinds[0] = 2
    mutableHeader.recipeHash = 'edited'
    const first = clip.frameAt(0)
    expect(first.positionsM[0]).toBe(-1.5)
    expect(first.ids[0]).toBe(1)
    expect(clip.header).toEqual(header)
    expect(clip.eventAt(0)).toEqual({ tick: 0, id: 1, kind: 1 })
    expect(clip.frameAt(1).positionsM.buffer).toBe(first.positionsM.buffer)
    expect(clip.frameAt(20).ids.buffer).toBe(first.ids.buffer)
    expect(clip.frameAt(20).ids.byteOffset).toBe(first.ids.byteOffset + 8)

    const bytes = clip.encode()
    expect(new TextDecoder().decode(bytes.slice(0, 8))).toBe('CHFL2D01')
    const decoded = FluidPlaybackClip.decode(bytes)
    expect(new Uint8Array(decoded.encode())).toEqual(new Uint8Array(bytes))
    new Uint8Array(bytes).fill(0)
    expect(decoded.header).toEqual(header)
    expect(decoded.frameAt(0)).toEqual(first)
    expect(decoded.eventAt(7)).toEqual(clip.eventAt(7))
    expect(decoded.statisticsAt(10)).toEqual(clip.statisticsAt(10))
    expect(decoded.byteLength).toBe(clip.byteLength)
  })

  it('admits a complete empty simulation and keeps exact terminal duration', () => {
    const empty = new FluidPlaybackClip(header, {
      sampleTimesMs: Float64Array.of(0, 40), frameOffsets: Uint32Array.of(0, 0, 0),
      ids: new Uint32Array(), positionsM: new Float32Array(),
      eventTicks: new Uint32Array(), eventIds: new Uint32Array(), eventKinds: new Uint8Array(),
      massKg: 0.125, maxDensityRatio: 0,
    })
    const replay = FluidPlaybackClip.decode(empty.encode())
    expect(replay.frameAt(39.999).timeMs).toBe(0)
    expect(replay.frameAt(400).timeMs).toBe(40)
    expect(replay.statisticsAt(40)).toEqual({ emitted: 0, drained: 0, active: 0, massKg: 0 })
  })

  it('rejects non-tick samples, incorrect frame counts and nonfinite physical state', () => {
    expect(() => new FluidPlaybackClip({ ...header, durationMs: 20_000 }, data())).toThrow(/tick count/)
    expect(() => new FluidPlaybackClip(header, { ...data(), sampleTimesMs: Float64Array.of(0, 21, 40) })).toThrow(/sample time/)
    expect(() => new FluidPlaybackClip(header, { ...data(), sampleTimesMs: Float64Array.of(0, 20, 30) })).toThrow(/terminal frame/)
    expect(() => new FluidPlaybackClip(header, { ...data(), frameOffsets: Uint32Array.of(0, 4, 3, 3) })).toThrow(/frame offset/)
    expect(() => new FluidPlaybackClip(header, { ...data(), ids: Uint32Array.of(2, 1, 3) })).toThrow(/frame IDs/)
    expect(() => new FluidPlaybackClip(header, { ...data(), ids: Uint32Array.of(1, 2, 8) })).toThrow(/frame IDs/)
    expect(() => new FluidPlaybackClip(header, { ...data(), positionsM: Float32Array.of(0, 0, 0, 0, 0, Infinity) })).toThrow(/position/)
    expect(() => new FluidPlaybackClip(header, { ...data(), massKg: Number.NaN })).toThrow(/mass/)
  })

  it('rejects recycled IDs, multiple drains, same-tick after-birth drains and out-of-range events', () => {
    const reused = data()
    reused.eventIds[5] = 2
    expect(() => new FluidPlaybackClip(header, reused)).toThrow(/birth or drain/)
    const duplicate = data()
    duplicate.eventIds[7] = 3
    expect(() => new FluidPlaybackClip(header, duplicate)).toThrow(/birth or drain/)
    const disordered = data()
    disordered.eventKinds[3] = 1
    disordered.eventIds[3] = 3
    disordered.eventKinds[4] = 2
    disordered.eventIds[4] = 2
    expect(() => new FluidPlaybackClip(header, disordered)).toThrow(/birth or drain/)
    const late = data()
    late.eventTicks[7] = 5
    expect(() => new FluidPlaybackClip(header, late)).toThrow(/event ticks/)
  })

  it('rejects malformed and excessive media before trusting its declared dimensions', () => {
    const bytes = new FluidPlaybackClip(header, data()).encode()
    const badMagic = bytes.slice(0)
    new Uint8Array(badMagic)[0] = 0
    expect(() => FluidPlaybackClip.decode(badMagic)).toThrow(/magic/)
    expect(() => FluidPlaybackClip.decode(bytes.slice(0, -1))).toThrow(/length does not match/)
    const trailing = new Uint8Array(bytes.byteLength + 1)
    trailing.set(new Uint8Array(bytes))
    expect(() => FluidPlaybackClip.decode(trailing.buffer)).toThrow(/length does not match/)
    expect(() => FluidPlaybackClip.decode(withFileHeader(bytes, { solverVersion: 2 }))).toThrow(/solver version/)
    expect(() => FluidPlaybackClip.decode(withFileHeader(bytes, { sampleCount: 1_000_000 }))).toThrow(/dimensions/)
    expect(() => FluidPlaybackClip.decode(withFileHeader(bytes, { durationMs: '40' }))).toThrow(/tick count/)
    expect(() => FluidPlaybackClip.decode(withFileHeader(bytes, {
      durationMs: 14_400, sampleCount: 1441, particleRows: 1441 * 512, eventCount: 32769,
    }))).toThrow(/dimensions/)
    expect(() => FluidPlaybackClip.decode(new ArrayBuffer(16 * 1024 * 1024 + 1))).toThrow(/media size/)
  })
})
