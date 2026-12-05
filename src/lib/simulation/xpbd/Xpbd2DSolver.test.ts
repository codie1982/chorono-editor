import { describe, expect, it } from 'vitest'
import { Xpbd2DSolver, type Xpbd2DSettings } from './index'

const zeroGravity = { x: 0, y: 0 }
const straightDistance = { a: 0, b: 1, restLengthMeters: 1, complianceMetersPerNewton: 0 }
const floor = { kind: 'box' as const, centerMeters: { x: 0, y: 1.5 }, halfExtentMeters: { x: 10, y: .5 }, angleRadians: 0 }

/** Common independent fixture with one free node and no forces. */
function solver(settings: Partial<Xpbd2DSettings> = {}): Xpbd2DSolver {
  return new Xpbd2DSolver({
    restPositionsMeters: [0, 0], inverseMasses: [1], distances: [], iterations: 4,
    dampingPerSecond: 0, collisionRadiusMeters: 0,
    gravityMetersPerSecondSquared: zeroGravity, ...settings,
  })
}

describe('shared CPU XPBD SI distance constraints', () => {
  it('preserves the center of mass and matches the independent two-body correction', () => {
    const settings = { restPositionsMeters: [0, 0, 2, 0], inverseMasses: [1, 1] }
    const rigid = solver({ ...settings, distances: [straightDistance] })
    expect(rigid.step(.1)).toMatchObject({ maxDistanceErrorMeters: 0, immovableConstraintCount: 0 })
    expect(Array.from(rigid.positions)).toEqual([.5, 0, 1.5, 0])
    const elastic = solver({ ...settings, distances: [{ ...straightDistance, complianceMetersPerNewton: .01 }] })
    // h=.1 s so alpha/h²=1, and Δλ=-1/(1+1+1)=-1/3.
    expect(elastic.step(.1).maxDistanceErrorMeters).toBeCloseTo(1 / 3, 12)
    expect(elastic.positions[0]).toBeCloseTo(1 / 3, 12)
    expect(elastic.positions[2]).toBeCloseTo(5 / 3, 12)
    expect(elastic.positions[0] + elastic.positions[2]).toBeCloseTo(2, 12)
  })

  it('keeps authored and moving zero-inverse-mass nodes exact and diagnoses contradictory pins', () => {
    const fixed = solver({
      restPositionsMeters: [0, 0, 2, 0], inverseMasses: [0, 1], distances: [straightDistance],
      initialVelocityMetersPerSecond: { x: 5, y: 0 },
    })
    fixed.step(.1)
    expect(Array.from(fixed.positions)).toEqual([0, 0, 1, 0])
    const driven = solver({ restPositionsMeters: [0, 0, 1, 0], inverseMasses: [0, 1], distances: [straightDistance] })
    driven.step(.1, Float64Array.of(.25, 0, NaN, NaN))
    expect(Array.from(driven.positions)).toEqual([.25, 0, 1.25, 0])
    const before = driven.positions.slice()
    expect(() => driven.step(.1, Float64Array.of(0, NaN, NaN, NaN))).toThrow(/pin targets/)
    expect(() => driven.step(.1, Float64Array.of(NaN, NaN, 8, 4))).toThrow(/zero inverse mass/)
    expect(driven.positions).toEqual(before)
    const overconstrained = solver({ restPositionsMeters: [0, 0, 2, 0], inverseMasses: [0, 0], distances: [straightDistance] })
    const measured = overconstrained.step(.1)
    expect(measured.immovableConstraintCount).toBe(1)
    expect(measured.maxDistanceErrorMeters).toBe(1)
    expect(Array.from(overconstrained.positions)).toEqual([0, 0, 2, 0])
  })

  it('resolves a collapsed distance deterministically without NaN or a moving center', () => {
    const joint = solver({ restPositionsMeters: [0, 0, 0, 0], inverseMasses: [1, 1], distances: [straightDistance] })
    expect(joint.step(.1).maxDistanceErrorMeters).toBe(0)
    expect(Array.from(joint.positions)).toEqual([-.5, 0, .5, 0])
  })

  it('matches semi-implicit free fall and per-second damping with independent sums', () => {
    const moving = solver({ initialVelocityMetersPerSecond: { x: 3, y: -2 }, gravityMetersPerSecondSquared: { x: 0, y: 9.81 } })
    const h = .02, count = 50
    for (let i = 0; i < count; i++) moving.step(h)
    expect(moving.positions[0]).toBeCloseTo(3 * h * count, 10)
    expect(moving.positions[1]).toBeCloseTo(-2 * h * count + 9.81 * h * h * count * (count + 1) / 2, 10)
    const damped = solver({ initialVelocityMetersPerSecond: { x: 4, y: 0 }, dampingPerSecond: Math.log(4) })
    damped.step(.25)
    damped.step(.25)
    expect(damped.positions[0]).toBeCloseTo(1 + Math.SQRT1_2, 10)
  })

  it('honors Physics Scene gravity replacement and bounded wind fields', () => {
    const positions = [0, 0, 2, 0], weights = [1, 1]
    const gravity = { id: 'gravity', kind: 'gravity' as const, acceleration: { x: 0, y: 10 },
      originMeters: { x: 0, y: 0 }, radiusMeters: .75 }
    const wind = { id: 'wind', kind: 'wind' as const, acceleration: { x: 2, y: 0 }, originMeters: { x: 0, y: 0 } }
    const scene = solver({ restPositionsMeters: positions, inverseMasses: weights,
      gravityMetersPerSecondSquared: { x: 0, y: 99 }, accelerations: [gravity, wind] })
    positions[0] = 77
    weights[0] = 0
    gravity.acceleration.y = 99
    scene.step(.1)
    expect(scene.positions[0]).toBeCloseTo(.02, 12)
    expect(scene.positions[1]).toBeCloseTo(.1, 12)
    expect(scene.positions[2]).toBeCloseTo(2.02, 12)
    expect(scene.positions[3]).toBe(0)
  })

  it('holds a 10 second suspended rope under the one percent relative-length target', () => {
    const pieces = 15
    const rest = Array.from({ length: pieces + 1 }, (_, index) => [index / 10, 0]).flat()
    const pinned = Array.from({ length: pieces + 1 }, (_, index) => index === 0 || index === pieces ? 0 : 1)
    // Give the cable slack relative to the straight initial span.
    const distances = Array.from({ length: pieces }, (_, index) => ({
      ...straightDistance, a: index, b: index + 1, restLengthMeters: .11,
    }))
    const cable = solver({ restPositionsMeters: rest, inverseMasses: pinned, distances,
      iterations: 48, dampingPerSecond: 1, gravityMetersPerSecondSquared: { x: 0, y: 9.81 } })
    for (let time = 0; time < 1200; time++) cable.step(1 / 120)
    expect(cable.positions[2 * pieces]).toBe(pieces / 10)
    expect(cable.positions[0]).toBe(0)
    expect(cable.positions[2 * Math.floor(pieces / 2) + 1]).toBeGreaterThan(.15)
    expect(cable.metrics.maxRelativeDistanceError).toBeLessThan(.01)
  })
})

