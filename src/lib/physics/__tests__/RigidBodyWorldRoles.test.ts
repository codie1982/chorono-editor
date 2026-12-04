import { describe, expect, it } from 'vitest'
import { emptyScene, newCircleLayer, newRectLayer } from '@/lib/defaults'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { makeApplyRigidBodyBakeCmd } from '@/lib/editor/commands-rigid-body-bake'
import { RigidBodyBakeAdapter } from '@/lib/bake/adapters/RigidBodyBakeAdapter'
import type { ChronoScene, Track } from '@/lib/types'
import { MatterPhysicsBackend } from '../MatterPhysicsBackend'
import { MatterBodyFactory } from '../MatterBodyFactory'
import { type PhysicsBodyInput, type RigidBakeRecipeInput, PhysicsBakeRecipeFactory } from '../PhysicsBakeRecipeFactory'
import { getRigidBodyCollider, RigidBodySceneCompiler } from '../RigidBodySceneCompiler'
import { resolvePhysicsWorldBody } from '../worldAuthoring'

function move(target: string, start: number, end: number, easing: 'linear' | 'easeIn' = 'linear'): Track {
  return { target, keyframes: [{ id: target + ':1', timeMs: 0, value: start, easing: { type: 'linear' } },
    { id: target + ':2', timeMs: 1000, value: end, easing: { type: easing } }] }
}

/** Contact fixture in composition pixels. Kinematic left edge x(t)=100t,
 * its right edge reaches the circle's leftmost point at t=600ms. */
function fixture() {
  const driver = { ...newRectLayer(), id: 'driver', size: { width: 20, height: 80 },
    transform: { x: 0, y: 0, rotationDeg: 0, scaleX: 1, scaleY: 1, anchorX: 10, anchorY: 40 } }
  const ball = { ...newCircleLayer(), id: 'ball', size: { width: 20, height: 20 },
    transform: { x: 80, y: 30, rotationDeg: 0, scaleX: 1, scaleY: 1, anchorX: 10, anchorY: 10 } }
  const base = emptyScene()
  const scene: ChronoScene = { ...base, composition: { ...base.composition, durationMs: 1000 }, layers: [driver, ball],
    timelines: [{ id: 'main', durationMs: 1000, loop: false, autoplay: false, tracks: [move('layers.driver.transform.x', 0, 100)] }] }
  const input: RigidBakeRecipeInput = { timelineId: 'main', durationMs: 1000, stepHz: 120, sampleFps: 30,
    gravity: { x: 0, y: 9.81 }, bodies: [
      { layerId: 'driver', motionType: 'kinematic' },
      { layerId: 'ball', motionType: 'dynamic', collider: 'circle', initialActivation: 'onImpact' },
    ] }
  return { scene, input, driver, ball }
}

