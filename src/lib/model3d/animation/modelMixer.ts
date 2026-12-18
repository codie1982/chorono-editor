import { nextKfId, newTimeline } from '../../defaults'
import { evaluateTrack, type OverrideMap } from '../../evaluator'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import type { AnimatableValue, ChronoScene, Layer, Timeline } from '../../types'
import { interpolateAnimatableValues } from '../../animation/typedValues'
import { modelChannels, readModelChannelValue } from './modelChannels'

export interface MixerStrip {
  clipId: string
  startMs: number
  inMs: number
  outMs: number
  speed: number
  repeats: number
  fadeMs: number
  curve: 'linear' | 'smooth'
  /** Exact paths, including stable joint or face role. Omit for all keyed channels. */
  mask?: string[]
}
export interface ModelMix {
  strips: MixerStrip[]
  root: 'scene' | 'clip'
}

/** Compile one transient assembly of private clips. Later strips override
 * earlier ones only inside their time range and mask. Times in ms, speed
 * in source seconds per output second. Neither source nor playhead changes.
 * An exact repeat boundary starts the next cycle except for the final key. */
export function prepareModelMix(layer: Layer, clips: readonly Timeline[], mix: ModelMix) {
  if (!mix.strips.length || mix.strips.length > 32 || !['scene', 'clip'].includes(mix.root))
    throw Error('Choose 1–32 strips and a root motion owner.')
  const allowed = new Set(modelChannels(layer.model3d))
  const base: OverrideMap = new Map()
  const strips = mix.strips.map((s) => {
    const clip = clips.find((c) => c.id === s.clipId)
    if (!clip) throw Error('Missing source clip. Rebind the strip.')
    const duration = ((s.outMs - s.inMs) * s.repeats) / s.speed,
      end = s.startMs + duration
    if (
      ![s.inMs, s.outMs, s.startMs, s.speed, s.fadeMs, end].every(Number.isFinite) ||
      s.inMs < 0 ||
      s.outMs > clip.durationMs ||
      s.startMs < 0 ||
      s.outMs <= s.inMs ||
      end > 86400000 ||
      s.speed <= 0 ||
      s.speed > 16 ||
      !Number.isInteger(s.repeats) ||
      s.repeats < 1 ||
      s.repeats > 100 ||
      s.fadeMs < 0 ||
      s.fadeMs > duration ||
      !['linear', 'smooth'].includes(s.curve)
    )
      throw Error('Invalid trim, repeat, speed or transition duration.')
    const mask = s.mask && new Set(s.mask)
    const keyed = new Set<string>()
    const tracks = clip.tracks.filter((track) => {
      const address = parseTrackTarget(track.target)
      if (!address || address.entityId !== layer.id || !allowed.has(address.propertyPath))
        throw Error('Incompatible rig or clip owner.')
      const path = address.propertyPath
      if (!track.keyframes.length) return false
      keyed.add(path)
      if (mask && !mask.has(path)) return false
      if (mix.root === 'scene' && /^model3d\.(?:content\.instances\.[^.]+\.)?position\./.test(path)) return false
      const value = readModelChannelValue(layer, path) as AnimatableValue | undefined
      if (value === undefined) throw Error('Missing channel base. Rebind the rig.')
      base.set(track.target, value)
      return true
    })
    if (mask && (!mask.size || s.mask!.some((path) => !keyed.has(path))))
      throw Error('Missing keyed joint or channel in mixer mask.')
    return { s, tracks, end }
  })
  const durationMs = Math.max(...strips.map((item) => item.end))
  /** Absolute seek with no accumulated root displacement. At the shared
   * endpoint the incoming strip wins. Unowned channels retain their base. */
  function sample(timeMs: number) {
    if (!Number.isFinite(timeMs) || timeMs < 0 || timeMs > durationMs) throw Error('Time outside the mix.')
    const result = new Map(base)
    for (const { s, tracks, end } of strips) {
      if (timeMs < s.startMs || timeMs > end) continue
      const elapsed = timeMs - s.startMs
      const local = timeMs === end ? s.outMs : s.inMs + ((elapsed * s.speed) % (s.outMs - s.inMs))
      const t = s.fadeMs ? Math.min(1, elapsed / s.fadeMs) : 1
      const alpha = s.curve === 'smooth' ? t * t * (3 - 2 * t) : t
      for (const track of tracks) {
        const from = result.get(track.target)!,
          to = evaluateTrack(track, local)
        if (to === null) continue
        result.set(
          track.target,
          typeof from === 'boolean'
            ? alpha < 0.5
              ? from
              : to
            : interpolateAnimatableValues(from, to, alpha, track.target)
        )
      }
    }
    return result
  }
  return { sample, durationMs, channels: base.size }
}

/** Emit independent ordinary keys, including the final endpoint. Keep dense
 * intermediate frames transient and reject oversized work before sampling. */
export function bakeModelMix(scene: ChronoScene, mix: ModelMix, id: string, name: string, fps: number) {
  if (!id || !name.trim() || scene.timelines.some((t) => t.id === id)) throw Error('Choose a new clip ID and name.')
  const { sample, durationMs, channels } = prepareModelMix(scene.layers[0], scene.timelines, mix)
  const frames = Math.ceil((durationMs * fps) / 1000)
  if (!channels || !Number.isFinite(fps) || fps < 1 || fps > 120 || durationMs < 1 || (frames + 1) * channels > 6000)
    throw Error('Bake 1–120 fps, at least one channel and at most 6000 keys.')
  const tracks: Timeline['tracks'] = Array.from(sample(0).keys(), (target) => ({ target, keyframes: [] }))
  for (let i = 0; i <= frames; i++) {
    const timeMs = i === frames ? durationMs : (i * 1000) / fps,
      values = sample(timeMs)
    for (const track of tracks)
      track.keyframes.push({ id: nextKfId(), timeMs, value: values.get(track.target)!, easing: { type: 'linear' } })
  }
  const clip = { ...newTimeline(), id, name: name.trim(), autoplay: false, durationMs, tracks }
  return {
    ...scene,
    timelines: [...scene.timelines, clip],
    initialState: { ...scene.initialState, activeClipId: id },
  }
}
