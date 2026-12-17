import { expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer, newTimeline } from '../../defaults'
import { computeSpawnParams } from '../runtime/ParticleSpawner'
import { emitterGuide, resizeEmission, scaleEmitter, spreadEmitter } from '../animation/emitterControls'
import { prepareDynamicEdit } from '../../timeline/authoring/dynamicEdit'

it.each(['rectangle','circle'] as const)('resizes %s without disturbing lifetime, count or randomness', shape => {
  const layer = newParticleEmitterLayer(), cfg = layer.particleEmitter!
  cfg.emitter.shape = shape
  // The legacy spawner adds ±20px × positionRandomness after area sampling.
  // Isolate the authored area from that independent displacement.
  cfg.random.positionRandomness = 0
  const before = computeSpawnParams(cfg, 500)
  const result = shape === 'rectangle' ? resizeEmission(resizeEmission(layer,'width',400),'height',200) : resizeEmission(layer,'radius',120)
  const after = computeSpawnParams(result.particleEmitter!,500)
  expect(after.map(p => [p.baseSize,p.lifetimeMs,p.seedPhase])).toEqual(before.map(p => [p.baseSize,p.lifetimeMs,p.seedPhase]))
  for (const { basePosition: { x,y } } of after) expect(shape === 'rectangle'
    ? Math.abs(x) <= 200 && Math.abs(y) <= 100 : Math.hypot(x,y) <= 120).toBe(true)
  expect(emitterGuide(result.particleEmitter!).x).toBe(shape === 'circle' ? 120 : 200)
  const timeline = newTimeline(), scene = { ...emptyScene(), layers: [layer], timelines: [timeline] }
  const plan = prepareDynamicEdit(scene,layer,result,timeline.id,500)!
  expect(plan.targets).toHaveLength(shape === 'rectangle' ? 2 : 1)
  expect(plan.command!.undo(plan.command!.execute(scene))).toEqual(scene)
})
it('keeps signed scale ratios and independent analytical spread', () => {
  const layer = newParticleEmitterLayer()
  layer.transform.scaleX = -2
  const next = scaleEmitter(layer,3)
  expect(next.transform).toMatchObject({scaleX:-6,scaleY:3})
  expect(next.particleEmitter).toBe(layer.particleEmitter)
  layer.particleEmitter!.animation.positionOffset = { x:{ min:-100,max:100 },y:{ min:-350,max:-180 } }
  expect(spreadEmitter(layer, .5).particleEmitter!.animation.positionOffset)
    .toEqual({x:{min:-50,max:50},y:{min:-175,max:-90}})
})
