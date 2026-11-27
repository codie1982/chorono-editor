import type { ChronoScene, Layer } from '../../types'
/** Detect authored camera drivers before a direct source gesture/reset. The
 * optional target scopes checks to one box camera (`null`) or authored camera
 * ID; omitted target preserves the broad compatibility query. Keys (including
 * empty controllers), bindings, expressions and wires remain authoritative. */
export function cameraIsDriven(scene: ChronoScene, layer: Layer, cameraId?: string | null): boolean {
  const cameraPath = (path?: string) => !!path && (cameraId === undefined
    ? path.startsWith('model3d.camera') || path.startsWith('model3d.sceneObjects.objectsById.')
    : cameraId === null ? path.startsWith('model3d.camera')
      : path.startsWith(`model3d.sceneObjects.objectsById.${cameraId}.`))
  return Object.values(layer.model3d?.content?.parameters ?? {}).some(p => cameraPath(p.target))
    || !!((layer.model3d?.version ?? 0) >= 2 && layer.model3d?.animation?.clips.some(clip => clip.tracks.some(track => cameraPath(track.target.replace(/^layers\.content\./, '')))))
    || scene.timelines.some(timeline => timeline.tracks.some(track => track.target.startsWith(`layers.${layer.id}.`) && cameraPath(track.target.slice(`layers.${layer.id}.`.length))))
    || Object.keys(layer.paramBindings ?? {}).some(cameraPath)
    || Object.keys(layer.propertyExpressions?.fields ?? {}).some(cameraPath)
    || scene.bindings.some(binding => binding.target.type === 'layerProperty' && binding.target.layerId === layer.id && cameraPath(binding.target.property))
    || !!scene.parameterWires?.some(wire => wire.enabled && wire.target.layerId === layer.id && cameraPath(wire.target.propertyPath))
}
