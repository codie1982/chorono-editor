import { gameIKBindings } from '@/lib/game/ik/types'
import type { ChronoScene } from '@/lib/types/core'
import { resolveGameComponents } from '@/lib/game/project'
import type { GameBehaviorGraph } from '@/lib/game/behavior/types'
import type { GameParameter } from '@/lib/game/parameters/types'
import type { GameProjectSourceV1, Level } from '@/lib/game/types'

interface SocketReference {
  readonly id: string
  readonly name: string
}

interface HandComposition extends SocketReference {
  readonly layers: readonly SocketReference[]
}

export interface GameBehaviorSocketSources {
  readonly hand: readonly HandComposition[]
  readonly grip: readonly SocketReference[]
  readonly ikLevel?: Level
  readonly ikActors?: readonly (SocketReference & { readonly chains: readonly SocketReference[] })[]
  readonly ikGraphChains?: readonly SocketReference[]
  readonly parameters?: readonly GameParameter[]
}

/** Share the chain choices across the graph's editable IK nodes and captions. */
export function gameBehaviorIKChainOptions(sockets: GameBehaviorSocketSources, actorId?: string): readonly SocketReference[] {
  return (actorId ? sockets.ikActors?.find(actor => actor.id === actorId)?.chains : sockets.ikGraphChains) ?? []
}

/** Find the Player compositions and assembly members available to the open
 * graph. An Actor document shows that instance's assembly, and a library
 * document shows sources across the graph's bindings. References remain
 * portable IDs even when titles change. */
export function gameBehaviorSocketSources(source: GameProjectSourceV1, graph: GameBehaviorGraph,
  compositions?: ReadonlyMap<string, ChronoScene>, activeLevel?: Level, actorId?: string): GameBehaviorSocketSources {
  const levels = source.levels.filter(level => level.behaviors?.some(binding => binding.graphId === graph.id))
  const handLevels = activeLevel ? [activeLevel] : levels.length ? levels : source.levels
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition] as const))
  const handIds = new Set<string>()
  for (const level of handLevels) for (const entity of level.entities) {
    const definition = entity.definitionId ? definitions.get(entity.definitionId) : undefined
    const components = resolveGameComponents(entity, definition)
    if (!components.some(component => component.type === 'player2d')) continue
    for (const component of components) if (component.type === 'visual2d') handIds.add(component.compositionId)
  }
  const hand = Array.from(handIds).flatMap(id => {
    const composition = compositions?.get(id)
    return composition ? [{
      id, name: composition.composition.id,
      layers: composition.layers.map(layer => ({ id: layer.id, name: layer.name })),
    }] : []
  })

  const grip = new Map<string, SocketReference>()
  const gripLevels = activeLevel ? [activeLevel] : levels
  for (const level of gripLevels) {
    for (const binding of level.behaviors ?? []) {
      if (binding.graphId !== graph.id || (actorId && binding.entityId !== actorId)) continue
      const entity = level.entities.find(item => item.id === binding.entityId)
      const definition = entity?.definitionId ? definitions.get(entity.definitionId) : undefined
      for (const member of definition?.assembly?.members ?? []) {
        grip.set(member.id, { id: member.id, name: actorId ? member.name : `${definition!.name} / ${member.name}` })
      }
    }
  }
  const ikLevel = activeLevel ?? (levels.length === 1 ? levels[0] : undefined)
  /** Enumerate configured source identities and display their current layer names. */
  const withIK = (entity: Level['entities'][number]) => {
    const components = resolveGameComponents(entity, entity.definitionId ? definitions.get(entity.definitionId) : undefined)
    const ik = components.find(component => component.type === 'ikController2d')
    return { id: entity.id, name: entity.name, chains: gameIKBindings(ik).map(({ chain, compositionId }) => ({
      id: chain.upperId, name: compositions?.get(compositionId)?.layers.find(layer => layer.id === chain.upperId)?.name ?? chain.upperId,
    })) }
  }
  const ikActors = ikLevel?.entities.map(withIK).filter(entity => entity.chains.length)
  const boundIK = (ikLevel ? [ikLevel] : levels).flatMap(level => level.entities.filter(entity => actorId
    ? entity.id === actorId : level.behaviors?.some(binding => binding.entityId === entity.id && binding.graphId === graph.id)).map(withIK))
  const ikGraphChains = boundIK[0]?.chains.filter(chain =>
    boundIK.every(actor => actor.chains.some(other => other.id === chain.id)))
  const owners = (activeLevel ? [activeLevel] : levels).flatMap(level => level.entities.filter(entity => actorId
    ? entity.id === actorId : level.behaviors?.some(binding => binding.graphId === graph.id && binding.entityId === entity.id)))
  const available = owners.map(owner => definitions.get(owner.definitionId ?? '')?.parameters?.fields ?? [])
  const parameters = available.length ? available[0].filter(field => available.every(list => list.some(item => item.id === field.id)))
    : source.definitions.flatMap(definition => definition.parameters?.fields ?? [])
  return { hand, grip: Array.from(grip.values()), ikLevel, ikActors, ikGraphChains, parameters }
}
