'use client'
import { wireTargetChannel } from '@/lib/wiring/WireAdmission'
import { timelineFrameSeek, visibleTimelineLineLeft } from '@/lib/timeline/viewport'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ChronoScene, Layer, Timeline, Keyframe, EasingType, TimelineSettings,
  TimelineSegment, TimelineMarker,
} from '@/lib/types'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { timelineTracksInScope } from '@/lib/timeline/authoring/timelinePropertyScope'
import { prepareClearKeyframes, type ClearKeyScope } from '@/lib/timeline/authoring/clearKeyframes'
import { applyKeyframeBatch } from '@/lib/timeline/authoring/keyframeBatch'
import { registerScopedActions } from '@/lib/shortcuts/scopedActions'
import { useTimelineAuthoring, type TimelineAuthoringControls } from './timeline/authoring/useTimelineAuthoring'
import { buildAddLayerMenu } from '@/components/layers/add/buildAddLayerMenu'
import { LayerPresetStagger } from './timeline/LayerPresetStagger'
import type { TimelineLayerEditing } from './timeline/TimelineLayerEditing'
import { TimelineTools } from './timeline/TimelineTools'
import { BulkEditPolicyControl } from './timeline/authoring/BulkEditPolicyControl'
import { SetKeyReview } from './timeline/authoring/SetKeyControls'
import { toast as authoringToast } from '@/lib/toast/toast'
import { isScalarNumericTrack } from '@/lib/animation/typedValues'
import { newTimeline, nextEventId, nextKfId, newTimelineSegment, newMarker } from '@/lib/defaults'
import {
  makeDeleteKfCmd, makeUpdateEasingCmd, makeBulkMoveKfCmd,
  makeUpdateKfValueCmd, makePasteKfCmd,
  makeMirrorTimingCmd, makeAlignToFrameCmd, makeBulkDeleteKfCmd,
  makeStaggerKeysCmd, makeScaleKeysCmd,
  type KfDeletion, type KfMove, type StaggerKfItem,
} from '@/lib/editor/commands-keyframe'
import {
  makeAddTimelineCmd, makeDeleteTimelineCmd,
  getTimelineDeletionBlockReason,
  makeAddEventCmd, makeDeleteEventCmd, makeUpdateEventCmd,
  makeAddMarkerCmd, makeDeleteMarkerCmd, makeUpdateMarkerCmd, makeMoveMarkerCmd,
  makeSetWorkAreaCmd,
  makeAddLayerToTimelineCmd, makeRemoveLayerFromTimelineCmd,
} from '@/lib/editor/commands-timeline'
import {
  makeAddSegmentCmd, makeDeleteSegmentCmd, makeUpdateSegmentCmd,
} from '@/lib/editor/commands-interactive'
import {
  makeSplitLayerCmd, makeTrimLayerCmd, makeShiftLayerCmd, makeUpdateLayerCmd,
} from '@/lib/editor/commands-layer'
import {
  makeSetOutOfRangeCmd, makeAddCurveModifierCmd, nextModifierId,
  makeSetTrackControllerCmd,
} from '@/lib/editor/commands-track'
import { defaultParametersFor } from '@/lib/types'
import type { CurveModifier, CurveModifierType, Track, TrackController } from '@/lib/types'
import { DEFAULT_WAVEFORM_PARAMS, DEFAULT_NOISE_PARAMS } from '@/lib/types'
import { cloneLayerForDuplicate } from '@/lib/defaults'
import { updateKfTimeMs, updateKfEasing } from '@/lib/timeline/keyframeOps'
import type { EasingDefinition } from '@/lib/types'
import ContextMenu, { useContextMenu } from '@/components/ui/ContextMenu'
import { buildKeyframeMenu, buildOutOfRangeSubmenu } from './timeline/keyframeMenuItems'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { useTimelineViewport }     from './timeline/hooks/useTimelineViewport'
import type { TimelineGhostSettings } from '@/lib/types/editor'
import { useKeyframeDrag, type DragSnapshot } from './timeline/hooks/useKeyframeDrag'
import TimelineRuler           from './timeline/TimelineRuler'
import TimelineToolbar         from './timeline/TimelineToolbar'
import TrackToolBar            from './timeline/TrackToolBar'
import TimelineStatusBar       from './timeline/TimelineStatusBar'
import TimelineMinimap         from './timeline/TimelineMinimap'
import LayerTimelineSection    from './timeline/LayerTimelineSection'
import SegmentStrip            from './timeline/SegmentStrip'
import EventStrip              from './timeline/EventStrip'
import { TimelineEventDialog } from './timeline/TimelineEventDialog'
import SegmentModal            from './modals/SegmentModal'
import StaggerKeysModal, { type StaggerPreviewItem } from './modals/StaggerKeysModal'
import { useTimelineKeyScale } from './timeline/hooks/useTimelineKeyScale'
import ScaleHandlesOverlay     from './timeline/ScaleHandlesOverlay'
import KeyframeSpreadsheet, { type KeyframeSheetRow } from './timeline/KeyframeSpreadsheet'
import MarkerOverlay              from './timeline/MarkerOverlay'
import WorkAreaOverlay            from './timeline/WorkAreaOverlay'
import { modifierParameterChannels } from '@/lib/modifiers/parameterAnimation'
import { ANIMATABLE_PROPERTIES, isPropertyAnimatableOn } from '@/lib/types'
import { makeAddAnimationCmd } from '@/lib/timeline/addAnimationCommand'
import { toast } from '@/lib/toast/toast'
import { makeMoveAudioClipCmd, makePatchAudioClipCmd, makeTrimAudioClipCmd, makeSplitAudioClipCmd } from '@/lib/editor/commands-audio'
import { resolveAudioClipWindow } from '@/lib/audio/audioClip'
import { LayerTrackIndex } from '@/lib/timeline/LayerTrackIndex'
import { RowLayout } from '@/lib/editor/virtualization/RowLayout'
import { WindowedRows } from '@/components/virtualization/WindowedRows'
import { useRowWindow } from '@/components/virtualization/useRowWindow'
import { selectedBranchIds } from '@/lib/scene/hierarchy/editorLayerRows'
import { useTimelineHierarchy } from './timeline/hooks/useTimelineHierarchy'
import { useSelectedLayerReveal } from './layerHierarchy/useSelectedLayerReveal'
import TrackBakeDialog from './timeline/baking/TrackBakeDialog'
import type { TimelineRevealRequest } from '@/lib/timeline/hierarchy/TimelineRevealRequest'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import SubtreeOperationsToolbar from './layerHierarchy/SubtreeOperationsToolbar'
import { FindSelectedButton, FoundSelectionNotice } from './layerHierarchy/FindSelectedControls'
import { useTimelineMarquee } from './timeline/hooks/useTimelineMarquee'
import { headerHeight, timelineKeysInBox, timelineSectionHeight } from './timeline/layout/timelineRows'

// Preset palette for the layer "Color Label" submenu. `hex: null` clears
// the label. Same set is used by the LayerPanel-side picker so a layer
// dragged across panels keeps a consistent colour identity.
// Modifier types with shipped evaluators. Used by the track-header
// context menu's "+ Add Modifier ▸" submenu. BL-50 procedural controllers
// add no new types — this set is complete for BL-46..BL-49.
const BL46_MODIFIER_TYPES: CurveModifierType[] = [
  // Foundation (BL-46)
  'sine', 'pulse', 'quantize', 'offset', 'scale', 'clamp',
  // Noise pack (BL-47)
  'noise', 'fractalNoise', 'jitter', 'wave',
  // Physics pack (BL-49)
  'overshoot', 'elastic', 'bounce', 'decay', 'spring',
]
const BL46_MODIFIER_LABEL: Partial<Record<CurveModifierType, string>> = {
  sine:         '∿ Sine',
  pulse:        '⎍ Pulse',
  quantize:     '▥ Quantize',
  offset:       '+ Offset',
  scale:        '× Scale',
  clamp:        '⊂⊃ Clamp',
  noise:        '⌇ Noise',
  fractalNoise: '≋ Fractal Noise',
  jitter:       '⊕ Jitter',
  wave:         '∼ Wave (square/tri/saw)',
  overshoot:    '↟ Overshoot',
  elastic:      '╳ Elastic',
  bounce:       '⚬ Bounce',
  decay:        '⏷ Decay',
  spring:       '⌇ Spring (stateful)',
}

const LAYER_COLOR_LABELS: { label: string; hex: string | null }[] = [
  { label: 'None',    hex: null      },
  { label: 'Blue',    hex: '#3B82F6' },
  { label: 'Cyan',    hex: '#06B6D4' },
  { label: 'Green',   hex: '#22C55E' },
  { label: 'Yellow',  hex: '#EAB308' },
  { label: 'Orange',  hex: '#F97316' },
  { label: 'Red',     hex: '#EF4444' },
  { label: 'Purple',  hex: '#A855F7' },
  { label: 'Pink',    hex: '#EC4899' },
]

interface Props {
  layerEditing?: TimelineLayerEditing
  /** Hard isolation for rows, keys, range/marquee selection and bulk actions. */
  layerScope?: ReadonlySet<string> | null
  revealRequest?: TimelineRevealRequest | null
  scene: ChronoScene
  editor: EditorStateReturn
  settings: TimelineSettings
  onSettingsChange: (next: TimelineSettings) => void
  selectedLayerId:   string | null
  selectedLayerIds:  Set<string>
  selectedTimelineId: string | null
  selectedKfIds: Set<string>
  currentTimeMs: number
  isPlaying: boolean
  playbackSpeed: number
  onTimeChange: (ms: number) => void
  onPlayToggle: () => void
  onSelectTimeline: (id: string) => void
  onSelectKeyframes: (next: Set<string>) => void
  onSelectLayer: (id: string | null, shiftHeld?: boolean) => void
  onToggleLayerFlag: (id: string, field: 'locked' | 'hidden' | 'solo') => void
  onPlaybackSpeedChange: (s: number) => void
  /** Optional: clicking a segment band requests preview playback. */
  onPlaySegment?: (timelineId: string, segmentId: string, loop?: boolean) => void
  /** Optional: currently active runtime-preview segment, highlighted in strip. */
  activeSegmentId?: string | null
  /** BL-56 — Ghost / Onion-Skin (owned by page.tsx for cross-panel sync). */
  ghostSettings: TimelineGhostSettings
  onGhostUpdate: (patch: Partial<TimelineGhostSettings>) => void
  onGhostToggle: () => void
  onGhostPreset: (preset: 'off' | 'light' | 'medium' | 'heavy') => void
  /** BL-05 — Click 🔗 on a wired track row → open WireParameterModal. */
  onEditWire?: (wire: import('@/lib/types').ParameterWire) => void
  /** BL-05 — "Wire This Parameter…" right-click menu → open modal in new mode. */
  onWireRequest?: (target: import('@/lib/types').ParameterRef) => void
  /** After Effects-style property reveal (P/S/R/T/U). The `nonce` makes each
   *  keypress distinct so repeated presses re-fire (and toggle the filter). */
  revealProperty?: { prop: 'position' | 'scale' | 'rotation' | 'opacity' | 'all'; nonce: number } | null
  authoring?: TimelineAuthoringControls
  audioControls?: React.ReactNode
}

// ─────────────────────────────────────────────────────────────────────────────

