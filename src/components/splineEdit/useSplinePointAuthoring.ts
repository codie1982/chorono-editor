'use client'

import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { AnimatableValue, ChronoScene, Layer, Timeline } from '@/lib/types'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { OverrideMap } from '@/lib/evaluator'
import {
  splineCoordinatePoseValues, splineHandlePose, splineHandlePoseIds,
  splineHandlePositionPaths, splinePointPositionPaths, splinePointPoseValues,
} from '@/lib/spline/animation/pointPosition'
import { drivenSplineEditReason, editableSplineLayer, isPlainSplineCoordinateTrack } from '@/lib/spline/edit/authoringGuard'
import { propertyPathsOverlap } from '@/lib/scene/properties/propertyPathsOverlap'
import { drivenChannelReason } from '@/lib/timeline/authoring/keyableChannels'
import { assertTimelineEditTarget } from '@/lib/timeline/authoring/timelinePropertyScope'
import { frameToMs, msToFrame } from '@/lib/timeline/coordinates'
import { authoringTime } from '@/lib/timeline/authoring/timelineNavigation'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { prepareInitialSetKey } from '@/lib/timeline/authoring/initialSetKey'
import { applyViewportRecording, type ViewportRecordingSample } from '@/lib/editor/viewportRecording'
import { replaceViewportTimelineCommand } from '@/lib/editor/viewportKeyframes'
import { materializeLayerOverrides } from '@/lib/render/materializeOverrides'
import { splineSelectionMatrix, splineSelectionPivot, type SplineSelectionTransform } from '@/lib/spline/selection'
import { modifierEditsInputSpline } from '@/lib/modifiers/ModifierStackService'
import { splineEditCommand } from '@/lib/editor/spline/editCommand'
import { moveSplineHandle } from '@/lib/spline/edit/mutations'

export type SplinePointPositions = ReadonlyMap<string, Vec2>
export interface SplinePointPoseDrag {
  readonly positions: SplinePointPositions
  readonly scalarPaths: readonly string[]
  readonly hasVectorSamples: boolean
  values(paths: readonly string[], positions: SplinePointPositions): ReadonlyMap<string, AnimatableValue>
  recordVectorPositions(positions: SplinePointPositions): void
  commit(editor: EditorStateReturn, scene: ChronoScene, positions: SplinePointPositions,
    recording?: ReadonlyMap<string, readonly ViewportRecordingSample[]>): void
}
export interface SplineHandlePoseDrag extends SplinePointPoseDrag {
  move(position: Vec2): SplinePointPositions
}
interface Options {
  editor: EditorStateReturn; scene: ChronoScene; layerId: string | null; pointIds: readonly string[]
  active: boolean; timeMs: number; timelineId: string | null; timeBasis: 'globalPlayback' | 'local'
  auto: boolean; getTimeMs?: () => number; activateTimeline(id: string): void
}
type Family = 'points' | 'handles'
interface Draft { scene: ChronoScene; layerId: string; timelineId: string | null; timeMs: number; points: SplinePointPositions; handles: SplinePointPositions }
const emptyOverrides = new Map<string, AnimatableValue>()
const emptyPositions: SplinePointPositions = new Map()

/** Own editor-only unkeyed poses at one playhead. Explicit Set Key reads the
 * pose, Auto commits it directly, and Record can reuse native scalar capture.
 * Selection mode, scene, timeline or playhead changes drop the pending pose. */
