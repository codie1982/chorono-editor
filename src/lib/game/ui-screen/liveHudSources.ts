import type { ChronoScene } from '../../types'
import type { EntityDefinition } from '../types'
import type { GameLevelHud } from './hudComposition'
import { resolveGameUiScreenVisualLink } from './visualLink'

/** Source IDs used by the visible HUD, including artwork referenced by buttons. */
export function gameHudVisualIds(hud: GameLevelHud, definitions?: readonly EntityDefinition[]): readonly string[] {
  if (hud.legacy?.compositionId) return [hud.legacy.compositionId]
  return Array.from(new Set(hud.screen?.elements.flatMap(element => {
    if (!element.visible) return []
    const link = resolveGameUiScreenVisualLink(element, definitions)
    return link ? [link.compositionId] : []
  })))
}

/** Overlay newer Motion documents only for this HUD. The caller validates the
 * candidate before adoption. Deleted documents leave the previous set intact. */
export function stageGameHudSources(pinned: ReadonlyMap<string, ChronoScene>, motionIds: readonly string[],
  current: ReadonlyMap<string, ChronoScene>): ReadonlyMap<string, ChronoScene> {
  let next: Map<string, ChronoScene> | undefined
  for (const id of motionIds) {
    const scene = current.get(id)
    if (!scene) throw new Error(`HUD source ${id} is missing. The previous HUD revision is still active.`)
    if (scene === pinned.get(id)) continue
    next ??= new Map(pinned)
    next.set(id, scene)
  }
  return next ?? pinned
}
