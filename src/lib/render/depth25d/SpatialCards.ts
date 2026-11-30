import { hasSpatialMesh } from '../../mesh2d/spatial25d/validation'
import type { ChronoScene, Layer } from '../../types'
import { getLayerValue, type OverrideMap } from '../../evaluator'
import { LayerIndex } from '../../scene/LayerIndex'
import { LayerDrawVisibility } from '../visibility/LayerDrawVisibility'

export interface SpatialCard { layer: Layer; opacity: number }
/** Partition the hierarchy into raster cards. A coplanar group keeps its native
 * masks/effects/opacity isolation (descendant local Z/tilts all zero). A plain transform group may distribute cards
 * across depth. Isolation across independently tilted/depth-separated children
 * needs a spatial compositor and is explicitly refused, never flattened. */
export function spatialCards(scene: ChronoScene, overrides: OverrideMap, timeMs: number): SpatialCard[] {
  const index = new LayerIndex(scene.layers), visibility = new LayerDrawVisibility(scene.layers, timeMs, index)
  const cards: SpatialCard[] = [], active = new Set<string>()
  const separationMemo=new Map<string,boolean>(),checking=new Set<string>()
  /** Descendant pose admission is memoized, with the renderer's explicit depth
   * ceiling. Zero-offset descendants share the group's raster plane. */
  const separated = (layer: Layer): boolean => {
    if(separationMemo.has(layer.id))return separationMemo.get(layer.id)!
    if(checking.has(layer.id)||checking.size>=128)throw new Error('Spatial hierarchy is cyclic or exceeds 128 levels.')
    checking.add(layer.id)
    const result=index.childrenOf(layer.id).some(child => hasSpatialMesh(child)||['z','tiltXDeg','tiltYDeg'].some(key =>
      getLayerValue(overrides,child.id,'depth25d.'+key,child.depth25d?.[key as keyof NonNullable<Layer['depth25d']>]??0)!==0)||separated(child))
    checking.delete(layer.id);separationMemo.set(layer.id,result);return result
  }
  const visit = (layer: Layer, opacity: number) => {
    if (active.has(layer.id)||active.size>=128) throw new Error('Cyclic spatial hierarchy.')
    if (!visibility.root(layer) || layer.camera25d || layer.type === 'audio' || getLayerValue(overrides,layer.id,'opacity',layer.opacity)<=0) return
    active.add(layer.id)
    if (layer.blendMode && layer.blendMode !== 'source-over') throw new Error('Perspective cards currently require source-over blending. Use flat output for this blend mode.')
    if (layer.motionBlur?.enabled && !layer.motionBlur.baked) throw new Error('Perspective cards require baked motion blur.')
    if (layer.type === 'group' && separated(layer)) {
      if (layer.masks?.length || layer.effectsChain?.some(effect=>effect.enabled) || layer.effects?.blur||layer.surfaceInk2d?.enabled) throw new Error('A group with independent spatial children cannot also isolate masks/effects/traces. Put the effect on each card or keep children coplanar.')
      const inherited = opacity * getLayerValue(overrides, layer.id, 'opacity', layer.opacity)
      if (inherited < 1) throw new Error('Group opacity isolation across spatial children is unsupported. Set opacity on the individual cards.')
      for (const child of index.childrenOf(layer.id)) visit(child, inherited)
    } else cards.push({ layer, opacity })
    active.delete(layer.id)
  }
  for (const root of index.roots) visit(root,1)
  return cards
}
