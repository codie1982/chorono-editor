import { expect, it } from 'vitest'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { applyGameAnimationEdit } from '../animation/animationAuthoring'
import { gameBehaviorReferenceEngine } from '../behavior/engine'
import { GameBehaviorDebugger } from '../behavior/debugger'
import { createGameLevelSession } from './createGameLevelSession'
import { makeGameAnimationFixture } from './__tests__/gameAnimationFixture'
import { makeGameGripFixture, gripCompositionId } from './__tests__/gameGripFixture'
import type { Level, SceneEntity } from '../types'
import type { GameFrame } from './GameSession'

function prepareFixture() {
  const { project, scene, ids } = makeGameAnimationFixture()
  const executable = { engine: gameBehaviorReferenceEngine, createAnimator: createGameActorAnimator,
    compositionSources: new Map([[ids.composition, scene]]) }
  const session = createGameLevelSession(project, ids.level, {}, executable)
  const sample = (frame: GameFrame, id: string = ids.player) => frame.actors.find(actor => actor.id === id)!.animation!
  return { session, project, ids, sample, executable }
}

it('takes the realized physics speed, isolates actor playback, and publishes one finish and a wall-clamped return', () => {
  const { session, ids, sample, project } = prepareFixture()
  const saved = JSON.stringify(project)
  try {
    expect(sample(session.frame)).toMatchObject({ tick: 0, stateId: ids.idle, clipTimeMs: 0, speed: 0 })
    session.input.press('KeyD')
    const started = session.step()
    expect(sample(started)).toMatchObject({ stateId: ids.run, clipTimeMs: 0, blend: { weight: 0, durationMs: 120 } })
    expect(sample(started).speed).toBeCloseTo(12)
    for (let i = 0; i < 3; i++) session.step()
    expect(sample(session.frame).blend?.weight).toBeCloseTo(50 / 120)
    expect(sample(session.frame).overrides.get('layers.marker.transform.x')).toBeCloseTo(50 + 20 * 50 / 120)
    expect(session.advance(5000).tick).toBe(4)
    expect(sample(session.frame, ids.spectator)).toMatchObject({ stateId: ids.idle, speed: 0 })
    const events = Array.from({ length: 54 }, () => session.step().animationEvents ?? []).flat()
    expect(events.filter(event => event.actorId === ids.player && event.type === 'clipFinished'))
      .toEqual([expect.objectContaining({ tick: 10, clipId: ids.runClip })])
    expect(events.filter(event => event.type === 'transition')).toEqual([expect.objectContaining({ actorId: ids.player,
      tick: 41, fromStateId: ids.run, toStateId: ids.idle, speed: 0 })])
    expect(sample(session.frame)).toMatchObject({ stateId: ids.idle, speed: 0 })
    expect(JSON.stringify(project)).toBe(saved)
  } finally { session.stop() }
})

it('delivers the same fixed-tick transition and clip event order at 30, 60, and 120 Hz', () => {
  function run(hz: number) {
    const { session, sample } = prepareFixture()
    try {
      session.input.press('KeyD')
      session.play()
      const events = Array.from({ length: hz }, () => session.advance(1000 / hz).animationEvents ?? []).flat()
      return { tick: session.frame.tick, animation: sample(session.frame), events }
    } finally { session.stop() }
  }
  const expected = run(60)
  expect(expected.tick).toBe(60)
  expect(expected.events.some(event => event.type === 'clipLooped')).toBe(true)
  expect(run(30)).toEqual(expected)
  expect(run(120)).toEqual(expected)
})

/** Share an ordinary 2D graph and the same prepared physics as editor Play.
 * Floor y=30 and a half-height of 1 put the supported center at y=29. */
function prepareJumpFixture() {
  const { project, scene, ids } = makeGameAnimationFixture()
  const jumpClip = { ...scene.timelines.find(clip => clip.id === ids.runClip)!, id: 'jump-clip', durationMs: 45 }
  let sequence = 0
  const authored = applyGameAnimationEdit({ ...scene, timelines: [...scene.timelines, jumpClip] }, undefined,
    { kind: 'create', name: 'Side Scroller', idleTimelineId: ids.idleClip, runTimelineId: ids.runClip,
      speedParameterId: ids.speed, jump: { timelineId: jumpClip.id } }, () => `jump-source-${++sequence}`)
  const level = project.levels[0]
  const player = level.entities.find(actor => actor.id === ids.player)!
  const floor: SceneEntity = { id: 'floor', name: 'Floor', transform: { ...player.transform, x: 80, y: 31 },
    components: [{ id: 'ground-box', type: 'boxCollider2d', width: 160, height: 2 }] }
  const moving: SceneEntity = { ...player, transform: { ...player.transform, y: 29 }, components: player.components.map(component => {
    if (component.type === 'animationController2d') return { id: component.id, type: component.type, ...authored.binding }
    if (component.type === 'player2d') return { ...component, jumpSpeed: 180 }
    if (component.type === 'boxCollider2d') return { ...component, width: 2, height: 2 }
    return component
  }) }
  const sideLevel: Level = { ...level, entities: [moving, floor], physics2d: { kind: 'side-scroller', gravityY: 3600, maxFallSpeed: 1000 } }
  return { ids, authored, session: createGameLevelSession({ ...project, levels: [sideLevel] }, level.id, {}, {
    engine: gameBehaviorReferenceEngine, createAnimator: createGameActorAnimator, compositionSources: new Map([[ids.composition, authored.scene]]),
  }) }
}

