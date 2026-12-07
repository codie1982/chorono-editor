import { describe, expect, it } from 'vitest'
import { GasGrid } from './GasGrid'
import { GasPressureProjection } from './GasPressureProjection'
import { solveGasSimulation, type GasSimulationInput } from './GasSimulation'
import { GasSources } from './GasSources'

const base: GasSimulationInput = {
  stepHz: 20, durationMs: 1200, sampleFps: 10,
  domain: { x: 1.6, y: .72, width: 3.2, height: 2.24 },
  columns: 20, rows: 14,
  emitter: { x: 2.88, y: 2.48, width: .64, height: .32, smokePerSecond: 2, heatPerSecond: 0,
    velocityX: 0, velocityY: 0 },
  ambientK: 293.15, thermalLift: .17, smokeWeight: 0, smokeDecay: 0, cooling: 0,
  openTop: false, gravity: { x: 0, y: 0 }, fields: [], colliders: [],
}

describe('G5 matched gas pressure projection', () => {
  it('removes independent divergence on an anisotropic rectangular grid', () => {
    const grid = new GasGrid({ ...base, columns: 7, rows: 5 })
    const u = new Float64Array(grid.openU.length), v = new Float64Array(grid.openV.length)
    u[grid.uIndex(3, 2)] = 3
    const report = new GasPressureProjection(grid).project(u, v)
    const expected = 3 / (3.2 / 7) * Math.sqrt(2 / 35)
    expect(report.divergenceBefore).toBeCloseTo(expected, 12)
    expect(report.divergenceAfter / expected).toBeLessThan(1e-6)
    expect(report.relativePressureResidual).toBeLessThan(1e-6)
    expect(u.every((value, index) => grid.openU[index] || value === 0)).toBe(true)
    expect(v.every((value, index) => grid.openV[index] || value === 0)).toBe(true)
  })

  it('supports the open-top pressure reference and rejects closed boundary flux', () => {
    const open = new GasGrid({ ...base, columns: 1, rows: 1, openTop: true })
    const u = Float64Array.of(0, 0), v = Float64Array.of(-2, 0)
    const report = new GasPressureProjection(open).project(u, v)
    expect(report.divergenceBefore).toBeCloseTo(2 / base.domain.height, 12)
    expect(report.divergenceAfter).toBeLessThan(1e-12)
    expect(v[0]).toBeCloseTo(0, 12)
    const closed = new GasGrid({ ...base, columns: 1, rows: 1 })
    expect(() => new GasPressureProjection(closed).project(u, Float64Array.of(-2, 0)))
      .toThrow(/SIM_BOUNDARY_FLUX_INCOMPATIBLE/)
  })

  it('blocks a thin collider between centers and gauges separated closed compartments', () => {
    const wall = { kind: 'box', centerMeters: { x: 3.2, y: 1.84 }, halfExtentMeters: { x: .005, y: 1.2 }, angleRadians: 0 } as const
    const grid = new GasGrid({ ...base, colliders: [wall] })
    const u = new Float64Array(grid.openU.length), v = new Float64Array(grid.openV.length)
    expect(grid.fluid.every(Boolean)).toBe(true)
    for (let row = 0; row < grid.rows; row++) expect(grid.openU[grid.uIndex(10, row)]).toBe(0)
    u[grid.uIndex(2, 4)] = 2
    u[grid.uIndex(13, 4)] = -3
    const report = new GasPressureProjection(grid).project(u, v)
    expect(report.relativePressureResidual).toBeLessThan(1e-6)
  })
})

