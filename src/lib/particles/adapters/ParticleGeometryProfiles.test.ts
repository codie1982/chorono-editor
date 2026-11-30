import { expect, it } from 'vitest'
import { ResourceBudget } from '@/lib/resources/budget'
import { buildSplineData } from '@/lib/spline/util/buildSplineData'
import { newSplineLayerFromData } from '@/lib/defaults'
import { SplineToMeshConverter } from '@/lib/geometry/conversion/SplineToMeshConverter'
import { particle2DFixture } from '../__tests__/particle2DFixture'
import { ParticleSceneEnvironment } from './ParticleSceneEnvironment'
import { ParticleSurfaceQuery } from '../collision/ParticleSurfaceQuery'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import { ParticleSimulationRuntime } from '../simulation/ParticleSimulationRuntime'

it.each(['spline', 'mesh2d'] as const)('preserves a real %s hole in both solid collision and area emission', async kind => {
  const source = particle2DFixture(1), emitter = source.layers[1], program = emitter.particleEmitter!.simulation!
  const contour = (coordinates: number[][]) => ({ closed: true, anchors: coordinates.map(([x, y]) => ({ x, y, type: 'corner' as const })) })
  const spline = buildSplineData({ kind: 'custom', name: 'Holed material', fillRule: 'evenodd', contours: [contour([[0, 0], [100, 0], [100, 100], [0, 100]]), contour([[25, 25], [75, 25], [75, 75], [25, 75]])] })
  const layer = { ...newSplineLayerFromData(spline, { x: 0, y: 0 }), id: 'wall' }
  const geometryLayer = kind === 'spline' ? layer : { ...layer, type: 'mesh2d' as const, spline: undefined,
    mesh2d: new SplineToMeshConverter().convert('wall', spline, .25) }
  const scene = { ...source, layers: [geometryLayer, emitter] }, budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), env = new ParticleSceneEnvironment(scene, emitter.id, program, budget)
  try {
    await env.prepare()
    const motion = env.colliders(0, .1)[0], query = new ParticleSurfaceQuery()
    expect(query.sample(motion, [.5, .5], 0).distance).toBeCloseTo(.25, 10)
    expect(query.sample(motion, [.1, .5], 0).distance).toBeCloseTo(-.1, 10)
    for (let index = 0; index < 200; index++) {
      const p = env.sampleLayer('wall', 'fill', (index + .5) / 200, (index * .61803398875) % 1, 0)
      expect(p[0] > .25 && p[0] < .75 && p[1] > .25 && p[1] < .75).toBe(false)
    }
  } finally { env.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('matches moving-wall relative velocity and rejects an unbounded procedural collider clock', async () => {
  const scene = particle2DFixture(1), emitter = scene.layers[1], source = emitter.particleEmitter!.simulation!
  scene.timelines = [{ id: 'motion', durationMs: 1000, loop: false, autoplay: true, tracks: [{ target: 'layers.wall.transform.x',
    keyframes: [{ id: 'a', timeMs: 0, value: 100, easing: { type: 'linear' } }, { id: 'b', timeMs: 1000, value: 200, easing: { type: 'linear' } }] }] }]
  const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), env = new ParticleSceneEnvironment(scene, emitter.id, source, budget)
  await env.prepare()
  const runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(source), env, budget)
  try {
    const frames = Array.from({ length: 10 }, () => runtime.step()), hit = frames.flatMap(frame => frame.hits)[0]
    expect(hit.timeSeconds).toBeCloseTo(.9, 7); expect(hit.incomingRelativeVelocity[0]).toBeCloseTo(1, 12); expect(hit.outgoingRelativeVelocity[0]).toBeCloseTo(-.5, 12)
    expect(frames[9].particles[0].velocity[0]).toBeCloseTo(.5, 12)
    const nonlinear = { ...scene, timelines: scene.timelines.map(timeline => ({ ...timeline, tracks: timeline.tracks.map(track => ({ ...track, timeWarp: { cx1: 0, cy1: .2, cx2: .8, cy2: 1 } })) })) }
    expect(() => new ParticleSceneEnvironment(nonlinear, emitter.id, source, budget)).toThrow(/nonlinear/)
  } finally { runtime.dispose(); env.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})
