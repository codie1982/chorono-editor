import { gradientChannels } from '../../paint/gradientChannels'
import { isFollowPathOffset } from '../../path/followPathOffsets'
import { particleParameterChannels } from '../../particles/simulation/ParticleParameterChannels'
import { modifierParameterChannels } from '../../modifiers/parameterAnimation'
import { meshDepthConstraints } from '../../mesh2d/spatial25d/channels'
import type { AnimatableValue, ChronoScene, Layer, Track } from '../../types'
import { ANIMATABLE_PROPERTIES, isPropertyAnimatableOn } from '../../types'
import { layerRegistry } from '../../registry'
import type { PropertySchema } from '../../registry/PropertySchema'
import { isUnitQuaternion } from '../../geometry/UnitQuaternion'
import { isJointQuaternionTarget, assertTrackValues, isVec2, isColorValue, parseAnimatableColor } from '../../animation/typedValues'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'
import { splineCoordinateAddress } from '../../spline/animation/splineCoordinateAddress'
import { propertyPathsOverlap } from '../../scene/properties/propertyPathsOverlap'
import { isLayerTimelineProperty } from './timelinePropertyScope'
import { SCENE_TIMELINE_CONTEXT, type TimelineAuthoringContext } from './TimelineAuthoringContext'

/** All Add Animation entry points use the Set Key admission rules. Existing
 * tracks stay available to Set Key, never offered as duplicate new tracks. */
export function addableChannels(layer: Layer, animated: ReadonlySet<string>, scene?: ChronoScene) {
  const names = new Map(ANIMATABLE_PROPERTIES.map(item => [item.path, item]))
  const schemas = new Map(gradientChannels(layer).map(item => [item.path, item]))
  for (const group of layerRegistry.findForLayer(layer)?.getPropertyGroups(layer) ?? [])
    for (const item of group.schemas) schemas.set(item.path, item)
  for (const { path, label } of modifierParameterChannels(layer)) names.set(path, { path, label, group: 'Modifiers' })
  for (const { path, label } of particleParameterChannels(layer)) names.set(path, { path, label, group: 'Particles' })
  return keyableChannels(layer, [], 'all', new Set()).flatMap(({ path }): import('../../types').AnimatableProperty[] => {
    if (animated.has(path) || scene && drivenChannelReason(scene, layer, path)) return []
    const known = names.get(path), schema = schemas.get(path)
    if (known) return [known]
    const group = path.startsWith('style.fill.') ? 'Fill' : path.startsWith('style.stroke.') ? 'Stroke'
      : path.startsWith('text.') ? 'Text' : path.startsWith('particleEmitter.') ? 'Particles' : 'Other'
    return [{ path, group, label: schema?.label ?? path }]
  })
}

export type KeysetMode = 'all' | 'transform' | 'animated' | 'selected'
export interface KeyableChannel { path: string; value: AnimatableValue; track?: Track }
const structural = /(?:^|\.)(?:id|parentId|assetId|sourceLayerId|pathLayerId|maskLayerId|instanceOf)(?:\.|$)/

/** Typed scalar/vector/color and private 3D quaternion leaves only. Objects containing topology, arrays,
 * assets and absent optional payloads never turn into guessed numeric zeroes. */
function supported(value: unknown): value is AnimatableValue {
  return typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' || typeof value === 'boolean'
    || isVec2(value) && Object.keys(value).length === 2 || isColorValue(value) && Object.keys(value).length === 4
}

/** Enumerate existing source channels from the registered property schema and
 * legacy animatable catalogue. Explicit existing tracks remain authorable for
 * typed custom channels; structural identity and isolated feature paths stay excluded. The
 * chosen keyset narrows this same universe. No default payload is materialized.
 * Schema animationValueType can declare Vec2/color independently of input type.
 */
