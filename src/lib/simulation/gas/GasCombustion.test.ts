import { describe, expect, it } from 'vitest'
import { solveGasSimulation, type GasSimulationInput } from './GasSimulation'

const oneCell: GasSimulationInput = {
  stepHz: 10, durationMs: 100, sampleFps: 10,
  domain: { x: 0, y: 0, width: 1, height: 1 }, columns: 1, rows: 1,
  emitter: { x: 0, y: 0, width: 1, height: 1, smokePerSecond: 0, heatPerSecond: 0, velocityX: 0, velocityY: 0 },
  ambientK: 300, thermalLift: 0, smokeWeight: 0, smokeDecay: 0, cooling: 0, openTop: false,
  gravity: { x: 0, y: 0 }, fields: [], colliders: [],
  combustion: { fuelPerSecond: .2, ignitionK: 300, burnRate: 2, heatReleaseK: 400, smokeYield: .5 },
}

describe('G6 visual combustion in the shared Gas solver', () => {
  it('matches closed-form fuel, heat, smoke and emission at the exact ignition threshold', () => {
    const result = solveGasSimulation(oneCell)
    const burn = .02 * (1 - Math.exp(-.2))
    expect(result.sampleTimesMs).toEqual(Float64Array.of(0, 100))
    expect(result.fuel).toEqual(Float32Array.of(0, .02 - burn))
    expect(result.emission).toEqual(Float32Array.of(0, burn / .1))
    expect(result.temperature).toEqual(Float32Array.of(300, 300 + 400 * burn))
    expect(result.smoke).toEqual(Float32Array.of(0, .5 * 1.2 * burn))
    expect(result.diagnostics.burnedFuelKgPerMeter).toBeCloseTo(1.2 * burn, 12)
    expect(result.diagnostics.reactionSmokeKgPerMeter).toBeCloseTo(.5 * 1.2 * burn, 12)
    expect(result.diagnostics.injectedSmokeKgPerMeter).toBe(0)
    expect(solveGasSimulation(oneCell)).toEqual(result)
  })

  it('suppresses reaction below ignition and without fuel, and admits newly injected heat before reaction', () => {
    const cold = { ...oneCell, combustion: { ...oneCell.combustion!, ignitionK: 301 } }
    const dormant = solveGasSimulation(cold)
    expect(dormant.emission).toEqual(Float32Array.of(0, 0))
    expect(dormant.fuel).toEqual(Float32Array.of(0, .02))
    expect(dormant.smoke).toEqual(Float32Array.of(0, 0))
    expect(dormant.diagnostics.burnedFuelKgPerMeter).toBe(0)
    const hot = solveGasSimulation({ ...cold, emitter: { ...cold.emitter, heatPerSecond: 10 } })
    expect(hot.emission![1]).toBeGreaterThan(0)
    const empty = solveGasSimulation({ ...cold, emitter: { ...cold.emitter, heatPerSecond: 10 },
      combustion: { ...cold.combustion, fuelPerSecond: 0 } })
    expect(empty.emission).toEqual(Float32Array.of(0, 0))
    expect(empty.temperature).toEqual(Float32Array.of(300, 301))
  })

  it('caps unburned fuel at one and leaves fully occluded sources and solids empty', () => {
    const settings = { ...oneCell.combustion!, ignitionK: 1000, fuelPerSecond: 1000 }
    const saturated = solveGasSimulation({ ...oneCell, combustion: settings })
    expect(saturated.fuel).toEqual(Float32Array.of(0, 1))
    expect(saturated.emission).toEqual(Float32Array.of(0, 0))
    const ground = { kind: 'box', centerMeters: { x: .5, y: .5 }, halfExtentMeters: { x: .5, y: .5 }, angleRadians: 0 } as const
    const solid = solveGasSimulation({ ...oneCell, colliders: [ground] })
    expect(solid.diagnostics.clippedEmitterFraction).toBe(1)
    expect(solid.temperature).toEqual(Float32Array.of(300, 300))
    expect(solid.fuel).toEqual(Float32Array.of(0, 0))
    expect(solid.emission).toEqual(Float32Array.of(0, 0))
  })

  it('advects dormant fuel through the same MAC flow, independently of sample rate', () => {
    const input: GasSimulationInput = {
      ...oneCell, stepHz: 60, sampleFps: 30, durationMs: 1200,
      domain: { x: 0, y: 0, width: 2.4, height: 2.4 }, columns: 12, rows: 12,
      emitter: { ...oneCell.emitter, x: .8, y: 1.8, width: .8, height: .4, velocityY: -3 },
      combustion: { ...oneCell.combustion!, ignitionK: 1000, fuelPerSecond: .5 },
    }
    const fine = solveGasSimulation(input)
    const coarse = solveGasSimulation({ ...input, sampleFps: 15 })
    const count = 144
    const finalFuel = fine.fuel!.subarray(fine.fuel!.length - count)
    expect(finalFuel.subarray(0, 9 * 12).some(value => value > .001)).toBe(true)
    expect(fine.emission!.every(value => value === 0)).toBe(true)
    for (let sample = 0; sample < coarse.sampleTimesMs.length; sample++) {
      expect(coarse.fuel!.subarray(sample * count, (sample + 1) * count))
        .toEqual(fine.fuel!.subarray(sample * 2 * count, (sample * 2 + 1) * count))
    }
    expect(fine.diagnostics).toEqual(coarse.diagnostics)
  })

  it('keeps plain Gas channel shape and reserves all four Flame channels before allocation', () => {
    const plain = solveGasSimulation({ ...oneCell, combustion: undefined })
    expect('fuel' in plain || 'emission' in plain).toBe(false)
    expect('burnedFuelKgPerMeter' in plain.diagnostics || 'reactionSmokeKgPerMeter' in plain.diagnostics).toBe(false)
    expect(plain.temperature).toEqual(Float32Array.of(300, 300))
    expect(() => solveGasSimulation({ ...oneCell, columns: 64, rows: 64, durationMs: 30_000 })).toThrow(/media byte budget/)
    expect(() => solveGasSimulation({ ...oneCell, combustion: { ...oneCell.combustion!, burnRate: -1 } })).toThrow(/Invalid Gas combustion/)
  })
})
