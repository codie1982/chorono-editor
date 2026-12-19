import type { ChronoScene, Layer } from '../../types'
import type { EditorCommand } from '../commands-keyframe'
import { makeUpdateLayerCmd } from '../commands-layer'
import { itemDetailRegistry, detailUnavailableReason, detailDrivenReason } from './detailAdapters'
import type { ItemDetailAdapter, ItemDetailRegistry } from './ItemDetailRegistry'
import { assertModelSourceDrivers } from './ModelSourceDrivers'
import { modelAssetIds } from '../../model3d/content/modelContent'
import { modelParticlePlaybackAssetIds } from '../../model3d/simulation/modelSimulation'
import { assertProjectModelScenes, validateProjectModelName, projectModelDraftOwner, type ProjectModelScene } from '../../model3d/source/projectModelScenes'
import { ModelClipDraft } from './ModelClipDraft'

/** One ephemeral draft authorization. Borrows immutable source references;
 * native handles and dense media are owned by existing resource services.
 * The UI uses bounded editor history for its draft and releases it on close.
 * A source commit/reset/undo after opening invalidates Apply conservatively.
 * No JSON/session/history format changes are required by opening a detail.
 */
export class ItemDetailSession {
  readonly id = crypto.randomUUID()
  readonly adapter: ItemDetailAdapter
  readonly layer: Layer
  readonly animation?: ModelClipDraft
  readonly projectModel?: ProjectModelScene
  private closed = false

  constructor(readonly source: ChronoScene, readonly revision: number, readonly document: AbortSignal,
    layerId: string, registry: ItemDetailRegistry = itemDetailRegistry) {
    this.projectModel = source.projectModelScenes?.find(item => item.id === layerId)
    const layer = this.projectModel ? projectModelDraftOwner(this.projectModel) : source.layers.find(item => item.id === layerId)
    const reason = detailUnavailableReason(layer, registry)
    if (reason || !layer) throw new Error(reason ?? 'Missing detail target.')
    this.layer = layer
    this.adapter = registry.find(layer)!
    if (layer.type === 'model3d') this.animation = new ModelClipDraft(source, layer)
  }

  /** Require a live, exact document/revision and no competing gesture. A failed
   * check never restores the captured source or discards intervening edits.
   */
  assertCurrent(revision: number, document: AbortSignal, transaction = false): void {
    if (this.closed || this.document.aborted || document !== this.document) throw new Error('The detail document is no longer active.')
    if (revision !== this.revision) throw new Error('The scene changed while this detail was open. Cancel and reopen it before applying.')
    if (transaction) throw new Error('Finish the current pointer gesture first.')
  }

  /** Restrict candidate changes to declared content roots. Validate authoritative
   * numeric limits and refuse driven roots; callers cannot sneak in reparent,
   * identity, asset replacement, transform or new animation via a draft edit.
   */
  validate(next: Layer): Partial<Layer> {
    if (this.closed || this.document.aborted) throw new Error('Detail session is closed.')
    const fields = this.adapter.fields, patch: Partial<Layer> = {}
    for (const key of Array.from(new Set([...Object.keys(this.layer), ...Object.keys(next)] as (keyof Layer)[]))) {
      if (Object.is(this.layer[key], next[key]) || JSON.stringify(this.layer[key]) === JSON.stringify(next[key])) continue
      if (!fields.includes(key)) throw new Error(`The detail editor cannot change ${key}.`)
      const reason = key === 'model3d' ? null : detailDrivenReason(this.source, this.layer, key)
      if (key === 'model3d') assertModelSourceDrivers(this.source, this.layer, next)
      if (reason) throw new Error(reason)
      Object.assign(patch, { [key]: next[key] })
    }
    if (next.model3d?.assetId !== this.layer.model3d?.assetId) throw new Error('Replacing a source asset is a separate import operation.')
    this.adapter.validate(next)
    return patch
  }

  /** Build one source command from a scoped draft. The synchronous scene CAS is
   * repeated in execute; Undo delegates to the existing layer command. The main
   * editor stamps only the final changed fields as human edits. No-op Apply
   * returns null and creates no history entry.
   */
  prepareApply(draft: ChronoScene, current: ChronoScene, revision: number, document: AbortSignal): EditorCommand | null {
    this.assertCurrent(revision, document)
    if (draft.layers.length !== this.source.layers.length || draft.layers.some((item, index) => item.id !== this.source.layers[index]?.id
      || item.id !== this.layer.id && item !== this.source.layers[index])) throw new Error('The draft changed another scene item.')
    for (const key of Object.keys(this.source) as (keyof ChronoScene)[]) {
      if (key !== 'layers' && key !== 'authoring' && draft[key] !== this.source[key]) throw new Error('The draft changed data outside this content.')
    }
    const next = draft.layers.find(item => item.id === this.layer.id)
    if (!next || current.layers.find(item => item.id === this.layer.id) !== this.layer) throw new Error('The detail source changed or was removed.')
    const patch = this.validate(next)
    if (!Object.keys(patch).length) return null
    const native = makeUpdateLayerCmd(this.layer.id, patch, this.layer)
    return { label: `Edit ${this.layer.name} content`,
      execute: scene => {
        if (scene !== current || this.document.aborted || this.closed) throw new Error('The detail source is stale.')
        return native.execute(scene)
      }, undo: native.undo }
  }

