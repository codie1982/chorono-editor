import type { ChronoScene } from '../../types'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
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
