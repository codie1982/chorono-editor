import { parseAnimatableColor } from '../color/ColorValue'
import type { GradientFill, Layer } from '../types'
import type { PropertySchema } from '../registry/PropertySchema'

const stopId = /^g[0-9]+$/
const address = /^(style\.(?:fill|stroke)\.gradient|text\.gradient)\.(?:stops\.(g[0-9]+)\.(offset|midpoint|opacity|color)|angle)$/

/** Give legacy stops deterministic local names without dirtying source. Explicit
 * names survive crossings, insertions and copies under a different layer id. */
export function identifiedGradient(gradient: GradientFill): GradientFill {
  const taken = new Set(gradient.stops.map(s => s.id).filter(id => id && stopId.test(id)))
  if (taken.size === gradient.stops.length) return gradient
  const seen = new Set<string>()
  let next = 0
  return { ...gradient, stops: gradient.stops.map(stop => {
    if (stop.id && taken.has(stop.id) && !seen.has(stop.id)) {
      seen.add(stop.id)
      return stop
    }
    while (taken.has('g' + next)) next++
    return { ...stop, id: 'g' + next++ }
  }) }
}

/** Borrow the source ramp even when a paint is temporarily disabled. */
function ramp(layer: Layer, prefix: string) {
  return prefix === 'text.gradient' ? layer.text?.gradient :
    prefix === 'style.fill.gradient' ? layer.style?.fill?.gradient : layer.style?.stroke?.gradient
}

/** Resolve an ID path to the current dense slot for this source only. Never
 * treat a missing stop as an array index or synthesize an absent gradient. */
export function gradientChannel(layer: Layer, path: string) {
  const match = address.exec(path)
  if (!match) return
  const [,prefix,id,key] = match
  const source = ramp(layer, prefix)
  if (!source?.stops) return
  if (!id) return { path, value: source.angle ?? 0, min: undefined, max: undefined }
  const stops = identifiedGradient(source).stops
  const index = stops.findIndex(stop => stop.id === id)
  if (index < 0) return
  const stop = stops[index]
  const value = key === 'color' ? stop.color : key === 'offset' ? stop.offset :
    key === 'opacity' ? stop.opacity ?? 100 : stop.midpoint ?? .5
  return { path: prefix + '.stops.' + index + '.' + key, value, min: key === 'midpoint' ? .001 : 0,
    max: key === 'midpoint' ? .999 : key === 'opacity' ? 100 : 1 }
}

/** Publish only effective inspector controls. Offsets and mix positions use
 * 0..1 source units, opacity uses percent and angle uses degrees. */
export function gradientChannels(layer: Layer): PropertySchema[] {
  const result: PropertySchema[] = []
  for (const [prefix, group] of [['style.fill.gradient','Fill'],['style.stroke.gradient','Stroke'],['text.gradient','Text']] as const) {
    if (group === 'Fill' && layer.style?.fill?.type !== 'gradient' ||
      group === 'Stroke' && layer.style?.stroke?.type && layer.style.stroke.type !== 'gradient') continue
    const source = ramp(layer, prefix)
    if (!source?.stops || source.stops.length < 2) continue
    const stops = identifiedGradient(source).stops
    const end = Math.max(...stops.map(stop => stop.offset))
    if (source.type !== 'radial') result.push({ path: prefix + '.angle', id: prefix + '.angle',
      label: group + ' gradient angle', valueType: 'angle', defaultValue: 0, group, animatable: true })
    stops.forEach((stop, i) => {
      for (const key of ['color','offset','opacity','midpoint']) {
        if (key === 'midpoint' && stop.offset >= end) continue
        const path = prefix + '.stops.' + stop.id + '.' + key
        result.push({ path, id: path, label: group + ' stop ' + (i + 1) + ' ' + key, group,
          valueType: key === 'color' ? 'color' : 'number', animatable: true,
          ...(key === 'color' ? { defaultValue: '#000000' } : key === 'opacity' ? { min: 0, max: 100, defaultValue: 100 } :
            key === 'offset' ? { min: 0, max: 1, defaultValue: i / (stops.length - 1) } : { min: .001, max: .999, defaultValue: .5 }) })
      }
    })
  }
  return result
}

/** Reject missing, inactive and noncanonical ramp targets at authoring
 * boundaries, before a Timeline can be created or mutated. */
export function assertGradientKey(layer: Layer, path: string, value: unknown) {
  if (!/^(style\.(fill|stroke)|text)\.gradient\./.test(path)) return
  const field = gradientChannels(layer).find(item => item.path === path)
  if (!field) throw new Error('Unknown or inactive gradient channel. Use a stable stop ID from describe_layer.')
  if (field.valueType === 'color' ? !parseAnimatableColor(value) :
    typeof value !== 'number' || !Number.isFinite(value) || value < (field.min ?? -Infinity) || value > (field.max ?? Infinity))
    throw new Error('Invalid gradient key for ' + path)
}

/** Return prefixes for deleted stops only. Turning paint off keeps tracks. */
export function deletedGradientStops(before: Layer, after: Layer) {
  const deleted: string[] = []
  for (const prefix of ['style.fill.gradient','style.stroke.gradient','text.gradient']) {
    const prev = ramp(before, prefix), next = ramp(after, prefix)
    if (!prev?.stops || !next?.stops || prev.stops === next.stops) continue
    const kept = new Set(identifiedGradient(next).stops.map(stop => stop.id))
    for (const stop of identifiedGradient(prev).stops) if (!kept.has(stop.id))
      deleted.push('layers.' + before.id + '.' + prefix + '.stops.' + stop.id + '.')
  }
  return deleted
}
