import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { makeSurfaceMaskAsset, assertSurfaceMaskBinding, surfaceMaskGeometryKey } from './codec'
import { surfaceMaskSourceKey } from './bake'
import type { SurfaceMaskClip, SurfaceMaskLook } from './types'

/** Atomically publish the asset and receiver binding as one undoable source
 * operation. Changing the generation preserves another mesh's shared clip. */
export function makeApplySurfaceMaskCommand(scene: ChronoScene, layerId: string, assetId: string, clip: SurfaceMaskClip, look: SurfaceMaskLook): EditorCommand {
  const layer = scene.layers.find(l => l.id === layerId)
  if (!layer?.mesh2d || layer.instanceOf || surfaceMaskGeometryKey(layer.mesh2d.geometry) !== clip.geometryKey ||
      surfaceMaskSourceKey(scene, { layerId, recipe: clip.recipe }) !== clip.sourceKey) {
    throw new Error('Surface mask preview is stale. Prepare a new bake.')
  }
  assertLayerAncestors(scene, layer, { editable: true })
  const asset = makeSurfaceMaskAsset(assetId, layer.name + ' · Surface Mask', clip)
  const binding = { version: 1 as const, enabled: true, recipe: clip.recipe, look, assetId }
  assertSurfaceMaskBinding(layer, binding)
  if (look.textureAssetId && !scene.assets.some(a => a.id === look.textureAssetId && a.type === 'image'))
    throw new Error('The selected effect texture is unavailable.')
  const old = layer.surfaceMask2d?.assetId
  const removeOld = old && !scene.layers.some(item => item.id !== layerId && item.surfaceMask2d?.assetId === old)
  return {
    label: 'Apply Surface Mask Bake',
    execute: current => {
      if (current.assets.some(a => a.id === asset.id) || surfaceMaskSourceKey(current, { layerId, recipe: clip.recipe }) !== clip.sourceKey)
        throw new Error('Surface mask changed before Apply.')
      return { ...current, layers: current.layers.map(item => item.id === layerId ? { ...item, surfaceMask2d: binding } : item),
        assets: [...(removeOld ? current.assets.filter(a => a.id !== old) : current.assets), asset] }
    },
    undo: current => ({ ...current, assets: scene.assets, layers: current.layers.map(item => item.id === layerId ? layer : item) }),
  }
}
