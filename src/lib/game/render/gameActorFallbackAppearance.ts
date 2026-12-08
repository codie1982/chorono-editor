import type { GameActorFrame } from '../runtime'

/** Resolve the runtime artwork of a planar actor without a linked visual.
 * Sizes use world units. The collider and sensor already include scale, and
 * their fallback stays world-aligned apart from its clockwise door angle.
 * Empty assembly anchors and pure light sources have Scene guides. */
export function gameActorFallbackAppearance(actor: GameActorFrame) {
  const shape = actor.trigger ?? actor.collider
  if (!shape && (actor.assemblyStructure || actor.light2d)) return undefined
  return {
    width: shape?.width ?? 20,
    height: shape?.height ?? 20,
    fill: actor.isPlayer ? '#86d3ff' : actor.trigger ? '#1d6b68' : '#58799f',
    stroke: actor.isPlayer ? '#d7f4ff' : '#91aecd',
    rotation: actor.doorAngleDegrees ?? 0,
  }
}
