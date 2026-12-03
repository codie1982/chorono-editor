import { expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../editor/session/GameWorkspace'
import { initHistory } from '../editor/history'
import { assignGameObjectDefinition, editGameComponents, type GameComponentEdit } from './componentAuthoring'
import { resolveLevelEntities } from './project'
import type { GameComponent, GameProjectSourceV1, SceneEntity } from './types'

const shape = { id: 'shared-box', type: 'boxCollider2d', width: 42, height: 18 } as const

/** Make a fixture with independently known field values and persistent IDs. */
function source(components: readonly GameComponent[] = [], definitionId?: string): GameProjectSourceV1 {
  const object: SceneEntity = { id: 'object', name: 'Object', definitionId, components,
    transform: { x: 40, y: 50, rotation: 0, scaleX: 1, scaleY: 1 } }
  return { version: 1, games: [], definitions: [{ id: 'shared', name: 'Shared', revision: 1, components: [shape] }],
    levels: [{ id: 'level', name: 'Level', width: 200, height: 140, entities: [object], spawns: [], exits: [] }] }
}

/** Use the same document command entry point as the Inspector. */
function command(edit: GameComponentEdit, target?: { id: string; revision: number }) {
  return makeGameCommand('Edit component', current => editGameComponents(current!, 'level', 'object', edit, target))
}

it('publishes a controller and its registered collider together through one Undo/Redo step', () => {
  const previous = source()
  const history = { ...initHistory(emptyScene()), gameWorkspace: { present: previous, past: [], future: [] } }
  const ids = ['body', 'controller'][Symbol.iterator]()
  const changed = dispatchGameCommand(history, command({ kind: 'add', role: 'player2d', nextId: () => ids.next().value! }))
  expect(changed.gameWorkspace?.present?.levels[0].entities[0].components).toEqual([
    { id: 'body', type: 'boxCollider2d', width: 32, height: 32 },
    { id: 'controller', type: 'player2d', speed: 210 },
  ])
  expect(changed.gameWorkspace?.past).toEqual([previous])
  expect(() => dispatchGameCommand(changed, command({ kind: 'remove', role: 'boxCollider2d' }))).toThrow(/requires Box collider/)
  const undone = stepGameHistory(changed, 'undo')
  expect(undone.gameWorkspace?.present).toBe(previous)
  expect(stepGameHistory(undone, 'redo').gameWorkspace?.present).toBe(changed.gameWorkspace?.present)
})

it('rejects a failed candidate and incompatible roles without publishing an intermediate component', () => {
  const original = source()
  const history = { ...initHistory(emptyScene()), gameWorkspace: { present: original, past: [], future: [] } }
  expect(() => dispatchGameCommand(history, command({ kind: 'add', role: 'player2d', nextId: () => 'same' }))).toThrow(/identities/)
  expect(history.gameWorkspace.present.levels[0].entities[0].components).toEqual([])
  expect(history.gameWorkspace.past).toEqual([])
  const trigger = source([{ id: 'trigger', type: 'trigger2d', width: 18, height: 20, priority: 2 }])
  expect(() => editGameComponents(trigger, 'level', 'object', { kind: 'add', role: 'player2d', nextId: () => 'new' })).toThrow(/conflicts/)
})

it('reuses an inherited collider, keeps independent field differences and rejects a stale definition edit', () => {
  const original = source([], 'shared')
  const motion = editGameComponents(original, 'level', 'object', { kind: 'add', role: 'player2d', nextId: () => 'motion' })
  expect(motion.levels[0].entities[0].components).toEqual([{ id: 'motion', type: 'player2d', speed: 210 }])
  const local = editGameComponents(motion, 'level', 'object', { kind: 'field', patch: { field: 'boxCollider2d.width', value: 55 } })
  const edit = { kind: 'field', patch: { field: 'boxCollider2d.height', value: 35 } } as const
  const shared = editGameComponents(local, 'level', 'object', edit, { id: 'shared', revision: 1 })
  expect(shared.definitions[0].revision).toBe(2)
  expect(resolveLevelEntities(shared, shared.levels[0]).entities[0].components[0]).toEqual({ ...shape, width: 55, height: 35 })
  expect(() => editGameComponents(shared, 'level', 'object', edit, { id: 'shared', revision: 1 })).toThrow(/definition changed/)
  const reset = editGameComponents(shared, 'level', 'object', { kind: 'reset', field: 'boxCollider2d.width' })
  expect(resolveLevelEntities(reset, reset.levels[0]).entities[0].components[0]).toEqual({ ...shape, height: 35 })
})

it('rejects unlinking a required provider and attaching a conflicting definition', () => {
  const original = source([{ id: 'player', type: 'player2d', speed: 40 }], 'shared')
  expect(() => assignGameObjectDefinition(original, 'level', 'object')).toThrow(/requires Box collider/)
  const trigger = source([{ id: 'trigger', type: 'trigger2d', width: 18, height: 20, priority: 2 }])
  const incompatible = { ...trigger, definitions: [{ ...trigger.definitions[0], components: [shape, original.levels[0].entities[0].components[0]] }] }
  expect(() => assignGameObjectDefinition(incompatible, 'level', 'object', 'shared')).toThrow(/conflicts/)
  expect(incompatible.levels[0].entities[0].definitionId).toBeUndefined()
})