describe('G5 deterministic 2D Gas playback', () => {
  it('applies thermal buoyancy opposite local gravity without rotating it into wind', () => {
    const input: GasSimulationInput = {
      ...base,
      domain: { x: 0, y: 0, width: 2, height: 1 }, columns: 2, rows: 1,
      emitter: { ...base.emitter, smokePerSecond: 0 },
      gravity: { x: 0, y: 9.81 }, thermalLift: .2, smokeWeight: .5,
      fields: [
        { id: 'gravity', kind: 'gravity', originMeters: { x: 1, y: .5 }, acceleration: { x: 5, y: 0 }, radiusMeters: .1 },
        { id: 'wind', kind: 'wind', originMeters: { x: 1, y: .5 }, acceleration: { x: 3, y: 4 } },
      ],
    }
    const grid = new GasGrid(input)
    const u = new Float64Array(grid.openU.length), v = new Float64Array(grid.openV.length)
    new GasSources(input, grid).applyForces(u, v, Float64Array.of(2, 2), Float64Array.of(30, 30), .1)
    // Net +X acceleration is 5 + 3 − (0.2*30 − 0.5*2) = 3 m/s².
    expect(u).toEqual(Float64Array.of(0, .1 * 3, 0))
    expect(v.every(value => value === 0)).toBe(true)
  })

  it('retains exact ambient and zero smoke for blank input', () => {
    const input = { ...base, emitter: { ...base.emitter, smokePerSecond: 0 }, gravity: { x: 0, y: 9.81 } }
    const result = solveGasSimulation(input)
    expect(result.sampleTimesMs).toEqual(Float64Array.from({ length: 13 }, (_, i) => i * 100))
    expect(result.smoke.every(value => value === 0)).toBe(true)
    expect(result.temperature.every(value => value === Math.fround(input.ambientK))).toBe(true)
    expect(result.diagnostics.injectedSmokeKgPerMeter).toBe(0)
  })

  it('matches exact stationary injection and independently integrated decay with clipped source area', () => {
    const input = {
      ...base, columns: 4, rows: 3, domain: { x: 0, y: 0, width: 4, height: 3 },
      emitter: { ...base.emitter, x: -.5, y: 1, width: 1, height: 1, heatPerSecond: 100 },
      thermalLift: 0, smokeDecay: .8, cooling: .5,
    }
    const { smoke, temperature, diagnostics } = solveGasSimulation(input)
    const finalOffset = 12 * 12
    expect(smoke[finalOffset + 4]).toBeCloseTo((2 * .5 / .8) * (1 - Math.exp(-.8 * 1.2)), 7)
    expect(temperature[finalOffset + 4]).toBeCloseTo(base.ambientK + (100 * .5 / .5) * (1 - Math.exp(-.5 * 1.2)), 4)
    expect(diagnostics.injectedSmokeKgPerMeter).toBeCloseTo(2 * .5 * 1.2, 12)
    expect(diagnostics.clippedEmitterFraction).toBeCloseTo(.5, 12)
  })

  it('advects hot smoke upward, keeps solid cells at ambient and is sample-rate independent', () => {
    const ground = { kind: 'box', centerMeters: { x: 3.2, y: 2.24 }, halfExtentMeters: { x: .64, y: .08 }, angleRadians: 0 } as const
    const input = { ...base, stepHz: 120, sampleFps: 30, colliders: [ground], gravity: { x: 0, y: 9.81 },
      emitter: { ...base.emitter, heatPerSecond: 450 } }
    const warm = solveGasSimulation(input)
    const cold = solveGasSimulation({ ...input, emitter: base.emitter })
    const coarse = solveGasSimulation({ ...input, sampleFps: 15 })
    const count = input.columns * input.rows
    const centroidY = (smoke: Float32Array) => {
      const last = smoke.subarray(smoke.length - count)
      const mass = last.reduce((sum, value) => sum + value, 0)
      return last.reduce((sum, value, index) => sum + value * (Math.floor(index / input.columns) + .5) * .16, 0) / mass
    }
    expect(warm.diagnostics.injectedSmokeKgPerMeter).toBeCloseTo(2 * .64 * .32 * 1.2, 12)
    expect(warm.diagnostics.divergenceBefore).toBeGreaterThan(.1)
    expect(warm.diagnostics.relativePressureResidual).toBeLessThan(1e-4)
    expect(centroidY(warm.smoke)).toBeLessThan(centroidY(cold.smoke) - .08)
    for (let sample = 0; sample < coarse.sampleTimesMs.length; sample++) {
      const fineSample = sample * 2
      expect(coarse.smoke.slice(sample * count, (sample + 1) * count)).toEqual(warm.smoke.slice(fineSample * count, (fineSample + 1) * count))
      const solid = sample * count + 9 * input.columns + 10
      expect(coarse.smoke[solid]).toBe(0)
      expect(coarse.temperature[solid]).toBe(Math.fround(base.ambientK))
    }
    expect(coarse.diagnostics).toEqual(warm.diagnostics)
    expect(solveGasSimulation(input)).toEqual(warm)
  })

  it('supports the authored default warm recipe at its actual raster resolution', () => {
    const input = {
      ...base, stepHz: 120, sampleFps: 30, openTop: true, gravity: { x: 0, y: 9.81 },
      domain: { x: 8, y: 4.2, width: 3.2, height: 2.4 }, columns: 27, rows: 20,
      emitter: { x: 9.28, y: 6.24, width: .64, height: .24, smokePerSecond: 1.3, heatPerSecond: 110,
        velocityX: 0, velocityY: -.35 },
      thermalLift: .022, smokeWeight: .08, smokeDecay: .15, cooling: .35,
    }
    const warm = solveGasSimulation(input)
    expect(warm.sampleTimesMs).toHaveLength(37)
    expect(warm.smoke.byteLength + warm.temperature.byteLength + warm.sampleTimesMs.byteLength).toBe(160_136)
    expect(warm.diagnostics.injectedSmokeKgPerMeter).toBeCloseTo(1.3 * .64 * .24 * 1.2, 12)
    expect(warm.diagnostics.maxCfl).toBeLessThan(.9)
    expect(warm.diagnostics.maxSubsteps).toBe(1)
    expect(warm.diagnostics.relativePressureResidual).toBeLessThan(1e-4)
    expect(warm.smoke.subarray(warm.smoke.length - 540).some(value => value > .1)).toBe(true)
  })

  it('rejects insufficient fixed-step and portable media budgets and a cancelled run', () => {
    expect(() => solveGasSimulation({ ...base, emitter: { ...base.emitter, velocityX: 1000 } })).toThrow(/CFL/)
    expect(() => solveGasSimulation({ ...base, rows: 90, columns: 90 })).toThrow(/capacity/)
    expect(() => solveGasSimulation({ ...base, rows: 64, columns: 64, durationMs: 30_000, stepHz: 30, sampleFps: 30 })).toThrow(/media byte budget/)
    const control = new AbortController()
    control.abort()
    expect(() => solveGasSimulation(base, control.signal)).toThrow(/cancelled/)
  })
})
