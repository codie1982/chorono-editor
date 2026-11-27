import type { Layer, Timeline, Track } from '../../types'
import { LayerTrackIndex } from '../LayerTrackIndex'
import { editorSoloScope } from '../../scene/visibility/editorSoloScope'
import { buildEditorLayerRows, selectedBranchIds, type EditorLayerRow } from '../../scene/hierarchy/editorLayerRows'
import { layerTimelineTracks } from '../authoring/timelinePropertyScope'
import { assertTimelineContext, SCENE_TIMELINE_CONTEXT, type TimelineAuthoringContext } from '../authoring/TimelineAuthoringContext'

export interface TimelineLayerRow extends EditorLayerRow {
  readonly tracks: readonly Track[]
  readonly timelineEligible: boolean
  readonly showTracks: boolean
}
export interface TimelineLayerRowsOptions {
  /** Hard UI isolation; outside solo and Find cannot enlarge it. */
  readonly layerScope?: ReadonlySet<string> | null
  readonly collapsedIds?: ReadonlySet<string>
  readonly filter?: string
  readonly selectedOnly?: boolean
  readonly selectedId?: string | null
  readonly selectedIds?: ReadonlySet<string>
  readonly animatedOnly?: boolean
  readonly revealIds?: readonly string[]
  /** Desktop uses the timeline for layer management even outside membership. */
  readonly showUnassigned?: boolean
  readonly trackIndex?: LayerTrackIndex
  /** Active host scope; structural ancestors never gain content edit authority. */
  readonly context?: TimelineAuthoringContext
}

/** Timeline adapter of the common editor hierarchy. Timeline membership and
 * routed/global audio remain eligibility constraints; hidden/inactive objects
 * stay editable. Solo, text/property search and selected-branch union select
 * matches; ancestors remain structural rows. Find can display an excluded path
 * but never authors membership or permits editing foreign audio in this timeline.
 * Own property rows are exposed for matches or explicitly found eligible layers,
 * not unrelated context ancestors. Internal feature tracks are excluded from
 * both property rows and animated/search matching, never from saved source.
 * Borrows source, returns caller-owned rows; Curve and Dope Sheet share it.
 */
export function buildTimelineLayerRows(layers: readonly Layer[], timeline: Timeline | null, options: TimelineLayerRowsOptions = {}) {
  const context = options.context ?? SCENE_TIMELINE_CONTEXT
  assertTimelineContext({ layers, timelines: timeline ? [timeline] : [] }, timeline?.id ?? '', context)
  const tracks = options.trackIndex ?? new LayerTrackIndex(timeline?.tracks ?? [])
  const visibleTracks = new Map(layers.map(layer => [layer.id, layerTimelineTracks(layer, tracks.forLayer(layer.id), context)]))
  const membership = timeline?.layerIds === undefined ? null : new Set(timeline.layerIds)
  const eligible = new Set(layers.filter(layer =>
    (!options.layerScope || options.layerScope.has(layer.id)) &&
    (context.kind === 'scene' || layer.id === context.ownerLayerId) &&
    (layer.type !== 'audio' || !layer.audio?.timelineId || layer.audio.timelineId === timeline?.id) &&
    (!membership || membership.has(layer.id) || layer.type === 'audio' && !layer.audio?.timelineId)).map(layer => layer.id))
  const solo = options.layerScope ? null : editorSoloScope(layers), query = (options.filter ?? '').trim().toLowerCase()
  const selected = options.selectedOnly ? selectedBranchIds(layers, options.selectedId ?? null, options.selectedIds) : null
  const matches = new Set(layers.filter(layer =>
    (eligible.has(layer.id) || options.showUnassigned) && (options.showUnassigned || !solo || solo.has(layer.id)) &&
    (!selected || selected.has(layer.id)) &&
    (!options.animatedOnly || visibleTracks.get(layer.id)!.some(track => track.keyframes.length > 0)) &&
    (!query || layer.name.toLowerCase().includes(query) || layer.type.toLowerCase().includes(query) || visibleTracks.get(layer.id)!.some(track => track.target.toLowerCase().includes(query))))
    .map(layer => layer.id))
  const revealed = new Set(options.revealIds)
  const rows: TimelineLayerRow[] = buildEditorLayerRows(layers, { matches, collapsedIds: options.collapsedIds, revealIds: options.revealIds, layerScope: options.layerScope }).map(row => {
    const timelineEligible = eligible.has(row.layer.id)
    const showTracks = timelineEligible && (matches.has(row.layer.id) || revealed.has(row.layer.id))
    return { ...row, timelineEligible, showTracks, tracks: showTracks ? visibleTracks.get(row.layer.id)! : [] }
  })
  return { rows, matches, eligible }
}
