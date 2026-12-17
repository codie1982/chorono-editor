import { depth25DInspectionScene } from '@/lib/depth25d/authoringView'
import { useCallback, useEffect, useRef, useState,
  type RefObject, type MutableRefObject, type Dispatch, type SetStateAction } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { offsetViewportPositions, type PlanViewportTransform } from '@/lib/editor/viewportTransformEdits'
import { captureViewportRecording, type ViewportRecordClock } from '@/lib/editor/viewportRecording'
import type { Guide } from '@/lib/snap/AlignmentGuides'
import type { SnapEngine } from '@/lib/snap/SnapEngine'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { prepareTransformTargets } from '@/lib/canvas/math/preparedTransforms'
import { createLayerWorldBoundsResolver } from '@/lib/geometry/resolveLayerWorldBounds'
import { unionBounds } from '@/lib/geometry/boundsMath'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { ActiveDrag } from '../types/canvasDragTypes'
import { CanvasDragSession } from './drag/CanvasDragSession'
import { previewTransformDrag, type DragWorldBounds } from './drag/transformDragPreview'
import { previewGeometryDrag } from './drag/geometryDragPreview'
import { commitCanvasDrag } from './drag/commitCanvasDrag'
import { prepareCloneDrag, previewCloneDrag } from './drag/cloneDragPreview'
import type { CanvasLayerChange, CanvasPointerStart } from './drag/dragTypes'
import { interactionTrace } from '../interactions/diagnostics'
import { prepareSceneSnapContext } from '@/lib/snap/prepareSceneSnapContext'
import { readSceneGuides } from '@/lib/geometry/guides/sceneGuideData'
import type { MeshDeformationBindings } from '@/lib/asset/meshDeformation'

interface SnapState {
  vertex?: boolean
  master: boolean; grid: boolean; objects: boolean
  points: boolean; guides: boolean; pixel: boolean; size: number
}

export interface UseCanvasDragOptions {
  transformSpace?: 'local' | 'scene'
  /** Optional editor display scope for snap candidates only. Source baselines
   * and transform calculations use the complete committed scene. */
  snapLayerIds?: ReadonlySet<string>
  canvasRef: RefObject<HTMLCanvasElement>
  compositionRef: { current: { width: number; height: number } }
  sceneRef: { current: ChronoScene }
  editorRef: { current: EditorStateReturn }
  snapRef: { current: SnapState }
  engineRef: RefObject<SnapEngine | null>
  guidesRef: { current: Guide[] }
  readScale: () => { sx: number; sy: number }
  setGuides: (g: Guide[]) => void
  setDragHud: Dispatch<SetStateAction<{ x: number; y: number; label: string } | null>>
  setDragOverrides: (values: Map<string, number>) => void
  /** Build animation writes before the source edit commits, in the same undo. */
  buildLayerCommitCommands?: (changes: readonly CanvasLayerChange[]) => EditorCommand[]
  planTransform?: PlanViewportTransform
  /** Defined in Manual for previewing translated position keys on this timeline. */
  manualTimelineId?: string
  recordClock?: ViewportRecordClock
  /** Legacy notification, used only without the atomic animation builder. */
  onAfterLayerCommit?: (prev: Layer, next: Layer) => void
  onSelectLayer: (id: string | null, shiftHeld?: boolean) => void
  /** Atomic replacement for a newly created forest's root selection. */
  onSelectLayers?: (ids: readonly string[]) => void
  timeMs?: number
  overrides?: OverrideMap
  /** Borrowed clips used only for displayed fixed-topology bounds. */
  meshDeformations?: MeshDeformationBindings
  /** Timeline/playhead/playback scope. Changing it cancels the current gesture. */
  contextKey?: string
  onWarning?: (message: string) => void
  /** Stores the latest copy gesture so repeated Duplicate commands can use it. */
  onAfterCloneDrag?: (offset: { x: number; y: number }) => void
}

