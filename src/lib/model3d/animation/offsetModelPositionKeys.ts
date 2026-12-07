import type { Layer, Timeline } from '../../types'
import { assertModelChannelValue, readModelChannelValue, writeModelChannelValue } from './modelChannels'

/** Translate edited position channels in the active 3D clip by the
 * sampled-to-requested delta. Base and keyed values use each channel's own
 * units. Keep existing key IDs, times and easing, and leave other clips and
 * objects untouched. Validate every resulting value before returning either
 * source patch. A source camera's coupled aim move also offsets its target
 * keys, preserving orientation. Other tracks require explicit key authoring. */
export function offsetModelPositionKeys(layer: Layer, base: Layer, sampled: Layer, timeline: Timeline, editedPaths: readonly string[]) {
  const edits = new Set(editedPaths)
  const prefix = `layers.${base.id}.`
  let nextLayer = layer
  let changed = false
  const tracks = timeline.tracks.map(track => {
    if (!track.target.startsWith(prefix) || !track.keyframes.length) return track
    const path = track.target.slice(prefix.length)
    if (!edits.has(path)) return track
    const coupledAim = /^model3d\.sceneObjects\.objectsById\.[^.]+\.target\.[xyz]$/.test(path)
      && edits.has(path.replace(/\.target\.([xyz])$/, '.position.$1'))
    if (!/\.position\.[xyz]$/.test(path) && !coupledAim) throw new Error('Turn on Auto Key or edit this animated channel in the Timeline.')
    const requested = readModelChannelValue(layer, path)
    const before = readModelChannelValue(sampled, path)
    const authored = readModelChannelValue(base, path)
    if (typeof requested !== 'number' || typeof before !== 'number' || typeof authored !== 'number')
      throw new Error('This position track does not have a numeric base value.')
    const delta = requested - before
    const shift = (value: unknown) => {
      if (typeof value !== 'number') throw new Error('This position track contains a non-numeric key.')
      const next = value + delta
      assertModelChannelValue(path, next, layer.model3d)
      return next
    }
    nextLayer = writeModelChannelValue(nextLayer, path, shift(authored))
    changed = true
    return { ...track, keyframes: track.keyframes.map(key => ({ ...key, value: shift(key.value) })) }
  })
  return { layer: nextLayer, timeline: changed ? { ...timeline, tracks } : timeline }
}
