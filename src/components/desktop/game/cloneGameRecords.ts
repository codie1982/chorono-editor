import type { GameBehaviorBinding, GameBehaviorGraph } from '@/lib/game/behavior'
import { withGameLibraryFolder } from '@/lib/game/libraryFolders'
import { resolveLevelEntities } from '@/lib/game/project'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { addGameLevel, editGameLevel } from './gameAuthoring'

const newId = () => crypto.randomUUID()

/** Select an authored object and its attachment subtree in source order. The
 * iterative closure also tolerates a cycle while displaying diagnostics.
 */
export function gameEntitySubtree(level: Level, rootId: string): readonly SceneEntity[] {
  const byParent = new Map<string, SceneEntity[]>()
  for (const entity of level.entities) {
    if (!entity.parentId) continue
    const children = byParent.get(entity.parentId) ?? []
    children.push(entity)
    byParent.set(entity.parentId, children)
  }
  const pending = [rootId], collected = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (collected.has(id)) continue
    collected.add(id)
    for (const child of byParent.get(id) ?? []) pending.push(child.id)
  }
  return level.entities.filter(entity => collected.has(entity.id))
}

/** Clone a selected subtree or a full level. IDs for owned entities, exits
 * and spawns are allocated before wiring references. A graph with direct
 * references to remapped scene IDs is duplicated once for this clone.
 */
function cloneRecords(source: GameProjectSourceV1, level: Level, selected: readonly SceneEntity[], duplicateLevel: boolean) {
  const entities = new Map(selected.map(entity => [entity.id, newId()] as const))
  const exits = new Map(level.exits.filter(exit => entities.has(exit.entityId)).map(exit => [exit.id, newId()] as const))
  const spawns = new Map((duplicateLevel ? level.spawns : []).map(spawn => [spawn.id, newId()] as const))
  const levelId = duplicateLevel ? newId() : level.id
  const graphs: GameBehaviorGraph[] = []
  const remappedGraphs = new Map<string, string>()

  /** Reuse externally authored graphs when their nodes use per-instance bindings. */
  const graphIdFor = (id: string) => {
    const cached = remappedGraphs.get(id)
    if (cached) return cached
    const graph = source.behaviorGraphs?.find(entry => entry.id === id)
    if (!graph) return id
    const nodes = graph.nodes.map(node => {
      if (node.type === 'branchSwitch' && node.switchId && entities.has(node.switchId)) return { ...node, switchId: entities.get(node.switchId)! }
      if (node.type === 'requestLevel' && node.exitId && exits.has(node.exitId)) return { ...node, exitId: exits.get(node.exitId)! }
      return node
    })
    const remapped = nodes.some((node, index) => node !== graph.nodes[index])
    if (!remapped) return id
    const copy = { ...graph, id: newId(), name: copiedName(graph.name), nodes }
    remappedGraphs.set(id, copy.id)
    graphs.push(copy)
    return copy.id
  }

  const copiedBindings: GameBehaviorBinding[] = (level.behaviors ?? []).filter(item => entities.has(item.entityId)).map(binding => ({
    ...binding,
    entityId: entities.get(binding.entityId)!,
    graphId: graphIdFor(binding.graphId),
    ...(binding.switchId ? { switchId: entities.get(binding.switchId) ?? binding.switchId } : {}),
    ...(binding.exitId ? { exitId: exits.get(binding.exitId) ?? binding.exitId } : {}),
  }))
  return {
    levelId, entities, graphs,
    copiedEntities: selected.map(entity => {
      const root = !duplicateLevel && !entities.has(entity.parentId ?? '')
      return {
        ...entity,
        id: entities.get(entity.id)!,
        name: root ? copiedName(entity.name) : entity.name,
        ...(entity.parentId ? { parentId: entities.get(entity.parentId) ?? entity.parentId } : {}),
        transform: root ? { ...entity.transform, x: entity.transform.x + 24, y: entity.transform.y + 24 } : { ...entity.transform },
        components: entity.components.map(component => ({ ...structuredClone(component), id: newId() })),
      }
    }),
    copiedExits: level.exits.filter(exit => exits.has(exit.id)).map(exit => ({
      ...exit, id: exits.get(exit.id)!, entityId: entities.get(exit.entityId)!,
      ...(duplicateLevel && exit.levelId === level.id ? { levelId, spawnId: spawns.get(exit.spawnId) ?? exit.spawnId } : {}),
    })),
    copiedSpawns: level.spawns.filter(spawn => spawns.has(spawn.id)).map(spawn => ({ ...spawn, id: spawns.get(spawn.id)! })),
    copiedBindings,
  }
}

/** Copy labels while preserving the editable name bound. */
function copiedName(name: string): string { return name.slice(0, 75) + ' copy' }

/** Duplicate an attachment subtree with independent source IDs. The first
 * planar preview admits one player per level, so reject copied player subtrees.
 */
export function duplicateGameObject(source: GameProjectSourceV1, levelId: string, entityId: string) {
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error('The level is no longer available.')
  const selected = gameEntitySubtree(level, entityId)
  if (!selected.length) throw new Error('The object is no longer available.')
  const chosenIds = new Set(selected.map(entity => entity.id))
  if (resolveLevelEntities(source, level).entities.some(entity =>
    chosenIds.has(entity.id) && entity.components.some(component => component.type === 'player2d'))) {
    throw new Error('A level can contain one player. Duplicate the level to copy its player.')
  }
  const { entities, graphs, copiedEntities, copiedExits, copiedBindings } = cloneRecords(source, level, selected, false)
  const next = editGameLevel(source, levelId, current => ({
    ...current, entities: [...current.entities, ...copiedEntities], exits: [...current.exits, ...copiedExits],
    ...(copiedBindings.length ? { behaviors: [...(current.behaviors ?? []), ...copiedBindings] } : {}),
  }))
  return { entityId: entities.get(entityId)!, source: graphs.length ? { ...next, behaviorGraphs: [...(next.behaviorGraphs ?? []), ...graphs] } : next }
}

/** Duplicate a level, its own spawns and all instance records. Internal
 * destinations are remapped. Incoming routes from other levels remain intact.
 */
export function duplicateGameLevel(source: GameProjectSourceV1, levelId: string) {
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error('The level is no longer available.')
  const copy = cloneRecords(source, level, level.entities, true)
  const next = withGameLibraryFolder(addGameLevel(source, {
    ...level, id: copy.levelId, name: copiedName(level.name), entities: copy.copiedEntities, exits: copy.copiedExits,
    spawns: copy.copiedSpawns,
    ...(level.behaviors ? { behaviors: copy.copiedBindings } : {}),
    ...(level.variants ? { variants: level.variants.map(variant => ({
      ...variant, id: newId(),
      patches: variant.patches.map(patch => ({ ...patch, entityId: copy.entities.get(patch.entityId) ?? patch.entityId })),
    })) } : {}),
  }, levelId), 'level', copy.levelId, source.libraryFolders?.['level/' + levelId])
  return { levelId: copy.levelId, source: copy.graphs.length ? { ...next, behaviorGraphs: [...(next.behaviorGraphs ?? []), ...copy.graphs] } : next }
}