export default function TimelinePanel({
  scene, editor, settings, onSettingsChange,
  selectedLayerId, selectedLayerIds, selectedTimelineId, selectedKfIds: providedSelectedKfIds,
  currentTimeMs, isPlaying, playbackSpeed,
  onTimeChange, onPlayToggle, onSelectTimeline, onSelectKeyframes, onSelectLayer,
  onToggleLayerFlag, onPlaybackSpeedChange, onPlaySegment, activeSegmentId,
  ghostSettings, onGhostUpdate, onGhostToggle, onGhostPreset,
  onEditWire, onWireRequest, revealProperty, authoring: sharedAuthoring,
  audioControls, revealRequest, layerScope, layerEditing,
}: Props) {
  const compact = !!layerEditing
  const { dispatchCommand, beginTransaction, previewTransaction, commitTransaction, cancelTransaction } = editor

  const timeline = scene.timelines.find((t) => t.id === selectedTimelineId) ?? null
  const editorTracks = useMemo(() => timelineTracksInScope(scene.layers, timeline?.tracks ?? [], undefined, layerScope), [scene.layers, timeline?.tracks, layerScope])
  const selectedKfIds = useMemo(() => layerScope ? new Set(editorTracks.flatMap(track => track.keyframes.filter(key => providedSelectedKfIds.has(key.id)).map(key => key.id)))
    : providedSelectedKfIds, [layerScope, editorTracks, providedSelectedKfIds])
  const editorTimeline = useMemo(() => !timeline || editorTracks === timeline.tracks ? timeline : { ...timeline, tracks: editorTracks }, [timeline, editorTracks])
  const layerTracks = useMemo(() => new LayerTrackIndex(editorTracks), [editorTracks])
  const tracksByTimeline = useMemo(() => new Map(scene.timelines.map(item => [item.id, new LayerTrackIndex(item.tracks)])), [scene.timelines])
  const assetById = useMemo(() => new Map(scene.assets.map(asset => [asset.id, asset])), [scene.assets])
  const duration = timeline?.durationMs ?? scene.composition.durationMs

  // ── Viewport (panel height managed by parent dock splitter) ─────────────
  const lassoContainerRef = useRef<HTMLDivElement | null>(null)
  const vp = useTimelineViewport(duration, lassoContainerRef)

  // ── Resizable layer-label column ─────────────────────────────────────────
  // Width of the left column (layer names / track headers). Dragged via the
  // divider between the label column and the track area. Clamped to a sane
  // range; the track viewport measures its own width so it adapts for free.
  const [labelColWidth, setLabelColWidth] = useState(compact ? 250 : 240)
  const beginColResize = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = labelColWidth
    const onMove = (ev: PointerEvent) => {
      setLabelColWidth(Math.max(140, Math.min(480, startW + (ev.clientX - startX))))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }, [labelColWidth])

  // ── Segment modal state (create / edit) ──────────────────────────────────
  const [segmentModal, setSegmentModal] = useState<{
    mode:    'create' | 'edit'
    segment: TimelineSegment
  } | null>(null)
  const [eventDialog, setEventDialog] = useState<{
    timelineId: string
    name: string
    timeMs: number
    eventId?: string
  }>()

  /** Capture a clicked time or the playhead in the active Timeline's units. */
  function openTimelineEventAt(timeMs: number) {
    if (timeline) setEventDialog({ timelineId: timeline.id, name: 'event',
      timeMs: Math.max(0, Math.min(timeline.durationMs, Math.round(timeMs))) })
  }

  /** Apply one undoable event command against the current timeline. Renaming
   * keeps the event identity, timing and any authored payload. */
  function applyTimelineEvent(name?: string): string | undefined {
    if (!eventDialog) return
    if (editor.isTransactionActive()) return 'Finish the current edit before changing this event.'
    const target = scene.timelines.find(item => item.id === eventDialog.timelineId)
    if (!target) return 'The timeline is no longer available.'
    const event = target.events?.find(item => item.id === eventDialog.eventId)
    if (eventDialog.eventId && !event) return 'The timeline event is no longer available.'
    try {
      if (event) {
        if (name === undefined) dispatchCommand(makeDeleteEventCmd(target.id, event))
        else if (name !== event.name) dispatchCommand(makeUpdateEventCmd(target.id, event.id, event, { ...event, name }))
      } else if (name !== undefined) {
        if (eventDialog.timeMs > target.durationMs) return 'The timeline is now shorter than the selected event time.'
        dispatchCommand(makeAddEventCmd(target.id, { id: nextEventId(), name, timeMs: eventDialog.timeMs }))
      }
      setEventDialog(undefined)
    } catch (error) {
      return error instanceof Error ? error.message : 'The timeline event could not be saved.'
    }
  }

  // ── Per-layer expand state (default: all layers expanded) ────────────────
  const localAuthoring = useTimelineAuthoring({ scene, editor, timelineId: selectedTimelineId, selectedId: selectedLayerId,
    selectedIds: selectedLayerIds, selectedKeyIds: selectedKfIds, layerScope, currentTimeMs, isPlaying, onSeek: onTimeChange })
  const authoring = sharedAuthoring ?? localAuthoring
  /** Native UI errors stay visible; a rejected gesture restores its baseline. */
  const commitKeys = useCallback((command: import('@/lib/editor/commands-keyframe').EditorCommand, gesture = false) => {
    try { if (gesture) editor.commitTransaction(command); else editor.dispatchCommand(command); return true }
    catch (error) { editor.cancelTransaction(); authoringToast.warning('Key edit cancelled', { detail: (error as Error).message }); return false }
  }, [editor.commitTransaction, editor.dispatchCommand, editor.cancelTransaction])
  const [propertyOverrides, setPropertyOverrides] = useState<Set<string>>(() => new Set())
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const addLayerMenu = useContextMenu()
  /** Open explicit property rows while retaining the compact default. */
  const revealRows = useCallback((ids: ReadonlySet<string>) => {
    setPropertyOverrides(previous => {
      const next = new Set(previous)
      ids.forEach(id => { if (compact) next.add(id); else next.delete(id) })
      return next
    })
  }, [compact])
  const [bakeTarget, setBakeTarget] = useState<string | null>(null)
  // ── Layer filter (BL-38) — substring match on layer name + tracked properties
  const [layerFilter, setLayerFilter] = useState('')

  // ── Property reveal filter (P/S/R/T/U) — AE-style. When set, each layer's
  //    track list is filtered to the named transform property (or, for 'all',
  //    only tracks that carry keyframes). Driven by the revealProperty prop.
  const [propFilter, setPropFilter] = useState<'position' | 'scale' | 'rotation' | 'opacity' | 'all' | null>(null)
  const lastRevealNonce = useRef(-1)
  useEffect(() => {
    if (!revealProperty || revealProperty.nonce === lastRevealNonce.current) return
    lastRevealNonce.current = revealProperty.nonce
    // Press the same property twice → clear (toggle off).
    setPropFilter((prev) => (prev === revealProperty.prop ? null : revealProperty.prop))
    // Reveal properties for every selected branch, including collapsed children.
    const ids = selectedBranchIds(scene.layers, selectedLayerId, selectedLayerIds)
    revealRows(ids)
  }, [revealProperty, selectedLayerId, selectedLayerIds, scene.layers, revealRows])

  const PROP_SUFFIXES: Record<'position' | 'scale' | 'rotation' | 'opacity', string[]> = {
    position: ['.transform.x', '.transform.y'],
    scale:    ['.transform.scaleX', '.transform.scaleY'],
    rotation: ['.transform.rotationDeg'],
    opacity:  ['.opacity'],
  }

  // ── Drag-to-timeline drop state ───────────────────────────────────────────
  const [isDragOver, setIsDragOver] = useState(false)

  // ── Bookmarks (BL-43) — up to 9 saved playhead positions. Cmd+B saves to
  //    the lowest empty slot (cycling if full); Cmd+1..9 jumps. Persisted
  //    in localStorage so they survive reloads of the same project.
  const [bookmarks, setBookmarks] = useState<(number | null)[]>(() => {
    if (typeof window === 'undefined') return Array(9).fill(null)
    try {
      const raw = localStorage.getItem('chorono.timeline.bookmarks')
      if (!raw) return Array(9).fill(null)
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length === 9) return parsed
    } catch { /* fall through */ }
    return Array(9).fill(null)
  })
  useEffect(() => {
    try { localStorage.setItem('chorono.timeline.bookmarks', JSON.stringify(bookmarks)) }
    catch { /* localStorage full or disabled — silent skip */ }
  }, [bookmarks])
  const saveBookmark = useCallback(() => {
    setBookmarks((prev) => {
      const next = [...prev]
      const empty = next.findIndex((v) => v == null)
      if (empty >= 0) next[empty] = currentTimeMs
      else { next.shift(); next.push(currentTimeMs) }       // cycle if full
      return next
    })
  }, [currentTimeMs])
  const jumpToBookmark = useCallback((slot: number) => {
    const t = bookmarks[slot]
    if (t == null) return
    onTimeChange(Math.max(0, Math.min(duration, t)))
  }, [bookmarks, duration, onTimeChange])

  // Keyboard: Cmd/Ctrl+B = save bookmark · Cmd/Ctrl+1..9 = jump to slot.
  // BL-11: [ / ] = jump to previous / next marker (no modifier — quick nav).
  // Scoped to when the timeline panel itself is hovered so it doesn't fight
  // with other panels' shortcuts. Skips when typing in inputs.
  const keyboardPanelRef = useRef<HTMLDivElement>(null)

  // BL-11: jump to nearest marker in a direction. Uses currentTimeMs as anchor;
  // no markers → no-op. Wrap-around could be added later if requested.
  const jumpToAdjacentMarker = useCallback((direction: 'prev' | 'next') => {
    const markers = timeline?.markers
    if (!markers || markers.length === 0) return
    const sorted = [...markers].sort((a, b) => a.timeMs - b.timeMs)
    const target = direction === 'prev'
      ? [...sorted].reverse().find((m) => m.timeMs < currentTimeMs - 0.5)
      : sorted.find((m) => m.timeMs > currentTimeMs + 0.5)
    if (target) onTimeChange(Math.max(0, Math.min(duration, target.timeMs)))
  }, [timeline, currentTimeMs, duration, onTimeChange])

  // Jump the playhead to the previous/next keyframe. Uses the selected layer's
  // keyframes when one is selected, otherwise every keyframe on the timeline.
  // Commands retain local UI state, but the sole keyboard listener is useKeyboard.
  useEffect(() => registerScopedActions({
    'timeline.marker.previous': () => jumpToAdjacentMarker('prev'),
    'timeline.marker.next': () => jumpToAdjacentMarker('next'),
    'timeline.bookmark.save': saveBookmark,
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`timeline.bookmark.${i + 1}`, () => jumpToBookmark(i)])),
  }, () => !!keyboardPanelRef.current?.getClientRects().length), [jumpToAdjacentMarker, saveBookmark, jumpToBookmark])
  const hierarchy = useTimelineHierarchy({ scene, editor, timeline, trackIndex: layerTracks,
    layerScope, showUnassigned: compact, filter: layerFilter, selectedId: selectedLayerId, selectedIds: selectedLayerIds })
  /** Find opens selected branches and animation rows, including requests from
   * the post-gesture selection synchronizer. Hard isolation remains authoritative. */
  const findInTimeline = useCallback((ids?: readonly string[]) => {
    const roots = ids ?? Array.from(selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : [])
    const scope = new LayerIndex(scene.layers).subtreeIds(roots)
    hierarchy.find.find(Array.from(scope))
    hierarchy.branches.setExpanded(roots, true)
    if (!compact) revealRows(scope)
    setPropFilter(null)
  }, [scene.layers, selectedLayerId, selectedLayerIds, hierarchy.find.find, hierarchy.branches.setExpanded, revealRows, compact])
  const appliedReveal = useRef<TimelineRevealRequest | null>(null)
  useEffect(() => {
    if (!revealRequest || revealRequest === appliedReveal.current || revealRequest.timelineId !== selectedTimelineId) return
    appliedReveal.current = revealRequest
    const ordered = revealRequest.primaryId ? [revealRequest.primaryId, ...revealRequest.layerIds.filter(id => id !== revealRequest.primaryId)] : revealRequest.layerIds
    findInTimeline(ordered)
  }, [revealRequest, selectedTimelineId, findInTimeline])
  const visibleLayers = useMemo(() => hierarchy.rows.map(row => row.layer), [hierarchy.rows])

  // Map: layerId → pin index (0,1,2…) — only set for pinned layers.
  const pinIndexFor = useMemo(() => {
    const m = new Map<string, number>()
    let i = 0
    for (const row of hierarchy.rows) { const l = row.layer; if (l.pinned && row.depth === 0) { m.set(l.id, i); i++ } }
    return m
  }, [hierarchy.rows])
  const pinTopFor = useMemo(() => {
    const tops = new Map<string, number>()
    let top = 0
    for (const row of hierarchy.rows) if (row.layer.pinned && row.depth === 0) {
      const layer = row.layer
      tops.set(layer.id, top)
      top += headerHeight(layer)
    }
    return tops
  }, [hierarchy.rows])
  const toggleLayerExpand = useCallback((id: string) => {
    setPropertyOverrides((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }, [])

  // ── Keyframe drag (multi-select bulk move) ───────────────────────────────
  const drag = useKeyframeDrag({
    timeline: editorTimeline, frameRate: scene.composition.frameRate, settings,
    clientXToMs: vp.clientXToMs, durationMs: duration,
    onBegin: beginTransaction,
    onPreview: (moves) => {
      let nextScene = editor.getScene()
      const active = nextScene.timelines.find(t => t.id === selectedTimelineId)
      if (!active) return
      for (const [kfId, newMs] of Object.entries(moves)) {
        const track = active.tracks.find(t => t.keyframes.some(k => k.id === kfId))
        if (track) nextScene = updateKfTimeMs(nextScene, active.id, track.target, kfId, newMs)
      }
      previewTransaction(nextScene)
    },
    onCommit: (moves) => commitKeys(makeBulkMoveKfCmd(
      moves.map((m) => ({
        kfId: m.kfId, target: m.trackTarget, timelineId: m.timelineId,
        fromMs: m.fromMs, toMs: m.toMs,
      })), { collisionPolicy: authoring.collisionPolicy }), true),
    onCancel: cancelTransaction,
    // A click (no drag) routes here; selectKf toggles selection + seeks.
    onLoneClick: (kfId, shiftHeld) => selectKf(kfId, shiftHeld),
  })

  // ── Timeline CRUD ────────────────────────────────────────────────────────
  /** New main/draft Timelines inherit this host's composition duration, while
   * explicit imported/existing Timeline durations retain their own contract. */
  const addTimeline = () => {
    const tl = { ...newTimeline(), durationMs: scene.composition.durationMs }
    dispatchCommand(makeAddTimelineCmd(tl))
    onSelectTimeline(tl.id)
  }

  const deleteTimeline = (id: string) => {
    const currentScene = editor.getScene()
    const tl = currentScene.timelines.find((t) => t.id === id)
    if (!tl) return
    const reason = getTimelineDeletionBlockReason(currentScene, id)
    if (reason) { toast.warning('Timeline cannot be deleted', { detail: reason }); return }
    dispatchCommand(makeDeleteTimelineCmd(tl))
    if (selectedTimelineId === id) {
      const remaining = currentScene.timelines.filter((t) => t.id !== id)
      onSelectTimeline(remaining[0]?.id ?? '')
    }
  }

  // ── Track / keyframe ops ─────────────────────────────────────────────────
  const addTrack = useCallback((layerId: string, propPath: string, firstKeyMs?: number) => {
    if (!selectedTimelineId) return
    commitKeys(makeAddAnimationCmd(selectedTimelineId, layerId, propPath, firstKeyMs))
  }, [selectedTimelineId, commitKeys])

  /** Re-read committed source at activation; selection cleanup is UI-only. */
  const clearKeys = useCallback((scope: ClearKeyScope) => {
    if (!selectedTimelineId || editor.isTransactionActive()) return
    const plan = prepareClearKeyframes(editor.getScene(), selectedTimelineId, scope)
    if (plan.command && commitKeys(plan.command)) onSelectKeyframes(new Set(Array.from(selectedKfIds).filter(id => !plan.keyIds.has(id))))
  }, [editor, selectedTimelineId, commitKeys, selectedKfIds, onSelectKeyframes])

  const removeTrack = useCallback((trackTarget: string) => {
    if (!selectedTimelineId || !timeline) return
    const trackSnapshot = timeline.tracks.find((t) => t.target === trackTarget)
    if (!trackSnapshot) return
    dispatchCommand({
      label: 'Remove Animation',
      execute: (s) => ({
        ...s,
        timelines: s.timelines.map((tl) => tl.id !== selectedTimelineId ? tl :
          { ...tl, tracks: tl.tracks.filter((t) => t.target !== trackTarget) }),
      }),
      undo: (s) => ({
        ...s,
        timelines: s.timelines.map((tl) => tl.id !== selectedTimelineId ? tl :
          { ...tl, tracks: [...tl.tracks, trackSnapshot] }),
      }),
    })
  }, [scene, selectedTimelineId, timeline, dispatchCommand])

  const addKeyframeAtTime = useCallback((trackTarget: string, ms: number) => {
    if (!selectedTimelineId || !timeline) return
    const track = timeline.tracks.find((t) => t.target === trackTarget)
    if (!track) return
    const m = trackTarget.match(/^layers\.([^.]+)\.(.+)$/)
    if (!m) return
    const [, layerId, propPath] = m
    const layer = scene.layers.find((l) => l.id === layerId)
    if (!layer) return
    try {
      const plan = prepareSetKey(editor.getScene(), { timelineId: selectedTimelineId, layerIds: [layerId], timeMs: ms,
        keyset: 'selected', selectedTargets: new Set([trackTarget]) })
      if (plan.diagnostics.length) authoringToast.warning('Key not added', { detail: plan.diagnostics.map(item => item.reason).join(' ') })
      else if (plan.command) commitKeys(plan.command)
    } catch (error) { authoringToast.warning('Key not added', { detail: (error as Error).message }) }
  }, [editor.getScene, timeline, scene.layers, selectedTimelineId, commitKeys])

  const addKeyframeAtPlayhead = useCallback((trackTarget: string) => {
    addKeyframeAtTime(trackTarget, currentTimeMs)
  }, [addKeyframeAtTime, currentTimeMs])

  // ── Drag-to-timeline handlers ─────────────────────────────────────────────
  const onTrackAreaDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!selectedTimelineId || timeline?.layerIds === undefined) return
    if (!e.dataTransfer.types.includes('text/x-chorono-layer')) return
    e.preventDefault()
    // 'copy' is the most universally compatible dropEffect for cross-panel
    // adds — must match the source's effectAllowed ('copyMove' from LayerPanel).
    e.dataTransfer.dropEffect = 'copy'
    setIsDragOver(true)
  }, [selectedTimelineId, timeline?.layerIds])

  const onTrackAreaDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    // Only clear if leaving the container entirely (not entering a child)
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragOver(false)
  }, [])

  const onTrackAreaDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    setIsDragOver(false)
    if (!selectedTimelineId || timeline?.layerIds === undefined) return
    const layerId = e.dataTransfer.getData('text/x-chorono-layer')
    if (!layerId) return
    e.preventDefault()
    e.stopPropagation()
    dispatchCommand(makeAddLayerToTimelineCmd(selectedTimelineId, layerId))
  }, [selectedTimelineId, timeline?.layerIds, dispatchCommand])

  const deleteKf = useCallback((trackTarget: string, kfId: string) => {
    if (!selectedTimelineId || !timeline) return
    const track = timeline.tracks.find((t) => t.target === trackTarget)
    const kf = track?.keyframes.find((k) => k.id === kfId)
    if (!kf) return
    dispatchCommand(makeDeleteKfCmd(selectedTimelineId, trackTarget, kf))
  }, [timeline, selectedTimelineId, dispatchCommand])

  const setEasing = useCallback((trackTarget: string, kfId: string, easingType: EasingType) => {
    if (!selectedTimelineId || !timeline) return
    const track = timeline.tracks.find((t) => t.target === trackTarget)
    const kf = track?.keyframes.find((k) => k.id === kfId)
    if (!kf) return
    dispatchCommand(makeUpdateEasingCmd(selectedTimelineId, trackTarget, kfId, kf.easing, { ...kf.easing, type: easingType }))
  }, [timeline, selectedTimelineId, dispatchCommand])

  // Keep the latest selection in a ref so selectKf (also invoked from the drag
  // hook's pointer-up closure) always toggles against the current set rather
  // than a stale captured value.
  const selectedKfIdsRef = useRef(selectedKfIds)
  selectedKfIdsRef.current = selectedKfIds
  const selectKf = useCallback((kfId: string, shiftHeld: boolean) => {
    const cur = selectedKfIdsRef.current
    // Shift-click toggles membership in a multi-selection.
    if (shiftHeld) {
      const next = new Set(cur)
      if (next.has(kfId)) next.delete(kfId)
      else next.add(kfId)
      onSelectKeyframes(next)
      return
    }
    // Plain click toggles a lone selection: clicking the only selected key
    // again clears it. Otherwise it becomes the sole selection and the
    // playhead seeks to its time so the canvas/inspector show that value.
    if (cur.size === 1 && cur.has(kfId)) {
      onSelectKeyframes(new Set())
      return
    }
    onSelectKeyframes(new Set([kfId]))
    if (timeline) {
      for (const tr of timeline.tracks) {
        const kf = tr.keyframes.find((k) => k.id === kfId)
        if (kf) { onTimeChange(Math.max(0, Math.min(duration, kf.timeMs))); break }
      }
    }
  }, [onSelectKeyframes, timeline, duration, onTimeChange])

  /**
   * Curried drag-begin: given a leader snapshot + selection-mode flags, return
   * a pointer-down handler that beginDrag's the whole selected group together.
   */
  const beginKfDrag = useCallback((leader: DragSnapshot, isLone: boolean, shiftHeld: boolean) =>
    (e: React.PointerEvent) => {
      if (!selectedTimelineId) return
      // Drag must always know which timeline its leader lives in
      const fixedLeader: DragSnapshot = { ...leader, timelineId: selectedTimelineId }
      // NOTE: selection is handled on pointer-up (onLoneClick) for clicks and
      // left intact for drags — so a re-click can toggle the selection off.

      const group: DragSnapshot[] = isLone
        ? [fixedLeader]
        : collectGroupSnapshots(scene, selectedTimelineId, selectedKfIds, fixedLeader)
      drag.beginDrag(e as React.PointerEvent<HTMLElement>, fixedLeader, group)
    }, [selectedTimelineId, selectedKfIds, scene, onSelectKeyframes, drag])

  /** A range click selects its property keys. A range drag moves those same
   * keys through the normal timeline transaction, regardless of selection. */
  const selectKeyRange = (track: Track, extend: boolean) => {
    const ids = new Set<string>(extend ? selectedKfIds : [])
    track.keyframes.forEach(key => ids.add(key.id))
    onSelectKeyframes(ids)
  }
  const beginKeyRangeMove = (track: Track, event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !selectedTimelineId || isPlaying || editor.isTransactionActive()) return
    const group = track.keyframes.map(key => ({
      kfId: key.id, trackTarget: track.target, timelineId: selectedTimelineId, originalMs: key.timeMs,
    }))
    if (group.length < 2) return
    const leader = group.reduce((first, key) => key.originalMs < first.originalMs ? key : first)
    drag.beginDrag(event, leader, group, { select: extend => selectKeyRange(track, extend) })
  }
  /** Move the selected active-Timeline keys across tracks as one time range. */
  const moveSelectedKeyRange = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!selectedTimelineId || isPlaying || editor.isTransactionActive()) return
    const group = editorTracks.flatMap(track => track.keyframes.filter(key => selectedKfIds.has(key.id)).map(key => ({
      kfId: key.id, trackTarget: track.target, timelineId: selectedTimelineId, originalMs: key.timeMs,
    })))
    if (group.length < 2) return
    const leader = group.reduce((first, key) => key.originalMs < first.originalMs ? key : first)
    drag.beginDrag(event, leader, group, { select: () => {} })
  }

  // ── Keyframe a chosen subset of properties on the selected layer(s) ──────

  // ── TrackToolBar handlers ────────────────────────────────────────────────
  const selectAllKfs = useCallback(() => {
    if (!timeline) return
    const all = new Set<string>()
    for (const track of editorTracks) {
      for (const kf of track.keyframes) all.add(kf.id)
    }
    onSelectKeyframes(all)
  }, [timeline, editorTracks, onSelectKeyframes])

  const deleteSelectedKfs = useCallback(() => {
    if (!selectedTimelineId || !timeline || selectedKfIds.size === 0) return
    const items: KfDeletion[] = []
    for (const track of timeline.tracks) {
      for (const kf of track.keyframes) {
        if (selectedKfIds.has(kf.id)) items.push({ timelineId: selectedTimelineId, target: track.target, kf })
      }
    }
    if (items.length === 0) return
    dispatchCommand(makeBulkDeleteKfCmd(items))
    onSelectKeyframes(new Set())
  }, [timeline, selectedTimelineId, selectedKfIds, dispatchCommand, onSelectKeyframes])

  const easeSelectedKfs = useCallback((easingType: EasingType) => {
    if (!selectedTimelineId || !timeline || selectedKfIds.size === 0) return
    type KfRef = { target: string; kfId: string; fromEasing: EasingDefinition }
    const updates: KfRef[] = []
    for (const track of timeline.tracks) {
      for (const kf of track.keyframes) {
        if (selectedKfIds.has(kf.id)) updates.push({ target: track.target, kfId: kf.id, fromEasing: kf.easing })
      }
    }
    if (updates.length === 0) return
    const toEasing: EasingDefinition = { type: easingType }
    const tlId = selectedTimelineId
    dispatchCommand({
      label: `Set Easing: ${easingType} (${updates.length})`,
      execute: (s) => updates.reduce((sc, u) => updateKfEasing(sc, tlId, u.target, u.kfId, toEasing), s),
      undo:    (s) => updates.reduce((sc, u) => updateKfEasing(sc, tlId, u.target, u.kfId, u.fromEasing), s),
    })
  }, [timeline, selectedTimelineId, selectedKfIds, dispatchCommand, commitKeys, authoring.collisionPolicy])

  // BL-07: Spreadsheet rows derived from the current selection. Cheap derivation
  // — recomputed only when the selection or timeline changes.
  const spreadsheetRows = useMemo<KeyframeSheetRow[]>(() => {
    if (!timeline || selectedKfIds.size === 0) return []
    const out: KeyframeSheetRow[] = []
    for (const track of timeline.tracks) {
      for (const kf of track.keyframes) {
        if (!selectedKfIds.has(kf.id)) continue
        const layerSeg = track.target.split('.').slice(1, 2)[0] ?? 'layer'
        const propSeg  = track.target.replace(/^layers\.[^.]+\./, '')
        out.push({
          kfId:        kf.id,
          trackTarget: track.target,
          label:       `${layerSeg} / ${propSeg}`,
          timeMs:      kf.timeMs,
          value:       typeof kf.value === 'number' ? kf.value : null,
          easingType:  kf.easing?.type ?? 'linear',
        })
      }
    }
    return out.sort((a, b) => a.timeMs - b.timeMs)
  }, [timeline, selectedKfIds])

  // BL-07: Selection time bounds — feeds the Scale Handles overlay. null if
  // fewer than 2 kfs selected or they all share the same time.
  const selectionTimeBounds = useMemo(() => {
    if (!timeline || selectedKfIds.size < 2) return null
    let lo = Infinity, hi = -Infinity, count = 0
    for (const track of timeline.tracks) {
      for (const kf of track.keyframes) {
        if (!selectedKfIds.has(kf.id)) continue
        const timeMs = drag.previewMs[kf.id] ?? kf.timeMs
        if (timeMs < lo) lo = timeMs
        if (timeMs > hi) hi = timeMs
        count++
      }
    }
    return count >= 2 && hi > lo ? { minMs: lo, maxMs: hi } : null
  }, [timeline, selectedKfIds, drag.previewMs])

  const scale = useTimelineKeyScale({ editor, timelineId: selectedTimelineId, selection: selectedKfIds, playing: isPlaying,
    command: (items, pivot, factor) => makeScaleKeysCmd(items, pivot, factor, { collisionPolicy: authoring.collisionPolicy }),
    commit: command => { commitKeys(command, true) },
  })
  const keyPreviewMs = scale.previewMs ?? drag.previewMs

  // BL-07: Build the StaggerKeysModal's preview list from the current selection.
  // Items are passed in selection-order; the modal sorts by time for indexing.
  const staggerSelectionItems = useMemo<StaggerPreviewItem[]>(() => {
    if (!timeline || selectedKfIds.size === 0) return []
    const out: StaggerPreviewItem[] = []
    for (const track of timeline.tracks) {
      for (const kf of track.keyframes) {
        if (!selectedKfIds.has(kf.id)) continue
        const layerSeg = track.target.split('.').slice(1, 2)[0] ?? 'layer'
        const propSeg  = track.target.replace(/^layers\.[^.]+\./, '')
        out.push({
          kfId: kf.id,
          trackTarget: track.target,
          label: `${layerSeg} / ${propSeg}`,
          fromMs: kf.timeMs,
        })
      }
    }
    return out
  }, [timeline, selectedKfIds])

  // BL-07: Apply Stagger Keys command from the modal.
  const applyStagger = useCallback((offsetMs: number, direction: 'forward' | 'backward') => {
    if (!selectedTimelineId || staggerSelectionItems.length < 2) return
    // Sort by time, then assign index so the earliest kf is index 0 (anchor).
    const sorted = [...staggerSelectionItems].sort((a, b) => a.fromMs - b.fromMs)
    const items: StaggerKfItem[] = sorted.map((it, idx) => ({
      timelineId: selectedTimelineId,
      target:     it.trackTarget,
      kfId:       it.kfId,
      fromMs:     it.fromMs,
      index:      idx,
    }))
    commitKeys(makeStaggerKeysCmd(items, offsetMs, direction, { collisionPolicy: authoring.collisionPolicy }))
  }, [staggerSelectionItems, selectedTimelineId, commitKeys, authoring.collisionPolicy])

  // BL-11: Marker handlers — Cmd/Ctrl+click on ruler drops one, drag moves
  // it, [/] keys navigate between them. All mutations route through the
  // command stack so undo/redo works.
  const createMarkerAt = useCallback((timeMs: number) => {
    if (!selectedTimelineId) return
    dispatchCommand(makeAddMarkerCmd(selectedTimelineId, newMarker(Math.round(timeMs))))
  }, [selectedTimelineId, dispatchCommand])

  const moveMarker = useCallback((markerId: string, fromMs: number, toMs: number) => {
    if (!selectedTimelineId || fromMs === toMs) return
    dispatchCommand(makeMoveMarkerCmd(selectedTimelineId, markerId, fromMs, Math.round(toMs)))
  }, [selectedTimelineId, dispatchCommand])

  const renameMarker = useCallback((marker: TimelineMarker, nextLabel: string) => {
    if (!selectedTimelineId || nextLabel === marker.label) return
    dispatchCommand(makeUpdateMarkerCmd(
      selectedTimelineId, marker.id,
      { label: marker.label, color: marker.color },
      { label: nextLabel,    color: marker.color },
    ))
  }, [selectedTimelineId, dispatchCommand])

  const recolorMarker = useCallback((marker: TimelineMarker, nextColor: string) => {
    if (!selectedTimelineId || nextColor === marker.color) return
    dispatchCommand(makeUpdateMarkerCmd(
      selectedTimelineId, marker.id,
      { label: marker.label, color: marker.color },
      { label: marker.label, color: nextColor    },
    ))
  }, [selectedTimelineId, dispatchCommand])

  const deleteMarker = useCallback((marker: TimelineMarker) => {
    if (!selectedTimelineId) return
    dispatchCommand(makeDeleteMarkerCmd(selectedTimelineId, marker))
  }, [selectedTimelineId, dispatchCommand])

  // BL-11: Toolbar callback — initialize work area covering full duration if
  // none exists, otherwise clear it. The drag handles take care of fine-tuning.
  const toggleWorkArea = useCallback(() => {
    if (!selectedTimelineId || !timeline) return
    const inMs  = timeline.workAreaInMs
    const outMs = timeline.workAreaOutMs
    if (inMs == null || outMs == null) {
      dispatchCommand(makeSetWorkAreaCmd(selectedTimelineId, inMs, outMs, 0, duration))
    } else {
      dispatchCommand(makeSetWorkAreaCmd(selectedTimelineId, inMs, outMs, undefined, undefined))
    }
  }, [selectedTimelineId, timeline, duration, dispatchCommand])

  // Apply a work-area drag commit.
  const setWorkAreaRange = useCallback((nextIn: number, nextOut: number) => {
    if (!selectedTimelineId || !timeline) return
    dispatchCommand(makeSetWorkAreaCmd(
      selectedTimelineId,
      timeline.workAreaInMs, timeline.workAreaOutMs,
      Math.round(nextIn), Math.round(nextOut),
    ))
  }, [selectedTimelineId, timeline, dispatchCommand])

  // BL-07: Shift+drag on the ruler → select every keyframe whose time falls
  // inside the dragged [startMs, endMs] window. addToExisting=true (Shift+
  // Ctrl/Cmd) merges with the current selection instead of replacing it.
  const rangeSelectKfs = useCallback((startMs: number, endMs: number, addToExisting: boolean) => {
    if (!timeline) return
    const lo = Math.min(startMs, endMs)
    const hi = Math.max(startMs, endMs)
    const hits = new Set<string>(addToExisting ? selectedKfIds : [])
    for (const track of editorTracks) {
      for (const kf of track.keyframes) {
        if (kf.timeMs >= lo && kf.timeMs <= hi) hits.add(kf.id)
      }
    }
    onSelectKeyframes(hits)
  }, [timeline, editorTracks, selectedKfIds, onSelectKeyframes])

  // BL-07: Slide selected keyframes by delta ms. Clamped to [0, duration]
  // so kfs can't fall off either side. Uses the existing bulk-move command
  // so the whole shift is a single undo step.
  const slideSelectedKfs = useCallback((deltaMs: number) => {
    if (!selectedTimelineId || !timeline || selectedKfIds.size === 0) return
    const moves: KfMove[] = []
    for (const track of timeline.tracks) {
      for (const kf of track.keyframes) {
        if (!selectedKfIds.has(kf.id)) continue
        const toMs = kf.timeMs + deltaMs
        if (toMs === kf.timeMs) continue
        moves.push({
          timelineId: selectedTimelineId,
          target: track.target,
          kfId: kf.id,
          fromMs: kf.timeMs,
          toMs,
        })
      }
    }
    if (moves.length > 0) commitKeys(makeBulkMoveKfCmd(moves, { collisionPolicy: authoring.collisionPolicy }))
  }, [timeline, selectedTimelineId, selectedKfIds, duration, commitKeys, authoring.collisionPolicy])

  // ── Right-click context menu + inline kf value editor ───────────────────
  // Single shared menu for keyframe right-clicks (we can extend to property
  // and layer rows later). Inline-edit input renders absolutely-positioned
  // over the timeline body using the keyframe's px coordinates.
  const ctxMenu = useContextMenu()
  const [ctxKf, setCtxKf] = useState<{ trackTarget: string; kfId: string } | null>(null)
  const [ctxLayerBar, setCtxLayerBar] = useState<{ layerId: string } | null>(null)
  // Right-click on the empty area of a property row → "Add Keyframe Here" menu.
  const [ctxTrackArea, setCtxTrackArea] = useState<{ trackTarget: string; timeMs: number } | null>(null)
  const [editingKf, setEditingKf] = useState<{
    trackTarget: string; kfId: string
    /** Initial anchor (in viewport space) — used to pick the first open
     *  position. Once the user drags the window, posX/posY take over. */
    anchorX: number; anchorY: number
    /** User-controlled window position. Null = derive from anchor. */
    posX: number | null
    posY: number | null
    draftTime:  string
    draftValue: string
  } | null>(null)

  // BL-45: Track-header right-click target (state declared up here so all
  // openX callbacks below can clear it via setCtxTrackHeader(null)).
  const [ctxTrackHeader, setCtxTrackHeader] = useState<{ trackTarget: string } | null>(null)

  // BL-07: Stagger modal + Keyframe Spreadsheet visibility
  const [staggerModalOpen, setStaggerModalOpen] = useState(false)
  const [keySheetOpen,     setKeySheetOpen]     = useState(false)

  // BL-11: Marker right-click target — set by MarkerOverlay's onContextMenu.
  const [ctxMarker, setCtxMarker] = useState<{ markerId: string } | null>(null)

  useEffect(() => { setBakeTarget(null); setEditingKf(null); setStaggerModalOpen(false); setKeySheetOpen(false); setCtxKf(null); setCtxTrackArea(null) }, [selectedTimelineId, layerScope])

  const openLayerBarMenu = useCallback((layerId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setCtxKf(null); setCtxTrackArea(null); setCtxTrackHeader(null); setCtxMarker(null)
    setCtxLayerBar({ layerId })
    if (e.detail === 0 && e.type === 'click') {
      const rect = e.currentTarget.getBoundingClientRect()
      ctxMenu.open({ clientX: rect.left, clientY: rect.bottom })
    } else ctxMenu.open(e)
  }, [ctxMenu])

  const openKfMenu = useCallback((trackTarget: string, kfId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!selectedKfIds.has(kfId)) onSelectKeyframes(new Set([kfId]))
    setCtxLayerBar(null); setCtxTrackArea(null); setCtxTrackHeader(null); setCtxMarker(null)
    setCtxKf({ trackTarget, kfId })
    ctxMenu.open(e)
  }, [selectedKfIds, onSelectKeyframes, ctxMenu])

  const openTrackAreaMenu = useCallback((trackTarget: string, timeMs: number, e: React.MouseEvent) => {
    setCtxKf(null); setCtxLayerBar(null); setCtxTrackHeader(null); setCtxMarker(null)
    setCtxTrackArea({ trackTarget, timeMs })
    ctxMenu.open(e)
  }, [ctxMenu])

  const openTrackHeaderMenu = useCallback((trackTarget: string, e: React.MouseEvent) => {
    e.preventDefault()
    setCtxKf(null); setCtxLayerBar(null); setCtxTrackArea(null); setCtxMarker(null)
    setCtxTrackHeader({ trackTarget })
    ctxMenu.open(e)
  }, [ctxMenu])

  // Shared row-model hit testing retains virtualization, graph and audio geometry.
  const marquee = useTimelineMarquee({ container: lassoContainerRef, labelWidth: labelColWidth,
    selectedIds: selectedKfIds, onSelect: onSelectKeyframes, context: selectedTimelineId, scope: layerScope,
    hitTest: box => {
      const el = lassoContainerRef.current
      if (!el) return new Set<string>()
    return timelineKeysInBox({ rows: sectionRows, layout: sectionLayout, graph: settings.timelineMode === 'curve',
      box, labelWidth: labelColWidth, trackWidth: vp.trackWidth, offset: sectionWindow.viewport.offset,
      previewMs: drag.previewMs, msToX: vp.msToScreenPx,
      headerTop: index => {
        const row = sectionRows[index], top = sectionLayout.top(index) + sectionWindow.viewport.offset
        return pinTopFor.has(row.layer.id) ? Math.min(Math.max(top, el.scrollTop + (pinTopFor.get(row.layer.id) ?? 0)),
          sectionLayout.top(index + 1) + sectionWindow.viewport.offset - headerHeight(row.layer)) : top
      },
      audioKeys: layer => {
        if (!hierarchy.eligible.has(layer.id)) return []
        const window = resolveAudioClipWindow(layer, assetById.get(layer.audio?.assetId ?? '')?.durationMs, duration)
        const track = (tracksByTimeline.get(layer.audio?.timelineId ?? selectedTimelineId ?? '')?.forLayer(layer.id) ?? [])
          .find(item => item.target === `layers.${layer.id}.audio.volume`)
        return track?.keyframes.filter(key => {
          const time = drag.previewMs[key.id] ?? key.timeMs
          return time >= Math.max(window.startMs, vp.visibleStartMs) && time <= Math.min(window.endMs, vp.visibleEndMs)
        }) ?? []
      } })
    } })
  const lassoRect = marquee.box

  const openKfInlineEdit = useCallback((trackTarget: string, kfId: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const tl = scene.timelines.find((t) => t.id === selectedTimelineId)
    const tr = tl?.tracks.find((t) => t.target === trackTarget)
    const kf = tr?.keyframes.find((k) => k.id === kfId)
    if (!kf || typeof kf.value !== 'number') return
    // Anchor at the actual MOUSE position rather than the keyframe element's
    // bbox. The kf wrapper has weird CSS (translate -50%/-50% + a hover
    // tooltip that inflates its bounding rect mid-double-click) so reading
    // its rect gives a moving target. The mouse coords are always exactly
    // where the user clicked.
    setEditingKf({
      trackTarget, kfId,
      anchorX: e.clientX,
      anchorY: e.clientY,
      posX: null, posY: null,
      draftTime:  String(Math.round(kf.timeMs)),
      draftValue: String(kf.value),
    })
  }, [scene.timelines, selectedTimelineId])

  // ── Timeline-level field changes (duration / loop / etc.) ────────────────
  const updateTlField = useCallback(<K extends keyof Timeline>(key: K, val: Timeline[K]) => {
    if (!selectedTimelineId || !timeline) return
    const prevTl = timeline
    const nextTl = { ...prevTl, [key]: val }
    dispatchCommand({
      label: `Edit Timeline ${String(key)}`,
      execute: (s) => ({ ...s, timelines: s.timelines.map((tl) => tl.id === selectedTimelineId ? nextTl : tl) }),
      undo:    (s) => ({ ...s, timelines: s.timelines.map((tl) => tl.id === selectedTimelineId ? prevTl : tl) }),
    })
  }, [timeline, selectedTimelineId, dispatchCommand])

  // ── Snap indicator screen X ──────────────────────────────────────────────
  const snapIndicatorX = useMemo(
    () => drag.snapIndicatorMs == null ? null : vp.msToScreenPx(drag.snapIndicatorMs),
    [drag.snapIndicatorMs, vp],
  )
  const playheadX = visibleTimelineLineLeft(vp.msToScreenPx(currentTimeMs), vp.trackWidth)

  // Helper: tracks belonging to a layer
  const tracksForLayer = useMemo(() => new Map(hierarchy.rows.map(row => {
    const layer = row.layer, base = row.tracks
    const tracks = !propFilter ? base : propFilter === 'all' ? base.filter(track => track.keyframes.length > 0)
      : base.filter(track => PROP_SUFFIXES[propFilter].some(suffix => track.target.endsWith(suffix)))
    return [layer.id, tracks] as const
  })), [hierarchy.rows, propFilter])
  const sectionRows = useMemo(() => hierarchy.rows.map(row => ({ ...row,
    tracks: tracksForLayer.get(row.layer.id) ?? [], compact, contextOnly: !row.timelineEligible,
    expanded: row.showTracks && propertyOverrides.has(row.layer.id) === compact })), [hierarchy.rows, tracksForLayer, propertyOverrides, compact])
  const sectionKeys = useMemo(() => sectionRows.map(row => row.layer.id), [sectionRows])
  const sectionLayout = useMemo(() => new RowLayout(sectionRows.map(row => timelineSectionHeight(row, settings.timelineMode === 'curve'))),
    [sectionRows, settings.timelineMode])
  const sectionContentRef = useRef<HTMLDivElement>(null)
  const sectionWindow = useRowWindow(sectionLayout, sectionKeys, lassoContainerRef, sectionContentRef)

  const foundIds = useMemo(() => new Set(hierarchy.find.revealIds), [hierarchy.find.revealIds])
  useSelectedLayerReveal({ layers: scene.layers, selectedId: hierarchy.find.revealIds[0] ?? null, selectedIds: foundIds,
    setCollapsedIds: hierarchy.setCollapsedBranches, rowKeys: sectionKeys, reveal: sectionWindow.reveal,
    viewportHeight: sectionWindow.viewport.height, requestKey: `${selectedTimelineId}:${hierarchy.find.nonce}` })

  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div
      className={`flex flex-col h-full bg-gray-900 relative overflow-hidden ${isDragOver ? 'ring-2 ring-blue-500/60 ring-inset' : ''}`}
      data-layer-timeline={compact || undefined}
      aria-label={compact ? "Layer Timeline" : undefined}
      onContextMenu={(e) => e.preventDefault()}
      ref={keyboardPanelRef}
      onDragOver={onTrackAreaDragOver}
      onDragLeave={onTrackAreaDragLeave}
      onDrop={onTrackAreaDrop}
    >
      {bakeTarget && selectedTimelineId && <TrackBakeDialog key={`${selectedTimelineId}:${bakeTarget}`} scene={scene} editor={editor} timelineId={selectedTimelineId} target={bakeTarget} onClose={() => setBakeTarget(null)} />}
      <TimelineToolbar
        timelines={scene.timelines}
        frameRate={scene.composition.frameRate}
        selectedTimelineId={selectedTimelineId}
        selectedTimeline={timeline}
        currentTimeMs={currentTimeMs}
        duration={duration}
        isPlaying={isPlaying}
        zoomFactor={vp.zoomFactor}
        playbackSpeed={playbackSpeed}
        timelineMode={settings.timelineMode}
        autoKeyMode={settings.autoKeyMode ?? (settings.autoKeyframe ? 'auto' : 'manual')}
        onAutoKeyModeChange={(mode) => onSettingsChange({
          ...settings,
          autoKeyMode: mode,
          // Keep the legacy boolean true ONLY when 'auto' — record mode
          // is conditional (only fires during playback) and is evaluated
          // dynamically in page.tsx's autoKeyChangedProps, not via this flag.
          autoKeyframe: mode === 'auto',
        })}
        onPlayToggle={onPlayToggle}
        authoring={authoring}
        onPrevKeyframe={() => authoring.navigate('previousKey')}
        onNextKeyframe={() => authoring.navigate('nextKey')}
        onSelectTimeline={onSelectTimeline}
        onAddTimeline={addTimeline}
        onDeleteTimeline={deleteTimeline}
        getTimelineDeleteReason={id => getTimelineDeletionBlockReason(scene, id)}
        onZoomChange={vp.setZoomFactor}
        onFit={() => { vp.setZoomFactor(1); vp.setScrollLeftPx(0) }}
        onTimelineFieldChange={updateTlField}
        onPlaybackSpeedChange={onPlaybackSpeedChange}
        onModeChange={(mode) => onSettingsChange({ ...settings, timelineMode: mode })}
        ghostSettings={ghostSettings}
        selectedLayerIds={selectedLayerIds}
        onGhostUpdate={onGhostUpdate}
        onGhostToggle={onGhostToggle}
        onGhostPreset={onGhostPreset}
        onToggleWorkArea={toggleWorkArea}
        workAreaActive={timeline?.workAreaInMs != null && timeline?.workAreaOutMs != null}
      />

      {!compact && audioControls}
      <SetKeyReview controls={authoring} />
      <TimelineTools selectedLayers={selectedLayerIds.size || (selectedLayerId ? 1 : 0)} selectedKeys={selectedKfIds.size}
        revealed={hierarchy.find.revealIds.length > 0}>
      {compact && audioControls}
      <TrackToolBar
        hasKeyframes={editorTracks.some((t) => t.keyframes.length > 0)}
        selectedCount={selectedKfIds.size}
        frameRate={scene.composition.frameRate}
        onSelectAll={selectAllKfs}
        onDeleteSelected={deleteSelectedKfs}
        onEaseSelected={easeSelectedKfs}
        onSlideSelected={slideSelectedKfs}
        onOpenStaggerModal={() => setStaggerModalOpen(true)}
        onOpenKeySpreadsheet={() => setKeySheetOpen((o) => !o)}
      />

      {layerEditing && selectedLayerIds.size > 1 && <LayerPresetStagger count={selectedLayerIds.size} onApply={layerEditing.applyStagger} />}
      <div className="flex flex-wrap items-center gap-2 px-2 py-1 border-b border-gray-700 shrink-0">
        <BulkEditPolicyControl policy={authoring.collisionPolicy} onChange={authoring.setCollisionPolicy} />
        <FindSelectedButton disabled={!selectedLayerId && !selectedLayerIds.size} onFind={() => findInTimeline()} />
        <button aria-pressed={hierarchy.selectedOnly} onClick={() => hierarchy.setSelectedOnly(value => !value)}
          className="rounded bg-gray-700 px-2 py-1 text-[10px] text-gray-200 hover:bg-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">Selected branches</button>
      </div>
      {hierarchy.find.revealIds.length > 0 && <FoundSelectionNotice onRestore={hierarchy.find.restore} />}
      {hierarchy.branches.roots.length > 0 && <SubtreeOperationsToolbar selectedCount={hierarchy.branches.roots.length}
        affectedCount={hierarchy.branches.ids.size} hasChildren={hierarchy.branches.hasChildren} counts={hierarchy.branches.counts}
        canSetFlag={() => true} onExpand={() => hierarchy.branches.setExpanded(hierarchy.branches.roots, true)}
        onCollapse={() => hierarchy.branches.setExpanded(hierarchy.branches.roots, false)}
        onSetFlag={(field, value) => hierarchy.branches.setFlag(hierarchy.branches.roots, field, value)} />}

      </TimelineTools>

      {/* ── Ruler row (above the layer sections, share scroll horizontally) ── */}
      <div className="flex border-b border-gray-700 shrink-0">
        <div className="shrink-0 border-r border-gray-700 bg-gray-900 flex items-center px-2 gap-1.5"
             style={{ width: labelColWidth }}>
          {layerEditing ? <button type="button" className="compact-layer-add" aria-label="Add Layer" aria-haspopup="menu"
            aria-expanded={addLayerMenu.isOpen} onClick={event => {
              if (addLayerMenu.isOpen) { addLayerMenu.close(); return }
              const rect = event.currentTarget.getBoundingClientRect()
              addLayerMenu.open({ clientX: rect.left, clientY: rect.bottom })
            }}>+ Layer</button> : <span className="text-[10px] text-gray-500 shrink-0">🔍</span>}
          <input
            type="text"
            value={layerFilter}
            onChange={(e) => setLayerFilter(e.target.value)}
            placeholder="Filter layers…"
            className="flex-1 bg-transparent border-0 text-[10px] text-gray-300 placeholder-gray-600
                       focus:outline-none focus:text-gray-100 min-w-0"
          />
          {layerFilter && (
            <button
              onClick={() => setLayerFilter('')}
              className="text-[10px] text-gray-500 hover:text-gray-300 shrink-0"
              title="Clear filter"
            >✕</button>
          )}
          <span className="text-[10px] font-mono text-gray-500 shrink-0">
            {layerFilter ? `${visibleLayers.length}/${scene.layers.length}` : scene.layers.length}
          </span>
          {timeline && <button type="button" aria-label="Add timeline event" aria-haspopup="dialog"
            title="Add an event at the playhead" onClick={() => openTimelineEventAt(currentTimeMs)}
            className="shrink-0 rounded border border-gray-600 px-1.5 py-1 text-[10px] text-gray-200 hover:bg-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">
            + Event
          </button>}
        </div>
        {layerEditing && addLayerMenu.state && <ContextMenu x={addLayerMenu.state.x} y={addLayerMenu.state.y}
          items={buildAddLayerMenu(layerEditing.add).flatMap(item => item.kind === 'submenu' ? item.items : [item])}
          onClose={addLayerMenu.close} />}
        <div
          onPointerDown={beginColResize}
          className="w-1 shrink-0 cursor-col-resize bg-gray-700 hover:bg-blue-500 transition-colors"
          title="Drag to resize the layer column"
        />
        <div
          ref={vp.trackAreaRef}
          className="flex-1 relative overflow-hidden"
        >
          <TimelineRuler
            durationMs={duration}
            currentTimeMs={currentTimeMs}
            totalContentPx={vp.totalContentPx}
            trackWidth={vp.trackWidth}
            frameRate={scene.composition.frameRate}
            scrollLeftPx={vp.scrollLeftPx}
            msToScreenPx={vp.msToScreenPx}
            clientXToMs={vp.clientXToMs}
            onSeek={onTimeChange}
            onRangeSelect={rangeSelectKfs}
            onCreateMarker={createMarkerAt}
          />
          {/* BL-11: Work Area brackets — render below the ruler so the shaded
              tint sits on top of ticks without hiding them. */}
          {timeline && (
            <WorkAreaOverlay
              inMs={timeline.workAreaInMs}
              outMs={timeline.workAreaOutMs}
              durationMs={duration}
              trackWidth={vp.trackWidth}
              msToScreenPx={vp.msToScreenPx}
              clientXToMs={vp.clientXToMs}
              onChange={setWorkAreaRange}
            />
          )}
          {/* BL-11: Marker flags */}
          {timeline?.markers && timeline.markers.length > 0 && (
            <MarkerOverlay
              markers={timeline.markers}
              msToScreenPx={vp.msToScreenPx}
              clientXToMs={vp.clientXToMs}
              durationMs={duration}
              onSeek={onTimeChange}
              onMoveMarker={(m, fromMs, toMs) => moveMarker(m.id, fromMs, toMs)}
              onContextMenu={(m, e) => {
                e.preventDefault()
                setCtxKf(null); setCtxLayerBar(null); setCtxTrackArea(null); setCtxTrackHeader(null)
                setCtxMarker({ markerId: m.id })
                ctxMenu.open(e)
              }}
            />
          )}
          {/* BL-07: Scale Handles overlay — only when 2+ kfs span a real range */}
          {selectionTimeBounds && (
            <ScaleHandlesOverlay key={selectedTimelineId} onBegin={() => scale.controls.begin()} onCancel={scale.controls.cancel}
              minMs={selectionTimeBounds.minMs}
              maxMs={selectionTimeBounds.maxMs}
              msToScreenPx={vp.msToScreenPx}
              clientXToMs={vp.clientXToMs}
              durationMs={duration}
              groupWidth={vp.trackWidth}
              onMoveSelection={moveSelectedKeyRange}
              onApply={scale.controls.apply} onPreview={scale.controls.preview}
            />
          )}
          {/* Bookmark flags — overlayed on top of the ruler */}
          {bookmarks.map((bk, i) => bk == null ? null : (
            <div
              key={i}
              className="absolute top-0 h-6 flex items-end justify-center pointer-events-auto cursor-pointer
                         text-[8px] font-mono text-purple-200 hover:text-white group z-10"
              style={{ left: `${vp.msToScreenPx(bk) - 6}px`, width: 12 }}
              onClick={() => jumpToBookmark(i)}
              onContextMenu={(e) => {
                e.preventDefault()
                setBookmarks((prev) => { const n = [...prev]; n[i] = null; return n })
              }}
              title={`Bookmark ${i + 1} @ ${Math.round(bk)}ms · Cmd+${i + 1} jump · Right-click clear`}
            >
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-0.5 h-full bg-purple-500/60 group-hover:bg-purple-300" />
              <span className="relative bg-purple-700 px-1 rounded-sm leading-none">{i + 1}</span>
            </div>
          ))}
          {timeline && (!compact || settings.timelineMode === 'segments' || !!timeline.segments?.length) && (
            <SegmentStrip
              segments={timeline.segments ?? []}
              durationMs={duration}
              totalContentPx={vp.totalContentPx}
              msToScreenPx={vp.msToScreenPx}
              clientXToMs={vp.clientXToMs}
              activeSegmentId={activeSegmentId ?? null}
              onCreateAt={(ms) => {
                // Default a fresh segment to 400ms wide starting at the click point.
                const startMs = Math.max(0, Math.min(duration - 100, Math.round(ms)))
                const endMs   = Math.min(duration, startMs + Math.min(400, duration - startMs))
                setSegmentModal({
                  mode: 'create',
                  segment: newTimelineSegment(startMs, endMs),
                })
              }}
              onEdit={(seg) => setSegmentModal({ mode: 'edit', segment: seg })}
              onPlay={(segId) => onPlaySegment?.(timeline.id, segId)}
              onDelete={(seg) => dispatchCommand(makeDeleteSegmentCmd(timeline.id, seg))}
            />
          )}
          {/* ── EventStrip (BL-36) ───────────────────────────────────────── */}
          {timeline && (!compact || settings.timelineMode === 'segments' || !!timeline.events?.length) && (
            <EventStrip
              events={timeline.events ?? []}
              durationMs={duration}
              totalContentPx={vp.totalContentPx}
              msToScreenPx={vp.msToScreenPx}
              clientXToMs={vp.clientXToMs}
              onCreateAt={openTimelineEventAt}
              onEdit={event => setEventDialog({ timelineId: timeline.id, eventId: event.id, name: event.name, timeMs: event.timeMs })}
              onDelete={event => dispatchCommand(makeDeleteEventCmd(timeline.id, event))}
            />
          )}
        </div>
      </div>

      {/* ── Layer sections (scrollable vertically) ───────────────────────── */}
      <div
        ref={lassoContainerRef}
        className="flex-1 min-h-[60px] overflow-y-auto relative"
        onClick={(e) => { if (e.target === e.currentTarget) onSelectKeyframes(new Set()) }}
        {...marquee.bindings}
        aria-label="Timeline key selection area"
        title="Drag empty space to select keys · Shift/Cmd/Ctrl adds · Escape cancels"
      >
        {scene.layers.length === 0 && (
          <div className="p-6 text-center text-xs text-gray-600">
            No layers yet. Add one from the left panel.
          </div>
        )}
        {scene.layers.length > 0 && visibleLayers.length === 0 && !layerFilter && timeline?.layerIds !== undefined && (
          <div className="p-8 text-center text-xs text-gray-500 select-none pointer-events-none">
            <div className="text-2xl mb-2 opacity-40">⟶</div>
            <div>Drag a layer from the Layers panel to animate it.</div>
          </div>
        )}
        {scene.layers.length > 0 && visibleLayers.length === 0 && layerFilter && (
          <div className="p-6 text-center text-xs text-gray-600">
            No layers match &ldquo;{layerFilter}&rdquo;.
            <button
              onClick={() => setLayerFilter('')}
              className="ml-2 text-blue-400 hover:text-blue-300 underline underline-offset-2"
            >clear filter</button>
          </div>
        )}

        {propFilter && (
          <div className="px-3 py-1.5 text-[11px] text-gray-400 bg-gray-850 border-b border-gray-800 flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-blue-600/20 text-blue-300 font-medium capitalize">
              {propFilter === 'all' ? 'Animated properties' : propFilter}
            </span>
            <span className="text-gray-500">only</span>
            <button
              onClick={() => setPropFilter(null)}
              className="ml-auto text-blue-400 hover:text-blue-300 underline underline-offset-2"
            >clear</button>
          </div>
        )}

        <div ref={sectionContentRef} role="tree" aria-label="Timeline layer hierarchy">
        <WindowedRows layout={sectionLayout} indices={sectionWindow.indices} rowKey={index => sectionKeys[index]}
          renderRow={(index, attributes) => {
          const { layer, tracks, expanded, depth, hasChildren, timelineEligible, showTracks } = sectionRows[index]
          return (
          <LayerTimelineSection
            attributes={attributes}
            scrollRef={lassoContainerRef}
            layerEditing={layerEditing}
            requestRename={renamingId === layer.id}
            onRenameFinished={() => setRenamingId(null)}
            allTracks={compact && showTracks ? layerTracks.forLayer(layer.id) : undefined}
            videoAsset={compact && layer.type === 'video' ? assetById.get(layer.video?.assetId ?? '') : undefined}
            layer={layer}
            tracks={tracks}
            expanded={expanded}
            depth={depth} hasChildren={hasChildren} childrenExpanded={!hierarchy.collapsedBranches.has(layer.id)}
            contextOnly={!timelineEligible} propertiesAvailable={showTracks}
            onToggleChildren={() => hierarchy.toggleBranch(layer.id)}
            onNavigate={direction => {
              if (direction === 'parent') sectionWindow.focusKey(layer.parentId ?? '')
              else if (direction === 'child') { if (sectionRows[index + 1]?.depth > depth) sectionWindow.focus(index + 1) }
              else sectionWindow.focus(index + (direction === 'up' ? -1 : 1))
            }}
            graphMode={settings.timelineMode === 'curve'}
            isPrimary={selectedLayerId === layer.id}
            isInSet={selectedLayerIds.has(layer.id)}
            trackWidth={vp.trackWidth}
            msToScreenPx={vp.msToScreenPx}
            visibleStartMs={vp.visibleStartMs}
            visibleEndMs={vp.visibleEndMs}
            selectedKfIds={selectedKfIds}
            previewMs={keyPreviewMs}
            keyGroupScale={compact ? { gestures: scale.controls, durationMs: duration, clientXToMs: vp.clientXToMs,
              beginMove: beginKeyRangeMove, select: selectKeyRange } : undefined}
            durationMs={duration}
            currentTimeMs={currentTimeMs}
            frameRate={scene.composition.frameRate}
            labelColWidth={labelColWidth}
            pinIndex={pinIndexFor.get(layer.id) ?? -1}
            pinTop={pinTopFor.get(layer.id)}
            audioContext={layer.type === 'audio' ? { scene, editor, settings, timelineId: selectedTimelineId ?? undefined, isPlaying,
              clearKeySelection: () => onSelectKeyframes(new Set<string>()) } : undefined}
            audioUrl={layer.type === 'audio' && layer.audio
              ? scene.assets?.find((a) => a.id === layer.audio!.assetId)?.url
              : undefined}
            onToggleExpand={() => toggleLayerExpand(layer.id)}
            onSelectLayer={(shift) => {
              if (compact) onSelectKeyframes(new Set())
              onSelectLayer(layer.id, shift)
            }}
            onToggleFlag={(field) => onToggleLayerFlag(layer.id, field)}
            onAddTrack={(prop) => addTrack(layer.id, prop, compact ? currentTimeMs : undefined)}
            onRemoveTrack={removeTrack}
            onAddKeyframeAtPlayhead={addKeyframeAtPlayhead}
            onDeleteKf={deleteKf}
            onSetEasing={setEasing}
            onSelectKf={selectKf}
            onBeginKfDrag={beginKfDrag}
            onKfContextMenu={openKfMenu}
            onKfDoubleClick={openKfInlineEdit}
            onLayerBarContextMenu={openLayerBarMenu}
            onTrackAreaContextMenu={openTrackAreaMenu}
            onTrackHeaderContextMenu={openTrackHeaderMenu}
            onTrackAreaDoubleClick={(target, ms) => addKeyframeAtTime(target, ms)}
            clientXToMs={vp.clientXToMs}
            parameterWires={scene.parameterWires}
            onEditWire={onEditWire}
            onLayerBarCommit={(layerId, kind, fromStart, fromEnd, toStart, toEnd) => {
              const target = scene.layers.find(layer => layer.id === layerId)
              if (target?.type === 'audio') {
                const options = { timelineId: selectedTimelineId ?? undefined }
                dispatchCommand(kind === 'move' ? makeMoveAudioClipCmd(layerId, toStart, options)
                  : makeTrimAudioClipCmd(layerId, kind === 'trimStart' ? { startMs: toStart } : { endMs: toEnd }, options))
                return
              }
              // Single command handles move + trim — linearly remaps every
              // keyframe on this layer so the inner animation scales/shifts
              // along with the bar.
              dispatchCommand(makeShiftLayerCmd(
                layerId, fromStart, fromEnd, toStart, toEnd, duration,
              ))
            }}
          />
        )}} />
        </div>

        {/* Snap indicator (single global) */}
        {snapIndicatorX != null && snapIndicatorX >= 0 && snapIndicatorX < vp.trackWidth && (
          <div
            className="absolute top-0 bottom-0 w-px bg-yellow-400 pointer-events-none z-30"
            style={{ left: `${labelColWidth + 4 +snapIndicatorX}px` }}
          />
        )}

        {/* Playhead across all layer rows */}
        {playheadX !== null && <div
          data-timeline-playhead=""
          className="absolute top-0 bottom-0 w-0.5 bg-red-500/40 pointer-events-none z-20"
          style={{ left: `${labelColWidth + 4 + playheadX}px` }}
        />}

        {/* Selection rectangle (plain empty-space drag; modifiers add) */}
        {lassoRect && (
          <div
            data-timeline-marquee="" className="absolute pointer-events-none z-30 border border-blue-400"
            style={{
              left: lassoRect.x, top: lassoRect.y,
              width: lassoRect.w, height: lassoRect.h,
              background: 'rgba(59, 130, 246, 0.12)',
              borderStyle: 'dashed',
            }}
          />
        )}
      </div>

      {/* ── Segment create / edit modal ──────────────────────────────────── */}
      {segmentModal && timeline && (
        <SegmentModal
          initial={segmentModal.segment}
          durationMs={duration}
          isCreating={segmentModal.mode === 'create'}
          onClose={() => setSegmentModal(null)}
          onSave={(next) => {
            if (segmentModal.mode === 'create') {
              dispatchCommand(makeAddSegmentCmd(timeline.id, next))
            } else {
              dispatchCommand(makeUpdateSegmentCmd(timeline.id, segmentModal.segment, next))
            }
          }}
          onDelete={segmentModal.mode === 'edit'
            ? () => dispatchCommand(makeDeleteSegmentCmd(timeline.id, segmentModal.segment))
            : undefined}
        />
      )}
      {eventDialog && <TimelineEventDialog name={eventDialog.name} timeMs={eventDialog.timeMs} onSave={applyTimelineEvent}
        onDelete={eventDialog.eventId ? () => applyTimelineEvent() : undefined} onClose={() => setEventDialog(undefined)} />}

      {/* ── Stagger Keys modal (BL-07) ───────────────────────────────────── */}
      {staggerModalOpen && (
        <StaggerKeysModal
          items={staggerSelectionItems}
          onApply={applyStagger}
          onClose={() => setStaggerModalOpen(false)}
        />
      )}

      {/* ── Inline value editor (kf double-click) ─────────────────────── */}
      {editingKf && (() => {
        const tl = scene.timelines.find((t) => t.id === selectedTimelineId)
        const tr = tl?.tracks.find((t) => t.target === editingKf.trackTarget)
        const kf = tr?.keyframes.find((k) => k.id === editingKf.kfId)
        if (!kf || typeof kf.value !== 'number' || !selectedTimelineId || !tr) {
          setEditingKf(null); return null
        }
        // Find prev / next kfs to know if IN/OUT easing is meaningful.
        const sorted   = [...tr.keyframes].sort((a, b) => a.timeMs - b.timeMs)
        const idx      = sorted.findIndex((k) => k.id === kf.id)
        const prevKf   = idx > 0                   ? sorted[idx - 1] : null
        const nextKf   = idx < sorted.length - 1   ? sorted[idx + 1] : null
        // IN easing = the easing on the PREVIOUS kf (controls the segment
        // entering THIS kf). OUT easing = this kf's own easing.
        const inEasing  = prevKf?.easing.type ?? null
        const outEasing = nextKf ? kf.easing.type : null   // no segment → no OUT

        const close = () => setEditingKf(null)
        const commit = () => {
          const nextTime = Number(editingKf.draftTime), nextValue = Number(editingKf.draftValue)
          if (!Number.isFinite(nextTime) || !Number.isFinite(nextValue)) { authoringToast.warning('Enter finite time and value.'); return }
          const base = editor.getScene(), target = editingKf.trackTarget, id = kf.id, timelineId = selectedTimelineId
          commitKeys({ label: 'Edit key time and value', execute(source) {
            const moved = nextTime === kf.timeMs ? source : applyKeyframeBatch(source, { moves: [{ timelineId, target, kfId: id, fromMs: kf.timeMs, toMs: nextTime }] }, { collisionPolicy: authoring.collisionPolicy })
            return makeUpdateKfValueCmd(timelineId, target, id, kf.value, nextValue).execute(moved)
          }, undo: () => base })
          close()
        }
        const setInEasing = (type: EasingType) => {
          if (!prevKf) return
          dispatchCommand(makeUpdateEasingCmd(
            selectedTimelineId!, editingKf.trackTarget, prevKf.id,
            prevKf.easing, { type },
          ))
        }
        const setOutEasing = (type: EasingType) => {
          if (!nextKf) return
          dispatchCommand(makeUpdateEasingCmd(
            selectedTimelineId!, editingKf.trackTarget, kf.id,
            kf.easing, { type },
          ))
        }

        return (
          <KeyframeEditWindow
            editingKf={editingKf}
            propPath={editingKf.trackTarget.replace(`layers.`, '')}
            inEasing={inEasing}
            outEasing={outEasing}
            hasPrev={!!prevKf}
            hasNext={!!nextKf}
            onChangeDraftTime={(v)  => setEditingKf({ ...editingKf, draftTime:  v })}
            onChangeDraftValue={(v) => setEditingKf({ ...editingKf, draftValue: v })}
            onMove={(x, y)          => setEditingKf({ ...editingKf, posX: x, posY: y })}
            onSetInEasing={setInEasing}
            onSetOutEasing={setOutEasing}
            onClose={close}
            onCommit={commit}
          />
        )
      })()}

      {/* ── Keyframe right-click menu ─────────────────────────────────── */}
      {ctxMenu.isOpen && ctxKf && (() => {
        const tl = scene.timelines.find((t) => t.id === selectedTimelineId)
        const tr = tl?.tracks.find((t) => t.target === ctxKf.trackTarget)
        const kf = tr?.keyframes.find((k) => k.id === ctxKf.kfId)
        if (!kf || !selectedTimelineId) { ctxMenu.close(); return null }
        const frameMs = scene.composition.frameRate > 0 ? 1000 / scene.composition.frameRate : 0
        // Collect the items the menu actions should operate on. If the user
        // right-clicked a kf that's part of a multi-selection, operate on the
        // whole selection; otherwise just the clicked kf.
        const operatingIds = selectedKfIds.has(kf.id) && selectedKfIds.size > 1
          ? Array.from(selectedKfIds)
          : [kf.id]
        const operatingItems = collectKfRefs(scene, selectedTimelineId, operatingIds)

        const items = buildKeyframeMenu(kf, {
          editValue: () => openKfInlineEdit(ctxKf.trackTarget, ctxKf.kfId, fakeEventFor(ctxMenu.state!)),
          setEasing: (k, type) => {
            const next = type === 'customBezier'
              ? { type, bezier: k.easing?.bezier ?? { cx1: 0.42, cy1: 0, cx2: 0.58, cy2: 1 } }
              : { type }
            dispatchCommand(makeUpdateEasingCmd(selectedTimelineId, ctxKf.trackTarget, k.id, k.easing, next))
          },
          deleteKf: () => dispatchCommand(makeDeleteKfCmd(selectedTimelineId, ctxKf.trackTarget, kf)),
          duplicateKf: (k) => {
            const clone = { ...k, id: nextKfId(), timeMs: k.timeMs + Math.max(100, frameMs) }
            if (commitKeys(makePasteKfCmd([{ timelineId: selectedTimelineId, target: ctxKf.trackTarget, kf: clone,
              copiedFrom: ['key', selectedTimelineId, ctxKf.trackTarget, k.id] }], { collisionPolicy: authoring.collisionPolicy }))) onSelectKeyframes(new Set([clone.id]))
          },
          alignToFrame: frameMs > 0 ? () => {
            const cmd = makeAlignToFrameCmd(scene, operatingItems, scene.composition.frameRate, { collisionPolicy: authoring.collisionPolicy })
            if (cmd) commitKeys(cmd)
          } : undefined,
          mirrorTiming: operatingItems.length > 1 ? () => {
            const cmd = makeMirrorTimingCmd(scene, operatingItems, { collisionPolicy: authoring.collisionPolicy })
            if (cmd) commitKeys(cmd)
          } : undefined,
          setTangentMode: (k, mode) => {
            const prevKf = k
            dispatchCommand({
              label: `Set Tangent: ${mode}`,
              execute: (s) => mapKfInScene(s, selectedTimelineId, ctxKf.trackTarget, k.id,
                (kk) => ({ ...kk, tangentMode: mode })),
              undo:    (s) => mapKfInScene(s, selectedTimelineId, ctxKf.trackTarget, k.id,
                (kk) => ({ ...kk, tangentMode: prevKf.tangentMode })),
            })
          },
          convertToHold: (k) => dispatchCommand(
            makeUpdateEasingCmd(selectedTimelineId, ctxKf.trackTarget, k.id, k.easing, { type: 'hold' }),
          ),
        }, selectedKfIds.size)
        return (
          <ContextMenu
            x={ctxMenu.state!.x} y={ctxMenu.state!.y}
            items={items}
            onClose={() => { ctxMenu.close(); setCtxKf(null) }}
          />
        )
      })()}

      {/* ── Layer-bar right-click menu ────────────────────────────────── */}
      {ctxMenu.isOpen && ctxLayerBar && (() => {
        const layer = scene.layers.find((l) => l.id === ctxLayerBar.layerId)
        if (!layer) { ctxMenu.close(); return null }
        const clearPlan = selectedTimelineId ? prepareClearKeyframes(scene, selectedTimelineId, { kind: 'layer', layerId: layer.id }) : null
        const splitMs = currentTimeMs
        const audioRange = layer.type === 'audio' ? resolveAudioClipWindow(layer,
          scene.assets.find(asset => asset.id === layer.audio?.assetId)?.durationMs, duration) : null
        const audioOptions = { timelineId: layer.audio?.timelineId ?? selectedTimelineId ?? undefined }
        // Already-animated property paths so we don't list them twice in
        // the "Add Animation" submenu.
        const animatedOnLayer = new Set(
          (timeline?.tracks ?? [])
            .filter((t) => t.target.startsWith(`layers.${layer.id}.`))
            .map((t) => t.target.replace(`layers.${layer.id}.`, ''))
        )
        const addableProps = ANIMATABLE_PROPERTIES.filter((p) => {
          if (animatedOnLayer.has(p.path)) return false
          return isPropertyAnimatableOn(p, layer.type)
        })
        for (const { path, label } of modifierParameterChannels(layer)) {
          if (!animatedOnLayer.has(path)) addableProps.push({ path, label, group: 'Modifiers' })
        }
        // Group by category for a nice submenu structure.
        const propsByGroup = new Map<string, typeof addableProps>()
        for (const p of addableProps) {
          const arr = propsByGroup.get(p.group) ?? []
          arr.push(p)
          propsByGroup.set(p.group, arr)
        }
        const assigned = hierarchy.eligible.has(layer.id)
        const layerItems = layerEditing?.menu(layer, () => setRenamingId(layer.id)) ?? []
        const items = [
          ...layerItems,
          ...(layerItems.length ? [{ kind: 'separator' as const }] : []),
          ...(assigned ? [
          { kind: 'action' as const, label: 'Clear all keyframes', disabled: !clearPlan?.command || editor.isTransactionActive(),
            shortcut: undefined, onSelect: () => clearKeys({ kind: 'layer', layerId: layer.id }) },
          { kind: 'separator' as const },
          {
            kind: 'submenu' as const,
            label: '+ Add Animation',
            disabled: addableProps.length === 0 || !!layer.locked,
            items: Array.from(propsByGroup.entries()).flatMap(([groupName, list], i) => [
              ...(i > 0 ? [{ kind: 'separator' as const }] : []),
              {
                kind: 'action' as const,
                label: `── ${groupName} ──`,
                shortcut: undefined,
                disabled: true,
                onSelect: () => { /* header row */ },
              },
              ...list.map((p) => ({
                kind: 'action' as const,
                label: p.label,
                shortcut: undefined,
                disabled: false,
                onSelect: () => {
                  addTrack(layer.id, p.path, currentTimeMs)
                },
              })),
            ]),
          },
          { kind: 'separator' as const },
          {
            kind: 'action' as const, label: audioRange ? 'Split Audio at Playhead' : 'Split Layer at Playhead',
            shortcut: undefined, disabled: !!layer.locked || !!(audioRange && (splitMs <= audioRange.startMs || splitMs >= audioRange.endMs)),
            onSelect: () => {
              if (audioRange) { dispatchCommand(makeSplitAudioClipCmd(layer.id, splitMs, audioOptions)); return }
              const cmd = makeSplitLayerCmd(
                layer.id,
                splitMs,
                scene.composition.durationMs,
                (orig) => cloneLayerForDuplicate(orig),
              )
              if (cmd) commitKeys(cmd)
            },
          },
          { kind: 'separator' as const },
          {
            kind: 'action' as const, label: 'Trim Start to Playhead',
            shortcut: undefined,
            disabled: !!layer.locked || splitMs <= (layer.startMs ?? 0) || !!(audioRange && splitMs >= audioRange.endMs),
            onSelect: () => dispatchCommand(audioRange
              ? makeTrimAudioClipCmd(layer.id, { startMs: splitMs }, audioOptions)
              : makeTrimLayerCmd(layer.id, 'start', layer.startMs ?? 0, splitMs)),
          },
          {
            kind: 'action' as const, label: 'Trim End to Playhead',
            shortcut: undefined,
            disabled: !!layer.locked || splitMs >= (layer.endMs ?? scene.composition.durationMs) || !!(audioRange && splitMs <= audioRange.startMs),
            onSelect: () => dispatchCommand(audioRange
              ? makeTrimAudioClipCmd(layer.id, { endMs: splitMs }, audioOptions)
              : makeTrimLayerCmd(layer.id, 'end', layer.endMs ?? scene.composition.durationMs, splitMs)),
          },
          ...(audioRange ? [
            { kind: 'separator' as const },
            { kind: 'action' as const, label: layer.audio?.muted ? 'Unmute Audio' : 'Mute Audio', disabled: !!layer.locked,
              onSelect: () => dispatchCommand(makePatchAudioClipCmd(layer.id, { muted: !layer.audio?.muted }, audioOptions)) },
            { kind: 'action' as const, label: 'Reset Gain to 0 dB', disabled: !!layer.locked,
              onSelect: () => dispatchCommand(makePatchAudioClipCmd(layer.id, { volume: 1 }, audioOptions)) },
            { kind: 'action' as const, label: 'Clear Audio Fades', disabled: !!layer.locked,
              onSelect: () => dispatchCommand(makePatchAudioClipCmd(layer.id, { fadeInMs: 0, fadeOutMs: 0 }, audioOptions)) },
          ] : []),
          ] : []),
          ...(!compact ? [
          { kind: 'separator' as const },
          {
            kind: 'action' as const,
            label: layer.pinned ? '📌 Unpin Layer' : '📌 Pin Layer to Top',
            shortcut: undefined, disabled: false,
            onSelect: () => dispatchCommand(
              makeUpdateLayerCmd(layer.id, { pinned: !layer.pinned }, layer)
            ),
          },
          {
            kind: 'action' as const,
            label: layer.solo ? 'Exit Solo' : 'Solo in Timeline',
            shortcut: undefined, disabled: false,
            onSelect: () => dispatchCommand(
              makeUpdateLayerCmd(layer.id, { solo: !layer.solo }, layer)
            ),
          },
          { kind: 'separator' as const },
          {
            kind: 'submenu' as const, label: 'Color Label',
            disabled: false,
            items: LAYER_COLOR_LABELS.map((c) => ({
              kind: 'action' as const,
              label: c.label,
              shortcut: undefined,
              disabled: false,
              onSelect: () => dispatchCommand(
                makeUpdateLayerCmd(layer.id, { colorLabel: c.hex ?? undefined }, layer)
              ),
            })),
          },
          ] : []),
          ...(timeline?.layerIds !== undefined && (layer.type !== 'audio' || !layer.audio?.timelineId || layer.audio.timelineId === timeline.id) ? [
            { kind: 'separator' as const },
            {
              kind: 'action' as const,
              label: assigned ? 'Remove from Timeline' : 'Add to Timeline',
              shortcut: undefined, disabled: false,
              onSelect: () => {
                if (selectedTimelineId) dispatchCommand(assigned
                  ? makeRemoveLayerFromTimelineCmd(selectedTimelineId, layer.id)
                  : makeAddLayerToTimelineCmd(selectedTimelineId, layer.id))
                ctxMenu.close(); setCtxLayerBar(null)
              },
            },
          ] : []),
        ]
        return (
          <ContextMenu
            x={ctxMenu.state!.x} y={ctxMenu.state!.y}
            items={items}
            onClose={() => { ctxMenu.close(); setCtxLayerBar(null) }}
          />
        )
      })()}

      {/* ── Track-area right-click menu (empty space inside a property row) ── */}
      {ctxMenu.isOpen && ctxTrackArea && (() => {
        const ms = ctxTrackArea.timeMs
        const items = [
          {
            kind: 'action' as const,
            label: `Add Keyframe Here  (${Math.round(ms)}ms)`,
            shortcut: undefined, disabled: false,
            onSelect: () => addKeyframeAtTime(ctxTrackArea.trackTarget, ms),
          },
          {
            kind: 'action' as const,
            label: 'Add Keyframe at Playhead',
            shortcut: undefined, disabled: false,
            onSelect: () => addKeyframeAtPlayhead(ctxTrackArea.trackTarget),
          },
          { kind: 'separator' as const },
          {
            kind: 'action' as const,
            label: 'Set Playhead Here',
            shortcut: undefined, disabled: false,
            onSelect: () => onTimeChange(Math.max(0, Math.min(duration, ms))),
          },
        ]
        return (
          <ContextMenu
            x={ctxMenu.state!.x} y={ctxMenu.state!.y}
            items={items}
            onClose={() => { ctxMenu.close(); setCtxTrackArea(null) }}
          />
        )
      })()}

      {/* ── Marker right-click menu (BL-11) ──────────────────────────────── */}
      {ctxMenu.isOpen && ctxMarker && selectedTimelineId && timeline && (() => {
        const marker = timeline.markers?.find((m) => m.id === ctxMarker.markerId)
        if (!marker) return null
        const items = [
          {
            kind: 'action' as const,
            label: 'Rename…',
            shortcut: undefined, disabled: false,
            onSelect: () => {
              const next = window.prompt('Marker label', marker.label)
              if (next != null) renameMarker(marker, next)
            },
          },
          {
            kind: 'submenu' as const,
            label: `Color (${marker.color ?? 'default'})`,
            items: ['#a78bfa', '#fbbf24', '#34d399', '#f87171', '#22d3ee', '#fb7185', '#e5e7eb']
              .map((c) => ({
                kind: 'action' as const,
                label: `${marker.color === c ? '✓ ' : '   '}${c}`,
                disabled: false,
                onSelect: () => recolorMarker(marker, c),
              })),
          },
          { kind: 'separator' as const },
          {
            kind: 'action' as const,
            label: `Jump to marker  (${Math.round(marker.timeMs)}ms)`,
            shortcut: undefined, disabled: false,
            onSelect: () => onTimeChange(marker.timeMs),
          },
          { kind: 'separator' as const },
          {
            kind: 'action' as const,
            label: 'Delete Marker',
            shortcut: '⌫', disabled: false,
            onSelect: () => deleteMarker(marker),
          },
        ]
        return (
          <ContextMenu
            x={ctxMenu.state!.x} y={ctxMenu.state!.y}
            items={items}
            onClose={() => { ctxMenu.close(); setCtxMarker(null) }}
          />
        )
      })()}

      {/* ── Track-header right-click menu (BL-45 OOR + BL-05 Wire actions) ─── */}
      {ctxMenu.isOpen && ctxTrackHeader && selectedTimelineId && timeline && (() => {
        const track = timeline.tracks.find((t) => t.target === ctxTrackHeader.trackTarget)
        if (!track) return null
        // Extract layerId + propertyPath from "layers.<id>.<prop>" track target
        const layerMatch = /^layers\.([^.]+)\.(.+)$/.exec(track.target)
        const layerIdOnTrack  = layerMatch?.[1]
        const propertyPath    = layerMatch?.[2]
        let staticValue: unknown = scene.layers.find(layer => layer.id === layerIdOnTrack)
        for (const part of propertyPath?.split('.') ?? []) staticValue = staticValue && typeof staticValue === 'object'
          ? (staticValue as Record<string, unknown>)[part] : undefined
        const supportsScalar = isScalarNumericTrack(track, staticValue)
        const wireOnProp = (layerIdOnTrack && propertyPath)
          ? (scene.parameterWires ?? []).find(
              (w) => w.enabled && w.target.layerId === layerIdOnTrack && w.target.propertyPath === propertyPath
            ) ?? null
          : null

        type Item = Parameters<typeof ContextMenu>[0]['items'][number]
        const clearPlan = prepareClearKeyframes(scene, selectedTimelineId, { kind: 'track', target: track.target })
        const items: Item[] = [
          { kind: 'action', label: 'Clear all keyframes', disabled: !clearPlan.command || editor.isTransactionActive(),
            onSelect: () => clearKeys({ kind: 'track', target: track.target }) },
          { kind: 'separator' },
          buildOutOfRangeSubmenu(track.outOfRange, (next) => {
            dispatchCommand(
              makeSetOutOfRangeCmd(selectedTimelineId, track.target, track.outOfRange, next),
            )
          }),
          // BL-50 — Controller ▸ (switch between keyframe / waveform / noise)
          {
            kind: 'submenu', label: 'Controller', disabled: false,
            items: [
              {
                kind: 'action' as const,
                label: (!track.controller || track.controller.type === 'keyframe' ? '● ' : '  ') + 'Keyframe',
                shortcut: undefined, disabled: false,
                onSelect: () => dispatchCommand(makeSetTrackControllerCmd(
                  selectedTimelineId, track.target, track.controller, { type: 'keyframe' },
                )),
              },
              {
                kind: 'action' as const,
                label: (track.controller?.type === 'waveform' ? '● ' : '  ') + 'Waveform (sine / square / saw)',
                shortcut: undefined, disabled: !supportsScalar,
                onSelect: () => dispatchCommand(makeSetTrackControllerCmd(
                  selectedTimelineId, track.target, track.controller,
                  { type: 'waveform', waveform: { ...DEFAULT_WAVEFORM_PARAMS } },
                )),
              },
              {
                kind: 'action' as const,
                label: (track.controller?.type === 'noise' ? '● ' : '  ') + 'Noise (deterministic fbm)',
                shortcut: undefined, disabled: !supportsScalar,
                onSelect: () => dispatchCommand(makeSetTrackControllerCmd(
                  selectedTimelineId, track.target, track.controller,
                  { type: 'noise', noise: { ...DEFAULT_NOISE_PARAMS } },
                )),
              },
            ],
          },
          // BL-46 — Add Modifier ▸ (track-scope)
          {
            kind: 'submenu', label: '+ Add Modifier', disabled: !supportsScalar,
            items: BL46_MODIFIER_TYPES.map((type) => ({
              kind: 'action' as const,
              label: BL46_MODIFIER_LABEL[type] ?? type,
              shortcut: undefined,
              disabled: !supportsScalar,
              onSelect: () => {
                const m: CurveModifier = {
                  id: nextModifierId(),
                  type, enabled: true, blendMode: 'add', weight: 1,
                  parameters: defaultParametersFor(type),
                }
                dispatchCommand(makeAddCurveModifierCmd(
                  selectedTimelineId,
                  { kind: 'track', target: track.target },
                  m,
                ))
              },
            })),
          },
        ]
        // BL-51 polish — "Bake to Keyframes" appears when the track has
        // any signal-system feature that a basic interpolator can't replay.
        const usesSig =
          (track.modifiers && track.modifiers.length > 0) ||
          (track.controller && track.controller.type !== 'keyframe') ||
          !!track.easeCurve || !!track.timeWarp || !!track.multiplierCurve ||
          (track.outOfRange && (track.outOfRange.before !== 'constant' || track.outOfRange.after !== 'constant')) ||
          (track.keyframes.some((k) => k.segmentModifiers && k.segmentModifiers.length > 0))
        if (usesSig) {
          items.push({ kind: 'separator' })
          items.push({
            kind: 'action', label: 'Bake Track to Keyframes',
            shortcut: undefined, disabled: !supportsScalar,
            onSelect: () => setBakeTarget(track.target),
          })
        }
        const wireTargetLayer = layerIdOnTrack ? scene.layers.find(layer => layer.id === layerIdOnTrack) : undefined
        const wireTarget = wireTargetLayer && propertyPath && onWireRequest ? wireTargetChannel(wireTargetLayer, propertyPath) : undefined
        if (wireOnProp && onEditWire || wireTarget) {
          items.push({ kind: 'separator' })
          if (wireOnProp) {
            items.push({
              kind: 'action', label: 'Edit Wire…', shortcut: undefined, disabled: !onEditWire,
              onSelect: () => { onEditWire?.(wireOnProp) },
            })
          } else if (wireTarget && onWireRequest) {
            items.push({
              kind: 'action', label: 'Wire This Parameter…',
              onSelect: () => onWireRequest(wireTarget),
            })
          }
        }
        return (
          <ContextMenu
            x={ctxMenu.state!.x} y={ctxMenu.state!.y}
            items={items}
            onClose={() => { ctxMenu.close(); setCtxTrackHeader(null) }}
          />
        )
      })()}

      {/* ── KeySelection floating toolbar (2+ keys selected) ─────────────── */}
      {selectedKfIds.size >= 2 && (
        <div className="flex items-center gap-2 px-3 py-1 border-t border-yellow-700/40
                        bg-yellow-950/30 text-[10px] shrink-0">
          <span className="text-yellow-600 font-mono">{selectedKfIds.size} keys</span>
          <div className="w-px h-3 bg-yellow-800/50" />
          {(['easeIn', 'easeOut', 'easeInOut', 'linear'] as EasingType[]).map((et) => (
            <button
              key={et}
              onClick={() => easeSelectedKfs(et)}
              className="px-2 py-0.5 rounded bg-yellow-900/40 hover:bg-yellow-800/60
                         text-yellow-400 hover:text-yellow-200 border border-yellow-800/40
                         transition-colors"
            >{et}</button>
          ))}
          <div className="w-px h-3 bg-yellow-800/50" />
          <button
            onClick={() => {
              if (!selectedTimelineId || !timeline) return
              const operatingItems = Array.from(selectedKfIds).flatMap((kfId) => {
                const track = timeline.tracks.find((t) => t.keyframes.some((k) => k.id === kfId))
                return track ? [{ kfId, target: track.target, timelineId: selectedTimelineId }] : []
              })
              const cmd = makeAlignToFrameCmd(scene, operatingItems, scene.composition.frameRate, { collisionPolicy: authoring.collisionPolicy })
              if (cmd) dispatchCommand(cmd)
            }}
            className="px-2 py-0.5 rounded bg-yellow-900/40 hover:bg-yellow-800/60
                       text-yellow-400 hover:text-yellow-200 border border-yellow-800/40
                       transition-colors"
          >Align ⌦</button>
          <button
            onClick={deleteSelectedKfs}
            className="ml-auto px-2 py-0.5 rounded bg-red-950/40 hover:bg-red-900/60
                       text-red-400 hover:text-red-200 border border-red-800/40 transition-colors"
          >Delete</button>
        </div>
      )}

      {/* ── Minimap (BL-43) — quick overview + pan ────────────────────────── */}
      <TimelineMinimap
        durationMs={duration}
        currentTimeMs={currentTimeMs}
        timeline={editorTimeline}
        scrollLeftPx={vp.scrollLeftPx}
        totalContentPx={vp.totalContentPx}
        trackWidth={vp.trackWidth}
        setScrollLeftPx={vp.setScrollLeftPx}
        setVisibleRange={vp.setVisibleRange}
        labelColWidth={labelColWidth + 4}
        onSeek={time => onTimeChange(timelineFrameSeek(time, duration, scene.composition.frameRate))}
      />

      {/* ── BL-07: Keyframe Spreadsheet drawer (toggled by ⊞ Sheet) ─────── */}
      {keySheetOpen && selectedTimelineId && (
        <KeyframeSpreadsheet
          rows={spreadsheetRows}
          onUpdateTime={(kfId, target, fromMs, toMs) =>
            commitKeys(makeBulkMoveKfCmd([{ timelineId: selectedTimelineId, target, kfId, fromMs, toMs }], { collisionPolicy: authoring.collisionPolicy }))
          }
          onUpdateValue={(kfId, target, fromValue, toValue) =>
            dispatchCommand(makeUpdateKfValueCmd(selectedTimelineId, target, kfId, fromValue, toValue))
          }
          onUpdateEasing={(kfId, target, toEasing) => {
            const tr = timeline?.tracks.find((t) => t.target === target)
            const kf = tr?.keyframes.find((k) => k.id === kfId)
            if (!kf) return
            dispatchCommand(makeUpdateEasingCmd(selectedTimelineId, target, kfId, kf.easing, { type: toEasing }))
          }}
          onDelete={(kfId, target) => {
            const tr = timeline?.tracks.find((t) => t.target === target)
            const kf = tr?.keyframes.find((k) => k.id === kfId)
            if (!kf) return
            dispatchCommand(makeDeleteKfCmd(selectedTimelineId, target, kf))
          }}
          onClose={() => setKeySheetOpen(false)}
        />
      )}

      {/* ── Status bar ───────────────────────────────────────────────────── */}
      <TimelineStatusBar
        currentTimeMs={currentTimeMs}
        frameRate={scene.composition.frameRate}
        selectedKfCount={selectedKfIds.size}
        zoomFactor={vp.zoomFactor}
        snapEnabled={settings.snapEnabled}
        snapLabel={drag.snapIndicatorMs != null
          ? `${Math.round(drag.snapIndicatorMs)}ms`
          : null}
        autoKeyMode={settings.autoKeyMode ?? (settings.autoKeyframe ? 'auto' : 'manual')}
      />
    </div>
  )
}

