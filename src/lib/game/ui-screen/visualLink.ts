import type { EntityDefinition, GameVisual2D } from '../types'
import type { GameUiScreenElement } from './types'

/** A linked screen asset is either the whole composition or one planar subtree. */
export interface GameUiScreenVisualLink {
  readonly compositionId: string
  readonly layerId?: string
}

/** Read reusable artwork from a Game library definition. World behavior and
 * other component roles have no effect when this asset is used as screen art. */
export function gameUiScreenVisualDefinition(definition: EntityDefinition): GameVisual2D | undefined {
  const visuals = definition.components.filter(component => component.type === 'visual2d')
  const visual = visuals[0]
  return visuals.length === 1 && !visual.sprite && !visual.model && !visual.emitterLayerId ? visual : undefined
}

/** Resolve the pinned definition without changing the screen's authored
 * identity or interaction. Missing or incompatible definitions remain editable
 * and are reported by the caller at the affected UI Screen element. */
export function resolveGameUiScreenVisualLink(element: GameUiScreenElement,
  definitions: readonly EntityDefinition[] = []): GameUiScreenVisualLink | undefined {
  if (element.kind === 'composition') return { compositionId: element.compositionId }
  if (element.kind !== 'button' || element.visualDefinitionId === undefined) return
  const definition = definitions.find(item => item.id === element.visualDefinitionId)
  if (!definition) throw new Error(`Game artwork ${element.visualDefinitionId} is missing.`)
  const visual = gameUiScreenVisualDefinition(definition)
  if (!visual) throw new Error(`Game artwork ${definition.name} (${definition.id}) must link to a 2D Motion layer or composition.`)
  return { compositionId: visual.compositionId, ...(visual.sourceLayerId && { layerId: visual.sourceLayerId }) }
}
