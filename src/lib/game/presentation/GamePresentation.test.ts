import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { decodeGameWorkspace, dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { resolveLevelEntities } from '../project'
import type { GameProjectSourceV1, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { applyGameVariant } from './applyGameVariant'
import { placeGameSceneModule, saveGameSceneModule } from './sceneModules'
import type { GameVariantPatch } from './types'
import { resetGameComponentField } from './variantFields'

/** Build a small world with one borrowed visual, a wall and a trigger. */
function makeProject(): GameProjectSourceV1 {
  const entity = (id: string, components: SceneEntity['components'], parentId?: string): SceneEntity => ({
    id, name: id, parentId, components, transform: { x: 12, y: 18, rotation: 0, scaleX: 1, scaleY: 1 },
  })
  return {
    version: 1, games: [{ id: 'story', name: 'Story', levelIds: ['room'], entryLevelId: 'room' }],
    definitions: [{ id: 'prop', name: 'Picture', revision: 1, components: [{ id: 'shared', type: 'visual2d', compositionId: 'day' }] }],
    levels: [{ id: 'room', name: 'Room', width: 480, height: 480, spawns: [], exits: [],
      entities: [
        entity('root', []),
        { ...entity('picture', [], 'root'), definitionId: 'prop' },
        entity('solid', [{ id: 'wall', type: 'boxCollider2d', width: 32, height: 24 }]),
        entity('trigger', [{ id: 'trigger', type: 'trigger2d', width: 64, height: 36, priority: 0 }]),
      ],
    }],
  }
}

const compositions = new Set(['day', 'night', 'overcast'])

/** Decorate the fixture without invoking Apply so malformed imported or
 * unresolved variants can exercise validation at both boundaries. */
function withVariant(source: GameProjectSourceV1, patches: readonly GameVariantPatch[]): GameProjectSourceV1 {
  return { ...source, levels: [{ ...source.levels[0], variants: [{ id: 'option', name: 'Night', patches }] }] }
}

it('commits several typed local fields as one Game command and roundtrips their exact history', () => {
  const source = withVariant(makeProject(), [
    { entityId: 'picture', field: 'visual2d.compositionId', value: 'night' },
    { entityId: 'solid', field: 'boxCollider2d.width', value: 48 },
    { entityId: 'trigger', field: 'trigger2d.priority', value: 5 },
    { entityId: 'solid', field: 'boxCollider2d.height', value: 40 },
  ])
  const added = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Open Game', () => source))
  const applied = dispatchGameCommand(added, makeGameCommand('Apply level variant', project =>
    applyGameVariant(project!, 'room', 'option', compositions)))
  const decoded = decodeGameWorkspace(JSON.parse(JSON.stringify(applied.gameWorkspace)))
  const loaded = { ...applied, gameWorkspace: decoded }
  expect(decoded.past).toHaveLength(2)
  const saved = decoded.present!
  expect(saved.levels[0].entities[1].componentFieldOverrides).toEqual([{ field: 'visual2d.compositionId', value: 'night' }])
  expect(resolveLevelEntities(saved, saved.levels[0]).entities.slice(1).map(entity => entity.components[0])).toEqual([
    { id: 'shared', type: 'visual2d', compositionId: 'night' },
    { id: 'wall', type: 'boxCollider2d', width: 48, height: 40 },
    { id: 'trigger', type: 'trigger2d', width: 64, height: 36, priority: 5 },
  ])
  expect(decoded.present?.definitions).toEqual(source.definitions)
  expect(stepGameHistory(loaded, 'undo').gameWorkspace?.present).toEqual(source)
  expect(stepGameHistory(stepGameHistory(loaded, 'undo'), 'redo').gameWorkspace?.present).toEqual(decoded.present)
  expect(applyGameVariant(decoded.present!, 'room', 'option', compositions)).toBe(decoded.present)
})

it('preserves a local variant field while later shared collider changes reach the instance', () => {
  const source = makeProject()
  const wall = source.levels[0].entities[2]
  const shared = { id: 'shared-wall', name: 'Wall', revision: 1, components: wall.components }
  const linked = { ...wall, definitionId: shared.id, components: [] }
  const legacy = { ...wall, id: 'legacy', definitionId: shared.id }
  const project = withVariant({ ...source, definitions: [...source.definitions, shared],
    levels: [{ ...source.levels[0], entities: [linked, legacy] }],
  }, [{ entityId: linked.id, field: 'boxCollider2d.width', value: 48 }])
  const variant = applyGameVariant(project, 'room', 'option', compositions)
  const reopened: GameProjectSourceV1 = JSON.parse(JSON.stringify({ ...variant,
    definitions: [source.definitions[0], { ...shared, revision: 2,
      components: [{ id: 'wall', type: 'boxCollider2d', width: 64, height: 80 }],
    }],
  }))
  assertGameProject(reopened)
  const level = reopened.levels[0]
  expect(level.entities[0].components).toEqual([])
  expect(resolveLevelEntities(reopened, level).entities.map(entity => entity.components[0])).toEqual([
    { id: 'wall', type: 'boxCollider2d', width: 48, height: 80 },
    { id: 'wall', type: 'boxCollider2d', width: 32, height: 24 },
  ])
  const reset = resetGameComponentField(level.entities[0], 'boxCollider2d.width')
  expect(resolveLevelEntities(reopened, { ...level, entities: [reset] }).entities[0].components[0])
    .toMatchObject({ width: 64, height: 80 })
})

it('rejects an absent third target without applying either earlier field or creating an Undo step', () => {
  const source = withVariant(makeProject(), [
    { entityId: 'picture', field: 'visual2d.compositionId', value: 'night' },
    { entityId: 'solid', field: 'boxCollider2d.width', value: 48 },
    { entityId: 'removed', field: 'trigger2d.priority', value: 5 },
  ])
  const before = JSON.stringify(source)
  let history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Open Game', () => source))
  expect(() => { history = dispatchGameCommand(history, makeGameCommand('Apply level variant', project =>
    applyGameVariant(project!, 'room', 'option', compositions))) }).toThrow('Missing variant target removed/trigger2d.priority')
  expect(history.gameWorkspace?.past).toHaveLength(1)
  expect(JSON.stringify(source)).toBe(before)
  const invalid = withVariant(source, [{ entityId: 'solid', field: 'boxCollider2d.width', value: -1 }])
  expect(() => assertGameProject(invalid)).toThrow('Invalid level variant')
})

it('places distinct linked hierarchies that survive reopen and retain local visual overrides', () => {
  let next = 0
  const id = () => `generated-${++next}`
  const template = saveGameSceneModule(makeProject(), 'room', 'root', id)
  expect(template.sceneModules?.[0].id).toBe('generated-1')
  const left = placeGameSceneModule(template, 'room', 'generated-1', { x: 100, y: 120 }, compositions, id)
  const right = placeGameSceneModule(left, 'room', 'generated-1', { x: 200, y: 220 }, compositions, id)
  const changed = applyGameVariant(withVariant(right, [
    { entityId: 'generated-3', field: 'visual2d.compositionId', value: 'night' },
  ]), 'room', 'option', compositions)
  const reopened: GameProjectSourceV1 = JSON.parse(JSON.stringify({
    ...changed, definitions: [{ ...changed.definitions[0], revision: 2,
      components: [{ id: 'shared', type: 'visual2d', compositionId: 'overcast' }] }],
  }))
  assertGameProject(reopened)
  const shapes = resolveLevelEntities(reopened, reopened.levels[0]).entities.slice(4)
  expect(shapes.map(entity => [entity.id, entity.parentId, entity.transform.x, entity.transform.y])).toEqual([
    ['generated-2', undefined, 100, 120],
    ['generated-3', 'generated-2', 112, 138],
    ['generated-4', undefined, 200, 220],
    ['generated-5', 'generated-4', 212, 238],
  ])
  expect(shapes[1].components[0]).toMatchObject({ compositionId: 'night' })
  expect(shapes[3].components[0]).toMatchObject({ compositionId: 'overcast' })
  expect(() => saveGameSceneModule(makeProject(), 'room', 'solid', id)).toThrow('only 2D visuals')
  expect(() => placeGameSceneModule(template, 'room', 'generated-1', { x: 0, y: 0 }, new Set(), id)).toThrow('Missing module composition')
})
