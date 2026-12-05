import { expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../editor/session/GameWorkspace'
import { initHistory } from '../editor/history'
import { makeSessionProject, readSessionProject } from '../editor/session/SessionProject'
import {
  applyGameComponentFieldToSource, assignGameObjectDefinition, createGameDefinitionFromObject, editGameComponents, editGameDefinitionComponents,
  gameComponentEditIssue, renameGameObjectDefinition, setGameActorAnimationBinding, unpackGameObjectDefinition, type GameComponentEdit,
} from './componentAuthoring'
import { resolveGameComponents, resolveLevelEntities } from './project'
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

const sharedTarget = { id: 'shared', revision: 1 } as const

/** Put an admitted fixture in the same project history used by the editor. */
function projectHistory(project: GameProjectSourceV1) {
  return dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Fixture', () => project))
}

it('attaches both animation references in one scene command, preserving identity through portable save and Undo', () => {
  const visual = { id: 'visual', type: 'visual2d', compositionId: 'player' } as const
  const original = source([visual])
  const history = projectHistory(original)
  const binding = { stateMachineId: 'locomotion', speedParameterId: 'speed' }
  const change = makeGameCommand('Bind Animation Controller', current =>
    setGameActorAnimationBinding(current!, 'level', 'object', binding, () => 'animation'))
  const added = dispatchGameCommand(history, change)
  const addedSource = added.gameWorkspace!.present!
  const record = { type: 'animationController2d', id: 'animation', ...binding }
  expect(addedSource.levels[0].entities[0].components).toEqual([visual, record])
  expect(added.gameWorkspace?.past).toEqual([...history.gameWorkspace!.past, original])
  expect(dispatchGameCommand(added, change)).toBe(added)
  expect(() => dispatchGameCommand(added, command({ kind: 'remove', role: 'visual2d' }))).toThrow(/Animation Controller requires 2D visual/)
  expect(stepGameHistory(added, 'undo').gameWorkspace?.present).toBe(original)
  const project = makeSessionProject(added, 'actor-animation')
  expect(readSessionProject(JSON.parse(JSON.stringify(project))).history.gameWorkspace?.present).toEqual(addedSource)
})

it('keeps an inherited Controller ID and only overrides the changed references', () => {
  const visual = { id: 'visual', type: 'visual2d', compositionId: 'player' } as const
  const controller = { id: 'controller', type: 'animationController2d', stateMachineId: 'shared-state', speedParameterId: 'speed' } as const
  const original = source([], 'shared')
  const fixture = { ...original, definitions: [{ ...original.definitions[0], components: [visual, controller] }] }
  const changed = setGameActorAnimationBinding(fixture, 'level', 'object', { ...controller, stateMachineId: 'local-state' }, () => 'unexpected')
  const [actor] = changed.levels[0].entities
  expect(actor.components).toEqual([])
  expect(actor.componentFieldOverrides).toEqual([{ field: 'animationController2d.stateMachineId', value: 'local-state' }])
  expect(resolveGameComponents(actor, changed.definitions[0])).toEqual([visual, { ...controller, stateMachineId: 'local-state' }])
  expect(setGameActorAnimationBinding(changed, 'level', 'object', controller, () => 'unexpected').levels[0].entities[0].componentFieldOverrides)
    .toBeUndefined()
  expect(changed.definitions).toBe(fixture.definitions)
})

it('adds a Visual2D provider and repairable Animation Controller together when the catalogue supplies a composition', () => {
  const original = source()
  const emptyCandidate = { kind: 'add', role: 'animationController2d' } as const
  expect(gameComponentEditIssue(original, { levelId: 'level', entityId: 'object' }, emptyCandidate)).toBeUndefined()
  const ids = ['visual', 'controller'][Symbol.iterator]()
  const next = editGameComponents(original, 'level', 'object', { ...emptyCandidate, nextId: () => ids.next().value!, compositionId: 'player' })
  expect(next.levels[0].entities[0].components).toEqual([
    { id: 'visual', type: 'visual2d', compositionId: 'player' },
    { id: 'controller', type: 'animationController2d', stateMachineId: '', speedParameterId: '' },
  ])
})

it('authors and renames an unplaced definition with one command per source edit', () => {
  const original = { ...source(), levels: [], definitions: [{ ...source().definitions[0], components: [] }] }
  const history = projectHistory(original)
  const ids = ['body', 'motion'][Symbol.iterator]()
  const changed = dispatchGameCommand(history, makeGameCommand('Add Player motion', current =>
    editGameDefinitionComponents(current!, sharedTarget, { kind: 'add', role: 'player2d', nextId: () => ids.next().value! })))
  const authored = changed.gameWorkspace!.present!
  expect(authored.levels).toHaveLength(0)
  expect(authored.definitions[0]).toEqual({ ...original.definitions[0], revision: 2, components: [
    { id: 'body', type: 'boxCollider2d', width: 32, height: 32 },
    { id: 'motion', type: 'player2d', speed: 210 },
  ] })
  expect(changed.gameWorkspace!.past).toHaveLength(history.gameWorkspace!.past.length + 1)
  const currentTarget = { ...sharedTarget, revision: 2 }
  expect(() => editGameDefinitionComponents(authored, currentTarget, { kind: 'remove', role: 'boxCollider2d' })).toThrow(/requires Box collider/)
  expect(() => editGameDefinitionComponents(authored, currentTarget, { kind: 'field',
    patch: { field: 'boxCollider2d.width', value: NaN } })).toThrow(/Invalid or missing Collider width/)
  expect(editGameDefinitionComponents(authored, currentTarget, { kind: 'field',
    patch: { field: 'boxCollider2d.width', value: 32 } })).toBe(authored)
  const renamed = renameGameObjectDefinition(authored, currentTarget, ' Player defaults ')
  expect(renamed.definitions[0]).toEqual({ ...authored.definitions[0], revision: 3, name: 'Player defaults' })
  expect(() => renameGameObjectDefinition(renamed, currentTarget, 'Stale name')).toThrow(/definition changed/)
  const undone = stepGameHistory(changed, 'undo')
  expect(undone.gameWorkspace?.present).toBe(original)
  expect(stepGameHistory(undone, 'redo').gameWorkspace?.present).toBe(authored)
})

it('previews conflicts in every affected level before authoring the source edit', () => {
  const placed = source([], 'shared')
  const level = placed.levels[0]
  const sourceWithTwoInstances = { ...placed, levels: [{ ...level, entities: [...level.entities, { ...level.entities[0], id: 'other' }] }] }
  const addPlayer = { kind: 'add', role: 'player2d' } as const
  expect(gameComponentEditIssue(sourceWithTwoInstances, { definition: sharedTarget }, addPlayer)).toBe('Level already has a player.')
  expect(() => editGameDefinitionComponents(sourceWithTwoInstances, sharedTarget, { ...addPlayer, nextId: () => 'motion' }))
    .toThrow('Level already has a player.')
  const sourceWithLocalPlayer = source([{ type: 'player2d', id: 'motion', speed: 210 }], 'shared')
  expect(gameComponentEditIssue(sourceWithLocalPlayer, { definition: sharedTarget }, { kind: 'remove', role: 'boxCollider2d' }))
    .toBe('Level / Object: Player motion requires Box collider.')
  const target = { levelId: 'level', entityId: 'object' }
  expect(gameComponentEditIssue(sourceWithLocalPlayer, target, { kind: 'add', role: 'trigger2d' })).toMatch(/conflicts/)
  expect(gameComponentEditIssue(source(), target, { kind: 'add', role: 'visual2d' })).toBeUndefined()
  expect(gameComponentEditIssue(source(), target, { kind: 'add', role: 'visual2d', compositionId: 'bad id' })).toBe('Choose a 2D composition first.')
  expect(sourceWithTwoInstances.definitions[0].components).toEqual([shape])
})

it('applies one override atomically, keeps a sibling difference and round-trips the source IDs', () => {
  const original = source([], 'shared')
  const [level] = original.levels
  const [actor] = level.entities
  const before = { ...original,
    definitions: [{ ...original.definitions[0], components: [{ ...shape, width: 160 }] }],
    levels: [{ ...level, entities: [
      { ...actor, componentFieldOverrides: [{ field: 'boxCollider2d.width', value: 180 }] as const },
      { ...actor, id: 'other', componentFieldOverrides: [{ field: 'boxCollider2d.width', value: 220 }] as const },
    ] }],
  }
  const patch = { field: 'boxCollider2d.width', value: 180 } as const
  expect(() => applyGameComponentFieldToSource(before, 'level', 'object', sharedTarget, { ...patch, value: 190 })).toThrow(/instance field override changed/)
  const initial = projectHistory(before)
  const applied = dispatchGameCommand(initial, makeGameCommand('Apply Collider width to source', current =>
    applyGameComponentFieldToSource(current!, 'level', 'object', sharedTarget, patch)))
  const next = applied.gameWorkspace!.present!
  const [first, second] = next.levels[0].entities
  expect(next.definitions[0].components[0]).toEqual({ ...shape, width: 180 })
  expect(first.componentFieldOverrides).toBeUndefined()
  expect(second).toBe(before.levels[0].entities[1])
  expect(resolveGameComponents(second, next.definitions[0])[0]).toEqual({ ...shape, width: 220 })
  expect(() => applyGameComponentFieldToSource(next, 'level', 'other', sharedTarget, { ...patch, value: 220 })).toThrow(/definition changed/)
  const reverted = editGameComponents(next, 'level', 'other', { kind: 'reset', field: 'boxCollider2d.width' })
  expect(resolveGameComponents(reverted.levels[0].entities[1], reverted.definitions[0])[0]).toEqual({ ...shape, width: 180 })
  expect(applied.gameWorkspace!.past).toHaveLength(initial.gameWorkspace!.past.length + 1)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(applied, 'project')))).history
  expect(reopened.gameWorkspace?.present).toEqual(next)
  const undone = stepGameHistory(reopened, 'undo')
  expect(undone.gameWorkspace?.present).toEqual(before)
  expect(stepGameHistory(undone, 'redo').gameWorkspace?.present).toEqual(next)
})

