import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { GasPlaybackClip, type GasPlaybackData, type GasPlaybackHeader } from './GasPlaybackClip'

const header: GasPlaybackHeader = {
  solverVersion: 1, recipeHash: 'bd902a048a284ac1', generationId: 'gas-generation-89',
  stepHz: 100, durationMs: 40, pixelsPerMeter: 100, columns: 2, rows: 2,
}

/** A complete 2×2 raw volume slice with 20ms output samples and 10ms solver ticks. */
function data(): GasPlaybackData {
  return {
    sampleTimesMs: Float64Array.of(0, 20, 40),
    smoke: Float32Array.of(0, 0, 0, 0, 0, .25, 0, .5, .0625, .125, 0, 1.125),
    temperature: Float32Array.of(293, 293, 293, 293, 293, 298.5, 293, 300, 294.125, 295.125, 293, 332),
    diagnostics: {
      divergenceBefore: .1, divergenceAfter: .0001, relativePressureResidual: .000001,
      maxCfl: .7, maxSubsteps: 2, injectedSmokeKgPerMeter: .1, clippedEmitterFraction: .125,
    },
  }
}

/** Rewrite untrusted portable metadata, preserving the exact payload bytes. */
function withHeader(buffer: ArrayBuffer, values: Record<string, unknown>): ArrayBuffer {
  const original = new Uint8Array(buffer)
  const oldSize = new DataView(buffer).getUint32(8, true)
  const header = JSON.parse(new TextDecoder().decode(original.subarray(12, 12 + oldSize)))
  const metadata = new TextEncoder().encode(JSON.stringify({ ...header, ...values }))
  const payload = original.subarray(12 + oldSize)
  const wire = new Uint8Array(12 + metadata.length + payload.length)
  wire.set(original.subarray(0, 8))
  new DataView(wire.buffer).setUint32(8, metadata.length, true)
  wire.set(metadata, 12)
  wire.set(payload, 12 + metadata.length)
  return wire.buffer
}

