import Matter from 'matter-js'
import { describe, expect, it } from 'vitest'
import type { FractureBondGraph } from '@/lib/types/fractureCluster'
import type { RigidBodyBakeRecipe, RigidBodySnapshot, RigidFractureEvent } from '@/lib/types/physics'
import { MATTER_BASE_DELTA_MS } from '../MatterContactVelocity'
import { applyMatterFractureRadialImpulse, fractureRadialImpulseAt } from '../MatterFractureImpulse'
import { MatterBodyFactory } from '../MatterBodyFactory'
import { MatterPhysicsBackend } from '../MatterPhysicsBackend'

const SCALE = 100
const GENERATION = 'runtime-wall'
const SOURCE = 'rigid:wall'
const STRIKER = 'rigid:ball'
const MATERIAL = { densityKgPerSquareMeter: 12.5, friction: 0, restitution: 0, airFriction: 0 }

/** Make independently dimensioned root and fragment snapshots. The parent is
 * a 40 × 40 px, 2 kg plate, divided into two equal 1 kg bodies. */
function wallFixture(minimumSpeed = 200) {
  const source: RigidBodySnapshot = {
    bodyId: SOURCE, layerId: 'wall', motionType: 'dynamic', collider: 'compoundPolygon',
    colliderPartsPx: [
      [{ x: -20, y: -20 }, { x: 20, y: -20 }, { x: -20, y: 20 }],
      [{ x: 20, y: -20 }, { x: 20, y: 20 }, { x: -20, y: 20 }],
    ],
    material: MATERIAL, centerPx: { x: 120, y: 40 }, widthPx: 40, heightPx: 40, angleDeg: 0,
    initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0,
    visual: { widthPx: 40, heightPx: 40, anchorX: 20, anchorY: 20, uniformScale: 1 },
  }
  const striker: RigidBodySnapshot = {
    ...source, bodyId: STRIKER, layerId: 'ball', collider: 'circle', colliderPartsPx: undefined,
    centerPx: { x: 40, y: 40 }, widthPx: 20, heightPx: 20,
    visual: { widthPx: 20, heightPx: 20, anchorX: 10, anchorY: 10, uniformScale: 1 },
    material: { ...MATERIAL, densityKgPerSquareMeter: 100 / Math.PI },
    initialVelocityPxPerSecond: { x: 240, y: 0 },
  }
  const eventId = GENERATION + ':event'
  const fragments = [-10, 10].map((dx, index): RigidBodySnapshot => {
    const layerId = GENERATION + '-fragment-' + index
    const centerOfMassLocalPx = { x: 20 + dx, y: 20 }
    return {
      ...source, bodyId: 'rigid:' + layerId, layerId, collider: 'compoundPolygon',
      colliderPartsPx: [[{ x: -10, y: -20 }, { x: 10, y: -20 }, { x: 10, y: 20 }, { x: -10, y: 20 }]],
      centerPx: { x: 120 + dx, y: 40 }, widthPx: 20,
      visual: { ...source.visual, centerOfMassLocalPx },
      activation: { kind: 'fractureFragment', sourceBodyId: SOURCE, eventId, sourceLocalOffsetPx: { x: dx, y: 0 } },
    }
  })
  const event: RigidFractureEvent = {
    id: eventId, sourceBodyId: SOURCE, fragmentBodyIds: fragments.map(body => body.bodyId), tick: 0, timeMs: 0,
    trigger: { kind: 'impact', minimumRelativeNormalSpeedPxPerSecond: minimumSpeed, colliderBodyIds: [STRIKER] },
    waitForTrigger: true,
  }
  const recipe: RigidBodyBakeRecipe = {
    version: 1, kind: 'rigidPose', source: { kind: 'rigidScene', ownerId: 'main', revision: 'aaaaaaaaaaaaaaaa' },
    recipeHash: 'bbbbbbbbbbbbbbbb', timelineId: 'main', startTimeMs: 0, durationMs: 1000, stepHz: 120, sampleFps: 30,
    pixelsPerMeter: SCALE, gravityMetersPerSecondSquared: { x: 0, y: 0 }, solverId: 'matter-js', solverVersion: '0.20.0',
    bodies: [source, striker, ...fragments], fractureEvents: [event],
    appliedFracture: {
      schemaVersion: 1, worldId: 'world', generationId: GENERATION, topologyHash: 'cccccccccccccccc',
      groupLayerId: GENERATION + '-group', worldToGroup: [1, 0, 0, 1, -100, -20], groupAngleDeg: 0,
    },
  }
  return { source, striker, fragments, event, recipe }
}

