import type { ChronoScene, Layer } from '../../types'
import { assertEditableImages } from '../../asset/imageDocument/validation'
import { modelTextureDocumentAssetIds } from '../../model3d/texture/modelTextureDocument'
import type { Model3DData } from '../../model3d/types'
import type { ModelInventory } from '../../model3d/content/types'
import { assertInstanceInventory } from '../../model3d/content/assertInstanceInventory'
import { withModelContent } from '../../model3d/content/modelContent'
import { validGeneratedTextureAsset } from '../../model3d/texture/bake/meshBakeRecords'
import { assertModelTextureImages, assertTextureSetInventory, modelTextureAssetIds } from '../../model3d/texture/modelTextureSets'
import { emptyScene, newTimeline } from '../../defaults'
import { newModelLayer, validateModel } from '../../model3d/source/modelDefaults'
import { assertModelContentAnimation, MODEL_CONTENT_ROOT, type ModelContentAnimation, type ModelContentClip } from '../../model3d/animation/ModelContentAnimation'
import { assertModelClipOwnership } from '../../model3d/animation/modelClipOwnership'
import { modelParticlePlaybackAssetIds } from '../../model3d/simulation/modelSimulation'
import { isModelParticlePlaybackAsset } from '../../model3d/simulation/modelPlaybackAssets'
import { isJointQuaternionTarget } from '../../animation/typedValues'
import { modelFaceAddress } from '../../model3d/animation/modelCharacterPath'
import { parseTrackTarget, remapTrackTarget } from '../../timeline/TrackTargetParser'
import type { EditorCommand } from '../commands-keyframe'
import { pruneModelLookAt } from '../../model3d/links/modelLookAt'
import { pruneModelWires } from '../../model3d/wiring/modelWireSource'

/** Owns the projection/conversion boundary for one model detail draft. The main
 * source is borrowed, never copied into the local Timeline. Private targets use
 * a stable local root on disk and the real owner ID only while editing. Main
 * identity, parent, outer animation and existing assets remain outside this
 * scope. Referenced bakes and texture edits may add assets.
 * No GPU/decoder handles or runtime clocks are retained here.
 */
export class ModelClipDraft {
  private readonly inventories = new Map<string, ModelInventory>()
  /** Bind borrowed immutable metadata while its UI media pin is alive. No native handle is retained. */
  registerInventory(assetId: string, inventory: ModelInventory): void { this.inventories.set(assetId, inventory) }
  /** Final Apply requires all revision-bound references to have been decoded and checked. */
  assertPrepared(data: Model3DData): void {
    for (const instance of Object.values(data.content?.instances ?? {})) {
      const inventory = this.inventories.get(instance.assetId)
      if (!inventory) throw new Error('Wait for every 3D asset before applying content changes.')
      assertInstanceInventory(instance, inventory)
    }
    for (const set of data.textureSets?.sets ?? []) {
      if (set.assignment.kind !== 'imported') continue
      const inventory = this.inventories.get(data.content!.instances[set.assignment.instanceId].assetId)!
      assertTextureSetInventory(data, set, inventory)
    }
  }
  readonly initial: ChronoScene
  readonly layer: Layer

  constructor(readonly source: ChronoScene, readonly owner: Layer) {
    if (!owner.model3d) throw new Error('Missing model content.')
    const { animation: oldAnimation, ...placement } = owner.model3d
    const animation = owner.model3d.version >= 2 ? oldAnimation : undefined
    const neutral = newModelLayer(owner.id, placement.assetId, owner.name)
    this.layer = { ...neutral, transform: { ...neutral.transform, x: 0, y: 0 }, size: owner.size,
      model3d: { ...placement, version: placement.modeling ? placement.version >= 5 ? placement.version : 4 : placement.content ? 3 : 1 } }
    this.initial = { ...emptyScene(), composition: { ...source.composition, width: owner.size!.width, height: owner.size!.height },
      assets: source.assets, layers: [this.layer],
      timelines: (animation?.clips ?? []).map(clip => ({ ...clip, ...(clip.layerIds ? { layerIds: clip.layerIds.map(() => owner.id) } : {}), tracks: clip.tracks.map(track => ({ ...track,
        target: remapTrackTarget(track.target, { [MODEL_CONTENT_ROOT]: owner.id }) })) })),
      initialState: { activeClipId: animation?.activeClipId ?? null } }
  }

