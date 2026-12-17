import { imageDocumentAssetIds } from './imageDocument/validation'
import { modelTextureAssetIds } from '../model3d/texture/modelTextureSets'
import { layerPaintStyles } from '../paint/paintSource'
// ── AssetIndex ────────────────────────────────────────────────────────────────
//
// Maintains a reverse index: assetId → layerIds
// Rebuilt from scene on demand, or incrementally updated.
//
// Used by AssetRegistry and AssetDiscovery to efficiently answer:
//   - "Which layers reference this asset?"
//   - "Is this asset an orphan?"

import { modifierAssetIds } from '../modifiers/assetReferences'
import { modelAssetIds } from '../model3d/content/modelContent'
import { modelParticlePlaybackAssetIds } from '../model3d/simulation/modelSimulation'
import type { Composition, Layer }  from '../types/core'
import type { Asset }  from './types'
import type { AssetUsage } from './types'

/** Mutable reverse source-reference index; no media handles are retained.
 * Layer IDs and the optional composition paint reference are distinct owners.
 * Inactive image paint still counts so orphan cleanup cannot delete a source
 * that switching back to Image will reuse. Call build after composition edits. */
export class AssetIndex {
  /** assetId → set of layerIds */
  private index = new Map<string, Set<string>>()
  private backgroundId?: string
  private readonly documentOwners = new Map<string, Set<string>>()

  /**
   * Rebuild source references, including optional active/inactive background paint.
   */
  build(layers: Layer[], composition?: Composition, assets: readonly Asset[] = []): void {
    this.index.clear()
    this.documentOwners.clear()
    for (const asset of assets) if (asset.editableImage) {
      for (const id of imageDocumentAssetIds(asset.editableImage)) {
        const owners = this.documentOwners.get(id) ?? new Set<string>()
        owners.add(asset.id)
        this.documentOwners.set(id, owners)
      }
    }
    this.backgroundId = composition?.backgroundFill?.image?.assetId
    for (const layer of layers) {
      const assetIds = this.extractAssetIds(layer)
      for (const assetId of assetIds) {
        if (!this.index.has(assetId)) this.index.set(assetId, new Set())
        this.index.get(assetId)!.add(layer.id)
      }
    }
  }

  /**
   * Add or update a single layer's asset references.
   */
  addLayer(layer: Layer): void {
    const assetIds = this.extractAssetIds(layer)
    for (const assetId of assetIds) {
      if (!this.index.has(assetId)) this.index.set(assetId, new Set())
      this.index.get(assetId)!.add(layer.id)
    }
  }

  /**
   * Remove a layer's references from the index.
   */
  removeLayer(layer: Layer): void {
    const assetIds = this.extractAssetIds(layer)
    for (const assetId of assetIds) {
      const set = this.index.get(assetId)
      if (set) {
        set.delete(layer.id)
        if (set.size === 0) this.index.delete(assetId)
      }
    }
  }

  /**
   * Get all layer IDs that reference this asset.
   */
  getLayerIds(assetId: string): string[] {
    return Array.from(this.index.get(assetId) ?? [])
  }

  /** The editable documents which borrow this image as their paint source. */
  getSourceDocumentOwners(assetId: string): string[] {
    return Array.from(this.documentOwners.get(assetId) ?? [])
  }

  /** Count layers, background paint and editable image dependencies. */
  getRefCount(assetId: string): number {
    return (this.index.get(assetId)?.size ?? 0) + Number(this.hasCompositionReference(assetId)) + (this.documentOwners.get(assetId)?.size ?? 0)
  }

  /**
   * Returns true if neither layers nor the composition reference this asset.
   */
  isOrphan(assetId: string): boolean {
    return this.getRefCount(assetId) === 0
  }

  /**
   * Get all orphan asset IDs given the full asset list.
   */
  getOrphanIds(assets: Asset[]): string[] {
    return assets
      .filter(a => this.isOrphan(a.id))
      .map(a => a.id)
  }

  /**
   * Get usage data for a specific asset.
   */
  getUsage(assetId: string): AssetUsage {
    const layerIds = this.getLayerIds(assetId)
    return {
      assetId,
      layerIds,
      refCount: this.getRefCount(assetId),
    }
  }

  /**
   * Get usage map for all assets.
   */
  getAllUsage(assets: Asset[]): Record<string, AssetUsage> {
    const result: Record<string, AssetUsage> = {}
    for (const asset of assets) {
      result[asset.id] = this.getUsage(asset.id)
    }
    return result
  }

  /** Snapshot all referenced IDs, including unresolved sources and inactive paint. */
  referencedIds(): Set<string> {
    const ids = new Set(this.index.keys())
    this.documentOwners.forEach((_, id) => ids.add(id))
    if (this.backgroundId) ids.add(this.backgroundId)
    return ids
  }

  /** Background ownership is distinct from layer IDs, including inactive paint. */
  hasCompositionReference(assetId: string): boolean { return this.backgroundId === assetId }

  /** Clear the index */
  clear(): void {
    this.index.clear(); this.documentOwners.clear(); this.backgroundId = undefined
  }

  // ── Private ────────────────────────────────────────────────────────────────

  private extractAssetIds(layer: Layer): string[] {
    const ids: string[] = []
    ids.push(...modelAssetIds(layer.model3d), ...modelTextureAssetIds(layer.model3d), ...modifierAssetIds(layer))
    ids.push(...modelParticlePlaybackAssetIds(layer.model3d))
    const sequence = layer.model3d?.boxView
    if (sequence?.kind === 'sequence') {
      ids.push(sequence.assetId)
      if (sequence.mask && sequence.mask.assetId !== sequence.assetId) ids.push(sequence.mask.assetId)
    }
    if (layer.model3d?.boxView?.kind === 'image' || layer.model3d?.boxView?.kind === 'video') ids.push(layer.model3d.boxView.assetId)
    const styles = [...layerPaintStyles(layer), ...Object.values(layer.modifierStack?.source.kind === 'spline' ? layer.modifierStack.source.spline.subShapes : {}).flatMap(o => o.paint?.style ? [o.paint.style] : [])]
    for (const style of styles) {
      if (style.fill?.image?.assetId) ids.push(style.fill.image.assetId)
      if (style.stroke?.image?.assetId) ids.push(style.stroke.image.assetId)
    }
    if (layer.text?.textureAssetId) ids.push(layer.text.textureAssetId)
    if (layer.image?.assetId)  ids.push(layer.image.assetId)
    if (layer.video?.assetId)  ids.push(layer.video.assetId)
    if (layer.audio?.assetId)  ids.push(layer.audio.assetId)
    if (layer.frameSequence?.assetId) ids.push(layer.frameSequence.assetId)
    const prototype = layer.particleEmitter?.rendering?.prototype
    if (prototype?.kind === 'image') ids.push(prototype.assetId)
    if (layer.surfaceMask2d) {
      ids.push(layer.surfaceMask2d.assetId)
      if (layer.surfaceMask2d.look.textureAssetId) ids.push(layer.surfaceMask2d.look.textureAssetId)
    }
    if (layer.mesh2d?.appearance?.kind === 'texture' && layer.mesh2d.appearance.textureAssetId) {
      ids.push(layer.mesh2d.appearance.textureAssetId)
    }
    if (layer.mesh2d?.deformation?.assetId) ids.push(layer.mesh2d.deformation.assetId)
    if (layer.fluidPlayback) ids.push(layer.fluidPlayback.assetId)
    if (layer.gasPlayback) ids.push(layer.gasPlayback.assetId)
    return ids
  }
}
