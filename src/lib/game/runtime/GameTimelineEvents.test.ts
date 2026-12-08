import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { resolveGameAnimationBinding } from '../animation/animationBinding'
import { GameTimelineEventPlayback } from '../animation/timelineEventPlayback'
import type { GameAnimationEvent } from '../animation/contracts'
import { compileGameCodeComponent } from '../behavior/codeCompiler'
import { GameBehaviorDebugger } from '../behavior/debugger'
import { gameBehaviorReferenceEngine, type GameBehaviorEngine } from '../behavior/engine'
import type { GameBehaviorGraph } from '../behavior/types'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import type { GameProjectSourceV1 } from '../types'
import { createGameLevelSession } from './createGameLevelSession'
import { makeGameAnimationFixture } from './__tests__/gameAnimationFixture'

/** Independent source marker times in the 120 ms idle loop. The unbound 2D
 * marker includes a payload spelling a Game action and must remain inert. */
function fixture() {
  const { ids, scene, project } = makeGameAnimationFixture()
  const [idle, run] = scene.timelines
  const sources = { ...scene, timelines: [{ ...idle, events: [
    { id: 'begin', name: 'Start', timeMs: 0 },
    { id: 'step', name: 'Foot plant', timeMs: 25 },
    { id: 'unbound', name: '2D event', timeMs: 32, payload: { action: 'finishGame' } },
  ] }, run] }
  const base = { compositionId: ids.composition, timelineId: ids.idleClip }
  const graph: GameBehaviorGraph = { version: 2, id: 'marker-graph', name: 'Runtime cues', entries: {}, nodes: [
    { id: 'start-action', type: 'hint', text: 'Start' },
    { id: 'check', type: 'branchCondition', mode: 'true', ifTrue: 'step-action' },
    { id: 'step-action', type: 'hint', text: 'Step' },
  ], animationEvents: [{ ...base, eventId: 'begin', nodeId: 'start-action' }, { ...base, eventId: 'step', nodeId: 'check' }],
  dataNodes: [{ id: 'valid', type: 'booleanConstant', value: true }],
  dataLinks: [{ from: { nodeId: 'valid', pinId: 'result' }, to: { nodeId: 'check', pinId: 'condition' } }] }
  const source: GameProjectSourceV1 = { ...project, behaviorGraphs: [graph], levels: [{ ...project.levels[0],
    behaviors: [{ entityId: ids.player, graphId: graph.id }, { entityId: ids.spectator, graphId: graph.id }],
  }] }
  return { ids, sources, source, graph }
}

it('binds different Timeline events to different actions once per fixed tick, actor and loop', async () => {
  const wasm = await createWasmGameBehaviorEngine(readFileSync(new URL('../../../../public/game/chorono-behavior.wasm', import.meta.url)))
  const playback = (engine: GameBehaviorEngine, hz: number) => {
    const { ids, sources, source } = fixture()
    const session = createGameLevelSession(source, ids.level, {}, { engine, createAnimator: createGameActorAnimator,
      compositionSources: new Map([[ids.composition, sources]]) })
    const debug = new GameBehaviorDebugger()
    debug.configure({ trace: true, breakpoints: [] })
    session.setBehaviorDebugger(debug)
    try {
      expect(session.advance(5000).tick).toBe(0)
      session.play()
      const frames = Array.from({ length: hz }, () => session.advance(1000 / hz))
      const markers = frames.flatMap(frame => frame.animationEvents ?? []).filter(event => event.type === 'timelineEvent')
      const actions = frames.flatMap(frame => frame.behaviorEvents).filter(event => event.kind === 'hint')
      const trace = debug.snapshot().rows.filter(item => item.nodeId === 'step-action' && item.timelineEvent)
      expect(trace[0]).toMatchObject({ tick: 2, entry: 'timelineEvent', entityId: ids.player,
        timelineEvent: { eventId: 'step', eventName: 'Foot plant', eventTimeMs: 25, timelineId: ids.idleClip, activation: 1 } })
      expect(markers.slice(0, 8).map(({ tick, actorId, eventId }) => [tick, actorId, eventId])).toEqual([
        [1, ids.player, 'begin'], [1, ids.spectator, 'begin'], [2, ids.player, 'step'], [2, ids.spectator, 'step'],
        [8, ids.player, 'begin'], [8, ids.spectator, 'begin'], [9, ids.player, 'step'], [9, ids.spectator, 'step'],
      ])
      expect(markers.every(marker => marker.eventId !== 'unbound')).toBe(true)
      expect(actions.map(event => [event.tick, event.entityId, event.text])).toEqual(markers.map(marker =>
        [marker.tick, marker.actorId, marker.eventId === 'begin' ? 'Start' : 'Step']))
      return { markers, actions }
    } finally { session.stop() }
  }
  const expected = playback(gameBehaviorReferenceEngine, 60)
  for (const hz of [30, 60, 120]) expect(playback(wasm, hz)).toEqual(expected)
})