  /** Validate only the private layer's content fields. This is distinct from
   * ItemDetailSession.validate, which continues to guard static main-layer edits.
   */
  validateLayer(next: Layer, assets = this.source.assets): void {
    for (const key of Array.from(new Set([...Object.keys(this.layer), ...Object.keys(next)])) as (keyof Layer)[]) {
      if (key !== 'model3d' && JSON.stringify(next[key]) !== JSON.stringify(this.layer[key])) throw new Error(`The model content draft cannot change ${key}.`)
    }
    if (!next.model3d || ![1, 3, 4, 5, 6].includes(next.model3d.version) || next.model3d.animation || next.model3d.assetId !== this.layer.model3d!.assetId) throw new Error('The detail draft cannot replace a model asset or embed another clip source.')
    validateModel(next.model3d)
    assertModelTextureImages(next.model3d, assets)
    for (const i of Object.values(next.model3d.content?.instances ?? {})) { const inventory = this.inventories.get(i.assetId); if (inventory) assertInstanceInventory(i, inventory) }
  }

  /** Convert a scoped immutable draft back to one model payload. No global
   * Timeline is replaced. Reject foreign fields, targets and clip data before
   * the final source CAS; preserve original unknown model fields/base settings.
   * v1 remains v1 until a clip/content/primitive edit explicitly promotes it;
   * v2 animation and v4/v5 modeling records are never silently downcast.
   */
  model(draft: ChronoScene): Model3DData {
    for (const key of Array.from(new Set([...Object.keys(this.initial), ...Object.keys(draft)])) as (keyof ChronoScene)[]) {
      if (!['layers', 'timelines', 'initialState', 'authoring', 'assets'].includes(key) && draft[key] !== this.initial[key]) throw new Error('The model draft changed data outside its content.')
    }
    if (draft.layers.length !== 1 || draft.layers[0].id !== this.owner.id) throw new Error('The model draft changed its owner.')
    this.validateLayer(draft.layers[0], draft.assets)
    const modelSource = draft.layers[0].model3d!
    const particleAssets = new Set(modelParticlePlaybackAssetIds(modelSource))
    const originalParticleAssets = new Set(modelParticlePlaybackAssetIds(this.layer.model3d))
    for (const id of Array.from(particleAssets)) {
      if (!originalParticleAssets.has(id) && !draft.assets.some(asset => asset.id === id && isModelParticlePlaybackAsset(asset)))
        throw new Error('An applied 3D particle bake must reference a particle playback asset.')
    }
    const generated = draft.assets.slice(this.initial.assets.length)
    if (draft.assets.length < this.initial.assets.length || this.initial.assets.some((asset, index) => draft.assets[index] !== asset))
      throw new Error('The model draft changed project assets outside its content.')
    if (generated.length) {
      const ids = new Set(this.initial.assets.map(asset => asset.id))
      assertEditableImages(draft.assets)
      const required = new Set(modelTextureAssetIds(modelSource))
      const documentAssets = modelTextureDocumentAssetIds(modelSource, draft.assets)
      for (const asset of generated) {
        const bake = required.has(asset.id) && validGeneratedTextureAsset(asset)
        const image = documentAssets.has(asset.id) && ['image', 'spriteSheet', 'svg'].includes(asset.type)
        const playback = particleAssets.has(asset.id) && isModelParticlePlaybackAsset(asset)
        if (ids.has(asset.id) || !bake && !image && !playback)
          throw new Error('The model draft may only add images referenced by a texture, bake or reprojection, or particle clips linked to a 3D system.')
        ids.add(asset.id)
      }
    }
    if (Object.keys(draft.initialState).some(key => key !== 'activeClipId')) throw new Error('The model draft changed unrelated state.')
    const hasExtendedChannels = draft.timelines.some(timeline => timeline.tracks.some(track =>
      /\.model3d\.(modeling|lighting|sceneObjects|lookAt)\./.test(track.target) || /\.model3d\.content\.(light|environment)\./.test(track.target) || track.target.includes('.materials.')))
    const hasCharacterKeys = draft.timelines.some(timeline => timeline.tracks.some(track =>
      isJointQuaternionTarget(track.target) || modelFaceAddress(parseTrackTarget(track.target)?.propertyPath ?? '')))
    const previousVersion = this.owner.model3d?.animation?.version ?? 1
    const version = hasCharacterKeys || previousVersion === 3 ? 3 : hasExtendedChannels || previousVersion === 2 ? 2 : 1
    const animation: ModelContentAnimation = { version, activeClipId: draft.initialState.activeClipId as string | null,
      clips: draft.timelines.map(timeline => {
        if (timeline.layerIds?.some(id => id !== this.owner.id)) throw new Error('An internal clip references another layer.')
        return { ...timeline, ...(timeline.layerIds ? { layerIds: timeline.layerIds.map(() => MODEL_CONTENT_ROOT) } : {}), tracks: timeline.tracks.map(track => ({ ...track,
          target: remapTrackTarget(track.target, { [this.owner.id]: MODEL_CONTENT_ROOT }) })) } as ModelContentClip
      }) }
    assertModelContentAnimation(animation, draft.layers[0].model3d)
    if (animation.clips.length && this.owner.model3d!.version === 1 && this.owner.model3d!.animation !== undefined) throw new Error('Existing v1 animation metadata is preserved; convert it explicitly before creating authored clips.')
    // The draft owns both collections, including removal of their last entry.
    const { rigSkeletons: _previousRigSkeletons, wires: _previousWires, lookAt: _previousLookAt, boxShots: _previousShots, ...previousModel } = this.owner.model3d!
    const model = { ...previousModel, ...draft.layers[0].model3d!,
      ...(draft.layers[0].model3d?.modeling ? { version: draft.layers[0].model3d!.version >= 5 ? draft.layers[0].model3d!.version : 4 as const, ...(animation.clips.length || this.owner.model3d!.animation ? { animation } : {}) }
        : draft.layers[0].model3d?.content ? { version: 3 as const, ...(animation.clips.length || this.owner.model3d!.animation ? { animation } : {}) }
          : animation.clips.length || this.owner.model3d!.version === 2 ? { version: 2 as const, animation } : { version: 1 as const }) }
    validateModel(model)
    assertModelClipOwnership(this.source, { ...this.owner, model3d: model })
    return model
  }
}

