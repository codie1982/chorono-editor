import { describe, expect, it } from 'vitest'
import { FluidBoundary } from './FluidBoundary'
import { FluidDensityConstraints } from './FluidDensityConstraints'
import { FluidKernel, latticeAreaM2 } from './FluidKernel'
import { FluidNeighbors } from './FluidNeighbors'
import { solveFluidSimulation, type FluidSimulationInput, type FluidSimulationResult } from './FluidSimulation'

const base: FluidSimulationInput = {
  stepHz: 10,
  durationMs: 2000,
  sampleFps: 10,
  bounds: { x: 0, y: 0, width: 2, height: 4 },
  emitter: { x: .95, y: .15, width: .1, height: .1, rate: 0, seed: 6, initialCount: 1 },
  spacingM: .1,
  restDensityKgM2: 10,
  iterations: 4,
  colliders: [],
  accelerationMps2: { x: 0, y: 0 },
  maxParticles: 128,
}

function frame(result: FluidSimulationResult, index: number) {
  const from = result.frameOffsets[index]
  const to = result.frameOffsets[index + 1]
  return { ids: Array.from(result.ids.subarray(from, to)), xy: Array.from(result.positionsM.subarray(2 * from, 2 * to)) }
}

function events(result: FluidSimulationResult) {
  return Array.from(result.eventTicks, (tick, index) => [tick, result.eventIds[index], result.eventKinds[index]])
}

describe('normalized planar PBF kernel and neighborhood', () => {
  it('integrates to one over area, has the analytic weights and exact radial gradient', () => {
    const kernel = new FluidKernel(1)
    expect(kernel.weight(0) + kernel.weight(.25)).toBeCloseTo(91 / (16 * Math.PI), 12)
    expect(.5 * kernel.gradientFactor(.25)).toBeCloseTo(-6.75 / Math.PI, 12)
    expect(kernel.weight(1)).toBe(0)
    expect(kernel.gradientFactor(2)).toBe(0)
    let integral = 0
    const n = 10_000
    for (let i = 0; i < n; i++) {
      const r = (i + .5) / n
      integral += 2 * Math.PI * r * kernel.weight(r * r) / n
    }
    expect(integral).toBeCloseTo(1, 7)
    const dh = 1e-5
    const difference = (kernel.weight((.5 + dh) ** 2) - kernel.weight((.5 - dh) ** 2)) / (2 * dh)
    expect(difference).toBeCloseTo(-6.75 / Math.PI, 8)
  })

  it('matches all pairs across negative, diagonal, repeated and exact-support cells', () => {
    const positions = Float64Array.of(-1, -1, -.75, -.75, -.1, -.15, 0, 0, 1, 0, -1, 0, 1.1, .8, 1.1, .8)
    const count = positions.length / 2
    const grid = new FluidNeighbors(1, count)
    const scratch = new Uint32Array(count)
    for (const length of [count, count - 3]) {
      grid.build(positions, length)
      for (let i = 0; i < length; i++) {
        const allPairs = Array.from({ length }, (_, j) => j).filter(j => j !== i
          && Math.hypot(positions[2 * j] - positions[2 * i], positions[2 * j + 1] - positions[2 * i + 1]) < 1)
        const actual = Array.from(scratch.subarray(0, grid.read(i, scratch)))
        expect(actual.sort((a, b) => a - b)).toEqual(allPairs)
      }
    }
  })

  it('relaxes compression in Jacobi order without moving the unbounded pairwise center of mass', () => {
    const boundary = new FluidBoundary({ x: -1, y: -1, width: 2, height: 2 }, .1, [])
    const constraints = new FluidDensityConstraints(.1, 4, boundary)
    const row = Float64Array.of(-.0075, 0, -.0025, 0, .0025, 0, .0075, 0)
    const before = constraints.measure(row, 4)
    expect(before).toBeGreaterThan(1.2)
    constraints.solve(row, 4, 4)
    expect(constraints.measure(row, 4)).toBeLessThan(1.025)
    expect(row[0] + row[2] + row[4] + row[6]).toBeCloseTo(0, 12)
    expect(row[1] + row[3] + row[5] + row[7]).toBe(0)
  })
})

