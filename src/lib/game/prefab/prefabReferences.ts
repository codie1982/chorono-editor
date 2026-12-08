import { boundGameActorLiteral, boundGameParameterId } from '../behavior/compiler'
import { isGameBehaviorIKRead, type GameBehaviorBinding, type GameBehaviorGraph } from '../behavior/types'
import { copyGameIKTarget, remapGameIKOperation } from '../ik/ikTargets'
import { gameIKBindingFields, gameIKBindings } from '../ik/types'
import type { EntityDefinition, GameComponent, Level, SceneEntity } from '../types'

type ActorRecords = {
  readonly entities: readonly SceneEntity[]
  readonly behaviors?: readonly GameBehaviorBinding[]
  readonly definitions: readonly EntityDefinition[]
  readonly graphs?: readonly GameBehaviorGraph[]
}

type ActorRecordRemap = {
  readonly actorIds: ReadonlyMap<string, string>
  readonly exitIds?: ReadonlyMap<string, string>
  readonly allocateComponentId?: (component: GameComponent, actor: SceneEntity) => string
  readonly graphCopy: (graph: GameBehaviorGraph) => Pick<GameBehaviorGraph, 'id' | 'name'>
  readonly keepGraphCopy?: (sourceGraphId: string) => boolean
}

/** Copy a component, rewriting its typed Level Actor references only. Rig
 * chain, composition, layer and assembly member IDs belong to the source. */
export function remapGameComponentReferences(component: GameComponent, actorIds: ReadonlyMap<string, string>,
  id = component.id): GameComponent {
  const copy = { ...structuredClone(component), id }
  if (copy.type !== 'ikController2d') return copy
  return { id, type: copy.type, ...gameIKBindingFields(gameIKBindings(copy).map(binding => ({
    ...binding, target: copyGameIKTarget(binding.target, actorIds),
  }))) }
}

/** Copy an Actor into a detached record using the caller's identity map.
 * Owner-local links follow known IDs. References outside the selection keep
 * their original IDs. A shared IK component is made local only when its
 * concrete Actor target would otherwise remain pinned to the old subtree.
 * The caller owns root poses and new component IDs. */
export function remapGameActorReferences(actor: SceneEntity, definition: EntityDefinition | undefined,
  actorIds: ReadonlyMap<string, string>, allocateComponentId?: ActorRecordRemap['allocateComponentId']): SceneEntity {
  const actorFields = new Set(definition?.parameters?.fields.filter(field => field.type === 'actor').map(field => field.id))
  const assemblyRoot = actor.assemblyMember && actorIds.get(actor.assemblyMember.rootId)
  if (actor.assemblyMember && !assemblyRoot) throw new Error('Copy the complete assembly from its root.')
  const inherited = actor.components.some(component => component.type === 'ikController2d') ? undefined
    : definition?.components.find(component => component.type === 'ikController2d' && gameIKBindings(component).some(({ target }) => {
      const changed = (id: string) => (actorIds.get(id) ?? id) !== id
      if (target.kind === 'world') return false
      if (target.kind === 'actor') return changed(target.actorId)
      if (target.kind === 'attachment') return changed(target.actorId) || changed(target.pointId)
      return changed(target.rootId)
    }))
  const components = inherited ? [...actor.components, inherited] : actor.components
  return {
    ...actor, id: actorIds.get(actor.id) ?? actor.id,
    ...(actor.parentId && { parentId: actorIds.get(actor.parentId) ?? actor.parentId }),
    ...(actor.assemblyMember && assemblyRoot && { assemblyMember: { ...actor.assemblyMember, rootId: assemblyRoot } }),
    transform: { ...actor.transform },
    ...(actor.parameterInputs && { parameterInputs: actor.parameterInputs.map(input => {
      if (input.kind === 'source') return { ...input, source: { ...input.source, actorId: actorIds.get(input.source.actorId) ?? input.source.actorId } }
      const value = typeof input.value === 'string' && actorFields.has(input.id) ? actorIds.get(input.value) ?? input.value : input.value
      return { ...input, value }
    }) }),
    components: components.map(component => remapGameComponentReferences(component, actorIds, allocateComponentId?.(component, actor))),
  }
}

/** Remap an owned exit and, when copying a Level with its own spawn, accept
 * the explicitly remapped destination. Other destinations stay external. */
export function remapGameActorExit(exit: Level['exits'][number], actorIds: ReadonlyMap<string, string>,
  exitIds: ReadonlyMap<string, string>, destination?: Pick<Level['exits'][number], 'levelId' | 'spawnId'>): Level['exits'][number] {
  return { ...exit, id: exitIds.get(exit.id) ?? exit.id, entityId: actorIds.get(exit.entityId) ?? exit.entityId, ...destination }
}

