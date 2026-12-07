import type { ChronoScene, Layer } from '../types'
import { modifierParameterChannel } from './parameterAnimation'

/** Paths owned by the stack recipe, its source and its derived geometry.
 * Timeline and Wire settings are admitted separately by their registered stage address. */
export function isModifierControlledPath(path: string): boolean {
  return /^(?:modifierStack|geometryConversion|spline|size|shapeParams|shapeKind|shape|mesh2d\.(?:geometry|source|deformation|spatialOperations)|style\.cornerRadius)(?:\.|$)/.test(path)
}

/** Read-only admission shared by commands and portable source validation.
 * A static source may not silently capture one pose of an active geometry driver. */
export function modifierGeometryDriverReason(scene: ChronoScene, layer: Layer): string | null {
  const prefix = `layers.${layer.id}.`
  if (scene.timelines?.some(timeline => timeline.tracks.some(track => {
    if (!track.target.startsWith(prefix)) return false
    const path = track.target.slice(prefix.length)
    return isModifierControlledPath(path) && !modifierParameterChannel(layer, path)
  }))
    || Object.keys(layer.propertyExpressions?.fields ?? {}).some(isModifierControlledPath)
    || Object.keys(layer.paramBindings ?? {}).some(isModifierControlledPath)
    || scene.parameterWires?.some(wire => wire.enabled && wire.target.layerId === layer.id && isModifierControlledPath(wire.target.propertyPath ?? '') && !modifierParameterChannel(layer, wire.target.propertyPath))
    || scene.bindings?.some(binding => binding.target.type === 'layerProperty' && binding.target.layerId === layer.id && isModifierControlledPath(binding.target.property ?? '')))
    return 'Bake or remove geometry animation or live drivers before changing this static modifier stack. Transform and paint animation can remain.'
  return null
}
