import { expect, it } from 'vitest'
import type { GameBehaviorGraph } from '../behavior/types'
import type { GameProjectSourceV1, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { createGamePrefab, placeGamePrefab, updateGamePrefab } from './index'

const pose = { x: 10, y: 20, rotation: 0, scaleX: 1, scaleY: 1 }
const nextIds = () => { let id = 0; return () => `allocated-${++id}` }

/** A linked switch graph owns an internal operand and retains a Level-external
 * member's identity, even after publishing from a different placement. */
function fixture(): GameProjectSourceV1 {
  const graph: GameBehaviorGraph = { id: 'graph', name: 'Check gate', version: 1, entries: { interact: 'check' }, nodes: [
    { id: 'check', type: 'branchSwitch', switchId: 'panel', ifTrue: 'outside' },
    { id: 'outside', type: 'branchSwitch', switchId: 'beacon', ifTrue: 'hint' },
    { id: 'hint', type: 'hint', text: 'Ready' },
  ] }
  return { version: 1, definitions: [], behaviorGraphs: [graph], games: [], levels: [{
    id: 'level', name: 'Workshop', width: 800, height: 500, exits: [], spawns: [], behaviors: [{ entityId: 'root', graphId: graph.id }],
    entities: [
      { id: 'root', name: 'Gate', transform: pose, components: [{ id: 'trigger', type: 'trigger2d', width: 22, height: 18, priority: 0 }] },
      { id: 'panel', name: 'Panel', parentId: 'root', transform: pose, components: [{ id: 'box', type: 'boxCollider2d', width: 30, height: 20 }] },
      { id: 'beacon', name: 'Beacon', transform: pose, components: [] },
    ],
  }] }
}

/** Find a concrete editor Actor while keeping the test immutable. */
function actor(project: GameProjectSourceV1, id: string): SceneEntity {
  return project.levels[0].entities.find(item => item.id === id)!
}

function changeEntities(source: GameProjectSourceV1, update: (entities: readonly SceneEntity[]) => readonly SceneEntity[]): GameProjectSourceV1 {
  return { ...source, levels: [{ ...source.levels[0], entities: update(source.levels[0].entities) }] }
}

function parts(source: GameProjectSourceV1, rootId: string) {
  return source.levels[0].entities.filter(item => item.prefabMember?.rootId === rootId)
}

it('publishes hierarchy and component updates atomically while retaining local fields, positions and reference IDs', () => {
  const allocate = nextIds()
  const capture = createGamePrefab(fixture(), 'level', 'root', 'Gate kit', allocate)
  expect(actor(capture.source, 'root').transform).toEqual(pose)
  expect(updateGamePrefab(capture.source, capture.prefabId, 'level', 'root', allocate)).toBe(capture.source)
  const first = placeGamePrefab(capture.source, 'level', capture.prefabId, { x: 130, y: 90 }, allocate)
  const second = placeGamePrefab(first.source, 'level', capture.prefabId, { x: 230, y: 90 }, allocate)
  const firstPanel = parts(second.source, first.entityId).find(item => item.name === 'Panel')!
  const secondPanel = parts(second.source, second.entityId).find(item => item.name === 'Panel')!
  const firstGraph = second.source.levels[0].behaviors?.find(item => item.entityId === first.entityId)!.graphId
  const drafted = changeEntities(second.source, entities => [...entities.map(item => item.id === firstPanel.id ? {
    ...item, transform: { ...item.transform, y: 44 }, components: [{ ...firstPanel.components[0], width: 39 }],
  } : item.id === 'panel' ? { ...item, transform: { ...item.transform, x: 21 }, components: [
    { id: 'box', type: 'boxCollider2d' as const, width: 33, height: 31 },
  ] } : item), { id: 'handle', name: 'Handle', parentId: 'panel', transform: pose, components: [] }])
  const result = updateGamePrefab(drafted, capture.prefabId, 'level', 'root', allocate)
  expect(actor(result, firstPanel.id).components[0]).toMatchObject({ id: firstPanel.components[0].id, width: 39, height: 31 })
  expect(actor(result, firstPanel.id).transform).toMatchObject({ x: 21, y: 44 })
  expect(actor(result, secondPanel.id).components[0]).toMatchObject({ id: secondPanel.components[0].id, width: 33, height: 31 })
  expect(actor(result, first.entityId).transform).toMatchObject({ x: 130, y: 90 })
  expect(parts(result, first.entityId).find(item => item.name === 'Handle')?.parentId).toBe(firstPanel.id)
  expect(parts(result, second.entityId).find(item => item.name === 'Handle')?.parentId).toBe(secondPanel.id)
  expect(result.levels[0].behaviors?.find(item => item.entityId === first.entityId)?.graphId).toBe(firstGraph)
  expect(result.behaviorGraphs?.find(graph => graph.id === firstGraph)?.nodes).toMatchObject([
    { switchId: firstPanel.id }, { switchId: 'beacon' }, { type: 'hint' },
  ])
  const reopened: unknown = JSON.parse(JSON.stringify(result))
  expect(() => assertGameProject(reopened)).not.toThrow()
  expect(result.prefabs?.[0].revision).toBe(2)
  expect(drafted.prefabs?.[0].revision).toBe(1)
})

it('rejects removing a member that owns local overrides without changing any placement', () => {
  const allocate = nextIds()
  const capture = createGamePrefab(fixture(), 'level', 'root', 'Gate kit', allocate)
  const placement = placeGamePrefab(capture.source, 'level', capture.prefabId, { x: 130, y: 90 }, allocate)
  const panel = parts(placement.source, placement.entityId).find(item => item.name === 'Panel')!
  const drafted = changeEntities(placement.source, entities => entities.filter(actor => actor.id !== 'panel').map(actor =>
    actor.id === panel.id ? { ...actor, transform: { ...actor.transform, y: 36 } } : actor))
  expect(() => updateGamePrefab(drafted, capture.prefabId, 'level', 'root', allocate)).toThrow(/remove local changes/)
  expect(actor(drafted, panel.id).transform.y).toBe(36)
  expect(drafted.prefabs?.[0].revision).toBe(1)
})

it('reports a removed required IK target at the linked Actor before publishing', () => {
  const allocate = nextIds()
  const source = changeEntities(fixture(), entities => entities.map(actor => actor.id === 'root' ? { ...actor, components: [
    ...actor.components, { id: 'visual', type: 'visual2d', compositionId: 'rig' },
    { id: 'controller', type: 'ikController2d', binding: { compositionId: 'rig', chain: { upperId: 'upper', lowerId: 'lower', targetId: 'tip' },
      target: { kind: 'actor', actorId: 'panel', offset: { x: 0, y: 0 } }, goalWeight: 1, blendInMs: 0, blendOutMs: 0, reachThreshold: 2 } },
  ] } : actor))
  const edited = { ...source, behaviorGraphs: [] as GameBehaviorGraph[], levels: [{ ...source.levels[0], behaviors: [] }] }
  const capture = createGamePrefab(edited, 'level', 'root', 'Gate kit', allocate)
  const placed = placeGamePrefab(capture.source, 'level', capture.prefabId, { x: 130, y: 90 }, allocate)
  const drafted = changeEntities(placed.source, entities => entities.filter(actor => actor.id !== 'panel'))
  expect(() => updateGamePrefab(drafted, capture.prefabId, 'level', 'root', allocate)).toThrow(/Gate.*IK upper.*attachment point is missing/)
  expect(parts(drafted, placed.entityId).some(actor => actor.name === 'Panel')).toBe(true)
})