/** Only a typed Actor literal changes its destination. The original graph and
 * TypeScript text keep their literal, while each placement resolves its own ID. */
function remapActorLiterals(binding: GameBehaviorBinding, graph: GameBehaviorGraph | undefined,
  definition: EntityDefinition | undefined, actorIds: ReadonlyMap<string, string>): GameBehaviorBinding['parameterActorRemaps'] {
  const actorFields = new Set(definition?.parameters?.fields.filter(field => field.type === 'actor').map(field => field.id))
  if (!graph || !actorFields.size) return undefined
  const nodes = [...graph.nodes.filter(node => node.type === 'setParameter'),
    ...(graph.dataNodes ?? []).filter(node => node.type === 'readParameter')]
  const remaps = new Map<string, string>()
  for (const node of nodes) {
    if (typeof node.value !== 'string' || !actorFields.has(boundGameParameterId(binding, node.parameterId))) continue
    const current = boundGameActorLiteral(binding, node.value)
    const actorId = actorIds.get(current) ?? current
    if (actorId !== node.value) remaps.set(node.value, actorId)
  }
  return remaps.size ? Array.from(remaps, ([id, actorId]) => ({ id, actorId })) : undefined
}

/** Copy the Actors and their bindings as a batch. A graph with concrete
 * remapped operands gets one copy for that batch. Graphs with relative or
 * external operands stay shared unless the caller retains an earlier copy. */
export function remapGameActorRecords(records: ActorRecords, remap: ActorRecordRemap) {
  const { actorIds, exitIds } = remap
  const definitions = new Map(records.definitions.map(item => [item.id, item]))
  const sources = new Map(records.graphs?.map(item => [item.id, item]))
  const actors = new Map(records.entities.map(item => [item.id, item]))
  const graphIds = new Map<string, string>()
  const graphs: GameBehaviorGraph[] = []

  /** Graph operands which remain external retain their existing identity. */
  const graphIdFor = (id: string) => {
    const cached = graphIds.get(id)
    if (cached) return cached
    const graph = sources.get(id)
    if (!graph) return id
    const nodes = graph.nodes.map(node => {
      if (node.type === 'branchSwitch' && node.switchId) {
        const switchId = actorIds.get(node.switchId)
        return switchId && switchId !== node.switchId ? { ...node, switchId } : node
      }
      if (node.type === 'requestLevel' && node.exitId) {
        const exitId = exitIds?.get(node.exitId)
        return exitId && exitId !== node.exitId ? { ...node, exitId } : node
      }
      return remapGameIKOperation(node, actorIds)
    })
    const dataNodes = graph.dataNodes?.map(node => {
      if (!isGameBehaviorIKRead(node) || !node.actorId) return node
      const actorId = actorIds.get(node.actorId)
      return actorId && actorId !== node.actorId ? { ...node, actorId } : node
    })
    const changed = nodes.some((node, i) => node !== graph.nodes[i]) || dataNodes?.some((node, i) => node !== graph.dataNodes?.[i])
    if (!changed && !remap.keepGraphCopy?.(id)) {
      graphIds.set(id, id)
      return id
    }
    const identity = remap.graphCopy(graph)
    const copy = graph.version === 2 ? { ...graph, ...identity, nodes, dataNodes: dataNodes! } : { ...graph, ...identity, nodes }
    graphs.push(copy)
    graphIds.set(id, copy.id)
    return copy.id
  }

  const behaviors = records.behaviors?.filter(binding => actors.has(binding.entityId)).map(binding => {
    const { parameterActorRemaps: _oldRemaps, ...fields } = binding
    const definition = definitions.get(actors.get(binding.entityId)?.definitionId ?? '')
    const parameterActorRemaps = remapActorLiterals(binding, sources.get(binding.graphId), definition, actorIds)
    return {
      ...fields, entityId: actorIds.get(binding.entityId) ?? binding.entityId, graphId: graphIdFor(binding.graphId),
      ...(parameterActorRemaps && { parameterActorRemaps }),
      ...(binding.switchId && { switchId: actorIds.get(binding.switchId) ?? binding.switchId }),
      ...(binding.exitId && { exitId: exitIds?.get(binding.exitId) ?? binding.exitId }),
    }
  }) ?? []
  return { entities: records.entities.map(actor => remapGameActorReferences(actor, definitions.get(actor.definitionId ?? ''),
    actorIds, remap.allocateComponentId)), behaviors, graphs, graphIds }
}
