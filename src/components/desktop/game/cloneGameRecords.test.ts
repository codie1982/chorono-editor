import { expect, it } from 'vitest'
import type { GameBehaviorGraph } from '@/lib/game/behavior/types'
import { captureGamePrefab } from '@/lib/game/prefab/prefabSnapshot'
import type { EntityDefinition, GameComponent, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { duplicateGameObject } from './cloneGameRecords'

/** Use a shared IK default aimed at a child and an owned graph which also
 * references an outside Actor. The destination spawn belongs to another level. */
function fixture() {
  const transform = { x: 16, y: 24, rotation: 0, scaleX: 1, scaleY: 1 }
  const ik: GameComponent = { id: 'controller', type: 'ikController2d', binding: {
    compositionId: 'rig', chain: { upperId: 'upper', lowerId: 'lower', targetId: 'target' },
    target: { kind: 'attachment', actorId: 'root', pointId: 'child', offset: { x: 2, y: 4 } },
    goalWeight: 1, blendInMs: 0, blendOutMs: 0, reachThreshold: 2,
  } }
  const definition: EntityDefinition = { id: 'rig', name: 'Rig', revision: 1, components: [ik] }
  const root: SceneEntity = { id: 'root', name: 'Root', transform, definitionId: definition.id, components: [] }
  const graph: GameBehaviorGraph = { id: 'graph', name: 'Trigger graph', version: 1, entries: { enter: 'external-check' }, nodes: [
    { id: 'external-check', type: 'branchSwitch', switchId: 'outside', ifTrue: 'local-check' },
    { id: 'local-check', type: 'branchSwitch', switchId: root.id, ifTrue: 'leave' },
    { id: 'leave', type: 'requestLevel', exitId: 'forward' },
  ] }
  const level: Level = { id: 'level', name: 'Level', width: 100, height: 100, spawns: [],
    entities: [root,
      { id: 'child', name: 'Child', parentId: root.id, transform, components: [{ id: 'trigger', type: 'trigger2d', width: 8, height: 12, priority: 0 }] },
      { id: 'outside', name: 'Outside', transform, components: [] }],
    exits: [{ id: 'forward', entityId: 'child', levelId: 'destination', spawnId: 'arrival' }],
    behaviors: [{ entityId: 'child', graphId: graph.id }],
  }
  const destination: Level = { id: 'destination', name: 'Destination', width: 100, height: 100, entities: [],
    spawns: [{ id: 'arrival', name: 'Arrival', x: 0, y: 0 }], exits: [] }
  const source: GameProjectSourceV1 = { version: 1, definitions: [definition], behaviorGraphs: [graph],
    levels: [level, destination], games: [{ id: 'game', name: 'Game', levelIds: [level.id, destination.id], entryLevelId: level.id }] }
  let counter = 0
  const capture = captureGamePrefab(source, level, root, 'prefab', 'Rig prefab', () => `allocated-${++counter}`)
  const captured = { ...source, prefabs: [capture.prefab], levels: [{ ...level,
    entities: [...capture.entities, level.entities[2]] }, destination] }
  return { source: captured, template: capture.prefab, graph, ik, level }
}

it('duplicates a whole Prefab with newly owned internal identities and keeps external targets', () => {
  const { source, template, ik, level } = fixture()
  const clone = duplicateGameObject(source, level.id, 'root')
  const changed = clone.source.levels[0]
  const copy = changed.entities.find(entity => entity.id === clone.entityId)!
  const child = changed.entities.find(entity => entity.parentId === copy.id)!
  const binding = changed.behaviors?.find(item => item.entityId === child.id)!
  const graph = clone.source.behaviorGraphs?.find(item => item.id === binding.graphId)!
  const exit = changed.exits.find(item => item.entityId === child.id)!

  expect(copy.prefabMember).toEqual({ prefabId: template.id, rootId: copy.id, memberId: template.rootId,
    graphIds: [{ templateId: template.graphs[0].id, id: graph.id }], exitIds: [{ templateId: template.exits[0].id, id: exit.id }] })
  expect(child.prefabMember?.rootId).toBe(copy.id)
  expect(child.components[0]).toMatchObject({ type: 'trigger2d', width: 8, height: 12 })
  expect(child.components[0].id).not.toBe('trigger')
  expect(graph.nodes).toMatchObject([{ switchId: 'outside' }, { switchId: copy.id }, { exitId: exit.id }])
  expect(exit).toMatchObject({ levelId: 'destination', spawnId: 'arrival' })
  expect(copy.components[0]).toMatchObject({ type: 'ikController2d', binding: {
    target: { kind: 'attachment', actorId: copy.id, pointId: child.id, offset: { x: 2, y: 4 } },
  } })
  expect(copy.components[0].id).not.toBe(ik.id)
  expect(source.definitions[0].components).toEqual([ik])
  expect(clone.source.prefabs?.[0]).toBe(template)
})

it('detaches a child clone and allocates a separate owned graph when a root clone no longer rewrites an operand', () => {
  const { source, graph, level } = fixture()
  const partial = duplicateGameObject(source, level.id, 'child')
  const child = partial.source.levels[0].entities.find(entity => entity.id === partial.entityId)!
  expect(child.prefabMember).toBeUndefined()
  expect(child.parentId).toBe('root')

  const edited: GameBehaviorGraph = { ...graph, entries: { enter: 'hint' }, nodes: [{ id: 'hint', type: 'hint', text: 'Still owned' }] }
  const full = duplicateGameObject({ ...source, behaviorGraphs: [edited] }, level.id, 'root')
  const copied = full.source.levels[0].entities.find(entity => entity.id === full.entityId)!
  const copy = full.source.behaviorGraphs?.find(item => item.id === copied.prefabMember?.graphIds?.[0].id)
  expect(copy?.id).not.toBe(edited.id)
  expect(copy?.nodes).toEqual(edited.nodes)
})
