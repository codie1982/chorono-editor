import type { ChronoScene } from '../../types'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { createGameCodeComponent } from '../behavior/authoring'
import { compileGameCodeComponent } from '../behavior/codeCompiler'
import { GameBehaviorDebugger } from '../behavior/debugger'
import type { GameBehaviorDataLink } from '../behavior/types'
import { gameBehaviorReferenceEngine, type GameBehaviorEngine } from '../behavior/engine'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import { gameTransformMatrix } from '../project'
import { assertGameProject } from '../validation'
import { makeGameIKFixture, makeGameMultiIKFixture } from './__tests__/gameIKFixture'
import { createGameLevelSession } from './createGameLevelSession'
import type { GameFrame } from './GameSession'

/** Read a rendered tip from the published pose and transform it back into
 * world design units. The expected coordinates are authored independently. */
function measure(frame: GameFrame, id: string, scene: ChronoScene, tipId = 'tip') {
  const actor = frame.actors.find(item => item.id === id)!
  const sample = actor.animation!
  const resolve = createEvaluatedWorldMatrixResolver(scene, sample.timeMs, sample.overrides)
  const tip = resolve(scene.layers.find(layer => layer.id === tipId)!).applyToPoint({ x: 0, y: 0 })
  return gameTransformMatrix(actor).applyToPoint({ x: tip.x - 64, y: tip.y - 64 })
}

/** Compare resolved points with the expected Actor and attachment positions. */
function near(point: { x: number; y: number }, x: number, y: number) {
  expect(point.x).toBeCloseTo(x, 6)
  expect(point.y).toBeCloseTo(y, 6)
}

it('uses the same next-tick IK goals with the reference and C++/WASM engines for arm and leg rigs', async () => {
  const bytes = readFileSync(new URL('../../../../public/game/chorono-behavior.wasm', import.meta.url))
  const wasm = await createWasmGameBehaviorEngine(bytes)
  for (const engine of [gameBehaviorReferenceEngine, wasm]) {
    const { project, scenes } = makeGameIKFixture()
    assertGameProject(project)
    const frozen = JSON.stringify(project)
    const session = createGameLevelSession(project, 'level', {}, { engine, compositionSources: scenes, createAnimator: createGameActorAnimator })
    const palm = () => measure(session.frame, 'arm', scenes.get('arm-rig')!)
    const toe = () => measure(session.frame, 'leg', scenes.get('leg-rig')!)
    try {
      near(palm(), 158, 103)
      near(toe(), 130, 140)
      session.step()
      near(palm(), 158, 103)
      near(toe(), 130, 140)
      session.step()
      expect(palm().x).toBeLessThan(158)
      expect(palm().x).toBeGreaterThan(140)
      for (let i = 0; i < 2; i++) session.step()
      near(palm(), 140, 104)
      near(toe(), 134, 132)
      session.input.press('KeyD')
      session.input.press('KeyE')
      session.step()
      near(palm(), 142, 104)
      near(toe(), 134, 132)
      session.step()
      near(palm(), 144, 104)
      near(toe(), 127, 130)
      for (let i = 0; i < 10; i++) session.step()
      near(palm(), 158, 103)
      near(toe(), 130, 140)
      expect(JSON.stringify(project)).toBe(frozen)
    } finally { session.stop() }
  }
})

it('rejects missing target IDs and rolls back goals from a failed behavior invocation', () => {
  const { project, scenes, graph } = makeGameIKFixture()
  const make = (engine: GameBehaviorEngine, nodes = graph.nodes) => createGameLevelSession({
    ...project, behaviorGraphs: [{ ...graph, nodes }],
  }, 'level', {}, { engine, compositionSources: scenes, createAnimator: createGameActorAnimator })
  expect(() => make(gameBehaviorReferenceEngine, graph.nodes.map(node => node.id === 'reach'
    ? { ...node, type: 'setIKTarget', target: { kind: 'actor', actorId: 'missing', offset: { x: 0, y: 0 } } } : node)))
    .toThrow(expect.objectContaining({ graphId: graph.id, nodeId: 'reach' }))
  const session = make({ run(_program, start, _budget, visit) {
    visit(start)
    return { kind: 'invalid', executed: 1, pc: start }
  } })
  try {
    expect(session.step().behaviorEvents).toContainEqual(expect.objectContaining({ kind: 'fault', nodeId: 'reach' }))
    for (let i = 0; i < 4; i++) session.step()
    near(measure(session.frame, 'arm', scenes.get('arm-rig')!), 158, 103)
  } finally { session.stop() }
})


