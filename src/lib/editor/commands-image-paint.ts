import { assertLayerAncestors } from '../scene/hierarchy/assertLayerAncestors'
import type { Asset, ChronoScene } from '../types'
import type { EditorCommand } from './commands-keyframe'
import { compositionFill, withFillType } from '../paint/paintSource'
import { canAssignLayerImage, layerImageSlot, withLayerImage } from '../paint/layerImage'
import { makeUpdateLayerCmd } from './commands-layer'

/** One immutable paint identity captured before asynchronous import. Layer
 * movement/other source edits may continue; replacing this paint invalidates
 * adoption. The document signal is separately enforced by the import host. */
export function imagePaintTargetSignature(scene: ChronoScene, layerId?: string): string {
  const layer = layerId ? scene.layers.find(item => item.id === layerId) : undefined
  if (layerId && (!layer || !canAssignLayerImage(layer))) throw new Error('Choose an editable layer with an image surface.')
  return JSON.stringify(layer ? [layer.type, layerImageSlot(layer)] : compositionFill(scene.composition))
}

/** Adopt one already-probed asset and assign it without adding a stray image
 * layer. Current source is merged at commit; a stale/deleted/locked target fails
 * atomically. Source leases belong to the import host until synchronous dispatch
 * transfers them to document/history. Keys, transforms, stroke and inactive paint
 * remain untouched. One Undo/Redo owns both source registration and assignment. */
export function makeImportImagePaintCmd(asset: Asset, expected: string, layerId?: string): EditorCommand {
  let before: ChronoScene | undefined
  return { label: 'Import Image Paint', execute: scene => {
    if (asset.type !== 'image') throw new Error('Image paint requires a static image file.')
    if (imagePaintTargetSignature(scene, layerId) !== expected) throw new Error('Paint changed while importing. The current edit was preserved; choose the image again.')
    const collision = scene.assets.find(item => item.id === asset.id)
    if (collision && collision.url !== asset.url) throw new Error('Imported image asset ID conflicts with an existing source.')
    const layer = scene.layers.find(item => item.id === layerId)
    const next = collision ? scene : { ...scene, assets: [...scene.assets, asset] }
    const result = layer ? assignSceneLayerImage(next, layer.id, asset.id) : (() => {
      const fill = withFillType(compositionFill(scene.composition), 'image')
      return { ...next, composition: { ...scene.composition, backgroundFill: {
        ...fill, image: { ...fill.image!, assetId: asset.id },
      } } }
    })()
    before = scene
    return result
  }, undo: scene => before ?? scene }
}

/** Resolve a current static image by ID and update one source layer. No
 * new layer, image bytes or renderer handles are created by assignment. */
export function assignSceneLayerImage(scene: ChronoScene, layerId: string, assetId: string): ChronoScene {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer) throw new Error('The image target is no longer in this scene.')
  assertLayerAncestors(scene, layer, { editable: true })
  if (!scene.assets.some(asset => asset.id === assetId && asset.type === 'image')) {
    throw new Error('Choose an available static image asset.')
  }
  const next = withLayerImage(layer, assetId)
  return makeUpdateLayerCmd(layerId, next, layer).execute(scene)
}

/** Assign an existing image with a native Undo entry. */
export function makeAssignLayerImageCmd(layerId: string, assetId: string): EditorCommand {
  let before: ChronoScene | undefined
  return {
    label: 'Assign Image',
    execute(scene) {
      const next = assignSceneLayerImage(scene, layerId, assetId)
      before = scene
      return next
    },
    undo: scene => before ?? scene,
  }
}