it('keeps ordinary composition wraps and ping-pong leg ownership deterministic', () => {
  const { sources, ids } = fixture()
  const scene = { ...sources, stateMachines: [], composition: { ...sources.composition, durationMs: 200 }, timelines: [
    { ...sources.timelines[0], durationMs: 50, events: [{ id: 'cycle', name: 'Loop start', timeMs: 0 }] },
    { ...sources.timelines[1], durationMs: 50, pingPong: true, events: [{ id: 'ping', name: 'Forward leg', timeMs: 20 }] },
  ] }
  const routes = [[ids.idleClip, 'cycle'], [ids.runClip, 'ping']].map(([timelineId, eventId]) =>
    ({ compositionId: ids.composition, timelineId, eventId }))
  const clock = new GameTimelineEventPlayback(ids.player, ids.composition, scene, routes)
  const events: GameAnimationEvent[] = []
  clock.sample(0, events)
  expect(events).toEqual([])
  for (let tick = 1; tick <= 15; tick++) {
    clock.sample(tick, events)
    clock.sample(tick, events)
  }
  const markers = events.filter(event => event.type === 'timelineEvent')
  expect(markers.filter(event => event.eventId === 'cycle').map(event => event.tick)).toEqual([1, 3, 6, 9, 12, 15])
  expect(markers.filter(event => event.eventId === 'ping').map(event => event.tick)).toEqual([2, 8, 14])
})

it('owns crossings per clip activation without dispatching outgoing crossfade markers', () => {
  const { ids, sources } = fixture()
  const scene = { ...sources, timelines: [sources.timelines[0], { ...sources.timelines[1], events: [
    { id: 'run-start', name: 'Run starts', timeMs: 0 }, { id: 'run-step', name: 'Run foot plant', timeMs: 25 },
  ] }] }
  const binding = resolveGameAnimationBinding(scene, { stateMachineId: ids.machine, speedParameterId: ids.speed })
  const animator = createGameActorAnimator(scene, binding)
  const routes = [[ids.idleClip, 'begin'], [ids.idleClip, 'step'], [ids.runClip, 'run-start'], [ids.runClip, 'run-step']]
    .map(([timelineId, eventId]) => ({ compositionId: ids.composition, timelineId, eventId }))
  const clock = new GameTimelineEventPlayback(ids.player, ids.composition, scene, routes, binding.machine)
  const events: GameAnimationEvent[] = []
  const speeds = [0, 0, 12, 12, 12, 0, 12, 12, 12]
  try {
    speeds.forEach((speed, tick) => clock.sample(tick, events, animator.sample(tick, speed)))
    expect(events.flatMap(event => event.type === 'timelineEvent' ? [[event.tick, event.eventId, event.activation]] : [])).toEqual([
      [1, 'begin', 1], [2, 'run-start', 2], [4, 'run-step', 2], [5, 'begin', 3], [6, 'run-start', 4], [8, 'run-step', 4],
    ])
  } finally { animator.dispose() }
})

