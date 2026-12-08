import { gameEntitySubtree } from '../project'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { remapGameActorExit, remapGameActorRecords } from './prefabReferences'
import { GAME_PREFAB_MEMBER_LIMIT, type GamePrefab, type GamePrefabMemberLink, type GamePrefabOwnedId } from './types'

/** Materialized actors and bindings are ordinary Level source records. */
export interface GamePrefabRecords {
  readonly entities: readonly SceneEntity[]
  readonly behaviors: GamePrefab['behaviors']
  readonly exits: GamePrefab['exits']
  readonly graphs: GamePrefab['graphs']
}

/** Root-owned correspondences are stored as portable ordered records. */
export function gamePrefabIdMap(records?: readonly GamePrefabOwnedId[]): Map<string, string> {
  return new Map(records?.map(({ templateId, id }) => [templateId, id]))
}

/** Record only relationships known to this template and placement. */
function ownedIds(mapping: ReadonlyMap<string, string>, owned: ReadonlySet<string>): GamePrefabOwnedId[] {
  return Array.from(mapping).flatMap(([templateId, id]) => owned.has(templateId) ? [{ templateId, id }] : [])
}

/** Capture the authored subtree without changing the original scene pose or
 * identifiers. Existing members, generated graphs and exits keep template IDs
 * when an edit is published from a linked source root. */
export function captureGamePrefab(source: GameProjectSourceV1, level: Level, root: SceneEntity, id: string, name: string,
  allocate: () => string, previous?: GamePrefab): { prefab: GamePrefab; entities: readonly SceneEntity[] } {
  const selected = gameEntitySubtree(level, root.id)
  const ids = new Map(selected.map(actor => {
    const link = actor.prefabMember
    if (link && (link.prefabId !== id || link.rootId !== root.id)) throw new Error(`${actor.name}: nested Prefab placements are unsupported.`)
    return [actor.id, link?.memberId ?? allocate()]
  }))
  if (selected.length > GAME_PREFAB_MEMBER_LIMIT) throw new Error('A Prefab supports up to 128 Actors.')
  const priorExits = new Map(root.prefabMember?.exitIds?.map(item => [item.id, item.templateId]))
  const priorGraphs = new Map(root.prefabMember?.graphIds?.map(item => [item.id, item.templateId]))
  const exits = level.exits.filter(exit => ids.has(exit.entityId))
  const exitIds = new Map(exits.map(exit => [exit.id, priorExits.get(exit.id) ?? allocate()]))
  const behaviors = level.behaviors?.filter(binding => ids.has(binding.entityId)) ?? []
  const draft = selected.map(actor => {
    const { prefabMember: _link, ...member } = actor
    return actor === root ? { ...member, parentId: undefined, transform: { ...actor.transform, x: 0, y: 0 } } : member
  })
  const records = remapGameActorRecords({ entities: draft, behaviors, definitions: source.definitions, graphs: source.behaviorGraphs ?? [] }, {
    actorIds: ids, exitIds, graphCopy: graph => ({ id: priorGraphs.get(graph.id) ?? allocate(), name: graph.name }),
    keepGraphCopy: graphId => priorGraphs.has(graphId),
  })
  const prefab: GamePrefab = {
    version: 1, id, name, revision: previous?.revision ?? 1, rootId: ids.get(root.id)!, sourceLevelId: level.id, sourceRootId: root.id,
    members: records.entities, behaviors: records.behaviors, graphs: records.graphs,
    exits: exits.map(exit => remapGameActorExit(exit, ids, exitIds)),
  }
  const graphLinks = Array.from(records.graphIds, ([id, templateId]) => ({ id, templateId }))
    .filter(item => prefab.graphs.some(graph => graph.id === item.templateId))
  const exitLinks = Array.from(exitIds, ([id, templateId]) => ({ id, templateId }))
  return { prefab, entities: selected.map(actor => ({ ...actor, prefabMember: memberLink(prefab, root.id, ids.get(actor.id)!, graphLinks, exitLinks) })) }
}

/** Make a comparable snapshot of the template in one placement's identity
 * space. Keeping the last identities permits a three-way merge on refresh. */
export function materializeGamePrefab(source: GameProjectSourceV1, prefab: GamePrefab, ids: ReadonlyMap<string, string>,
  ownedGraphs: Map<string, string>, ownedExits: Map<string, string>, allocate: () => string, freshComponents: boolean): GamePrefabRecords {
  const templateGraphs = new Set(prefab.graphs.map(graph => graph.id))
  for (const exit of prefab.exits) if (!ownedExits.has(exit.id)) ownedExits.set(exit.id, allocate())
  const records = remapGameActorRecords({
    entities: prefab.members, behaviors: prefab.behaviors, definitions: source.definitions,
    graphs: [...prefab.graphs, ...(source.behaviorGraphs ?? []).filter(graph => !templateGraphs.has(graph.id))],
  }, {
    actorIds: ids, exitIds: ownedExits, keepGraphCopy: id => templateGraphs.has(id),
    ...(freshComponents && { allocateComponentId: allocate }),
    graphCopy: graph => {
      const existing = ownedGraphs.get(graph.id)
      const id = existing ?? allocate()
      ownedGraphs.set(graph.id, id)
      return { id, name: graph.name }
    },
  })
  const rootId = ids.get(prefab.rootId)!
  const generated = new Set(records.graphs.map(graph => graph.id))
  const graphLinks = Array.from(records.graphIds).flatMap(([templateId, id]) => generated.has(id) ? [{ templateId, id }] : [])
  const exitLinks = ownedIds(ownedExits, new Set(prefab.exits.map(exit => exit.id)))
  return { ...records, entities: records.entities.map((actor, index) => ({ ...actor,
    prefabMember: memberLink(prefab, rootId, prefab.members[index].id, graphLinks, exitLinks) })),
    exits: prefab.exits.map(exit => remapGameActorExit(exit, ids, ownedExits)),
  }
}

/** Only the root persists ownership tables. */
function memberLink(prefab: GamePrefab, rootId: string, memberId: string,
  graphIds: readonly GamePrefabOwnedId[], exitIds: readonly GamePrefabOwnedId[]): GamePrefabMemberLink {
  return { prefabId: prefab.id, rootId, memberId,
    ...(memberId === prefab.rootId && graphIds.length > 0 && { graphIds }),
    ...(memberId === prefab.rootId && exitIds.length > 0 && { exitIds }) }
}
