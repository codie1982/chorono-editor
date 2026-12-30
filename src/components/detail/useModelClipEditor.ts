'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { usePlayback } from '@/app/hooks/usePlayback'
import { useKeyframeClipboard } from '@/app/hooks/useKeyframeClipboard'
import { keyframePlaybackRange } from '@/lib/timeline/keyframePlaybackRange'
import { useEditorDisplayAvailable } from '@/components/editorDisplay/useEditorDisplay'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeKeyframeLayerSnapshotCmd } from '@/lib/editor/commands-keyframe'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { contentTimelineContext } from '@/lib/timeline/authoring/TimelineAuthoringContext'
import { modelEditBase } from '@/lib/model3d/content/modelEditBase'
import { pruneModelWires } from '@/lib/model3d/wiring/modelWireSource'
import { evaluateModelDetailFrame } from '@/lib/model3d/animation/evaluateModelDetailFrame'
import { modelChannels, readModelChannelValue, sameModelChannelValue } from '@/lib/model3d/animation/modelChannels'
import { offsetModelPositionKeys } from '@/lib/model3d/animation/offsetModelPositionKeys'
import type { DopeTimeClipboard } from '@/lib/dope-sheet/timeOperations'
import { modelCrossfadeWindow, sampleModelCrossfade } from '@/lib/model3d/animation/modelCrossfade'
import { retainDraftTextureAssets } from '@/lib/model3d/texture/modelTextureDocument'
import { modelClipCommand, type ModelClipDraft } from '@/lib/editor/detail'

/** One active detail transport and a validated editor adapter over the existing
 * bounded history/transaction owner. Seeks do not change source or main time.
 * Every source preview/commit validates the private draft before publication;
 * Motion edits either key the selected clip or offset existing position keys.
 * Rest and setup edits use the static source. The authored model retains the
 * draft's active clip for read-only inspection, even during a static rig test.
 */
