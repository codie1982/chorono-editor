import type { ModelVector } from '../content/types'
import type { Model3DData } from '../types'

export interface FootContact {
  id: string
  mode: 'free' | 'plant' | 'slide'
  startMs: number
  endMs: number
  /** Optional ramp from FK at a new contact. Missing keeps the hard onset. */
  engageMs?: number
  releaseMs: number
  weight: number
  sole: number
  /** Compensate IK-induced rotation at the tip, keeping the sampled FK
   * orientation in world space. Does not align to a sloped platform. */
  preserveOrientation?: boolean
  anchor: ModelVector
  destination?: ModelVector
  /** Omitted for the scene ground. Otherwise a stable native prop ID. */
  propId?: string
}

/** Validate non-overlapping half-open intervals on one IK chain. Anchors
 * use metres in model or prop space. Release occupies the tail of the span. */
export function assertFootContacts(items: readonly FootContact[], model?: Model3DData) {
  const vector = (v?: ModelVector) => v && [v.x, v.y, v.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 10)
  if (!Array.isArray(items) || items.length > 128) throw Error('At most 128 foot contacts.')
  const seen = new Set<string>()
  let end = 0
  for (const item of items) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id ||
      item.id.length > 128 ||
      seen.has(item.id) ||
      !['plant', 'free', 'slide'].includes(item.mode) ||
      (item.preserveOrientation !== undefined && typeof item.preserveOrientation !== 'boolean') ||
      !vector(item.anchor) ||
      ((item.mode === 'slide' || item.destination !== undefined) && !vector(item.destination)) ||
      ![item.startMs, item.endMs, item.weight, item.sole, item.releaseMs].every(Number.isFinite) ||
      item.startMs < end ||
      item.endMs <= item.startMs ||
      item.endMs > 86400000 ||
      item.weight < 0 ||
      item.weight > 1 ||
      item.sole < 0 ||
      item.sole > 10 ||
      item.releaseMs < 0 ||
      (item.engageMs !== undefined && (!Number.isFinite(item.engageMs) || item.engageMs < 0)) ||
      (item.engageMs ?? 0) + item.releaseMs > item.endMs - item.startMs
    )
      throw Error('Check contact IDs, anchors, range order, engagement and release time.')
    if (
      item.propId !== undefined &&
      (typeof item.propId !== 'string' ||
        !item.propId ||
        (model && !model.modeling?.objects.some((o) => o.id === item.propId)))
    )
      throw Error('Rebind the missing contact prop.')
    seen.add(item.id)
    end = item.endMs
  }
}

/** A stateless cue list, one identity per plant. A transport can consume
 * (previous,current] without firing again on paused or reverse seeks. */
export function contactCues(rows: readonly FootContact[], after = -1, through = Infinity) {
  return rows
    .filter((r) => r.mode === 'plant' && r.startMs > after && r.startMs <= through)
    .map(({ id, startMs }) => ({ id, timeMs: startMs }))
}

/** Sample from absolute clip time with no history. Linear onset and release
 * cannot overlap. Free and gaps leave FK untouched, slides stay prop-local. */
export function sampleFootContact(rows: readonly FootContact[], timeMs: number) {
  const r = rows.find((r) => r.startMs <= timeMs && timeMs < r.endMs)
  if (!r || r.mode === 'free') return
  const t = (timeMs - r.startMs) / (r.endMs - r.startMs)
  const axis = (k: keyof ModelVector) =>
    r.anchor[k] + (r.mode === 'slide' ? t * (r.destination![k] - r.anchor[k]) : 0)
  return {
    id: r.id,
    propId: r.propId,
    preserveOrientation: r.preserveOrientation,
    x: axis('x'),
    y: axis('y') + r.sole,
    z: axis('z'),
    weight: r.weight * Math.min(1, r.engageMs ? (timeMs-r.startMs)/r.engageMs : 1,
      r.releaseMs ? (r.endMs-timeMs)/r.releaseMs : 1),
  }
}
