import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '@/lib/editor/session/SessionProject'
import { applyGameAssembly } from '../assembly'
import { createGameCodeComponent } from '../behavior/authoring'
import { compileGameCodeComponent } from '../behavior/codeCompiler'
import { compileGameBehaviorProgram } from '../behavior/compiler'
import { gameBehaviorReferenceEngine } from '../behavior/engine'
import type { GameBehaviorGraph } from '../behavior/types'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import { resolveGameComponents, resolveLevelEntities } from '../project'
import { createGameLevelSession } from '../runtime/createGameLevelSession'
import type { GameAssemblyV1, GameProjectSourceV1, SceneEntity } from '../types'
import { setGameParameterInput } from './authoring'
import { gameParameterResolver } from './resolve'
import type { GameParameterSchema } from './types'

const pose = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
const schema: GameParameterSchema = { version: 1, fields: [
  { id: 'width', name: 'Width', type: 'number', exposed: true, defaultValue: 96, unit: 'design units', min: 64, max: 250 },
  { id: 'enabled', name: 'Enabled', type: 'boolean', exposed: true, defaultValue: true, writable: true },
], setup: [
  { id: 'visual-width', memberId: 'deck', parameterId: 'width', field: 'shape2d.width' },
  { id: 'solid-width', memberId: 'deck', parameterId: 'width', field: 'boxCollider2d.width' },
  { id: 'sensor-width', memberId: 'deck', parameterId: 'width', field: 'trigger2d.width' },
] }
const assembly: GameAssemblyV1 = { version: 1, members: [
  { id: 'deck', name: 'Deck', transform: { ...pose, y: 190 }, components: [] },
] }

/** Blank project through the same assembly publish command used by the Workshop. */
function projectWithParameters() {
  const root: SceneEntity = { id: 'first', name: 'Platform A', definitionId: 'platform', transform: { ...pose, x: 80, y: 80 },
    components: [{ id: 'root-sensor', type: 'trigger2d', width: 32, height: 32, priority: 0 }] }
  const source: GameProjectSourceV1 = { version: 1, definitions: [{ id: 'platform', name: 'Platform', revision: 1, components: [] }],
    games: [{ id: 'game', name: 'Parameter test', entryLevelId: 'level', levelIds: ['level'] }], levels: [
      { id: 'level', name: 'Test', width: 800, height: 600, exits: [], spawns: [], entities: [
        root, { ...root, id: 'second', name: 'Platform B', transform: { ...root.transform, x: 400 }, components: [] },
        { id: 'marker', name: 'Width source', transform: { ...pose, x: 20, y: 20 },
          components: [{ id: 'guide', type: 'shape2d', kind: 'rectangle', color: '#336699', width: 160, height: 20 }] },
        { id: 'player', name: 'Player', transform: root.transform,
          components: [{ id: 'move', type: 'player2d', speed: 180 }, { id: 'player-box', type: 'boxCollider2d', width: 10, height: 10 }] },
      ] },
    ] }
  let id = 0
  return applyGameAssembly(source, 'platform', 1, assembly, () => `generated-${++id}`, undefined, schema)
}