describe('GasPlaybackClip v1 Smoke playback', () => {
  it('holds the preceding row-major sample and preserves physical values and solver diagnostics', () => {
    const clip = new GasPlaybackClip(header, data())
    expect(clip.sampleCount).toBe(3)
    expect(clip.sampleTimeAt(2)).toBe(40)
    expect(clip.sampleTimeAt(3)).toBeUndefined()
    expect(clip.frameAt(19.999)).toEqual({
      timeMs: 0, smoke: Float32Array.of(0, 0, 0, 0), temperature: Float32Array.of(293, 293, 293, 293),
    })
    expect(clip.frameAt(20)).toEqual({
      timeMs: 20, smoke: Float32Array.of(0, .25, 0, .5), temperature: Float32Array.of(293, 298.5, 293, 300),
    })
    expect(clip.frameAt(10000).timeMs).toBe(40)
    expect(clip.frameAt(-10).timeMs).toBe(0)
    expect(clip.frameAt(Number.NaN).timeMs).toBe(0)
    expect(clip.diagnostics).toEqual(data().diagnostics)
  })

  it('owns worker input and decoded bytes while borrowing zero-copy sample views', () => {
    const input = data()
    const diagnostics = { ...input.diagnostics }
    const source = { ...header }
    const clip = new GasPlaybackClip(source, { ...input, diagnostics })
    const initial = clip.frameAt(0)
    input.smoke[0] = 5
    input.temperature[0] = 1000
    input.sampleTimesMs[0] = 10
    diagnostics.maxSubsteps = 5
    source.generationId = 'edited'
    expect(clip.frameAt(0).smoke[0]).toBe(0)
    expect(clip.frameAt(0).temperature[0]).toBe(293)
    expect(clip.diagnostics.maxSubsteps).toBe(2)
    expect(clip.header).toEqual(header)
    expect(clip.frameAt(20).smoke.buffer).toBe(initial.smoke.buffer)
    expect(clip.frameAt(20).temperature.buffer).toBe(initial.temperature.buffer)
    expect(clip.frameAt(20).smoke.byteOffset).toBe(initial.smoke.byteOffset + 16)

    const wire = clip.encode()
    expect(new TextDecoder().decode(wire.slice(0, 8))).toBe('CHGS2D01')
    // Recorded using the shipping v1 encoder before v2 combustion was implemented.
    expect(createHash('sha256').update(new Uint8Array(wire)).digest('hex'))
      .toBe('c84bf1e3ba251b7066341898c58f954ee698ec1a99d07bd954197b009bc5d25a')
    const decoded = GasPlaybackClip.decode(wire)
    expect(new Uint8Array(decoded.encode())).toEqual(new Uint8Array(wire))
    new Uint8Array(wire).fill(0)
    expect(decoded.frameAt(40)).toEqual(clip.frameAt(40))
    expect(decoded.diagnostics).toEqual(clip.diagnostics)
    expect(decoded.byteLength).toBe(clip.byteLength)
  })

  it('rejects off-cadence or incomplete capture and physically invalid channel values', () => {
    expect(() => new GasPlaybackClip(header, { ...data(), sampleTimesMs: Float64Array.of(0, 10, 40) })).toThrow(/cadence/)
    expect(() => new GasPlaybackClip(header, { ...data(), sampleTimesMs: Float64Array.of(0, 20, 30) })).toThrow(/terminal frame/)
    expect(() => new GasPlaybackClip(header, { ...data(), smoke: new Float32Array(10) })).toThrow(/channel lengths/)
    const negativeSmoke = data()
    negativeSmoke.smoke[4] = -.125
    expect(() => new GasPlaybackClip(header, negativeSmoke)).toThrow(/nonnegative/)
    const invalidTemperature = data()
    invalidTemperature.temperature[7] = Infinity
    expect(() => new GasPlaybackClip(header, invalidTemperature)).toThrow(/finite/)
    expect(() => new GasPlaybackClip(header, {
      ...data(), diagnostics: { ...data().diagnostics, clippedEmitterFraction: 1.01 },
    })).toThrow(/diagnostics/)
    expect(() => new GasPlaybackClip(header, {
      ...data(), diagnostics: { ...data().diagnostics, maxSubsteps: 9 },
    })).toThrow(/diagnostics/)
  })

  it('rejects malformed or excessive wire data before allocating channel buffers', () => {
    const wire = new GasPlaybackClip(header, data()).encode()
    const magic = wire.slice(0)
    new Uint8Array(magic)[0] = 0
    expect(() => GasPlaybackClip.decode(magic)).toThrow(/magic/)
    expect(() => GasPlaybackClip.decode(wire.slice(0, -1))).toThrow(/length does not match/)
    const extra = new Uint8Array(wire.byteLength + 1)
    extra.set(new Uint8Array(wire))
    expect(() => GasPlaybackClip.decode(extra.buffer)).toThrow(/length does not match/)
    expect(() => GasPlaybackClip.decode(withHeader(wire, { solverVersion: 2 }))).toThrow(/solver version/)
    expect(() => GasPlaybackClip.decode(withHeader(wire, { columns: 65, rows: 64 }))).toThrow(/grid dimensions/)
    expect(() => GasPlaybackClip.decode(withHeader(wire, { durationMs: 20_000 }))).toThrow(/fixed steps/)
    expect(() => GasPlaybackClip.decode(withHeader(wire, {
      durationMs: 12000, stepHz: 120, sampleCount: 1441, columns: 64, rows: 64,
    }))).toThrow(/media byte limit/)
  })
})

const fireHeader: GasPlaybackHeader = { ...header, solverVersion: 2 }

/** Same authored clock and grid as v1, with two independent combustion channels. */
function fireData() {
  const base = data()
  return {
    ...base,
    fuel: Float32Array.of(0, 0, 0, 0, .5, .125, 0, .25, .25, 1, 0, .125),
    emission: Float32Array.of(0, 0, 0, 0, 0, .875, 0, 1.25, 0, 0, 0, .75),
    diagnostics: { ...base.diagnostics, burnedFuelKgPerMeter: .2, reactionSmokeKgPerMeter: .1 },
  }
}