it('promotes a legacy full override and retains the unapplied effective fields', () => {
  const original = source([{ ...shape, id: 'local-box', width: 70, height: 28 }], 'shared')
  const patch = { field: 'boxCollider2d.width', value: 70 } as const
  const applied = applyGameComponentFieldToSource(original, 'level', 'object', sharedTarget, patch)
  const [actor] = applied.levels[0].entities
  expect(applied.definitions[0].components[0]).toEqual({ ...shape, width: 70 })
  expect(actor.components).toEqual([])
  expect(actor.componentFieldOverrides).toEqual([{ field: 'boxCollider2d.height', value: 28 }])
  expect(resolveGameComponents(actor, applied.definitions[0])).toEqual([{ ...shape, width: 70, height: 28 }])

  const opaque = { ...shape, id: 'local-box', width: 70, extensionData: { version: 2 } }
  const extended = source([opaque], 'shared')
  expect(() => applyGameComponentFieldToSource(extended, 'level', 'object', sharedTarget, patch)).toThrow(/additional source data/)
  expect(extended.levels[0].entities[0].components[0]).toBe(opaque)
})

it('resets only the selected field of a full override and its neighbors stay pinned through source edits', () => {
  const original = source([{ ...shape, id: 'local-box', width: 70 }], 'shared')
  const history = projectHistory(original)
  const reset = dispatchGameCommand(history, command({ kind: 'reset', field: 'boxCollider2d.width' }))
  const resetSource = reset.gameWorkspace!.present!
  const [actor] = resetSource.levels[0].entities
  expect(actor.components).toEqual([])
  expect(actor.componentFieldOverrides).toEqual([{ field: 'boxCollider2d.height', value: 18 }])
  expect(resolveGameComponents(actor, resetSource.definitions[0])[0]).toEqual(shape)
  expect(reset.gameWorkspace!.past).toEqual([...history.gameWorkspace!.past, original])
  expect(stepGameHistory(reset, 'undo').gameWorkspace?.present).toBe(original)

  const sameWidth = command({ kind: 'field', patch: { field: 'boxCollider2d.width', value: 42 } }, sharedTarget)
  expect(dispatchGameCommand(reset, sameWidth)).toBe(reset)
  const newWidth = dispatchGameCommand(reset, command({ kind: 'field', patch: { field: 'boxCollider2d.width', value: 95 } }, sharedTarget))
  const newHeight = dispatchGameCommand(newWidth, command({ kind: 'field', patch: { field: 'boxCollider2d.height', value: 31 } },
    { ...sharedTarget, revision: 2 }))
  const changed = newHeight.gameWorkspace!.present!
  expect(changed.definitions[0].components[0]).toEqual({ ...shape, width: 95, height: 31 })
  expect(resolveGameComponents(changed.levels[0].entities[0], changed.definitions[0])[0]).toEqual({ ...shape, width: 95 })
  expect(stepGameHistory(stepGameHistory(newHeight, 'undo'), 'undo').gameWorkspace?.present).toBe(resetSource)

  const opaque = { ...shape, id: 'local-box', width: 70, extensionData: { tool: 'Collider' } }
  const extended = source([opaque], 'shared')
  expect(() => editGameComponents(extended, 'level', 'object', { kind: 'reset', field: 'boxCollider2d.width' })).toThrow(/additional source data/)
  expect(extended.levels[0].entities[0].components[0]).toBe(opaque)
})