export interface UseCanvasDragReturn {
  snapPoint: { x: number; y: number } | null
  dragRef: MutableRefObject<ActiveDrag | null>
  /** Call after assigning dragRef and beginning the transaction. Supplying the
   * pointer-down event enables capture and rejects all other pointer ids. */
  startDrag: (pointer?: CanvasPointerStart) => void
  cancelDrag: () => void
}

/** Connect immutable drag previews to the editor's transaction and evaluated
 * frame. The session owns native listeners/capture/cancellation; geometry and
 * source/animation commits have separate adapters. Stable callbacks read refs,
 * while each gesture pins its own frame, bounds and source snapshot. */
export function useCanvasDrag(opts: UseCanvasDragOptions): UseCanvasDragReturn {
  const latest = useRef(opts)
  latest.current = opts
  const dragRef = useRef<ActiveDrag | null>(null)
  const sessionRef = useRef<CanvasDragSession | null>(null)
  const [snapPoint, setSnapPoint] = useState<{ x: number; y: number } | null>(null)
  const cancelDrag = useCallback(() => { sessionRef.current?.cancel(false, 'host-cancel-drag') }, [])

  const startDrag = useCallback((pointer?: CanvasPointerStart) => {
    const drag = dragRef.current
    if (!drag) return
    const start = latest.current, editor = start.editorRef.current
    try {
      if (sessionRef.current) { sessionRef.current.cancel(); throw new Error('Finish the current gesture before starting another drag.') }
      const base = editor.getScene()
      if ((drag.kind === 'move' || drag.kind === 'rotate' || drag.kind === 'scaleAxis') && !drag.targets && !(drag.kind==='move'&&drag.perspectiveTargets)) {
        const ids = drag.kind === 'move' ? drag.movingLayers.map(item => item.id)
          : drag.multiLayerOrigins?.map(item => item.layerId) ?? [drag.layerId]
        const prepared = prepareTransformTargets(base, ids, start.timeMs ?? 0, start.overrides, { activeId: drag.layerId })
        if (!prepared.ok) throw new Error(prepared.reason)
        drag.targets = prepared.targets
      }
      const bounds = prepareBounds(depth25DInspectionScene(base,editor.viewportProjection??(base.composition.depth25d?.enabled?'perspective':'flat2d')), drag, start.timeMs ?? 0, start.overrides, start.snapLayerIds, start.meshDeformations, start.engineRef.current?.geometryKinds)
      const movingVertices = drag.kind === 'meshGeometry' ? drag.vertexIds ?? drag.originalLayer.mesh2d?.geometry.topology.vertexIds
        : drag.kind === 'splinePoint' ? drag.pointIds ?? [drag.pointId]
        : drag.kind === 'splineGeometry' ? drag.pointIds : undefined
      let snapVertices: ReturnType<typeof prepareSceneSnapContext>['splineVertices']
      if (movingVertices && start.snapRef.current.master && start.snapRef.current.vertex) {
        const excluded = new Set(movingVertices)
        const targets = prepareSceneSnapContext(base, start.timeMs ?? 0, start.overrides, [], start.snapLayerIds, true, true)
        snapVertices = targets.splineVertices?.filter(v => v.layerId !== drag.layerId || !excluded.has(v.pointId))
      }
      const recording = start.recordClock && !(drag.kind === 'move' && drag.cloneMode)
        ? captureViewportRecording(base, start.recordClock) : null
      const splinePose = drag.kind === 'splinePoint' || drag.kind === 'splineGeometry' || drag.kind === 'splineHandle' ? drag.pointPose : undefined
      const clonePlan = drag.kind === 'move' && drag.cloneMode ? prepareCloneDrag(base, drag) : null
      const initialRect = start.canvasRef.current?.getBoundingClientRect(), initialScale = start.readScale()
      const initialWorld = initialRect ? { x: (drag.startClientX - initialRect.left) * initialScale.sx,
        y: (drag.startClientY - initialRect.top) * initialScale.sy } : null
      sessionRef.current = new CanvasDragSession(drag, {
        getEditor: () => latest.current.editorRef.current, eventTarget: window,
        hasRecordingSamples: recording ? () => recording.hasSamples || !!splinePose?.hasVectorSamples : undefined,
        diagnostics: { owner: `object-${drag.kind}`, details: {
          layerId: drag.layerId, contextKey: start.contextKey ?? '', timeMs: start.timeMs ?? 0,
          canvasLeft: initialRect?.left ?? null, canvasTop: initialRect?.top ?? null,
          canvasWidth: initialRect?.width ?? null, canvasHeight: initialRect?.height ?? null,
          scaleX: initialScale.sx, scaleY: initialScale.sy,
        } },
        previewSummary: preview => {
          const rect = latest.current.canvasRef.current?.getBoundingClientRect(), change = preview.changes[0]
          return { changedLayers: preview.changes.length, appliedLayerId: change?.next.id ?? null,
            beforeX: change?.prev.transform.x ?? null, beforeY: change?.prev.transform.y ?? null,
            appliedX: change?.next.transform.x ?? null, appliedY: change?.next.transform.y ?? null,
            canvasLeft: rect?.left ?? null, canvasTop: rect?.top ?? null,
            canvasWidth: rect?.width ?? null, canvasHeight: rect?.height ?? null }
        },
        preview: (snapshot, event) => {
          const live = latest.current, scale = live.readScale(), rect = live.canvasRef.current?.getBoundingClientRect()
          const pointerWorld = { x: rect ? (event.clientX - rect.left) * scale.sx : (event.clientX - drag.startClientX) * scale.sx,
            y: rect ? (event.clientY - rect.top) * scale.sy : (event.clientY - drag.startClientY) * scale.sy }
          const delta = initialWorld && rect ? { x: pointerWorld.x - initialWorld.x, y: pointerWorld.y - initialWorld.y }
            : { x: (event.clientX - drag.startClientX) * scale.sx, y: (event.clientY - drag.startClientY) * scale.sy }
          if (drag.kind === 'move' || drag.kind === 'rotate' || drag.kind === 'scaleAxis') {
            const transformed = previewTransformDrag({ base: snapshot, drag, event, delta,
              pointerWorld,
              dimensions: live.compositionRef.current, bounds, engine: live.engineRef.current,
              zoom: Math.min(1 / scale.sx, 1 / scale.sy) })
            if (drag.kind === 'move' && clonePlan) return previewCloneDrag(snapshot, drag, clonePlan, transformed, event)
            if (drag.kind === 'move' && start.manualTimelineId !== undefined &&
                transformed.changes.some(change => change.positionDelta)) {
              const { timeline } = offsetViewportPositions(snapshot, transformed.changes, start.manualTimelineId)
              if (timeline) transformed.scene = { ...transformed.scene,
                timelines: snapshot.timelines.map(item => item.id === timeline.id ? timeline : item) }
            }
            return transformed
          }
          const snap = live.snapRef.current
          const zoom = Math.min(1 / scale.sx, 1 / scale.sy), engine = live.engineRef.current
          const context = { ...bounds.snapContext, canvasWidth: live.compositionRef.current.width, canvasHeight: live.compositionRef.current.height,
            otherLayers: bounds.others, parentBounds: bounds.parents, customGuides: readSceneGuides(snapshot).guides, zoom }
          return previewGeometryDrag({ base: snapshot, drag, event, delta,
            snap: { grid: snap.master && snap.grid, pixel: snap.master && snap.pixel, size: snap.size },
            resolveSnap: drag.kind === 'resize' && engine ? point => engine.resolvePoint(point, context) : undefined,
            componentVertices: snap.master && snap.vertex ? snapVertices : undefined,
            componentSpace: start.transformSpace, snapRadiusWorld: engine?.radiusWorld(zoom) })
        },
        show: (preview, event) => {
          if (recording && splinePose && preview.splinePointPositions) {
            const { scalarPaths, positions } = splinePose
            splinePose.recordVectorPositions(preview.splinePointPositions)
            const before = splinePose.values(scalarPaths, positions)
            const after = splinePose.values(scalarPaths, preview.splinePointPositions)
            recording.sampleScalars(Array.from(after).flatMap(([target, value]) => {
              const previousValue = before.get(target)
              return typeof value === 'number' && typeof previousValue === 'number' && value !== previousValue
                ? [{ layerId: drag.layerId, target, value, previousValue, initialValue: previousValue, initialEasing: 'linear' as const }] : []
            }))
          } else recording?.sample(preview.changes)
          const live = latest.current
          live.setGuides(preview.guides)
          setSnapPoint(preview.snapPoint ?? null)
          live.setDragOverrides(preview.overrides)
          live.setDragHud(preview.label ? { x: event.clientX, y: event.clientY, label: preview.label } : null)
        },
        commit: (snapshot, preview) => commitCanvasDrag(latest.current.editorRef.current, snapshot, drag, preview, {
          buildLayerCommitCommands: start.buildLayerCommitCommands, planTransform: start.planTransform,
          recording: recording?.read(),
          onAfterLayerCommit: start.onAfterLayerCommit, onSelectLayer: latest.current.onSelectLayer,
          onSelectLayers: latest.current.onSelectLayers, onWarning: latest.current.onWarning,
          onAfterCloneDrag: latest.current.onAfterCloneDrag }),
        clear: () => {
          dragRef.current = null; sessionRef.current = null
          const live = latest.current
          live.setGuides([]); live.setDragHud(null); live.setDragOverrides(new Map())
          setSnapPoint(null)
        },
        warning: message => latest.current.onWarning?.(message),
      }, pointer)
    } catch (error) {
      interactionTrace.recordEvent('object', 'start-rejected', { reason: 'preparation-error', kind: drag.kind })
      if (editor.isTransactionActive()) editor.cancelTransaction()
      dragRef.current = null
      start.onWarning?.(error instanceof Error ? error.message : String(error))
    }
  }, [])

  useEffect(() => () => {
    if (!sessionRef.current) return
    interactionTrace.recordEvent('object', 'scope-ended', { previousContext: opts.contextKey ?? '',
      nextContext: latest.current.contextKey ?? '', unmountedOrSameScope: opts.contextKey === latest.current.contextKey })
    sessionRef.current.cancel(false, 'scope-change-or-unmount')
  }, [opts.contextKey])
  return { dragRef, startDrag, cancelDrag, snapPoint }
}

