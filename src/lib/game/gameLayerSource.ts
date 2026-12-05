import { LayerIndex } from '../scene/LayerIndex'
import type { ChronoScene, Layer } from '../types'
import { isGameSourceId } from './sourceValidation'
import type { Level } from './types'

/** List authored planar visual layers in stacking order. Guides, masks,
 * audio and cameras contribute source context outside the Actor catalog. */
export function gameLayerOptions(scene: ChronoScene): readonly Layer[] {
  if (scene.composition.depth25d?.enabled) return []
  const masks = new Set(scene.layers.flatMap(layer => layer.masks?.map(mask => mask.maskLayerId) ?? []))
  return scene.layers.filter(layer => isGameSourceId(layer.id) && layer.type !== 'audio' && !layer.camera25d
    && !(layer.type === 'path' && layer.pathRole === 'motion') && !masks.has(layer.id))
}

/** Resolve one layer and its valid ancestry without a renderer or evaluated
 * pose. A missing, nonvisual or cyclic reference keeps its source location. */
export function requireGameLayerSource(source: ChronoScene, layerId: string): Layer {
  const location = `2D Motion ${source.composition.id}/${layerId}`
  const layer = gameLayerOptions(source).find(item => item.id === layerId)
  if (!layer) throw new Error(`${location}: missing or unsupported planar visual layer.`)
  const index = new LayerIndex(source.layers)
  const seen = new Set([layerId])
  for (let parentId = layer.parentId; parentId;) {
    const parent = index.get(parentId)
    if (!parent || seen.has(parentId)) throw new Error(`${location}: invalid parent chain.`)
    seen.add(parentId)
    parentId = parent.parentId
  }
  return layer
}

/** Validate resolved Actor bindings against the current or pinned source map. */
export function describeLevelLayerVisualIssues(level: Level, sources?: ReadonlyMap<string, ChronoScene>): string[] {
  return level.entities.flatMap(actor => actor.components.flatMap(component => {
    if (component.type !== 'visual2d' || !component.sourceLayerId) return []
    const source = sources?.get(component.compositionId)
    try {
      if (!source) throw new Error(`Missing 2D composition ${component.compositionId}.`)
      requireGameLayerSource(source, component.sourceLayerId)
      return []
    } catch (error) { return [`${actor.name} (${actor.id}) at ${component.id}.sourceLayerId: ${(error as Error).message}`] }
  }))
}