export function useSplinePointAuthoring(options: Options) {
  const latest = useRef(options); latest.current = options
  const [draft, setDraft] = useState<Draft | null>(null)
  const { active, layerId, timelineId, timeMs, scene, pointIds, editor } = options
  const layer = active && layerId ? scene.layers.find(item => item.id === layerId) : undefined
  const timeline = scene.timelines.find(item => item.id === timelineId) ?? scene.timelines[0]
  const paths = layer && !modifierEditsInputSpline(layer) ? splinePointPositionPaths(layer, pointIds, timeline) : []
  const current = active && draft?.scene === scene && draft.layerId === layerId && draft.timelineId === timelineId && draft.timeMs === timeMs ? draft : null
  useEffect(() => { if (draft && !current && !editor.isTransactionActive()) setDraft(null) }, [draft, current, editor])
  const values = current ? splinePointPoseValues(current.layerId, paths, current.points) : emptyOverrides
  const overrides = current && layer ? new Map<string, AnimatableValue>([
    ...Array.from(splinePointPoseValues(layer.id, splinePointPositionPaths(layer, Array.from(current.points.keys())), current.points)),
    ...Array.from(splineCoordinatePoseValues(layer.id, 'handles', splineHandlePositionPaths(layer, Array.from(current.handles.keys())), current.handles)),
  ]) : emptyOverrides

  /** Commit one displayed local pose through the same selected-target command as
   * the Timeline. A missing Timeline follows the Point tool's existing policy. */
  function commitPose(source: ChronoScene, targetLayer: Layer, activeTimeline: Timeline | undefined,
    authoredValues: ReadonlyMap<string, AnimatableValue>) {
    const now = latest.current
    const playbackTime = now.getTimeMs?.() ?? options.timeMs
    const timeMs = activeTimeline ? authoringTime(activeTimeline, playbackTime, options.timeBasis) : playbackTime
    const setKey = { layerIds: [targetLayer.id], timeMs, keyset: 'selected' as const,
      selectedTargets: new Set(authoredValues.keys()), authoredValues }
    const plan = activeTimeline ? prepareSetKey(source, { ...setKey, timelineId: activeTimeline.id }) : prepareInitialSetKey(source, setKey)
    if (!plan.command || plan.diagnostics.length) throw new Error(plan.diagnostics[0]?.reason ?? 'No writable spline coordinate.')
    editor.commitTransaction(plan.command)
    if (plan.activateTimelineId || activeTimeline && activeTimeline.id !== options.timelineId)
      now.activateTimeline(plan.activateTimelineId ?? activeTimeline!.id)
  }

  /** Point moves borrow the displayed anchor pose and pin native track
   * ownership at pointer start. Plain unkeyed Manual source keeps its old path. */
  function prepare(source: ChronoScene, layer: Layer, ids: readonly string[], visual: OverrideMap): SplinePointPoseDrag | undefined {
    if (!options.active || options.layerId !== layer.id) return
    const raw = editableSplineLayer(source, layer.id)
    // Modifier recipes own their input controls even when Timeline Auto or REC is enabled.
    if (modifierEditsInputSpline(raw)) return
    const activeTimeline = source.timelines.find(item => item.id === options.timelineId) ?? source.timelines[0]
    const paths = splinePointPositionPaths(raw, ids, activeTimeline)
    if (!paths.length) return
    assertWritablePoints(source, raw, activeTimeline, ids, paths)
    const targets = new Set(paths.map(path => `layers.${layer.id}.${path}`))
    const animated = activeTimeline?.tracks.some(track => targets.has(track.target) && !!track.keyframes.length)
    if (!options.auto && !animated && !ids.some(id => current?.points.has(id))) return
    const spline = materializeLayerOverrides(raw, visual).spline!
    const positions = new Map(ids.map(id => [id, { x: spline.points[id].x, y: spline.points[id].y }]))
    return preparePose(source, layer, activeTimeline, 'points', paths, positions)
  }

  /** Own one Point or Handle drag's pending pose and frame samples. Both use the
   * same history boundary, time basis, native axes and legacy vector support. */
  function preparePose(source: ChronoScene, layer: Layer, activeTimeline: Timeline | undefined, family: Family,
    paths: readonly string[], positions: SplinePointPositions): SplinePointPoseDrag {
    const scalarPaths = paths.filter(path => /\.[xy]$/.test(path))
    const vectorPaths = paths.filter(path => !scalarPaths.includes(path))
    const encode = (paths: readonly string[], pose: SplinePointPositions) => splineCoordinatePoseValues(layer.id, family, paths, pose)
    const vectorFrames = new Map<number, ReadonlyMap<string, AnimatableValue>>()
    return { positions, scalarPaths, values: encode, get hasVectorSamples() { return vectorFrames.size > 0 }, recordVectorPositions(sample) {
      if (!activeTimeline || !vectorPaths.length || !options.getTimeMs) return
      if (!vectorFrames.size && Array.from(sample).every(([id, point]) => {
        const initial = positions.get(id)
        return initial?.x === point.x && initial.y === point.y
      })) return
      const fps = source.composition.frameRate
      const timeMs = authoringTime(activeTimeline, options.getTimeMs(), options.timeBasis)
      const frame = msToFrame(timeMs + 1e-6, fps)
      vectorFrames.set(Math.min(activeTimeline.durationMs, frameToMs(frame, fps)), encode(vectorPaths, sample))
    }, commit(editor, committed, positions, recording) {
      const now = latest.current
      if (!now.active || now.layerId !== layer.id || now.timelineId !== options.timelineId || now.auto !== options.auto
        || !now.getTimeMs && now.timeMs !== options.timeMs) throw new Error('Spline point animation context changed. Move the current points again.')
      if (!options.auto) {
        editor.cancelTransaction()
        setDraft({ scene: committed, layerId: layer.id, timelineId: options.timelineId, timeMs: options.timeMs,
          points: current?.points ?? emptyPositions, handles: current?.handles ?? emptyPositions,
          [family]: new Map([...Array.from(current?.[family] ?? []), ...Array.from(positions)]) })
        return
      }
      if (activeTimeline && (recording?.size || vectorFrames.size)) {
        let after = recording?.size ? applyViewportRecording(activeTimeline, recording) : activeTimeline
        for (const [timeMs, authoredValues] of Array.from(vectorFrames.entries()).sort((a, b) => a[0] - b[0])) {
          const staged = { ...committed, timelines: committed.timelines.map(timeline => timeline === activeTimeline ? after : timeline) }
          const key = prepareSetKey(staged, { timelineId: activeTimeline.id, layerIds: [layer.id], timeMs,
            keyset: 'selected', selectedTargets: new Set(authoredValues.keys()), authoredValues })
          if (!key.command || key.diagnostics.length) throw new Error(key.diagnostics[0]?.reason ?? 'Point recording could not set vector keys.')
          after = key.command.execute(staged).timelines.find(timeline => timeline.id === activeTimeline.id)!
        }
        editor.commitTransaction(replaceViewportTimelineCommand(activeTimeline, after))
        return
      }
      commitPose(committed, layer, activeTimeline, encode(paths, positions))
    } }
  }

  /** Resolve the displayed anchor and all affected handles before authoring so
   * that coupled edits are atomic and never overwrite a foreign driver. */
  function handleScope(source: ChronoScene, layer: Layer, handleId: string, visual: OverrideMap) {
    if (!options.active || options.layerId !== layer.id) return
    const raw = editableSplineLayer(source, layer.id)
    if (modifierEditsInputSpline(raw)) return
    const activeTimeline = source.timelines.find(item => item.id === options.timelineId) ?? source.timelines[0]
    const displayed = materializeLayerOverrides(raw, visual).spline!
    const ids = splineHandlePoseIds(displayed, handleId)
    if (!ids.length) return
    const paths = splineHandlePositionPaths(raw, ids, activeTimeline)
    for (const id of ids) {
      const handle = raw.spline.handles[id]
      if (handle.locked || raw.spline.points[handle.pointId]?.locked)
        throw new Error('Unlock the spline point and handles before changing coordinates.')
    }
    assertWritableCoordinates(source, raw, activeTimeline, paths)
    return { activeTimeline, displayed, ids, paths }
  }

  /** Handles use evaluated source positions and the existing continuity
   * edit. Manual only stages. Auto and REC use native channels. */
  function prepareHandle(source: ChronoScene, layer: Layer, handleId: string, visual: OverrideMap): SplineHandlePoseDrag | undefined {
    const scope = handleScope(source, layer, handleId, visual)
    if (!scope) return
    const { activeTimeline, displayed, ids, paths } = scope
    const pointId = displayed.handles[handleId].pointId
    const addresses = [`spline.points.${pointId}`, ...ids.map(id => `spline.handles.${id}`)]
      .map(path => `layers.${layer.id}.${path}`)
    const animated = source.timelines.some(timeline => timeline.tracks.some(track =>
      (track.keyframes.length || track.controller) && addresses.some(address => propertyPathsOverlap(address, track.target))))
    if (!options.auto && !animated && !current?.points.has(pointId) && !ids.some(id => current?.handles.has(id))) return
    const pose = preparePose(source, layer, activeTimeline, 'handles', paths, splineHandlePose(displayed, handleId, ids))
    return Object.assign(pose, { move: (position: Vec2) => splineHandlePose(displayed, handleId, ids, position) })
  }
  /** Apply a local affine to the current keyed anchor pose through normal timeline authoring. */
  function transformPositions(layer: Layer, ids: readonly string[], transform: SplineSelectionTransform,
    visual: OverrideMap, editPivot?: Vec2 | null): boolean {
    const editor = options.editor
    if (editor.isTransactionActive()) return false
    const base = editor.getScene()
    const pose = prepare(base, layer, ids, visual)
    if (!pose) return false
    const data = materializeLayerOverrides(layer, visual).spline!
    const pivot = editPivot ?? splineSelectionPivot(data, new Set(ids))
    if (!pivot) return false
    const matrix = splineSelectionMatrix(transform, pivot)
    const next = new Map(Array.from(pose.positions, ([id, point]) => [id, matrix.applyToPoint(point)]))
    if (Array.from(next).some(([id, point]) => point.x !== pose.positions.get(id)?.x || point.y !== pose.positions.get(id)?.y)) {
      pose.commit(editor, base, next)
    }
    return true
  }

  return { overrides, transformPositions, keyInput: layer ? { paths, values } : undefined, prepare, prepareHandle,
    handleKeysAvailable: !!layer && !modifierEditsInputSpline(layer),
    setHandlePosition(layer: Layer, id: string, position: Vec2, visual: OverrideMap) {
      const base = editor.getScene()
      if (editor.isTransactionActive() || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return
      const pose = prepareHandle(base, layer, id, visual)
      if (pose) {
        const initial = pose.positions.get(id)
        if (!initial || position.x !== initial.x || position.y !== initial.y) pose.commit(editor, base, pose.move(position))
        return
      }
      const raw = editableSplineLayer(base, layer.id)
      const handle = raw.spline.handles[id]
      if (!handle) return
      const ids = splineHandlePoseIds(raw.spline, id)
      const reason = drivenSplineEditReason(raw, base, 'points', handle.pointId)
      if (reason) throw new Error(reason)
      const command = splineEditCommand(base, layer.id, { kind: 'handle', ids },
        data => moveSplineHandle(data, handle.pointId, handle.kind, position.x, position.y), 'Edit spline handle')
      if (command) editor.dispatchCommand(command)
    },
    setHandleKey(layer: Layer, id: string, visual: OverrideMap) {
      const base = editor.getScene()
      if (editor.isTransactionActive()) return
      const scope = handleScope(base, layer, id, visual)
      if (!scope) return
      const { activeTimeline, displayed, ids, paths } = scope
      commitPose(base, layer, activeTimeline, splineCoordinatePoseValues(layer.id, 'handles', paths, splineHandlePose(displayed, id, ids)))
    },
    setPosition(layer: Layer, id: string, position: Vec2, visual: OverrideMap) {
      const base = options.editor.getScene()
      if (options.editor.isTransactionActive()) return false
      const pose = prepare(base, layer, [id], visual)
      if (!pose) return false
      pose.commit(options.editor, base, new Map([[id, position]]))
      return true
    },
  }
}
export type SplinePointAuthoring = ReturnType<typeof useSplinePointAuthoring>

/** Point authoring reads only native direct channels. Reject a foreign
 * timeline, unsupported drivers or locked controls before showing a draft. */
function assertWritablePoints(scene: ChronoScene, layer: Layer, timeline: Timeline | undefined, ids: readonly string[], paths: readonly string[]) {
  assertWritableCoordinates(scene, layer, timeline, paths)
  const selected = new Set(ids)
  for (const id of ids) if (layer.spline?.points[id]?.locked) throw new Error('Unlock spline points before editing their position.')
  for (const handle of Object.values(layer.spline?.handles ?? {})) if (selected.has(handle.pointId) && handle.locked)
    throw new Error('Unlock attached Bézier handles before editing this point.')
}

/** Direct coordinates may only borrow ordinary keys on the same timeline. */
function assertWritableCoordinates(scene: ChronoScene, layer: Layer, timeline: Timeline | undefined, paths: readonly string[]) {
  for (const path of paths) {
    if (timeline) assertTimelineEditTarget(scene, timeline.id, `layers.${layer.id}.${path}`)
    const reason = drivenChannelReason(scene, layer, path)
    if (reason) throw new Error(reason)
  }
  const prefixes = paths.map(path => `layers.${layer.id}.${path.replace(/\.[xy]$/, '')}`)
  for (const candidate of scene.timelines) for (const track of candidate.tracks) {
    if (!prefixes.some(target => propertyPathsOverlap(target, track.target)) || !track.keyframes.length && !track.controller) continue
    if (candidate.id !== timeline?.id) throw new Error('These spline coordinates are animated on another timeline.')
    if (!isPlainSplineCoordinateTrack(scene, layer, track)) throw new Error('Convert driven spline coordinates before changing their pose.')
  }
}
