import type { AnimatableValue, ChronoScene, Layer, Track } from '../types'
import { parseTrackTarget } from '../timeline/TrackTargetParser'
import { geometryModifierRegistry } from './builtins'
import type { ModifierField, ModifierRecord } from './types'

const addressPattern = /^modifierStack\.([\w-]{1,128})\.settings\.([\w-]+)$/
type ParameterValue = number | string | boolean

interface ModifierParameterChannel {
  path: string
  record: ModifierRecord
  field: ModifierField
  label: string
  value: ParameterValue
}

/** Address a layer-local stage by its immutable ID. Array position, display
 * name and generated topology are independent of this Timeline address. */
export function modifierParameterPath(modifierId: string, field: string): string {
  return `modifierStack.${modifierId}.settings.${field}`
}

/** Resolve only exact Timeline parameter addresses, never structural paths. */
export function modifierParameterAddress(path: string): { modifierId: string; field: string } | null {
  const match = addressPattern.exec(path)
  return match ? { modifierId: match[1], field: match[2] } : null
}

function validSetting(field: ModifierField, value: unknown): value is ParameterValue {
  if (field.kind === 'number') return typeof value === 'number' && Number.isFinite(value)
    && (!field.integer || Number.isInteger(value)) && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
  if (field.kind === 'boolean') return typeof value === 'boolean'
  return field.kind === 'select' && typeof value === 'string' && !!field.options?.some(option => option.value === value)
}

function channelForField(record: ModifierRecord, field: ModifierField, modifierLabel: string): ModifierParameterChannel | null {
  if (field.structural) return null
  const value = record.settings[field.key] ?? field.animationDefault
  return validSetting(field, value)
    ? { record, field, path: modifierParameterPath(record.id, field.key), value, label: `${record.name ?? modifierLabel} · ${field.label}` }
    : null
}

/** Resolve one exact registered scalar setting. Geometry scope arrays, assets
 * and arbitrary text are excluded. Instances retain their authored source. */
export function modifierParameterChannel(layer: Layer, path: string): ModifierParameterChannel | null {
  const address = modifierParameterAddress(path)
  if (!address || layer.instanceOf) return null
  const record = layer.modifierStack?.modifiers.find(item => item.id === address.modifierId)
  if (!record) return null
  const descriptor = geometryModifierRegistry.get(record.type).descriptor
  const field = descriptor.fields.find(item => item.key === address.field)
  return field ? channelForField(record, field, descriptor.label) : null
}

/** Enumerate owned channels in stack order, then descriptor order. Disabled
 * stages retain their keys so enabling them again restores their animation. */
export function modifierParameterChannels(layer: Layer): ModifierParameterChannel[] {
  if (layer.instanceOf || !layer.modifierStack) return []
  return layer.modifierStack.modifiers.flatMap(record => {
    const descriptor = geometryModifierRegistry.get(record.type).descriptor
    return descriptor.fields.flatMap(field => {
      const channel = channelForField(record, field, descriptor.label)
      return channel ? [channel] : []
    })
  })
}

/** Clamp sampled easing overshoot to the declared domain. Integer counters and
 * seeds resolve to the nearest allowed integer. Boolean/enum tracks retain the
 * existing held interpolation, and invalid external overrides are skipped. */
export function sampleModifierParameter(channel: ModifierParameterChannel, sample: unknown): ParameterValue | undefined {
  const { field } = channel
  if (field.kind === 'number' && typeof sample === 'number' && Number.isFinite(sample)) {
    return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, field.integer ? Math.round(sample) : sample))
  }
  return validSetting(field, sample) ? sample : undefined
}

/** Resolve a full layer-local Timeline target without touching other namespaces. */
export function modifierParameterTarget(target: string): { layerId: string; path: string; modifierId: string } | null {
  if (!target.includes('.modifierStack.')) return null
  const parsed = parseTrackTarget(target)
  if (parsed?.entityType !== 'layer') return null
  const address = modifierParameterAddress(parsed.propertyPath)
  return address && { layerId: parsed.entityId, path: parsed.propertyPath, modifierId: address.modifierId }
}

/** Reject unsupported key values at the editor/portable-source boundary.
 * Playback rounding and clamping only apply to derived samples. */
export function assertModifierParameterKey(scene: ChronoScene, target: string, value: AnimatableValue): void {
  const address = modifierParameterTarget(target)
  if (!address) return
  const layer = scene.layers.find(item => item.id === address.layerId)
  const channel = layer && modifierParameterChannel(layer, address.path)
  if (!channel || !validSetting(channel.field, value)) throw new Error(`Invalid modifier key value for ${channel?.label ?? target}.`)
}

function hasSamples(track: Track): boolean {
  return !!track.keyframes.length || !!track.controller && track.controller.type !== 'keyframe'
}

/** Whether an output or stack collapse would discard an animated stage. */
export function hasModifierParameterAnimation(scene: ChronoScene, layerId?: string): boolean {
  return scene.timelines.some(timeline => timeline.tracks.some(track => {
    if (!hasSamples(track)) return false
    const address = modifierParameterTarget(track.target)
    return !!address && (layerId === undefined || address.layerId === layerId)
  }))
}

/** Portable source admits keys only while the exact stage and field exist. */
export function assertModifierParameterTracks(scene: ChronoScene): void {
  for (const timeline of scene.timelines) for (const track of timeline.tracks) {
    const address = modifierParameterTarget(track.target)
    if (!address) continue
    const layer = scene.layers.find(item => item.id === address.layerId)
    const channel = layer && modifierParameterChannel(layer, address.path)
    if (!channel) throw new Error(`Modifier animation target no longer exists: ${track.target}.`)
    if (track.controller && track.controller.type !== 'keyframe' && channel.field.kind !== 'number')
      throw new Error(`${channel.label} requires held keyframes.`)
    for (const key of track.keyframes) {
      if (!validSetting(channel.field, key.value)) throw new Error(`Invalid modifier key value for ${channel.label}.`)
    }
  }
}

/** Remove only tracks owned by the removed instances across every Timeline.
 * Unchanged timelines keep reference identity for history/React readers. */
export function removeModifierParameterTracks(scene: ChronoScene, layerId: string, ids: ReadonlySet<string>): ChronoScene['timelines'] {
  if (!ids.size) return scene.timelines
  let changed = false
  const timelines = scene.timelines.map(timeline => {
    const tracks = timeline.tracks.filter(track => {
      const address = modifierParameterTarget(track.target)
      return !address || address.layerId !== layerId || !ids.has(address.modifierId)
    })
    if (tracks.length === timeline.tracks.length) return timeline
    changed = true
    return { ...timeline, tracks }
  })
  return changed ? timelines : scene.timelines
}