it('evaluates both chains on one Actor and clears either one without touching the other in both engines', async () => {
  const bytes = readFileSync(new URL('../../../../public/game/chorono-behavior.wasm', import.meta.url))
  const wasm = await createWasmGameBehaviorEngine(bytes)
  for (const engine of [gameBehaviorReferenceEngine, wasm]) for (const releaseFoot of [false, true]) {
    const { project, scene, scenes, graph, footBinding } = makeGameMultiIKFixture()
    const behaviorGraphs = releaseFoot ? [{ ...graph, nodes: graph.nodes.map(node => node.type === 'clearIKTarget' && node.id === 'release-hand'
      ? { ...node, chainId: footBinding.chain.upperId } : node) }] : [graph]
    assertGameProject(project)
    const session = createGameLevelSession({ ...project, behaviorGraphs }, 'level', {},
      { engine, compositionSources: scenes, createAnimator: createGameActorAnimator })
    try {
      const palm = () => measure(session.frame, 'courier', scene, 'arm-tip')
      const toe = () => measure(session.frame, 'courier', scene, 'leg-tip')
      near(palm(), 158, 103)
      near(toe(), 130, 140)
      session.step()
      near(palm(), 158, 103)
      near(toe(), 130, 140)
      for (let i = 0; i < 3; i++) session.step()
      near(palm(), 140, 104)
      near(toe(), 134, 132)
      session.input.press('KeyE')
      session.step()
      near(palm(), 140, 104)
      near(toe(), 134, 132)
      for (let i = 0; i < 3; i++) {
        session.step()
        if (releaseFoot) near(palm(), 140, 104)
        else near(toe(), 134, 132)
      }
      if (releaseFoot) near(toe(), 130, 140)
      else near(palm(), 158, 103)
      expect(session.frame.behaviorEvents).toEqual([])
    } finally { session.stop() }
  }
})

it('requires an explicit configured chain on a multi-chain Actor', () => {
  const { project, scenes, graph } = makeGameMultiIKFixture()
  for (const chainId of [undefined, 'absent-chain']) {
    const nodes = graph.nodes.map(node => node.type === 'clearIKTarget' && node.id === 'release-hand' ? { ...node, chainId } : node)
    const source = { ...project, behaviorGraphs: [{ ...graph, nodes }] }
    expect(() => createGameLevelSession(source, 'level', {}, { engine: gameBehaviorReferenceEngine,
      compositionSources: scenes, createAnimator: createGameActorAnimator }))
      .toThrow(expect.objectContaining({ graphId: graph.id, nodeId: 'release-hand', pinId: 'chainId' }))
  }
})

it('lowers handwritten IK reads and commands to the same typed graph operations', () => {
  const graph = compileGameCodeComponent(createGameCodeComponent('ik-code', 'Track IK'), `
function onEnter() {
  game.setIKTarget("arm-upper");
}
function onInteract() {
  if (game.ikTargetActive("arm-upper")) {
    if (game.ikTargetDistance("arm-upper") <= 5) game.clearIKTarget("arm-upper");
  }
  if (game.distance2d(game.ikTipPosition("arm-upper"), game.ikTipPosition("leg-upper")) >= 20) {
    game.showHint("Tips apart");
  }
}
`)
  expect(graph.nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'setIKTarget', chainId: 'arm-upper' }),
    expect.objectContaining({ type: 'clearIKTarget', chainId: 'arm-upper' }),
  ]))
  expect(graph.dataNodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'ikTargetActive', chainId: 'arm-upper' }),
    expect.objectContaining({ type: 'ikTargetDistance', chainId: 'arm-upper' }),
    expect.objectContaining({ type: 'ikTipPosition', chainId: 'arm-upper' }),
    expect.objectContaining({ type: 'ikTipPosition', chainId: 'leg-upper' }),
    expect.objectContaining({ type: 'distance2d' }),
  ]))
  expect(() => compileGameCodeComponent(graph, 'function onEnter() { if (game.ikTargetActive("arm", "leg")) game.pauseGame(); }'))
    .toThrow(/saved IK Chain ID/)
})