  /** Save the same validated draft as an independent project model. Fork
   * model IDs, sharing immutable source URLs until a later reimport. Texture
   * library links stay shared. Playback tied to the old owner must be applied
   * in place. Never restore an old scene over a newer document or gesture. */
  prepareModelCopy(draft: ChronoScene, current: ChronoScene, revision: number, document: AbortSignal, title: string): EditorCommand {
    this.assertCurrent(revision, document)
    const name = validateProjectModelName(current, title)
    if ((current.projectModelScenes?.length ?? 0) >= 1000) throw new Error('A folder project supports up to 1000 3D scenes.')
    const model3d = structuredClone(this.validatedModel(draft, current))
    if (modelParticlePlaybackAssetIds(model3d).length) throw new Error('This bake belongs to the original scene. Apply it there or clear the bake before copying.')
    const remap = new Map(modelAssetIds(model3d).map(id => [id, crypto.randomUUID()]))
    const copies = current.assets.flatMap(asset => {
      const id = remap.get(asset.id)
      return id ? [{ ...asset, id }] : []
    })
    model3d.assetId = remap.get(model3d.assetId)!
    for (const instance of Object.values(model3d.content?.instances ?? {})) instance.assetId = remap.get(instance.assetId)!
    const assetGroups = structuredClone(this.projectModel?.assetGroups)
    if (assetGroups?.models) assetGroups.models = assetGroups.models.map(id => remap.get(id) ?? id)
    const record = { id: crypto.randomUUID(), name, model3d, ...(assetGroups ? { assetGroups } : {}) }
    const next = { ...current, assets: [...draft.assets, ...copies], projectModelScenes: [...(current.projectModelScenes ?? []), record] }
    assertProjectModelScenes(next)
    return { label: 'Save 3D draft as new scene', execute: scene => {
      if (scene !== current || this.closed || this.document.aborted) throw new Error('The 3D scene is stale.')
      return next
    }, undo: () => current }
  }

  /** Require the original owner, prepared inventories, valid generated assets
   * and editable fields for both ways of publishing a model draft. */
  private validatedModel(draft: ChronoScene, current: ChronoScene) {
    if (!this.animation) throw new Error('This item does not support private model clips.')
    const original = this.projectModel
    const sameOwner = original ? current.projectModelScenes?.includes(original) : current.layers.find(layer => layer.id === this.layer.id) === this.layer
    if (!sameOwner) throw new Error('The detail source changed or was removed.')
    const model = this.animation.model(draft)
    this.animation.assertPrepared(model)
    this.validate({ ...this.layer, model3d: model })
    return model
  }

  /** Publish only a validated model payload from the private clip draft. Static
   * source validation, stale source identity and the final synchronous CAS stay
   * authoritative; local draft attribution never replaces the main ledger.
   */
  prepareClipApply(draft: ChronoScene, current: ChronoScene, revision: number, document: AbortSignal): EditorCommand | null {
    this.assertCurrent(revision, document)
    const original = this.projectModel
    const model = this.validatedModel(draft, current)
    if (JSON.stringify(model) === JSON.stringify(this.layer.model3d)) return null
    const patch = { model3d: model }
    const hasGeneratedAssets = draft.assets.length > this.source.assets.length
    const updatedAssets = hasGeneratedAssets ? draft.assets : current.assets
    if (original) {
      return { label: `Edit ${original.name}`, execute: scene => {
        if (scene !== current || this.document.aborted || this.closed) throw new Error('The 3D scene is stale.')
        return { ...scene, assets: updatedAssets, projectModelScenes: scene.projectModelScenes!.map(item => item === original ? { ...original, model3d: model } : item) }
      }, undo: scene => ({ ...scene, assets: hasGeneratedAssets ? current.assets : scene.assets,
        projectModelScenes: scene.projectModelScenes?.map(item => item.id === original.id ? original : item) }) }
    }
    const native = makeUpdateLayerCmd(this.layer.id, patch, this.layer, { contentOwnerId: this.layer.id })
    return { label: `Edit ${this.layer.name} content`, execute: scene => {
      if (scene !== current || this.document.aborted || this.closed) throw new Error('The detail source is stale.')
      const edited = native.execute(scene)
      return hasGeneratedAssets ? { ...edited, assets: updatedAssets } : edited
    }, undo: scene => {
      const restored = native.undo(scene)
      return hasGeneratedAssets ? { ...restored, assets: current.assets } : restored
    } }
  }

  /** Invalidate once. Borrowed immutable source is released with this owner. */
  close(): void { this.closed = true }
}