export function keyableChannels(layer: Layer, tracks: readonly Track[], mode: KeysetMode, selectedTargets: ReadonlySet<string>,
  context: TimelineAuthoringContext = SCENE_TIMELINE_CONTEXT): KeyableChannel[] {
  const prefix = `layers.${layer.id}.`, metadata = new Map<string, PropertySchema>()
  const definition = layerRegistry.findForLayer(layer) ?? layerRegistry.get(layer.type)
  for (const group of definition?.getPropertyGroups(layer) ?? []) {
    if (group.showWhen && !group.showWhen(layer)) continue
    for (const schema of group.schemas) if (!schema.showWhen || schema.showWhen(layer)) metadata.set(schema.path, schema)
  }
  for (const schema of gradientChannels(layer)) metadata.set(schema.path, schema)
  const paths = new Set<string>(Array.from(metadata.values()).filter(schema => schema.animatable
    || context.kind === 'content' && isLayerTimelineProperty(layer, schema.path, context)).map(schema => schema.path))
  const modifiers = new Map(context.kind === 'scene' ? modifierParameterChannels(layer).map(channel => [channel.path, channel.value]) : [])
  modifiers.forEach((_value, path) => paths.add(path))
  const particles = new Map(context.kind === 'scene' ? particleParameterChannels(layer).map(channel => [channel.path, channel]) : [])
  particles.forEach(channel => {
    // Initialize exposes the range. Preserve the legacy scalar lane for
    // already-keyed projects until explicit endpoints take ownership.
    if (channel.active && (channel.field !== 'lifetimeSeconds'
      || layer.particleEmitter?.simulation?.asset.topology.nodes.some(node => node.id === channel.nodeId && node.kind === 'state.setLifetime')
      || tracks.some(track => track.target === prefix + channel.path))) paths.add(channel.path)
  })

  if (mode === 'selected') for (const target of Array.from(selectedTargets)) {
    if (!target.startsWith(prefix)) continue
    const path = target.slice(prefix.length), address = splineCoordinateAddress(path)
    if (meshDepthConstraints(layer, path) || address && layer.spline && Object.hasOwn(layer.spline[address.family], address.id)) paths.add(path)
  }
  if (layer.depth25d) for (const key of Object.keys(layer.depth25d)) paths.add('depth25d.' + key)
  if (context.kind === 'content') for (const path of definition?.getContentTimelinePaths?.(layer) ?? definition?.contentTimelinePaths ?? []) paths.add(path)
  for (const property of ANIMATABLE_PROPERTIES) if (isPropertyAnimatableOn(property, layer.type) && !metadata.has(property.path)) paths.add(property.path)
  for (const track of tracks) paths.add(track.target.slice(prefix.length))
  const byPath = new Map(tracks.map(track => [track.target.slice(prefix.length), track]))
  const result: KeyableChannel[] = []
  for (const path of Array.from(paths)) {
    const track = byPath.get(path), schema = metadata.get(path)
    if (path.includes('.gradient.') && !metadata.has(path)) continue
    if (isFollowPathOffset(path) && !layer.followPath?.pathLayerId) continue
    if (particles.get(path)?.active === false) continue

    if (!isLayerTimelineProperty(layer, path, context) || !modifiers.has(path) && structural.test(path) || mode === 'transform' && !path.startsWith('transform.') && path !== 'opacity'
      || mode === 'animated' && !track || mode === 'selected' && !selectedTargets.has(prefix + path)) continue
    const value = modifiers.get(path) ?? particles.get(path)?.value ?? (context.kind === 'content' && definition?.readContentTimelineValue
      ? definition.readContentTimelineValue(layer, path) : readPropertyPath(layer, path))
    let sample = value === undefined ? track?.keyframes[0]?.value ??
      (path.startsWith('particleEmitter.emitter.area.') ? schema?.defaultValue : undefined) : value
    const coordinate = splineCoordinateAddress(path)
    if (coordinate) {
      const record = layer.spline?.[coordinate.family][coordinate.id]
      if (!record || record.locked) continue
      const handle = coordinate.family === 'handles' ? layer.spline?.handles[coordinate.id] : undefined
      if (handle && layer.spline?.points[handle.pointId]?.locked) continue
      if (!coordinate.component && isVec2(sample)) sample = { x: sample.x, y: sample.y }
    }
    if (!supported(sample) && !(context.kind === 'content' && isJointQuaternionTarget(path) && isUnitQuaternion(sample))) continue
    const family = schema?.animationValueType ?? schema?.valueType
    if (family === 'color' && !parseAnimatableColor(sample) || family === 'vec2' && !isVec2(sample)
      || family === 'boolean' && typeof sample !== 'boolean' || family === 'string' && typeof sample !== 'string'
      || ['number', 'angle', 'percent'].includes(family ?? '') && typeof sample !== 'number') continue
    try { assertTrackValues({ target: prefix + path, keyframes: [{ id: 'validation', timeMs: 0, value: sample, easing: { type: 'linear' } }] }, sample) }
    catch { continue }
    result.push({ path, value: sample, track })
  }
  return result
}

/** Report driven inputs rather than writing an evaluated effect back to source.
 * A supported explicit Bake/Convert stays a separate user operation. */
export function drivenChannelReason(scene: ChronoScene, layer: Layer, path: string, track?: Track, options: { ignorePropertyExpression?: boolean } = {}): string | null {
  if (!options.ignorePropertyExpression && Object.keys(layer.propertyExpressions?.fields ?? {}).some(target => propertyPathsOverlap(target, path))) return 'A live expression drives this input; bake or explicitly convert it first.'
  if (track?.controller && track.controller.type !== 'keyframe') return 'Procedural controller: bake or convert it first.'
  if (track?.easeCurve || track?.timeWarp || track?.multiplierCurve || track?.modifiers?.some(item => item.enabled)
    || track?.keyframes.some(key => key.segmentModifiers?.some(item => item.enabled))) return 'Modifiers/time remapping: bake this channel first.'
  if (Object.keys(layer.paramBindings ?? {}).some(input => propertyPathsOverlap(input, path))
    || scene.bindings.some(binding => binding.target.type === 'layerProperty' && binding.target.layerId === layer.id && propertyPathsOverlap(binding.target.property, path))
    || scene.parameterWires?.some(wire => wire.enabled && wire.target.layerId === layer.id && propertyPathsOverlap(wire.target.propertyPath, path))) return 'A binding or wire drives this input.'
  if (layer.followPath && ['transform.x', 'transform.y', ...(layer.followPath.orientToPath ? ['transform.rotationDeg'] : [])].includes(path)
    || layer.motionPath && ['transform.x', 'transform.y', 'transform.rotationDeg'].includes(path)) return 'Path-driven transform: key the path controls or bake first.'
  return null
}