describe('parameterized Actor authoring', () => {
  it('persists values and links through one Undo per edit and portable reopen', () => {
    const project = projectWithParameters()
    const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Actors', () => project))
    const instance = dispatchGameCommand(initial, makeGameCommand('Set width', source =>
      setGameParameterInput(source!, 'level', 'first', 'width', { id: 'width', kind: 'value', value: 100 })))
    const bound = dispatchGameCommand(instance, makeGameCommand('Bind width', source => setGameParameterInput(source!, 'level', 'second', 'width',
      { id: 'width', kind: 'source', source: { kind: 'component', actorId: 'marker', field: 'shape2d.width' } })))
    const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(bound, 'actor-parameters')))).history
    expect(reopened.gameWorkspace!.present).toEqual(bound.gameWorkspace!.present)
    const undo = stepGameHistory(reopened, 'undo')
    expect(undo.gameWorkspace!.present).toEqual(instance.gameWorkspace!.present)
    expect(stepGameHistory(undo, 'undo').gameWorkspace!.present).toEqual(project)
    const redone = stepGameHistory(undo, 'redo').gameWorkspace!.present!
    const level = redone.levels[0]
    const resolved = resolveLevelEntities(redone, level)
    expect(resolved.entities.filter(actor => actor.assemblyMember).map(actor => actor.components.map(component =>
      'width' in component ? component.width : undefined))).toEqual([[100, 100, 100], [160, 160, 160]])
    expect(resolved.entities.filter(actor => actor.assemblyMember).map(actor => actor.id)).toEqual(
      project.levels[0].entities.filter(actor => actor.assemblyMember).map(actor => actor.id))
    const renamed = applyGameAssembly(redone, 'platform', 2, assembly, () => { throw new Error('Unexpected allocation.') }, undefined,
      { ...schema, fields: schema.fields.map(field => field.id === 'width' ? { ...field, name: 'Span' } : field) })
    const resolver = gameParameterResolver(renamed.levels[0], renamed.definitions, resolveGameComponents)
    expect(resolver.read(renamed.levels[0].entities[1], renamed.definitions[0].parameters!.fields[0])).toEqual({ value: 160 })
  })

  it('rejects invalid bounds and cycles while leaving the previous authored snapshot intact', () => {
    const project = projectWithParameters()
    const link = { id: 'width', kind: 'source', source: { kind: 'parameter', actorId: 'second', parameterId: 'width' } } as const
    const linked = setGameParameterInput(project, 'level', 'first', 'width', link)
    expect(() => setGameParameterInput(linked, 'level', 'second', 'width', { ...link, source: { ...link.source, actorId: 'first' } }))
      .toThrow(/cyclic/i)
    expect(() => setGameParameterInput(linked, 'level', 'second', 'width', { id: 'width', kind: 'value', value: 900 }))
      .toThrow(/bounds/)
    expect(linked.levels[0].entities[0].parameterInputs).toEqual([link])
    expect(linked.levels[0].entities[1].parameterInputs).toBeUndefined()
  })
})

it('executes handwritten Code Component and Visual Code with the same typed input and fixed-tick effects', async () => {
  const source = projectWithParameters()
  const graph = compileGameCodeComponent(createGameCodeComponent('code', 'Controller'), `function onEnter() {
    if (game.parameter("span") >= 90) {
      game.setParameter("active", false);
      game.showHint("Platform ready");
    }
  }`)
  const visual: GameBehaviorGraph = { id: 'visual', name: 'Visual Controller', version: 2,
    entries: { enter: 'branch' }, nodes: [
      { id: 'branch', type: 'branchCondition', mode: 'true', ifTrue: 'mark' },
      { id: 'mark', type: 'setParameter', parameterId: 'enabled', value: false, next: 'message' },
      { id: 'message', type: 'hint', text: 'Platform ready' },
    ], dataNodes: [{ id: 'span', type: 'readParameter', parameterId: 'width', compare: 'atLeast', value: 90 }],
    dataLinks: [{ from: { nodeId: 'span', pinId: 'result' }, to: { nodeId: 'branch', pinId: 'condition' } }],
  }
  const aliases = [{ id: 'span', parameterId: 'width' }, { id: 'active', parameterId: 'enabled' }]
  const wasm = await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
  for (const behavior of [graph, visual]) for (const engine of [gameBehaviorReferenceEngine, wasm]) {
    const project = { ...source, behaviorGraphs: [behavior], levels: [{
      ...source.levels[0], behaviors: [{ entityId: 'first', graphId: behavior.id, parameterBindings: aliases }],
    }] }
    const game = createGameLevelSession(project, 'level', {}, { engine })
    try {
      expect(game.step().behaviorEvents).toEqual([
        { kind: 'parameter', tick: 1, entityId: 'first', parameterId: 'enabled', value: false },
        { kind: 'hint', tick: 1, entityId: 'first', text: 'Platform ready' },
      ])
      expect(game.step().behaviorEvents).toEqual([])
      const rejected = compileGameCodeComponent(behavior, 'function onEnter() { game.setParameter("active", 123); }')
      expect(() => game.reloadBehaviorGraph(rejected)).toThrow(/incompatible Actor parameter/)
      expect(project.levels[0].entities[0].parameterInputs).toBeUndefined()
    } finally { game.stop() }
  }
  expect(() => compileGameCodeComponent(graph, 'function onEnter() { while (true) {} }')).toThrow(/^1:\d+/)
})

