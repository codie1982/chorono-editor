import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { describeLevelIssues, resolveLevelEntities } from '@/lib/game/project'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { duplicateGameLevel, duplicateGameObject } from './cloneGameRecords'
import { createGameEntity, deleteGameEntity, deleteGameLevel, deleteGameSpawn } from './gameAuthoring'

function entity(id: string, x: number, y: number, parentId?: string): SceneEntity {
  return { id, name: id, ...(parentId ? { parentId } : {}), components: [],
    transform: { x, y, rotation: 0, scaleX: 1, scaleY: 1 } }
}

const first: Level = {
  id: 'a', name: 'Courtyard', width: 100, height: 100,
  entities: [entity('dial', 10, 10), entity('door', 20, 0, 'dial')],
  spawns: [{ id: 'west', name: 'West', x: 2, y: 5 }],
  exits: [{ id: 'loop', entityId: 'door', levelId: 'a', spawnId: 'west' }],
  behaviors: [{ entityId: 'door', graphId: 'door-graph', switchId: 'dial', exitId: 'loop' }],
}
const other: Level = {
  ...first,
  id: 'b', name: 'Bridge', entities: [entity('arrival', 15, 15)], spawns: [],
  exits: [{ id: 'return', entityId: 'arrival', levelId: 'a', spawnId: 'west' }], behaviors: [],
}
const project: GameProjectSourceV1 = {
  version: 1, levels: [first, other], definitions: [],
  games: [{ id: 'game', name: 'Game', levelIds: ['a', 'b'], entryLevelId: 'a' }],
  behaviorGraphs: [{
    id: 'door-graph', name: 'Gate', version: 1, entries: { enter: 'lock' }, nodes: [
      { id: 'lock', type: 'branchSwitch', switchId: 'dial', ifTrue: 'exit' },
      { id: 'exit', type: 'requestLevel', exitId: 'loop' },
    ],
  }],
}

it('duplicates attached objects, internal graph references and local routes in a single undo entry', () => {
  const original = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Fixture', () => project))
  const changed = dispatchGameCommand(original, makeGameCommand('Duplicate object', source => duplicateGameObject(source!, first.id, 'dial').source))
  const level = changed.gameWorkspace!.present!.levels[0]
  const [, , dial, door] = level.entities
  const copiedRoute = level.exits[1]
  const copiedBinding = level.behaviors![1]
  const copiedGraph = changed.gameWorkspace!.present!.behaviorGraphs!.find(item => item.id === copiedBinding.graphId)
  expect(door.parentId).toBe(dial.id)
  expect(dial.id).not.toBe('dial')
  expect(copiedBinding).toMatchObject({ entityId: door.id, switchId: dial.id, exitId: copiedRoute.id })
  expect(copiedRoute).toMatchObject({ entityId: door.id, levelId: first.id, spawnId: 'west' })
  expect(copiedGraph?.nodes).toMatchObject([{ switchId: dial.id }, { exitId: copiedRoute.id }])
  expect(changed.gameWorkspace!.past).toHaveLength(original.gameWorkspace!.past.length + 1)
  expect(stepGameHistory(changed, 'undo').gameWorkspace!.present).toEqual(project)
  expect(stepGameHistory(stepGameHistory(changed, 'undo'), 'redo').gameWorkspace!.present).toEqual(changed.gameWorkspace!.present)
})

it('duplicates a level and its internal spawn link without changing external incoming references', () => {
  const copy = duplicateGameLevel(project, first.id)
  const clone = copy.source.levels[2]
  expect(clone.id).toBe(copy.levelId)
  expect(clone.exits[0]).toMatchObject({ entityId: clone.entities[1].id, levelId: clone.id, spawnId: clone.spawns[0].id })
  expect(copy.source.levels[1]).toBe(other)
  expect(copy.source.games[0].levelIds).toEqual(['a', 'b', clone.id])
})

it('deletes a parent while keeping attached children in world space and retains repairable incoming links', () => {
  const next = deleteGameEntity(first, 'dial')
  expect(next.entities[0].parentId).toBeUndefined()
  expect(resolveLevelEntities(project, next).entities[0].transform.x).toBe(30)
  expect(next.entities[0].id).toBe('door')
  const levelDeleted = deleteGameLevel(project, 'a')
  expect(levelDeleted.games[0].entryLevelId).toBe('b')
  expect(describeLevelIssues(levelDeleted, other)).toContain('Exit return: missing destination spawn.')
  const spawnDeleted = { ...project, levels: [deleteGameSpawn(first, 'west'), other] }
  expect(spawnDeleted.levels[1].exits[0]).toBe(other.exits[0])
  expect(describeLevelIssues(spawnDeleted, other)).toContain('Exit return: missing destination spawn.')
})

it('rejects an unrepresentable child detach without changing the authored records', () => {
  const level = { ...first, entities: [
    { ...first.entities[0], transform: { ...first.entities[0].transform, scaleX: 2 } },
    { ...first.entities[1], transform: { ...first.entities[1].transform, rotation: 45 } },
  ] }
  const before = structuredClone(level)
  expect(() => deleteGameEntity(level, 'dial')).toThrow(/requires shear/)
  expect(level).toEqual(before)
})

it('creates an empty named object or a registered player with its required collider', () => {
  expect(createGameEntity(first, 'empty', { x: 30, y: 25 }, ' Test prop ')).toMatchObject({
    name: 'Test prop', transform: { x: 30, y: 25 }, components: [],
  })
  expect(createGameEntity(first, 'player').components).toMatchObject([
    { type: 'boxCollider2d', width: 32, height: 32 }, { type: 'player2d', speed: 210 },
  ])
})
