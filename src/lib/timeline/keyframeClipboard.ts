import type { ChronoScene, Keyframe } from '../types'
import { nextKfId } from '../defaults'
import type { KfInsertion } from '../editor/commands-keyframe'
import { resolveSelectedKeyframes, type SelectedKeyframe } from './keyframeSelection'

export interface KeyframeClipboardEntry {
  timelineId: string
  target: string
  kf: Keyframe
  relativeMs: number
}

/** Copy only the active animation and keep relative timing across tracks. */
export function collectKeyframeClipboard(
  scene: ChronoScene,
  timelineId: string | null,
  selectedIds: ReadonlySet<string>,
): KeyframeClipboardEntry[] {
  return copySelectedKeys(resolveSelectedKeyframes(scene, timelineId, selectedIds))
}

/** Preserve sub-frame offsets, easing and tangents on a detached clipboard. */
export function copySelectedKeys(selected: SelectedKeyframe[]): KeyframeClipboardEntry[] {
  if (selected.length === 0) return []
  const minTime = Math.min(...selected.map(({ kf }) => kf.timeMs))
  return selected.map((entry) => ({
    ...entry,
    kf: structuredClone(entry.kf),
    relativeMs: entry.kf.timeMs - minTime,
  }))
}

/** Plan a single paste at the requested local time. Validate destinations
 * before dispatch and preserve source identities as authoring lineage. */
export function clipboardInsertions(scene: ChronoScene, entries: KeyframeClipboardEntry[], timelineId: string | null,
  timeMs: number, targets?: ReadonlySet<string>): KfInsertion[] {
  const taken = new Set(scene.timelines.flatMap(t => t.tracks.flatMap(track => track.keyframes.map(k => k.id))))
  return entries.map(entry => {
    if (targets && !targets.has(entry.target)) throw new Error('A copied channel is outside the current selection. Nothing was pasted.')
    const destination = timelineId ?? entry.timelineId
    const timeline = scene.timelines.find(t => t.id === destination)
    if (timeline?.tracks.filter(track => track.target === entry.target).length !== 1)
      throw new Error('A copied track is missing or ambiguous in the destination timeline. Nothing was pasted.')
    let id = nextKfId()
    while (taken.has(id)) id = nextKfId()
    taken.add(id)
    return { copiedFrom: ['key', entry.timelineId, entry.target, entry.kf.id],
      timelineId: destination, target: entry.target, kf: { ...entry.kf, id, timeMs: timeMs + entry.relativeMs } }
  })
}
