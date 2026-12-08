import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gameBehaviorReferenceEngine, type GameBehaviorEngine } from '../behavior/engine'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import type { GameBehaviorGraph } from '../behavior/types'
import { describeLevelIssues } from '../project'
import { createGameLevelSession } from '../runtime'
import type { GameProjectSourceV1, SceneEntity } from '../types'
import { gameUiScreenParameterValues, sampleGameUiScreenValues } from '../ui-screen/binding'
import { resolveGameHudForRun } from '../ui-screen/hudComposition'
import type { GameHudCompositionSource } from '../ui-screen'
import { assertGameDataFields, type GameDataField } from './gameData'

const fields = [
  { id: 'charge', name: 'Charge', type: 'number', defaultValue: 25 },
  { id: 'lamp', name: 'Lamp', type: 'boolean', defaultValue: false },
] as const satisfies readonly GameDataField[]

const position = { x: 32, y: 32, scaleX: 1, scaleY: 1, rotation: 0 }
const actors: SceneEntity[] = [
  { id: 'player', name: 'Player', transform: position, components: [
    { type: 'player2d', id: 'movement', speed: 120 }, { type: 'boxCollider2d', id: 'body', width: 4, height: 4 },
  ] },
  { id: 'pickup', name: 'Pickup', transform: position, components: [{ type: 'trigger2d', id: 'sensor', width: 8, height: 8, priority: 0 }] },
]
const graph: GameBehaviorGraph = {
  id: 'pickup-graph', name: 'Pickup graph', version: 2, entries: { enter: 'charge' },
  nodes: [
    { id: 'charge', type: 'setGameData', fieldId: 'charge', operation: 'add', value: 10, next: 'lamp' },
    { id: 'lamp', type: 'setGameData', fieldId: 'lamp', operation: 'set', value: true },
  ], dataNodes: [], dataLinks: [],
}
const project: GameProjectSourceV1 = { version: 1, games: [], definitions: [], behaviorGraphs: [graph],
  levels: [{ id: 'room', name: 'Room', width: 128, height: 128, entities: actors, spawns: [], exits: [],
    behaviors: [{ entityId: 'pickup', graphId: graph.id }] }],
}

const display = { width: 128, height: 128, scaling: 'fit' } as const
const hudSource: GameHudCompositionSource = { composition: display, parameters: [
  { id: 'amount', name: 'Amount', type: 'number', defaultValue: 0 },
  { id: 'visible', name: 'Visible', type: 'boolean', defaultValue: false },
] }
const compositions = new Map([['art', hudSource]])
const hudComposition = { compositionId: 'art', dataBindings: [
  { fieldId: 'charge', parameterId: 'amount' }, { fieldId: 'lamp', parameterId: 'visible' },
] }
const motionOverrides = (engine: GameBehaviorEngine) => {
  const hud = resolveGameHudForRun({ display, data: fields, hudComposition }, undefined, compositions)!
  const layer = hud.elements[0]
  if (layer.kind !== 'composition') throw new Error('Expected linked art.')
  const session = createGameLevelSession(project, 'room', {}, { engine }, undefined, display, fields)
  const initial = session.frame
  const next = session.step()
  expect(initial.data).toEqual({ charge: 25, lamp: false })
  expect(next.data).toEqual({ charge: 35, lamp: true })
  expect(initial.data).toEqual({ charge: 25, lamp: false })
  expect(next.behaviorEvents.map(event => event.kind)).toEqual(['gameData', 'gameData'])
  expect(gameUiScreenParameterValues(layer, sampleGameUiScreenValues(next))).toEqual(new Map<string, number | boolean>([
    ['amount', 35], ['visible', true],
  ]))
  expect(hudSource.parameters?.map(parameter => parameter.defaultValue)).toEqual([0, false])
  const candidate = createGameLevelSession(project, 'room', { data: next.data }, { engine }, undefined, display, fields)
  expect(candidate.frame.data).toEqual(next.data)
  candidate.stop()
  session.stop()
}

describe('Game Data feeds a linked 2D HUD', () => {
  it('commits an ordered fixed tick through the reference evaluator', () => motionOverrides(gameBehaviorReferenceEngine))

  it('runs the same transaction in the ABI 2 C++/WASM engine', async () => {
    const engine = await createWasmGameBehaviorEngine(readFileSync('public/game/chorono-behavior.wasm'))
    motionOverrides(engine)
  })

  it('discards staged values when an invocation faults', () => {
    const source = { ...project, behaviorGraphs: [{ ...graph, nodes: [
      { id: 'charge', type: 'setGameData', fieldId: 'charge', operation: 'set', value: 1e308, next: 'overflow' },
      { id: 'overflow', type: 'setGameData', fieldId: 'charge', operation: 'add', value: 1e308 },
    ] as const }] }
    const session = createGameLevelSession(source, 'room', {}, undefined, undefined, display, fields)
    const result = session.step()
    expect(result.data).toEqual({ charge: 25, lamp: false })
    expect(result.behaviorEvents).toMatchObject([{ kind: 'fault', nodeId: 'overflow' }])
    session.stop()
  })

  it('diagnoses an unavailable field and a mismatched 2D parameter', () => {
    expect(describeLevelIssues(project, project.levels[0])).toEqual([])
    expect(() => createGameLevelSession(project, 'room')).toThrow(/Incompatible Game Data field charge/)
    expect(() => resolveGameHudForRun({ display, hudComposition, data: [fields[0]] }, undefined, compositions)).toThrow(/Missing Game Data field lamp/)
    expect(() => resolveGameHudForRun({ display, hudComposition: {
      ...hudComposition, dataBindings: [{ fieldId: 'charge', parameterId: 'visible' }],
    }, data: fields }, undefined, compositions)).toThrow(/missing, ambiguous or incompatible/)
    expect(() => assertGameDataFields([fields[0], { ...fields[0], id: 'other' }])).toThrow(/distinct names/)
  })
})