it('reads displayed IK tips and the active world target independently for each chain in both engines', async () => {
  const bytes = readFileSync(new URL('../../../../public/game/chorono-behavior.wasm', import.meta.url))
  const wasm = await createWasmGameBehaviorEngine(bytes)
  for (const engine of [gameBehaviorReferenceEngine, wasm]) {
    const { project, scene, graph, handBinding, footBinding, compositionId } = makeGameMultiIKFixture()
    // Keep the lower pivot constant but give its artwork a nonzero anchor.
    const anchored = { ...scene, layers: scene.layers.map(layer => layer.id === handBinding.chain.lowerId
      ? { ...layer, transform: { ...layer.transform, x: layer.transform.x - 4, anchorX: 4 } } : layer) }
    const hand = { actorId: 'courier', chainId: handBinding.chain.upperId }
    const foot = { actorId: 'courier', chainId: footBinding.chain.upperId }
    const link = (from: string, output: string, to: string, input: string): GameBehaviorDataLink => ({
      from: { nodeId: from, pinId: output }, to: { nodeId: to, pinId: input },
    })
    const readable = { ...graph, entries: { ...graph.entries, overlap: 'watch-tips' }, nodes: [...graph.nodes,
      { id: 'watch-tips', type: 'branchCondition' as const, mode: 'true' as const, ifTrue: 'watch-foot' },
      { id: 'watch-foot', type: 'branchCondition' as const, mode: 'true' as const, ifTrue: 'measure-foot', ifFalse: 'watch-hand' },
      { id: 'measure-foot', type: 'branchCondition' as const, mode: 'true' as const, ifTrue: 'watch-hand' },
      { id: 'watch-hand', type: 'branchCondition' as const, mode: 'true' as const, ifTrue: 'measure-hand' },
      { id: 'measure-hand', type: 'branchCondition' as const, mode: 'true' as const },
    ], dataNodes: [
      { id: 'hand-tip', type: 'ikTipPosition' as const, ...hand }, { id: 'foot-tip', type: 'ikTipPosition' as const, ...foot },
      { id: 'hand-active', type: 'ikTargetActive' as const, ...hand }, { id: 'foot-active', type: 'ikTargetActive' as const, ...foot },
      { id: 'hand-distance', type: 'ikTargetDistance' as const, ...hand }, { id: 'foot-distance', type: 'ikTargetDistance' as const, ...foot },
      { id: 'tips-distance', type: 'distance2d' as const }, { id: 'limit', type: 'distanceConstant' as const, value: 100 },
      ...['tips', 'hand', 'foot'].map(id => ({ id: `${id}-within`, type: 'atMost' as const })),
    ], dataLinks: [
      link('hand-tip', 'point', 'tips-distance', 'from'), link('foot-tip', 'point', 'tips-distance', 'to'),
      ...['tips', 'hand', 'foot'].flatMap(id => [link(`${id}-distance`, 'distance', `${id}-within`, 'value'),
        link('limit', 'distance', `${id}-within`, 'limit'),
        link(`${id}-within`, 'result', id === 'tips' ? 'watch-tips' : `measure-${id}`, 'condition')]),
      link('hand-active', 'result', 'watch-hand', 'condition'), link('foot-active', 'result', 'watch-foot', 'condition'),
    ] }
    const session = createGameLevelSession({ ...project, behaviorGraphs: [readable] }, 'level', {},
      { engine, compositionSources: new Map([[compositionId, anchored]]), createAnimator: createGameActorAnimator })
    const debug = new GameBehaviorDebugger()
    debug.configure({ trace: true, breakpoints: [] })
    session.setBehaviorDebugger(debug)
    const row = (id: string) => debug.snapshot().rows.find(visit => visit.nodeId === id && visit.tick === session.frame.tick)
    const check = (active: boolean) => {
      expect(session.frame.behaviorEvents.filter(event => event.kind === 'fault')).toEqual([])
      for (const [prefix, target] of [['hand', { x: 140, y: 104 }], ['foot', { x: 134, y: 132 }]] as const) {
        const expected = measure(session.frame, 'courier', anchored, prefix === 'hand' ? 'arm-tip' : 'leg-tip')
        const tip = row(`${prefix}-tip`)?.value as { x: number; y: number }
        near(tip, expected.x, expected.y)
        if (active) expect(row(`${prefix}-distance`)?.value).toBeCloseTo(Math.hypot(expected.x - target.x, expected.y - target.y), 6)
      }
    }
    try {
      session.step()
      check(false)
      expect(row('hand-active')?.value).toBe(false)
      expect(row('hand-distance')).toBeUndefined()
      session.step()
      check(true)
      expect(row('hand-active')?.value).toBe(true)
      expect(Number(row('hand-distance')?.value)).toBeGreaterThan(0)
      session.step(); session.step()
      check(true)
      expect(row('hand-distance')?.value).toBeCloseTo(0, 6)
      expect(row('foot-distance')?.value).toBeCloseTo(0, 6)
      session.input.press('KeyE')
      session.step()
      expect(row('hand-active')?.value).toBe(true)
      session.step(); session.step(); session.step()
      expect(row('hand-active')?.value).toBe(false)
      expect(row('hand-distance')).toBeUndefined()
      expect(row('foot-active')?.value).toBe(true)
      expect(row('foot-distance')?.value).toBeCloseTo(0, 6)
      near(row('hand-tip')?.value as { x: number; y: number }, 158, 103)
    } finally { session.stop() }

    const unsafe = { ...readable, entries: { overlap: 'measure-hand' } }
    const unknown = { ...unsafe, dataNodes: unsafe.dataNodes.map(node => node.id === 'hand-distance'
      ? { ...node, chainId: 'missing-chain' } : node) }
    expect(() => createGameLevelSession({ ...project, behaviorGraphs: [unknown] }, 'level', {},
      { engine, compositionSources: new Map([[compositionId, anchored]]), createAnimator: createGameActorAnimator }))
      .toThrow(expect.objectContaining({ nodeId: 'hand-distance', pinId: 'chainId' }))
    const inactive = createGameLevelSession({ ...project, behaviorGraphs: [unsafe] }, 'level', {},
      { engine, compositionSources: new Map([[compositionId, anchored]]), createAnimator: createGameActorAnimator })
    try {
      expect(inactive.step().behaviorEvents).toContainEqual(expect.objectContaining({ kind: 'fault', nodeId: 'hand-distance',
        message: expect.stringContaining('no active Game target') }))
    } finally { inactive.stop() }
  }
})
