import type { ChronoScene, Layer } from '../../types'
import { resolveInstanceLayer } from '../../clone/InstanceResolver'
import { MAX_MODEL_BOX_SIDE, validateModel } from './modelDefaults'

/** Validate a serialized boxed layer, resolving thin live instances through
 * their existing source contract. Unrelated 2D layers are untouched. */
export function assertModelLayer(layer: Layer, layers: Layer[]): void {
  if (layer.type !== 'model3d') return
  const effective = resolveInstanceLayer(layer, layers)
  if (!effective) throw new Error('3D instance source is missing.')
  validateModel(effective.model3d!)
  const size = effective.size
  if (!size || !(size.width >= 1 && size.width <= MAX_MODEL_BOX_SIDE && size.height >= 1 && size.height <= MAX_MODEL_BOX_SIDE)) throw new Error(`3D layer dimensions must be 1..${MAX_MODEL_BOX_SIDE} px.`)
}
/** Explicit capability boundary for artifacts which target the independently
 * published legacy player/native runtimes. A source JSON export remains valid;
 * an unsupported playback artifact must fail before serializing/allocating it. */
export function assertModelPlaybackExport(scene: Pick<ChronoScene, 'layers'>): void {
  if (scene.layers.some(layer => layer.type === 'model3d')) throw new Error('Boxed 3D is not supported by basic/native runtime or standalone HTML export. Use Web Player Scene (JSON) for browser playback, or export raster output.')
}

/** Released Web Players predate 3D Wire, pose drivers, saved IK, face controls and authored Skin. Refuse a playback artifact that
 * would reopen as an unposed model. Portable editor source remains valid. */
export function assertModelWebPlaybackExport(scene: Pick<ChronoScene, 'layers'>): void {
  if(scene.layers.some(layer=>layer.model3d?.boxShots || layer.modelJoint))
    throw Error('Web Player Scene cannot follow live camera cuts or 3D joints. Use raster output or bake and remove the bindings.')
  if (scene.layers.some(layer => layer.model3d?.boxView?.kind === 'sequence'))
    throw new Error('Web Player Scene does not support boxed render sequences. Save a portable editor project or export raster output.')
  if (scene.layers.some(layer => layer.model3d?.lookAt || layer.model3d?.sceneObjects?.objects.some(o => o.kind === 'point')))
    throw new Error('Web Player Scene does not support Look At or Point helpers. Save a portable editor project or export raster output.')
  if (scene.layers.some(layer => layer.model3d?.wires?.connections.some(wire => wire.enabled)))
    throw new Error('Web Player Scene does not support 3D Wire Parameters. Save a portable editor project or export raster output.')
  if (scene.layers.some(layer => Object.values(layer.model3d?.content?.instances ?? {}).some(instance => instance.poseDriver)))
    throw new Error('Web Player Scene does not support 3D pose drivers. Save a portable editor project or bake the character.')
  const savedIk = scene.layers.some(layer => Object.values(layer.model3d?.content?.instances ?? {}).some(instance => instance.rig))
  const nativeSkin = scene.layers.some(layer => layer.model3d?.modeling?.objects.some(object => object.modifierStack))
  if (scene.layers.some(layer => Object.values(layer.model3d?.content?.instances ?? {}).some(instance => instance.face)))
    throw new Error('Web Player Scene does not support saved face controls. Save a portable editor project or export raster output.')
  if (scene.layers.some(layer => Object.values(layer.model3d?.content?.instances ?? {}).some(instance => Object.keys(instance.jointRotations ?? {}).length)))
    throw new Error('Web Player Scene does not support authored 3D joint pose controls. Save a portable editor project or export raster output.')
  if (scene.layers.some(layer => Object.values(layer.model3d?.content?.instances ?? {}).some(instance => instance.skinWeights || instance.meshSkins && Object.keys(instance.meshSkins).length)))
    throw new Error('Web Player Scene does not support imported Loop FK or edited GLB weights. Save a portable editor project or export the current GLB pose.')
  if (nativeSkin) throw new Error('Web Player Scene does not support native Skin. Save a portable editor project or export raster output.')
  if (savedIk) throw new Error('Web Player Scene does not support saved 3D IK. Save a portable editor project or export raster output.')
}