describe('G3 closed tank playback simulation', () => {
  it('calibrates a lattice including its tank corners and preserves all mass at rest', () => {
    const input: FluidSimulationInput = {
      ...base,
      bounds: { x: 0, y: 0, width: 1, height: 1 },
      emitter: { x: .05, y: .05, width: .9, height: .9, rate: 0, initialCount: 81, seed: 2 },
    }
    const result = solveFluidSimulation(input)
    expect(result.massKg).toBeCloseTo(16 * Math.PI / 510, 13)
    expect(result.maxDensityRatio).toBeCloseTo(1, 13)
    expect(frame(result, 0)).toEqual(frame(result, 20))
    expect(frame(result, 20).ids).toEqual(Array.from({ length: 81 }, (_, i) => i + 1))
    expect(result.eventTicks.every(tick => tick === 0)).toBe(true)
    expect(result.eventKinds.every(kind => kind === 1)).toBe(true)
  })

  it('preserves all exact birth/drain serials, playback at shared ticks and the physical mass identity', () => {
    const input: FluidSimulationInput = {
      ...base,
      emitter: { ...base.emitter, rate: 2 },
      drain: { x: .8, y: .6, width: .4, height: .1 },
      accelerationMps2: { x: 0, y: 2 },
    }
    const clip = solveFluidSimulation(input)
    const coarse = solveFluidSimulation({ ...input, sampleFps: 5 })
    expect(events(clip)).toEqual([
      [0, 1, 1], [5, 2, 1], [6, 1, 2], [10, 3, 1], [11, 2, 2], [15, 4, 1], [16, 3, 2], [20, 5, 1],
    ])
    expect(events(coarse)).toEqual(events(clip))
    expect(frame(clip, 6).ids).toEqual([2])
    expect(frame(clip, 20).ids).toEqual([4, 5])
    expect(clip.sampleTimesMs[20]).toBe(2000)
    for (let i = 0; i < coarse.sampleTimesMs.length; i++) expect(frame(coarse, i)).toEqual(frame(clip, 2 * i))
    const initialAndEmittedMass = 5 * clip.massKg
    const liveAndDrainedMass = (frame(clip, 20).ids.length + 3) * clip.massKg
    expect(initialAndEmittedMass).toBeCloseTo(liveAndDrainedMass, 13)
    expect(clip.massKg).toBeCloseTo(latticeAreaM2(.1) * 10, 13)
    expect(coarse.maxDensityRatio).toBe(clip.maxDensityRatio)
  })

  it('uses semi-implicit free fall, then stops at the inset tank floor', () => {
    const result = solveFluidSimulation({
      ...base, durationMs: 1000, bounds: { ...base.bounds, height: 1 }, accelerationMps2: { x: 0, y: 2 },
    })
    expect(frame(result, 3).xy[1]).toBeCloseTo(.2 + .02 * 6, 7)
    expect(frame(result, 10).xy[1]).toBeCloseTo(.95, 7)
    for (let i = 0; i <= 10; i++) expect(frame(result, i).xy[1]).toBeLessThanOrEqual(.95 + 1e-7)
  })

  it('stops a fast center before thin shared Ground and applies a radial field only inside', () => {
    const ground = { kind: 'box', centerMeters: { x: 1, y: .81 }, halfExtentMeters: { x: 1, y: .01 }, angleRadians: 0 } as const
    const fast = solveFluidSimulation({ ...base, durationMs: 1000, colliders: [ground], accelerationMps2: { x: 0, y: 200 } })
    expect(frame(fast, 1).xy[1]).toBeCloseTo(.75, 5)
    expect(frame(fast, 10).xy[1]).toBeCloseTo(.75, 5)
    const circle = { kind: 'circle', centerMeters: { x: 1, y: .7 }, radiusMeters: .15 } as const
    const circleContact = solveFluidSimulation({ ...base, durationMs: 1000, colliders: [circle], accelerationMps2: { x: 0, y: 200 } })
    expect(frame(circleContact, 1).xy[1]).toBeCloseTo(.5, 5)
    expect(frame(circleContact, 10).xy[1]).toBeCloseTo(.5, 5)
    const field = { id: 'wind', kind: 'wind', originMeters: { x: 1, y: .2 }, acceleration: { x: 2, y: 0 }, radiusMeters: .01 } as const
    const gravity = { ...field, id: 'local-gravity', kind: 'gravity', originMeters: { x: .5, y: 2 } } as const
    const result = solveFluidSimulation({ ...base, accelerationMps2: { x: 0, y: 2 }, fields: [field, gravity] })
    expect(frame(result, 1).xy[0]).toBeCloseTo(1.02, 7)
    expect(frame(result, 2).xy[0]).toBeCloseTo(1.04, 7)
    expect(frame(result, 2).xy[1]).toBeCloseTo(.2, 7)
  })

  it('bakes the default-size tank and its timed emitter without dropping scheduled mass', () => {
    const input: FluidSimulationInput = {
      ...base, stepHz: 120, sampleFps: 30, durationMs: 1200,
      bounds: { x: 8, y: 4, width: 3.2, height: 2.2 },
      emitter: { x: 8.08, y: 4.08, width: 1.04, height: .56, rate: 12, initialCount: 12, seed: 42 },
      spacingM: .08, restDensityKgM2: 1000, iterations: 5, accelerationMps2: { x: 0, y: 9.81 },
    }
    const result = solveFluidSimulation(input)
    expect(result.sampleTimesMs).toHaveLength(37)
    expect(result.eventKinds).toHaveLength(26)
    expect(result.eventKinds.every(kind => kind === 1)).toBe(true)
    expect(frame(result, 36).ids).toHaveLength(26)
    expect(frame(result, 36).xy.every(Number.isFinite)).toBe(true)
    expect(result.maxDensityRatio).toBeLessThan(1.3)
  })

  it('caps broad-phase work explicitly before returning a truncated neighbor set', () => {
    const grid = new FluidNeighbors(1, 3, 2)
    grid.build(Float64Array.of(0, 0, 0, .25, 0, -.25), 3)
    expect(() => grid.read(0, new Uint32Array(3))).toThrow(/work budget/)
  })

  it('repeats the full recording and reports saturation, invalid budgets and cancellation explicitly', () => {
    const input = { ...base, emitter: { ...base.emitter, width: .6, height: .2, initialCount: 5 } }
    expect(solveFluidSimulation(input)).toEqual(solveFluidSimulation(input))
    expect(frame(solveFluidSimulation(input), 0)).not.toEqual(frame(solveFluidSimulation({ ...input, emitter: { ...input.emitter, seed: 1500 } }), 0))
    expect(() => solveFluidSimulation({ ...base, emitter: { ...base.emitter, rate: 2 }, maxParticles: 1 })).toThrow(/capacity/)
    expect(() => solveFluidSimulation({ ...base, emitter: { ...base.emitter, initialCount: 2 } })).toThrow(/too little free space/)
    expect(() => solveFluidSimulation({ ...base, maxParticles: 513 })).toThrow(/capacity/)
    expect(() => solveFluidSimulation({ ...base, bounds: { x: 0, y: 0, width: 100, height: 100 }, spacingM: .1 })).toThrow(/grid capacity/)
    const control = new AbortController()
    control.abort()
    expect(() => solveFluidSimulation(base, control.signal)).toThrow(/cancelled/)
  })
})