// Synthetic event shape used to fire openKfInlineEdit from the menu —
// the input only reads clientX/Y, so this minimal shape is enough.
function fakeEventFor(p: { x: number; y: number }): React.MouseEvent {
  return {
    preventDefault: () => {},
    stopPropagation: () => {},
    clientX: p.x, clientY: p.y,
    currentTarget: { getBoundingClientRect: () => ({ left: p.x, top: p.y, right: p.x, bottom: p.y, width: 0, height: 0, x: p.x, y: p.y, toJSON: () => '' }) } as unknown as Element,
  } as unknown as React.MouseEvent
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Collect (kfId, target, timelineId) refs for a set of kfIds — used by the
 *  multi-kf commands (mirror, align-to-frame). */
function collectKfRefs(
  scene: ChronoScene,
  timelineId: string,
  kfIds: string[],
): { kfId: string; target: string; timelineId: string }[] {
  const set = new Set(kfIds)
  const out: { kfId: string; target: string; timelineId: string }[] = []
  const tl = scene.timelines.find((t) => t.id === timelineId)
  if (!tl) return out
  for (const track of tl.tracks) {
    for (const kf of track.keyframes) {
      if (set.has(kf.id)) out.push({ kfId: kf.id, target: track.target, timelineId })
    }
  }
  return out
}

/** Immutable map over a single keyframe by id — used by tangent-mode command. */
function mapKfInScene(
  scene: ChronoScene,
  timelineId: string,
  trackTarget: string,
  kfId: string,
  fn: (kf: Keyframe) => Keyframe,
): ChronoScene {
  return {
    ...scene,
    timelines: scene.timelines.map((tl) => tl.id !== timelineId ? tl :
      { ...tl, tracks: tl.tracks.map((t) => t.target !== trackTarget ? t :
        { ...t, keyframes: t.keyframes.map((k) => k.id !== kfId ? k : fn(k)) }) }),
  }
}

function collectGroupSnapshots(
  scene: ChronoScene,
  timelineId: string,
  selectedKfIds: Set<string>,
  leader: DragSnapshot,
): DragSnapshot[] {
  const out: DragSnapshot[] = [leader]
  const tl = scene.timelines.find((t) => t.id === timelineId)
  if (!tl) return out
  for (const track of tl.tracks) {
    for (const kf of track.keyframes) {
      if (kf.id === leader.kfId || !selectedKfIds.has(kf.id)) continue
      out.push({ kfId: kf.id, trackTarget: track.target, timelineId, originalMs: kf.timeMs })
    }
  }
  return out
}

// ── KeyframeEditWindow ─────────────────────────────────────────────────────
// Floating, draggable, modeless edit window. Non-modal so the underlying
// timeline stays fully interactive while it's open. Opens to the right of
// the clicked keyframe (or flipped to the left if there's no room),
// vertically centred on the kf. After the first paint the user can drag
// it anywhere by the title bar; the position sticks in `editingKf.posX/Y`
// so re-renders don't bounce it back.

const POPOVER_W = 252
const POPOVER_H = 220
const ANCHOR_GAP = 14

function KeyframeEditWindow({
  editingKf, propPath, inEasing, outEasing, hasPrev, hasNext,
  onChangeDraftTime, onChangeDraftValue, onMove,
  onSetInEasing, onSetOutEasing, onClose, onCommit,
}: {
  editingKf: {
    anchorX: number; anchorY: number
    posX: number | null; posY: number | null
    draftTime: string; draftValue: string
  }
  propPath: string
  inEasing: EasingType | null
  outEasing: EasingType | null
  hasPrev: boolean
  hasNext: boolean
  onChangeDraftTime:  (v: string) => void
  onChangeDraftValue: (v: string) => void
  onMove:             (x: number, y: number) => void
  onSetInEasing:      (t: EasingType) => void
  onSetOutEasing:     (t: EasingType) => void
  onClose:            () => void
  onCommit:           () => void
}) {
  const { left, top } = useMemo(() => {
    if (editingKf.posX != null && editingKf.posY != null) {
      return { left: editingKf.posX, top: editingKf.posY }
    }
    // Initial placement. Pick the side (above/below, right/left) with more
    // space. If neither side fits comfortably, fall back to anchoring at
    // the centre of the viewport — guarantees the popover is fully visible
    // even when the kf is in a tiny dock leaf at the screen edge.
    const vw = typeof window !== 'undefined' ? window.innerWidth  : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight :  720
    const ax = editingKf.anchorX
    const ay = editingKf.anchorY
    // Horizontal — prefer the side with more space.
    const rightSpace = vw - ax - 8
    const leftSpace  = ax - 8
    let l: number
    if (rightSpace >= POPOVER_W + ANCHOR_GAP)      l = ax + ANCHOR_GAP
    else if (leftSpace >= POPOVER_W + ANCHOR_GAP)  l = ax - ANCHOR_GAP - POPOVER_W
    else                                           l = (vw - POPOVER_W) / 2
    // Vertical — prefer above (keeps kf visible). Flip below if no room.
    const topSpace    = ay - 8
    const bottomSpace = vh - ay - 8
    let t: number
    if (topSpace >= POPOVER_H + ANCHOR_GAP)        t = ay - POPOVER_H - ANCHOR_GAP
    else if (bottomSpace >= POPOVER_H + ANCHOR_GAP) t = ay + ANCHOR_GAP
    else                                            t = (vh - POPOVER_H) / 2
    // Final safety clamp — never let the window escape the viewport.
    l = Math.max(8, Math.min(vw - POPOVER_W - 8, l))
    t = Math.max(8, Math.min(vh - POPOVER_H - 8, t))
    return { left: l, top: t }
  }, [editingKf.anchorX, editingKf.anchorY, editingKf.posX, editingKf.posY])

  // Drag from the title bar — global pointer listeners so the drag tracks
  // even when the cursor leaves the title bar mid-drag.
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  useEffect(() => {
    if (!dragRef.current) return
    const onMoveEv = (e: PointerEvent) => {
      const d = dragRef.current; if (!d) return
      const vw = window.innerWidth, vh = window.innerHeight
      const nx = Math.max(8, Math.min(vw - POPOVER_W - 8, d.origX + e.clientX - d.startX))
      const ny = Math.max(8, Math.min(vh - POPOVER_H - 8, d.origY + e.clientY - d.startY))
      onMove(nx, ny)
    }
    const onUp = () => { dragRef.current = null }
    window.addEventListener('pointermove', onMoveEv)
    window.addEventListener('pointerup',   onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMoveEv)
      window.removeEventListener('pointerup',   onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }) // re-arm each render — ref drives the actual gating

  // Click-outside close — non-modal, so we listen at the document level
  // and ignore clicks inside the window. Stop closing if the user is
  // mid-drag (rare race when releasing the pointer over an unrelated area).
  const windowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (dragRef.current) return
      if (windowRef.current && windowRef.current.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  const beginDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    dragRef.current = {
      startX: e.clientX, startY: e.clientY,
      origX: left, origY: top,
    }
  }

  return (
    <div
      ref={windowRef}
      className="fixed z-50 bg-gray-900 border border-gray-700 rounded-md shadow-2xl
                 text-[11px] text-gray-300 select-none"
      style={{ left, top, width: POPOVER_W }}
      onKeyDown={(e) => {
        if (e.key === 'Enter')  { e.preventDefault(); onCommit() }
        if (e.key === 'Escape') { e.preventDefault(); onClose() }
        e.stopPropagation()
      }}
    >
      {/* Title bar — drag handle + close */}
      <div
        className="flex items-center justify-between px-2 py-1 bg-gray-800
                   rounded-t-md border-b border-gray-700 cursor-move"
        onPointerDown={beginDrag}
      >
        <span className="text-[10px] font-mono text-gray-400 truncate" title={propPath}>
          {propPath}
        </span>
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          className="w-4 h-4 flex items-center justify-center text-gray-500 hover:text-white
                     hover:bg-gray-700 rounded leading-none"
          title="Close (Esc)"
        >×</button>
      </div>

      <div className="p-3">
        <div className="grid grid-cols-2 gap-2 mb-3">
          <label className="flex flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-wider text-gray-600">Time (ms)</span>
            <CalculationNumberInput aria-label="editing Kf draft Time"
              autoFocus value={editingKf.draftTime}
              onChange={(e) => onChangeDraftTime(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              className="px-1.5 py-1 bg-gray-950 border border-gray-700 rounded
                         text-white font-mono focus:outline-none focus:border-blue-500" onCalculate={calculated => onChangeDraftTime(String(calculated))} />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-[9px] uppercase tracking-wider text-gray-600">Value</span>
            <CalculationNumberInput aria-label="editing Kf draft Value" step="any" value={editingKf.draftValue}
              onChange={(e) => onChangeDraftValue(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              className="px-1.5 py-1 bg-gray-950 border border-gray-700 rounded
                         text-white font-mono focus:outline-none focus:border-blue-500" onCalculate={calculated => onChangeDraftValue(String(calculated))} />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 mb-3">
          <EasingSlot
            label="In"
            value={inEasing}
            disabled={!hasPrev}
            emptyLabel={!hasPrev ? '— no prev key —' : undefined}
            onChange={onSetInEasing}
          />
          <EasingSlot
            label="Out"
            value={outEasing}
            disabled={!hasNext}
            emptyLabel={!hasNext ? '— no next key —' : undefined}
            onChange={onSetOutEasing}
          />
        </div>

        <div className="flex justify-end gap-1">
          <button
            onClick={onClose}
            className="px-2 py-1 text-[10px] bg-gray-800 hover:bg-gray-700 rounded text-gray-400"
          >Cancel</button>
          <button
            onClick={onCommit}
            className="px-2 py-1 text-[10px] bg-blue-600 hover:bg-blue-500 rounded text-white"
          >Apply  ↵</button>
        </div>
      </div>
    </div>
  )
}

// ── EasingSlot ─────────────────────────────────────────────────────────────
// Small <select> used in the keyframe edit popover for IN / OUT easing.
// When `disabled` is true (no neighbouring keyframe) we render a flat
// placeholder line instead of an empty <select> so the user instantly sees
// "nothing to set here" without trying to interact.
const EASING_OPTIONS: { value: EasingType; label: string }[] = [
  { value: 'linear',       label: 'Linear' },
  { value: 'easeIn',       label: 'Ease In' },
  { value: 'easeOut',      label: 'Ease Out' },
  { value: 'easeInOut',    label: 'Ease In/Out' },
  { value: 'hold',         label: 'Hold' },
  { value: 'customBezier', label: 'Custom Bezier' },
]
function EasingSlot({
  label, value, disabled, emptyLabel, onChange,
}: {
  label:      string
  value:      EasingType | null
  disabled:   boolean
  emptyLabel?: string
  onChange:   (type: EasingType) => void
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[9px] uppercase tracking-wider text-gray-600">{label}</span>
      {disabled ? (
        <div className="px-1.5 py-1 bg-gray-950/50 border border-dashed border-gray-800
                        rounded text-[9px] text-gray-600 italic text-center select-none">
          {emptyLabel ?? '— n/a —'}
        </div>
      ) : (
        <select
          value={value ?? 'linear'}
          onChange={(e) => onChange(e.target.value as EasingType)}
          className="px-1.5 py-1 bg-gray-950 border border-gray-700 rounded
                     text-white font-mono focus:outline-none focus:border-blue-500"
        >
          {EASING_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      )}
    </div>
  )
}
