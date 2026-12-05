import { isColorTarget } from '../animation/typedValues'
import { parseAnimatableColor } from '../color/ColorValue'
import { expressionValueType } from '../core/expression/ExpressionValue'
import { effectParameterChannel, effectParameterChannels } from '../effects/EffectParameterChannels'
import { expressionPropertyDefault } from '../expression/properties/PropertyExpressionCapability'
import { meshDepthConstraints, MESH_DEPTH_ENVELOPES } from '../mesh2d/spatial25d/channels'
import { modifierParameterChannel } from '../modifiers/parameterAnimation'
import { particleParameterChannel } from '../particles/simulation/ParticleParameterChannels'
import { readPropertyPath } from '../scene/properties/readPropertyPath'
import { splineCoordinateAddress } from '../spline/animation/splineCoordinateAddress'
import { keyableChannels } from '../timeline/authoring/keyableChannels'
import type { Layer, ParameterRef, ParameterValueType } from '../types'
import { ANIMATABLE_PROPERTIES, isPropertyAnimatableOn } from '../types/editor'

/** Resolve an authored Wire value in its owning domain. Stable slot IDs and
 * graph defaults are resolved without treating an ID as an array index. */
export function readAuthoredWireProperty(layer: Layer, path: string): unknown {
  if (path.startsWith('modifierStack.')) return modifierParameterChannel(layer, path)?.value
  if (path.startsWith('effectsChainById.')) return effectParameterChannel(layer, path)?.value
  if (path.startsWith('particleEmitter.simulation.')) {
    const channel = particleParameterChannel(layer, path)
    return channel?.active ? channel.value : undefined
  }
  return readPropertyPath(layer, path) ?? meshDepthConstraints(layer, path)?.defaultValue ?? expressionPropertyDefault(layer, path)
}

/** Classify one existing value. CSS and RGBA colors share the color type. */
function channelType(path: string, value: unknown): ParameterValueType | null {
  if (isColorTarget(path) || path.startsWith('effectsChainById.') && path.endsWith('.color')) return parseAnimatableColor(value) ? 'color' : null
  return expressionValueType(value)
}

/** Enumerate typed source and target candidates from the native Timeline,
 * effect and stable spline/mesh contracts. Config-only and identity fields
 * stay outside the catalogue. Existing model exposed inputs remain discoverable. */
export function wireLayerChannels(layer: Layer): ParameterRef[] {
  const refs = new Map<string, ParameterRef>()
  const add = (path: string, value: unknown) => {
    const type = channelType(path, value)
    if (type) refs.set(path, { layerId: layer.id, propertyPath: path, valueType: type })
  }
  for (const { path, value } of keyableChannels(layer, [], 'all', new Set())) add(path, value)
  for (const property of ANIMATABLE_PROPERTIES) if (isPropertyAnimatableOn(property, layer.type) && !refs.has(property.path))
    add(property.path, readAuthoredWireProperty(layer, property.path))
  for (const family of ['points', 'handles'] as const) for (const item of Object.values(layer.spline?.[family] ?? {})) {
    const path = 'spline.' + family + '.' + item.id
    if (item.locked || 'pointId' in item && layer.spline?.points[item.pointId]?.locked || !splineCoordinateAddress(path)) continue
    add(path + '.x', item.x)
    add(path + '.y', item.y)
  }
  const spatial = layer.mesh2d?.spatial
  for (const field of spatial ? MESH_DEPTH_ENVELOPES : []) {
    const path = 'mesh2d.spatial.' + field
    const channel = meshDepthConstraints(layer, path)
    if (channel) add(path, readAuthoredWireProperty(layer, path) ?? channel.defaultValue)
  }
  spatial?.z.forEach((value, index) => {
    const path = 'mesh2d.spatial.z.' + index
    if (meshDepthConstraints(layer, path)) add(path, value)
  })
  for (const { path, value } of effectParameterChannels(layer)) add(path, value)
  for (const [id, value] of Object.entries(layer.model3dInputValues ?? {})) add('model3dInputValues.' + id, value)
  for (const [id, p] of Object.entries(layer.model3d?.content?.parameters ?? {})) add('model3d.content.parameters.' + id + '.value', p.value)
  return Array.from(refs.values())
}

/** Resolve an admitted layer target and its actual type. Mesh Z is addressable
 * through its stable vertex binding even when the Wire starts from a key. */
export function wireLayerTarget(layer: Layer, path: string): ParameterRef | undefined {
  if (meshDepthConstraints(layer, path) && typeof readAuthoredWireProperty(layer, path) === 'number') {
    return { layerId: layer.id, propertyPath: path, valueType: 'number' }
  }
  return wireLayerChannels(layer).find(ref => ref.propertyPath === path)
}
