'use client'
import { useModelCreation } from './creation/useModelCreation'
import { ModelCreationPanel } from './creation/ModelCreationPanel'
import { ModelCreationWire } from './creation/ModelCreationWire'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { TextureFaceHit } from '@/lib/model3d/texture/textureFaceIds'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelGizmo, ModelInspection, ModelResourceLookup, ModelSelection, ModelTextureSurfaceTarget, ModelViewCamera } from '@/lib/model3d/inspection/types'
import { cameraGesture } from '@/lib/model3d/source/cameraGesture'
import { inspectionPointerMode, MODEL_VIEW_LABELS, modelViewPreset, modelViewPresetForKey, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { PointerGestureSession } from '@/components/canvas/interactions/PointerGestureSession'
import { gizmoAxisDelta, modelGizmoEdit, ModelViewportEditSession, type ModelViewportEdit } from './ModelViewportEditSession'
import { ModelViewportToolbar, type ModelViewportMenu } from './ModelViewportToolbar'
import type { ModelViewportLayoutControls } from './ModelViewportLayout'
import type { ModelViewportPanePreferences } from './modelViewportPreferences'
import { ModelSelectionControls, ModelSelectionRegion, type ModelSelectionStyle } from './ModelSelectionControls'
import { SelectionRegionSession } from '@/components/canvas/interactions/SelectionRegionSession'
import { selectionModeForModifiers, type SelectionMode, type SelectionRegion } from '@/lib/selection/selectionGesture'
import type { SelectionContainMode } from '@/lib/selection/canvasShapes'
import { modelSelectionFromKey, modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import { ModelViewCube } from './ModelViewCube'
import { MODEL_VIEWPORT_TOOLS, modelViewportToolForKey, type ModelViewportTool } from '@/lib/model3d/inspection/viewportTools'
import { appendPolyEdit } from '@/lib/model3d/modeling/poly/editPolyActions'
import { modelMovePlaneDelta, modelMovePlanes, type ModelMovePlane } from '@/lib/model3d/inspection/modelMovePlane'
import { transformSelection, type ModelAxis, type ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { ModelWorkspace } from './modelWorkspaces'
import type { ModelClipEditor } from '../ModelContentTimeline'
import { panCamera, rollCamera, zoomCamera } from '@/lib/model3d/inspection/cameraNavigation'
import { formatModelLength, modelMeasurement, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { visibleGridStep } from '@/lib/model3d/measurement/gridSpacing'
import { ModelViewportSettings } from './ModelViewportSettings'
import { ModelAddMenu, modelCreationGroups, type ModelAddAsset } from './ModelAddMenu'
import { ModelEmitterViewportOverlay } from './simulation/ModelEmitterViewportOverlay'
import type { ModelSimulationRuntime } from './simulation/ModelSimulationPanel'
import type { ModelEmitterProjection } from '@/lib/model3d/inspection/types'
import { ModelTransformOverlay } from './ModelTransformOverlay'
import { viewportFrameSize, type ViewportFrame } from '@/lib/model3d/inspection/viewportFrame'
import { polySelectionVertexIds, type PolyEditSelection, type PolyProjection } from '@/lib/model3d/modeling/poly/editSelection'
import { ModelPolyOverlay } from './ModelPolyOverlay'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import { MODEL_LIGHT_TYPES, SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject, viewFromCamera, type ModelLightType } from '@/lib/model3d/source/modelSceneObjects'
import { viewFromSceneLight } from '@/lib/model3d/inspection/sceneLightView'
import { moveScenePointInView, projectScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import { dragCameraTarget } from '@/lib/model3d/source/modelCameraAim'
import { ModelCameraTargetHandle } from './ModelCameraTargetHandle'
import { ModelingViewportControls, type ModelingContextControls } from './ModelingViewportControls'
import { ModelSnapControls, defaultModelSnap, modelSnapGridStep, type ModelSnapSettings } from './ModelSnapControls'
import { prepareModelSnapEdit } from './modelSnapEdit'
import { ModelObjectArrayTool, type ModelArrayTool } from './ModelObjectArrayTool'
import { snapIncrement } from '@/lib/snap/snapIncrement'
import { constructionPoint, type ConstructionPlane } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { Vector3 } from 'three'
import { useModelLineClone } from './useModelLineClone'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument, usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { modelViewportViewMenu, type ModelViewportContextActions } from './modelViewportContextMenu'
import { ModelObjectArrayPreview } from './ModelObjectArrayPreview'
import type { ModelObjectArrayPlan } from '@/lib/model3d/modeling/object-tools/modelObjectArray'
import type { ModelAxisSnap } from '@/lib/model3d/modeling/object-tools/modelAxisSnap'
import { useModelWeightPaint, type ModelWeightPaint } from './rig/useModelWeightPaint'
import { ModelWeightPaintLegend, ModelWeightPaintOverlay } from './rig/ModelWeightPaintOverlay'
import type { SkinScreenVertex } from '@/lib/model3d/modeling/organic/nativeWeightBrush'
import { ModelRigDiagnostic, ModelRigOverlay } from './rig/ModelRigWorkspace'
import type { ModelRigProjection } from '@/lib/model3d/inspection/types'
import type { ModelRigPreview } from '@/lib/model3d/rig/modelRigPreview'
import { uvComponentIds } from '@/lib/model3d/uv/uvTopology'
import { ModelUvViewportOverlay, uvViewportComponent, type ModelUvViewportSelection } from './uv/ModelUvViewportOverlay'
import { ModelUvGizmoOverlay, type UvGizmoControls } from './uv/ModelUvGizmoOverlay'
import type { ModelUvScreenFace } from '@/lib/model3d/inspection/modelUvLayout'
import styles from './ModelViewport.module.css'
import { useModelSurfacePaint, type ModelSurfacePaint } from './texture/useModelSurfacePaint'

const componentSelectionTools = MODEL_VIEWPORT_TOOLS.filter(({ id }) => id === 'select' || id === 'pan' || id === 'orbit')

/** One inspection pane over a shared model resource. Its local view and source
 * preview borrow the authored scene without writing it. Source operations use
 * explicit commands. Hidden panes suspend drawing and release pointer owners. */
export function ModelViewport({ model, resource, lookup, selection, selections, isolated, onSelect, onSelectMany, pane, onPaneChange, controls, index, onUseView, workspace,
  onMeasurementChange, sourceDisabled, onSelectAll, onDeleteSelected, onOpenContextMenu, onOpenMeshContextMenu, onSelectAllComponents,
  addAssets, candidate, onCandidate, canAddPrimitive, canAddModel, canAddSceneObject, onCreated, onCreationActive, onAddModel, onAddCamera, onAddLight, editSelection, onEditPick, onExitEditMode, outputAspect = 1,
  desktop, desktopSceneTools, toolsHost, modelingContext, modelingMenu, contextLabel, rigView, rigInstanceId, rigPreview, nativeRig, uvPreview, uvSelection, uvGizmo, surfacePaint, textureFacePick, weightPaint, emitterEditor }: {
  desktop?: boolean; toolsHost?: HTMLDivElement | null; pane: ModelViewportPanePreferences; onPaneChange(patch: Partial<ModelViewportPanePreferences>): void
  desktopSceneTools?: ToolbarMenuSection
  emitterEditor?: ModelSimulationRuntime
  controls: ModelViewportLayoutControls; index: number
  model: ModelClipEditor; resource?: Model3DResource; lookup: ModelResourceLookup; selection?: ModelSelection; selections: readonly ModelSelection[]; isolated?: readonly ModelSelection[];
  onSelect(s?: ModelSelection, mode?: SelectionMode): void; onSelectMany(s: readonly ModelSelection[], mode: SelectionMode): void;
  onUseView(camera: ModelViewCamera): void; workspace: ModelWorkspace
  onMeasurementChange(patch: Partial<ModelMeasurementSettings>): void; sourceDisabled: boolean; outputAspect?: number
  onSelectAll(): void; onDeleteSelected(): void
  onOpenContextMenu(target: ModelSelection | undefined, x: number, y: number, anchor: HTMLElement, actions: ModelViewportContextActions): void
  onOpenMeshContextMenu(id: string | undefined, x: number, y: number, anchor: HTMLElement, actions: ModelViewportContextActions): void
  onSelectAllComponents(): void
  addAssets: readonly ModelAddAsset[]; canAddPrimitive: boolean; canAddModel: boolean; canAddSceneObject: boolean
  candidate: string; onCandidate(id: string): void
  onCreated(selection: ModelSelection): void; onCreationActive(active: boolean): void; onAddModel(assetId: string): void
  onAddCamera(projection: 'perspective' | 'orthographic', view: ModelViewCamera): void
  onAddLight(kind: ModelLightType, view: ModelViewCamera): void
  editSelection?: PolyEditSelection; onEditPick?(ids: readonly string[], mode: SelectionMode): void
  onExitEditMode?(): void
  modelingContext?: ModelingContextControls
  modelingMenu?: readonly ToolbarMenuSection[]
  contextLabel?: string
  rigView?: boolean
  rigInstanceId?: string
  rigPreview?: ModelRigPreview
  nativeRig?: { objectId?: string; activeBone?: string; data?: Model3DData; draftBones?: readonly string[]; onHelper?(id: string): void
    imported?: ModelInspection['importedRig']; loopMesh?: import('@/lib/model3d/modeling/poly/meshSnapshot').MeshSnapshot
    loopEdges?: ReadonlySet<string> }
  uvPreview?: Model3DData
  uvSelection?: ModelUvViewportSelection
  uvGizmo?: UvGizmoControls
  surfacePaint?: ModelSurfacePaint
  weightPaint?: ModelWeightPaint
  textureFacePick?: { target: ModelTextureSurfaceTarget; onPick(hit: TextureFaceHit, mode: SelectionMode): void }
}) {
  const canvas = useRef<HTMLCanvasElement>(null), host = useRef<HTMLDivElement>(null), area = useRef<HTMLDivElement>(null), latest = useRef(model)
  latest.current = model
  const currentEditSelection = useRef(editSelection)
  currentEditSelection.current = editSelection
  const [areaSize, setAreaSize] = useState({ width: 600, height: 400 }), [gizmo, setGizmo] = useState<ModelGizmo | null>(null), [error, setError] = useState<string | null>(null)
  const [emitterProjection, setEmitterProjection] = useState<readonly ModelEmitterProjection[]>([])
  const [renderRevision, setRenderRevision] = useState(0)
  const [menu, setMenu] = useState<ModelViewportMenu | null>(null), [showGrid, setShowGrid] = useState(true)
  const [sourceRemoved, setSourceRemoved] = useState(false)
  const [safeArea, setSafeArea] = useState(false), [frameShape, setFrameShape] = useState<ViewportFrame>('fill')
  const [clipNear, setClipNear] = useState(.001), [clipFar, setClipFar] = useState(10000)
  const [hoveredAxis, setHoveredAxis] = useState<ModelAxis | null>(null), [activeAxis, setActiveAxis] = useState<ModelAxis | null>(null)
  const [snapSettings, setSnapSettings] = useState(defaultModelSnap), [snapHit, setSnapHit] = useState<ModelAxisSnap>()
  const [arrayTool, setArrayTool] = useState<ModelArrayTool>()
  const [gridCursor, setGridCursor] = useState<{ x: number; y: number }>()
  const [snapOpen, setSnapOpen] = useState(false)
  const [arrayPreview, setArrayPreview] = useState<ModelObjectArrayPlan>()
  const size = viewportFrameSize(areaSize.width, areaSize.height, frameShape, outputAspect)
  const [requestedTool, setTool] = useState<ModelViewportTool>('select')
  const inspectionTask = rigView || workspace !== 'modeling' && workspace !== 'animation' && workspace !== 'render'
  const tools = inspectionTask || editSelection && editSelection.mode !== 'object' ? componentSelectionTools : MODEL_VIEWPORT_TOOLS
  const tool = tools.some(item => item.id === requestedTool) ? requestedTool : 'select'
  const [selectionStyle, setSelectionStyle] = useState<ModelSelectionStyle>('box'), [containment, setContainment] = useState<SelectionContainMode>('touching')
  const [selectionRegion, setSelectionRegion] = useState<SelectionRegion | null>(null)
  const [polyProjection, setPolyProjection] = useState<PolyProjection | null>(null)
  const [uvScreenFaces, setUvScreenFaces] = useState<readonly ModelUvScreenFace[]>([])
  const uvPicking = uvSelection?.picking
  const emitterPick = !sourceDisabled ? emitterEditor?.pick : undefined
  const emitterSources = emitterEditor?.sources
  const [jointPoints, setJointPoints] = useState<ModelRigProjection | null>(null)
  const gesture = useRef<{ dispose?(): void; cancel(...args: never[]): void } | null>(null)
  const nativeGesture = useRef<{ start: ModelViewCamera } | null>(null)
  const currentCamera = useRef(pane.camera), changePane = useRef(onPaneChange)
  changePane.current = onPaneChange
  const sourceData = nativeRig?.data ?? uvPreview ?? model.previewLayer.model3d!, measurement = modelMeasurement(sourceData)
  const sources = sourceData.sceneObjects?.objects ?? []
  const previewSource = sources.find(object => object.id === pane.sourceId)
  const selectedSceneObject = selection?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? sources.find(object => object.id === selection.nodeId) : undefined
  const viewedCamera = useMemo(() => previewSource?.kind === 'camera' ? viewFromCamera(previewSource) : previewSource?.kind === 'light'
    ? viewFromSceneLight(previewSource, pane.camera, pane.pointDirection && modelViewPreset(pane.camera, pane.pointDirection)) : pane.camera,
  [previewSource, pane.camera, pane.pointDirection])
  const viewName = previewSource?.name ?? MODEL_VIEW_LABELS[pane.preset ?? viewedCamera.projection]
  useEffect(() => setSnapHit(undefined), [selection?.nodeId, viewedCamera, editSelection?.mode])
  currentCamera.current = viewedCamera
  const emitCamera = (next: ModelViewCamera, preset?: ModelViewPreset) => {
    currentCamera.current = next; setSourceRemoved(false)
    changePane.current({ camera: next, sourceId: undefined, preset, pointDirection: undefined })
  }
  const gridStep = modelSnapGridStep(snapSettings, measurement)
  useEffect(() => setGridCursor(undefined), [viewedCamera, gridStep, workspace, size.width, size.height])
  const gridVisible = workspace !== 'render' && showGrid
  // A shared clustered surface warms one camera configuration at a time.
  // Other panes draw synchronously so mixed projections cannot restart it.
  const allowClustered = workspace === 'render' && controls.active && controls.visible
  const vertexGizmo = useMemo(() => {
    if (!editSelection || editSelection.mode === 'object' || !editSelection.ids.length) return undefined
    const object = sourceData.modeling?.objects.find(value => value.id === editSelection.objectId)
    if (!object) return undefined
    try {
      const mesh = objectMeshSnapshot(object), ids = polySelectionVertexIds(mesh, editSelection)
      if (!ids.length) return undefined
      const selected = new Set(ids), center = new Vector3()
      for (const vertex of mesh.vertices) if (selected.has(vertex.id)) center.add(new Vector3(vertex.position.x, vertex.position.y, vertex.position.z))
      return { ids, center: center.divideScalar(ids.length) }
    } catch { return undefined }
  }, [sourceData.modeling, editSelection])
  const vertexGizmoIds = vertexGizmo?.ids
  const ownerWindow = usePanelOwnerDocument()?.defaultView
  const view: ModelInspection = { nativeRigObjectId: nativeRig?.objectId, importedRig: nativeRig?.imported, vertexGizmoIds, camera: viewedCamera, selection, selections, isolated, showGrid: gridVisible, grid: gridStep ? { ...measurement, gridBaseMeters: gridStep } : measurement, clipNear, clipFar,
    outputAspect, viewedSceneObjectId: previewSource?.id, rigPreview }
  const creation = useModelCreation(model, resource, lookup, view, size.width, size.height, !sourceDisabled && controls.active && controls.visible && workspace === 'modeling' && !editSelection, `${index}:${workspace}:${model.timeline?.id}:${model.playback.currentTimeMs}:${size.width}:${size.height}:${JSON.stringify(viewedCamera)}`, snapSettings, onCreated, onCreationActive)
  const data = creation.preview ?? sourceData
  const weightTool = controls.active && controls.visible && tool === 'select' && !sourceDisabled ? weightPaint : undefined
  const [skinPoints, setSkinPoints] = useState<readonly SkinScreenVertex[]>([])
  const weightStroke = useModelWeightPaint(weightTool, skinPoints, size.width, size.height, viewedCamera, data)
  const line = useModelLineClone(data, JSON.stringify([arrayTool, editSelection?.objectId, modelingContext?.arrayObjectIds, controls.visible, sourceDisabled, viewedCamera, size.width, size.height]))
  useEffect(() => {
    if (editSelection || sourceDisabled || !controls.visible) { setArrayTool(undefined); setSnapOpen(false) }
  }, [editSelection, sourceDisabled, controls.visible])
  /** Mark grid acquisition in scene-local coordinates on the work plane. */
  const hoverGrid = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!modelingContext || !gridStep || event.buttons || sourceDisabled) { setGridCursor(undefined); return }
    const { left, top } = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - left, y = event.clientY - top
    const preferred: ConstructionPlane = creation.kind ? creation.plane : 'xz'
    const construction = { camera: viewedCamera, width: size.width, height: size.height, near: clipNear, far: clipFar, data: sourceData }
    const point = constructionPoint(construction, preferred, x, y)
      ?? (!creation.kind ? constructionPoint(construction, 'xy', x, y) ?? constructionPoint(construction, 'yz', x, y) : undefined)
    if (!point) { setGridCursor(undefined); return }
    const world = new Vector3(snapIncrement(point.x, gridStep), snapIncrement(point.y, gridStep), snapIncrement(point.z, gridStep))
      .applyMatrix4(modelScenePlacementMatrix(sourceData))
    const screen = projectScenePoint(world, viewedCamera, size.width, size.height, clipNear, clipFar)
    setGridCursor(screen && (creation.kind || Math.hypot(screen.x - x, screen.y - y) <= (snapSettings.radiusPx ?? 10)) ? screen : undefined)
  }
  const textureFaceTool = controls.visible && tool === 'select' && !sourceDisabled ? textureFacePick : undefined
  const surfaceTool = controls.visible && tool === 'select' && !sourceDisabled && resource?.inspector?.captureTextureSurface ? surfacePaint : undefined
  const surfaceStroke = useModelSurfacePaint(surfaceTool, size.width, size.height, viewedCamera, (target, w, h, bounds) =>
    resource?.inspector?.captureTextureSurface?.(data, target, w, h, bounds, view, lookup))

  useEffect(() => {
    if (!pane.sourceId || previewSource) return
    setSourceRemoved(true)
    changePane.current({ sourceId: undefined, pointDirection: undefined, camera: modelViewPreset(pane.camera, 'perspective'), preset: 'perspective' })
  }, [pane.sourceId, pane.camera, previewSource])
  useEffect(() => {
    if (controls.active && controls.visible) return
    gesture.current?.cancel(); nativeGesture.current = null; setMenu(null)
  }, [controls.active, controls.visible])
  useEffect(() => {
    const observer = new ResizeObserver(entries => { const r = entries[0].contentRect; setAreaSize({ width: Math.max(1, r.width), height: Math.max(1, r.height) }) })
    if (area.current) observer.observe(area.current)
    return () => { observer.disconnect(); gesture.current?.cancel(); gesture.current?.dispose?.(); nativeGesture.current = null }
  }, [])
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    // Safari exposes trackpad pinch/rotate as GestureEvent. Other desktop
    // browsers commonly deliver pinch as Ctrl+wheel.
    const start = (event: Event) => { if (!resource) return; event.preventDefault(); nativeGesture.current = { start: currentCamera.current }; host.current?.focus({ preventScroll: true }) }
    const change = (event: Event) => {
      const state = nativeGesture.current, value = event as Event & { scale?: number; rotation?: number }
      if (!state) return
      event.preventDefault()
      emitCamera(rollCamera(zoomCamera(state.start, value.scale ?? 1), value.rotation ?? 0))
    }
    const end = (event: Event) => { if (nativeGesture.current) event.preventDefault(); nativeGesture.current = null }
    const wheel = (event: WheelEvent) => {
      if (!resource) return
      event.preventDefault()
      if (nativeGesture.current) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1
      const current = currentCamera.current
      if (!event.ctrlKey && event.shiftKey) {
        const dx = event.deltaX || event.deltaY
        const dy = event.deltaX ? event.deltaY : 0
        emitCamera(panCamera(current, -dx * unit, -dy * unit, size.height))
      }
      else emitCamera(zoomCamera(current, Math.exp(-event.deltaY * unit * .001)))
    }
    element.addEventListener('gesturestart', start, { passive: false })
    element.addEventListener('gesturechange', change, { passive: false })
    element.addEventListener('gestureend', end, { passive: false })
    element.addEventListener('wheel', wheel, { passive: false })
    return () => { element.removeEventListener('gesturestart', start); element.removeEventListener('gesturechange', change); element.removeEventListener('gestureend', end); element.removeEventListener('wheel', wheel) }
  }, [resource, size.height])
  useEffect(() => allowClustered ? resource?.subscribeRealtime?.(() => setRenderRevision(value => value + 1)) : undefined, [resource, allowClustered])
  useEffect(() => {
    const element = canvas.current, ctx = element?.getContext('2d')
    if (!controls.visible || !element || !ctx || !resource) return
    const ratio = Math.min(devicePixelRatio || 1, 2048 / Math.max(size.width, size.height))
    element.width = Math.ceil(size.width * ratio); element.height = Math.ceil(size.height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, size.width, size.height)
    try {
      resource.draw(ctx, data, size.width, size.height, lookup, view, allowClustered)
      setEmitterProjection(emitterSources?.length ? resource.inspector?.projectEmitters?.(data, emitterSources, size.width, size.height, view, lookup) ?? [] : [])
      setGizmo(inspectionTask || editSelection && editSelection.mode !== 'object' && !vertexGizmoIds ? null : resource.inspector?.gizmo(data, size.width, size.height, view, lookup) ?? null)
      setPolyProjection(editSelection ? resource.inspector?.poly?.project(data, editSelection.objectId, size.width, size.height,
        { ...view, polyXray: editSelection.xray, polyIgnoreBackfacing: editSelection.ignoreBackfacing }, lookup) ?? null : null)
      setJointPoints(rigInstanceId ? resource.inspector?.projectSkeleton?.(data, rigInstanceId, size.width, size.height, view, lookup) ?? null : null)
      setSkinPoints(weightTool ? resource.inspector?.captureSkinWeights?.(data, weightTool.objectId, size.width, size.height, view, lookup) ?? [] : [])
      if (uvSelection) {
        const ids = new Set(uvSelection.faceIds)
        for (const id of Array.from(uvSelection.topology.seams).concat(Array.from(uvSelection.topology.cuts)))
          uvSelection.topology.edges.get(id)?.uses.forEach(use => ids.add(use.faceId))
        setUvScreenFaces(ids.size ? resource.inspector?.projectUvFaces?.(data, uvSelection.target, Array.from(ids),
          size.width, size.height, view, lookup) ?? [] : [])
      } else setUvScreenFaces([])
      setError(null)
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); setGizmo(null); setEmitterProjection([]); setPolyProjection(null); setJointPoints(null); setUvScreenFaces([]); setSkinPoints([]) }
  }, [resource, data, size.width, size.height, viewedCamera, selection, selections, isolated, lookup, gridVisible, gridStep, clipNear, clipFar, outputAspect, previewSource?.id,
    inspectionTask, emitterSources, rigInstanceId, rigPreview, nativeRig?.objectId, nativeRig?.imported?.source, nativeRig?.imported?.rest, nativeRig?.imported?.target.meshId, weightTool?.objectId, editSelection?.objectId, editSelection?.mode, editSelection?.xray, editSelection?.ignoreBackfacing, vertexGizmoIds, uvSelection, renderRevision, controls.visible, allowClustered])
  /** Fit the scene or captured selection in this pane without changing source. */
  const frame = (targets = selections) => {
    try { const result = resource?.inspector?.frame(data, { ...view, selection: targets[0], selections: targets }, lookup)
      if (result) emitCamera({ ...viewedCamera, targetX: result.target.x, targetY: result.target.y, targetZ: result.target.z, distance: result.distance, orthoHeight: result.orthoHeight }, pane.preset) }
    catch (failure) { setError(String(failure)) }
  }
  const preset = (name: ModelViewPreset) => emitCamera(modelViewPreset(pane.camera, name), name)
  /** Bind context actions to the pane and the object under the pointer, even
   * when React has yet to commit the new scene selection. */
  const contextActions = (target?: ModelSelection): ModelViewportContextActions => ({
    view: modelViewportViewMenu(preset, () => frame(target && !selections.some(item => modelSelectionKey(item) === modelSelectionKey(target)) ? [target] : selections)),
    openArray: modelingContext?.onArray && !editSelection ? openArray : undefined,
  })
  /** Open the existing pane-local Array owner for either entry point. */
  function openArray(next: ModelArrayTool) {
    if (sourceDisabled || model.editor.isTransactionActive()) return
    model.playback.handlePause()
    line.cancel()
    setSnapOpen(false)
    setArrayTool(next)
  }

  /** Close preview/line capture together and return to the viewport shortcuts. */
  const closeArray = () => {
    line.cancel()
    setArrayTool(undefined)
    host.current?.focus({ preventScroll: true })
  }
  const updateSnap = (next: ModelSnapSettings) => {
    creation.cancel(false); gesture.current?.cancel(); line.cancel(); setSnapHit(undefined); setSnapSettings(next)
  }
  const showSnapSettings = (open: boolean) => {
    setSnapOpen(open)
    if (open && arrayTool) closeArray()
  }
  const objectTools: MenuActionItem[] = modelingContext ? [
    { ...editorMenuAction('Clone', () => modelingContext.onDuplicate?.(), sourceDisabled || !!editSelection || !!modelingContext.duplicateReason),
      shortcut: '⌘D', disabledReason: modelingContext.duplicateReason },
    { ...editorMenuAction('Reference Clone', () => modelingContext.onReferenceClone?.(), sourceDisabled || !!editSelection || !!modelingContext.referenceCloneReason),
      disabledReason: modelingContext.referenceCloneReason },
    { ...editorMenuAction('Line Clone…', () => openArray('line'), sourceDisabled || !!editSelection || !!modelingContext.arrayReason),
      disabledReason: modelingContext.arrayReason },
    { ...editorMenuAction('Array…', () => openArray('array'), sourceDisabled || !!editSelection || !!modelingContext.arrayReason),
      shortcut: '⇧⌘A', disabledReason: modelingContext.arrayReason },
  ] : []
  const modelingTools: ToolbarMenuSection[] = modelingContext ? [
    { label: '3D Objects', items: objectTools },
    { label: 'Snapping', items: [
      editorMenuAction(snapSettings.enabled ? 'Disable 3D Snap' : 'Enable 3D Snap', () => updateSnap({ ...snapSettings, enabled: !snapSettings.enabled }), sourceDisabled),
      editorMenuAction('3D Snap Settings…', () => showSnapSettings(true), sourceDisabled),
    ] },
  ] : []

  /** A menu selection changes only this pane. Source IDs are resolved from
   * the same scene even when two source objects share a name. */
  const chooseView = (value: string) => {
    setSourceRemoved(false)
    if (value === 'inspection') { onPaneChange({ sourceId: undefined, pointDirection: undefined }); return }
    if (value.startsWith('preset:')) { preset(value.slice(7) as ModelViewPreset); return }
    const source = sources.find(item => value === `source:${item.id}`)
    if (source) onPaneChange({ sourceId: source.id, pointDirection: undefined })
  }
  const chooseTool = (next: ModelViewportTool) => {
    if (!tools.some(item => item.id === next)) return
    creation.cancel(); gesture.current?.cancel(); gesture.current = null; setTool(next); host.current?.focus({ preventScroll: true })
  }
  /** Route the menu and keyboard command through the current viewport selection owner. */
  const selectAllInViewport = () => {
    if (uvSelection?.picking) { uvSelection.onPick(uvComponentIds(uvSelection.topology, uvSelection.mode), 'replace'); return }
    if (uvPreview) return
    if (editSelection) onSelectAllComponents()
    else onSelectAll()
  }
  const modelingSelectionSection: ToolbarMenuSection = { label: 'Selection', items: [
    { ...editorMenuAction('Select All', selectAllInViewport, sourceDisabled), shortcut: 'Ctrl/⌘ A' },
    editorMenuAction('Select None', () => {
      if (editSelection && editSelection.mode !== 'object') onEditPick?.([], 'replace')
      else onSelect(undefined)
    }, sourceDisabled),
    ...(!editSelection ? [
      ...([['box', 'Rectangular Selection'], ['circle', 'Circular Selection'], ['lasso', 'Lasso Selection']] as const).map(([style, label]) => ({
        ...editorMenuAction(label, () => { chooseTool('select'); setSelectionStyle(style) }), current: selectionStyle === style,
      })),
      ...([['inside', 'Window Selection'], ['touching', 'Crossing Selection']] as const).map(([mode, label]) => ({
        ...editorMenuAction(label, () => { chooseTool('select'); setContainment(mode) }), current: containment === mode,
      })),
    ] : []),
  ] }
  const transformTool: ModelTransformTool | null = vertexGizmoIds?.length ? 'move' : tool === 'move' || tool === 'rotate' ? tool : tool === 'scale'
    ? selectedSceneObject?.kind === 'camera' && selectedSceneObject.aim === 'free' ? null : 'scale' : tool === 'select' ? 'move' : null
  const primitive = selection?.instanceId === PRIMITIVE_SELECTION_INSTANCE || selection?.instanceId === SHAPE_SELECTION_INSTANCE
  /** Commit one gesture's XYZ deltas as positions on the selected vertices
   * or as native object translation. Both paths use the same draft history. */
  const translate = (source: Model3DData, target: ModelSelection, offsets: Partial<Record<ModelAxis, number>>, operationId: string) => {
    if (vertexGizmoIds) {
      const delta = (axis: ModelAxis) => {
        const value = offsets[axis] ?? 0
        return gridStep && Math.abs(value) > 1e-9 && vertexGizmo ? snapIncrement(vertexGizmo.center[axis] + value, gridStep) - vertexGizmo.center[axis] : value
      }
      const offset = { x: delta('x'), y: delta('y'), z: delta('z') }
      return appendPolyEdit(source, target.nodeId, { kind: 'move-vertices', mode: 'vertex',
        selectionIds: vertexGizmoIds, parameters: { offsets: vertexGizmoIds.map(() => offset) } }, operationId)
    }
    return (Object.entries(offsets) as [ModelAxis, number][]).reduce((next, [axis, delta]) =>
      delta ? transformSelection(next, target, 'move', axis, delta) : next, source)
  }
  const nudge = (axis: ModelAxis, event: KeyboardEvent<HTMLButtonElement>) => {
    if (!transformTool || !selection || sourceDisabled || model.editor.isTransactionActive()) return
    const direction = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
    if (!direction) return
    event.preventDefault(); event.stopPropagation()
    const delta = transformTool === 'move' ? direction * .1 : transformTool === 'rotate' ? direction * 15 : direction > 0 ? 1.05 : 1 / 1.05
    try {
      const resolve = prepareModelSnapEdit(data, selection, transformTool, axis, snapSettings, resource?.inspector, view, size.width, size.height, lookup, setSnapHit)
      const next = vertexGizmoIds ? translate(data, selection, { [axis]: delta }, `move_${crypto.randomUUID().replaceAll('-', '')}`)
        : transformSelection(data, selection, transformTool, axis, resolve(delta))
      model.playback.handlePause(); model.updateLayer({ ...model.previewLayer, model3d: next }); setError(null)
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Borrow the shared draft transaction for either a gizmo or an aim-point
   * drag. Other panes can inspect the same draft while the pointer owns it. */
  const beginEdit = (event: ReactPointerEvent<Element>, edit: ModelViewportEdit, clear: () => void, owner: string) => {
    if (event.button || sourceDisabled || gesture.current || model.editor.isTransactionActive()) return
    event.preventDefault(); event.stopPropagation()
    gesture.current = new ModelViewportEditSession({ pointerId: event.pointerId, currentTarget: event.currentTarget, clientX: event.clientX, clientY: event.clientY },
      model, () => latest.current, edit, () => { gesture.current = null; clear() }, owner)
  }
  /** Transform the selected emitter through the same private draft transaction as a native object. */
  const moveEmitterAlong = (axis: ModelAxis, metres: number, current: Model3DData) => {
    const emitter = emitterEditor?.emitter
    if (!emitter || emitter.error || !metres) return current
    const point: [number, number, number] = [...emitter.center]
    point[axis === 'x' ? 0 : axis === 'y' ? 1 : 2] += metres
    return emitterEditor.move(current, point)
  }
  const emitterGizmo = emitterEditor?.emitter && emitterProjection.find(marker => marker.id === emitterEditor.emitter?.id)?.gizmo
  const beginEmitter = (axis: ModelAxis, projection: ModelGizmo, event: ReactPointerEvent<Element>) => {
    beginEdit(event, (source, dx, dy) => moveEmitterAlong(axis, gizmoAxisDelta('move', axis, projection, dx, dy), source),
      () => setActiveAxis(null), 'model3d.emitter-gizmo')
    if (event.defaultPrevented) { setActiveAxis(axis); (event.currentTarget as HTMLElement).focus?.({ preventScroll: true }) }
  }
  const nudgeEmitter = (axis: ModelAxis, event: KeyboardEvent<HTMLButtonElement>) => {
    if (sourceDisabled || model.editor.isTransactionActive()) return
    const direction = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
    if (!direction) return
    event.preventDefault(); event.stopPropagation()
    try { model.updateLayer({ ...model.previewLayer, model3d: moveEmitterAlong(axis, direction * .1, data) }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const beginGizmo = (axis: ModelAxis, projected: ModelGizmo, event: ReactPointerEvent<Element>) => {
    if (!selection || !transformTool || selection.instanceId !== SCENE_OBJECT_SELECTION_INSTANCE && !data.content) return
    try {
      const resolve = prepareModelSnapEdit(data, selection, transformTool, axis, snapSettings, resource?.inspector, view, size.width, size.height, lookup, setSnapHit)
      const id = `move_${crypto.randomUUID().replaceAll('-', '')}`
      const edit = vertexGizmoIds ? (source: Model3DData, dx: number, dy: number) =>
        translate(source, selection, { [axis]: gizmoAxisDelta('move', axis, projected, dx, dy) }, id)
        : modelGizmoEdit(selection, transformTool, axis, projected, resolve)
      beginEdit(event, edit, () => { setActiveAxis(null); setSnapHit(undefined) }, 'model3d.gizmo')
      if (event.defaultPrevented) { setActiveAxis(axis); setHoveredAxis(axis) }
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Borrow the same transaction for a constrained two-axis drag. */
  const beginPlane = (plane: ModelMovePlane, event: ReactPointerEvent<Element>) => {
    if (!gizmo || !selection || transformTool !== 'move') return
    try {
      const [a, b] = modelMovePlanes[plane]
      const planeSnap = { ...snapSettings, origins: false, vertices: false, midpoints: false }
      const snapA = prepareModelSnapEdit(data, selection, 'move', a, planeSnap, resource?.inspector, view, size.width, size.height, lookup, setSnapHit)
      const snapB = prepareModelSnapEdit(data, selection, 'move', b, planeSnap, resource?.inspector, view, size.width, size.height, lookup, setSnapHit)
      const id = `move_${crypto.randomUUID().replaceAll('-', '')}`
      beginEdit(event, (source, dx, dy) => {
        const [da, db] = modelMovePlaneDelta(gizmo, plane, dx, dy)
        return translate(source, selection, { [a]: vertexGizmoIds ? da : snapA(da), [b]: vertexGizmoIds ? db : snapB(db) }, id)
      }, () => setSnapHit(undefined), 'model3d.movePlane')
    } catch (failure) { setError(String(failure)) }
  }
  const targetCamera = !sourceDisabled && selectedSceneObject?.kind === 'camera' && selectedSceneObject.aim !== 'free'
    && selectedSceneObject.visible !== false && !selectedSceneObject.frozen && selectedSceneObject.id !== previewSource?.id
    && (!isolated || isolated.some(item => item.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && item.nodeId === selectedSceneObject.id)) ? selectedSceneObject : undefined
  const targetProjection = targetCamera && projectScenePoint(targetCamera.target, viewedCamera, size.width, size.height, clipNear, clipFar)
  const targetHandle = targetCamera && targetProjection && targetProjection.x >= 0 && targetProjection.x <= size.width && targetProjection.y >= 0 && targetProjection.y <= size.height
    ? { point: targetProjection, edit: ((source, dx, dy) => updateSceneObject(source, targetCamera.id, object => object.kind === 'camera'
      ? dragCameraTarget(object, moveScenePointInView(object.target, targetProjection, dx, dy)) : object)) as ModelViewportEdit } : undefined
  /** Finish one source command through either the pane trigger or the
   * desktop Create menu. A failure leaves its controls available for retry. */
  const addObject = (action: () => void) => {
    try { action(); setMenu(null); setError(null); host.current?.focus({ preventScroll: true }) }
    catch (failure) { setError(String(failure)) }
  }
  const primitivesAvailable = canAddPrimitive && workspace === 'modeling' && !editSelection && !sourceDisabled
  const sceneObjectsAvailable = canAddSceneObject && !sourceDisabled
  const createSections: ToolbarMenuSection[] = desktop ? [
    ...modelCreationGroups.map(({ label, kinds }) => ({ label, items: kinds.map(kind =>
      editorMenuAction(kind[0].toUpperCase() + kind.slice(1), () => addObject(() => creation.arm(kind)), !primitivesAvailable)) })),
    { label: 'Cameras', items: (['perspective', 'orthographic'] as const).map(projection =>
      editorMenuAction(projection === 'perspective' ? 'Perspective Camera' : 'Orthographic Camera',
        () => addObject(() => { creation.cancel(); onAddCamera(projection, viewedCamera) }), !sceneObjectsAvailable)) },
    { label: 'Lights', items: MODEL_LIGHT_TYPES.map(kind =>
      editorMenuAction(`${kind[0].toUpperCase() + kind.slice(1)} Light`,
        () => addObject(() => { creation.cancel(); onAddLight(kind, viewedCamera) }), !sceneObjectsAvailable)) },
  ] : []
  const addMenu = <ModelAddMenu assets={addAssets} candidate={candidate} onCandidate={onCandidate}
    canAddPrimitive={primitivesAvailable} canAddModel={canAddModel} canAddSceneObject={sceneObjectsAvailable}
    onAddPrimitive={kind => addObject(() => creation.arm(kind))} onAddModel={id => addObject(() => { creation.cancel(); onAddModel(id) })}
    onAddCamera={projection => addObject(() => { creation.cancel(); onAddCamera(projection, viewedCamera) })} onAddLight={kind => addObject(() => { creation.cancel(); onAddLight(kind, viewedCamera) })} />
  const settingsPanel = <ModelViewportSettings settings={measurement} showGrid={showGrid} gridAvailable={workspace !== 'render'} onShowGrid={setShowGrid}
    onChange={onMeasurementChange} disabled={sourceDisabled || !resource?.inventory}
    pane={pane} sources={sources} onView={chooseView} layout={controls.layout} onLayout={controls.onLayout}
    onToolbar={toolbar => onPaneChange({ toolbar })} onPointDirection={pointDirection => onPaneChange({ pointDirection })}
    safeArea={safeArea} onSafeArea={setSafeArea}
    clipNear={clipNear} clipFar={clipFar} onClipNear={setClipNear} onClipFar={setClipFar}
    frame={frameShape} onFrame={setFrameShape} onUseView={() => onUseView(viewedCamera)} onFrameSelection={frame} />
  const editObject = editSelection && data.modeling?.objects.find(object => object.id === editSelection.objectId)
  const editMesh = nativeRig?.loopMesh ?? (editObject && objectMeshSnapshot(editObject))
  return <section aria-label={`3D viewport ${index + 1}`} className={styles.viewport} data-edge={pane.toolbar} data-active={controls.active}>
    <ModelViewportToolbar menu={menu} onMenu={setMenu} edge={pane.toolbar} tool={tool} tools={tools} onTool={chooseTool} add={addMenu} settings={settingsPanel}
      desktopCommands={!!desktop && controls.active && controls.visible} modelingTools={[
        ...modelingTools,
        ...(modelingContext && modelingMenu && !sourceDisabled ? [...modelingMenu, modelingSelectionSection] : []),
        ...(desktopSceneTools ? [desktopSceneTools] : []),
      ]}
      createSections={createSections} viewSections={[{ label: 'View Orientation', items: contextActions().view.items.filter(item => item.kind === 'action') }]}
      onFrame={(modelingContext || inspectionTask) && resource?.inspector ? () => frame() : undefined}
      selectionControls={!inspectionTask && tool === 'select' && <ModelSelectionControls style={selectionStyle} onStyle={setSelectionStyle}
        containment={containment} onContainment={setContainment} vertical={pane.toolbar === 'left' || pane.toolbar === 'right'} />} />
    <div ref={area} className={`relative flex-1 min-h-0 min-w-0 overflow-hidden ${modelingContext ? styles.modelingSurface : ''}`}>
    <div ref={host} className="absolute overflow-hidden bg-gray-900 outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      style={{ width: size.width, height: size.height, left: (areaSize.width - size.width) / 2, top: (areaSize.height - size.height) / 2 }}
      onContextMenu={e => e.preventDefault()} tabIndex={0}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return
        if (creation.kind) return
        if (e.key === 'Escape' && emitterEditor?.pick) { e.preventDefault(); e.stopPropagation(); emitterEditor.choose(); return }
        if (e.key === 'Escape' && uvSelection?.picking) { e.preventDefault(); uvSelection.onPick([], 'replace'); return }
        if (e.defaultPrevented) return
        if (e.key === 'Escape' && (arrayTool || snapOpen)) {
          e.preventDefault()
          if (line.armed) line.cancel()
          else if (arrayTool) closeArray()
          else showSnapSettings(false)
          return
        }
        if (e.key === 'Escape' && editSelection && !sourceDisabled) { e.preventDefault(); onExitEditMode?.(); return }
        if (editSelection && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          const component = meshModeShortcuts.find(({ key }) => key === e.key)
          if (component) {
            e.preventDefault(); e.stopPropagation()
            if (!sourceDisabled) modelingContext?.onSelectComponent(component.mode)
            return
          }
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && modelingContext) {
          e.preventDefault(); e.stopPropagation()
          if (!editSelection && !sourceDisabled && !modelingContext.duplicateReason) modelingContext.onDuplicate?.()
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a' && modelingContext) {
          e.preventDefault(); e.stopPropagation()
          if (!editSelection && !modelingContext.arrayReason) openArray('array')
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllInViewport(); return }
        if ((e.key === 'Delete' || e.key === 'Backspace') && !sourceDisabled && selections.length) { e.preventDefault(); if (!editSelection && !uvPicking && !textureFaceTool) onDeleteSelected(); return }
        if (e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10') {
          e.preventDefault()
          if (editSelection && (uvPreview || uvPicking)) return
          const anchor = e.currentTarget, rect = anchor.getBoundingClientRect()
          if (editSelection) onOpenMeshContextMenu(undefined, rect.left + 24, rect.top + 24, anchor, contextActions())
          else onOpenContextMenu(selection, rect.left + 24, rect.top + 24, anchor, contextActions(selection))
          return
        }
        if (e.altKey || e.ctrlKey || e.metaKey) return
        const nextTool = modelViewportToolForKey(e.key)
        if (nextTool) { e.preventDefault(); e.stopPropagation(); chooseTool(nextTool); return }
        const action = modelViewPresetForKey(e.key)
        if (!action) return
        e.preventDefault(); e.stopPropagation(); action === 'frame' ? frame() : preset(action)
      }}>
      <canvas ref={canvas} id={index === 0 ? 'model-detail-canvas' : `model-detail-canvas-${index + 1}`} aria-label="3D model view" className={`absolute inset-0 w-full h-full touch-none ${creation.kind || line.armed || emitterPick ? 'cursor-crosshair' : tool === 'pan' ? 'cursor-grab' : tool === 'orbit' ? 'cursor-move' : uvPicking || surfaceTool || textureFaceTool || weightTool || editSelection?.mode === 'edge' ? 'cursor-crosshair' : 'cursor-default'}`} onPointerMove={event => { hoverGrid(event); weightStroke.hover(event) }} onPointerLeave={() => { setGridCursor(undefined); weightStroke.leave() }} onPointerDown={e => {
        if (line.armed && e.button === 0) {
          host.current?.focus({ preventScroll: true })
          if (!sourceDisabled && !gesture.current && !model.editor.isTransactionActive()) {
            line.begin(e, { camera: viewedCamera, width: size.width, height: size.height, near: clipNear, far: clipFar, data },
              gridStep)
          }
          return
        }
        if (creation.begin(e)) { host.current?.focus({ preventScroll: true }); return }
        if (!resource || gesture.current) return
        e.preventDefault(); host.current?.focus({ preventScroll: true })
        if (weightStroke.begin(e) || surfaceStroke.begin(e)) return
        const start = { x: e.clientX, y: e.clientY }, bounds = e.currentTarget.getBoundingClientRect(), original = currentCamera.current
        const poly = resource.inspector?.poly
        if (poly && editSelection && editSelection.mode !== 'object' && !sourceDisabled && !uvPreview && tool === 'select' && e.button === 0) {
          const editView = { ...view, polyXray: editSelection.xray, polyIgnoreBackfacing: editSelection.ignoreBackfacing }
          gesture.current = new SelectionRegionSession(start, selectionStyle, selectionModeForModifiers(e), {
            eventTarget: ownerWindow ?? window,
            world: point => ({ x: point.x - bounds.left, y: point.y - bounds.top }),
            current: () => currentEditSelection.current === editSelection && latest.current.previewLayer.model3d === data && currentCamera.current === viewedCamera,
            query: region => new Set(poly.selectRegion(data, editSelection.objectId, editSelection.mode, region, containment, size.width, size.height, editView, lookup)),
            select: (ids, selectionMode) => onEditPick?.(Array.from(ids), selectionMode),
            click: (point, selectionMode) => {
              const id = poly.pick(data, editSelection.objectId, editSelection.mode, point.x, point.y, size.width, size.height, editView, lookup)
              onEditPick?.(id ? [id] : [], selectionMode)
            },
            show: setSelectionRegion,
            closed: () => { gesture.current = null },
          }, { pointerId: e.pointerId, currentTarget: e.currentTarget })
          return
        }
        if (!editSelection && !uvPicking && !textureFaceTool && !emitterPick && !uvPreview && tool === 'select' && e.button === 0) {
          const mode = selectionModeForModifiers(e)
          const hit = resource.inspector?.pick(data, e.clientX - bounds.left, e.clientY - bounds.top, size.width, size.height, view, lookup)
          if (!hit) {
            gesture.current = new SelectionRegionSession(start, selectionStyle, mode, {
              eventTarget: ownerWindow ?? window, world: point => ({ x: point.x - bounds.left, y: point.y - bounds.top }),
              current: () => latest.current.previewLayer.model3d === data && currentCamera.current === viewedCamera,
              query: region => new Set((resource.inspector?.selectRegion(data, region, containment, size.width, size.height, view, lookup) ?? []).map(modelSelectionKey)),
              show: setSelectionRegion,
              select: (keys, selectionMode) => onSelectMany(Array.from(keys, modelSelectionFromKey), selectionMode),
              closed: () => { gesture.current = null },
            }, { pointerId: e.pointerId, currentTarget: e.currentTarget })
            return
          }
        }
        const mode = e.button === 0 && !e.shiftKey && !e.altKey && !e.ctrlKey
          ? tool === 'pan' ? 'pan' : tool === 'orbit' ? 'orbit' : null
          : inspectionPointerMode(e.button, e.shiftKey, e.altKey, e.ctrlKey)
        /** Pick the active logical component with the same visibility rules for both buttons. */
        const pickComponent = (point: Pick<PointerEvent, 'clientX' | 'clientY'>) => editSelection && editSelection.mode !== 'object'
          ? resource.inspector?.poly?.pick(data, editSelection.objectId, editSelection.mode, point.clientX - bounds.left,
            point.clientY - bounds.top, size.width, size.height,
            { ...view, polyXray: editSelection.xray, polyIgnoreBackfacing: editSelection.ignoreBackfacing }, lookup)
          : undefined
        let moved = false
        const move = (x: number, y: number) => {
          const dx = x - start.x, dy = y - start.y; if (Math.hypot(dx, dy) < 3 && !moved) return
          moved = true
          if (!mode) return
          const next = cameraGesture({ ...data, camera: original } as Model3DData, dx, dy, mode).camera
          emitCamera({ ...original, ...next })
        }
        gesture.current = new PointerGestureSession({ eventTarget: ownerWindow ?? window, move: p => move(p.clientX, p.clientY),
          up: p => {
            move(p.clientX, p.clientY)
            if (!moved && e.button === 0 && (emitterPick || tool !== 'pan' && tool !== 'orbit')) {
              if (emitterPick && emitterEditor) {
                const x = p.clientX - bounds.left, y = p.clientY - bounds.top
                if (emitterPick === 'point') {
                  const point = resource.inspector?.pickEmitterPoint?.(data, x, y, size.width, size.height, view, lookup)
                  if (point) emitterEditor.changeSource('point', point)
                  else emitterEditor.setPickError('Choose a visible surface or adjust the view to see the ground plane.')
                } else {
                  const target = resource.inspector?.pick(data, x, y, size.width, size.height, view, lookup)
                  if (target?.instanceId !== PRIMITIVE_SELECTION_INSTANCE) {
                    emitterEditor.setPickError('Choose a native 3D primitive in the viewport.')
                  } else if (emitterPick === 'surface') {
                    const faceId = resource.inspector?.poly?.pick(data, target.nodeId, 'polygon', x, y, size.width, size.height, view, lookup)
                    if (faceId) emitterEditor.changeSource({ kind: 'surface', objectId: target.nodeId, faceId })
                    else emitterEditor.setPickError('Choose a visible polygon face.')
                  } else emitterEditor.changeSource({ kind: emitterPick, objectId: target.nodeId })
                }
              } else if (textureFaceTool) {
                const hit = resource.inspector?.pickTextureFace?.(data, textureFaceTool.target, p.clientX - bounds.left,
                  p.clientY - bounds.top, size.width, size.height, view, lookup)
                if (hit) textureFaceTool.onPick(hit, selectionModeForModifiers(e))
              } else if (uvSelection?.picking) {
                const x = p.clientX - bounds.left, y = p.clientY - bounds.top
                const hit = resource.inspector?.pickUvFace?.(data, uvSelection.target, x, y, size.width, size.height, view, lookup)
                const projected = hit && (uvSelection.mode === 'point' || uvSelection.mode === 'edge')
                  ? resource.inspector?.projectUvFaces?.(data, uvSelection.target, [hit], size.width, size.height, view, lookup)?.[0]
                  : undefined
                const id = hit && uvViewportComponent(uvSelection, hit, projected, x, y)
                uvSelection.onPick(id ? [id] : [], selectionModeForModifiers(e))
              } else if (editSelection && editSelection.mode !== 'object') {
                const id = pickComponent(p)
                onEditPick?.(id ? [id] : [], selectionModeForModifiers(e))
              } else if (!editSelection && !uvPreview) onSelect(resource.inspector?.pick(data, p.clientX - bounds.left, p.clientY - bounds.top, size.width, size.height, view, lookup) ?? undefined, selectionModeForModifiers(e))
            }
            const anchor = host.current
            if (!moved && e.button === 2 && anchor && !uvPreview && !uvPicking) {
              if (editSelection) onOpenMeshContextMenu(pickComponent(p) ?? undefined, p.clientX, p.clientY, anchor, contextActions())
              else {
                const target = resource.inspector?.pick(data, p.clientX - bounds.left, p.clientY - bounds.top, size.width, size.height, view, lookup)
                onOpenContextMenu(target ?? undefined, p.clientX, p.clientY, anchor, contextActions(target ?? undefined))
              }
            }
            gesture.current = null
          },
          cancel: () => { currentCamera.current = original; changePane.current(pane); gesture.current = null },
          error: failure => setError(String(failure)), diagnostics: { owner: 'model3d.inspection' },
        }, { pointerId: e.pointerId, currentTarget: e.currentTarget, button: e.button })
      }} />
      {surfaceTool && surfaceStroke.trace.length > 0 && <svg aria-hidden="true" viewBox={`0 0 ${Math.round(size.width)} ${Math.round(size.height)}`}
        className="pointer-events-none absolute inset-0 h-full w-full">
        {surfaceStroke.trace.length === 1 ? <circle cx={surfaceStroke.trace[0][0]} cy={surfaceStroke.trace[0][1]}
          r={surfaceTool.brush.diameter / 2} fill="#82c5ff" opacity=".4" />
          : <polyline points={surfaceStroke.trace.map(([x, y]) => `${x},${y}`).join(' ')} fill="none"
            stroke="#82c5ff" strokeWidth={surfaceTool.brush.diameter} strokeLinecap="round" strokeLinejoin="round" opacity=".4" />}
      </svg>}
      {surfaceStroke.status && <p role="status" className="pointer-events-none absolute bottom-9 left-2 right-2 rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100">
        {surfaceStroke.status}
      </p>}
      {uvSelection && <ModelUvViewportOverlay selection={uvSelection} faces={uvScreenFaces} width={size.width} height={size.height} />}
      {line.guide && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] h-full w-full">
        <line {...line.guide} stroke="#67e8f9" strokeWidth="2" strokeDasharray="5 3" />
      </svg>}
      {arrayPreview && <ModelObjectArrayPreview data={data} plan={arrayPreview} camera={viewedCamera} width={size.width} height={size.height} clipNear={clipNear} clipFar={clipFar} />}
      <ModelCreationWire draft={creation.draft} data={sourceData} camera={viewedCamera} width={size.width} height={size.height} near={clipNear} far={clipFar} />
      <ModelCreationPanel tool={creation} measurement={measurement} onNumeric={() => { if (canvas.current) creation.numeric(canvas.current) }} />
      <ModelSelectionRegion region={selectionRegion} width={size.width} height={size.height} />
      {editSelection && editMesh && <ModelPolyOverlay
        mesh={editMesh} candidateEdges={nativeRig?.loopEdges}
        projection={polyProjection} selection={editSelection} width={size.width} height={size.height} />}
      {rigInstanceId && jointPoints && <ModelRigOverlay projection={jointPoints} active={nativeRig?.activeBone ?? selection?.nodeId}
        draftBones={nativeRig?.draftBones} onHelper={nativeRig?.onHelper} width={size.width} height={size.height} />}
      {weightTool && <ModelWeightPaintOverlay source={weightStroke.preview ?? weightTool.source} boneId={weightTool.boneId}
        vertices={skinPoints} cursor={weightStroke.cursor} radius={weightTool.brush.radius} width={size.width} height={size.height} />}
      {!creation.kind && !line.armed && gizmo && selection && <ModelTransformOverlay gizmo={gizmo} camera={viewedCamera} tool={transformTool} primitive={primitive}
        canTransform={!sourceDisabled && !!transformTool && (!!data.content || selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE)} width={size.width} height={size.height} hoveredAxis={hoveredAxis} activeAxis={activeAxis}
        onHover={setHoveredAxis} onBegin={beginGizmo} onBeginPlane={beginPlane} onNudge={nudge} />}
      {gridCursor && !snapHit?.screen && <svg aria-hidden="true" data-grid-snap-cursor=""
        className="pointer-events-none absolute inset-0 z-[6] h-full w-full" viewBox={`0 0 ${size.width} ${size.height}`}>
        <rect x={gridCursor.x - 4} y={gridCursor.y - 4} width="8" height="8" rx="1" fill="#0b1220" stroke="#fbbf24" strokeWidth="1.5" />
      </svg>}
      {snapHit?.screen && <>
        <svg aria-hidden="true" viewBox={`0 0 ${size.width} ${size.height}`} className="pointer-events-none absolute inset-0 h-full w-full"><circle cx={snapHit.screen.x} cy={snapHit.screen.y} r="7" fill="none" stroke="#fbbf24" strokeWidth="2" /></svg>
        <p role="status" aria-label="3D Snap target" className="pointer-events-none absolute bottom-9 left-2 rounded bg-gray-950/90 px-2 py-1 text-xs text-amber-200">
          Snap · {snapHit.grid ? 'Grid' : `${snapHit.target?.type} · ${snapHit.target?.id}`} · axis alignment
        </p>
      </>}
      {emitterEditor && <ModelEmitterViewportOverlay editor={emitterEditor} projection={emitterProjection} width={size.width} height={size.height} />}
      {emitterGizmo && emitterEditor && !emitterEditor.pick && <ModelTransformOverlay target="emitter"
        gizmo={emitterGizmo} camera={viewedCamera} tool="move" primitive={false} canTransform={!sourceDisabled}
        width={size.width} height={size.height} hoveredAxis={hoveredAxis} activeAxis={activeAxis}
        onHover={setHoveredAxis} onBegin={beginEmitter} onNudge={nudgeEmitter} />}
      {targetHandle && <ModelCameraTargetHandle point={targetHandle.point}
        onBegin={event => {
          beginEdit(event, targetHandle.edit, () => {}, 'model3d.camera-target')
          if (event.defaultPrevented) event.currentTarget.focus({ preventScroll: true })
        }}
        onNudge={(dx, dy) => {
          if (!model.editor.isTransactionActive()) model.updateLayer({ ...model.previewLayer, model3d: targetHandle.edit(data, dx, dy) })
        }} />}
      {uvGizmo && <ModelUvGizmoOverlay gizmo={uvGizmo} camera={viewedCamera} width={size.width} height={size.height} clipNear={clipNear} clipFar={clipFar} />}
      {safeArea && <div className="pointer-events-none absolute z-[5] inset-[5%] border border-dashed border-slate-100/70" aria-label="90 percent camera safe area" />}
      {size.width >= 220 && size.height >= 165 && <ModelViewCube camera={viewedCamera} onCamera={emitCamera}
        compact={inspectionTask || workspace === 'animation' || controls.layout !== 'single' || size.width < 360 || size.height < 250} />}
      {!modelingContext && <p aria-label="Current viewport view" title={viewName} className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-1rem)] truncate rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100">{viewName}{contextLabel && <> · <strong>{contextLabel}</strong></>}</p>}
      <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex flex-col items-start gap-1">
        {weightTool && <ModelWeightPaintLegend />}
        {weightTool && weightStroke.status && <p role="status" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100">{weightStroke.status}</p>}
        {rigInstanceId && !error && <ModelRigDiagnostic status={jointPoints?.ikStatus} />}
        {sourceRemoved && <p role="status" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-amber-200">View source is unavailable. Showing the perspective view.</p>}
        {gridVisible && <p aria-label="Visible grid spacing" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-200">
          1 major square = {formatModelLength(visibleGridStep(viewedCamera, size.width, size.height, gridStep || measurement.gridBaseMeters), measurement)}
        </p>}
      </div>
      {!resource && <p className="absolute top-10 left-2 text-sm text-gray-400">Preparing 3D source…</p>}
      {error && <p role="alert" className="absolute bottom-2 left-2 right-2 text-xs text-amber-200 bg-gray-950 p-2">{error}</p>}
    </div>
    {modelingContext && <ModelingViewportControls context={{ ...modelingContext,
      onSelectComponent: mode => {
        modelingContext.onSelectComponent(mode)
        host.current?.focus({ preventScroll: true })
      },
    }} selection={editSelection} viewName={viewName} />}
    {modelingContext && toolsHost && controls.active && controls.visible && createPortal(
      <PanelOwnerDocument.Provider value={toolsHost.ownerDocument}>
        <DropdownButton label="Object Tools" ariaLabel="Object Tools" appearance="desktop-menu" sections={modelingTools}
          triggerContent={<WelcomeIcon name="toolbox" size={17} />} />
        <ModelSnapControls measurement={measurement} settings={snapSettings} disabled={sourceDisabled} onChange={updateSnap} open={snapOpen} onOpenChange={showSnapSettings} />
        {arrayTool && !editSelection && modelingContext.onArray && <ModelObjectArrayTool key={arrayTool} data={data} objectIds={modelingContext.arrayObjectIds ?? []}
          disabled={sourceDisabled ? 'Finish the current edit first.' : modelingContext.arrayReason}
          tool={arrayTool} line={{ ...line, arm: (plane, onSpan) => {
            line.arm(plane, onSpan)
            host.current?.ownerDocument.defaultView?.focus()
            host.current?.focus({ preventScroll: true })
          } }} paneSize={areaSize} onClose={closeArray} onApply={modelingContext.onArray} onPreview={setArrayPreview} />}
      </PanelOwnerDocument.Provider>, toolsHost)}
    </div>
  </section>
}