describe('shared CPU XPBD one-way collision constraints', () => {
  it('does not tunnel through a thin ground box and keeps tangential velocity', () => {
    const moving = solver({
      initialVelocityMetersPerSecond: { x: 1, y: 100 }, colliders: [floor], collisionRadiusMeters: .1,
      gravityMetersPerSecondSquared: { x: 0, y: 9.81 },
    })
    expect(moving.step(.1).maxPenetrationMeters).toBeLessThan(1e-10)
    expect(moving.positions[1]).toBeCloseTo(.9, 12)
    const landedX = moving.positions[0]
    moving.step(.1)
    expect(moving.positions[0] - landedX).toBeCloseTo(.1, 12)
    expect(moving.positions[1]).toBeCloseTo(.9, 12)
  })

  it('projects onto the curved rounded-box corner and an oriented box face without artificial rebound', () => {
    const box = { ...floor, centerMeters: { x: 0, y: 0 }, halfExtentMeters: { x: 1, y: 1 } }
    const corner = solver({ restPositionsMeters: [1.12, 1.16], colliders: [box], collisionRadiusMeters: .5 })
    corner.step(.1)
    expect(corner.positions[0]).toBeCloseTo(1.3, 12)
    expect(corner.positions[1]).toBeCloseTo(1.4, 12)
    const rotated = solver({ restPositionsMeters: [.4, 0], collisionRadiusMeters: .2,
      colliders: [{ ...box, halfExtentMeters: { x: 2, y: .5 }, angleRadians: Math.PI / 2 }] })
    rotated.step(.1)
    rotated.step(.1)
    expect(rotated.positions[0]).toBeCloseTo(.7, 12)
    expect(rotated.positions[1]).toBeCloseTo(0, 12)
    expect(rotated.metrics.maxPenetrationMeters).toBeLessThan(1e-10)
  })

  it('extrudes a centered circle overlap deterministically and sweeps a through-going node', () => {
    const circle = { kind: 'circle' as const, centerMeters: { x: 0, y: 0 }, radiusMeters: 1 }
    const centered = solver({ collisionRadiusMeters: .2, colliders: [circle] })
    centered.step(.1)
    centered.step(.1)
    expect(centered.positions[0]).toBeCloseTo(1.2, 12)
    expect(centered.positions[1]).toBe(0)
    const crossing = solver({ restPositionsMeters: [-2, 0], collisionRadiusMeters: .2, colliders: [circle],
      initialVelocityMetersPerSecond: { x: 40, y: 0 } })
    crossing.step(.1)
    crossing.step(.1)
    expect(crossing.positions[0]).toBeCloseTo(-1.2, 12)
    expect(crossing.metrics.maxPenetrationMeters).toBeLessThan(1e-10)
  })

  it('rejects unsupported budgets and degenerate obstacle dimensions before starting', () => {
    expect(() => solver({ iterations: 999 })).toThrow(/solver budget/)
    expect(() => solver({ colliders: [{ ...floor, halfExtentMeters: { x: 0, y: 1 } }] })).toThrow(/half-extents/)
    expect(() => solver({ colliders: [{ kind: 'circle', centerMeters: { x: 0, y: 0 }, radiusMeters: 0 }] })).toThrow(/circle radius/)
  })
})