it('unpacks one linked actor in place, allocating only inherited IDs and keeping extension data', () => {
  const original = source([{ type: 'visual2d', id: 'local-visual', compositionId: 'main' }], 'shared')
  const extension = { id: 'shared-extension', type: 'unknown', typeId: 'vendor-extension', payload: { revision: 5 } } as const
  const fixture = { ...original, definitions: [{ ...original.definitions[0], components: [shape, extension] }] }
  const [before] = fixture.levels[0].entities
  const local = before.components[0]
  const withOverride = editGameComponents(fixture, 'level', 'object', { kind: 'field', patch: { field: 'boxCollider2d.width', value: 61 } })
  const ids = ['owned-box', 'owned-extension'][Symbol.iterator]()
  expect(() => unpackGameObjectDefinition(withOverride, 'level', 'object', sharedTarget, () => extension.id)).toThrow(/identities/)
  const initial = projectHistory(withOverride)
  const unpacked = dispatchGameCommand(initial, makeGameCommand('Unpack source', current =>
    unpackGameObjectDefinition(current!, 'level', 'object', sharedTarget, () => ids.next().value!)))
  const next = unpacked.gameWorkspace!.present!
  expect(next.definitions).toBe(fixture.definitions)
  expect(next.levels[0].entities[0]).toEqual({ ...before, definitionId: undefined, components: [
    { ...shape, id: 'owned-box', width: 61 },
    { ...extension, id: 'owned-extension' },
    local,
  ] })
  expect(next.levels[0].entities[0].components[2]).toBe(local)
  expect(stepGameHistory(unpacked, 'undo').gameWorkspace?.present).toBe(withOverride)
  expect(stepGameHistory(stepGameHistory(unpacked, 'undo'), 'redo').gameWorkspace?.present).toBe(next)
})