/** Scoped private clip lifecycle command; stable prepared IDs survive local
 * undo/redo. Whole source snapshots here contain only one projected owner, not
 * the main scene. Source assets stay borrowed. Referenced generated assets enter
 * and leave with the validated draft history.
 */
export function modelClipCommand(session: ModelClipDraft, label: string, change: (scene: ChronoScene) => ChronoScene): EditorCommand {
  let before: ChronoScene | undefined
  return { label, analyticsCommand: 'edit_model', execute(scene) {
    const next = change(scene)
    const previous = scene.layers[0]?.model3d
    const layer = next.layers[0]
    // Structural edits may remove a channel while retaining the existing wire list.
    const source = layer?.model3d
    const linked = source && source !== previous && source.lookAt === previous?.lookAt ? pruneModelLookAt(source) : source
    const model3d = linked && linked !== previous && linked.wires === previous?.wires ? pruneModelWires(linked) : linked
    const normalized = model3d === source ? next : { ...next, layers: [{ ...layer, model3d }, ...next.layers.slice(1)] }
    session.model(normalized)
    before = scene
    return normalized
  }, undo: scene => before ?? scene }
}

/** Create and activate a private clip. When passed a prepared import inventory,
 * promote a legacy model and expose its node channels in the same undo step.
 * Opening or inspecting the model never changes its version or source.
 */
export function addModelClip(session: ModelClipDraft, inventory?: ModelInventory,
  settings: { id?: string; name?: string; durationMs?: number; loop?: boolean } = {}): EditorCommand & { clipId: string } {
  const clip = { ...newTimeline(), id: settings.id ?? `clip_${crypto.randomUUID()}`,
    name: settings.name?.trim(), durationMs: settings.durationMs ?? 1000,
    ...(settings.loop !== undefined && { loop: settings.loop }), autoplay: false, layerIds: [session.owner.id], tracks: [] }
  return { ...modelClipCommand(session, 'Create content clip', scene => ({ ...scene,
    layers: inventory ? scene.layers.map(layer => layer.model3d && !layer.model3d.content
      ? { ...layer, model3d: withModelContent(layer.model3d, inventory) } : layer) : scene.layers,
    timelines: [...scene.timelines, { ...clip, name: clip.name ?? `Clip ${scene.timelines.length + 1}` }], initialState: { activeClipId: clip.id },
  })), clipId: clip.id }
}