it('wires Number, Boolean, Option and Actor values through the same compiled game tick', async () => {
  const source = projectWithParameters()
  const number = { type: 'number', unit: 'design units' } as const
  const options = [{ id: 'open', name: 'Open' }, { id: 'closed', name: 'Closed' }]
  const definitions = source.definitions.map(definition => ({ ...definition, parameters: {
    ...schema, fields: [...schema.fields, { id: 'output', name: 'Output', ...number, defaultValue: 32, exposed: true, writable: true },
      { id: 'state', name: 'State', type: 'option' as const, defaultValue: 'open', exposed: true, options },
      { id: 'state-copy', name: 'State copy', type: 'option' as const, defaultValue: 'closed', exposed: true, writable: true, options },
      { id: 'destination', name: 'Destination', type: 'actor' as const, defaultValue: null, exposed: true },
      { id: 'destination-copy', name: 'Destination copy', type: 'actor' as const, defaultValue: null, exposed: true, writable: true }],
  } }))
  const graph: GameBehaviorGraph = { id: 'typed', name: 'Typed outputs', version: 2, entries: { enter: 'condition' },
    nodes: [
      { id: 'condition', type: 'branchCondition', mode: 'true', ifTrue: 'number-write' },
      { id: 'number-write', type: 'setParameter', parameterId: 'output', value: 32, port: number, next: 'option-write' },
      { id: 'option-write', type: 'setParameter', parameterId: 'state-copy', value: 'closed', port: { type: 'option' }, next: 'check-copy' },
      { id: 'check-copy', type: 'branchCondition', mode: 'true', ifTrue: 'actor-write' },
      { id: 'actor-write', type: 'setParameter', parameterId: 'destination-copy', value: null, port: { type: 'actor' } },
    ], dataNodes: [
      { id: 'enabled-value', type: 'parameterValue', parameterId: 'enabled', port: { type: 'boolean' } },
      { id: 'width-value', type: 'parameterValue', parameterId: 'width', port: number },
      { id: 'state-value', type: 'parameterValue', parameterId: 'state', port: { type: 'option' } },
      { id: 'copied-state', type: 'parameterValue', parameterId: 'state-copy', port: { type: 'option' } },
      { id: 'compare-state', type: 'compareValue', port: { type: 'option' }, compare: 'equal' },
      { id: 'actor-value', type: 'parameterValue', parameterId: 'destination', port: { type: 'actor' } },
    ], dataLinks: [
      { from: { nodeId: 'enabled-value', pinId: 'value' }, to: { nodeId: 'condition', pinId: 'condition' } },
      { from: { nodeId: 'width-value', pinId: 'value' }, to: { nodeId: 'number-write', pinId: 'value' } },
      { from: { nodeId: 'state-value', pinId: 'value' }, to: { nodeId: 'option-write', pinId: 'value' } },
      { from: { nodeId: 'state-value', pinId: 'value' }, to: { nodeId: 'compare-state', pinId: 'left' } },
      { from: { nodeId: 'copied-state', pinId: 'value' }, to: { nodeId: 'compare-state', pinId: 'right' } },
      { from: { nodeId: 'compare-state', pinId: 'result' }, to: { nodeId: 'check-copy', pinId: 'condition' } },
      { from: { nodeId: 'actor-value', pinId: 'value' }, to: { nodeId: 'actor-write', pinId: 'value' } },
    ],
  }
  const project = setGameParameterInput({ ...source, definitions, behaviorGraphs: [graph], levels: [{
    ...source.levels[0], behaviors: [{ entityId: 'first', graphId: 'typed' }],
  }] }, 'level', 'first', 'destination', { id: 'destination', kind: 'value', value: 'marker' })
  const wasm = await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
  for (const engine of [wasm, gameBehaviorReferenceEngine]) {
    const session = createGameLevelSession(project, 'level', {}, { engine })
    try {
      expect(session.step().behaviorEvents).toEqual([
        { kind: 'parameter', tick: 1, entityId: 'first', parameterId: 'output', value: 96 },
        { kind: 'parameter', tick: 1, entityId: 'first', parameterId: 'state-copy', value: 'open' },
        { kind: 'parameter', tick: 1, entityId: 'first', parameterId: 'destination-copy', value: 'marker' },
      ])
    } finally { session.stop() }
  }
  const wrongUnits: GameBehaviorGraph = { ...graph, dataNodes: graph.dataNodes.map(node => node.id === 'width-value'
    && node.type === 'parameterValue' ? { ...node, port: { type: 'number' as const, unit: 'seconds' } } : node) }
  expect(() => compileGameBehaviorProgram(wrongUnits)).toThrow(/seconds cannot feed distance/)
})