export function useModelClipEditor(content: ModelClipDraft, draft: EditorStateReturn, options: {
  simulationPlayback?: boolean; inMotion?: boolean; staticSetup?: boolean
} = {}) {
  const { simulationPlayback = false, inMotion = false, staticSetup = false } = options
  const displayAvailable = useEditorDisplayAvailable()
  useEffect(() => { if (!displayAvailable) draft.cancelTransaction() }, [displayAvailable, draft.cancelTransaction])
  const [selectedId, select] = useState<string | null>(content.initial.initialState.activeClipId as string | null)
  const [fade, setFade] = useState<{ fromId: string; toId: string; overlapMs: number } | null>(null)
  const [selectedKeys, setSelectedKeys] = useState(new Set<string>())
  const [autoKey, setAutoKey] = useState(false)
  const dopeClipboard = useRef<DopeTimeClipboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timeline = draft.scene.timelines.find(clip => clip.id === selectedId) ?? draft.scene.timelines[0] ?? null
  const nativeDuration = Math.max(1000, ...Object.values(draft.scene.layers[0].model3d?.content?.instances ?? {}).map(i => i.native ? (i.native.outMs - i.native.inMs) / i.native.speed : 0))
  const destination = !simulationPlayback && fade && fade.fromId === timeline?.id ? draft.scene.timelines.find(clip => clip.id === fade.toId) : undefined
  const crossfade = useMemo(() => timeline && destination && fade
    ? { destination, ...modelCrossfadeWindow(timeline, destination, fade.overlapMs) } : undefined, [timeline, destination, fade])
  useEffect(() => { if (fade && !crossfade) setFade(null) }, [crossfade, fade])
  const systems = draft.scene.layers[0].model3d?.simulation?.systems ?? []
  const durationMs = simulationPlayback && systems.length
    ? Math.max(...systems.map(s => s.source.settings.durationSeconds * 1000))
    : crossfade?.durationMs ?? timeline?.durationMs ?? nativeDuration

  const range = useMemo(() => !simulationPlayback && !crossfade && timeline?.playKeyRange ? keyframePlaybackRange(timeline) : null, [timeline, crossfade, simulationPlayback])
  const playback = usePlayback({ maxDuration: durationMs, wrapAtEnd: !simulationPlayback && !crossfade && !!timeline?.loop, range, enabled: displayAvailable })
  const context = useMemo(() => timeline ? contentTimelineContext(draft.scene, content.owner.id, timeline.id) : undefined,
    [draft.scene, timeline, content.owner.id])
  const { handlePause, handleSeek } = playback
  useEffect(() => { handlePause(); handleSeek(0); setSelectedKeys(new Set()) }, [timeline?.id, simulationPlayback, handlePause, handleSeek])
  /** Switch the temporary transport without publishing a scene change. */
  const endCrossfade = () => { if (fade) { setFade(null); handlePause(); handleSeek(0) } }
  const startCrossfade = (toId: string, overlapMs: number) => {
    if (!timeline || timeline.id === toId || !draft.scene.timelines.some(clip => clip.id === toId)) return
    handlePause(); handleSeek(0); setFade({ fromId: timeline.id, toId, overlapMs })
  }
  const authoredModel = useMemo(() => content.model(draft.scene), [content, draft.scene])
  const dirty = useMemo(() => JSON.stringify(authoredModel) !== JSON.stringify(content.owner.model3d), [content, authoredModel])

  const previewScene = useMemo(() => ({ ...draft.scene, timelines: timeline && !staticSetup ? [timeline] : [] }), [draft.scene, timeline, staticSetup])
  const frame = useMemo(() => {
    const baseOverrides = !staticSetup && crossfade && timeline && fade
      ? sampleModelCrossfade(draft.scene.layers[0], timeline, crossfade.destination, fade.overlapMs, playback.currentTimeMs) : undefined
    return evaluateModelDetailFrame(previewScene, content.owner.id, playback.currentTimeMs, baseOverrides)
  }, [previewScene, timeline, crossfade, fade, playback.currentTimeMs, content.owner.id, draft.scene.layers, staticSetup])

  /** Wrap existing native commands rather than implementing another key engine.
   * A transaction preview may be ephemeral but must satisfy the same source cap.
   */
  const guarded = (command: EditorCommand) => modelClipCommand(content, command.label, scene => {
    const next = command.execute(scene)
    const data = next.layers[0]?.model3d
    if (!data || data === scene.layers[0]?.model3d && next.assets === scene.assets) return next
    const assets = retainDraftTextureAssets(data, next.assets, content.initial.assets)
    return assets === next.assets ? next : { ...next, assets }
  })
  const editor: EditorStateReturn = { ...draft,
    dispatchCommand: command => { try { if (crossfade && !staticSetup) throw new Error('Exit the crossfade preview before editing keys or model properties.'); draft.dispatchCommand(guarded(command)); setError(null) } catch (failure) { setError(String(failure instanceof Error ? failure.message : failure)) } },
    previewTransaction: scene => { content.model(scene); draft.previewTransaction(scene) },
    commitTransaction: command => { draft.commitTransaction(guarded(command)); setError(null) },
  }
  const keyClipboard = useKeyframeClipboard({ scene: editor.scene, selectedKfIds: selectedKeys, selectedTimelineId: timeline?.id ?? null,
    currentTimeMs: playback.currentTimeMs, dispatchCommand: editor.dispatchCommand, context, onError: setError })

  /** Inspector values are evaluated at the local playhead. Source keys are
   * written from explicit edited inputs, never by copying an entire sampled
   * scene. Registered placement, camera, light, primitive and material edits
   * create keys when Auto Key is armed. A manual position edit applies an
   * offset to the active clip's existing track and its authored base together.
   */
  const commandForLayer = (next: Layer, base = draft.getCommittedScene()): EditorCommand => {
    const layer = base.layers[0]
    if (next.model3d && next.model3d.wires === layer.model3d?.wires) {
      const model3d = pruneModelWires(next.model3d)
      if (model3d !== next.model3d) next = { ...next, model3d }
    }
    content.validateLayer(next, base.assets)
    const paths = modelChannels(next.model3d)
      .filter(path => readModelChannelValue(frame.layer, path) !== undefined && !sameModelChannelValue(readModelChannelValue(next, path), readModelChannelValue(frame.layer, path)))
    const recording = inMotion && autoKey && !!timeline
    const staticLayer = modelEditBase(next, layer, frame.layer, recording)
    const offset = inMotion && !recording && timeline ? offsetModelPositionKeys(staticLayer, layer, frame.layer, timeline, paths) : undefined
    const patch = makeUpdateLayerCmd(layer.id, { model3d: (offset?.layer ?? staticLayer).model3d }, layer, { contentOwnerId: layer.id })
    const keys = recording && timeline && context && paths.length ? makeKeyframeLayerSnapshotCmd(timeline.id, next, playback.currentTimeMs, paths, context) : null
    return { label: keys ? 'Edit content key' : offset && offset.timeline !== timeline ? 'Move animation path' : 'Edit model content', execute(scene) {
      const updated = patch.execute(scene)
      if (keys) return keys.execute(updated)
      return offset && offset.timeline !== timeline
        ? { ...updated, timelines: updated.timelines.map(clip => clip.id === offset.timeline.id ? offset.timeline : clip) }
        : updated
    }, undo: () => base }
  }
  const updateLayer = (next: Layer) => {
    playback.handlePause()
    try { editor.dispatchCommand(commandForLayer(next)) }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Sample authored motion at an explicit local clip time without seeking. */
  const sampleAt = (timeMs: number, scene: ChronoScene = draft.scene) => {
    const clip = scene.timelines.find(item => item.id === timeline?.id)
    return evaluateModelDetailFrame({ ...scene, timelines: clip ? [clip] : [] }, content.owner.id, timeMs).layer
  }

  /** Clip lifecycle metadata belongs only to this private projection. */
  const change = (label: string, transform: (scene: ChronoScene) => ChronoScene) => editor.dispatchCommand({ label, execute: transform, undo: () => draft.scene })
  return { editor, timeline, context, selectedKeys, setSelectedKeys, error, setError, autoKey, setAutoKey, dopeClipboard, keyClipboard,
    select: (id: string | null) => { endCrossfade(); select(id) }, crossfade, startCrossfade, endCrossfade,
    playback, durationMs, authoredModel, previewScene, overrides: frame.overrides, previewLayer: frame.layer, sampleAt, updateLayer, commandForLayer, change, dirty }
}
