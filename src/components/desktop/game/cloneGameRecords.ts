import { measureJson } from '@/lib/format/json'
import { withGameLibraryFolder } from '@/lib/game/libraryFolders'
import { remapGameActorExit, remapGameActorRecords } from '@/lib/game/prefab/prefabReferences'
import { gameEntitySubtree, resolveLevelEntities } from '@/lib/game/project'
import type { GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from '@/lib/game/types'
import { GAME_SOURCE_BYTES, GAME_SOURCE_NODE_LIMIT } from '@/lib/game/validation'
import { addGameLevel, editGameLevel } from './gameAuthoring'

const newId = () => crypto.randomUUID()

/** Clone a selected subtree or a full level. IDs for owned entities, exits
 * and spawns are allocated before wiring references. A graph with direct
 * references to remapped scene IDs is duplicated once for this clone.
 */
function cloneRecords(source: GameProjectSourceV1, level: Level, selected: readonly SceneEntity[], duplicateLevel: boolean,
  rootTransform?: GameTransform2D) {
  const entities = new Map(selected.map(entity => [entity.id, newId()] as const))
  const exits = new Map(level.exits.filter(exit => entities.has(exit.entityId)).map(exit => [exit.id, newId()] as const))
  const spawns = new Map((duplicateLevel ? level.spawns : []).map(spawn => [spawn.id, newId()] as const))
  const levelId = duplicateLevel ? newId() : level.id
  const ownedGraphs = new Set(selected.flatMap(entity => entity.prefabMember?.graphIds?.map(item => item.id) ?? []))
  const mapped = remapGameActorRecords({ entities: selected, behaviors: level.behaviors, definitions: source.definitions,
    graphs: source.behaviorGraphs }, { actorIds: entities, exitIds: exits, allocateComponentId: newId,
    graphCopy: graph => ({ id: newId(), name: copiedName(graph.name) }), keepGraphCopy: id => ownedGraphs.has(id) })
  return {
    levelId, entities, graphs: mapped.graphs,
    copiedEntities: mapped.entities.map(({ prefabMember, ...entity }, index) => {
      const root = !duplicateLevel && !entities.has(selected[index].parentId ?? '')
      const transform = root ? rootTransform ?? { ...entity.transform, x: entity.transform.x + 24, y: entity.transform.y + 24 }
        : entity.transform
      const prefabRoot = prefabMember && entities.get(prefabMember.rootId)
      return {
        ...entity,
        name: root ? copiedName(entity.name) : entity.name,
        transform: { ...transform },
        ...(prefabMember && prefabRoot && { prefabMember: { ...prefabMember, rootId: prefabRoot,
          ...(prefabMember.graphIds && { graphIds: prefabMember.graphIds.map(link => ({ ...link, id: mapped.graphIds.get(link.id) ?? link.id })) }),
          ...(prefabMember.exitIds && { exitIds: prefabMember.exitIds.map(link => ({ ...link, id: exits.get(link.id) ?? link.id })) }),
        } }),
      }
    }),
    copiedExits: level.exits.filter(exit => exits.has(exit.id)).map(exit => remapGameActorExit(exit, entities, exits,
      duplicateLevel && exit.levelId === level.id ? { levelId, spawnId: spawns.get(exit.spawnId) ?? exit.spawnId } : undefined)),
    copiedSpawns: level.spawns.filter(spawn => spawns.has(spawn.id)).map(spawn => ({ ...spawn, id: spawns.get(spawn.id)! })),
    copiedBindings: mapped.behaviors,
  }
}

/** Copy labels while preserving the editable name bound. */
function copiedName(name: string): string { return name.slice(0, 75) + ' copy' }

/** Copy an attachment subtree at each supplied parent-local transform. Clones
 * share definitions and visual sources, get new owned IDs, and remap internal
 * links separately for each occurrence. Omitted transforms retain Duplicate's
 * legacy local offset. The candidate source contains the complete batch.
 */
export function duplicateGameObjectAtTransforms(source: GameProjectSourceV1, levelId: string, entityId: string,
  transforms: readonly (GameTransform2D | undefined)[]) {
  if (!transforms.length) return { copies: [], source }
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error('The level is no longer available.')
  const selected = gameEntitySubtree(level, entityId)
  if (!selected.length) throw new Error('The object is no longer available.')
  if (selected.find(entity => entity.id === entityId)?.assemblyMember) {
    throw new Error('Duplicate the assembly root, or unpack the assembly to duplicate individual members.')
  }
  const chosenIds = new Set(selected.map(entity => entity.id))
  if (resolveLevelEntities(source, level).entities.some(entity =>
    chosenIds.has(entity.id) && entity.components.some(component => component.type === 'player2d'))) {
    throw new Error('A level can contain one player. Duplicate the level to copy its player.')
  }
  const budget = { maxBytes: GAME_SOURCE_BYTES, maxNodes: GAME_SOURCE_NODE_LIMIT }
  const used = transforms.length > 1 ? measureJson(source, budget) : undefined
  const clones = transforms.map(transform => {
    const clone = cloneRecords(source, level, selected, false, transform)
    // Count a lower bound before retaining every deep-copied extension payload.
    // The finished plan validates delimiters, new keys and all source limits.
    if (used) for (const records of [clone.copiedEntities, clone.copiedExits, clone.copiedBindings, clone.graphs]) {
      const added = measureJson(records, budget)
      used.utf8Bytes += added.utf8Bytes - 2
      used.nodes += added.nodes - 1
      if (used.utf8Bytes > GAME_SOURCE_BYTES || used.nodes > GAME_SOURCE_NODE_LIMIT) {
        throw new Error('This Array exceeds the Game project size limit.')
      }
    }
    return clone
  })
  const graphs = clones.flatMap(clone => clone.graphs)
  const bindings = clones.flatMap(clone => clone.copiedBindings)
  const next = editGameLevel(source, levelId, current => ({
    ...current, entities: [...current.entities, ...clones.flatMap(clone => clone.copiedEntities)],
    exits: [...current.exits, ...clones.flatMap(clone => clone.copiedExits)],
    ...(bindings.length ? { behaviors: [...(current.behaviors ?? []), ...bindings] } : {}),
  }))
  return {
    copies: clones.map(clone => clone.entities.get(entityId)!),
    source: graphs.length ? { ...next, behaviorGraphs: [...(next.behaviorGraphs ?? []), ...graphs] } : next,
  }
}

/** Duplicate an attachment subtree for the existing Explorer action. The first
 * planar preview admits one player per level, so player subtrees are rejected. */
export function duplicateGameObject(source: GameProjectSourceV1, levelId: string, entityId: string) {
  const { copies, source: next } = duplicateGameObjectAtTransforms(source, levelId, entityId, [undefined])
  return { entityId: copies[0], source: next }
}

/** Duplicate a level, its own spawns and all instance records. Internal
 * destinations are remapped. Incoming routes from other levels remain intact.
 */
export function duplicateGameLevel(source: GameProjectSourceV1, levelId: string, currentGameId?: string) {
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error('The level is no longer available.')
  const copy = cloneRecords(source, level, level.entities, true)
  const tileMaps = level.tileMaps?.map(map => ({ ...map, id: newId() }))
  let next = withGameLibraryFolder(addGameLevel(source, {
    ...level, id: copy.levelId, name: copiedName(level.name), entities: copy.copiedEntities, exits: copy.copiedExits,
    spawns: copy.copiedSpawns,
    ...(tileMaps && { tileMaps }),
    ...(level.camera2d ? { camera2d: { ...level.camera2d, id: newId(), ...(level.camera2d.follow && {
      follow: { ...level.camera2d.follow, targetId: copy.entities.get(level.camera2d.follow.targetId) ?? level.camera2d.follow.targetId },
    }) } } : {}),
    ...(level.behaviors ? { behaviors: copy.copiedBindings } : {}),
    ...(level.variants ? { variants: level.variants.map(variant => ({
      ...variant, id: newId(),
      patches: variant.patches.map(patch => ({ ...patch, entityId: copy.entities.get(patch.entityId) ?? patch.entityId })),
    })) } : {}),
  }, levelId, currentGameId), 'level', copy.levelId, source.libraryFolders?.['level/' + levelId])
  tileMaps?.forEach((map, index) => {
    next = withGameLibraryFolder(next, 'tile-map', map.id, source.libraryFolders?.[`tile-map/${level.tileMaps![index].id}`])
  })
  return { levelId: copy.levelId, source: copy.graphs.length ? { ...next, behaviorGraphs: [...(next.behaviorGraphs ?? []), ...copy.graphs] } : next }
}
