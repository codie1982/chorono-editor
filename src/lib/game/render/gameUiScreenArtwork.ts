import type { PathBounds } from '../../geometry/computePathBounds'
import type { ChronoScene } from '../../types'
import type { EntityDefinition } from '../types'
import { resolveGameUiScreenVisualLink, type GameUiScreenElement } from '../ui-screen'
import { prepareGameLayerArtwork } from './gameLayerVisual'

/** Resolve one button or composition into its retained drawing revision.
 * Solo isolates a linked subtree while its frame-zero source bounds define
 * the button artwork crop. Coordinates are source canvas pixels, y down.
 * An unlinked element has no artwork and a broken link reports an error. */
export function resolveGameUiScreenArtwork(element: GameUiScreenElement, sources: ReadonlyMap<string, ChronoScene>,
  definitions?: readonly EntityDefinition[]): { scene: ChronoScene; crop?: Readonly<PathBounds> } | undefined {
  const link = resolveGameUiScreenVisualLink(element, definitions)
  if (!link) return
  const source = sources.get(link.compositionId)
  if (!source) throw new Error(`Missing 2D composition ${link.compositionId}.`)
  if (!link.layerId) return { scene: source }
  const { scene, centerX, centerY, width, height } = prepareGameLayerArtwork(source, link.layerId)
  return { scene, crop: { x: centerX - width / 2, y: centerY - height / 2, width, height } }
}
