import { filmLimits } from './film/fields'
import { animatableColorToCss, parseAnimatableColor } from '../color/ColorValue'
import type { Layer } from '../types'
import { defaultEffectFor, PLUGIN_EFFECT_TYPES, type PluginEffectType } from './defaultPluginEffect'

export const effectParameterLimits: Readonly<Record<string, readonly [number, number]>> = {
  ...filmLimits, radius: [0, 50], blur: [0, 50], offsetX: [-50, 50], offsetY: [-50, 50],
  opacity: [0, 1], intensity: [0, 1], strength: [0, 1], innerStop: [0, 1],
}

export const EFFECT_PARAMETER_PATH_PREFIX = 'effectsChainById.'

/** Describe existing built-in slot settings by stable ID. Pixel fields and ratios
 * keep their native units. Slot ordering and structural fields are separate. */
export function effectParameterChannels(layer: Layer) {
  if (layer.type === 'audio' || layer.mesh2d?.spatial || layer.mesh2d?.spatialOperations?.length) return []
  return (layer.effectsChain ?? []).flatMap(row => {
    if (!/^[\w-]{1,128}$/.test(row.id) || !PLUGIN_EFFECT_TYPES.some(type => type === row.type)) return []
    const defaults = defaultEffectFor(row.type as PluginEffectType, row.id).params
    return Object.entries(defaults).flatMap(([field, fallback]) => {
      const limits = effectParameterLimits[field]
      if (!limits && field !== 'color') return []
      const value = row.params[field] ?? fallback
      if (limits ? typeof value !== 'number' || !Number.isFinite(value) : !parseAnimatableColor(value)) return []
      return [{ row, field, path: EFFECT_PARAMETER_PATH_PREFIX + row.id + '.params.' + field, value,
        min: limits?.[0], max: row.type === 'innerGlow' && field === 'radius' ? 80 : limits?.[1] }]
    })
  })
}

/** Resolve a stable ID path against the current slot list. */
export function effectParameterChannel(layer: Layer, path: string) {
  return path.startsWith(EFFECT_PARAMETER_PATH_PREFIX) ? effectParameterChannels(layer).find(channel => channel.path === path) : undefined
}

/** Apply a validated override to one render-owned slot. Unresolved IDs and
 * incompatible values keep the authored fallback. Reordering preserves identity. */
export function sampleEffectParameter(layer: Layer, path: string, sample: unknown): Layer {
  const channel = effectParameterChannel(layer, path)
  if (!channel) return layer
  const color = channel.field === 'color' ? parseAnimatableColor(sample) : undefined
  const value = color ? animatableColorToCss(color) : channel.min !== undefined && channel.max !== undefined
    && typeof sample === 'number' && Number.isFinite(sample)
    ? Math.max(channel.min, Math.min(channel.max, sample)) : undefined
  if (value === undefined || value === channel.value) return layer
  const { row, field } = channel
  return { ...layer, effectsChain: layer.effectsChain!.map(effect =>
    effect === row ? { ...effect, params: { ...effect.params, [field]: value } } : effect) }
}