/** Advance explicitly at the recipe's fixed solver rate. */
function advance(backend: MatterPhysicsBackend, count: number, hz = 120): void {
  for (let tick = 0; tick < count; tick++) backend.step(1000 / hz)
}

/** Two parts sharing a 40 px seam on the source centerline. */
function bondFixture(fragments: readonly RigidBodySnapshot[]): FractureBondGraph {
  const defaults = { impulseStrength: 5, damageThreshold: 10, damageDecayPerSecond: 0,
    relativeNormalSpeedScale: 0, variation: 0, seed: 42 }
  return {
    schemaVersion: 1, graphId: 'runtime-wall-bonds', generationId: GENERATION, generationTopologyHash: 'cccccccccccccccc',
    compiler: { id: 'shared-boundary-bonds', version: 1 }, defaults, overrides: [],
    fragmentIds: fragments.map(fragment => fragment.layerId), graphHash: 'dddddddddddddddd',
    bonds: [{ bondId: 'shared-edge', fragmentAId: fragments[0].layerId, fragmentBId: fragments[1].layerId,
      origin: 'sharedBoundary', sharedBoundaryLengthPx: 40, sharedBoundaryMidpointPx: { x: 20, y: 20 },
      normalFromAToB: { x: 1, y: 0 }, initialState: 'intact', unbreakable: false, ...defaults }],
  }
}