it('retargets bound marker routes when the TypeScript handler is recompiled', () => {
  const { graph } = fixture()
  const first = compileGameCodeComponent(graph, 'function onTimelineEvent() { game.showHint("One"); }')
  expect(first.animationEvents?.every(route => route.nodeId === first.entries.timelineEvent)).toBe(true)
  const next = compileGameCodeComponent(first, 'function onTimelineEvent() { game.pauseGame(); game.showHint("Two"); }')
  expect(next.entries.timelineEvent).not.toBe(first.entries.timelineEvent)
  expect(next.animationEvents?.every(route => route.nodeId === next.entries.timelineEvent)).toBe(true)
  expect(compileGameCodeComponent(next, 'function onEnter() { game.pauseGame(); }').animationEvents).toBeUndefined()
})

it('diagnoses a removed source event and leaves an unrelated composition inert', () => {
  const { ids, sources, source } = fixture()
  const missing = { ...sources, timelines: [{ ...sources.timelines[0], events: [] }, sources.timelines[1]] }
  expect(() => createGameLevelSession(source, ids.level, {}, { engine: gameBehaviorReferenceEngine,
    createAnimator: createGameActorAnimator, compositionSources: new Map([[ids.composition, missing]]) }))
    .toThrow(/Timeline.*Event.*unique.*marker/)

  const cloned = { ...source.levels[0], entities: source.levels[0].entities.map(entity => ({ ...entity,
    components: entity.components.map(component => component.type === 'visual2d' && entity.id === ids.spectator
      ? { ...component, compositionId: 'other-source' } : component),
  })) }
  const session = createGameLevelSession({ ...source, levels: [cloned] }, ids.level, {}, {
    engine: gameBehaviorReferenceEngine, createAnimator: createGameActorAnimator,
    compositionSources: new Map([[ids.composition, sources], ['other-source', sources]]),
  })
  try {
    const hints = [session.step(), session.step()].flatMap(frame => frame.behaviorEvents).filter(event => event.kind === 'hint')
    expect(hints.map(({ entityId, text }) => [entityId, text])).toEqual([[ids.player, 'Start'], [ids.player, 'Step']])
  } finally { session.stop() }
})

it('admits a route-only level exit on the matching composition without requiring exits on other Actors', () => {
  const { ids, sources, source, graph } = fixture()
  const routes = [{ compositionId: ids.composition, timelineId: ids.idleClip, eventId: 'step', nodeId: 'request' }]
  const cue: GameBehaviorGraph = { ...graph, animationEvents: routes, nodes: [{ id: 'request', type: 'requestLevel', exitId: 'advance' }],
    dataLinks: [], dataNodes: [] }
  const level: GameProjectSourceV1['levels'][number] = { ...source.levels[0],
    spawns: [{ id: 'arrival', name: 'Arrival', x: 60, y: 50 }],
    exits: [{ id: 'advance', entityId: ids.player, levelId: ids.level, spawnId: 'arrival' }],
    entities: source.levels[0].entities.map(entity => ({ ...entity, components: entity.components.map(component =>
      component.type === 'visual2d' && entity.id === ids.spectator ? { ...component, compositionId: 'decoration' } : component) })),
  }
  const session = createGameLevelSession({ ...source, behaviorGraphs: [cue], levels: [level] }, ids.level, {}, {
    engine: gameBehaviorReferenceEngine, createAnimator: createGameActorAnimator,
    compositionSources: new Map([[ids.composition, sources], ['decoration', sources]]),
  })
  try {
    expect(session.step().levelRequest).toBeUndefined()
    expect(session.step().levelRequest).toMatchObject({ tick: 2, entityId: ids.player, levelId: ids.level, spawnId: 'arrival' })
  } finally { session.stop() }
})