describe('GasPlaybackClip v2 Fire playback', () => {
  it('preserves the independent combustion fields, sample holds and diagnostic units', () => {
    const input = fireData()
    const clip = new GasPlaybackClip(fireHeader, input)
    expect(clip.frameAt(19.999).fuel).toEqual(new Float32Array(4))
    expect(clip.frameAt(20).fuel).toEqual(Float32Array.of(.5, .125, 0, .25))
    expect(clip.frameAt(20).emission).toEqual(Float32Array.of(0, .875, 0, 1.25))
    expect(clip.frameAt(20).fuel?.buffer).toBe(clip.frameAt(0).fuel?.buffer)
    expect(clip.frameAt(20).emission?.buffer).toBe(clip.frameAt(0).emission?.buffer)
    input.fuel[4] = 1
    input.emission[5] = 100
    expect(clip.frameAt(20).fuel?.[0]).toBe(.5)
    expect(clip.frameAt(20).emission?.[1]).toBe(.875)
    expect(clip.diagnostics.burnedFuelKgPerMeter).toBe(.2)
    expect(clip.diagnostics.reactionSmokeKgPerMeter).toBe(.1)

    const wire = clip.encode()
    expect(new TextDecoder().decode(wire.slice(0, 8))).toBe('CHGS2D02')
    const reopened = GasPlaybackClip.decode(wire)
    expect(new Uint8Array(reopened.encode())).toEqual(new Uint8Array(wire))
    new Uint8Array(wire).fill(0)
    expect(reopened.frameAt(20)).toEqual(clip.frameAt(20))
    expect(reopened.diagnostics).toEqual(clip.diagnostics)
  })

  it('rejects missing, incomplete, negative or out-of-range combustion state', () => {
    expect(() => new GasPlaybackClip(fireHeader, data())).toThrow(/paired fuel and emission/)
    expect(() => new GasPlaybackClip(fireHeader, { ...fireData(), emission: new Float32Array(1) })).toThrow(/grid/)
    expect(() => new GasPlaybackClip(header, { ...fireData(), diagnostics: data().diagnostics })).toThrow(/version 2 grid/)
    const badFuel = fireData()
    badFuel.fuel[7] = 1.01
    expect(() => new GasPlaybackClip(fireHeader, badFuel)).toThrow(/fuel fraction/)
    const badEmission = fireData()
    badEmission.emission[8] = -.1
    expect(() => new GasPlaybackClip(fireHeader, badEmission)).toThrow(/emission/)
    expect(() => new GasPlaybackClip(fireHeader, { ...fireData(), diagnostics: {
      ...data().diagnostics, burnedFuelKgPerMeter: .2,
    } })).toThrow(/reaction diagnostics/)
    expect(() => new GasPlaybackClip(fireHeader, { ...fireData(), diagnostics: {
      ...data().diagnostics, burnedFuelKgPerMeter: -1, reactionSmokeKgPerMeter: 0,
    } })).toThrow(/reaction diagnostics/)
    expect(new GasPlaybackClip(fireHeader, { ...fireData(), diagnostics: data().diagnostics }).diagnostics)
      .toEqual(data().diagnostics)
  })

  it('bounds and validates v2 media before copying, including the additional channel bytes', () => {
    const wire = new GasPlaybackClip(fireHeader, fireData()).encode()
    expect(() => GasPlaybackClip.decode(wire.slice(0, -4))).toThrow(/length does not match/)
    const badPayload = wire.slice(0)
    new DataView(badPayload).setFloat32(badPayload.byteLength - 4, -1, true)
    expect(() => GasPlaybackClip.decode(badPayload)).toThrow(/emission/)
    expect(() => GasPlaybackClip.decode(withHeader(wire, { solverVersion: 1 }))).toThrow(/solver version/)
    expect(() => GasPlaybackClip.decode(withHeader(wire, {
      durationMs: 2500, stepHz: 120, sampleCount: 301, columns: 64, rows: 64,
    }))).toThrow(/media byte limit/)
  })
})