describe('applied fracture uses the shared Matter world', () => {
  it('holds the intact wall until the exact off-sample Dynamic strike and conserves collision momentum', () => {
    const { recipe, fragments } = wallFixture()
    const backend = new MatterPhysicsBackend()
    backend.initialize(recipe)
    try {
      advance(backend, 25)
      expect(backend.readPose(SOURCE)).toEqual({ centerX: 120, centerY: 40, angleDeg: 0 })
      expect(backend.readPose(fragments[0].bodyId)).toEqual({ centerX: 110, centerY: 40, angleDeg: 0 })
      expect(backend.drainEvents()).toEqual([])
      advance(backend, 1)
      const events = backend.drainEvents()
      const hit = events.find(item => item.kind === 'fracture')
      expect(hit).toMatchObject({ tick: 26, bodyIds: [STRIKER, SOURCE], fracture: { contactBodyId: STRIKER } })
      expect(hit!.timeMs).toBeCloseTo(26 * 1000 / 120, 9)
      expect(hit!.fracture!.relativeNormalSpeedPxPerSecond).toBeCloseTo(240, 8)
      expect(hit!.fracture!.contactNormal!.x).toBeCloseTo(1, 10)
      expect(hit!.fracture!.contactNormal!.y).toBeCloseTo(0, 10)
      advance(backend, 10)
      const bodies = [STRIKER, ...fragments.map(fragment => fragment.bodyId)]
      const before = bodies.map(body => backend.readPose(body).centerX)
      advance(backend, 1)
      const displacement = bodies.reduce((sum, body, i) => sum + backend.readPose(body).centerX - before[i], 0)
      // Three 1 kg masses, 0.1% relative momentum tolerance (handbook p. 34).
      expect(Math.abs(displacement * 120 - 240)).toBeLessThan(.24)
    } finally { backend.dispose() }
  })

  it('keeps below-threshold and filtered contacts intact without a fracture marker', () => {
    const weak = wallFixture(300).recipe
    const { recipe, source, striker, fragments } = wallFixture()
    const filtered = { ...recipe, bodies: [
      { ...source, collisionFilter: { category: 2, mask: 2 } },
      { ...striker, collisionFilter: { category: 4, mask: 4 } },
      ...fragments,
    ] }
    for (const [input, collides] of [[weak, true], [filtered, false]] as const) {
      const backend = new MatterPhysicsBackend()
      backend.initialize(input)
      try {
        advance(backend, 72)
        expect(backend.readPose(SOURCE)).toEqual({ centerX: 120, centerY: 40, angleDeg: 0 })
        expect(backend.readPose(fragments[1].bodyId)).toEqual({ centerX: 130, centerY: 40, angleDeg: 0 })
        const events = backend.drainEvents()
        expect(events.some(item => item.kind === 'contact-start')).toBe(collides)
        expect(events.some(item => item.kind === 'fracture')).toBe(false)
      } finally { backend.dispose() }
    }
  })

  it('admits a Timeline-driven Kinematic striker against the waiting source', () => {
    const { recipe, source, striker, fragments } = wallFixture()
    const mover: RigidBodySnapshot = { ...striker, motionType: 'kinematic', kinematic: {
      x: 30, y: 30, rotationDeg: 0, tracks: [{ target: 'layers.ball.transform.x', keyframes: [
        { id: 'start', timeMs: 0, value: 30, easing: { type: 'linear' } },
        { id: 'end', timeMs: 1000, value: 270, easing: { type: 'linear' } },
      ] }],
    } }
    const backend = new MatterPhysicsBackend()
    backend.initialize({ ...recipe, bodies: [source, mover, ...fragments] })
    try {
      advance(backend, 27)
      const hit = backend.drainEvents().find(item => item.kind === 'fracture')
      expect(hit).toMatchObject({ tick: 26, fracture: { contactBodyId: STRIKER } })
      expect(hit!.fracture!.relativeNormalSpeedPxPerSecond).toBeCloseTo(240, 8)
      expect(backend.readPose(STRIKER).centerX).toBeCloseTo(94, 10)
      expect(backend.readPose(fragments[0].bodyId).centerX).toBeGreaterThan(110)
    } finally { backend.dispose() }
  })

  it('samples moving intact pieces and replaces their source at the exact timed tick', () => {
    const { recipe, event, source, fragments } = wallFixture()
    const moving = { ...source, initialVelocityPxPerSecond: { x: 120, y: 0 } }
    const timed = { ...event, waitForTrigger: false, trigger: { kind: 'time' as const }, tick: 24, timeMs: 200 }
    const backend = new MatterPhysicsBackend()
    backend.initialize({ ...recipe, bodies: [moving, ...fragments], fractureEvents: [timed] })
    try {
      advance(backend, 23)
      expect(backend.readPose(fragments[0].bodyId).centerX).toBeCloseTo(133, 9)
      expect(backend.drainEvents()).toEqual([])
      advance(backend, 1)
      expect(backend.readPose(fragments[0].bodyId).centerX).toBeCloseTo(134, 9)
      expect(backend.drainEvents()).toMatchObject([{ kind: 'fracture', tick: 24, fracture: { triggerKind: 'time' } }])
    } finally { backend.dispose() }
  })

  it('keeps the hole and physical extent of a rotated four-part compound collider', () => {
    const { recipe, source } = wallFixture()
    const box = (left: number, top: number, right: number, bottom: number) => [
      { x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom },
    ]
    const snapshot = { ...source, colliderPartsPx: [
      box(-20, -20, 20, -5), box(-20, 5, 20, 20), box(-20, -5, -5, 5), box(5, -5, 20, 5),
    ] }
    const body = new MatterBodyFactory(recipe).create(snapshot, { x: 120, y: 40 }, 90)
    expect(body.parts).toHaveLength(5)
    expect(body.bounds.min.x).toBeCloseTo(100, 9)
    expect(body.bounds.max.x).toBeCloseTo(140, 9)
    expect(body.bounds.min.y).toBeCloseTo(20, 9)
    expect(body.bounds.max.y).toBeCloseTo(60, 9)
    expect(body.mass).toBeCloseTo((40 * 40 - 10 * 10) / SCALE ** 2 * MATERIAL.densityKgPerSquareMeter, 10)
    expect(Matter.Query.point([body], { x: 120, y: 40 })).toHaveLength(0)
    expect(Matter.Query.point([body], { x: 120, y: 30 })).toEqual([body])
  })

  it('applies the linked D gravity field to an activated bonded compound', () => {
    const { recipe, event, source, fragments } = wallFixture()
    const at100Ms: RigidFractureEvent = { ...event, trigger: { kind: 'time' }, tick: 12, timeMs: 100 }
    const backend = new MatterPhysicsBackend()
    backend.initialize({ ...recipe, bodies: [source, ...fragments], fractureEvents: [at100Ms],
      fractureClusters: [{ eventId: event.id, strategy: 'compoundBody', graph: bondFixture(fragments) }],
      environment: { helperIds: ['gravity'], colliderLayerIds: [],
        accelerations: [{ id: 'gravity', kind: 'gravity', originMeters: { x: 0, y: 0 }, acceleration: { x: 0, y: 1 } }] },
    })
    try {
      advance(backend, 12)
      expect(backend.readPose(fragments[0].bodyId).centerY).toBeCloseTo(40, 10)
      advance(backend, 12)
      // 1 m/s² at 100 px/m. Twelve semi-implicit 1/120 s steps give 78 h² a.
      expect(backend.readPose(fragments[0].bodyId).centerY).toBeCloseTo(40 + 78 * 100 / 120 ** 2, 8)
    } finally { backend.dispose() }
  })

  it('uses the first strong release strike for same-tick bond break and component rebuild', () => {
    const { recipe, event, fragments } = wallFixture()
    const graph = bondFixture(fragments)
    const backend = new MatterPhysicsBackend()
    backend.initialize({ ...recipe, fractureClusters: [{ eventId: event.id, strategy: 'compoundBody', graph }] })
    try {
      advance(backend, 26)
      const events = backend.drainEvents().filter(item => item.kind === 'fracture' || item.kind === 'bond-break')
      expect(events.map(item => item.kind)).toEqual(['fracture', 'bond-break'])
      expect(events[1]).toMatchObject({ tick: 26, bondBreak: { bondId: 'shared-edge', reason: 'impulse' } })
      expect(events[1].bondBreak!.load).toBeGreaterThan(5)
      expect(events[1].bondBreak!.componentIds).toHaveLength(2)
      expect(backend.readPose(fragments[1].bodyId).centerX - backend.readPose(fragments[0].bodyId).centerX).toBeCloseTo(20, 7)
    } finally { backend.dispose() }
  })
})