/** Resolve snap geometry once per gesture from its evaluated source frame. Both
 * selected subtrees and their ancestors are excluded from their own snap targets. */
function prepareBounds(
  scene: ChronoScene,
  drag: ActiveDrag,
  timeMs: number,
  overrides?: OverrideMap,
  snapLayerIds?: ReadonlySet<string>,
  meshDeformations?: MeshDeformationBindings,
  kinds?: SnapEngine['geometryKinds'],
): DragWorldBounds {
  if (drag.kind !== 'move' && drag.kind !== 'resize' && !(drag.kind === 'scaleAxis' && drag.selectionResize)) return { moving: null, others: [] }
  const roots = drag.kind === 'resize' ? [drag.layerId] : drag.targets?.map(target => target.id) ?? (drag.kind === 'move' ? drag.movingLayers.map(mover => mover.id) : [drag.layerId])
  const index = new LayerIndex(scene.layers)
  const bounds = createLayerWorldBoundsResolver(scene, timeMs, overrides, { meshDeformations })
  const moving = roots.reduce<DragWorldBounds['moving']>((union, id) => {
    const layer = index.get(id)
    const value = layer ? bounds(layer) : null
    return value ? unionBounds(union, value) : union
  }, null)
  const context = prepareSceneSnapContext(scene, timeMs, overrides, roots, snapLayerIds, false, false, kinds)
  return { moving, others: context.otherLayers, parents: context.parentBounds, ...(kinds?.length && { snapContext: context }) }
}