it('promotes a dangling legacy actor without activating its dormant full-role field differences', () => {
  const visual = { id: 'local-visual', type: 'visual2d', compositionId: 'main' } as const
  const opaque = { id: 'local-plugin', type: 'unknown', typeId: 'vendor-extension', payload: { shape: 'rounded' } } as const
  const original = source([visual, shape, opaque], 'missing')
  const [level] = original.levels
  const entity = { ...level.entities[0], componentFieldOverrides: [
    { field: 'visual2d.compositionId', value: 'dormant-source' },
    { field: 'boxCollider2d.width', value: 13 },
    { field: 'trigger2d.priority', value: 14 },
  ] as const }
  const fixture = { ...original, levels: [{ ...level, entities: [entity] }] }
  const initial = projectHistory(fixture)
  const ids = ['shared-visual', 'shared-collider', 'shared-plugin'][Symbol.iterator]()
  const promoted = dispatchGameCommand(initial, makeGameCommand('Create definition from object', current =>
    createGameDefinitionFromObject(current!, 'level', 'object', 'fresh-definition', () => ids.next().value!)))
  const next = promoted.gameWorkspace!.present!
  const [actor] = next.levels[0].entities
  expect(actor).toEqual({ ...entity, definitionId: 'fresh-definition', components: [],
    componentFieldOverrides: [{ field: 'trigger2d.priority', value: 14 }] })
  expect(next.definitions[0]).toBe(fixture.definitions[0])
  expect(next.definitions[1]).toEqual({ id: 'fresh-definition', name: entity.name, revision: 1, components: [
    { ...visual, id: 'shared-visual' }, { ...shape, id: 'shared-collider' }, { ...opaque, id: 'shared-plugin' },
  ] })
  const observed = resolveGameComponents(actor, next.definitions[1])
  expect(observed.map(({ id, ...data }) => data)).toEqual(resolveGameComponents(entity).map(({ id, ...data }) => data))
  expect(promoted.gameWorkspace?.past).toHaveLength(initial.gameWorkspace!.past.length + 1)
  const undone = stepGameHistory(promoted, 'undo')
  expect(undone.gameWorkspace?.present).toBe(fixture)
  expect(stepGameHistory(undone, 'redo').gameWorkspace?.present).toBe(next)
})
