import type { ChronoScene } from '../../types'
import type { Model3DData } from '../../model3d/types'
import type { EditorCommand } from '../commands-keyframe'
import { validateModel } from '../../model3d/source/modelDefaults'
import { assertModelContentPatch } from '../../model3d/animation/modelClipOwnership'

/** Prepare one native model edit for UI/MCP. Validate the complete model and
 * clip ownership before publishing. Exact layer-reference CAS prevents stale
 * execution; unrelated layers remain current. Identity changes create no Undo. */
export function makeModel3DContentCommand(scene: ChronoScene, layerId: string, label: string,
  change: (data: Model3DData) => Model3DData): EditorCommand | null {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer?.model3d || layer.type !== 'model3d' || layer.instanceOf || layer.locked) throw new Error('Select an unlocked source Model3D layer.')
  const model3d = change(layer.model3d)
  if (model3d === layer.model3d) return null
  validateModel(model3d)
  const next = { ...layer, model3d }
  assertModelContentPatch(layer, next, layerId)
  return { label, execute(current) {
    if (current.layers.find(item => item.id === layerId) !== layer) throw new Error('The model source changed. Read the scene again.')
    return { ...current, layers: current.layers.map(item => item.id === layerId ? next : item) }
  }, undo: current => ({ ...current, layers: current.layers.map(item => item.id === layerId ? layer : item) }) }
}