it('feeds actual support and horizontal speed through Jump, clip completion, and exact-step landing', () => {
  const { session, authored } = prepareJumpFixture()
  const machine = authored.scene.stateMachines!.find(item => item.id === authored.binding.stateMachineId)!
  const [idle, run, jump] = machine.states
  try {
    expect(session.frame.actors[0]).toMatchObject({ y: 29, grounded: true, animation: { stateId: idle.id, grounded: true } })
    session.input.press('KeyD')
    session.input.press('Space')
    const frames = Array.from({ length: 8 }, () => session.step())
    expect(frames.map(frame => frame.actors[0].y)).toEqual([26, 24, 23, 23, 24, 26, 29, 29])
    expect(frames.map(frame => frame.actors[0].grounded)).toEqual([false, false, false, false, false, false, true, true])
    const sample = frames[0].actors[0].animation!
    expect(sample.speed).toBeCloseTo(12)
    expect(sample.stateId).toBe(jump.id)
    expect(sample.paramValues.get(authored.binding.groundedParameterId!)).toBe(false)
    expect(frames[6].actors[0].animation).toMatchObject({ stateId: idle.id, grounded: true })
    expect(frames[7].actors[0].animation).toMatchObject({ stateId: run.id, grounded: true })
    expect(frames.flatMap(frame => frame.animationEvents ?? []).filter(event => event.type === 'clipFinished')).toEqual([
      expect.objectContaining({ tick: 4, clipId: 'jump-clip', grounded: false }),
    ])
  } finally { session.stop() }
})

it('replays Side Scroller animation events and poses at 30, 60 and 120 Hz', () => {
  const run = (hz: number) => {
    const { session } = prepareJumpFixture()
    try {
      session.input.press('Space')
      session.input.release('Space')
      session.play()
      const events = Array.from({ length: hz }, () => session.advance(1000 / hz).animationEvents ?? []).flat()
      return { events, tick: session.frame.tick, actor: session.frame.actors[0] }
    } finally { session.stop() }
  }
  const expected = run(60)
  expect(expected.tick).toBe(60)
  expect(expected.events.filter(event => event.type === 'transition').map(event => event.tick)).toEqual([1, 7])
  expect(run(30)).toEqual(expected)
  expect(run(120)).toEqual(expected)
})

it('feeds achieved parent motion to a translated Actor attachment', () => {
  const { project, scene, ids } = makeGameAnimationFixture()
  const [level] = project.levels
  const entities = level.entities.map(actor => actor.id === ids.spectator ? { ...actor, parentId: ids.player,
    transform: { ...actor.transform, x: 67, y: 0 } } : actor)
  const session = createGameLevelSession({ ...project, levels: [{ ...level, entities }] }, level.id, {}, {
    engine: gameBehaviorReferenceEngine, createAnimator: createGameActorAnimator, compositionSources: new Map([[ids.composition, scene]]),
  })
  try {
    session.input.press('KeyD')
    const attached = session.step().actors.find(actor => actor.id === ids.spectator)!
    expect(attached.x).toBeCloseTo(103.2)
    expect(attached.animation?.speed).toBeCloseTo(12)
    expect(attached.animation?.stateId).toBe(ids.run)
  } finally { session.stop() }
})

it('uses the same committed State Machine pose for Hand Point and the render snapshot', () => {
  const { project, scene } = makeGameGripFixture()
  const idle = scene.timelines[0]
  const rig = { ...scene, parameters: [{ id: 'speed', name: 'Speed', type: 'number' as const, defaultValue: 0 }],
    stateMachines: [{ id: 'controller', name: 'Locomotion', initialStateId: 'idle', states: [{ id: 'idle', name: 'Idle', timelineId: idle.id }], transitions: [] }] }
  const level = project.levels[0]
  const entities = level.entities.map(actor => actor.id === 'player' ? { ...actor, components: [...actor.components,
    { id: 'ani', type: 'animationController2d' as const, stateMachineId: 'controller', speedParameterId: 'speed' }] } : actor)
  // Deliberately omit the legacy hand-sampling factory. The animation lease is
  // the only source that can satisfy the gameplay socket in this run.
  const session = createGameLevelSession({ ...project, levels: [{ ...level, entities }] }, level.id, {}, {
    engine: gameBehaviorReferenceEngine, createAnimator: createGameActorAnimator, compositionSources: new Map([[gripCompositionId, rig]]),
  })
  try {
    const debug = new GameBehaviorDebugger()
    debug.configure({ trace: true, breakpoints: [] })
    session.setBehaviorDebugger(debug)
    expect(session.step().behaviorEvents).toEqual([])
    const reached = session.step()
    expect(reached.actors.find(actor => actor.id === 'player')?.animation).toMatchObject({ tick: 2, stateId: 'idle' })
    expect(reached.behaviorEvents).toEqual([{ kind: 'doorStarted', tick: 2, entityId: 'first', revision: 1 }])
    expect(debug.snapshot().rows).toContainEqual(expect.objectContaining({ tick: 2, nodeId: 'hand-socket', value: { x: 192, y: 110 } }))
  } finally { session.stop() }
})