describe('authored radial impulse', () => {
  it('gives the same 2 N·s to masses 1 and 2 kg, with exact zero outside the radius', () => {
    const profile = { centerWorldPx: { x: 0, y: 0 }, radiusPx: 100, impulseNewtonSeconds: 8, falloff: 2 }
    expect(fractureRadialImpulseAt(profile, { x: 50, y: 0 })).toEqual({ x: 2, y: 0 })
    expect(fractureRadialImpulseAt(profile, { x: 0, y: 0 })).toEqual({ x: 8, y: 0 })
    expect(fractureRadialImpulseAt(profile, { x: 100, y: 0 })).toEqual({ x: 0, y: 0 })
    expect(fractureRadialImpulseAt(profile, { x: 101, y: 0 })).toEqual({ x: 0, y: 0 })
    for (const mass of [1, 2]) {
      const body = Matter.Bodies.rectangle(50, 0, 5, 5)
      Matter.Body.setMass(body, mass)
      applyMatterFractureRadialImpulse(body, profile, [body.position], SCALE)
      expect(Matter.Body.getVelocity(body).x * 1000 / MATTER_BASE_DELTA_MS).toBeCloseTo(200 / mass, 10)
      expect(Matter.Body.getAngularVelocity(body)).toBe(0)
    }
  })

  it('aggregates constituent linear and angular impulse about the bonded COM', () => {
    const profile = { centerWorldPx: { x: 0, y: 0 }, radiusPx: 100, impulseNewtonSeconds: 8, falloff: 2 }
    const body = Matter.Bodies.rectangle(20, 25, 10, 10)
    Matter.Body.setMass(body, 4)
    Matter.Body.setInertia(body, 200)
    applyMatterFractureRadialImpulse(body, profile, [{ x: 0, y: 50 }, { x: 100, y: 0 }], SCALE)
    const nativeToSeconds = 1000 / MATTER_BASE_DELTA_MS
    expect(Matter.Body.getVelocity(body).y * nativeToSeconds).toBeCloseTo(50, 10)
    expect(Matter.Body.getAngularVelocity(body) * nativeToSeconds).toBeCloseTo(-20, 10)
  })
})
