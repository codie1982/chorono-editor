'use client'

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Vector3 } from 'three'
import { EditorPointerSession, type EditorPointerSessionHost, type EditorPointerStart } from '@/components/canvas/interactions/EditorPointerSession'
import { makeKeyframeLayerSnapshotCmd, type EditorCommand } from '@/lib/editor/commands-keyframe'
import { attachedPoint, sampledPointFrame } from '@/lib/model3d/links/pointFrame'
import { modelMotionKeyTimes, modelMotionPositionPaths, modelMotionWorldPoint, usesImportedMotionPosition, writeModelMotionWorldPoint } from '@/lib/model3d/animation/modelMotionPath'
import { modelChannels } from '@/lib/model3d/animation/modelChannels'
import { moveScenePointInView, projectScenePoint, type ProjectedScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '@/lib/model3d/source/modelSceneObjects'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { ModelImportedPositionFrame, ModelResourceLookup, ModelSelection, ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { Model3DResource } from '@/lib/model3d/types'
import type { ChronoScene } from '@/lib/types'
import type { ModelClipEditor } from '../ModelContentTimeline'

interface FrameView { camera: ModelViewCamera; width: number; height: number; near: number; far: number }

/** Sample three preceding clip frames using the same isolated scene draw as
 * the viewport. The smaller translucent canvas is presentation state only. */
export function ModelMotionGhost({ model, selection, resource, lookup, view }: {
  model: ModelClipEditor; selection: ModelSelection; resource?: Model3DResource; lookup: ModelResourceLookup; view: FrameView
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const targetIsDrawable = selection.instanceId !== SCENE_OBJECT_SELECTION_INSTANCE
  const scale = Math.min(1, 400 / Math.max(1, view.width, view.height))
  const w = Math.max(1, Math.round(view.width * scale))
  const h = Math.max(1, Math.round(view.height * scale))
  const frameRate = model.editor.scene.composition.frameRate
  const time = model.playback.currentTimeMs
  useEffect(() => {
    const node = canvas.current
    const context = node?.getContext('2d')
    const owner = node?.ownerDocument.defaultView
    if (!context || !owner || !resource || !targetIsDrawable) return
    const job = owner.requestAnimationFrame(() => {
      context.clearRect(0, 0, w, h)
      const step = 1000 / frameRate
      context.save()
      try {
        for (let lag = 3; lag > 0; lag--) {
          const sample = time - lag * step
          if (sample < 0) continue
          const data = model.sampleAt(sample).model3d
          if (!data) continue
          context.globalAlpha = .34 - lag * .07
          resource.draw(context, data, w, h, lookup, { camera: view.camera, showGrid: false, isolated: [selection], clipNear: view.near, clipFar: view.far })
        }
      } catch { context.clearRect(0, 0, w, h) }
      finally { context.restore() }
    })
    return () => owner.cancelAnimationFrame(job)
  }, [model.editor.scene, model.timeline?.id, time, frameRate, resource, lookup, selection, view.camera, view.near, view.far, w, h, targetIsDrawable])
  return targetIsDrawable ? <canvas ref={canvas} width={w} height={h} aria-label="Previous animation frames"
    className="pointer-events-none absolute inset-0 z-[2] h-full w-full" /> : null
}

interface PathSample { timeMs: number; world: Vector3; imported?: ModelImportedPositionFrame }
interface PathSamples { curve: (PathSample | undefined)[]; controls: PathSample[] }
interface PathPreview { scene: ChronoScene; command: EditorCommand; world: Vector3 }

/** Sample positions independently of viewport projection. Imported samples
 * borrow one cached actor pose. Fewer of these full hierarchy samples are
 * displayed, and duplicate control and line times share the same result. */
function sampleMotionPath(model: ModelClipEditor, source: ChronoScene, timelineId: string,
  selection: ModelSelection, paths: readonly string[], resource?: Model3DResource, lookup?: ModelResourceLookup): PathSamples {
  const timeline = source.timelines.find(clip => clip.id === timelineId)
  const layer = source.layers[0]
  if (!timeline || !layer) return { curve: [], controls: [] }
  const times = modelMotionKeyTimes(timeline, layer.id, paths)
  if (!times.length) return { curve: [], controls: [] }
  const imported = usesImportedMotionPosition(selection) || !!attachedPoint(layer.model3d, selection)
  const maxIntervals = imported ? 24 : 48
  const maxControls = imported ? 60 : 120
  const cache = new Map<number, PathSample | undefined>()
  /** Sample or reuse the exact key's scene-world position. */
  const point = (timeMs: number): PathSample | undefined => {
    if (cache.has(timeMs)) return cache.get(timeMs)
    let result: PathSample | undefined
    try {
      const sampled = model.sampleAt(timeMs, source)
      const helper = attachedPoint(sampled.model3d, selection)
      const frame = helper && sampled.model3d ? sampledPointFrame(helper, sampled.model3d, resource, lookup)
        : imported && sampled.model3d ? resource?.inspector?.importedPositionFrame?.(sampled.model3d, selection, lookup) : undefined
      const world = modelMotionWorldPoint(sampled, paths, selection, frame)
      if (world) result = { timeMs, world, imported: frame }
    } catch { /* Leave a visible break when an intermediate pose is unavailable. */ }
    cache.set(timeMs, result)
    return result
  }
  const first = times[0], duration = times.at(-1)! - first
  const curve = duration > 0 ? Array.from({ length: maxIntervals + 1 }, (_, i) => point(first + duration * i / maxIntervals)) : []
  const stride = Math.max(1, Math.ceil(times.length / maxControls))
  const controls = times.filter((_, i) => i % stride === 0 || i === times.length - 1).map(point)
    .filter((entry): entry is PathSample => !!entry)
  return { curve, controls }
}

/** Borrow the existing cancel, baseline and one-commit pointer lifecycle for
 * an explicit key edit. The viewport supplies only the sampled edit policy. */
class ModelMotionPathSession extends EditorPointerSession<PathPreview> {
  constructor(start: EditorPointerStart & { clientX: number; clientY: number }, host: EditorPointerSessionHost<PathPreview>) {
    super({ startClientX: start.clientX, startClientY: start.clientY, minDragDistance: 2 }, host, start)
  }
}

/** Draw a bounded path from the active clip and expose its exact-time
 * controls. Dragging a control creates one explicit key edit; playback
 * sampling, Auto Key state and view settings don't change source. */
export function ModelMotionPath({ model, selection, view, resource, lookup }: {
  model: ModelClipEditor; selection: ModelSelection; view: FrameView; resource?: Model3DResource; lookup: ModelResourceLookup
}) {
  const latest = useRef(model); latest.current = model
  const gesture = useRef<ModelMotionPathSession>()
  const surface = useRef<HTMLDivElement>(null)
  const [dragged, setDragged] = useState<{ timeMs: number; world: Vector3 }>()
  const [sampled, setSampled] = useState<{
    source: ChronoScene; identity: string; resource?: Model3DResource; lookup: ModelResourceLookup; samples: PathSamples
  }>()
  const paths = useMemo(() => modelMotionPositionPaths(selection), [selection.instanceId, selection.nodeId])
  const timelineId = model.timeline?.id
  const source = model.editor.getCommittedScene()
  const identity = `${selection.instanceId}:${selection.nodeId}:${timelineId}`
  useEffect(() => () => gesture.current?.cancel(), [timelineId, selection.instanceId, selection.nodeId])
  useEffect(() => {
    const owner = surface.current?.ownerDocument.defaultView
    if (!owner || !timelineId || !paths.length) return
    const frame = owner.requestAnimationFrame(() => setSampled({ source, identity, resource, lookup,
      samples: sampleMotionPath(latest.current, source, timelineId, selection, paths, resource, lookup) }))
    return () => owner.cancelAnimationFrame(frame)
  }, [source, identity, timelineId, selection.instanceId, selection.nodeId, paths, resource, lookup])
  const current = sampled?.source === source && sampled.identity === identity
    && sampled.resource === resource && sampled.lookup === lookup ? sampled.samples : undefined
  const project = (world: Vector3) => projectScenePoint(world, view.camera, view.width, view.height, view.near, view.far)
  const canEdit = useMemo(() => {
    const data = source.layers[0]?.model3d
    const available = new Set(modelChannels(data))
    const { instanceId, nodeId } = selection
    const frozen = instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? data?.sceneObjects?.objects.find(object => object.id === nodeId)?.frozen
      : instanceId === PRIMITIVE_SELECTION_INSTANCE ? data?.modeling?.objects.find(object => object.id === nodeId)?.frozen
        : data?.content?.instances[instanceId]?.frozen
    return !frozen && paths.length > 0 && paths.every(path => available.has(path))
  }, [source, paths, selection.instanceId, selection.nodeId])
  const samples = current?.curve.map(point => point && project(point.world))
  /** Freeze the key time and screen-plane basis throughout the native drag. */
  const begin = (event: ReactPointerEvent<HTMLButtonElement>, item: PathSample, screen: ProjectedScenePoint) => {
    if (event.button || !canEdit || item.imported?.editable === false || gesture.current || !model.context || !timelineId
      || model.crossfade || model.editor.isTransactionActive()) return
    event.preventDefault()
    event.stopPropagation()
    const { clientX, clientY, pointerId, currentTarget } = event
    const { context } = model
    const sampledLayer = model.sampleAt(item.timeMs, source)
    if (!sampledLayer.model3d) return
    const data = sampledLayer.model3d
    model.playback.handlePause()
    model.playback.handleSeek(item.timeMs)
    model.editor.beginTransaction()
    gesture.current = new ModelMotionPathSession({ currentTarget, pointerId, clientX, clientY }, {
      getEditor: () => latest.current.editor,
      eventTarget: currentTarget.ownerDocument.defaultView ?? window,
      preview(base, sample) {
        const moved = moveScenePointInView(item.world, screen, sample.clientX - clientX, sample.clientY - clientY)
        const world = new Vector3(moved.x, moved.y, moved.z)
        const layer = writeModelMotionWorldPoint(sampledLayer, paths, selection, data, world, item.imported)
        const command = makeKeyframeLayerSnapshotCmd(timelineId, layer, item.timeMs, paths, context)
        return { scene: command.execute(base), command, world }
      },
      show: value => setDragged({ timeMs: item.timeMs, world: value.world }),
      hasChanges: value => value.scene !== model.editor.getCommittedScene(),
      commit: (_, value) => latest.current.editor.commitTransaction(value.command),
      clear: () => { gesture.current = undefined; setDragged(undefined) },
      warning: message => latest.current.setError(message),
      diagnostics: { owner: 'model3d.motion-path' },
    })
  }
  const path = samples?.map((sample, index) => sample ? `${samples[index - 1] ? 'L' : 'M'}${sample.x} ${sample.y}` : '').join(' ')
  return <div ref={surface} role={current?.controls.length ? 'group' : undefined} aria-label={current?.controls.length ? 'Motion path' : undefined}
    className="pointer-events-none absolute inset-0 z-[4]">
    {path && <svg aria-hidden="true" viewBox={`0 0 ${view.width} ${view.height}`} className="absolute inset-0 h-full w-full">
      <path d={path} fill="none" stroke="#0b1220" strokeWidth="4" />
      <path d={path} fill="none" stroke="#67e8f9" strokeWidth="2" />
    </svg>}
    {current?.controls.map(item => {
      const screen = project(dragged?.timeMs === item.timeMs ? dragged.world : item.world)
      if (!screen) return null
      const canDrag = canEdit && item.imported?.editable !== false
      return <button key={item.timeMs} type="button"
        aria-label={`Position key at ${Number(item.timeMs.toFixed(2))} milliseconds`}
        title={canDrag ? 'Drag to edit the position key' : 'Go to position key'}
        className={`pointer-events-auto absolute grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 ${canDrag ? 'cursor-move' : 'cursor-pointer'}`}
        style={{ left: screen.x, top: screen.y }} onPointerDown={event => begin(event, item, screen)}
        onClick={() => { model.playback.handlePause(); model.playback.handleSeek(item.timeMs) }}>
        <span aria-hidden="true" className="h-2 w-2 rotate-45 border border-slate-950 bg-cyan-300" />
      </button>
    })}
  </div>
}
