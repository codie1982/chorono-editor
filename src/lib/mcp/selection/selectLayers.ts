import { createLayerSelection, sameLayerSelection, type LayerSelection } from '../../selection/layerSelection'
import type { ChronoScene } from '../../types'
import { extra } from '../tools/extraTool'
import { captureSceneSelection } from './SceneSelection'

export const SELECT_LAYERS = 'select_layers'
export const selectLayersTool = extra(SELECT_LAYERS,
  'Replace the active 2D editor layer selection with explicit existing layer IDs, or pass [] to clear it. Use documentEpoch from get_scene to bind this operation to the current document. Returns changed, selected, revision and documentEpoch. A selection is UI-only and creates no source revision or undo step. Requires a connected authenticated client and an active 2D workspace.', {
    documentEpoch: { type: 'string', minLength: 1, maxLength: 64, description: 'Active document identity from get_scene.' },
    layerIds: { type: 'array', maxItems: 1000, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 256 },
      description: 'Ordered layer IDs from get_scene. Empty clears; the first is the default primary.' },
    primaryLayerId: { type: 'string', minLength: 1, maxLength: 256, description: 'Optional primary ID. Must be included in layerIds.' },
  }, ['documentEpoch', 'layerIds'])

/** Validate the full selection before calling the editor. Unknown IDs and an
 * unrelated primary reject atomically. Identical primary and membership are a
 * no-op even across retries. The returned IDs belong to the MCP reply only. */
export function selectSceneLayers(scene: ChronoScene, current: LayerSelection, ids: readonly string[],
  primaryId: string | undefined, apply: (selection: LayerSelection) => void) {
  const existing = new Set(scene.layers.map(layer => layer.id))
  if (ids.some(id => !existing.has(id))) throw new Error('Selection requires existing layer IDs from get_scene.')
  const next = createLayerSelection(ids, primaryId)
  if (primaryId !== undefined && !next.selectedIds.has(primaryId)) throw new Error('The primary layer must be in layerIds.')
  const changed = !sameLayerSelection(current, next)
  if (changed) apply(next)
  return { changed, selected: captureSceneSelection(scene, changed ? next : current) }
}
