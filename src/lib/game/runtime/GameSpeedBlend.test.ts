import { expect, it } from 'vitest'
import { getTimelineDeletionBlockReason } from '../../editor/commands-timeline'
import { initHistory } from '../../editor/history'
import { dispatchGameAnimationCommand, dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import type { ChronoScene } from '../../types'
import { applyGameAnimationEdit, applyGameAnimationSourceEdit } from '../animation/animationAuthoring'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { gameBehaviorReferenceEngine } from '../behavior/engine'
import { makeGameSpeedBlendFixture } from './__tests__/gameSpeedBlendFixture'
import { createGameLevelSession } from './createGameLevelSession'

it('samples adjacent speed points and matches authored footsteps across different gait clip durations', () => {
  const { scene, machine, ids } = makeGameSpeedBlendFixture()
  const animator = createGameActorAnimator(scene, { machine, speedParameterId: ids.speed })
  const weights = (tick: number, speed: number) => animator.sample(tick, speed).speedBlend?.clips.map(clip => clip.weight)
  expect(weights(0, 0)).toEqual([1, 0, 0])
  const first = animator.sample(1, 110)
  const gait = first.speedBlend!
  expect(gait.phase).toBeCloseTo(1 / 64, 12)
  expect(gait.clips.map(clip => clip.weight)).toEqual([0, .75, .25])
  expect(gait.clips[1].timeMs).toBeCloseTo(18.75, 10)
  expect(gait.clips[2].timeMs).toBeCloseTo(12.5, 10)
  expect(first.overrides.get('layers.marker.transform.x')).toBeCloseTo(70)
  expect(first.overrides.get('layers.marker.transform.y')).toBeCloseTo(50.3125)
  const samples = Array.from({ length: 64 }, (_, index) => animator.sample(index + 2, 110))
  const apex = samples[30].speedBlend!
  expect(apex.phase).toBeCloseTo(.5, 12)
  expect(apex.clips[1].timeMs).toBeCloseTo(600)
  expect(apex.clips[2].timeMs).toBeCloseTo(400)
  expect(samples[30].overrides.get('layers.marker.transform.y')).toBeCloseTo(60)
  expect(samples.filter(sample => sample.speedBlendLooped).map(sample => sample.tick)).toEqual([64])
  expect(samples[62].speedBlend).toMatchObject({ phase: 0 })
  expect(samples[62].overrides.get('layers.marker.transform.y')).toBe(50)
  expect(weights(66, 40)).toEqual([.5, .5, 0])
  expect(weights(67, 200)).toEqual([0, 0, 1])
  expect(weights(68, 300)).toEqual([0, 0, 1])
  animator.dispose()
})

it('uses achieved displacement after a wall and replays the same gait events at 30, 60 and 120 Hz', () => {
  const { project, scene, ids } = makeGameSpeedBlendFixture()
  const run = (hz: number) => {
    const session = createGameLevelSession(project, ids.level, {}, { engine: gameBehaviorReferenceEngine,
      createAnimator: createGameActorAnimator, compositionSources: new Map([[ids.composition, scene]]) })
    try {
      session.input.press('KeyD')
      const moving = session.step().actors[0]
      expect(moving.animation?.speed).toBeCloseTo(110)
      expect(moving.animation?.speedBlend?.clips[1].weight).toBeCloseTo(.75)
      session.play()
      const events = Array.from({ length: hz * 2 }, () => session.advance(1000 / hz).animationEvents ?? []).flat()
      expect(session.frame.tick).toBe(121)
      const [stopped, stationary] = session.frame.actors
      expect(stopped.x).toBeCloseTo(180)
      expect(stopped.animation?.speed).toBe(0)
      expect(stopped.animation?.speedBlend?.clips.map(clip => clip.weight)).toEqual([1, 0, 0])
      expect(stationary.animation?.speedBlend).toMatchObject({ phase: 0 })
      expect(events.filter(event => event.type === 'speedBlendLooped')).toEqual([
        expect.objectContaining({ tick: 64, actorId: ids.player, previousLoop: 0, loop: 1 }),
      ])
      return { events, stopped, stationary }
    } finally { session.stop() }
  }
  const reference = run(60)
  expect(run(30)).toEqual(reference)
  expect(run(120)).toEqual(reference)
})

it('commits the entire speed axis in one portable Undo operation and protects each used clip', () => {
  const { scene, project, axis, unblended, ids, walkId } = makeGameSpeedBlendFixture()
  const source = { ...scene, stateMachines: [unblended] }
  const initial = dispatchGameCommand(initHistory(source), makeGameCommand('Create Speed Blend fixture', () => project))
  const edit = (current: ChronoScene, samples: typeof axis.samples) => applyGameAnimationSourceEdit(current, ids.machine,
    { kind: 'state', stateId: ids.idle, patch: { speedBlend: { version: 1, samples } } })
  expect(() => edit(source, [axis.samples[0], { ...axis.samples[1], timelineId: 'missing' }])).toThrow(/missing.*timeline/i)
  expect(() => edit({ ...source, timelines: source.timelines.map(timeline => timeline.id === walkId
    ? { ...timeline, pingPong: true } : timeline) }, axis.samples)).toThrow(/forward loop/)
  const saved = dispatchGameAnimationCommand(initial, 'main', current => edit(current, [...axis.samples].reverse()))
  const opened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(saved, 'speed-blend')))).history
  const stored = opened.present.stateMachines![0].states[0]
  expect(stored).toMatchObject({ speedBlend: axis, timelineId: ids.idleClip })
  expect(getTimelineDeletionBlockReason(opened.present, walkId)).toContain('Locomotion')
  expect(edit(opened.present, axis.samples)).toBe(opened.present)
  const undone = stepGameHistory(opened, 'undo')
  expect(undone.present.stateMachines![0]).toEqual(unblended)
  expect(stepGameHistory(undone, 'redo').present.stateMachines![0].states[0]).toEqual(stored)
})

it('authors Grounded with three clips, cross-fades to Jump and restarts locomotion at touchdown', () => {
  const { scene, ids, walkId, axis } = makeGameSpeedBlendFixture()
  let sequence = 0
  const authored = applyGameAnimationEdit(scene, undefined, {
    kind: 'create', name: 'Side Scroller gait', idleTimelineId: ids.idleClip, runTimelineId: ids.runClip,
    speedParameterId: ids.speed, speedBlend: { walkTimelineId: walkId }, jump: {},
  }, () => `locomotion-${++sequence}`)
  const machine = authored.scene.stateMachines!.find(item => item.id === authored.binding.stateMachineId)!
  const [grounded, jump] = machine.states
  expect(grounded.speedBlend).toEqual(axis)
  const sampler = createGameActorAnimator(authored.scene, { machine, ...authored.binding })
  sampler.sample(0, 0, true)
  expect(sampler.sample(1, 110, true).speedBlend?.phase).toBeCloseTo(1 / 64)
  const takeoff = sampler.sample(2, 110, false)
  expect(takeoff).toMatchObject({ stateId: jump.id, blend: { weight: 0 } })
  expect(takeoff.overrides.get('layers.marker.transform.y')).toBeCloseTo(50.625)
  const landed = sampler.sample(3, 110, true)
  expect(landed).toMatchObject({ stateId: grounded.id, speedBlend: { phase: 0 }, blend: { weight: 0 } })
  expect(sampler.sample(4, 110, true).speedBlend?.phase).toBeCloseTo(1 / 64)
  sampler.dispose()
})
