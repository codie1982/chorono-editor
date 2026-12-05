import { expect, it } from 'vitest'
import type { Level, SceneEntity } from '@/lib/game/types'
import { gameActorRows, retainGameSceneSelection, selectGameSceneActor } from './gameInspection'

const transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
const entities: SceneEntity[] = [
  { id: 'child', name: 'Child', parentId: 'parent', transform, components: [] },
  { id: 'parent', name: 'Parent', transform, components: [] },
  { id: 'peer', name: 'Peer', transform, components: [] },
  { id: 'fourth', name: 'Fourth', transform, components: [] },
]
const level: Level = { id: 'alpha', name: 'Alpha', width: 100, height: 100, entities, spawns: [], exits: [] }
const order = gameActorRows(entities).map(row => row.entity.id)
const range = { range: true, additive: false }
const toggle = { range: false, additive: true }

it('uses the displayed parent order while retaining one anchor across range actions', () => {
  expect(order).toEqual(['parent', 'child', 'peer', 'fourth'])
  const first = selectGameSceneActor(level.id, undefined, order, 'parent')
  const extended = selectGameSceneActor(level.id, first, order, 'peer', range)
  expect(extended).toMatchObject({ kind: 'entity', anchorId: 'parent',
    actors: { primaryId: 'peer', selectedIds: new Set(['parent', 'child', 'peer']) } })
  const shortened = selectGameSceneActor(level.id, extended, order, 'child', range)
  expect(shortened).toMatchObject({ anchorId: 'parent',
    actors: { primaryId: 'child', selectedIds: new Set(['parent', 'child']) } })
  expect(selectGameSceneActor(level.id, shortened, order, 'fourth', toggle)).toMatchObject({
    anchorId: 'fourth', actors: { primaryId: 'fourth', selectedIds: new Set(['parent', 'child', 'fourth']) },
  })
})

it('uses the focused row as a Shift+Arrow anchor from an exclusive camera selection', () => {
  const camera = { kind: 'camera', id: 'camera', levelId: level.id } as const
  const selected = selectGameSceneActor(level.id, camera, order, 'peer', { ...range, keyboardAnchor: 'child' })
  expect(selected).toMatchObject({ kind: 'entity', anchorId: 'child',
    actors: { primaryId: 'peer', selectedIds: new Set(['child', 'peer']) } })
})

it('retains a saved spawn selection by ID and clears it when its source disappears', () => {
  const spawn = { id: 'start', name: 'Start', x: 35, y: 45 }
  const selected = { levelId: level.id, kind: 'spawn', id: spawn.id } as const
  const updated = { ...level, spawns: [spawn] }
  expect(retainGameSceneSelection(selected, updated)).toBe(selected)
  expect(retainGameSceneSelection(selected, { ...updated, spawns: [{ ...spawn, name: 'New start' }] })).toBe(selected)
  expect(retainGameSceneSelection(selected, level)).toBeUndefined()
  expect(retainGameSceneSelection(selected, { ...updated, id: 'beta' })).toBeUndefined()
  expect(selectGameSceneActor(level.id, selected, order, 'peer', toggle)).toMatchObject({
    kind: 'entity', actors: { primaryId: 'peer', selectedIds: new Set(['peer']) },
  })
})

it('prunes unavailable IDs after delete or Level change without reviving them on Undo', () => {
  const first = selectGameSceneActor(level.id, undefined, order, 'parent')
  const selected = selectGameSceneActor(level.id, first, order, 'peer', toggle)
  expect(retainGameSceneSelection(selected, level)).toBe(selected)
  const afterDelete = retainGameSceneSelection(selected, { ...level, entities: entities.filter(entity => entity.id !== 'peer') })
  expect(afterDelete).toMatchObject({ anchorId: 'parent',
    actors: { primaryId: 'parent', selectedIds: new Set(['parent']) } })
  expect(retainGameSceneSelection(afterDelete, level)).toBe(afterDelete)
  expect(retainGameSceneSelection(afterDelete, { ...level, id: 'beta' })).toBeUndefined()
})

it('can select a new Actor before its source insertion is rendered', () => {
  expect(selectGameSceneActor(level.id, undefined, order, 'new')).toMatchObject({
    actors: { primaryId: 'new', selectedIds: new Set(['new']) },
  })
})
