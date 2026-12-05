import { gameIKBindingFields, gameIKBindings } from '@/lib/game/ik/types'
import { copyGameIKTarget, remapGameIKOperation } from '@/lib/game/ik/ikTargets'
import type { GameBehaviorBinding, GameBehaviorGraph } from '@/lib/game/behavior'
import { isGameBehaviorIKRead } from '@/lib/game/behavior/types'
import { boundGameActorLiteral, boundGameParameterId } from '@/lib/game/behavior/compiler'
import { measureJson } from '@/lib/format/json'
import { withGameLibraryFolder } from '@/lib/game/libraryFolders'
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
      return remapGameIKOperation(node, entities)
    })
    const dataNodes = graph.dataNodes?.map(node => {
      if (!isGameBehaviorIKRead(node) || !node.actorId) return node
      const actorId = entities.get(node.actorId)
      return actorId ? { ...node, actorId } : node
    })
    const remapped = nodes.some((node, index) => node !== graph.nodes[index])
      || dataNodes?.some((node, index) => node !== graph.dataNodes?.[index])
    if (!remapped) return id
    const copy = graph.version === 2
      ? { ...graph, id: newId(), name: copiedName(graph.name), nodes, dataNodes: dataNodes! }
      : { ...graph, id: newId(), name: copiedName(graph.name), nodes }
    remappedGraphs.set(id, copy.id)
    graphs.push(copy)
    return copy.id
  }

  /** Keep the original graph/code text. Only the bound Actor literals move
   * to a copied target, including when this placement is itself a copy. */
  const remapActorLiterals = (binding: GameBehaviorBinding) => {
    const graph = source.behaviorGraphs?.find(item => item.id === binding.graphId)
    const actor = selected.find(item => item.id === binding.entityId)
    const fields = source.definitions.find(item => item.id === actor?.definitionId)?.parameters?.fields
    const actorFields = new Set(fields?.filter(field => field.type === 'actor').map(field => field.id))
    if (!graph || !actorFields.size) return undefined
    const nodes = [...graph.nodes.filter(node => node.type === 'setParameter'),
      ...(graph.dataNodes ?? []).filter(node => node.type === 'readParameter')]
    const remaps = new Map<string, string>()
    for (const node of nodes) {
      if (typeof node.value !== 'string' || !actorFields.has(boundGameParameterId(binding, node.parameterId))) continue
      const current = boundGameActorLiteral(binding, node.value)
      const actorId = entities.get(current) ?? current
      if (actorId !== node.value) remaps.set(node.value, actorId)
    }
    return remaps.size ? Array.from(remaps, ([id, actorId]) => ({ id, actorId })) : undefined
  }
  const copiedBindings: GameBehaviorBinding[] = (level.behaviors ?? []).filter(item => entities.has(item.entityId)).map(binding => {
    const { parameterActorRemaps: _oldRemaps, ...fields } = binding
    const parameterActorRemaps = remapActorLiterals(binding)
    return {
      ...fields,
      entityId: entities.get(binding.entityId)!,
      graphId: graphIdFor(binding.graphId),
      ...(parameterActorRemaps && { parameterActorRemaps }),
      ...(binding.switchId ? { switchId: entities.get(binding.switchId) ?? binding.switchId } : {}),
      ...(binding.exitId ? { exitId: exits.get(binding.exitId) ?? binding.exitId } : {}),
    }
  })
  return {
    levelId, entities, graphs,
    copiedEntities: selected.map(entity => {
      const root = !duplicateLevel && !entities.has(entity.parentId ?? '')
      const transform = root ? rootTransform ?? { ...entity.transform, x: entity.transform.x + 24, y: entity.transform.y + 24 }
        : entity.transform
      const assemblyRoot = entity.assemblyMember && entities.get(entity.assemblyMember.rootId)
      if (entity.assemblyMember && !assemblyRoot) throw new Error('Copy the complete assembly from its root.')
      const parameters = source.definitions.find(item => item.id === entity.definitionId)?.parameters?.fields
      return {
        ...entity,
        id: entities.get(entity.id)!,
        name: root ? copiedName(entity.name) : entity.name,
        ...(entity.parentId ? { parentId: entities.get(entity.parentId) ?? entity.parentId } : {}),
        ...(entity.assemblyMember && assemblyRoot && { assemblyMember: {
          ...entity.assemblyMember, rootId: assemblyRoot,
        } }),
        transform: { ...transform },
        ...(entity.parameterInputs && { parameterInputs: entity.parameterInputs.map(input => {
          if (input.kind === 'source') return { ...input, source: { ...input.source, actorId: entities.get(input.source.actorId) ?? input.source.actorId } }
          if (typeof input.value === 'string' && parameters?.some(field => field.id === input.id && field.type === 'actor')) {
            return { ...input, value: entities.get(input.value) ?? input.value }
          }
          return { ...input }
        }) }),
        components: entity.components.map(component => {
          const copy = { ...structuredClone(component), id: newId() }
          if (copy.type !== 'ikController2d') return copy
          return { id: copy.id, type: copy.type, ...gameIKBindingFields(gameIKBindings(copy).map(binding => ({
            ...binding, target: copyGameIKTarget(binding.target, entities),
          }))) }
        }),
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
  const next = withGameLibraryFolder(addGameLevel(source, {
    ...level, id: copy.levelId, name: copiedName(level.name), entities: copy.copiedEntities, exits: copy.copiedExits,
    spawns: copy.copiedSpawns,
    ...(level.camera2d ? { camera2d: { ...level.camera2d, id: newId(), ...(level.camera2d.follow && {
      follow: { ...level.camera2d.follow, targetId: copy.entities.get(level.camera2d.follow.targetId) ?? level.camera2d.follow.targetId },
    }) } } : {}),
    ...(level.behaviors ? { behaviors: copy.copiedBindings } : {}),
    ...(level.variants ? { variants: level.variants.map(variant => ({
      ...variant, id: newId(),
      patches: variant.patches.map(patch => ({ ...patch, entityId: copy.entities.get(patch.entityId) ?? patch.entityId })),
    })) } : {}),
  }, levelId, currentGameId), 'level', copy.levelId, source.libraryFolders?.['level/' + levelId])
  return { levelId: copy.levelId, source: copy.graphs.length ? { ...next, behaviorGraphs: [...(next.behaviorGraphs ?? []), ...copy.graphs] } : next }
}
