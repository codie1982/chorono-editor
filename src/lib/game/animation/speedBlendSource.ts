import type { Timeline } from '../../types'
import type { ChronoSpeedBlend } from '../../types/statemachine-chorono'

export const GAME_SPEED_BLEND_MAX_POINTS = 16
export const GAME_SPEED_BLEND_MAX_SPEED = 32768

/** A graph may reopen with broken references for repair. Play and source
 * commands require ordered distinct points and infinite forward gait loops. */
export function gameSpeedBlendIssue(value: unknown, clipFor: (id: string) => Timeline | undefined): string | undefined {
  const blend = value as Partial<ChronoSpeedBlend> | null
  if (!blend || blend.version !== 1 || !Array.isArray(blend.samples) || blend.samples.length < 2
    || blend.samples.length > GAME_SPEED_BLEND_MAX_POINTS) {
    return `Speed Blend requires 2–${GAME_SPEED_BLEND_MAX_POINTS} speed points.`
  }
  const ids = new Set<string>()
  let previous = -1
  for (const sample of blend.samples) {
    if (!sample || !Number.isFinite(sample.speed) || sample.speed <= previous || sample.speed > GAME_SPEED_BLEND_MAX_SPEED
      || (previous < 0 && sample.speed !== 0)) return 'Use distinct ascending speed points starting at 0 du/s.'
    if (typeof sample.timelineId !== 'string' || ids.has(sample.timelineId)) return 'Choose a distinct 2D timeline for every speed point.'
    const clip = clipFor(sample.timelineId)
    if (!clip) return `Speed Blend at ${sample.speed} du/s uses missing or duplicate timeline "${sample.timelineId}".`
    if (sample.speed > 0 && (!clip.loop || clip.loopCount || clip.pingPong)) {
      return `Timeline "${sample.timelineId}" needs an unbounded forward loop for a moving speed point.`
    }
    ids.add(sample.timelineId)
    previous = sample.speed
  }
}
