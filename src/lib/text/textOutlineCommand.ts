import type { ChronoScene, Layer, ParameterRef, ShapeStyle } from '../types'
import type { SplinePathData } from '../types/spline'
import type { TextStyle } from '../types/text'
import type { EditorCommand } from '../editor/commands-keyframe'
import { resolveTextContent } from '../runtime/paramResolver'
import { assertLayerAncestors } from '../scene/hierarchy/assertLayerAncestors'

/** A static outline has no text fields or editable text box. Keep the complete
 * transform/opacity graph and refuse to strand drivers or readers of removed
 * properties, including state-owned timelines and disabled wires. */
export function assertTextOutlineSource(scene: ChronoScene, layer: Layer): asserts layer is Layer & { text: TextStyle } {
  if (layer.type !== 'text' || !layer.text) throw new Error('Select a text layer to convert.')
  try { assertLayerAncestors(scene, layer, { editable: true }) }
  catch { throw new Error('Select an unlocked text source with visible, editable parents.') }
  if (scene.layers.some(item => item.instanceOf === layer.id)) throw new Error('Detach text instances before converting their source.')
  if (layer.text.shadow) throw new Error('Remove the text shadow before converting. Spline paint cannot retain it.')
  const removed = (name: string) => /^(?:text|size)(?:\.|$)/.test(name)
  const references = (ref: ParameterRef) => ref.layerId === layer.id && removed(ref.propertyPath)
  const prefix = `layers.${layer.id}.`
  const placeholders = new Map(scene.parameters.map(parameter => [parameter.id, '']))
  if (resolveTextContent(layer.text.value, placeholders) !== layer.text.value
    || Object.keys(layer.paramBindings ?? {}).some(removed)
    || Object.keys(layer.inputExpressions?.fields ?? {}).some(removed)
    || Object.keys(layer.propertyExpressions?.fields ?? {}).some(removed)
    || scene.layers.some(item => Object.values(item.propertyExpressions?.fields ?? {}).some(field =>
      Object.values(field.sources).some(references)))
    || scene.timelines.some(timeline => timeline.tracks.some(track =>
      track.target.startsWith(prefix) && removed(track.target.slice(prefix.length))))
    || scene.parameterWires?.some(wire => references(wire.source) || references(wire.target))
    || scene.bindings.some(binding => [binding.source, binding.target].some(ref =>
      ref.type === 'layerProperty' && ref.layerId === layer.id && removed(ref.property ?? '')))) {
    throw new Error('Text or text box properties have animation, formulas or live references. Remove these before converting to static outlines.')
  }
}

/** Retain solid, gradient or textured paint and the visible outer stroke.
 * Spline paint spans the actual ink bounds instead of text line height. */
function outlineStyle(text: TextStyle): ShapeStyle {
  const gradient = text.gradient && text.gradient.stops.length >= 2 ? text.gradient : undefined
  const image = text.textureAssetId ? { version: 1 as const, assetId: text.textureAssetId, fit: 'fill' as const } : undefined
  return {
    fill: { type: image ? 'image' : gradient ? 'gradient' : 'solid', color: text.color, gradient, image },
    stroke: text.stroke ? { ...text.stroke, alignment: 'outside', lineJoin: 'round' } : undefined,
  }
}

/** Replace only the payload of a static text layer. The supplied outline
 * already lives in its original local space, so the pivot, order, parent and
 * all retained property references need no edits. Reject stale async results
 * before they can replace intervening edits. Undo restores the original text. */
export function makeTextOutlineCommand(scene: ChronoScene, layer: Layer, spline: SplinePathData): EditorCommand {
  assertTextOutlineSource(scene, layer)
  const { text, size: _textBox, ...shared } = layer
  const result: Layer = { ...shared, type: 'spline', spline, style: outlineStyle(text) }
  return {
    label: 'Convert Text to Spline', analyticsCommand: 'edit_geometry',
    execute: current => {
      if (current !== scene || !current.layers.includes(layer)) throw new Error('The scene changed during conversion. Convert again.')
      return { ...current, layers: current.layers.map(item => item === layer ? result : item) }
    },
    undo: current => ({ ...current, layers: current.layers.map(item => item.id === layer.id ? layer : item) }),
  }
}