describe('Explicit Physics Scene solver roles', () => {
  it('uses explicit Static contact material and preserves omitted legacy material semantics', () => {
    const { scene, driver } = fixture()
    scene.timelines[0].tracks = []
    const material = { densityKgPerSquareMeter: 1, friction: .65, restitution: .8, airFriction: .01 }
    const common = { layerId: driver.id, motionType: 'static' as const, collider: 'rectangle' as const,
      material, initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0 }
    const compiled = resolvePhysicsWorldBody(common, driver, 100)
    const factory = new PhysicsBakeRecipeFactory()
    const make = (ground: PhysicsBodyInput) => factory.compileRigid(scene, {
      timelineId: 'main', durationMs: 1000, bodies: [ground, { layerId: 'ball', motionType: 'dynamic', collider: 'circle' }],
    })
    const explicit = make(compiled), legacy = make(common)
    expect(explicit.bodies[0].contactMaterial).toBe('authored')
    expect(legacy.bodies[0].contactMaterial).toBeUndefined()
    expect(explicit.recipeHash).not.toBe(legacy.recipeHash)
    const authored = new MatterBodyFactory(explicit).create(explicit.bodies[0], explicit.bodies[0].centerPx, 0)
    const prior = new MatterBodyFactory(legacy).create(legacy.bodies[0], legacy.bodies[0].centerPx, 0)
    expect(authored).toMatchObject({ inverseMass: 0, friction: .65, restitution: .8 })
    expect(prior).toMatchObject({ inverseMass: 0, friction: 1, restitution: 0 })
  })

  it('holds until physical impact and follows exact Kinematic Timeline samples', () => {
    const { scene, input, ball } = fixture()
    const recipe = new PhysicsBakeRecipeFactory().compileRigid(scene, input)
    const backend = new MatterPhysicsBackend()
    expect(getRigidBodyCollider(ball)).toBe('circle')
    const circular = recipe.bodies[1], detached = new MatterBodyFactory(recipe).create(circular, circular.centerPx, 0)
    expect(detached.mass).toBeCloseTo(Math.PI / 100, 12)
    backend.initialize(recipe)
    try {
      for (let tick = 1; tick <= 72; tick++) backend.step(1000 / 120)
      expect(backend.readPose('rigid:driver').centerX).toBeCloseTo(70, 10)
      expect(backend.readPose('rigid:ball')).toEqual({ centerX: 90, centerY: 40, angleDeg: 0 })
      const before = backend.drainEvents()
      expect(before.find(event => event.kind === 'sleep-end')).toBeUndefined()
      for (let tick = 73; tick <= 120; tick++) backend.step(1000 / 120)
      const events = backend.drainEvents()
      const contact = events.find(event => event.kind === 'contact-start')
      const wake = events.find(event => event.kind === 'sleep-end')
      expect(contact?.bodyIds).toEqual(['rigid:ball', 'rigid:driver'])
      expect(contact?.tick).toBe(73)
      expect(wake?.tick).toBe(contact?.tick)
      expect(backend.readPose('rigid:driver').centerX).toBeCloseTo(110, 10)
      expect(backend.readPose('rigid:ball').centerX).toBeGreaterThan(94)
      expect(backend.readPose('rigid:ball').centerY).toBeGreaterThan(40)
    } finally { backend.dispose() }
  })

  it('honors body collision masks for Kinematic wake and preserves both poses', () => {
    const { scene, input } = fixture()
    const recipe = new PhysicsBakeRecipeFactory().compileRigid(scene, { ...input, bodies: [
      { ...input.bodies[0], collisionFilter: { category: 4, mask: 4 } },
      { ...input.bodies[1], collisionFilter: { category: 2, mask: 2 } },
    ] })
    const backend = new MatterPhysicsBackend()
    backend.initialize(recipe)
    try {
      for (let tick = 1; tick <= 120; tick++) backend.step(1000 / 120)
      expect(backend.readPose('rigid:driver').centerX).toBeCloseTo(110, 10)
      expect(backend.readPose('rigid:ball')).toEqual({ centerX: 90, centerY: 40, angleDeg: 0 })
      expect(backend.drainEvents()).toEqual([])
    } finally { backend.dispose() }
  })

  it('round-trips sparse Timeline input and leaves its tracks out of baked ownership', async () => {
    const { scene, input } = fixture()
    scene.timelines[0].tracks.push(move('layers.driver.transform.rotationDeg', 0, 90))
    const factory = new PhysicsBakeRecipeFactory(), compiler = new RigidBodySceneCompiler()
    const recipe = factory.compileRigid(scene, { ...input, startTimeMs: 200, durationMs: 800 })
    expect(recipe.bodies[0].angleDeg).toBeCloseTo(18, 10)
    expect(recipe.bodies[0].centerPx).toEqual({ x: 30, y: 40 })
    expect(recipe.bodies[0].kinematic?.tracks).toHaveLength(2)
    expect(compiler.isCurrent(recipe, scene)).toBe(true)
    const changed = structuredClone(scene)
    changed.timelines[0].tracks[0].keyframes[1].value = 105
    expect(compiler.isCurrent(recipe, changed)).toBe(false)
    changed.timelines.push({ ...changed.timelines[0], id: 'competing' })
    expect(() => factory.compileRigid(changed, input)).toThrow(/already animated/)
    const preview = await new RigidBodyBakeAdapter().prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
    try {
      const cmd = makeApplyRigidBodyBakeCmd({ recipe, tracks: preview.tracks, sampleCount: preview.report.sampleCount, recordId: 'role-bake' })
      const baked = cmd.execute(scene)
      expect(baked.timelines[0].tracks.filter(track => track.target.startsWith('layers.driver.'))).toEqual(scene.timelines[0].tracks)
      expect(parseSceneJson(JSON.stringify(baked), true).physics?.rigidBakes[0].recipe).toEqual(recipe)
      expect(cmd.undo(baked)).toEqual(scene)
    } finally { preview.release() }
  })
})
